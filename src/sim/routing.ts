import { MACHINE_BY_ID } from '../data/machines';
import type { GameState, Machine, Wire } from './state';

export type Cell = [number, number, number];
export type SizeResolver = (m: Machine) => { w: number; d: number };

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

function defaultSize(m: Machine): { w: number; d: number } {
  const def = MACHINE_BY_ID[m.type];
  return { w: def?.w ?? 1, d: def?.d ?? 1 };
}

function key(x: number, y: number, d: number): number {
  return ((x + 512) * 1024 + (y + 512)) * 4 + d;
}

function cellsOf(m: Machine, sizeOf: SizeResolver): [number, number][] {
  const { w, d } = sizeOf(m);
  const out: [number, number][] = [];
  for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < d; dy++) out.push([m.x + dx, m.y + dy]);
  return out;
}

interface RouteBounds { minX: number; maxX: number; minY: number; maxY: number; }

/** 找一条从 a 到 b 的路径（确定性 A*：并束优先 + 车道上限 + 弯折惩罚 + 边界约束） */
export function routeWire(
  byId: Map<string, Machine>,
  wire: Wire,
  blocked: Set<string>,
  lanes: Map<string, number>,
  level: 0 | -1,
  sizeOf: SizeResolver,
  box: RouteBounds,
): Cell[] {
  const a = byId.get(wire.a), b = byId.get(wire.b);
  if (!a || !b) return [];
  const aList = cellsOf(a, sizeOf);
  const bList = cellsOf(b, sizeOf);
  const aCells = new Set(aList.map(([x, y]) => `${x},${y}`));
  const bCells = new Set(bList.map(([x, y]) => `${x},${y}`));

  const inBounds = (x: number, y: number): boolean =>
    x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

  const free = (x: number, y: number): boolean => {
    if (!inBounds(x, y)) return false;
    const k = `${x},${y}`;
    if (aCells.has(k) || bCells.has(k)) return true;
    // 夹层 z = -1 穿行不受地面机器阻挡
    if (level < 0) return true;
    return !blocked.has(k);
  };

  // 起点候选：a 外围一圈空格；若被四周机器围死则允许从本体格出线
  const starts: [number, number][] = [];
  for (const [x, y] of aList) {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (free(nx, ny) && !aCells.has(`${nx},${ny}`)) starts.push([nx, ny]);
    }
  }
  if (!starts.length) starts.push(aList[0]);

  const goals = new Set<string>();
  for (const [x, y] of bList) {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (free(nx, ny) && !bCells.has(`${nx},${ny}`)) goals.add(`${nx},${ny}`);
    }
    goals.add(`${x},${y}`);
  }
  if (!goals.size) return [];

  // 用目标中心点做 O(1) 曼哈顿启发函数（比遍历全部 goals 快一个数量级）
  const sb = sizeOf(b);
  const gcx = b.x + (sb.w - 1) / 2;
  const gcy = b.y + (sb.d - 1) / 2;
  const heur = (x: number, y: number) => Math.abs(x - gcx) + Math.abs(y - gcy);

  const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const maxLen = Math.max(2 * distAB + 24, 12);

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
  const maxExpansions = 4000;
  while (heap.size && guard++ < maxExpansions) {
    const cur = heap.pop()!;
    const ck = key(cur.x, cur.y, cur.d);
    if (cur.g > (gScore.get(ck) ?? Infinity)) continue;
    if (goals.has(`${cur.x},${cur.y}`)) { endKey = ck; break; }
    if (cur.g > maxLen) continue;
    for (let d = 0; d < 4; d++) {
      if (d === (cur.d + 2) % 4) continue;
      const nx = cur.x + DIRS[d][0], ny = cur.y + DIRS[d][1];
      if (!free(nx, ny)) continue;
      const turn = d === cur.d ? 0 : 0.45;
      const laneCount = lanes.get(`${nx},${ny}`) ?? 0;
      // 并束优先（1..4 条同介质复用略降权），超过 4 条车道施加拥堵惩罚促使其分流
      const laneCost = laneCount === 0 ? 0 : laneCount <= 4 ? -0.22 : (laneCount - 4) * 0.65;
      const cost = cur.g + 1 + turn + laneCost;
      const nk = key(nx, ny, d);
      if (cost < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, cost);
        came.set(nk, ck);
        nodePos.set(nk, [nx, ny]);
        heap.push({ x: nx, y: ny, d, g: cost, f: cost + heur(nx, ny) });
      }
    }
  }

  const z = level;
  if (endKey < 0) {
    // 兜底 L 形正交折线（保证绝不会丢线或拉难看大斜线）
    const sa = sizeOf(a);
    const sx = a.x + Math.floor(sa.w / 2), sy = a.y + Math.floor(sa.d / 2);
    const ex = b.x + Math.floor(sb.w / 2), ey = b.y + Math.floor(sb.d / 2);
    return simplify([[sx, sy], [ex, sy], [ex, ey]]).map(([x, y]) => [x, y, z] as Cell);
  }

  const cells: [number, number][] = [];
  let cur: number | undefined = endKey;
  while (cur !== undefined) {
    const p = nodePos.get(cur);
    if (p) cells.push(p);
    cur = came.get(cur);
  }
  cells.reverse();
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

/** 展开折线上的所有格子以统计车道占用 */
function walkSegments(path: Cell[], visit: (x: number, y: number) => void): void {
  for (let i = 0; i < path.length - 1; i++) {
    const [x0, y0] = path[i], [x1, y1] = path[i + 1];
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    let x = x0, y = y0;
    const steps = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    for (let s = 0; s <= steps; s++) {
      visit(x, y);
      x += dx;
      y += dy;
    }
  }
}

/** 全量重算所有线的路径（确定性、支持自定义机器尺寸与车道上限） */
export function computePaths(state: GameState, sizeOf: SizeResolver = defaultSize): Record<string, Cell[]> {
  const byId = new Map<string, Machine>();
  const blocked = new Set<string>();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const m of state.machines) {
    byId.set(m.id, m);
    const { w, d } = sizeOf(m);
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        blocked.add(`${m.x + dx},${m.y + dy}`);
      }
    }
    minX = Math.min(minX, m.x);
    minY = Math.min(minY, m.y);
    maxX = Math.max(maxX, m.x + w);
    maxY = Math.max(maxY, m.y + d);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 16; maxY = 16; }
  const box: RouteBounds = { minX: minX - 6, maxX: maxX + 6, minY: minY - 6, maxY: maxY + 6 };

  const lanes: Record<string, Map<string, number>> = {
    item: new Map(),
    fluid: new Map(),
    power: new Map(),
  };
  const paths: Record<string, Cell[]> = {};
  const sorted = [...state.wires].sort((p, q) => p.id.localeCompare(q.id));

  for (const w of sorted) {
    const lvl = (w.level ?? 0) < 0 ? -1 : 0;
    const laneMap = lanes[w.medium];
    const path = routeWire(byId, w, blocked, laneMap, lvl, sizeOf, box);
    paths[w.id] = path;
    walkSegments(path, (x, y) => {
      const k = `${x},${y}`;
      laneMap.set(k, (laneMap.get(k) ?? 0) + 1);
    });
  }
  return paths;
}
