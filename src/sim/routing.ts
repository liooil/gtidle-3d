import { footprint, occupancy } from './grid';
import type { GameState, Wire } from './state';

export type Cell = [number, number, number];

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

interface Node { x: number; y: number; d: number; g: number; f: number; }

class MinHeap {
  private a: Node[] = [];
  push(n: Node): void {
    this.a.push(n);
    let i = this.a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.a[p].f <= this.a[i].f) break;
      [this.a[p], this.a[i]] = [this.a[i], this.a[p]];
      i = p;
    }
  }
  pop(): Node | undefined {
    if (!this.a.length) return undefined;
    const top = this.a[0];
    const last = this.a.pop()!;
    if (this.a.length) {
      this.a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.a.length && this.a[l].f < this.a[m].f) m = l;
        if (r < this.a.length && this.a[r].f < this.a[m].f) m = r;
        if (m === i) break;
        [this.a[m], this.a[i]] = [this.a[i], this.a[m]];
        i = m;
      }
    }
    return top;
  }
  get size(): number { return this.a.length; }
}

function key(x: number, y: number, d: number): number {
  return ((x + 512) * 1024 + (y + 512)) * 4 + d;
}

/** 机器 footprint 的格集合 */
function machineCells(state: GameState): Map<string, string> {
  return occupancy(state);
}

/** 找一条从 a 到 b 的地面路径（A*，确定性） */
export function routeWire(
  state: GameState,
  wire: Wire,
  blocked: Set<string>,
  level: 0 | -1,
): Cell[] {
  const byId = new Map(state.machines.map(m => [m.id, m] as const));
  const a = byId.get(wire.a), b = byId.get(wire.b);
  if (!a || !b) return [];
  const fa = footprint(a.type, a.x, a.y);
  const fb = footprint(b.type, b.x, b.y);
  const aCells = new Set(fa.cells.map(([x, y]) => `${x},${y}`));
  const bCells = new Set(fb.cells.map(([x, y]) => `${x},${y}`));

  const free = (x: number, y: number): boolean => {
    const k = `${x},${y}`;
    if (aCells.has(k) || bCells.has(k)) return true;
    return !blocked.has(k);
  };

  // 起点候选：a 的每个格子向外一步
  const starts: [number, number][] = [];
  for (const [x, y] of fa.cells) for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (free(nx, ny) && !aCells.has(`${nx},${ny}`)) starts.push([nx, ny]);
  }
  const goals = new Set<string>();
  for (const [x, y] of fb.cells) for (const [dx, dy] of DIRS) {
    const nx = x + dx, ny = y + dy;
    if (free(nx, ny) && !bCells.has(`${nx},${ny}`)) goals.add(`${nx},${ny}`);
  }
  // 贴着对方机器也算到达
  for (const [x, y] of fb.cells) goals.add(`${x},${y}`);

  if (!starts.length || !goals.size) return [];

  const h = (x: number, y: number, tx: number, ty: number) => Math.abs(x - tx) + Math.abs(y - ty);
  const goalArr = [...goals].map(g => g.split(',').map(Number) as [number, number]);
  const heur = (x: number, y: number) => {
    let best = Infinity;
    for (const [gx, gy] of goalArr) best = Math.min(best, h(x, y, gx, gy));
    return best;
  };

  const maxLen = Math.max(
    2 * (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) + 24,
    8,
  );

  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const nodePos = new Map<number, [number, number]>();
  const heap = new MinHeap();

  for (const [sx, sy] of starts) {
    let bestDir = 0, bestH = Infinity;
    for (let d = 0; d < 4; d++) {
      const hv = heur(sx + DIRS[d][0], sy + DIRS[d][1]);
      if (hv < bestH) { bestH = hv; bestDir = d; }
    }
    const k = key(sx, sy, bestDir);
    if ((gScore.get(k) ?? Infinity) <= 0) continue;
    gScore.set(k, 0);
    nodePos.set(k, [sx, sy]);
    heap.push({ x: sx, y: sy, d: bestDir, g: 0, f: heur(sx, sy) });
  }

  let endKey = -1;
  let guard = 0;
  while (heap.size && guard++ < 20000) {
    const cur = heap.pop()!;
    const ck = key(cur.x, cur.y, cur.d);
    if (cur.g > (gScore.get(ck) ?? Infinity)) continue;
    if (goals.has(`${cur.x},${cur.y}`)) { endKey = ck; break; }
    if (cur.g > maxLen) continue;
    for (let d = 0; d < 4; d++) {
      if (d === (cur.d + 2) % 4) continue; // 不走回头路
      const nx = cur.x + DIRS[d][0], ny = cur.y + DIRS[d][1];
      if (!free(nx, ny)) continue;
      const turn = d === cur.d ? 0 : 0.5;
      const bundle = blocked.has(`b${nx},${ny}`) ? -0.3 : 0;
      const cost = cur.g + 1 + turn + bundle;
      const nk = key(nx, ny, d);
      if (cost < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, cost);
        came.set(nk, ck);
        nodePos.set(nk, [nx, ny]);
        heap.push({ x: nx, y: ny, d, g: cost, f: cost + heur(nx, ny) });
      }
    }
  }

  if (endKey < 0) return [];
  const cells: [number, number][] = [];
  let cur: number | undefined = endKey;
  while (cur !== undefined) {
    const p = nodePos.get(cur);
    if (p) cells.push(p);
    cur = came.get(cur);
  }
  cells.reverse();

  const z = level;
  return simplify(cells).map(([x, y]) => [x, y, z] as Cell);
}

function simplify(cells: [number, number][]): [number, number][] {
  if (cells.length < 3) return cells;
  const out: [number, number][] = [cells[0]];
  for (let i = 1; i < cells.length - 1; i++) {
    const [x0, y0] = cells[i - 1], [x1, y1] = cells[i], [x2, y2] = cells[i + 1];
    const dx1 = Math.sign(x1 - x0), dy1 = Math.sign(y1 - y0);
    const dx2 = Math.sign(x2 - x1), dy2 = Math.sign(y2 - y1);
    if (dx1 !== dx2 || dy1 !== dy2) out.push(cells[i]);
  }
  out.push(cells[cells.length - 1]);
  return out;
}

/** 全量重算所有线的路径 */
export function computePaths(state: GameState): Record<string, Cell[]> {
  const blocked = machineCells(state);
  const used: Record<string, Set<string>> = { item: new Set(), fluid: new Set(), power: new Set() };
  const paths: Record<string, Cell[]> = {};
  const sorted = [...state.wires].sort((p, q) => p.id.localeCompare(q.id));
  for (const w of sorted) {
    const bset = new Set(blocked.keys());
    for (const k of used[w.medium]) bset.add('b' + k);
    const path = routeWire(state, w, bset, (w as Wire & { level?: 0 | -1 }).level ?? 0);
    paths[w.id] = path;
    for (const [x, y] of path) used[w.medium].add(`${x},${y}`);
  }
  return paths;
}
