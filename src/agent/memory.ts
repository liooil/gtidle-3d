import type { Notes } from './storage';
type Embed = (texts: string[]) => Promise<number[][]>;

// Only user-authored notes are eligible: no silent mining of messages or tool results.
export async function recall(notes: Notes, query: string, embed?: Embed): Promise<string[]> {
  if (!notes.enabled || !query.trim()) return [];
  const terms = new Set(query.toLowerCase().slice(0, 400).match(/[a-z0-9_]+/g) ?? []);
  for (const m of query.slice(0, 400).matchAll(/(?=([一-龥]{2}))/g)) terms.add(m[1]);
  const lines = [...new Set(notes.text.split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
  const ranked = lines.map(s => {
    const pinned = s.startsWith('*');
    const text = s.replace(/^\*\s*/, '').slice(0, 240);
    const matches = [...terms].filter(t => text.toLowerCase().includes(t)).length;
    return { text, score: pinned ? Infinity : matches };
  }).filter(x => x.text).sort((a, b) => b.score - a.score).slice(0, 15);
  if (embed && ranked.length) {
    try {
      const [q, ...docs] = await embed([query, ...ranked.map(x => x.text)]);
      ranked.forEach((x, i) => {
        const sim = docs[i]?.reduce((sum, v, j) => sum + v * q[j], 0);
        if (Number.isFinite(sim) && sim >= 0.6) x.score += sim;
      });
    } catch { /* worker unavailable: retain lexical ranking */ }
  }
  return ranked.filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map(x => x.text);
}
