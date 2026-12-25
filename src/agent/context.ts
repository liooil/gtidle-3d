import { checkpoint, pruneResult } from './context-evidence';
import { estimateMessage, measureContext, PRESSURE_LIMIT, RETAIN_TOKENS, type Envelope } from './context-meter';
import type { StoredMessage } from './types';

const MAX_IMAGES = 4;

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

// Old completed rounds and individual steps of a still-running task are the
// only replaceable units. Never split one set of parallel calls from its replies.
interface Unit {
  messages: StoredMessage[];
  kind: 'round' | 'step' | 'protected' | 'checkpoint';
}

function prepare(history: StoredMessage[]): Unit[] {
  const starts: number[] = [];
  history.forEach((m, i) => { if (m.role === 'user') starts.push(i); });
  if (!starts.length) starts.push(0);
  const units: Unit[] = [];
  for (const [i, start] of starts.entries()) {
    const latest = i === starts.length - 1;
    const turn = repairTurn(history.slice(start, starts[i + 1]), latest);
    if (!latest) {
      const last = turn.at(-1)!;
      const answered = last.role === 'assistant' && !last.tool_calls?.length && !last.truncated;
      const previous = turn.length === 1 && last.id.endsWith(':checkpoint');
      units.push({ messages: turn, kind: previous ? 'checkpoint' : answered ? 'round' : 'protected' });
      continue;
    }
    for (let j = 0; j < turn.length;) {
      const from = j++;
      while (turn[j]?.role === 'tool') j++;
      const read = turn[from].role === 'assistant' && j < turn.length && !turn[from].truncated;
      units.push({ messages: turn.slice(from, j), kind: read ? 'step' : 'protected' });
    }
  }
  return units;
}

const defaultEnvelope: Envelope = { systemPrompt: '', tools: [], thinkingMode: 'high' };

/** Request only. Never persist the projection or execute calls from it. */
export function projectHistory(history: StoredMessage[], envelope: Envelope, overflow = false) {
  const units = prepare(history);
  const eligible = (u: Unit) => u.kind === 'round' || u.kind === 'step';
  const measure = (messages: StoredMessage[], original = false) => ({
    messages, ...measureContext(messages, envelope, original),
  });
  const full = measure(units.flatMap(u => u.messages), true);
  if (!overflow && full.pressure < PRESSURE_LIMIT) return full;

  // Aim for 16% of input capacity, rounded down to whole units. A confirmed
  // overflow can release the optional tail but never the unread batch or task.
  let tail = 0;
  let cut = units.length;
  if (!overflow) {
    while (cut > 0) {
      const unit = units[cut - 1];
      const size = unit.messages.reduce((sum, m) => sum + estimateMessage(m, envelope.thinkingMode !== 'off'), 0);
      if (tail + size > RETAIN_TOKENS) break;
      tail += size;
      cut--;
    }
    // Provider pressure can outrun the estimate even for a short transcript.
    const oldest = units.findIndex(eligible);
    cut = Math.max(cut, oldest + 1);
  }
  const candidates = units.filter((u, i) => i < cut && eligible(u));
  if (!candidates.length) return full;
  const task = full.messages.filter(m => m.role === 'user').at(-1)?.content ?? '';
  const focus = new Set(task.toLowerCase().match(/[a-z][\w-]*/g));
  const replaceable = new Set(candidates);
  const trimmed = units.map(u => replaceable.has(u) ? u.messages.map(m => pruneResult(m, focus)) : u.messages);
  const flat = trimmed.flat();
  const changed = flat.some((m, i) => m !== full.messages[i]);
  const pruned = changed ? measure(flat) : full;
  if (!overflow && pruned.pressure < PRESSURE_LIMIT) return pruned;

  // Prefer dropping answered rounds to losing any of this task's steps.
  const rounds = candidates.filter(u => u.kind === 'round');
  const condense = (removed: Unit[]) => {
    const omitted = new Set(removed);
    const previous = units.find(u => u.kind === 'checkpoint')?.messages[0];
    const kept = units.flatMap((u, i) => omitted.has(u) || u.kind === 'checkpoint' ? [] : trimmed[i]);
    return measure([checkpoint(removed, previous, overflow, focus), ...kept]);
  };
  if (!overflow && rounds.length && rounds.length < candidates.length) {
    const prior = condense(rounds);
    if (prior.pressure < PRESSURE_LIMIT) return prior;
  }
  const condensed = condense(candidates);
  return condensed.pressure < pruned.pressure ? condensed : pruned;
}

export function compactHistory(history: StoredMessage[], overflow = false): StoredMessage[] {
  return projectHistory(history, defaultEnvelope, overflow).messages;
}
