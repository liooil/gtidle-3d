import type { Notes } from './storage';

// Only user-authored notes are eligible: no silent mining of messages or tool results.
export async function recall(notes: Notes, query: string): Promise<string[]> {
  if (!notes.enabled || !query.trim()) return [];
  const terms = new Set(query.toLowerCase().slice(0, 400).match(/[a-z0-9_]+/g) ?? []);
  for (const m of query.slice(0, 400).matchAll(/(?=([一-龥]{2}))/g)) terms.add(m[1]);
  const lines = [...new Set(notes.text.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
  return lines.map(s => {
    const pinned = s.startsWith('*');
    const text = s.replace(/^\*\s*/, '').slice(0, 240);
    const matches = [...terms].filter(t => text.toLowerCase().includes(t)).length;
    return { text, score: pinned ? Infinity : matches };
  }).filter(x => x.text && x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map(x => x.text);
}
