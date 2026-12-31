import { upstream, type Star } from './star-tree';

// Filter occurrences, not item IDs. Keep the original graph intact for recipe
// validation, full exploration and restoring selection across a mode change.
export function starView(full: Star[], readings: string[], demand: boolean) {
  const source = demand ? full.filter((s) => !s.index || readings[s.index] !== '') : full;
  if (source.length === full.length) return { stars: full, source };
  const stars: Star[] = source.map((s, index) => ({
    ...s,
    index,
    parent: undefined,
    parents: [],
    children: [],
  }));
  const bySource = new Map(source.map((s, i) => [s, stars[i]]));
  const kept = (nodes: Star[]) => nodes.flatMap((s) => bySource.get(s) ?? []);
  stars.forEach((s, i) => {
    s.parents = kept(source[i].parents);
    s.children = kept(source[i].children);
  });
  // A visible island has no path to the centre. Never shortcut a hidden parent.
  const queue = [stars[0]];
  for (const s of queue)
    for (const c of s.children)
      if (!c.parent) {
        c.parent = s;
        c.depth = s.depth + 1;
        queue.push(c);
      }
  for (const s of stars)
    if (s.backs) {
      s.backs = s.backs.map((back) => {
        const target = bySource.get(upstream(source[s.index], back.up));
        let up = 0;
        for (let p: Star | undefined = s; p; p = p.parent, up++) if (p === target) return { ...back, up };
        return { ...back, up: 0 };
      });
    }
  return { stars, source };
}
