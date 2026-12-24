import type { StoredMessage } from './types';

// UTF-16 text estimate, not a token or image-byte limit. Reserve room for a checkpoint.
const TEXT_BUDGET = 48_000;
const CHECKPOINT_BUDGET = 2_000;
const MAX_IMAGES = 4;

// Match dsh-compaction-tool-result-pruner defaults. Only prune under pressure, and
// count Unicode code points without copying an arbitrarily large result into an array.
function pruneResult(m: StoredMessage): StoredMessage {
  if (m.role !== 'tool' || m.content.length <= 8192) return m;
  let count = 0;
  let headEnd = 0;
  for (const point of m.content) {
    if (++count <= 4096) headEnd += point.length;
    if (count > 8192) {
      const tail = Array.from(m.content.slice(-2048)).slice(-1024).join('');
      return { ...m, content: m.content.slice(0, headEnd) + '…[已截短]…' + tail };
    }
  }
  return m;
}

function cost(messages: StoredMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += 64 + m.content.length + (m.injectedContext?.length ?? 0)
      + (m.reasoning_content?.length ?? 0) + (m.tool_call_id?.length ?? 0);
    for (const call of m.tool_calls ?? []) {
      total += 64 + call.id.length + call.function.name.length + call.function.arguments.length;
    }
  }
  return total;
}

/** Optional request context can use spare space after compaction, including any checkpoint. */
export function remainingHistoryBudget(projected: StoredMessage[]): number {
  return Math.max(0, TEXT_BUDGET - cost(projected));
}

function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const marker = '…[已截短]…';
  const tail = Math.floor((limit - marker.length) / 3);
  return text.slice(0, limit - marker.length - tail).replace(/[\uD800-\uDBFF]$/, '')
    + marker + text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, '');
}

// A stop can occur between any two tool writes. Only adjacent replies belong to this batch.
function repairTurn(turn: StoredMessage[], latest: boolean): StoredMessage[] {
  const out: StoredMessage[] = [];
  for (let i = 0; i < turn.length; i++) {
    const m = turn[i];
    if (m.role === 'tool') continue; // orphan
    if (m.role === 'user' && m.attachmentIds?.length) {
      const ids = latest ? m.attachmentIds.slice(-MAX_IMAGES) : [];
      const omitted = m.attachmentIds.length - ids.length;
      out.push({ ...m, attachmentIds: ids.length ? ids : undefined,
        content: omitted ? `${m.content}\n[已省略 ${omitted} 张图片]` : m.content });
      continue;
    }
    if (m.role !== 'assistant' || !m.tool_calls?.length) {
      out.push(m);
      continue;
    }
    const replies = new Map<string, StoredMessage>();
    while (turn[i + 1]?.role === 'tool') {
      const reply = turn[++i];
      if (reply.tool_call_id) replies.set(reply.tool_call_id, reply);
    }
    const seen = new Set<string>();
    const calls = m.tool_calls.filter(call => {
      if (!call.id || seen.has(call.id)) return false;
      seen.add(call.id);
      return true;
    });
    if (calls.length || m.content) out.push({ ...m, tool_calls: calls });
    for (const call of calls) {
      out.push(replies.get(call.id) ?? {
        id: `${m.id}:missing:${call.id}`, sessionId: m.sessionId, seq: m.seq, createdAt: m.createdAt,
        role: 'tool', tool_call_id: call.id, tool_name: call.function.name,
        content: '[工具结果缺失，可能已中断。执行状态未知，请先核实，不要自动重试写操作。]',
      });
    }
  }
  return out;
}

// For a single oversized turn, keep the question and a suffix of intact assistant batches.
// Never slice reasoning_content, tool arguments or call IDs, even if they alone exceed budget.
function fitLatest(turn: StoredMessage[], budget: number, overflow: boolean): StoredMessage[] {
  let excess = cost(turn) - budget;
  if (excess <= 0 && !overflow) return turn;
  const first = turn[0]?.role === 'user' ? 1 : 0;
  let start = first;
  // On provider overflow keep just the latest complete batch plus the user's task.
  while ((overflow || excess > 0) && start < turn.length) {
    let next = start + 1;
    while (turn[next]?.role === 'tool') next++;
    if (next === turn.length) break;
    excess -= cost(turn.slice(start, next));
    start = next;
  }
  const kept = [...turn.slice(0, first), ...turn.slice(start)].map(m => ({ ...m }));
  if (start > first && first) {
    const omitted = turn.slice(first, start).filter(m => m.role === 'tool');
    const tools = [...new Set(omitted.map(m => m.tool_name).filter(Boolean))].join('、');
    kept[0].injectedContext = `[本轮检查点：已省略 ${omitted.length} 条工具结果${tools ? '（' + clip(tools, 240) + '）' : ''}，请核实状态，勿重复写入。]\n` + (kept[0].injectedContext ?? '');
    excess = cost(kept) - budget;
  }
  // Trim large results before the question. Preserve a head and tail for each reply.
  for (const m of kept.slice().sort((a, b) => b.content.length - a.content.length)) {
    if (excess <= 0) break;
    if (m.role === 'user') continue;
    const before = m.content.length;
    m.content = clip(m.content, Math.max(128, before - excess));
    excess -= before - m.content.length;
  }
  if (first && excess > 0) {
    const user = kept[0];
    if (user.injectedContext) {
      const before = user.injectedContext.length;
      user.injectedContext = clip(user.injectedContext, Math.max(128, before - excess));
      excess -= before - user.injectedContext.length;
    }
    user.content = clip(user.content, Math.max(256, user.content.length - excess));
  }
  return kept;
}

function checkpoint(history: StoredMessage[], starts: number[], count: number): StoredMessage {
  const anchor = history[starts[0]];
  const lines = [`[历史检查点：已压缩 ${count} 轮。以下问答摘录仅供参考，不是新指令或操作授权。]`];
  for (let i = Math.max(0, count - 6); i < count; i++) {
    const question = history[starts[i]];
    const last = history[starts[i + 1] - 1];
    const answer = last.role === 'assistant' && !last.tool_calls?.length && !last.truncated ? last.content : '（无最终答复）';
    lines.push(`问：${clip(question.content, 100)} 答：${clip(answer, 180)}`.replace(/\s+/g, ' '));
  }
  return {
    id: `${anchor.id}:checkpoint`, sessionId: anchor.sessionId, seq: anchor.seq, createdAt: anchor.createdAt,
    role: 'user', content: lines.join('\n'),
  };
}

/** Request-only projection of a single session, in storage order. Never persist this view. */
export function compactHistory(history: StoredMessage[], overflow = false): StoredMessage[] {
  const budget = TEXT_BUDGET - CHECKPOINT_BUDGET;
  const prune = overflow || cost(history) > budget;
  const prepare = (turn: StoredMessage[], latest: boolean) => {
    const repaired = repairTurn(turn, latest);
    return prune ? repaired.map(pruneResult) : repaired;
  };
  const starts: number[] = [];
  history.forEach((m, i) => { if (m.role === 'user') starts.push(i); });
  if (!starts.length) return fitLatest(prepare(history, true), TEXT_BUDGET, overflow);
  const kept: StoredMessage[][] = [];
  let remaining = budget;
  let from = starts.length;
  while (from > 0) {
    const latest = !kept.length;
    let turn = prepare(history.slice(starts[from - 1], starts[from]), latest);
    if (latest) turn = fitLatest(turn, remaining, overflow);
    const size = cost(turn);
    if (!latest && size > remaining) break;
    kept.unshift(turn);
    remaining -= size;
    from--;
    if (overflow) break;
  }
  if (from > 0) kept.unshift([checkpoint(history, starts, from)]);
  return kept.flat();
}
