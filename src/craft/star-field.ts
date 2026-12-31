import type { Star } from './star-tree';
import { plateSeats } from './star-plate';

type Box = { x: number; y: number; w: number; h: number };
type Slot = { x: number; y: number; size: number; font: number; len: number; stretch: number; box: Box | null };
type Link = { a: number; b: number };
type Field = {
  radius: number;
  rings: number[];
  pos: Slot[];
  edges: (Link & { alt: boolean; d: string })[];
  D: number;
  cx: number;
  cy: number;
};

// Keep immutable topology and screen coordinates separate. The LRU never retains a plan or live stars.
const cache = new Map<string, Field>();
const length = (text: string, font: number) =>
  font * (text.replace('/', '').length * 0.56 + (text.includes('/') ? 0.29 : 0)) + 0.45;
export function field(stars: Star[], ratios: string[], width: number, height: number, desk: boolean, inset = 0) {
  const key = JSON.stringify([
    width,
    height,
    desk,
    inset,
    stars.map((v, i) => [v.depth, v.parents.map((p) => p.index), ratios[i].length, ratios[i].includes('/')]),
  ]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const result = distribute(stars, ratios, width, height, desk, inset);
  if (cache.size >= 6) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
function distribute(n: Star[], ratios: string[], width: number, height: number, desk: boolean, inset: number): Field {
  const N = n.length,
    E = n.flatMap((s) => s.parents.map((p) => ({ a: p.index, b: s.index })));
  const D = desk ? Math.round(width * 0.78) : width;
  const available = height - inset;
  const narrow = available < width * 1.3;
  const S = desk ? Math.min(2.04, height / 420) : Math.min(width / 386, 1.7, available / 430);
  const circular = N <= 120;
  const cx =
    desk && circular
      ? Math.round(Math.min(width * 0.4695, width * 0.785 - Math.min(height * 0.457, width * 0.34)))
      : D / 2;
  const cy = desk ? height * 0.5 : (available - (circular ? 66 : 71)) * 0.5;
  const range = Math.max(42, desk ? cy - 30 : cy - 86);
  const radius = Math.max(38, Math.min(desk ? Math.min(height * 0.457, width * 0.34) : width * 0.474, range));
  const plate = circular ? plateSeats(N, radius / S, desk ? 0 : range / S) : undefined;
  const tau = Math.PI * 2,
    near: number[][] = n.map(() => []);
  for (const { a, b } of E) {
    near[a].push(b);
    near[b].push(a);
  }
  const first = n.filter((u) => u.depth === 1).length;
  const xlim = desk ? (D * 0.5 - 53) / S : narrow || width > 655 ? (D / 2 - 28) / S : N > 80 ? 167 : (169 * 386) / 390,
    ylim = desk
      ? (height * 0.5 - 88) / S
      : narrow || width > 655
        ? Math.max(42, cy - 77) / S
        : N > 80
          ? 309.5
          : (309.5 * 386) / 390;
  const pitch = Math.sqrt((xlim * 2 * (ylim * 2)) / N);
  const scale = 386 / 1100;
  const base = n.map((t) => ({ x: t.x * scale, y: t.y * scale }));
  const orig = base.map((v) => Math.hypot(v.x, v.y));
  const xy = base.slice();
  if (plate) {
    xy.splice(0, N, ...plate.points);
  } else {
    // Hold the heart and direct inputs still. Scatter into the usable window.
    const P = [{ x: 0, y: 0 }];
    for (let i = 0; i < first; i++) {
      const r = Math.min(81, Math.max(38, pitch * 1.18, (first * pitch) / 6.1)),
        t = (tau * i) / first - 0.23;
      P.push({ x: Math.cos(t) * r, y: Math.sin(t) * r });
    }
    let seed = 109;
    const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    while (P.length < N) {
      let high = -1,
        best = { x: 0, y: 0 };
      for (let k = 0; k < (N < 80 ? 34 : 26); k++) {
        const x = (rand() * 2 - 1) * xlim,
          y = (rand() * 2 - 1) * ylim;
        if (k > 0 && (Math.abs(x) / xlim) ** 6 + (Math.abs(y) / ylim) ** 6 > 1.05) continue;
        let d = (pitch * 1.15 + Math.min(xlim - Math.abs(x), ylim - Math.abs(y))) ** 2;
        for (let l = 0; l < P.length; l++) {
          const b = P[l];
          d = Math.min(d, ((x - b.x) ** 2 + (y - b.y) ** 2) * (l ? 1 : 0.32));
          if (d <= high) break;
        }
        if (d > high) {
          best = { x, y };
          high = d;
        }
      }
      P.push(best);
    }
    for (let round = 0; round < 12; round++)
      for (let i = first + 1; i < N; i++) {
        const p = P[i];
        for (let j = 0; j < i; j++) {
          const q = P[j],
            dx = p.x - q.x,
            dy = p.y - q.y,
            d2 = dx * dx + dy * dy,
            min = pitch * (j === 0 ? 1.46 : 0.976);
          if (d2 > 0 && d2 < min * min) {
            const a = (min / Math.sqrt(d2) - 1) * (j <= first ? 0.83 : 0.43);
            p.x += a * dx;
            p.y += a * dy;
            if (j > first) {
              q.x -= a * dx;
              q.y -= a * dy;
            }
          }
        }
        p.x = Math.max(-xlim, Math.min(xlim, p.x));
        p.y = Math.max(-ylim, Math.min(ylim, p.y));
      }
    // Nearest vacant slot to the original topological fan. Order by depth.
    const pool = P.slice(first + 1);
    for (let i = 0; i <= first; i++) xy[i] = P[i];
    for (let i = first + 1; i < N; i++) {
      const b = base[i],
        tx = (b.x * xlim) / 172,
        ty = (b.y * ylim) / 172;
      let best = Infinity,
        chosen = 0;
      for (let j = 0; j < pool.length; j++) {
        const d = (tx - pool[j].x) ** 2 + (ty - pool[j].y) ** 2;
        if (d < best) {
          best = d;
          chosen = j;
        }
      }
      xy[i] = pool.splice(chosen, 1)[0];
    }
  }
  const slot = xy.slice(),
    rad = slot.map((p) => Math.hypot(p.x, p.y)),
    T = N * N,
    dist = new Float64Array(T);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < i; j++)
      dist[i * N + j] = dist[j * N + i] = (slot[i].x - slot[j].x) ** 2 + (slot[i].y - slot[j].y) ** 2;
  // Penalise long chords through occupied slots before routing. Use
  // dial units so phone and desktop see the same optimisation problem.
  const compact = !!plate && N <= 68;
  const travel = compact ? dist.slice() : dist;
  if (compact) {
    const unit = (411 * S) / radius;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < i; j++) {
        const p = slot[i],
          q = slot[j],
          dx = q.x - p.x,
          dy = q.y - p.y,
          d2 = dist[i * N + j];
        let cost = (Math.sqrt(d2) * unit) ** 1.75;
        for (let k = 0; k < N; k++) {
          if (k === i || k === j) continue;
          const x = slot[k].x - p.x,
            y = slot[k].y - p.y,
            t = (x * dx + y * dy) / d2;
          if (t <= 0 || t >= 1) continue;
          const gap = (k === 0 ? 66 : N <= 32 ? 35 : 25) - Math.sqrt((x - t * dx) ** 2 + (y - t * dy) ** 2) * unit;
          if (gap > 0) cost += 18 * gap * gap;
        }
        travel[i * N + j] = travel[j * N + i] = Math.round(cost);
      }
  }
  const radial = rad.map((r) => Math.round(Math.max(0, (r * S * 411) / radius - 151) ** 2 * 1.9));
  const direct = (i: number, k: number) => (compact && n[i].depth === 1 ? radial[k] : 0);
  const a = Int16Array.from(n, (v) => v.index);
  function delta(i: number, j: number) {
    const b = a[i],
      c = a[j];
    let s = 0;
    for (const k of near[i]) if (k !== j) s += travel[c * N + a[k]] - travel[b * N + a[k]];
    for (const k of near[j]) if (k !== i) s += travel[b * N + a[k]] - travel[c * N + a[k]];
    if (compact) s += direct(i, c) + direct(j, b) - direct(i, b) - direct(j, c);
    else if (N > 10) s += (plate ? 0.22 : 0.6) * (rad[c] - rad[b]) * (orig[j] - orig[i]);
    return s;
  }
  const swap = (i: number, j: number) => {
    const v = a[i];
    a[i] = a[j];
    a[j] = v;
  };
  const passes = N > 120 ? 5 : N > 80 ? 7 : 10;
  // Alternating sweeps, restrict exchanges across levels to nearby slots.
  for (let h = 0; h < passes; h++) {
    for (let q = 1; q < N; q++) {
      const i = h % 2 ? N - q : q;
      let best = -1,
        id = 0;
      for (let j = 1; j < N; j++) {
        if (i === j) continue;
        if (!plate) {
          if ((n[i].depth === 1) !== (n[j].depth === 1)) continue;
          if (n[i].depth !== n[j].depth && (Math.abs(n[i].depth - n[j].depth) > 2 || dist[a[i] * N + a[j]] > 140 ** 2))
            continue;
        }
        const cost = delta(i, j);
        if (cost < best) {
          id = j;
          best = cost;
        }
      }
      if (id) swap(i, id);
    }
  }
  if (N > 10 && N < 80) {
    let seed = 810,
      rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    function energy() {
      let sum = 0;
      for (const e of E) sum += travel[a[e.a] * N + a[e.b]] + direct(e.b, a[e.b]) / (n[e.b].parents.length || 1);
      return sum;
    }
    let best = a.slice(),
      low = energy();
    for (let cycle = 0; cycle < 6; cycle++) {
      const steps = N * 85;
      for (let l = 0; l < steps; l++) {
        const i = 1 + Math.floor(rand() * (N - 1)),
          j = 1 + Math.floor(rand() * (N - 1));
        if (i === j) continue;
        const cost = delta(i, j);
        if (
          cost < 0 ||
          rand() < Math.exp(-cost / (0.1 + (compact ? 23000 : pitch * pitch * 3.4) * (1 - l / steps) ** 3))
        )
          swap(i, j);
      }
      const score = energy();
      if (score < low) {
        best = a.slice();
        low = score;
      }
      a.set(best);
    }
  }
  // Bound crossing refinement to local neighbours and incident edges.
  if (N > 10 && N <= 120) {
    const crossCost = (i: number, j: number) => {
      let hits = 0;
      for (const l of [i, j])
        for (const v of near[l]) {
          if (v === i || v === j) continue;
          const p = slot[a[l]],
            q = slot[a[v]],
            x = q.x - p.x,
            y = q.y - p.y;
          for (let k = 0; k < E.length; k++) {
            const e = E[k];
            if (e.a === i || e.b === i || e.a === j || e.b === j || e.a === v || e.b === v) continue;
            const r = slot[a[e.a]],
              s = slot[a[e.b]];
            if (((r.x - p.x) * y - (r.y - p.y) * x) * ((s.x - p.x) * y - (s.y - p.y) * x) >= 0) continue;
            const h = s.x - r.x,
              g = s.y - r.y;
            if (((p.x - r.x) * g - (p.y - r.y) * h) * ((q.x - r.x) * g - (q.y - r.y) * h) < 0) hits++;
          }
        }
      return hits;
    };
    for (let h = 0; h < (N <= 80 ? 3 : 1); h++)
      for (let i = 1; i < N; i++)
        for (let j = 1; j < i; j++) {
          if (N > 32 && dist[a[i] * N + a[j]] > (N <= 80 ? 114 : 50) ** 2) continue;
          const d = delta(i, j);
          if (d > (compact ? 23000 : 13000)) continue;
          const c = crossCost(i, j);
          swap(i, j);
          if (d + 6400 * (crossCost(i, j) - c) >= 0) swap(i, j);
        }
  }
  const pos: Slot[] = n.map((u, i) => {
    const q = slot[a[i]],
      x = q.x * S,
      y = q.y * S * (desk || plate || narrow || width > 655 ? 1 : Math.max(40, cy - 77) / (ylim * S));
    let gap = 1e9;
    for (let j = 0; j < N; j++) if (j !== i) gap = Math.min(gap, dist[a[i] * N + a[j]]);
    let size: number, font: number;
    if (plate) {
      const r = (rad[a[i]] * S) / radius;
      const factor = radius / 411;
      const nominal =
        N <= 10
          ? !i
            ? 102
            : r < 0.56
              ? 70
              : 59
          : N <= 32
            ? !i
              ? 91
              : r < 0.45
                ? 62
                : r < 0.72
                  ? 52
                  : 46
            : N <= 68
              ? !i
                ? 78
                : r < 0.38
                  ? 52
                  : r < 0.59
                    ? 44
                    : r < 0.75
                      ? 39
                      : 36
              : !i
                ? 64
                : r < 0.3
                  ? 42
                  : r < 0.46
                    ? 36
                    : r < 0.58
                      ? 34
                      : 31;
      size = Math.min(nominal * factor * (desk ? 1 : N <= 32 ? 1.11 : 1.04), Math.sqrt(gap) * S * (i ? 0.69 : 0.77));
      font = desk
        ? N > 68
          ? 13
          : N > 32
            ? 14
            : !i
              ? 20
              : r < 0.45
                ? 17
                : 15
        : N > 68
          ? 9
          : N > 32
            ? 10
            : !i
              ? 14
              : r < 0.45
                ? 12
                : 10.5;
    } else {
      size =
        Math.min(
          !i ? (N > 150 ? 25 : 34) : u.depth === 1 ? 23 : N > 150 ? 14 : 17,
          Math.sqrt(gap) * (!i ? 0.78 : 0.53),
        ) * S;
      font = desk ? 15 : 9;
    }
    const len = ratios[i] ? length(ratios[i], font) : 0;
    return { x, y, size, font, len, stretch: 1, box: null };
  });
  if (plate && N > 2 && N <= 68) orient(pos, n, D);
  // Keep the single lower-right group within the free rectangle.
  reserveInk(pos, D, plate ? range : desk ? height / 2 - 65 : cy - 76);
  const labels = pos.filter((p) => p.len);
  labels.forEach((p) => fit(p, pos, D));
  // Trade a seat with one nearby unlabelled peer if another star pinches the type.
  for (const p of labels)
    if (labels.length < N && labels.length < 100 && p.stretch < 0.72) {
      const i = pos.indexOf(p);
      if (n[i].depth < 2) continue;
      const swap = (q: Slot) => {
        [p.x, q.x] = [q.x, p.x];
        [p.y, q.y] = [q.y, p.y];
      };
      const candidates = pos
        .filter((q, j) => !q.len && q.size === p.size && n[j].depth >= 2 && Math.hypot(q.x - p.x, q.y - p.y) < 55 * S)
        .sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y));
      const floor = labels.map((u) => Math.min(u.stretch, 0.72));
      for (const q of candidates) {
        swap(q);
        labels.forEach((p) => fit(p, pos, D));
        if (labels.every((u, j) => u.stretch >= floor[j]) && p.stretch >= 0.74) break;
        swap(q);
        labels.forEach((p) => fit(p, pos, D));
      }
    }
  return { pos, D, cx, cy, radius, rings: plate?.rings ?? [], edges: wire(pos, E, D, available, desk, cy, S) };
}

// Rotation and reflection preserve distances. Anchor the busiest direct
// input on the right in both views, then favour space for long readings.
function orient(pos: Slot[], stars: Star[], D: number) {
  const weight = (s: Star) => s.children.reduce((w, c) => w + Number(!!pos[c.index].len), 0);
  const anchor = stars[0].children.slice().sort((a, b) => weight(b) - weight(a))[0];
  if (!anchor) return;
  const branch = anchor.children.slice().sort((a, b) => weight(b) - weight(a))[0];
  const origin = pos.map(({ x, y }) => ({ x, y }));
  const rotate = (turn: number, sign: number) => {
    const cos = Math.cos(turn),
      sin = Math.sin(turn);
    for (let i = 1; i < pos.length; i++) {
      const { x, y } = origin[i];
      pos[i].x = x * cos - sign * y * sin;
      pos[i].y = x * sin + sign * y * cos;
    }
  };
  const p = origin[anchor.index];
  const phase = Math.atan2(p.y, p.x);
  let best = Infinity,
    angle = 0,
    hand = 1;
  for (const sign of [-1, 1])
    for (let k = -5; k <= 5; k++) {
      const turn = 0.25 - sign * phase + k * 0.146;
      rotate(turn, sign);
      let score = k * k * 0.009;
      if (branch && weight(branch) > 0 && pos[branch.index].y < pos[anchor.index].y) score += 0.4;
      for (const t of pos)
        if (t.len) {
          fit(t, pos, D);
          score += (1 - t.stretch) ** 2 * 10;
        }
      if (score < best) {
        best = score;
        angle = turn;
        hand = sign;
      }
    }
  rotate(angle, hand);
}

function wire(pos: Slot[], E: Link[], D: number, available: number, desk: boolean, cy: number, S: number) {
  const N = pos.length;
  const f = 1100 / D,
    pt = (x: number, y: number) => (x * f).toFixed(1) + ' ' + (y * f).toFixed(1);
  const offsets = [0, 6, -6, 13, -13, 23, -23, 36, -36, 53, -53, 74, -74];
  const seen = new Set(),
    edges = [];
  // Rasterize obstacles once. Testing a trial curve or a narrow lane now costs
  // a single lookup per sample regardless of the number of nearby stars.
  const cell = Math.max(1, S),
    cols = Math.ceil(D / cell) + 2,
    rows = Math.ceil(available / cell) + 2;
  const grid = new Int16Array(cols * rows);
  const col = (x: number) => Math.floor((x + D / 2) / cell),
    row = (y: number) => Math.floor((y + cy) / cell);
  for (let i = 0; i < N; i++) {
    const p = pos[i],
      r = p.size * 0.5 + 2 * S,
      b = p.box;
    const left = col(p.x - r),
      right = col(p.x + Math.max(r, b ? b.w + p.size * 0.1 + 2 * S : 0));
    const last = row(p.y + Math.max(r, b ? p.font + p.size * 0.2 + 2 * S : 0));
    for (let j = row(p.y - r); j <= last; j++)
      for (let k = left; k <= right; k++) {
        const x = (k + 0.5) * cell - D / 2 - p.x,
          y = (j + 0.5) * cell - cy - p.y;
        if (
          x * x + y * y > r * r &&
          (!b ||
            x < p.size * 0.1 - 1.5 * S ||
            x > p.size * 0.1 + b.w + 1.5 * S ||
            y < p.size * 0.2 - 1.5 * S ||
            y > p.size * 0.2 + p.font + 1.5 * S)
        )
          continue;
        const at = j * cols + k;
        grid[at] = grid[at] ? -1 : i + 1;
      }
  }
  // A shared edge can need to leave its straight corridor entirely. Only
  // flood the raster for curves that failed all local bends. Reuse storage.
  let queue: Int32Array | undefined, back: Int32Array | undefined;
  function detour(e: Link) {
    const p = pos[e.a],
      q = pos[e.b];
    const start = row(p.y) * cols + col(p.x),
      end = row(q.y) * cols + col(q.x);
    const prev = (back ??= new Int32Array(grid.length));
    const next = (queue ??= new Int32Array(grid.length));
    prev.fill(-1);
    const clear = (k: number) => {
      const owner = grid[k];
      if (!owner || owner === e.a + 1 || owner === e.b + 1) return true;
      if (owner !== -1) return false;
      const x = ((k % cols) + 0.5) * cell - D / 2,
        y = (Math.floor(k / cols) + 0.5) * cell - cy;
      return !pos.some((z, i) => {
        if (i === e.a || i === e.b) return false;
        const b = z.box;
        return (
          (x - z.x) ** 2 + (y - z.y) ** 2 < (z.size / 2 + cell) ** 2 ||
          (!!b && x > b.x - cell && x < b.x + b.w + cell && y > b.y - cell && y < b.y + b.h + cell)
        );
      });
    };
    // Prioritise cells near the destination. This avoids flooding an
    // entire quadrant for each blocked wire on dense, shared graphs.
    const buckets = new Int32Array(rows + cols).fill(-1);
    const tx = end % cols,
      ty = Math.floor(end / cols);
    let nearest = 0;
    buckets[0] = start;
    next[start] = -1;
    prev[start] = start;
    const offsets = [1, -1, cols, -cols, cols + 1, cols - 1, 1 - cols, -1 - cols];
    const bottom = row(available - cy - (desk ? 24 : 119)) * cols;
    while (prev[end] < 0) {
      while (nearest < buckets.length && buckets[nearest] < 0) nearest++;
      if (nearest === buckets.length) return;
      const k = buckets[nearest];
      buckets[nearest] = next[k];
      for (let j = 0; j < 8; j++) {
        const h = k + offsets[j];
        if (h < cols * 2 || h >= bottom || h % cols < 2 || h % cols >= cols - 3 || prev[h] >= 0 || !clear(h)) continue;
        prev[h] = k;
        const rank = Math.abs((h % cols) - tx) + Math.abs(Math.floor(h / cols) - ty);
        next[h] = buckets[rank];
        buckets[rank] = h;
        nearest = Math.min(nearest, rank);
      }
    }
    const points = [];
    for (let k = end; k !== start; k = prev[k]) points.push(k);
    points.push(start);
    const visible = (a: number, b: number) => {
      const x = a % cols,
        y = Math.floor(a / cols),
        dx = (b % cols) - x,
        dy = Math.floor(b / cols) - y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let i = 1; i < steps; i++)
        if (!clear(Math.round(y + (dy * i) / steps) * cols + Math.round(x + (dx * i) / steps))) return false;
      return true;
    };
    let path = '';
    for (let i = points.length - 1; i > 0;) {
      let j = i - 1;
      while (j > 0 && visible(points[i], points[j - 1])) j--;
      const k = points[j];
      if (j) path += 'L' + pt(((k % cols) + 0.5) * cell - D / 2, (Math.floor(k / cols) + 0.5) * cell - cy);
      i = j;
    }
    return path + 'L';
  }
  for (const e of E) {
    const p = pos[e.a],
      q = pos[e.b],
      x = p.x,
      y = p.y,
      dx = q.x - x,
      dy = q.y - y,
      L = Math.sqrt(dx * dx + dy * dy) || 1;
    let lo = 1e9,
      mx = 0,
      my = 0,
      bend = 0,
      swing = 0;
    const steps = Math.ceil(L / (2 * S));
    const turn = N <= 120 ? Math.min(40, (L * (e.a ? 0.21 : 0.31)) / S) * (x * dy - y * dx > 0 ? -1 : 1) : 0;
    for (let trial = 0; trial < offsets.length * 3; trial++) {
      const k = turn && trial < 2 ? turn * (trial ? -1 : 1) : offsets[(trial - (turn ? 2 : 0)) % offsets.length],
        skew = trial < 13 ? 0 : trial < 26 ? 1 : -1;
      if (skew && lo < 10) break;
      if (Math.abs(k) * S > L * 0.8) continue;
      const h = k * S,
        X = x + dx / 2 - (dy * h) / L,
        Y = y + dy / 2 + (dx * h) / L;
      let cost = turn && trial < 2 ? trial * 0.001 : (turn ? 0.01 : 0) + Math.abs(k) * 0.055 + (skew ? 1 : 0);

      for (let j = 1; j < steps && cost < lo; j++) {
        const t = j / steps,
          g = 2 * t * (1 - t),
          bump = g * h * (1 + skew * 2.8 * (2 * t - 1)),
          u = x + t * dx - (bump * dy) / L,
          v = y + t * dy + (bump * dx) / L;
        if (Math.abs(u) > D / 2 - 2 || v + cy < 8 || v + cy > available - (desk ? 30 : 124)) {
          cost += 200;
          break;
        }
        const owner = grid[row(v) * cols + col(u)];
        if (owner && owner !== e.a + 1 && owner !== e.b + 1) cost += 18;
      }
      if (cost < lo) {
        lo = cost;
        mx = X;
        my = Y;
        bend = h;
        swing = skew;
      }
      if (lo === 0) break;
    }
    const ctrl = (k: number, h: number) => pt(x + dx * k - (dy * h) / L, y + dy * k + (dx * h) / L);
    let curve = swing
      ? 'C' +
        ctrl(1 / 3, ((bend * 2) / 3) * (1 - 2.8 * swing)) +
        ' ' +
        ctrl(2 / 3, ((bend * 2) / 3) * (1 + 2.8 * swing))
      : 'Q' + pt(mx, my);
    if (lo > 9) curve = detour(e) ?? curve;
    edges.push({ a: e.a, b: e.b, alt: seen.has(e.b), d: 'M' + pt(x, y) + curve + ' ' + pt(q.x, q.y) });
    seen.add(e.b);
  }

  return edges;
}

function fit(p: Slot, pos: Slot[], D: number) {
  const x = p.x + 0.1 * p.size,
    y = p.y + 0.2 * p.size;
  let w = D / 2 - x - 3;
  for (const q of pos)
    if (q !== p) {
      const r = q.size * 0.5 + 0.8;
      if (q.x > x && q.y + r > y && q.y - r < y + p.font) w = Math.min(w, q.x - x - r);
      if (q.x > x && q.len && Math.abs(y - q.y - q.size * 0.2) < p.font + 0.3)
        w = Math.min(w, q.x + q.size * 0.1 - x - 1);
    }
  p.stretch = Math.min(1, Math.max(0.01, w / p.len));
  p.box = { x, y, w: p.len * p.stretch, h: p.font };
}

// Inventory changes resize the ink only. Never move a user's target under their finger.
export function refit(f: Field, ratios: string[]) {
  const pos = f.pos.map((p, i) => ({ ...p, len: ratios[i] ? length(ratios[i], p.font) : 0 }));
  return pos.map((p) => {
    if (p.len) fit(p, pos, f.D);
    return p.stretch;
  });
}

// A diagonal neighbour must clear both the icon and its lower-right digits.
// Resolve only violating pairs, preserving the root and the assigned sectors.
function reserveInk(pos: Slot[], D: number, limit: number) {
  const bottom = Math.max(40, limit);
  const right = D / 2 - 5;
  const widths = pos.map((p) => Math.min(p.len, Math.max(10, Math.min(18, p.len * 0.57))));
  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i],
        r = p.size * 0.5;
      const x0 = p.x + 0.1 * p.size,
        y0 = p.y + 0.2 * p.size;
      for (let j = 0; j < pos.length; j++) {
        const q = pos[j],
          dx = q.x - p.x,
          dy = q.y - p.y;
        if (i === j || Math.abs(dx) > r + q.size * 0.5 + 25 || Math.abs(dy) > r + q.size * 0.5 + 18) continue;
        const push = (x: number, y: number) => {
          const w = i ? (j ? 0.5 : 1) : 0;
          p.x -= w * x;
          p.y -= w * y;
          q.x += (1 - w) * x;
          q.y += (1 - w) * y;
          moved = true;
        };
        const min = r + q.size * 0.5 + 2,
          d2 = dx * dx + dy * dy;
        if (d2 < min * min && d2 > 0) {
          const a = min / Math.sqrt(d2) - 1;
          push(a * dx, a * dy);
          continue;
        }
        if (!p.len || q.x + q.size * 0.5 + 1 <= x0) continue;
        const gap = q.size * 0.5 + 1;
        const x = x0 + widths[i] + gap - q.x,
          y = y0 + p.font + gap - q.y,
          t = q.y + gap - y0;
        if (x > 0 && y > 0 && t > 0) {
          if (q.x + gap - x0 < Math.min(x, y, t)) push(x0 - gap - q.x, 0);
          else if (x < Math.min(y, t) + 1) push(x, 0);
          else push(0, y < t ? y : -t);
        }
      }
      const lim = right - Math.max(r, p.size * 0.1 + widths[i]);
      p.x = Math.max(-right + r, Math.min(lim, p.x));
      p.y = Math.max(-bottom, Math.min(bottom, p.y));
    }
    if (!moved) break;
  }
}
