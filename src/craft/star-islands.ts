import type { Star } from './star-tree';

type Point = { x: number; y: number };
export type Link = { a: number; b: number };
const { min, max, abs, sqrt, sin, cos } = Math;
const sq = (x: number) => x * x;
const clamp = (a: number, x: number, b: number) => max(a, min(x, b));
const dist = (a: Point, b: Point) => sqrt(sq(a.x - b.x) + sq(a.y - b.y));
const side = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crosses = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

// Only contract neighbours for the purpose of positioning. The directed
// recipe graph, its BFS parents and repeated item occurrences stay intact.
export function cluster(n: number, edges: Link[]) {
  const target = max(1, Math.round(0.8 * sqrt(n))),
    cap = Math.ceil((n / target) * 1.65);
  const groups = Array.from({ length: n }, (_, i) => [i]),
    group = groups.map((_, i) => i);
  const near: number[][] = groups.map(() => []);
  for (const { a, b } of edges) {
    near[a].push(b);
    near[b].push(a);
  }
  // Normalize by degree so that ubiquitous materials do not absorb every branch.
  const weights = edges.map(({ a, b }) => 1 / sqrt(near[a].length * near[b].length));
  const totals = new Float64Array(n * n);
  while (groups.length > target) {
    let best = 0,
      pair = -1;
    for (let k = 0; k < edges.length; k++) {
      const { a, b } = edges[k],
        i = group[a],
        j = group[b];
      if (i !== j) totals[min(i, j) * n + max(i, j)] += weights[k];
    }
    for (const { a, b } of edges) {
      const i = group[a],
        j = group[b],
        key = min(i, j) * n + max(i, j);
      if (!totals[key]) continue;
      const l = groups[i].length,
        r = groups[j].length;
      const score = totals[key] / (l * r) ** 0.57 / max(1, ((l + r) / cap) ** 6);
      totals[key] = 0;
      if (score > best || (score === best && key < pair)) {
        best = score;
        pair = key;
      }
    }
    if (pair < 0) break;
    const i = Math.floor(pair / n),
      j = pair % n;
    groups[i].push(...groups[j]);
    groups.splice(j, 1);
    groups.forEach((row, k) => row.forEach((i) => (group[i] = k)));
  }
  return { groups, group, near };
}

export function islands(stars: Star[], edges: Link[], W: number, H: number, desk: boolean) {
  const n = stars.length,
    { groups, group, near } = cluster(n, edges),
    K = groups.length;
  const X = W / 2,
    Y = H / 2,
    pitch = sqrt((W * H) / n),
    unit = pitch * 0.59;
  const adj: number[][] = groups.map(() => []);
  for (const { a, b } of edges)
    if (group[a] !== group[b]) {
      adj[group[a]].push(group[b]);
      adj[group[b]].push(group[a]);
    }
  // A small, fixed search on the contracted graph. Leave a gap between
  // silhouettes and let heavily connected islands approach one another.
  function propose(seed: number) {
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const centers = groups.map((row) => ({
      r: pitch * (sqrt(row.length) * 0.35 + 0.57),
      x: (random() - 0.5) * W,
      y: (random() - 0.5) * H,
    }));
    function cost(i: number) {
      const u = centers[i],
        r = u.r;
      let c = 20 * (sq(max(0, abs(u.x) + 0.8 * r - X)) + sq(max(0, abs(u.y) + 0.8 * r - Y)));
      for (let j = 0; j < K; j++) if (i !== j) c += 21 * sq(max(0, centers[j].r + r - dist(u, centers[j])));
      for (const j of adj[i]) c += sq(dist(u, centers[j])) * 1.3;
      return c + (i === 0 ? 1.35 : 0.038) * (sq(u.x) + sq(u.y)) + 0.07 * sq(u.x / X + u.y / Y) * r * r;
    }
    const rounds = K === 1 ? 0 : min(4000, 385 * K);
    for (let t = 0; t < rounds; t++) {
      const i = Math.floor(random() * K),
        u = centers[i],
        x = u.x,
        y = u.y,
        was = cost(i),
        cool = (1 - t / rounds) ** 2;
      const step = (0.014 + cool * 2) * unit * sqrt(n / K);
      u.x = clamp(-X, x + (random() - 0.5) * step, X);
      u.y = clamp(-Y, y + (random() - 0.5) * step, Y);
      if (cost(i) - was > ((-Math.log(random()) * cool * cool * unit * unit * n) / K) * 2) {
        u.x = x;
        u.y = y;
      }
    }
    const pts = stars.map((_, i) => {
      const u = centers[group[i]];
      return { x: u.x + u.r * (random() - 0.5), y: u.y + u.r * (random() - 0.5), dx: 0, dy: 0 };
    });
    const axes = groups.map((_, i) => ({ x: cos(1.85 * i + 0.55), y: sin(1.85 * i + 0.55) }));
    // Anisotropic gravity gives neighbouring groups distinct orientations.
    // In a tall, dense field give branches longer to settle along the long axis.
    const tall = !desk && !small;
    const passes = tall ? 88 : 55;
    for (let k = 0; k < passes; k++) {
      const step = 0.25 * (1 - k / (passes + 15));
      for (let i = 0; i < n; i++) {
        const p = pts[i],
          u = centers[group[i]],
          axis = axes[group[i]],
          x = p.x - u.x,
          y = p.y - u.y,
          h = x * axis.x + y * axis.y;
        p.dx = -0.145 * (x - 0.6 * h * axis.x);
        p.dy = -0.145 * (y - 0.6 * h * axis.y);
        if (!i) {
          p.dx -= p.x * 0.2;
          p.dy -= p.y * 0.2;
        }
      }
      for (const { a, b } of edges) {
        const p = pts[a],
          q = pts[b],
          d = dist(p, q),
          w = group[a] !== group[b] ? 0.052 : 0.28;
        const force = w * (1 - (unit * 0.96) / max(d, 1)),
          dx = (q.x - p.x) * force,
          dy = (q.y - p.y) * force;
        p.dx += dx;
        p.dy += dy;
        q.dx -= dx;
        q.dy -= dy;
      }
      for (let i = 1; i < n; i++) {
        const p = pts[i];
        for (let j = 0; j < i; j++) {
          const q = pts[j],
            x = p.x - q.x,
            y = p.y - q.y,
            d2 = x * x + y * y;
          if (d2 > 10 * unit * unit) continue;
          const d = sqrt(d2) || 0.01,
            L = unit * ((group[i] === group[j] ? 0.98 : 2.62) + (j === 0 ? 0.32 : 0));
          const force = (max(0, L - d) * (tall ? 1.22 : 1.55) + 0.038 * max(0, 2.2 * unit - d)) / d;
          p.dx += force * x;
          p.dy += force * y;
          q.dx -= force * x;
          q.dy -= force * y;
        }
      }
      for (const p of pts) {
        p.x = clamp(-X, p.x + step * clamp(-unit, p.dx, unit), X);
        p.y = clamp(-Y, p.y + step * clamp(-unit, p.dy, unit), Y);
      }
    }
    // Keep tiny constellations compact. Do not stretch a line into a full screen.
    for (const key of ['x', 'y'] as const) {
      const lo = min(...pts.map((p) => p[key])),
        hi = max(...pts.map((p) => p[key]));
      const extent = (key === 'x' ? W : H) * min(1, 0.79 + n / 460, sqrt(n / 26));
      const factor = min(1.55, extent / max(1, hi - lo));
      for (const p of pts) p[key] = (p[key] - (hi + lo) / 2) * factor;
    }
    return pts;
  }
  function score(pts: Point[]) {
    let value = dist(pts[0], { x: 0, y: 0 }) / unit,
      closest = unit;
    for (let i = 0; i < n; i++) {
      const p = pts[i],
        margin = unit * (i ? 0.4 : 0.65);
      value += (10 * (max(0, abs(p.x) + margin - X) + max(0, abs(p.y) + margin - Y))) / unit;
      for (let j = 0; j < i; j++) {
        const d = dist(p, pts[j]);
        closest = min(closest, d);
        value += sq(max(0, 1 - d / unit)) * 5;
      }
    }
    for (let i = 0; i < edges.length; i++) {
      const { a, b } = edges[i],
        u = pts[a],
        v = pts[b];
      value += sq(dist(u, v) / unit) * (group[a] === group[b] ? 0.05 : 0.09);
      for (let j = 0; j < i; j++) {
        const t = edges[j];
        if (crosses(u, v, pts[t.a], pts[t.b])) value++;
      }
      // Penalize doubling back along an actual visible parent chain.
      const parent = stars[a].parent;
      if (parent) {
        const p = pts[parent.index];
        if (dist(p, v) < max(dist(u, p), dist(u, v))) value += 2;
        for (let s: Star | undefined = parent; s?.parent; s = s.parent)
          if (crosses(u, v, pts[s.index], pts[s.parent.index])) value += 8;
      }
    }
    return value + 12 * (1 - closest / unit);
  }
  function refine(pts: Point[]) {
    // Resolve local tangles by exchanging nearby seats within one group.
    function energy(i: number, j: number, ceiling = Infinity) {
      let c = 0;
      for (const u of [i, j])
        for (const v of near[u]) {
          if (v === i || v === j) continue;
          const p = pts[u],
            q = pts[v],
            d = dist(p, q);
          c += (d / unit) * (v === 0 ? 1.7 : 1);
          for (let s = 0; s < edges.length; s++) {
            const e = edges[s];
            if (crosses(p, q, pts[e.a], pts[e.b])) c += small ? 2.4 : 1.16;
          }
          if (c >= ceiling) return c;
          for (let k = 0; k < n; k++) {
            const t = pts[k];
            if ((t.x - p.x) * (t.x - q.x) + (t.y - p.y) * (t.y - q.y) < 0 && abs(side(p, q, t)) < d * unit * 0.34)
              c += 0.8;
          }
        }
      return c;
    }
    for (let pass = 0; pass < 2; pass++)
      for (let i = 1; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          if (group[i] !== group[j] || dist(pts[i], pts[j]) > unit * 2.25) continue;
          const a = pts[i],
            b = pts[j],
            before = energy(i, j);
          pts[i] = b;
          pts[j] = a;
          if (energy(i, j, before - 0.01) >= before - 0.01) {
            pts[i] = a;
            pts[j] = b;
          }
        }
  }
  // Small graphs can afford to compare refined alternatives. Dense fields
  // only refine the winning candidate, bounding the expensive pair search.
  const small = n <= 64 && edges.length <= 100;
  let pts = propose(385 + K);
  if (small) refine(pts);
  let best = score(pts);
  for (let t = 1; t < (small ? 5 : 3); t++) {
    const other = propose(385 + K + t);
    if (small) refine(other);
    const s = score(other);
    if (s < best) {
      best = s;
      pts = other;
    }
  }
  if (!small) refine(pts);
  const base = clamp(desk ? 19 : 12, pitch * 0.405, desk ? 56 : 31);
  const font = desk ? clamp(12, pitch * 0.15, 15) : clamp(9, pitch * 0.16, 11);
  const pos = pts.map(({ x, y }, i) => {
    const degree = near[i].length;
    const size =
      i === 0 ? base * 1.72 : base * clamp(0.86, 0.82 + 0.06 * degree + (stars[i].depth === 1 ? 0.11 : 0), 1.19);
    return { x, y, size, font, group: group[i], hub: degree >= 4 };
  });
  return { pos, groups, pitch };
}
