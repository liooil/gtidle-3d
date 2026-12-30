import type { Star } from './star-tree';
import { arrangeStars } from './star-quantity';

type Box = { x: number; y: number; w: number; h: number };
type Slot = { x: number; y: number; size: number; font: number; len: number; stretch: number; box: Box | null };
type Link = { a: number; b: number };
type Field = { pos: Slot[]; edges: (Link & { alt: boolean; d: string })[]; D: number; cx: number; cy: number };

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
  arrangeStars(stars);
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
  const cx = D / 2,
    cy = desk ? height * 0.5 : (available - 71) * 0.5;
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
  const scale = N <= 10 ? Math.min(386, Math.max(90, ((cy - 62) * 2.4) / S), D / S) / 1100 : 386 / 1100;
  const base = n.map((t) => ({ x: t.x * scale, y: t.y * scale }));
  const orig = base.map((v) => Math.hypot(v.x, v.y));
  const xy = base.slice();
  if (N > 10) {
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
  const a = Int16Array.from(n, (v) => v.index);
  function delta(i: number, j: number) {
    const b = a[i],
      c = a[j];
    let s = 0;
    for (const k of near[i]) if (k !== j) s += dist[c * N + a[k]] - dist[b * N + a[k]];
    for (const k of near[j]) if (k !== i) s += dist[b * N + a[k]] - dist[c * N + a[k]];
    if (N > 10) s += 0.6 * (rad[c] - rad[b]) * (orig[j] - orig[i]);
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
        if (N > 10) {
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
    let best = a.slice(),
      low = 0;
    for (const e of E) low += dist[a[e.a] * N + a[e.b]];
    for (let cycle = 0; cycle < 5; cycle++) {
      const steps = N * 24;
      for (let l = 0; l < steps; l++) {
        const i = 1 + Math.floor(rand() * (N - 1)),
          j = i <= first ? 1 + Math.floor(first * rand()) : first + 1 + Math.floor((N - 1 - first) * rand());
        if (i === j || Math.abs(n[i].depth - n[j].depth) > 2) continue;
        const cost = delta(i, j);
        if (cost < 0 || rand() < Math.exp(-cost / (0.1 + pitch * pitch * 3.4 * (1 - l / steps) ** 3))) swap(i, j);
      }
      let score = 0;
      for (const e of E) score += dist[a[e.a] * N + a[e.b]];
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
          if ((n[i].depth === 1) !== (n[j].depth === 1) || dist[a[i] * N + a[j]] > (N <= 80 ? 114 : 50) ** 2) continue;
          const d = delta(i, j);
          if (d > 13000) continue;
          const c = crossCost(i, j);
          swap(i, j);
          if (d + 6400 * (crossCost(i, j) - c) >= 0) swap(i, j);
        }
  }
  const pos: Slot[] = n.map((u, i) => {
    const q = slot[a[i]],
      x = q.x * S,
      y = q.y * S * (desk || N <= 10 || narrow || width > 655 ? 1 : Math.max(40, cy - 77) / (ylim * S));
    let size = Math.min(u.depth ? 96 : 124, u.size * S * scale);
    if (N > 10) {
      let gap = 1e9;
      for (let j = 0; j < N; j++) if (j !== i) gap = Math.min(gap, dist[a[i] * N + a[j]]);
      size =
        Math.min(
          !i ? (N > 150 ? 25 : 34) : u.depth === 1 ? 23 : N > 150 ? 14 : N > 80 ? 17 : 22,
          Math.sqrt(gap) * (!i ? 0.78 : 0.53),
        ) * S;
    }
    const font = desk ? 15 : N <= 10 ? 16 : N <= 80 ? 10.5 : 9;
    const len = ratios[i] ? length(ratios[i], font) : 0;
    return { x, y, size, font, len, stretch: 1, box: null };
  });
  // Keep the single lower-right group within the free rectangle.
  if (N > 10) reserveInk(pos, D, desk ? height / 2 - 65 : cy - 76);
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
  return { pos, D, cx, cy, edges: wire(pos, E, D, available, desk, cy, S) };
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
    const steps = Math.ceil(L / (4 * S));
    for (let trial = 0; trial < offsets.length * 3; trial++) {
      const k = offsets[trial % offsets.length],
        skew = trial < 13 ? 0 : trial < 26 ? 1 : -1;
      if (skew && lo < 10) break;
      if (Math.abs(k) * S > L * 0.8) continue;
      const h = k * S,
        X = x + dx / 2 - (dy * h) / L,
        Y = y + dy / 2 + (dx * h) / L;
      let cost = Math.abs(k) * 0.055 + (skew ? 1 : 0);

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
      ? 'C' + ctrl(1 / 3, ((bend * 2) / 3) * (1 - 2.8 * swing)) + ' ' + ctrl(2 / 3, ((bend * 2) / 3) * (1 + 2.8 * swing))
      : 'Q' + pt(mx, my);
    // Last resort: find a narrow clear lane for only the conflicting links.
    if (lo > 9 && L > 30 * S) {
      const m = Math.ceil(L / (4 * S)),
        w = 17,
        ox = (-dy * 3 * S) / L,
        oy = (dx * 3 * S) / L;
      const back = new Int8Array((m + 1) * w);
      let prev = new Float64Array(w).fill(1e6),
        next = prev.slice();
      prev[8] = 0;
      for (let i = 1; i <= m; i++) {
        next.fill(1e6);
        for (let j = i === m ? 8 : 0; j < (i === m ? 9 : w); j++) {
          const u = x + (i * dx) / m + ox * (j - 8),
            v = y + (i * dy) / m + oy * (j - 8);
          if (Math.abs(u) > D / 2 - 2 || v + cy < 8 || v + cy > available - (desk ? 30 : 124)) continue;
          const owner = grid[row(v) * cols + col(u)];
          if (owner && owner !== e.a + 1 && owner !== e.b + 1) continue;
          for (let r = Math.max(0, j - 2); r <= Math.min(w - 1, j + 2); r++) {
            const value = prev[r] + Math.abs(j - 8) * 0.05 + (j - r) ** 2;
            if (value < next[j]) {
              next[j] = value;
              back[i * w + j] = r;
            }
          }
        }
        const temp = prev;
        prev = next;
        next = temp;
      }
      if (prev[8] < 1e6) {
        const lane = new Int8Array(m + 1);
        lane[m] = 8;
        for (let i = m; i > 0; i--) lane[i - 1] = back[i * w + lane[i]];
        curve = '';
        for (let i = 1; i < m; i++) {
          if (lane[i - 1] + lane[i + 1] === lane[i] * 2) continue;
          const a = x + (i * dx) / m + ox * (lane[i] - 8),
            b = y + (i * dy) / m + oy * (lane[i] - 8);
          const rx = (dx / m + ox * (lane[i + 1] - lane[i])) * 0.45,
            ry = (dy / m + oy * (lane[i + 1] - lane[i])) * 0.45;
          const tx = (dx / m + ox * (lane[i] - lane[i - 1])) * 0.45,
            ty = (dy / m + oy * (lane[i] - lane[i - 1])) * 0.45;
          curve += 'L' + pt(a - tx, b - ty) + 'Q' + pt(a, b) + ' ' + pt(a + rx, b + ry);
        }
        curve += 'L';
      }
    }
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
      if (q.x > x && q.len && Math.abs(y - q.y - q.size * 0.2) < p.font + 0.3) w = Math.min(w, q.x + q.size * 0.1 - x - 1);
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
