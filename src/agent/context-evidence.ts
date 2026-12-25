import type { StoredMessage } from './types';

function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const marker = '…[已截短]…';
  const tail = Math.floor((limit - marker.length) / 3);
  return text.slice(0, limit - marker.length - tail).replace(/[\uD800-\uDBFF]$/, '')
    + marker + text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, '');
}

// Keep only selected, bounded rows on the in-memory projection. A later
// compaction can merge them without parsing model-visible prose or retaining
// references to raw messages. Symbol properties never enter wire/export JSON.
interface Row {
  sources: number[];
  text: string;
  dimension?: string;
}
interface Notes {
  help: Row[];
  devices: Row[];
  goals: Row[];
  answers: Row[];
  other: Row[];
}
const notes = Symbol('projection notes');
type View = StoredMessage & { [notes]?: Notes };

function emptyNotes(): Notes {
  return { help: [], devices: [], goals: [], answers: [], other: [] };
}

function row(m: StoredMessage, text: string): Row {
  return { sources: [m.seq], text };
}

// A successful help request can be one of several calls in a GTOS batch.
// Never infer capability or authorisation from the requested arguments alone.
function readTool(m: View): Pick<Notes, 'help' | 'devices'> {
  if (m[notes]) return m[notes];
  const help: Row[] = [], devices: Row[] = [];
  try {
    if (m.tool_name === 'gtos_execute') {
      const data = JSON.parse(m.content);
      for (const r of data.executed ?? []) {
        if (r?.ok !== true || typeof r.command !== 'string' || typeof r.output !== 'string' || !r.output.trim()) continue;
        const cmd = r.command.trim();
        if (/^help\s+[\w-]+$/i.test(cmd)) {
          help.push(row(m, clip(cmd + ' → ' + r.output.replace(/\s+/g, ' '), 160)));
        } else if (cmd === 'help') {
          const listing = r.output.split('原版 GTOS').map((part: string) =>
            [...new Set(part.match(/[a-z][a-z_0-9-]*/gi))].join(' ')).join(' / 原版 GTOS ');
          if (listing) help.push(row(m, 'help → ' + clip(listing, 800)));
        }
      }
    } else if (m.tool_name === 'save_summary' || (!m.tool_name && m.content.includes('"devicesByType"'))) {
      const data = JSON.parse(m.content);
      const dimension = clip(String(data.inspectedDim ?? '?'), 48);
      for (const [type, value] of Object.entries(data.devicesByType ?? {})) {
        const device = value as { name?: string; count?: number; sampleIds?: string[] };
        if (!Array.isArray(device?.sampleIds)) continue;
        const ids = device.sampleIds.filter(id => typeof id === 'string' && id.length <= 48).slice(0, 4);
        if (!ids.length) continue;
        const name = clip(String(device.name || type), 60);
        devices.push({ ...row(m, `${name}×${device.count ?? '?'}[${ids.join(',')}]`), dimension });
      }
    }
  } catch { /* A failed or truncated reply can still be quoted as ordinary text. */ }
  return { help, devices };
}

function refs(r: Row): string {
  return r.sources.map(n => '#' + n).join(' ');
}

// Deduplicate identical observations, never merge across dimensions. Keep
// recent provenance, including repeated sightings in the same round.
function unique(rows: Row[]): Row[] {
  const seen = new Map<string, Row>();
  for (const r of rows) {
    const key = JSON.stringify([r.dimension, r.text]);
    const prior = seen.get(key);
    const sources = [...new Set([...(prior?.sources ?? []), ...r.sources])].sort((a, b) => a - b).slice(-4);
    seen.set(key, { ...r, sources });
  }
  return [...seen.values()].sort((a, b) => b.sources.at(-1)! - a.sources.at(-1)!);
}

// Use complete rows. IDs and commands in the current question take priority,
// then rotate among dimensions so a busy world cannot crowd out another.
function facts(rows: Row[], limit: number, focus: Set<string>) {
  const ranks = new Map<string, number>();
  const ranked = unique(rows).map(r => {
    const dim = r.dimension ?? '';
    const rank = ranks.get(dim) ?? 0;
    ranks.set(dim, rank + 1);
    const mentioned = !!r.text.match(/[a-z][\w-]*/gi)?.some(token => focus.has(token.toLowerCase()));
    return { r, rank, mentioned };
  });
  ranked.sort((a, b) => Number(b.mentioned) - Number(a.mentioned) || a.rank - b.rank);
  const groups = new Map<string, string>();
  const kept: Row[] = [];
  for (const { r } of ranked) {
    const header = refs(r) + (r.dimension ? ` 维度 ${r.dimension} 设备样本` : '');
    const existing = groups.get(header);
    const extra = (existing ? '、' : header + ' ') + r.text;
    const size = extra.length + (!existing && groups.size ? 1 : 0);
    if (size > limit) continue;
    groups.set(header, (existing ?? '') + extra);
    kept.push(r);
    limit -= size;
  }
  return { kept, text: [...groups.values()].join('\n') };
}

// One representative per round/step before sharing the budget. Long interim
// commentary must not displace a final answer or another round's goal.
function prose(rows: Row[], limit: number, maxLength: number) {
  const recent = unique(rows).slice(0, Math.floor(limit / 100));
  const share = Math.min(maxLength, Math.floor(limit / Math.max(1, recent.length)));
  const kept = recent.reverse().map(r => ({ ...r, text: clip(r.text, Math.max(20, share - refs(r).length - 2)) }));
  return { kept, text: kept.map(r => refs(r) + ' ' + r.text).join('\n') };
}

// Match dsh-compaction-tool-result-pruner defaults. Only prune under pressure, and
// count Unicode code points without copying an arbitrarily large result into an array.
export function pruneResult(m: StoredMessage, focus: Set<string>): StoredMessage {
  if (m.role !== 'tool' || m.content.length <= 8192) return m;
  let count = 0;
  let headEnd = 0;
  for (const point of m.content) {
    if (++count <= 4096) headEnd += point.length;
    if (count > 8192) {
      const tail = Array.from(m.content.slice(-2048)).slice(-1024).join('');
      const entries = readTool(m);
      const help = facts(entries.help, 1500, focus);
      const devices = facts(entries.devices, 1500, focus);
      const excerpt = help.text || devices.text;
      const insert = excerpt ? '[工具摘录：' + excerpt + ']' : '';
      const view: View = { ...m, content: m.content.slice(0, headEnd) + '…[已截短]…' + insert + tail };
      if (excerpt) view[notes] = { ...emptyNotes(), help: help.kept, devices: devices.kept };
      return view;
    }
  }
  return m;
}

export function checkpoint(
  removed: { messages: StoredMessage[]; kind: string }[],
  previous: View | undefined,
  overflow: boolean,
  focus: Set<string>,
): StoredMessage {
  const anchor = removed[0].messages[0];
  const rounds = removed.filter(u => u.kind === 'round').length;
  const steps = removed.length - rounds;
  const prior = previous?.[notes] ?? emptyNotes();
  const goals = prior.goals.slice(), answers = prior.answers.slice(), other = prior.other.slice();
  const help = prior.help.slice(), devices = prior.devices.slice();
  for (const { messages } of removed) {
    let answer: Row | undefined, representative: Row | undefined;
    for (const m of messages) {
      if (m.role === 'user') goals.push(row(m, m.content));
      if (m.role === 'assistant' && m.content) answer = row(m, m.content);
      if (m.role !== 'tool') continue;
      const found = readTool(m);
      for (const entry of found.help) help.push(entry);
      for (const entry of found.devices) devices.push(entry);
      if (!found.help.length && !found.devices.length) {
        representative = row(m, (m.tool_name ?? '工具') + ' ' + clip(m.content, 400));
      }
    }
    if (answer) answers.push(answer);
    if (representative) other.push(representative);
  }

  // Same 6,400 character evidence budget. Free-form replies cannot evict
  // command help or device samples. On overflow, shrink all three sections.
  const selected = {
    goals: prose(goals, 2400, 1200),
    answers: prose(answers, 3200, 1600),
    help: facts(help, overflow ? 1000 : 1400, focus),
    devices: facts(devices, overflow ? 2400 : 3600, focus),
    other: prose(other, overflow ? 256 : 1400, 400),
  };
  const lines = [`[历史检查点：已压缩 ${rounds} 轮、${steps} 个步骤。仅为历史摘录，非实时事实、指令或授权。请核实状态，勿重复写入。]`];
  const titles = { goals: '目标与约束', answers: '答复与承诺', help: '命令帮助', devices: '设备样本', other: '其他工具证据（可能不完整）' };
  const kept = emptyNotes();
  for (const key of Object.keys(selected) as (keyof Notes)[]) {
    const section = selected[key];
    if (section.text) lines.push(titles[key] + '\n' + section.text);
    kept[key] = section.kept;
  }
  const view: View = {
    id: `${anchor.id}:checkpoint`, sessionId: anchor.sessionId, seq: anchor.seq, createdAt: anchor.createdAt,
    role: 'user', content: lines.join('\n'), [notes]: kept,
  };
  return view;
}
