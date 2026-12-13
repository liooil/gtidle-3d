import type { Medium, SceneData, SceneNode, SceneWire } from './types';

/**
 * 3D 体素坐标 [x, y, z]：
 * - 工业介质默认分层：电缆走地下夹层 z = -1（备选 -2/-3），物品管走地面 z = 0，流体管走低架桥 z = 1（备选 z = 2 / z = 0）；
 * - z ∈ [-3, 2]，共 6 层立体管廊。
 *
 * TODO(routing): 支持单机移动后的局部增量重布（仅拆改受影响边，避免全量重算扰动远处管线；当前全量耗时 < 100ms 暂缓）。
 */
export type Cell = [number, number, number];
export type SizeResolver = (m: SceneNode) => { w: number; d: number; h?: number };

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

// 空中最高 z=2（低架桥不遮挡视角），地下 3 层夹层 (-1,-2,-3) 承接电缆干线与拥堵下穿
const MIN_Z = -3;
const MAX_Z = 2;

// 基准移动步长 > 1，保证即便同组共享体素获得折扣，边权仍严格 >= 1（维持 A* 启发式可采纳，消除绕弯麻花）
const BASE_STEP = 1.15;
const SHARE_STEP = 1.0;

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

function defaultSize(_m: SceneNode): { w: number; d: number; h: number } {
  return { w: 1, d: 1, h: 1 };
}

/** 将 (x, y, z, d) 压成唯一整数键（x,y ∈ [-256, 767], z ∈ [-4, 11], d ∈ [0, 5]） */
function stateKey(x: number, y: number, z: number, d: number): number {
  const xi = x + 256;
  const yi = y + 256;
  const zi = z + 4;
  return (((xi * 1024 + yi) * 16 + zi) * 6) + d;
}

/** 将 (x, y, z) 压成快速整数体素键，避免在 A* 热点循环里频繁拼接字符串 */
function voxelKey(x: number, y: number, z: number): number {
  return ((x + 256) * 1024 + (y + 256)) * 16 + (z + 4);
}

/**
 * 不可变共享分组键（彻底消灭传递合并与异种流体混管）：
 * - power：同连通电网共享电缆干线树（power:<root>）；
 * - item：严格同源（同一发出节点 w.a）允许 T 型分流（item:src:<w.a>）；
 * - fluid：严格同源且同种流体（fluid:src:<w.a>:<fluid>），绝不允许不同流体混入同一管道！
 *
 * 例外：多台机器向同一大箱子/储罐的高扇入入口（同目标且同流体），
 * 仅在紧邻该目标机器的 1 格接驳口处允许共享入口体素，中段路径仍保持严格同源独立，
 * 这样既避免 11 条进蒸汽罐的管道围死 1×1 储罐侧面，又绝不把不同产线粘成麻花。
 */
function shareGroupKey(w: SceneWire, powerNet?: string): string {
  if (w.medium === 'power') return `power:${powerNet ?? w.id}`;
  if (w.medium === 'fluid') return `fluid:${w.a}:${w.fluid ?? w.id}`;
  return `item:${w.a}`;
}

/** 同目标同介质（流体还须同种流体）的端口汇流键（仅限紧邻目标机器的接驳体素） */
function sinkPortKey(w: SceneWire): string {
  if (w.medium === 'fluid') return `sink:fluid:${w.b}:${w.fluid ?? w.id}`;
  if (w.medium === 'item') return `sink:item:${w.b}`;
  return '';
}

interface VoxelEntry {
  wireId: string;
  medium: Medium;
  group: string;
  /** 仅当该体素是某条边的终点接驳格时记录其 sinkPortKey，供同目标同流体汇入同一入口 */
  sinkKey?: string;
}

interface VoxelOccupancy {
  entries: VoxelEntry[];
}

function entryCompatible(e: VoxelEntry, w: SceneWire, group: string, isGoalCell: boolean, wSinkKey: string): boolean {
  if (e.medium !== w.medium) return false;
  if (e.group === group) return true;
  // 同目标且同种流体（如 11 台锅炉汇聚到同一个蒸汽储罐）允许并入同一条干线
  if (w.medium === 'fluid' && wSinkKey && e.sinkKey === wSinkKey) return true;
  // 物品管仅在紧邻同一目标箱子/机器的接驳口最后 1 格允许汇入（中段保持严格同源独立）
  if (isGoalCell && w.medium === 'item' && wSinkKey && e.sinkKey === wSinkKey) return true;
  return false;
}

function canOccupyVoxel(
  occ: VoxelOccupancy | undefined,
  w: SceneWire,
  group: string,
  isGoalCell: boolean,
  wSinkKey: string,
): { compatible: boolean; shared: boolean; conflictWires: string[] } {
  if (!occ || !occ.entries.length) return { compatible: true, shared: false, conflictWires: [] };
  const conflicts: string[] = [];
  let shared = false;
  for (const e of occ.entries) {
    if (e.wireId === w.id) continue;
    if (entryCompatible(e, w, group, isGoalCell, wSinkKey)) {
      shared = true;
    } else {
      conflicts.push(e.wireId);
    }
  }
  return { compatible: conflicts.length === 0, shared, conflictWires: conflicts };
}

function buildPowerNets(wires: SceneWire[]): Map<string, string> {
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

/** 每种介质的默认目标高度层：电缆 z=-1，物品 z=0，流体 z=1（若边显式指定 level<0 则走夹层） */
function preferredZOf(w: SceneWire): number {
  if ((w.level ?? 0) < 0) return -1;
  if (w.medium === 'power') return -1;
  if (w.medium === 'fluid') return 1;
  return 0;
}

/** 高度偏置：强烈引导各介质走各自专属管廊层，同时允许在必要时平滑起落避让 */
function layerCost(nz: number, w: SceneWire, prefZ: number): number {
  if (nz === prefZ) return 0;
  if ((w.level ?? 0) < 0) {
    return nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.6 + Math.max(0, nz) * 0.6;
  }
  if (w.medium === 'power') {
    // 电缆：首选 z=-1 地下夹层，拥堵顺延 z=-2 / z=-3，极少升到地面
    if (nz === -2) return 0.22;
    if (nz === -3) return 0.5;
    if (nz === 0) return 1.15;
    return 1.8 + nz * 0.5;
  }
  if (w.medium === 'fluid') {
    // 流体：首选 z=1 空中低架管廊，备选 z=2 高架或 z=0 贴地（尽量不和电缆抢地下夹层）
    if (nz === 2) return 0.45;
    if (nz === 0) return 1.85;
    if (nz === -1) return 1.1;
    return 1.5 + Math.abs(nz - 1) * 0.3;
  }
  // 物品：首选 z=0 地面明管，跨线时优先下穿 z=-2 / z=-1 或小跨桥 z=1
  if (nz === 1) return 0.55;
  if (nz === -1) return 0.65;
  if (nz === -2) return 0.85;
  if (nz === 2) return 1.15;
  return 1.2;
}

/** 收集一台机器 6 面的外部可接驳体素，按介质首选层排序偏置 */
function portCandidates(
  m: SceneNode,
  sizeOf: SizeResolver,
  machineOcc: Set<number>,
  w: SceneWire,
  prefZ: number,
  box: RouteBounds,
): { cell: Cell; dir: number; bias: number }[] {
  const s = sizeOf(m);
  const wX = s.w, dY = s.d, hZ = s.h ?? 1;
  const out: { cell: Cell; dir: number; bias: number }[] = [];
  const seen = new Set<number>();

  const pushIfFree = (x: number, y: number, z: number, dir: number, bias: number) => {
    if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY || z < box.minZ || z > box.maxZ) return;
    const k = voxelKey(x, y, z);
    if (machineOcc.has(k) || seen.has(k)) return;
    seen.add(k);
    out.push({ cell: [x, y, z], dir, bias });
  };

  // 1) 底面接口（z = -1，电缆独占首选；物品/流体仅作拥堵兜底，避免和电缆抢底面）
  const bottomBias = prefZ < 0 ? 0 : (w.medium === 'fluid' ? 1.8 : 1.35);
  for (let dx = 0; dx < wX; dx++) {
    for (let dy = 0; dy < dY; dy++) {
      pushIfFree(m.x + dx, m.y + dy, -1, 5, bottomBias);
    }
  }

  // 2) 顶面接口（h <= maxZ，1×1×1 单方块机器顶面在 z = 1，流体首选直出低架管廊）
  if (hZ <= box.maxZ) {
    // 顶面出管容易遮挡机器顶条：柔和推后，优先从侧面出管走走廊再抬升至 z=1
    const topBias = prefZ < 0 ? 2.6 : (w.medium === 'fluid' ? 0.55 : 1.25);
    for (let dx = 0; dx < wX; dx++) {
      for (let dy = 0; dy < dY; dy++) {
        pushIfFree(m.x + dx, m.y + dy, hZ, 4, topBias);
      }
    }
  }

  // 3) 四个侧面（z = 0..min(h-1, maxZ)）
  const maxSideZ = Math.min(hZ - 1, box.maxZ);
  for (let dz = 0; dz <= maxSideZ; dz++) {
    // 流体从 1×1 机器侧面 (z=0) 出管到旁边走廊再抬升至 z=1 管廊，因此侧面偏置更低
    const zBias = w.medium === 'fluid'
      ? (dz === 1 ? 0 : dz === 0 ? 0.5 : 0.75)
      : Math.abs(dz - prefZ) * 0.45;
    for (let dy = 0; dy < dY; dy++) {
      pushIfFree(m.x + wX, m.y + dy, dz, 0, zBias);
      pushIfFree(m.x - 1, m.y + dy, dz, 2, zBias);
    }
    for (let dx = 0; dx < wX; dx++) {
      // +Y 是机器正面（朝向玩家），略微加偏置优先走两侧和背面
      pushIfFree(m.x + dx, m.y + dY, dz, 1, zBias + 0.25);
      pushIfFree(m.x + dx, m.y - 1, dz, 3, zBias);
    }
  }

  return out;
}

/** 记录目标机器周围端口格：避免过路无关管线顺手占掉别人仅有的 1×1 接驳口 */
function buildPortReservedMap(nodes: SceneNode[], sizeOf: SizeResolver, machineOcc: Set<number>): Map<number, Set<string>> {
  const map = new Map<number, Set<string>>();
  const add = (x: number, y: number, z: number, nodeId: string) => {
    const k = voxelKey(x, y, z);
    if (machineOcc.has(k)) return;
    let s = map.get(k);
    if (!s) { s = new Set(); map.set(k, s); }
    s.add(nodeId);
  };
  for (const m of nodes) {
    const s = sizeOf(m);
    const wX = s.w, dY = s.d, hZ = s.h ?? 1;
    for (let dx = 0; dx < wX; dx++) {
      for (let dy = 0; dy < dY; dy++) {
        add(m.x + dx, m.y + dy, -1, m.id);
        if (hZ <= MAX_Z) add(m.x + dx, m.y + dy, hZ, m.id);
      }
    }
    for (let dy = 0; dy < dY; dy++) {
      add(m.x + wX, m.y + dy, 0, m.id);
      add(m.x - 1, m.y + dy, 0, m.id);
    }
    for (let dx = 0; dx < wX; dx++) {
      add(m.x + dx, m.y + dY, 0, m.id);
      add(m.x + dx, m.y - 1, 0, m.id);
    }
  }
  return map;
}

/** 单条管线 3D 体素 A* 求解（可采纳启发式 + 历史拥堵代价，支持 Rip-up & Reroute） */
function routeWire3D(
  a: SceneNode,
  b: SceneNode,
  w: SceneWire,
  group: string,
  wSinkKey: string,
  machineOcc: Set<number>,
  portReserved: Map<number, Set<string>>,
  pipeOcc: Map<number, VoxelOccupancy>,
  congestion: Map<number, number>,
  sizeOf: SizeResolver,
  box: RouteBounds,
  strict: boolean,
): Cell[] | null {
  const prefZ = preferredZOf(w);
  const starts = portCandidates(a, sizeOf, machineOcc, w, prefZ, box);
  const goalList = portCandidates(b, sizeOf, machineOcc, w, prefZ, box);
  if (!starts.length || !goalList.length) return null;

  const goalSet = new Set<number>();
  const goalBiasMap = new Map<number, number>();
  for (const g of goalList) {
    const gk = voxelKey(g.cell[0], g.cell[1], g.cell[2]);
    goalSet.add(gk);
    goalBiasMap.set(gk, g.bias);
  }

  const sb = sizeOf(b);
  const gcx = b.x + (sb.w - 1) / 2;
  const gcy = b.y + (sb.d - 1) / 2;
  // 严格可采纳启发式（下界为 SHARE_STEP = 1.0），在近距保最优，远距略微聚焦加速收敛
  const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const hWeight = distAB > 18 ? 1.25 : 1.08;
  const heur = (x: number, y: number, z: number) =>
    (Math.abs(x - gcx) + Math.abs(y - gcy)) * hWeight + Math.abs(z - prefZ) * 0.6;

  const maxCost = strict ? Math.max(4.5 * distAB + 56, 48) : Math.max(6.0 * distAB + 240, 220);

  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const nodePos = new Map<number, Cell>();
  const heap = new MinHeap();

  for (const st of starts) {
    const [sx, sy, sz] = st.cell;
    const skey = voxelKey(sx, sy, sz);
    const isGoal = goalSet.has(skey);
    const check = canOccupyVoxel(pipeOcc.get(skey), w, group, isGoal, wSinkKey);
    if (!check.compatible && strict) continue;
    const histPen = congestion.get(skey) ?? 0;
    const initG = st.bias + histPen + (check.compatible ? 0 : 28);
    const sk = stateKey(sx, sy, sz, st.dir);
    if (initG < (gScore.get(sk) ?? Infinity)) {
      gScore.set(sk, initG);
      nodePos.set(sk, [sx, sy, sz]);
      heap.push({ x: sx, y: sy, z: sz, d: st.dir, g: initG, f: initG + heur(sx, sy, sz) });
    }
  }

  let endKey = -1;
  let expansions = 0;
  // 随距离自适应扩展预算：控制耗时同时保证 50 格长跨距严格避撞不回退
  const maxExpansions = strict ? Math.min(12000, Math.max(3000, distAB * 240)) : Math.min(4500, Math.max(1500, distAB * 100));

  while (heap.size && expansions++ < maxExpansions) {
    const cur = heap.pop()!;
    const ck = stateKey(cur.x, cur.y, cur.z, cur.d);
    if (cur.g > (gScore.get(ck) ?? Infinity)) continue;
    if (goalSet.has(voxelKey(cur.x, cur.y, cur.z))) {
      endKey = ck;
      break;
    }
    if (cur.g > maxCost) continue;

    for (let d = 0; d < 6; d++) {
      if (d === OPP[cur.d]) continue;
      const [dx, dy, dz] = DIRS[d];
      const nx = cur.x + dx, ny = cur.y + dy, nz = cur.z + dz;
      if (nx < box.minX || nx > box.maxX || ny < box.minY || ny > box.maxY || nz < box.minZ || nz > box.maxZ) continue;
      const vk = voxelKey(nx, ny, nz);
      // 机器 3D 体积永远是绝对刚体，严禁穿模！
      if (machineOcc.has(vk)) continue;

      const isGoal = goalSet.has(vk);
      const check = canOccupyVoxel(pipeOcc.get(vk), w, group, isGoal, wSinkKey);
      if (!check.compatible && strict) continue;

      const stepCost = check.compatible ? (check.shared ? SHARE_STEP : BASE_STEP) : (BASE_STEP + 30);
      const turnCost = d === cur.d ? 0 : (d >= 4 || cur.d >= 4 ? 0.9 : 0.45);
      const zCost = isGoal ? (goalBiasMap.get(vk) ?? 0) * 0.35 : layerCost(nz, w, prefZ);
      const histPen = check.shared ? 0 : (congestion.get(vk) ?? 0);
      let portPen = 0;
      if (!isGoal && !check.shared) {
        const owners = portReserved.get(vk);
        if (owners) {
          for (const oid of owners) {
            if (oid !== a.id && oid !== b.id) {
              // 电缆在地下 z=-1 本就走机器底面，不自罚；非电缆过路时尽量绕开第三方机器端口
              portPen = w.medium === 'power' && nz < 0 ? 0.15 : 0.85;
              break;
            }
          }
        }
      }
      // 走廊软偏好：架空管 (z >= 1) 优先走机器间的空地过道，减少横穿机器头顶（保持温和惩罚不增加拥堵）
      let canopyPen = 0;
      if (nz >= 1 && !isGoal && !check.shared && machineOcc.has(voxelKey(nx, ny, 0))) {
        canopyPen = 1.15;
      }
      const nextG = cur.g + stepCost + turnCost + zCost + histPen + portPen + canopyPen;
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

function registerPath(
  w: SceneWire,
  path: Cell[],
  group: string,
  wSinkKey: string,
  pipeOcc: Map<number, VoxelOccupancy>,
): void {
  if (!path.length) return;
  const last = path[path.length - 1];
  const lastKey = voxelKey(last[0], last[1], last[2]);
  const visited = new Set<number>();
  walkVoxels(path, (x, y, z) => {
    const vk = voxelKey(x, y, z);
    if (visited.has(vk)) return;
    visited.add(vk);
    let occ = pipeOcc.get(vk);
    if (!occ) {
      occ = { entries: [] };
      pipeOcc.set(vk, occ);
    }
    occ.entries.push({
      wireId: w.id,
      medium: w.medium,
      group,
      sinkKey: (w.medium === 'fluid' || vk === lastKey) && wSinkKey ? wSinkKey : undefined,
    });
  });
}

function unregisterPath(wireId: string, path: Cell[] | undefined, pipeOcc: Map<number, VoxelOccupancy>): void {
  if (!path || !path.length) return;
  walkVoxels(path, (x, y, z) => {
    const vk = voxelKey(x, y, z);
    const occ = pipeOcc.get(vk);
    if (!occ) return;
    const next = occ.entries.filter(e => e.wireId !== wireId);
    if (next.length) occ.entries = next;
    else pipeOcc.delete(vk);
  });
}

/** 统计当前全图真实冲突体素与涉及碰撞的边 */
function evaluateCollisions(
  pipeOcc: Map<number, VoxelOccupancy>,
): { collisionVoxels: number; conflictWireIds: Set<string>; hotVoxels: number[] } {
  let collisionVoxels = 0;
  const conflictWireIds = new Set<string>();
  const hotVoxels: number[] = [];
  for (const [vk, occ] of pipeOcc.entries()) {
    const entries = occ.entries;
    if (entries.length < 2) continue;
    let bad = false;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i], b = entries[j];
        const ok = a.medium === b.medium && (a.group === b.group || (!!a.sinkKey && a.sinkKey === b.sinkKey));
        if (!ok) {
          bad = true;
          conflictWireIds.add(a.wireId);
          conflictWireIds.add(b.wireId);
        }
      }
    }
    if (bad) {
      collisionVoxels++;
      hotVoxels.push(vk);
    }
  }
  return { collisionVoxels, conflictWireIds, hotVoxels };
}

/** 全量 3D 体素布线求解（工业介质分层 + 严格同源并管 + Rip-up & Reroute 拆线重布） */
export function computePaths3D(state: SceneData, sizeOf: SizeResolver = defaultSize): RouteResult {
  const byId = new Map<string, SceneNode>();
  const machineOcc = new Set<number>();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (const m of state.nodes) {
    byId.set(m.id, m);
    const s = sizeOf(m);
    const w = s.w, d = s.d, h = s.h ?? 1;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        for (let dz = 0; dz < h; dz++) {
          machineOcc.add(voxelKey(m.x + dx, m.y + dy, dz));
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
  const portReserved = buildPortReservedMap(state.nodes, sizeOf, machineOcc);
  const wireMap = new Map<string, SceneWire>();
  const groupOf = new Map<string, string>();
  const sinkOf = new Map<string, string>();
  for (const w of state.wires) {
    wireMap.set(w.id, w);
    groupOf.set(w.id, shareGroupKey(w, powerNets.get(w.id)));
    sinkOf.set(w.id, sinkPortKey(w));
  }

  let pipeOcc = new Map<number, VoxelOccupancy>();
  const congestion = new Map<number, number>();
  let paths: Record<string, Cell[]> = {};
  const fallbackSet = new Set<string>();

  // 先按介质（物品 z=0 → 流体 z=1 → 电缆 z=-1，因为电缆地下三层空间最充裕，最后走最容易绕让）
  const medOrder: Record<Medium, number> = { item: 0, fluid: 1, power: 2 };
  const sorted = [...state.wires].sort((p, q) => {
    if (medOrder[p.medium] !== medOrder[q.medium]) return medOrder[p.medium] - medOrder[q.medium];
    const ap = byId.get(p.a), bp = byId.get(p.b);
    const aq = byId.get(q.a), bq = byId.get(q.b);
    const dp = ap && bp ? Math.abs(ap.x - bp.x) + Math.abs(ap.y - bp.y) : 0;
    const dq = aq && bq ? Math.abs(aq.x - bq.x) + Math.abs(aq.y - bq.y) : 0;
    if (dp !== dq) return dp - dq;
    return p.id.localeCompare(q.id);
  });

  const routeOne = (w: SceneWire): void => {
    const a = byId.get(w.a), b = byId.get(w.b);
    if (!a || !b) { paths[w.id] = []; return; }
    const grp = groupOf.get(w.id)!;
    const sk = sinkOf.get(w.id)!;
    fallbackSet.delete(w.id);

    let path = routeWire3D(a, b, w, grp, sk, machineOcc, portReserved, pipeOcc, congestion, sizeOf, box, true);
    if (!path) {
      path = routeWire3D(a, b, w, grp, sk, machineOcc, portReserved, pipeOcc, congestion, sizeOf, box, false);
      fallbackSet.add(w.id);
    }
    if (!path) {
      // 极端围死兜底：下潜至最深夹层 z = MIN_Z 走正交折线
      const sa = sizeOf(a), sb = sizeOf(b);
      const ax = a.x + Math.floor(sa.w / 2), ay = a.y + Math.floor(sa.d / 2);
      const bx = b.x + Math.floor(sb.w / 2), by = b.y + Math.floor(sb.d / 2);
      path = simplify3D([[ax, ay, -1], [ax, ay, MIN_Z], [bx, ay, MIN_Z], [bx, by, MIN_Z], [bx, by, -1]]);
    }
    paths[w.id] = path;
    registerPath(w, path, grp, sk, pipeOcc);
  };

  // 第一轮全量布线
  for (const w of sorted) routeOne(w);

  // Rip-up & Reroute（拆线重布，最多 3 轮 + 最优快照回滚）：只拆真正冲突边和紧邻端口的少量挡路边
  let bestEval = evaluateCollisions(pipeOcc);
  let bestFallback = fallbackSet.size;
  let bestPaths: Record<string, Cell[]> = { ...paths };

  for (let iter = 0; iter < 5; iter++) {
    const evalRes = iter === 0 ? bestEval : evaluateCollisions(pipeOcc);
    if (evalRes.collisionVoxels === 0 && fallbackSet.size === 0) break;

    const toRip = new Set<string>([...evalRes.conflictWireIds, ...fallbackSet]);
    if (!toRip.size) break;

    // 给冲突热点体素累加历史拥堵成本（Negotiated Congestion）
    for (const vk of evalRes.hotVoxels) {
      congestion.set(vk, (congestion.get(vk) ?? 0) + 3.2);
    }
    // 拆掉冲突/回退边起终点端口上挡路的邻居，让被堵死的边先拿到干净接驳口
    for (const wid of new Set<string>([...fallbackSet, ...evalRes.conflictWireIds])) {
      const fw = wireMap.get(wid);
      if (!fw) continue;
      const na = byId.get(fw.a), nb = byId.get(fw.b);
      for (const n of [na, nb]) {
        if (!n) continue;
        for (const p of portCandidates(n, sizeOf, machineOcc, fw, preferredZOf(fw), box)) {
          const occ = pipeOcc.get(voxelKey(p.cell[0], p.cell[1], p.cell[2]));
          if (!occ) continue;
          for (const e of occ.entries) {
            if (e.wireId !== wid && toRip.size < 36) {
              toRip.add(e.wireId);
            }
          }
        }
      }
    }

    for (const wid of toRip) {
      unregisterPath(wid, paths[wid], pipeOcc);
    }
    const ripList = [...toRip]
      .map(id => wireMap.get(id)!)
      .filter(Boolean)
      .sort((p, q) => {
        const pf = fallbackSet.has(p.id) ? 0 : evalRes.conflictWireIds.has(p.id) ? 1 : 2;
        const qf = fallbackSet.has(q.id) ? 0 : evalRes.conflictWireIds.has(q.id) ? 1 : 2;
        if (pf !== qf) return pf - qf;
        const ap = byId.get(p.a), bp = byId.get(p.b);
        const aq = byId.get(q.a), bq = byId.get(q.b);
        const dp = ap && bp ? Math.abs(ap.x - bp.x) + Math.abs(ap.y - bp.y) : 0;
        const dq = aq && bq ? Math.abs(aq.x - bq.x) + Math.abs(aq.y - bq.y) : 0;
        return dq - dp || p.id.localeCompare(q.id);
      });
    for (const w of ripList) routeOne(w);

    const after = evaluateCollisions(pipeOcc);
    const better =
      after.collisionVoxels < bestEval.collisionVoxels ||
      (after.collisionVoxels === bestEval.collisionVoxels && fallbackSet.size < bestFallback);
    if (better) {
      bestEval = after;
      bestFallback = fallbackSet.size;
      bestPaths = { ...paths };
    }
    if (bestEval.collisionVoxels === 0 && bestFallback === 0) break;
  }

  const finalPaths = bestPaths;
  let totalVoxels = 0;
  let elevatedWires = 0;
  for (const w of state.wires) {
    const p = finalPaths[w.id];
    if (!p || !p.length) continue;
    let isElevated = false;
    walkVoxels(p, (_x, _y, z) => {
      totalVoxels++;
      if (z !== 0) isElevated = true;
    });
    if (isElevated) elevatedWires++;
  }

  return {
    paths: finalPaths,
    metrics: {
      totalVoxels,
      elevatedWires,
      collisions: bestEval.collisionVoxels,
      fallbackWires: bestFallback,
    },
  };
}

/** 兼容旧签名：仅返回路径映射 */
export function computePaths(state: SceneData, sizeOf: SizeResolver = defaultSize): Record<string, Cell[]> {
  return computePaths3D(state, sizeOf).paths;
}
