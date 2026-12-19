import {
  chunkKey,
  chunkOf,
  createNode,
  type Medium,
  type NodeStatus,
  type SceneData,
  type SceneNode,
  type SceneWire,
} from '../core/types';
import { specForGtIdle, type GtIdleVisualSpec } from './catalog';

/**
 * 固定全局比例（20px 栅格的整数倍）：
 *   1 格 X = 160 px（单卡 240px 占 1.5 格，相邻卡片在 3D 中自然相隔 ≥2 格，天然留出 1 格 3D 管廊）
 *   1 格 Y = 320 px（单卡 ~580px 占 1.8 格，相邻行在 3D 中自然相隔 ≥2 格）
 * 固定原点与固定步距保证：
 * - 新增/删除边缘机器绝不导致全厂 3D 坐标漂移；
 * - 3D 格坐标可逆写回 GTIdle 2D 像素坐标（必为 20 的整数倍）。
 */
export const CELL_PX_X = 160;
export const CELL_PX_Y = 320;

export function pxToCell(px: number, py: number): { x: number; y: number } {
  return {
    x: Math.round(px / CELL_PX_X),
    y: Math.round(py / CELL_PX_Y),
  };
}

export function cellToPx(gx: number, gy: number): { x: number; y: number } {
  return {
    x: Math.round(gx) * CELL_PX_X,
    y: Math.round(gy) * CELL_PX_Y,
  };
}

export interface GtIdleRawDevice {
  id: string;
  type: string;
  dim: string;
  label?: string;
  deployed?: boolean;
  origin?: string;
  status?: string;
  progress?: number;
  paused?: boolean;
  energy?: number;
  lastRecipe?: string | null;
  active?: { recipe?: string; progress?: number } | null;
  buffer?: Record<string, number>;
  fluids?: Record<string, number>;
  itemBuffer?: { in?: Record<string, number>; out?: Record<string, number> };
  structureId?: string;
}

export interface GtIdleRawContainer {
  id: string;
  type: string;
  dim: string;
  label?: string;
  deployed?: boolean;
  origin?: string;
  status?: string;
  inventory?: Record<string, number>;
  fluids?: Record<string, number>;
  structureId?: string;
}

export interface GtIdleRawEdge {
  id: string;
  kind: 'item' | 'pipe' | 'wire' | string;
  material: string;
  from: string;
  to: string;
  fluid?: string;
  network?: string | null;
  flow?: number;
  reverse?: boolean;
  signedCurrent?: number;
  blocked?: string;
}

export interface GtIdlePosition {
  x: number;
  y: number;
  w: number;
  h: number;
  fitted?: boolean;
}

export interface GtIdleBoardBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface GtIdleBoardGroup {
  id: string;
  dim: string;
  name: string;
  color: string;
  members: string[];
}

export interface GtIdleSave {
  version?: number;
  devices: GtIdleRawDevice[];
  containers: GtIdleRawContainer[];
  edges: GtIdleRawEdge[];
  positions: Record<string, GtIdlePosition>;
  boardBounds?: Record<string, GtIdleBoardBounds>;
  boardGroups?: GtIdleBoardGroup[];
  networks?: { id: string; name?: string; voltage?: string; devices?: string[] }[];
  [k: string]: unknown;
}

export interface GtIdleNodeMeta {
  id: string;
  gtType: string;
  entityKind: 'device' | 'container';
  spec: GtIdleVisualSpec;
  /** GTIdle / GTOS 自定义重命名（raw.label） */
  customLabel: string;
  statusText: string;
  lastRecipe: string | null;
  dim: string;
  origPos?: { x: number; y: number; w: number; h: number };
  items: Record<string, number>;
  fluids: Record<string, number>;
  energy: number;
}

export interface GtIdleScene {
  raw: GtIdleSave;
  dim: string;
  dims: { id: string; label: string; count: number; edges: number }[];
  state: SceneData;
  meta: Map<string, GtIdleNodeMeta>;
  stats: {
    nodes: number;
    wires: number;
    chunks: number;
    avgWireLen: number;
    totalWireLen: number;
    multiblocks: number;
  };
}

const DIM_LABELS: Record<string, string> = {
  overworld: '主世界',
  garden1: '花园 1',
  nether: '下界',
  end: '末地',
  moon: '月球',
};

export function isGtIdleSave(obj: unknown): obj is GtIdleSave {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return Array.isArray(o.devices) && Array.isArray(o.containers) && Array.isArray(o.edges);
}

function mapStatus(raw: GtIdleRawDevice | GtIdleRawContainer): NodeStatus {
  const s = (raw.status ?? '').trim();
  if ('paused' in raw && raw.paused) return 'off';
  if ('active' in raw && raw.active) return 'running';
  if (/运行|工作|发电|产汽|产出|采矿|冶炼|加工|抽水/.test(s)) return 'running';
  if (/缺电|无电|电压|跳闸|过载/.test(s)) return 'no-power';
  if (/等待|缺料|缺少|输入/.test(s)) return 'no-input';
  if (/满|堵/.test(s)) return 'output-full';
  if (/空转|待机|就绪/.test(s)) return 'idle';
  return 'idle';
}

function mapMedium(kind: string): Medium {
  if (kind === 'wire') return 'power';
  if (kind === 'pipe') return 'fluid';
  return 'item';
}

function nonZero(rec?: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  if (!rec) return out;
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'number' && v > 0) out[k] = v;
  }
  return out;
}

/** 对齐 GTIdle 原版维度展示顺序：主世界 → 下界 → 花园（按编号） → 末地 → 月球 → 其它 */
export function gtIdleDimRank(id: string): number {
  if (id === 'overworld') return 0;
  if (id === 'nether') return 1;
  if (id === 'garden') return 100;
  const gm = /^garden(\d+)$/.exec(id);
  if (gm) return 100 + Number(gm[1]);
  if (id === 'end') return 1000;
  if (id === 'moon') return 1001;
  return 2000;
}

/** 扫描 GTIdle 存档中的所有维度及节点数 */
export function listGtIdleDims(raw: GtIdleSave): { id: string; label: string; count: number; edges: number }[] {
  const nodeDim = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const d of raw.devices) {
    if (!d.deployed) continue;
    nodeDim.set(d.id, d.dim);
    counts.set(d.dim, (counts.get(d.dim) ?? 0) + 1);
  }
  for (const c of raw.containers) {
    if (!c.deployed) continue;
    nodeDim.set(c.id, c.dim);
    counts.set(c.dim, (counts.get(c.dim) ?? 0) + 1);
  }
  const edgeCounts = new Map<string, number>();
  for (const e of raw.edges) {
    const da = nodeDim.get(e.from), db = nodeDim.get(e.to);
    if (da && da === db) edgeCounts.set(da, (edgeCounts.get(da) ?? 0) + 1);
  }
  const gardenNames = new Map<string, string>();
  const realms = (raw as { gardens?: { realms?: { id: string; name?: string }[] } }).gardens?.realms;
  if (Array.isArray(realms)) {
    for (const r of realms) if (r?.id && r.name) gardenNames.set(r.id, r.name);
  }
  return [...counts.entries()]
    .sort((a, b) => gtIdleDimRank(a[0]) - gtIdleDimRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([id, count]) => ({
      id,
      label: gardenNames.get(id) ?? DIM_LABELS[id] ?? id,
      count,
      edges: edgeCounts.get(id) ?? 0,
    }));
}

interface PlacedNode {
  id: string;
  meta: GtIdleNodeMeta;
  tx: number;
  ty: number;
  x: number;
  y: number;
}

/**
 * 确定性局部冲突消解：
 * 绝大部分节点在 160×320 固定比例下已经天然不重叠，仅对偶发 3×3 / 5×5 多方块
 * 占用同一格的情况做最小半径局部螺旋推开，保证 3D 零穿模且其余节点位置纹丝不动。
 */
function resolveGridOverlap(nodes: PlacedNode[]): void {
  const occupied = new Set<string>();

  // 多方块优先锁原位，确保大建筑牢牢钉在 2D 对应点
  const order = [...nodes].sort((a, b) => {
    const areaA = a.meta.spec.w * a.meta.spec.d;
    const areaB = b.meta.spec.w * b.meta.spec.d;
    if (areaA !== areaB) return areaB - areaA;
    return a.id.localeCompare(b.id);
  });

  const fits = (x: number, y: number, w: number, d: number): boolean => {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        if (occupied.has(`${x + dx},${y + dy}`)) return false;
      }
    }
    return true;
  };

  const mark = (x: number, y: number, w: number, d: number): void => {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) occupied.add(`${x + dx},${y + dy}`);
    }
  };

  for (const n of order) {
    const { w, d } = n.meta.spec;
    const bx = Math.round(n.tx);
    const by = Math.round(n.ty);

    let placed = false;
    outer:
    for (let r = 0; r <= 48; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const cx = bx + dx;
          const cy = by + dy;
          if (fits(cx, cy, w, d)) {
            n.x = cx;
            n.y = cy;
            mark(cx, cy, w, d);
            placed = true;
            break outer;
          }
        }
      }
    }
    if (!placed) {
      n.x = bx;
      n.y = by;
      mark(bx, by, w, d);
    }
  }
}

export function computeSceneStats(state: SceneData, meta: Map<string, GtIdleNodeMeta>): GtIdleScene['stats'] {
  const byId = new Map(state.nodes.map(m => [m.id, m]));
  let totalWireLen = 0;
  for (const w of state.wires) {
    const a = byId.get(w.a), b = byId.get(w.b);
    if (!a || !b) continue;
    totalWireLen += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  let multiblocks = 0;
  for (const nm of meta.values()) if (nm.spec.multiblock) multiblocks++;
  return {
    nodes: state.nodes.length,
    wires: state.wires.length,
    chunks: state.chunks.length,
    totalWireLen,
    avgWireLen: state.wires.length ? +(totalWireLen / state.wires.length).toFixed(1) : 0,
    multiblocks,
  };
}

/**
 * 纯函数映射：直接从 GTIdle 的 Game.state.positions 确定性生成 3D 场景（GTIdle 为唯一数据源）。
 */
export function buildGtIdleScene(raw: GtIdleSave, dimId?: string): GtIdleScene {
  const dims = listGtIdleDims(raw);
  // 允许进入本人尚未建机器的公共维度（如通过他人下界门传送去参观别人的下界工厂！）
  const allowExternalDim = dimId === 'nether' || dimId === 'end' || dimId === 'moon' || dimId === 'overworld';
  const dim = dimId && (dims.some(d => d.id === dimId) || allowExternalDim) ? dimId : (dims[0]?.id ?? 'overworld');

  const meta = new Map<string, GtIdleNodeMeta>();
  const placed: PlacedNode[] = [];
  const positions = raw.positions ?? {};

  const rawDevMap = new Map<string, GtIdleRawDevice>();
  const rawContMap = new Map<string, GtIdleRawContainer>();

  const registerEntity = (
    id: string,
    gtType: string,
    entityKind: 'device' | 'container',
    rawEntity: GtIdleRawDevice | GtIdleRawContainer,
  ) => {
    const spec = specForGtIdle(gtType);
    const pos = positions[`connection:${dim}:${id}`];
    const items: Record<string, number> = {};
    const fluids: Record<string, number> = {};
    if (entityKind === 'device') {
      const d = rawEntity as GtIdleRawDevice;
      Object.assign(items, nonZero(d.itemBuffer?.in));
      for (const [k, v] of Object.entries(nonZero(d.itemBuffer?.out))) items[k] = (items[k] ?? 0) + v;
      Object.assign(fluids, nonZero(d.buffer), nonZero(d.fluids));
    } else {
      const c = rawEntity as GtIdleRawContainer;
      Object.assign(items, nonZero(c.inventory));
      Object.assign(fluids, nonZero(c.fluids));
    }
    const nm: GtIdleNodeMeta = {
      id,
      gtType,
      entityKind,
      spec,
      customLabel: typeof rawEntity.label === 'string' ? rawEntity.label.trim() : '',
      statusText: ('paused' in rawEntity && rawEntity.paused) ? '已暂停' : (rawEntity.status || (entityKind === 'container' ? '储物' : '运行/待机')),
      lastRecipe: ('active' in rawEntity && rawEntity.active?.recipe) || ('lastRecipe' in rawEntity ? rawEntity.lastRecipe ?? null : null),
      dim,
      origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : undefined,
      items,
      fluids,
      energy: ('energy' in rawEntity && typeof rawEntity.energy === 'number') ? rawEntity.energy : 0,
    };
    meta.set(id, nm);
    placed.push({ id, meta: nm, tx: 0, ty: 0, x: 0, y: 0 });
  };

  for (const d of raw.devices) {
    if (!d.deployed || d.dim !== dim) continue;
    rawDevMap.set(d.id, d);
    registerEntity(d.id, d.type, 'device', d);
  }
  for (const c of raw.containers) {
    if (!c.deployed || c.dim !== dim) continue;
    rawContMap.set(c.id, c);
    registerEntity(c.id, c.type, 'container', c);
  }

  // 1) 固定 160×320 比例确定性正向映射（无原点漂移）
  let fallbackCol = 0;
  let maxGridY = 0;
  for (const p of placed) {
    if (p.meta.origPos) {
      const c = pxToCell(p.meta.origPos.x, p.meta.origPos.y);
      p.tx = c.x;
      p.ty = c.y;
      if (c.y > maxGridY) maxGridY = c.y;
    }
  }
  // 极少数未挂载到 2D 连接画布的容器（无 origPos）：整齐排在底部
  for (const p of placed) {
    if (!p.meta.origPos) {
      p.tx = (fallbackCol % 12) * 2;
      p.ty = maxGridY + 4 + Math.floor(fallbackCol / 12) * 2;
      fallbackCol++;
    }
  }

  resolveGridOverlap(placed);

  // 2) 生成节点与连线
  const nodes: SceneNode[] = placed.map(p => {
    const rawEntity = rawDevMap.get(p.id) ?? rawContMap.get(p.id)!;
    const m = createNode(p.id, p.meta.gtType, p.x, p.y, 0);
    m.status = mapStatus(rawEntity);
    m.progress = 'progress' in rawEntity && typeof rawEntity.progress === 'number' ? rawEntity.progress : 0;
    return m;
  });

  const nodeIds = new Set(nodes.map(m => m.id));
  const wires: SceneWire[] = [];
  for (const e of raw.edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
    wires.push({
      id: e.id,
      a: e.from,
      b: e.to,
      medium: mapMedium(e.kind),
      material: e.material || e.kind,
      fluid: e.kind === 'pipe' && e.fluid ? e.fluid : undefined,
      tripped: false,
      tripReason: null,
      level: 0,
      flow: typeof e.flow === 'number' && Number.isFinite(e.flow) ? e.flow : 0,
      reverse: !!e.reverse || (typeof e.signedCurrent === 'number' && e.signedCurrent < 0),
    });
  }

  // 3) 自动计算覆盖所有机器（以及有界维度的 boardBounds）的 16×16 区块集合
  const chunkSet = new Set<string>();
  const addChunk = (gx: number, gy: number) => chunkSet.add(chunkKey(chunkOf(gx), chunkOf(gy)));

  for (const m of nodes) {
    const sp = meta.get(m.id)!.spec;
    addChunk(m.x, m.y);
    addChunk(m.x + sp.w - 1, m.y);
    addChunk(m.x, m.y + sp.d - 1);
    addChunk(m.x + sp.w - 1, m.y + sp.d - 1);
  }
  const b = raw.boardBounds?.[dim];
  if (b) {
    const cMin = pxToCell(b.left, b.top);
    const cMax = pxToCell(b.right, b.bottom);
    for (let cx = chunkOf(cMin.x); cx <= chunkOf(cMax.x); cx++) {
      for (let cy = chunkOf(cMin.y); cy <= chunkOf(cMax.y); cy++) {
        chunkSet.add(chunkKey(cx, cy));
      }
    }
  }
  if (!chunkSet.size) chunkSet.add('0,0');

  const chunks = [...chunkSet].sort();
  const state: SceneData = { chunks, nodes, wires };
  const stats = computeSceneStats(state, meta);

  return { raw, dim, dims, state, meta, stats };
}
