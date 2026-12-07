import { MACHINE_BY_ID } from '../data/machines';
import type { GameState, Machine, Medium, Wire } from './state';

/** 3D 体素坐标 [x, y, z]：z = -3..-1 地板夹层；z = 0 地面；z = 1..2 空中低架管桥 */
export type Cell = [number, number, number];
export type SizeResolver = (m: Machine) => { w: number; d: number; h?: number };

export interface RouteMetrics {
  /** 全部体素格总数 */
  totalVoxels: number;
  /** 使用了空中/夹层立体跨越的管线数 */
  elevatedWires: number;
  /** 实际发生 3D 体积冲突的体素数（理想为 0） */
  collisions: number;
  /** 未能严格避撞、回退到软碰撞寻路的管线数 */
  fallbackWires: number;
}

export interface RouteResult {
  paths: Record<string, Cell[]>;
  metrics: RouteMetrics;
}

/** 6 邻域方向：+X, +Y, -X, -Y, +Z(上), -Z(下) */
const DIRS: readonly [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const OPP = [2, 3, 0, 1, 5, 4] as const;

// 限制空中最高到 z=2（低架桥不遮挡视角），下方提供 3 层地板夹层 (-1,-2,-3) 承接密集干线
const MIN_Z = -3;
const MAX_Z = 2;

interface Node { x: number; y: number; z: number; d: number; g: number; f: number; }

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

function defaultSize(m: Machine): { w: number; d: number; h: number } {
  const def = MACHINE_BY_ID[m.type];
  return { w: def?.w ?? 1, d: def?.d ?? 1, h: def?.h ?? 1 };
}

function vkey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/** 将 (x, y, z, d) 压成唯一整数键（x,y ∈ [-256, 767], z ∈ [-4, 11], d ∈ [0, 5]） */
function stateKey(x: number, y: number, z: number, d: number): number {
  const xi = x + 256;
  const yi = y + 256;
  const zi = z + 4;
  return (((xi * 1024 + yi) * 16 + zi) * 6) + d;
}

/**
 * 3D 体积占用记录：
 * - 不同介质（item / fluid / power）之间永远严格排斥，必须绕行或立体起桥/下穿！
 * - 同介质之间：
 *   - power：同一连通电网共享电缆树；
 *   - item / fluid：共享同一端点（同源扇出或同目标扇入，如多台机器汇入同一大箱子/储罐）时允许 T 型并管，
 *     互不相干的两条独立产线严格碰撞、必须立交避让。
 */
interface PipeOccupant {
  medium: Medium;
  powerNet?: string;
  endpoints: Set<string>;
}

function canShareVoxel(occ: PipeOccupant, w: Wire, powerNet?: string): boolean {
  if (occ.medium !== w.medium) return false;
  if (w.medium === 'power') return !!powerNet && occ.powerNet === powerNet;
  return occ.endpoints.has(w.a) || occ.endpoints.has(w.b);
}

function buildPowerNets(wires: Wire[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) && parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const w of wires) {
    if (w.medium !== 'power') continue;
    if (!parent.has(w.a)) parent.set(w.a, w.a);
    if (!parent.has(w.b)) parent.set(w.b, w.b);
    const ra = find(w.a), rb = find(w.b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const out = new Map<string, string>();
  for (const w of wires) {
    if (w.medium === 'power') out.set(w.id, find(w.a));
  }
  return out;
}

interface RouteBounds { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; }

/** 收集一台机器 6 面的外部可接驳体素（避开其它机器，优先底层侧面与夹层底面） */
function portCandidates(
  m: Machine,
  sizeOf: SizeResolver,
  machineOcc: Set<string>,
  preferUnderground: boolean,
  box: RouteBounds,
): { cell: Cell; dir: number; bias: number }[] {
  const s = sizeOf(m);
  const w = s.w, d = s.d, h = s.h ?? 1;
  const out: { cell: Cell; dir: number; bias: number }[] = [];
  const seen = new Set<string>();

  const pushIfFree = (x: number, y: number, z: number, dir: number, bias: number) => {
    if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY || z < box.minZ || z > box.maxZ) return;
    const k = vkey(x, y, z);
    if (machineOcc.has(k) || seen.has(k)) return;
    seen.add(k);
    out.push({ cell: [x, y, z], dir, bias });
  };

  // 底面接口（z = -1，夹层）
  for (let dx = 0; dx < w; dx++) {
    for (let dy = 0; dy < d; dy++) {
      pushIfFree(m.x + dx, m.y + dy, -1, 5, preferUnderground ? 0 : 0.7);
    }
  }

  // 四个侧面（只取 z = 0..min(h-1, maxZ)，优先 z = 0）
  const maxSideZ = Math.min(h - 1, box.maxZ);
  for (let dz = 0; dz <= maxSideZ; dz++) {
    const zBias = preferUnderground ? 1.4 + dz * 0.6 : dz * 0.65;
    for (let dy = 0; dy < d; dy++) {
      pushIfFree(m.x + w, m.y + dy, dz, 0, zBias);
      pushIfFree(m.x - 1, m.y + dy, dz, 2, zBias);
    }
    for (let dx = 0; dx < w; dx++) {
      pushIfFree(m.x + dx, m.y + d, dz, 1, zBias + 0.25);
      pushIfFree(m.x + dx, m.y - 1, dz, 3, zBias);
    }
  }

  // 顶面接口（仅当机器顶面 <= box.maxZ 时开放，避免高大 4 格多方块顶上长脚手架）
  if (h <= box.maxZ) {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        pushIfFree(m.x + dx, m.y + dy, h, 4, preferUnderground ? 2.2 : 0.9);
      }
    }
  }

  return out;
}

/** 单条管线 3D 体素 A* 求解 */
function routeWire3D(
  a: Machine,
  b: Machine,
  w: Wire,
  powerNet: string | undefined,
  preferUnderground: boolean,
  machineOcc: Set<string>,
  pipeOcc: Map<string, PipeOccupant>,
  sizeOf: SizeResolver,
  box: RouteBounds,
  strict: boolean,
): Cell[] | null {
  const starts = portCandidates(a, sizeOf, machineOcc, preferUnderground, box);
  const goalList = portCandidates(b, sizeOf, machineOcc, preferUnderground, box);
  if (!starts.length || !goalList.length) return null;

  const goalSet = new Set(goalList.map(g => vkey(g.cell[0], g.cell[1], g.cell[2])));

  const sb = sizeOf(b);
  const gcx = b.x + (sb.w - 1) / 2;
  const gcy = b.y + (sb.d - 1) / 2;
  const gcz = preferUnderground ? -1 : 0;
  const heur = (x: number, y: number, z: number) =>
    Math.abs(x - gcx) + Math.abs(y - gcy) + Math.abs(z - gcz) * 1.1;

  const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const maxCost = Math.max(2.6 * distAB + 30, 24);

  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const nodePos = new Map<number, Cell>();
  const heap = new MinHeap();

  for (const st of starts) {
    const [sx, sy, sz] = st.cell;
    const occ = pipeOcc.get(vkey(sx, sy, sz));
    const blockedByPipe = occ && !canShareVoxel(occ, w, powerNet);
    if (blockedByPipe && strict) continue;
    const initG = st.bias + (blockedByPipe ? 14 : 0);
    const sk = stateKey(sx, sy, sz, st.dir);
    if (initG < (gScore.get(sk) ?? Infinity)) {
      gScore.set(sk, initG);
      nodePos.set(sk, [sx, sy, sz]);
      heap.push({ x: sx, y: sy, z: sz, d: st.dir, g: initG, f: initG + heur(sx, sy, sz) });
    }
  }

  let endKey = -1;
  let expansions = 0;
  const maxExpansions = strict ? 8000 : 4000;

  while (heap.size && expansions++ < maxExpansions) {
    const cur = heap.pop()!;
    const ck = stateKey(cur.x, cur.y, cur.z, cur.d);
    if (cur.g > (gScore.get(ck) ?? Infinity)) continue;
    if (goalSet.has(vkey(cur.x, cur.y, cur.z))) {
      endKey = ck;
      break;
    }
    if (cur.g > maxCost) continue;

    for (let d = 0; d < 6; d++) {
      if (d === OPP[cur.d]) continue;
      const [dx, dy, dz] = DIRS[d];
      const nx = cur.x + dx, ny = cur.y + dy, nz = cur.z + dz;
      if (nx < box.minX || nx > box.maxX || ny < box.minY || ny > box.maxY || nz < box.minZ || nz > box.maxZ) continue;
      const vk = vkey(nx, ny, nz);
      // 机器 3D 体积永远是绝对刚体，严禁穿模！
      if (machineOcc.has(vk)) continue;

      const occ = pipeOcc.get(vk);
      let collisionCost = 0;
      if (occ) {
        if (canShareVoxel(occ, w, powerNet)) {
          // 同网/同端点自然汇流成 T 型母管，略降成本以鼓励规整布线
          collisionCost = -0.35;
        } else {
          if (strict) continue; // 严格 3D 碰撞：禁止穿过异介质或无关产线！
          collisionCost = 18;
        }
      }

      const turnCost = d === cur.d ? 0 : (d >= 4 || cur.d >= 4 ? 0.85 : 0.45);
      // 高度偏好：优先 z=0 贴地，拥堵时优先钻地板夹层 (z=-1,-2) 或走 1 格低桥 (z=1)，尽量不拉高架
      let zBias = 0;
      if (preferUnderground) {
        zBias = nz === -1 ? 0 : nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.5 + nz * 0.6;
      } else {
        if (nz === 0) zBias = 0;
        else if (nz === 1) zBias = w.medium === 'power' ? 0.35 : 0.55;
        else if (nz === -1) zBias = w.medium === 'fluid' ? 0.28 : 0.4;
        else if (nz === -2) zBias = 0.65;
        else if (nz === 2) zBias = 1.15;
        else zBias = 1.1;
      }

      const nextG = cur.g + 1 + turnCost + zBias + collisionCost;
      const nk = stateKey(nx, ny, nz, d);
      if (nextG < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, nextG);
        came.set(nk, ck);
        nodePos.set(nk, [nx, ny, nz]);
        heap.push({ x: nx, y: ny, z: nz, d, g: nextG, f: nextG + heur(nx, ny, nz) });
      }
    }
  }

  if (endKey < 0) return null;

  const cells: Cell[] = [];
  let cur: number | undefined = endKey;
  while (cur !== undefined) {
    const p = nodePos.get(cur);
    if (p) cells.push(p);
    cur = came.get(cur);
  }
  cells.reverse();
  return simplify3D(cells);
}

/** 简化 3D 折线（保留拐点与立体起落点） */
function simplify3D(cells: Cell[]): Cell[] {
  if (cells.length < 3) return cells;
  const out: Cell[] = [cells[0]];
  for (let i = 1; i < cells.length - 1; i++) {
    const [x0, y0, z0] = cells[i - 1];
    const [x1, y1, z1] = cells[i];
    const [x2, y2, z2] = cells[i + 1];
    const d1x = Math.sign(x1 - x0), d1y = Math.sign(y1 - y0), d1z = Math.sign(z1 - z0);
    const d2x = Math.sign(x2 - x1), d2y = Math.sign(y2 - y1), d2z = Math.sign(z2 - z1);
    if (d1x !== d2x || d1y !== d2y || d1z !== d2z) out.push(cells[i]);
  }
  out.push(cells[cells.length - 1]);
  return out;
}

/** 展开 3D 正交折线上的每一个离散体素 */
export function walkVoxels(path: Cell[], visit: (x: number, y: number, z: number) => void): void {
  if (!path.length) return;
  if (path.length === 1) {
    visit(path[0][0], path[0][1], path[0][2]);
    return;
  }
  for (let i = 0; i < path.length - 1; i++) {
    const [x0, y0, z0] = path[i];
    const [x1, y1, z1] = path[i + 1];
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0), dz = Math.sign(z1 - z0);
    const steps = Math.abs(x1 - x0) + Math.abs(y1 - y0) + Math.abs(z1 - z0);
    let x = x0, y = y0, z = z0;
    const start = i === 0 ? 0 : 1;
    if (start === 1) { x += dx; y += dy; z += dz; }
    for (let s = start; s <= steps; s++) {
      visit(x, y, z);
      x += dx;
      y += dy;
      z += dz;
    }
  }
}

/** 全量 3D 体素布线求解（含指标输出） */
export function computePaths3D(state: GameState, sizeOf: SizeResolver = defaultSize): RouteResult {
  const byId = new Map<string, Machine>();
  const machineOcc = new Set<string>();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const m of state.machines) {
    byId.set(m.id, m);
    const s = sizeOf(m);
    const w = s.w, d = s.d, h = s.h ?? 1;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        for (let dz = 0; dz < h; dz++) {
          machineOcc.add(vkey(m.x + dx, m.y + dy, dz));
        }
      }
    }
    minX = Math.min(minX, m.x);
    minY = Math.min(minY, m.y);
    maxX = Math.max(maxX, m.x + w);
    maxY = Math.max(maxY, m.y + d);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 16; maxY = 16; }

  const box: RouteBounds = {
    minX: minX - 5,
    maxX: maxX + 5,
    minY: minY - 5,
    maxY: maxY + 5,
    minZ: MIN_Z,
    maxZ: MAX_Z,
  };

  const powerNets = buildPowerNets(state.wires);
  const pipeOcc = new Map<string, PipeOccupant>();
  const paths: Record<string, Cell[]> = {};

  const sorted = [...state.wires].sort((p, q) => {
    const ap = byId.get(p.a), bp = byId.get(p.b);
    const aq = byId.get(q.a), bq = byId.get(q.b);
    const dp = ap && bp ? Math.abs(ap.x - bp.x) + Math.abs(ap.y - bp.y) : 0;
    const dq = aq && bq ? Math.abs(aq.x - bq.x) + Math.abs(aq.y - bq.y) : 0;
    if (dp !== dq) return dp - dq;
    return p.id.localeCompare(q.id);
  });

  let totalVoxels = 0;
  let elevatedWires = 0;
  let collisions = 0;
  let fallbackWires = 0;

  for (const w of sorted) {
    const a = byId.get(w.a), b = byId.get(w.b);
    if (!a || !b) { paths[w.id] = []; continue; }
    const pNet = powerNets.get(w.id);
    const preferUnderground = (w.level ?? 0) < 0;

    // 第一轮：严格 3D 体积无碰撞 A*
    let path = routeWire3D(a, b, w, pNet, preferUnderground, machineOcc, pipeOcc, sizeOf, box, true);
    if (!path) {
      // 第二轮：放宽为软碰撞（仍严格避开所有机器 3D 刚体）
      path = routeWire3D(a, b, w, pNet, preferUnderground, machineOcc, pipeOcc, sizeOf, box, false);
      fallbackWires++;
    }
    if (!path) {
      // 极端围死兜底：下潜至最深夹层 z = MIN_Z 走正交折线（绝不往天上拉高架）
      const sa = sizeOf(a), sb = sizeOf(b);
      const ax = a.x + Math.floor(sa.w / 2), ay = a.y + Math.floor(sa.d / 2);
      const bx = b.x + Math.floor(sb.w / 2), by = b.y + Math.floor(sb.d / 2);
      path = simplify3D([[ax, ay, -1], [ax, ay, MIN_Z], [bx, ay, MIN_Z], [bx, by, MIN_Z], [bx, by, -1]]);
    }

    paths[w.id] = path;
    let isElevated = false;
    walkVoxels(path, (x, y, z) => {
      totalVoxels++;
      if (z !== 0) isElevated = true;
      const vk = vkey(x, y, z);
      const prev = pipeOcc.get(vk);
      if (prev) {
        if (canShareVoxel(prev, w, pNet)) {
          prev.endpoints.add(w.a);
          prev.endpoints.add(w.b);
        } else {
          collisions++;
        }
      } else {
        pipeOcc.set(vk, { medium: w.medium, powerNet: pNet, endpoints: new Set([w.a, w.b]) });
      }
    });
    if (isElevated) elevatedWires++;
  }

  return {
    paths,
    metrics: { totalVoxels, elevatedWires, collisions, fallbackWires },
  };
}

/** 兼容旧签名：仅返回路径映射 */
export function computePaths(state: GameState, sizeOf: SizeResolver = defaultSize): Record<string, Cell[]> {
  return computePaths3D(state, sizeOf).paths;
}
