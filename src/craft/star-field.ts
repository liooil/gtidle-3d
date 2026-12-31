import type { Star } from './star-tree';
import { islands, type Link } from './star-islands';

type Box = { x: number; y: number; w: number; h: number };
type Slot = {
  group: number;
  hub: boolean;
  x: number;
  y: number;
  size: number;
  font: number;
  len: number;
  stretch: number;
  box: Box | null;
};

type Field = {
  groups: number[][];
  available: number;
  desk: boolean;
  scale: number;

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
export const compactHeader = (n: number, width: number) => n > 68 || width < 1110;

export function field(
  stars: Star[],
  ratios: string[],
  width: number,
  height: number,
  desk: boolean,
  inset = 0,
  demand = false,
) {
  const key = JSON.stringify([
    width,
    height,
    desk,
    inset,
    demand,
    stars.map((v, i) => [
      v.id,
      v.depth,
      v.parent?.index,
      v.parents.map((p) => p.index),
      ratios[i].length,
      ratios[i].includes('/'),
    ]),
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

function distribute(
  stars: Star[],
  ratios: string[],
  width: number,
  height: number,
  desk: boolean,
  inset: number,
): Field {
  const available = height - inset,
    D = desk ? Math.round(width * (width <= 1160 ? 0.74 : 0.78)) : width;
  const cx = D / 2,
    cy = desk ? available / 2 : (available - 66) / 2;
  // Reserve the header, bottom sheet and history controls before packing.
  const limit = Math.max(36, cy - (desk ? 58 : 72));
  const W = Math.max(60, D - (desk ? 94 : 44)),
    H = Math.max(60, 2 * limit - (desk ? 60 : 30));
  const links = stars.flatMap((s) => s.parents.map((p) => ({ a: p.index, b: s.index })));
  const { pos: points, groups, pitch } = islands(stars, links, W, H, desk);
  const pos: Slot[] = points.map((p, i) => ({
    ...p,
    len: ratios[i] ? length(ratios[i], p.font) : 0,
    box: null,
    stretch: 1,
  }));
  const pitchFloor = Math.min(desk ? 130 : 67, pitch * 0.74, desk ? pitch * 0.65 : Math.max(23.4, pitch * 0.59));
  // Match the desktop two-row title and mode switch. The compact header
  // already fits in the common 58 px margin.
  const header =
    desk && !compactHeader(stars.length, width)
      ? { x: width * 0.033 + 181 - D / 2, y: height * 0.05 + 88 - cy }
      : undefined;
  separate(pos, pitchFloor, desk, D, limit, header);
  reserveInk(pos, D, limit, desk, pitch, header);
  for (const p of pos) if (p.len) fit(p, pos, D);
  const scale = desk ? 1.2 : 0.82;
  return { pos, groups, D, cx, cy, available, desk, scale, edges: wire(pos, links, D, available, desk, cy, scale) };
}

type Header = { x: number; y: number } | undefined;
function separate(pos: Slot[], floor: number, desk: boolean, D: number, limit: number, header: Header) {
  for (let pass = 0; pass < 38; pass++) {
    let change = 0;
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i];
      for (let j = 0; j < i; j++) {
        const q = pos[j],
          dx = q.x - p.x,
          dy = q.y - p.y;
        const gap = Math.max(floor, (p.size + q.size) * 0.5 + (desk ? 9 : 5) + (j === 0 ? q.size * 0.13 : 0));
        if (Math.abs(dx) >= gap || Math.abs(dy) >= gap) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= gap) continue;
        change = Math.max(change, gap - d);
        const step = ((gap - d) * 0.5) / (d || 1),
          x = (d ? dx : 1) * step,
          y = dy * step;
        p.x -= x;
        p.y -= y;
        q.x += x;
        q.y += y;
      }
      constrain(p, D, limit, desk, 0, header);
    }
    if (change < 0.05) break;
  }
}
function constrain(p: Slot, D: number, limit: number, desk: boolean, ink: number, header: Header) {
  const r = p.size * 0.5,
    right = D / 2 - 6;
  p.x = Math.max(-right + r, Math.min(right - Math.max(r, 0.2 * r + ink), p.x));
  const bottom = desk && p.x < -D / 2 + 175 ? limit - 44 : limit;
  const top = header && p.x - r < header.x ? Math.max(-limit + 1.45 * r, header.y + r) : -limit + 1.45 * r;
  p.y = Math.max(top, Math.min(bottom - Math.max(1.35 * r, 0.4 * r + p.font), p.y));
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
    const turns: { x: number; y: number }[] = [p];
    for (let i = points.length - 1; i > 0;) {
      let j = i - 1;
      while (j > 0 && visible(points[i], points[j - 1])) j--;
      const k = points[j];
      if (j) turns.push({ x: ((k % cols) + 0.5) * cell - D / 2, y: (Math.floor(k / cols) + 0.5) * cell - cy });
      i = j;
    }
    turns.push(q);
    // Trim a corner only when the entire quadratic stays in a clear lane.
    let path = '';
    for (let i = 1; i < turns.length - 1; i++) {
      const a = turns[i - 1],
        b = turns[i],
        c = turns[i + 1];
      let corner = 'L' + pt(b.x, b.y);
      for (const t of [0.48, 0.25, 0.1]) {
        const dx = t * (a.x - b.x),
          dy = t * (a.y - b.y),
          ex = t * (c.x - b.x),
          ey = t * (c.y - b.y);
        const steps = Math.ceil((2 * (Math.hypot(dx, dy) + Math.hypot(ex, ey))) / cell);
        let safe = true;
        for (let k = 0; k <= steps; k++) {
          const u = k / steps,
            v = 1 - u;
          if (!clear(row(b.y + v * v * dy + u * u * ey) * cols + col(b.x + v * v * dx + u * u * ex))) {
            safe = false;
            break;
          }
        }
        if (safe) {
          corner = 'L' + pt(b.x + dx, b.y + dy) + 'Q' + pt(b.x, b.y) + ' ' + pt(b.x + ex, b.y + ey);
          break;
        }
      }
      path += corner;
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
    const turn = Math.min(35, (L * 0.18) / S) * Math.max(0, 1 - N / 170) * (x * dy - y * dx > 0 ? -1 : 1);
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
      if (q.x + q.size * 0.1 > x && q.len && Math.abs(y - q.y - q.size * 0.2) < p.font + 0.3)
        w = Math.min(w, q.x + q.size * 0.1 - x - 1);
    }
  p.stretch = Math.min(1, Math.max(0.01, w / p.len));
  p.box = { x, y, w: p.len * p.stretch, h: p.font };
}

// Inventory changes resize the ink only. Never move a user's target under their finger.
export function refit(f: Field, ratios: string[], apply?: (edge: Link, d: string) => void) {
  const sizes = ratios.map((s, i) => (s ? length(s, f.pos[i].font) : 0));
  const same = sizes.every((size, i) => size === f.pos[i].len);
  const pos = same ? f.pos : f.pos.map((p, i) => ({ ...p, len: sizes[i], box: null, stretch: 1 }));
  if (!same) for (const p of pos) if (p.len) fit(p, pos, f.D);
  if (apply) {
    // A Bézier lies inside the bounds of its controls. Recheck only paths
    // whose original bounds meet newly occupied space, restoring the rest.
    const grown = same ? [] : pos.filter((p, i) => (p.box?.w ?? 0) > (f.pos[i].box?.w ?? 0));
    const affected = grown.length
      ? f.edges.filter((e) => {
          const v = e.d.match(/[-.\d]+/g)!.map(Number);
          let l = Infinity,
            r = -Infinity,
            t = Infinity,
            b = -Infinity;
          for (let i = 0; i < v.length; i += 2) {
            const x = (v[i] * f.D) / 1100,
              y = (v[i + 1] * f.D) / 1100;
            l = Math.min(l, x);
            r = Math.max(r, x);
            t = Math.min(t, y);
            b = Math.max(b, y);
          }
          return grown.some((p) => {
            if (p === pos[e.a] || p === pos[e.b]) return false;
            const m = p.box!;
            return r > m.x - 2 && l < m.x + m.w + 2 && t < m.y + m.h + 2 && b > m.y - 2;
          });
        })
      : [];
    const rerouted = affected.length ? wire(pos, affected, f.D, f.available, f.desk, f.cy, f.scale) : [];
    let j = 0;
    for (const e of f.edges) apply(e, e === affected[j] ? rerouted[j++].d : e.d);
  }
  return pos.map((p) => p.stretch);
}

// A diagonal neighbour must clear both the icon and its lower-right digits.
// Resolve only violating pairs, keeping the assigned islands.
function reserveInk(pos: Slot[], D: number, limit: number, desk: boolean, pitch: number, header: Header) {
  // Even an empty reading can become a live inventory count without a reflow.
  const widths = pos.map((p) => Math.min(Math.max(11, p.len * 0.58), 23, pitch * 0.62));
  const neighbors = pos.map(() => [] as number[]);
  for (let pass = 0; pass < 58; pass++) {
    // Refresh a generous neighbourhood periodically. A final full pass
    // verifies that displacement hasn't introduced a new adjacent pair.
    const scan = pass % 6 === 0 || pass === 57;
    if (scan)
      for (let i = 0; i < pos.length; i++) {
        const nearby = neighbors[i],
          p = pos[i];
        nearby.length = 0;
        for (let j = 0; j < pos.length; j++) {
          const q = pos[j],
            reach = (p.size + q.size) * 0.5 + 45;
          if (i !== j && Math.abs(q.x - p.x) < reach && Math.abs(q.y - p.y) < reach) nearby.push(j);
        }
      }
    // On short, crowded screens relieve horizontal pressure before the last passes.
    const clearance = pass < 24 ? 1 : pass < 40 ? 0.86 : 0.72;
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i],
        r = p.size * 0.5;

      for (const j of neighbors[i]) {
        const q = pos[j],
          dx = q.x - p.x,
          dy = q.y - p.y;
        if (i === j || Math.abs(dx) > r + q.size * 0.5 + 25 || Math.abs(dy) > r + q.size * 0.5 + 18) continue;
        const push = (x: number, y: number) => {
          if (Math.abs(x) + Math.abs(y) < 0.001) return;
          const w = i === 0 ? 0.25 : j === 0 ? 0.75 : 0.5;
          p.x -= w * x;
          p.y -= w * y;
          q.x += (1 - w) * x;
          q.y += (1 - w) * y;
          moved = true;
        };
        const min = Math.max(Math.min(22.9, pitch * 0.72) * Math.max(0.92, clearance), r + q.size * 0.5 + 2),
          d2 = dx * dx + dy * dy;
        if (d2 < min * min - 0.01 && d2 > 0) {
          const a = min / Math.sqrt(d2) - 1;
          push(a * dx, a * dy);
        }
        const x0 = p.x + 0.1 * p.size,
          y0 = p.y + 0.2 * p.size;
        if (q.x + q.size * 0.5 + 1 <= x0) continue;
        const gap = q.size * 0.5 + 1.35;
        const x = x0 + widths[i] * clearance + gap - q.x,
          y = y0 + p.font + gap - q.y,
          t = q.y + gap - y0;
        if (x > 0 && y > 0 && t > 0) {
          if (q.x + gap - x0 < Math.min(x, y, t)) push(x0 - gap - q.x, 0);
          else if (x < Math.min(y, t) + 1) push(x, 0);
          else push(0, y < t ? y : -t);
        }
      }
      constrain(p, D, limit, desk, widths[i] * clearance, header);
    }
    if (!moved && scan) break;
  }
}
