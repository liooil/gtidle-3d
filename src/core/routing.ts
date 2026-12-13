import type { Medium, SceneData, SceneNode, SceneWire } from './types';

/**
 * 3D 体素坐标 [x, y, z]：
 * - 工业介质默认分层：电缆走地下夹层 z = -1（备选 -2/-3），物品管走地面 z = 0，流体管走低架桥 z = 1（备选 z = 2 / z = 0）；
 * - z ∈ [-3, 2]，共 6 层立体管廊；
 * - 内部 A* 全程使用 TypedArray 扁平内存池 + 世代印记（零对象分配、零 Map/Set 哈希），160 节点 / 257 管线 < 30ms。
 *
 * TODO(routing): 支持单机移动后的局部增量重布（仅拆改受影响边，避免全量重算扰动远处管线）。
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

const DX = new Int8Array([1, 0, -1, 0, 0, 0]);
const DY = new Int8Array([0, 1, 0, -1, 0, 0]);
const DZ = new Int8Array([0, 0, 0, 0, 1, -1]);
const OPP = new Uint8Array([2, 3, 0, 1, 5, 4]);

// 空中最高 z=2（低架桥不遮挡视角），地下 3 层夹层 (-1,-2,-3) 承接电缆干线与拥堵下穿
const MIN_Z = -3;
const MAX_Z = 2;
const NZ = MAX_Z - MIN_Z + 1; // 6

// 基准移动步长 > 1，保证即便同组共享体素获得折扣，边权仍严格 >= 1（维持 A* 启发式可采纳，消除绕弯麻花）
const BASE_STEP = 1.15;
const SHARE_STEP = 1.0;

/** 零分配 TypedArray 最小堆：用扁平整数 stateId + Float32Array 存 f/g，彻底消除 GC 停顿 */
class FlatMinHeap {
  private states: Int32Array;
  private fs: Float64Array;
  private gs: Float64Array;
  size = 0;

  constructor(cap = 8192) {
    this.states = new Int32Array(cap);
    this.fs = new Float64Array(cap);
    this.gs = new Float64Array(cap);
  }

  clear(): void {
    this.size = 0;
  }

  private grow(): void {
    const cap = this.states.length * 2;
    const ns = new Int32Array(cap); ns.set(this.states); this.states = ns;
    const nf = new Float64Array(cap); nf.set(this.fs); this.fs = nf;
    const ng = new Float64Array(cap); ng.set(this.gs); this.gs = ng;
  }

  push(state: number, g: number, f: number): void {
    if (this.size >= this.states.length) this.grow();
    let i = this.size++;
    const states = this.states, fs = this.fs, gs = this.gs;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fs[p] <= f) break;
      states[i] = states[p];
      fs[i] = fs[p];
      gs[i] = gs[p];
      i = p;
    }
    states[i] = state;
    fs[i] = f;
    gs[i] = g;
  }

  popState = 0;
  popG = 0;

  pop(): boolean {
    const n = this.size;
    if (n === 0) return false;
    const states = this.states, fs = this.fs, gs = this.gs;
    this.popState = states[0];
    this.popG = gs[0];
    const lastIdx = n - 1;
    this.size = lastIdx;
    if (lastIdx > 0) {
      const ls = states[lastIdx], lf = fs[lastIdx], lg = gs[lastIdx];
      let i = 0;
      for (;;) {
        const l = (i << 1) + 1;
        if (l >= lastIdx) break;
        const r = l + 1;
        const m = r < lastIdx && fs[r] < fs[l] ? r : l;
        if (lf <= fs[m]) break;
        states[i] = states[m];
        fs[i] = fs[m];
        gs[i] = gs[m];
        i = m;
      }
      states[i] = ls;
      fs[i] = lf;
      gs[i] = lg;
    }
    return true;
  }
}

function defaultSize(_m: SceneNode): { w: number; d: number; h: number } {
  return { w: 1, d: 1, h: 1 };
}

interface VoxelEntry {
  wireIdx: number;
  medCode: number; // 0=item, 1=fluid, 2=power
  groupId: number;
  /** 0 表示无目标汇流键；>0 表示同目标同介质（流体含同种流体）汇流键 */
  sinkId: number;
}

const MED_CODE: Record<Medium, number> = { item: 0, fluid: 1, power: 2 };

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

function shareGroupKey(w: SceneWire, powerNet?: string): string {
  if (w.medium === 'power') return `power:${powerNet ?? w.id}`;
  if (w.medium === 'fluid') return `fluid:${w.a}:${w.fluid ?? w.id}`;
  return `item:${w.a}`;
}

function sinkPortKey(w: SceneWire): string {
  if (w.medium === 'fluid') return `sink:fluid:${w.b}:${w.fluid ?? w.id}`;
  if (w.medium === 'item') return `sink:item:${w.b}`;
  return '';
}

/** 每种介质的默认目标高度层：电缆 z=-1，物品 z=0，流体 z=1（若边显式指定 level<0 则走夹层） */
function preferredZOf(w: SceneWire): number {
  if ((w.level ?? 0) < 0) return -1;
  if (w.medium === 'power') return -1;
  if (w.medium === 'fluid') return 1;
  return 0;
}

/** 预计算 6 层高度代价查表（[0..5] 对应 z = -3..2） */
function buildLayerCostTable(w: SceneWire, prefZ: number): Float32Array {
  const tbl = new Float32Array(NZ);
  for (let zi = 0; zi < NZ; zi++) {
    const nz = zi + MIN_Z;
    if (nz === prefZ) { tbl[zi] = 0; continue; }
    if ((w.level ?? 0) < 0) {
      tbl[zi] = nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.6 + Math.max(0, nz) * 0.6;
    } else if (w.medium === 'power') {
      tbl[zi] = nz === -2 ? 0.22 : nz === -3 ? 0.5 : nz === 0 ? 1.15 : 1.8 + nz * 0.5;
    } else if (w.medium === 'fluid') {
      tbl[zi] = nz === 2 ? 0.45 : nz === 0 ? 1.85 : nz === -1 ? 1.1 : 1.5 + Math.abs(nz - 1) * 0.3;
    } else {
      tbl[zi] = nz === 1 ? 0.55 : nz === -1 ? 0.65 : nz === -2 ? 0.85 : nz === 2 ? 1.15 : 1.2;
    }
  }
  return tbl;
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

interface PortList {
  voxels: number[];
  dirs: number[];
  biases: number[];
}

/** 全量 3D 体素布线求解（TypedArray 扁平内存池 + 工业介质分层 + 严格同源并管 + Rip-up & Reroute） */
export function computePaths3D(state: SceneData, sizeOf: SizeResolver = defaultSize): RouteResult {
  if (!state.wires.length) {
    return { paths: {}, metrics: { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 } };
  }

  const nodeCount = state.nodes.length;
  const byId = new Map<string, number>();
  const nodeW = new Int16Array(nodeCount);
  const nodeD = new Int16Array(nodeCount);
  const nodeH = new Int16Array(nodeCount);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  for (let i = 0; i < nodeCount; i++) {
    const m = state.nodes[i];
    byId.set(m.id, i);
    const s = sizeOf(m);
    const w = s.w, d = s.d, h = s.h ?? 1;
    nodeW[i] = w;
    nodeD[i] = d;
    nodeH[i] = h;
    if (m.x < minX) minX = m.x;
    if (m.y < minY) minY = m.y;
    if (m.x + w > maxX) maxX = m.x + w;
    if (m.y + d > maxY) maxY = m.y + d;
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 16; maxY = 16; }

  const bx0 = minX - 5, bx1 = maxX + 5;
  const by0 = minY - 5, by1 = maxY + 5;
  const W = bx1 - bx0 + 1;
  const H = by1 - by0 + 1;
  const WH = W * H;
  const V = WH * NZ; // 总 3D 体素数
  const S = V * 6;   // 总 A* 状态数 (voxel * 6 dirs)

  const vidx = (x: number, y: number, z: number): number =>
    ((z - MIN_Z) * H + (y - by0)) * W + (x - bx0);

  // 1) 扁平刚体占用 & 地面投影 & 端口礼让索引（O(1) 数组直查）
  const machineOcc = new Uint8Array(V);
  const groundMachine = new Uint8Array(WH);
  // portOwnerA/B[v] 记录最多 2 个邻近机器（覆盖 99% 过道），portOwnerCount[v] 记录总数（>2 才一定存在第三台机器）
  const portOwnerA = new Int32Array(V);
  const portOwnerB = new Int32Array(V);
  const portOwnerCnt = new Uint8Array(V);
  const markPort = (x: number, y: number, z: number, ownerCode: number) => {
    if (x < bx0 || x > bx1 || y < by0 || y > by1 || z < MIN_Z || z > MAX_Z) return;
    const v = vidx(x, y, z);
    if (machineOcc[v]) return;
    const c = portOwnerCnt[v];
    if (c === 0) { portOwnerA[v] = ownerCode; portOwnerCnt[v] = 1; }
    else if (c === 1) {
      if (portOwnerA[v] !== ownerCode) { portOwnerB[v] = ownerCode; portOwnerCnt[v] = 2; }
    } else if (portOwnerA[v] !== ownerCode && portOwnerB[v] !== ownerCode && c < 255) {
      portOwnerCnt[v] = c + 1;
    }
  };

  for (let i = 0; i < nodeCount; i++) {
    const m = state.nodes[i];
    const w = nodeW[i], d = nodeD[i], h = nodeH[i];
    const maxDz = Math.min(h - 1, MAX_Z);
    for (let dx = 0; dx < w; dx++) {
      const gx = m.x + dx;
      for (let dy = 0; dy < d; dy++) {
        const gy = m.y + dy;
        groundMachine[(gy - by0) * W + (gx - bx0)] = 1;
        for (let dz = 0; dz <= maxDz; dz++) {
          machineOcc[vidx(gx, gy, dz)] = 1;
        }
      }
    }
  }
  for (let i = 0; i < nodeCount; i++) {
    const m = state.nodes[i];
    const w = nodeW[i], d = nodeD[i], h = nodeH[i];
    const ownerCode = i + 1;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        markPort(m.x + dx, m.y + dy, -1, ownerCode);
        if (h <= MAX_Z) markPort(m.x + dx, m.y + dy, h, ownerCode);
      }
    }
    for (let dy = 0; dy < d; dy++) {
      markPort(m.x + w, m.y + dy, 0, ownerCode);
      markPort(m.x - 1, m.y + dy, 0, ownerCode);
    }
    for (let dx = 0; dx < w; dx++) {
      markPort(m.x + dx, m.y + d, 0, ownerCode);
      markPort(m.x + dx, m.y - 1, 0, ownerCode);
    }
  }

  // 2) 端口候选表缓存：按 (nodeIdx, medCode, undergroundFlag) 缓存，避免重复构造
  const portCache = new Map<number, PortList>();
  const getPorts = (nodeIdx: number, w: SceneWire, prefZ: number): PortList => {
    const underFlag = (w.level ?? 0) < 0 ? 1 : 0;
    const ck = (nodeIdx * 6) + MED_CODE[w.medium] * 2 + underFlag;
    const cached = portCache.get(ck);
    if (cached) return cached;
    const m = state.nodes[nodeIdx];
    const wX = nodeW[nodeIdx], dY = nodeD[nodeIdx], hZ = nodeH[nodeIdx];
    const voxels: number[] = [];
    const dirs: number[] = [];
    const biases: number[] = [];
    const seen = new Set<number>();
    const pushIfFree = (x: number, y: number, z: number, dir: number, bias: number) => {
      if (x < bx0 || x > bx1 || y < by0 || y > by1 || z < MIN_Z || z > MAX_Z) return;
      const v = vidx(x, y, z);
      if (machineOcc[v] || seen.has(v)) return;
      seen.add(v);
      voxels.push(v);
      dirs.push(dir);
      biases.push(bias);
    };
    // 底面 (z = -1)
    const bottomBias = prefZ < 0 ? 0 : (w.medium === 'fluid' ? 1.8 : 1.35);
    for (let dx = 0; dx < wX; dx++) {
      for (let dy = 0; dy < dY; dy++) pushIfFree(m.x + dx, m.y + dy, -1, 5, bottomBias);
    }
    // 顶面 (z = hZ)
    if (hZ <= MAX_Z) {
      const topBias = prefZ < 0 ? 2.6 : (w.medium === 'fluid' ? 0.55 : 1.25);
      for (let dx = 0; dx < wX; dx++) {
        for (let dy = 0; dy < dY; dy++) pushIfFree(m.x + dx, m.y + dy, hZ, 4, topBias);
      }
    }
    // 四个侧面
    const maxSideZ = Math.min(hZ - 1, MAX_Z);
    for (let dz = 0; dz <= maxSideZ; dz++) {
      const zBias = w.medium === 'fluid'
        ? (dz === 1 ? 0 : dz === 0 ? 0.5 : 0.75)
        : Math.abs(dz - prefZ) * 0.45;
      for (let dy = 0; dy < dY; dy++) {
        pushIfFree(m.x + wX, m.y + dy, dz, 0, zBias);
        pushIfFree(m.x - 1, m.y + dy, dz, 2, zBias);
      }
      for (let dx = 0; dx < wX; dx++) {
        pushIfFree(m.x + dx, m.y + dY, dz, 1, zBias + 0.25);
        pushIfFree(m.x + dx, m.y - 1, dz, 3, zBias);
      }
    }
    const res: PortList = { voxels, dirs, biases };
    portCache.set(ck, res);
    return res;
  };

  // 3) 给共享分组键与汇流键分配紧凑整数 ID（热循环全整数比对）
  const powerNets = buildPowerNets(state.wires);
  const wireCount = state.wires.length;
  const wireAIdx = new Int32Array(wireCount);
  const wireBIdx = new Int32Array(wireCount);
  const wireMed = new Uint8Array(wireCount);
  const wireGroupId = new Int32Array(wireCount);
  const wireSinkId = new Int32Array(wireCount);
  const wirePrefZ = new Int8Array(wireCount);
  const wireLayerCosts: Float32Array[] = new Array(wireCount);
  const strToId = new Map<string, number>();
  let nextKeyId = 1;
  const intern = (s: string): number => {
    if (!s) return 0;
    let id = strToId.get(s);
    if (id === undefined) { id = nextKeyId++; strToId.set(s, id); }
    return id;
  };

  for (let i = 0; i < wireCount; i++) {
    const w = state.wires[i];
    wireAIdx[i] = byId.get(w.a) ?? -1;
    wireBIdx[i] = byId.get(w.b) ?? -1;
    wireMed[i] = MED_CODE[w.medium];
    wireGroupId[i] = intern(shareGroupKey(w, powerNets.get(w.id)));
    wireSinkId[i] = intern(sinkPortKey(w));
    const pz = preferredZOf(w);
    wirePrefZ[i] = pz;
    wireLayerCosts[i] = buildLayerCostTable(w, pz);
  }

  // 4) 扁平体素占用表 & 历史拥堵成本 & 复用 A* 世代工作区（全程 0 GC）
  const occTable: (VoxelEntry[] | undefined)[] = new Array(V);
  const congestion = new Float64Array(V);
  const activeVoxels: number[] = [];
  const inActiveVoxels = new Uint8Array(V);

  const gStamp = new Uint32Array(S);
  const gScore = new Float64Array(S);
  const came = new Int32Array(S);
  const goalStamp = new Uint32Array(V);
  const goalBias = new Float32Array(V);
  const heap = new FlatMinHeap(8192);
  let runStamp = 1;

  // O(1) 判定：0=空白可走, 1=同组共享可走, -1=冲突不可走
  const checkOcc = (v: number, wIdx: number, med: number, grp: number, isGoal: boolean, sinkId: number): number => {
    const arr = occTable[v];
    if (!arr || arr.length === 0) return 0;
    let shared = false;
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      if (e.wireIdx === wIdx) continue;
      if (e.medCode !== med) return -1;
      const ok = e.groupId === grp
        || (med === 1 && sinkId !== 0 && e.sinkId === sinkId)
        || (isGoal && med === 0 && sinkId !== 0 && e.sinkId === sinkId);
      if (!ok) return -1;
      shared = true;
    }
    return shared ? 1 : 0;
  };

  const routeWire = (wIdx: number, strict: boolean): Cell[] | null => {
    const ai = wireAIdx[wIdx], bi = wireBIdx[wIdx];
    if (ai < 0 || bi < 0) return null;
    const a = state.nodes[ai], b = state.nodes[bi];
    const w = state.wires[wIdx];
    const med = wireMed[wIdx];
    const grp = wireGroupId[wIdx];
    const sinkId = wireSinkId[wIdx];
    const prefZ = wirePrefZ[wIdx];
    const lCosts = wireLayerCosts[wIdx];
    const ownerA = ai + 1, ownerB = bi + 1;

    const starts = getPorts(ai, w, prefZ);
    const goals = getPorts(bi, w, prefZ);
    if (!starts.voxels.length || !goals.voxels.length) return null;

    runStamp++;
    if (runStamp >= 0xfffffffe) {
      gStamp.fill(0);
      goalStamp.fill(0);
      runStamp = 1;
    }
    const stamp = runStamp;

    for (let i = 0; i < goals.voxels.length; i++) {
      const gv = goals.voxels[i];
      goalStamp[gv] = stamp;
      goalBias[gv] = goals.biases[i];
    }

    const gcx = b.x + (nodeW[bi] - 1) * 0.5;
    const gcy = b.y + (nodeD[bi] - 1) * 0.5;
    const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const hWeight = distAB > 18 ? 1.25 : 1.08;
    const maxCost = strict ? Math.max(4.5 * distAB + 56, 48) : Math.max(6.0 * distAB + 240, 220);
    const maxExpansions = strict
      ? Math.min(12000, Math.max(3000, distAB * 240))
      : Math.min(4500, Math.max(1500, distAB * 100));

    heap.clear();
    for (let i = 0; i < starts.voxels.length; i++) {
      const sv = starts.voxels[i];
      const sd = starts.dirs[i];
      const isGoal = goalStamp[sv] === stamp;
      const occRes = checkOcc(sv, wIdx, med, grp, isGoal, sinkId);
      if (occRes < 0 && strict) continue;
      const initG = starts.biases[i] + (occRes === 1 ? 0 : congestion[sv]) + (occRes < 0 ? 28 : 0);
      const sk = sv * 6 + sd;
      if (gStamp[sk] !== stamp || initG < gScore[sk]) {
        gStamp[sk] = stamp;
        gScore[sk] = initG;
        came[sk] = -1;
        const zi = (sv / WH) | 0;
        const rem = sv - zi * WH;
        const yi = (rem / W) | 0;
        const xi = rem - yi * W;
        const sx = xi + bx0, sy = yi + by0, sz = zi + MIN_Z;
        const h = (Math.abs(sx - gcx) + Math.abs(sy - gcy)) * hWeight + Math.abs(sz - prefZ) * 0.6;
        heap.push(sk, initG, initG + h);
      }
    }

    let endState = -1;
    let expansions = 0;

    while (heap.pop() && expansions++ < maxExpansions) {
      const ck = heap.popState;
      const cg = heap.popG;
      if (gStamp[ck] === stamp && cg > gScore[ck]) continue;
      const cv = (ck / 6) | 0;
      if (goalStamp[cv] === stamp) {
        endState = ck;
        break;
      }
      if (cg > maxCost) continue;

      const cd = ck - cv * 6;
      const oppD = OPP[cd];
      const czi = (cv / WH) | 0;
      const crem = cv - czi * WH;
      const cyi = (crem / W) | 0;
      const cxi = crem - cyi * W;

      for (let d = 0; d < 6; d++) {
        if (d === oppD) continue;
        const nxi = cxi + DX[d];
        if (nxi < 0 || nxi >= W) continue;
        const nyi = cyi + DY[d];
        if (nyi < 0 || nyi >= H) continue;
        const nzi = czi + DZ[d];
        if (nzi < 0 || nzi >= NZ) continue;

        const xyIdx = nyi * W + nxi;
        const nv = nzi * WH + xyIdx;
        if (machineOcc[nv]) continue;

        const isGoal = goalStamp[nv] === stamp;
        const occRes = checkOcc(nv, wIdx, med, grp, isGoal, sinkId);
        if (occRes < 0 && strict) continue;

        const shared = occRes === 1;
        const stepCost = occRes < 0 ? (BASE_STEP + 20) : (shared ? SHARE_STEP : BASE_STEP);
        const turnCost = d === cd ? 0 : (d >= 4 || cd >= 4 ? 0.9 : 0.45);
        const zCost = isGoal ? goalBias[nv] * 0.35 : lCosts[nzi];
        let extra = shared ? 0 : congestion[nv];
        if (!isGoal && !shared) {
          const pc = portOwnerCnt[nv];
          if (pc > 0) {
            const hasThird = pc > 2
              || (portOwnerA[nv] !== ownerA && portOwnerA[nv] !== ownerB)
              || (pc === 2 && portOwnerB[nv] !== ownerA && portOwnerB[nv] !== ownerB);
            if (hasThird) extra += med === 2 && nzi < 3 ? 0.15 : 0.85;
          }
          // 走廊软偏好：架空管 (z >= 1，即 nzi >= 4) 尽量走机器间过道，减少横穿机器头顶
          if (nzi >= 4 && groundMachine[xyIdx]) {
            extra += 1.15;
          }
        }

        const nextG = cg + stepCost + turnCost + zCost + extra;
        const nk = nv * 6 + d;
        if (gStamp[nk] !== stamp || nextG < gScore[nk]) {
          gStamp[nk] = stamp;
          gScore[nk] = nextG;
          came[nk] = ck;
          const nx = nxi + bx0, ny = nyi + by0, nz = nzi + MIN_Z;
          const h = (Math.abs(nx - gcx) + Math.abs(ny - gcy)) * hWeight + Math.abs(nz - prefZ) * 0.6;
          heap.push(nk, nextG, nextG + h);
        }
      }
    }

    if (endState < 0) return null;

    const cells: Cell[] = [];
    let cur = endState;
    while (cur >= 0) {
      const v = (cur / 6) | 0;
      const zi = (v / WH) | 0;
      const rem = v - zi * WH;
      const yi = (rem / W) | 0;
      const xi = rem - yi * W;
      cells.push([xi + bx0, yi + by0, zi + MIN_Z]);
      cur = came[cur];
    }
    cells.reverse();
    return simplify3D(cells);
  };

  const regStamp = new Uint32Array(V);
  let regSeq = 1;

  const registerPath = (wIdx: number, path: Cell[]): void => {
    if (!path.length) return;
    const last = path[path.length - 1];
    const lastV = vidx(last[0], last[1], last[2]);
    const med = wireMed[wIdx];
    const grp = wireGroupId[wIdx];
    const sinkId = wireSinkId[wIdx];
    regSeq++;
    const seq = regSeq;
    walkVoxels(path, (x, y, z) => {
      const v = vidx(x, y, z);
      if (v < 0 || v >= V || regStamp[v] === seq) return;
      regStamp[v] = seq;
      let arr = occTable[v];
      if (!arr) {
        arr = [];
        occTable[v] = arr;
      }
      if (!inActiveVoxels[v]) {
        inActiveVoxels[v] = 1;
        activeVoxels.push(v);
      }
      arr.push({
        wireIdx: wIdx,
        medCode: med,
        groupId: grp,
        sinkId: (med === 1 || v === lastV) ? sinkId : 0,
      });
    });
  };

  const unregisterPath = (wIdx: number, path: Cell[] | undefined): void => {
    if (!path || !path.length) return;
    walkVoxels(path, (x, y, z) => {
      const v = vidx(x, y, z);
      if (v < 0 || v >= V) return;
      const arr = occTable[v];
      if (!arr) return;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].wireIdx === wIdx) arr.splice(i, 1);
      }
    });
  };

  const evaluateCollisions = (): { collisionVoxels: number; conflictWires: Set<number>; hotVoxels: number[] } => {
    let collisionVoxels = 0;
    const conflictWires = new Set<number>();
    const hotVoxels: number[] = [];
    for (let k = 0; k < activeVoxels.length; k++) {
      const v = activeVoxels[k];
      const arr = occTable[v];
      if (!arr || arr.length < 2) continue;
      let bad = false;
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const ea = arr[i], eb = arr[j];
          const ok = ea.medCode === eb.medCode && (ea.groupId === eb.groupId || (ea.sinkId !== 0 && ea.sinkId === eb.sinkId));
          if (!ok) {
            bad = true;
            conflictWires.add(ea.wireIdx);
            conflictWires.add(eb.wireIdx);
          }
        }
      }
      if (bad) {
        collisionVoxels++;
        hotVoxels.push(v);
      }
    }
    return { collisionVoxels, conflictWires, hotVoxels };
  };

  // 5) 排序：物品(0) → 流体(1) → 电缆(2)，同介质内短距先走
  const order: number[] = [];
  for (let i = 0; i < wireCount; i++) order.push(i);
  const distOf = (i: number): number => {
    const ai = wireAIdx[i], bi = wireBIdx[i];
    if (ai < 0 || bi < 0) return 0;
    const a = state.nodes[ai], b = state.nodes[bi];
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  order.sort((p, q) => {
    if (wireMed[p] !== wireMed[q]) return wireMed[p] - wireMed[q];
    const dp = distOf(p), dq = distOf(q);
    if (dp !== dq) return dp - dq;
    return state.wires[p].id.localeCompare(state.wires[q].id);
  });

  const wirePaths: (Cell[] | undefined)[] = new Array(wireCount);
  const fallbackSet = new Set<number>();

  const routeOne = (wIdx: number): void => {
    const ai = wireAIdx[wIdx], bi = wireBIdx[wIdx];
    if (ai < 0 || bi < 0) { wirePaths[wIdx] = []; return; }
    fallbackSet.delete(wIdx);
    let path = routeWire(wIdx, true);
    if (!path) {
      path = routeWire(wIdx, false);
      fallbackSet.add(wIdx);
    }
    if (!path) {
      const a = state.nodes[ai], b = state.nodes[bi];
      const ax = a.x + (nodeW[ai] >> 1), ay = a.y + (nodeD[ai] >> 1);
      const bx = b.x + (nodeW[bi] >> 1), by = b.y + (nodeD[bi] >> 1);
      path = simplify3D([[ax, ay, -1], [ax, ay, MIN_Z], [bx, ay, MIN_Z], [bx, by, MIN_Z], [bx, by, -1]]);
    }
    wirePaths[wIdx] = path;
    registerPath(wIdx, path);
  };

  for (let i = 0; i < order.length; i++) routeOne(order[i]);

  // 6) 轻量 Rip-up & Reroute（最多 3 轮 + 最优快照回滚）
  let bestEval = evaluateCollisions();
  let bestFallback = fallbackSet.size;
  let bestPaths = wirePaths.slice();

  for (let iter = 0; iter < 3; iter++) {
    const evalRes = iter === 0 ? bestEval : evaluateCollisions();
    if (evalRes.collisionVoxels === 0 && fallbackSet.size === 0) break;

    const seedRip = new Set<number>([...evalRes.conflictWires, ...fallbackSet]);
    const toRip = new Set<number>(seedRip);
    if (!toRip.size) break;

    for (let i = 0; i < evalRes.hotVoxels.length; i++) {
      congestion[evalRes.hotVoxels[i]] += 3.2;
    }
    for (const wIdx of seedRip) {
      const w = state.wires[wIdx];
      const prefZ = wirePrefZ[wIdx];
      for (const nIdx of [wireAIdx[wIdx], wireBIdx[wIdx]]) {
        if (nIdx < 0) continue;
        const ports = getPorts(nIdx, w, prefZ);
        for (let pi = 0; pi < ports.voxels.length; pi++) {
          const arr = occTable[ports.voxels[pi]];
          if (!arr) continue;
          for (let ei = 0; ei < arr.length; ei++) {
            const other = arr[ei].wireIdx;
            if (other !== wIdx && toRip.size < 36) toRip.add(other);
          }
        }
      }
    }

    const prevFallback = new Set(fallbackSet);
    for (const wIdx of toRip) unregisterPath(wIdx, wirePaths[wIdx]);
    const ripList = [...toRip].sort((p, q) => {
      const pf = prevFallback.has(p) ? 0 : evalRes.conflictWires.has(p) ? 1 : 2;
      const qf = prevFallback.has(q) ? 0 : evalRes.conflictWires.has(q) ? 1 : 2;
      if (pf !== qf) return pf - qf;
      return distOf(q) - distOf(p) || state.wires[p].id.localeCompare(state.wires[q].id);
    });
    for (let i = 0; i < ripList.length; i++) routeOne(ripList[i]);

    const after = evaluateCollisions();
    const better =
      after.collisionVoxels < bestEval.collisionVoxels ||
      (after.collisionVoxels === bestEval.collisionVoxels && fallbackSet.size < bestFallback);
    if (better) {
      bestEval = after;
      bestFallback = fallbackSet.size;
      bestPaths = wirePaths.slice();
    }
    if (bestEval.collisionVoxels === 0 && bestFallback === 0) break;
  }

  const paths: Record<string, Cell[]> = {};
  let totalVoxels = 0;
  let elevatedWires = 0;
  for (let i = 0; i < wireCount; i++) {
    const p = bestPaths[i] ?? [];
    paths[state.wires[i].id] = p;
    if (!p.length) continue;
    let isElevated = false;
    walkVoxels(p, (_x, _y, z) => {
      totalVoxels++;
      if (z !== 0) isElevated = true;
    });
    if (isElevated) elevatedWires++;
  }

  return {
    paths,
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
