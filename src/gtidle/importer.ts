import { CHUNK, chunkOf } from '../sim/grid';
import type { GameState, Machine, MachineStatus, Medium, Wire } from '../sim/state';
import { SAVE_VERSION, chunkKey, newMachine } from '../sim/state';
import { specForGtIdle, type GtIdleVisualSpec } from './catalog';

export type LayoutMode = 'preserve' | 'topology';

export interface GtIdleRawDevice {
  id: string;
  type: string;
  dim: string;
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
}

export interface GtIdleSave {
  version?: number;
  devices: GtIdleRawDevice[];
  containers: GtIdleRawContainer[];
  edges: GtIdleRawEdge[];
  positions: Record<string, { x: number; y: number; w: number; h: number; fitted?: boolean }>;
  networks?: { id: string; name?: string; voltage?: string; devices?: string[] }[];
  [k: string]: unknown;
}

export interface GtIdleNodeMeta {
  id: string;
  gtType: string;
  entityKind: 'device' | 'container';
  spec: GtIdleVisualSpec;
  statusText: string;
  lastRecipe: string | null;
  dim: string;
  origPos?: { x: number; y: number; w: number; h: number };
  /** 物品/流体快照，供检查器显示 */
  items: Record<string, number>;
  fluids: Record<string, number>;
  energy: number;
}

export interface GtIdleScene {
  raw: GtIdleSave;
  dim: string;
  dims: { id: string; label: string; count: number; edges: number }[];
  layout: LayoutMode;
  state: GameState;
  meta: Map<string, GtIdleNodeMeta>;
  /** 格坐标 → GTIdle 画布坐标的线性还原参数，导出时保持比例一致 */
  scale: { originX: number; originY: number; pxPerCellX: number; pxPerCellY: number };
  /** 布局诊断统计 */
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

function mapStatus(raw: GtIdleRawDevice | GtIdleRawContainer): MachineStatus {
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
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, count]) => ({
      id,
      label: DIM_LABELS[id] ?? id,
      count,
      edges: edgeCounts.get(id) ?? 0,
    }));
}

interface PlacedNode {
  id: string;
  meta: GtIdleNodeMeta;
  tx: number; // 目标连续格坐标
  ty: number;
  x: number;  // 最终整数格坐标
  y: number;
}

/**
 * 冲突消解器：把连续目标点 (tx, ty) 落到最近的无碰撞格坐标上，
 * 机器周围保留 1 格走管间隙（margin = 1，使 A* 自动布线有走廊可穿行）。
 */
function resolveGridOverlap(nodes: PlacedNode[], margin = 1): void {
  const occupied = new Set<string>();
  const softBlocked = new Set<string>();

  // 多方块与高连接度枢纽优先占位，避免大块被挤到天边
  const order = [...nodes].sort((a, b) => {
    const areaA = a.meta.spec.w * a.meta.spec.d;
    const areaB = b.meta.spec.w * b.meta.spec.d;
    if (areaA !== areaB) return areaB - areaA;
    return a.id.localeCompare(b.id);
  });

  const fits = (x: number, y: number, w: number, d: number, respectMargin: boolean): boolean => {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        const k = `${x + dx},${y + dy}`;
        if (occupied.has(k)) return false;
        if (respectMargin && softBlocked.has(k)) return false;
      }
    }
    return true;
  };

  const mark = (x: number, y: number, w: number, d: number): void => {
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) occupied.add(`${x + dx},${y + dy}`);
    }
    for (let dx = -margin; dx < w + margin; dx++) {
      for (let dy = -margin; dy < d + margin; dy++) softBlocked.add(`${x + dx},${y + dy}`);
    }
  };

  for (const n of order) {
    const { w, d } = n.meta.spec;
    const bx = Math.round(n.tx);
    const by = Math.round(n.ty);
    let placed = false;

    // 螺旋搜索：先严格留 1 格走廊间隙，若 40 环内找不到再放宽为紧贴
    outer:
    for (const respectMargin of [true, false]) {
      for (let r = 0; r <= 48; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dy = -r; dy <= r; dy++) {
            if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
            const cx = bx + dx;
            const cy = by + dy;
            if (fits(cx, cy, w, d, respectMargin)) {
              n.x = cx;
              n.y = cy;
              mark(cx, cy, w, d);
              placed = true;
              break outer;
            }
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

/**
 * 拓扑重排布局：
 * 1) 按连通分量分离；孤立节点归入底部整齐队列；
 * 2) 主连通图以“来源（发电/水泵/采矿/太阳能）→ 加工 → 存储/枢纽”做拓扑分层 + 重心法减少交叉 + 25 轮弹簧力松弛压缩总管线长度。
 */
function layoutByTopology(nodes: PlacedNode[], edges: GtIdleRawEdge[]): void {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const adj = new Map<string, Set<string>>();
  const outAdj = new Map<string, Set<string>>();
  const inDeg = new Map<string, number>();
  for (const n of nodes) {
    adj.set(n.id, new Set());
    outAdj.set(n.id, new Set());
    inDeg.set(n.id, 0);
  }
  const activeEdges: [string, string][] = [];
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to) continue;
    adj.get(e.from)!.add(e.to);
    adj.get(e.to)!.add(e.from);
    if (!outAdj.get(e.from)!.has(e.to)) {
      outAdj.get(e.from)!.add(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
    }
    activeEdges.push([e.from, e.to]);
  }

  // 连通分量拆分
  const seen = new Set<string>();
  const comps: PlacedNode[][] = [];
  const isolated: PlacedNode[] = [];
  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    const comp: PlacedNode[] = [];
    const q = [n.id];
    seen.add(n.id);
    while (q.length) {
      const u = q.shift()!;
      comp.push(byId.get(u)!);
      for (const v of adj.get(u)!) {
        if (!seen.has(v)) { seen.add(v); q.push(v); }
      }
    }
    if (comp.length === 1) isolated.push(comp[0]);
    else comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);

  let cursorY = 2;
  for (const comp of comps) {
    const compSet = new Set(comp.map(n => n.id));
    // 分层：从入度为 0 或发电/水源节点出发做 BFS 深度
    const layer = new Map<string, number>();
    const roots = comp.filter(n => (inDeg.get(n.id) ?? 0) === 0 || n.meta.spec.category === 'generator');
    const q: string[] = [];
    for (const r of (roots.length ? roots : [comp[0]])) {
      layer.set(r.id, 0);
      q.push(r.id);
    }
    while (q.length) {
      const u = q.shift()!;
      const lu = layer.get(u)!;
      for (const v of outAdj.get(u)!) {
        if (!compSet.has(v)) continue;
        if (!layer.has(v)) {
          layer.set(v, Math.min(lu + 1, 10));
          q.push(v);
        }
      }
      for (const v of adj.get(u)!) {
        if (!compSet.has(v)) continue;
        if (!layer.has(v)) {
          layer.set(v, Math.min(lu + 1, 10));
          q.push(v);
        }
      }
    }
    for (const n of comp) if (!layer.has(n.id)) layer.set(n.id, 0);

    // 按层分组，并用连接数/邻接重心排序减少交叉
    const byLayer = new Map<number, PlacedNode[]>();
    for (const n of comp) {
      const l = layer.get(n.id)!;
      (byLayer.get(l) ?? byLayer.set(l, []).get(l)!).push(n);
    }
    const layers = [...byLayer.keys()].sort((a, b) => a - b);
    const posX = new Map<string, number>();
    const posY = new Map<string, number>();
    let maxRowH = 0;

    for (let li = 0; li < layers.length; li++) {
      const arr = byLayer.get(layers[li])!;
      if (li === 0) {
        arr.sort((a, b) => (adj.get(b.id)!.size - adj.get(a.id)!.size) || a.id.localeCompare(b.id));
      } else {
        arr.sort((a, b) => {
          const avg = (id: string) => {
            const ns = [...adj.get(id)!].filter(v => posX.has(v));
            return ns.length ? ns.reduce((s, v) => s + posX.get(v)!, 0) / ns.length : 0;
          };
          return avg(a.id) - avg(b.id);
        });
      }
      // 一层超过 14 台时自动折成两排，避免过长扁条
      const perRow = Math.max(8, Math.min(14, Math.ceil(Math.sqrt(comp.length) * 1.4)));
      for (let i = 0; i < arr.length; i++) {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const n = arr[i];
        posX.set(n.id, 2 + col * 3.2);
        posY.set(n.id, cursorY + (li * 4.2) + row * 3.0);
        maxRowH = Math.max(maxRowH, (li * 4.2) + row * 3.0 + n.meta.spec.d + 2);
      }
    }

    // 轻量 Fruchterman-Reingold 弹簧松弛：把强连接节点拉近，缩短布线总长
    const compEdges = activeEdges.filter(([u, v]) => compSet.has(u) && compSet.has(v));
    for (let iter = 0; iter < 35; iter++) {
      const fx = new Map<string, number>();
      const fy = new Map<string, number>();
      for (const n of comp) { fx.set(n.id, 0); fy.set(n.id, 0); }

      // 引力：直接相连的机器靠近到 2.5~3 格
      for (const [u, v] of compEdges) {
        const dx = posX.get(v)! - posX.get(u)!;
        const dy = posY.get(v)! - posY.get(u)!;
        const dist = Math.hypot(dx, dy) || 0.01;
        const ideal = 2.6 + (byId.get(u)!.meta.spec.w + byId.get(v)!.meta.spec.w) * 0.4;
        const pull = (dist - ideal) * 0.14;
        const ux = (dx / dist) * pull, uy = (dy / dist) * pull;
        fx.set(u, fx.get(u)! + ux); fy.set(u, fy.get(u)! + uy);
        fx.set(v, fx.get(v)! - ux); fy.set(v, fy.get(v)! - uy);
      }

      // 斥力：防止重叠塌缩
      for (let i = 0; i < comp.length; i++) {
        const a = comp[i];
        for (let j = i + 1; j < comp.length; j++) {
          const b = comp[j];
          const dx = posX.get(b.id)! - posX.get(a.id)!;
          const dy = posY.get(b.id)! - posY.get(a.id)!;
          const dist = Math.hypot(dx, dy) || 0.01;
          const minSep = Math.max(a.meta.spec.w, a.meta.spec.d) * 0.65 + Math.max(b.meta.spec.w, b.meta.spec.d) * 0.65 + 1.5;
          if (dist < minSep * 1.4) {
            const push = ((minSep * 1.4 - dist) / dist) * 0.45;
            const rx = dx * push, ry = dy * push;
            fx.set(a.id, fx.get(a.id)! - rx); fy.set(a.id, fy.get(a.id)! - ry);
            fx.set(b.id, fx.get(b.id)! + rx); fy.set(b.id, fy.get(b.id)! + ry);
          }
        }
      }

      const step = 0.5 * (1 - iter / 40);
      for (const n of comp) {
        posX.set(n.id, posX.get(n.id)! + Math.max(-2.5, Math.min(2.5, fx.get(n.id)! * step)));
        posY.set(n.id, posY.get(n.id)! + Math.max(-2.5, Math.min(2.5, fy.get(n.id)! * step)));
      }
    }

    // 归一化当前分量左上角到 (2, cursorY)
    let minX = Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of comp) {
      minX = Math.min(minX, posX.get(n.id)!);
      minY = Math.min(minY, posY.get(n.id)!);
    }
    for (const n of comp) {
      n.tx = posX.get(n.id)! - minX + 2;
      n.ty = posY.get(n.id)! - minY + cursorY;
      maxY = Math.max(maxY, n.ty + n.meta.spec.d);
    }
    cursorY = Math.ceil(maxY) + 4;
  }

  // 孤立节点排成整齐的一排放在下方
  if (isolated.length) {
    let x = 2;
    for (const n of isolated) {
      n.tx = x;
      n.ty = cursorY;
      x += n.meta.spec.w + 2;
      if (x > 34) { x = 2; cursorY += 4; }
    }
  }
}

/**
 * 导入 GTIdle 存档的一个维度并转换为可渲染/可编辑的 3D 场景。
 */
export function buildGtIdleScene(raw: GtIdleSave, dim?: string, layout: LayoutMode = 'preserve'): GtIdleScene {
  const dims = listGtIdleDims(raw);
  const chosenDim = dim && dims.some(d => d.id === dim) ? dim : (dims[0]?.id ?? 'overworld');

  const meta = new Map<string, GtIdleNodeMeta>();
  const placed: PlacedNode[] = [];

  for (const d of raw.devices) {
    if (!d.deployed || d.dim !== chosenDim) continue;
    const spec = specForGtIdle(d.type, d.origin);
    const pos = raw.positions?.[`connection:${chosenDim}:${d.id}`];
    const items: Record<string, number> = {
      ...nonZero(d.itemBuffer?.in),
      ...nonZero(d.itemBuffer?.out),
    };
    const fluids: Record<string, number> = {
      ...nonZero(d.buffer),
      ...nonZero(d.fluids),
    };
    const m: GtIdleNodeMeta = {
      id: d.id,
      gtType: d.type,
      entityKind: 'device',
      spec,
      statusText: d.status || (d.paused ? '已暂停' : '运行/待机'),
      lastRecipe: d.active?.recipe ?? d.lastRecipe ?? null,
      dim: chosenDim,
      origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : undefined,
      items,
      fluids,
      energy: d.energy ?? 0,
    };
    meta.set(d.id, m);
    placed.push({ id: d.id, meta: m, tx: 0, ty: 0, x: 0, y: 0 });
  }

  for (const c of raw.containers) {
    if (!c.deployed || c.dim !== chosenDim) continue;
    const spec = specForGtIdle(c.type, c.origin);
    const pos = raw.positions?.[`connection:${chosenDim}:${c.id}`];
    const m: GtIdleNodeMeta = {
      id: c.id,
      gtType: c.type,
      entityKind: 'container',
      spec,
      statusText: c.status || '储物',
      lastRecipe: null,
      dim: chosenDim,
      origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : undefined,
      items: nonZero(c.inventory),
      fluids: nonZero(c.fluids),
      energy: 0,
    };
    meta.set(c.id, m);
    placed.push({ id: c.id, meta: m, tx: 0, ty: 0, x: 0, y: 0 });
  }

  const dimEdges = raw.edges.filter(e => meta.has(e.from) && meta.has(e.to));

  // 计算坐标缩放基线（GTIdle 画布常见卡片间距 X≈260px, Y≈300~500px → 映射到约 2~3 格）
  const positioned = placed.filter(p => p.meta.origPos);
  let minPxX = Infinity, minPxY = Infinity, maxPxX = -Infinity, maxPxY = -Infinity;
  for (const p of positioned) {
    minPxX = Math.min(minPxX, p.meta.origPos!.x);
    minPxY = Math.min(minPxY, p.meta.origPos!.y);
    maxPxX = Math.max(maxPxX, p.meta.origPos!.x);
    maxPxY = Math.max(maxPxY, p.meta.origPos!.y);
  }
  if (!isFinite(minPxX)) { minPxX = 0; minPxY = 0; maxPxX = 1000; maxPxY = 1000; }

  // 自适应压缩比：让跨度控制在 ~32~56 格，保持等距可读且无大段空地
  const spanX = Math.max(260, maxPxX - minPxX);
  const spanY = Math.max(320, maxPxY - minPxY);
  const pxPerCellX = Math.max(90, Math.min(240, spanX / Math.max(20, Math.min(48, Math.sqrt(placed.length) * 4.5))));
  const pxPerCellY = Math.max(120, Math.min(280, spanY / Math.max(20, Math.min(48, Math.sqrt(placed.length) * 4.5))));
  const scale = { originX: minPxX, originY: minPxY, pxPerCellX, pxPerCellY };

  if (layout === 'topology') {
    layoutByTopology(placed, dimEdges);
  } else {
    // 保形 2D 映射：保留玩家在 GTIdle 画布上亲手摆出的分区感
    const maxY = positioned.length ? (maxPxY - minPxY) / pxPerCellY : 0;
    let unposX = 2;
    const unposY = Math.ceil(maxY) + 4;
    for (const p of placed) {
      if (p.meta.origPos) {
        p.tx = (p.meta.origPos.x - minPxX) / pxPerCellX + 2;
        p.ty = (p.meta.origPos.y - minPxY) / pxPerCellY + 2;
      } else {
        p.tx = unposX;
        p.ty = unposY;
        unposX += p.meta.spec.w + 2;
      }
    }
  }

  resolveGridOverlap(placed, 1);

  // 整体平移使所有机器都在 >= 1 的正象限，方便 16×16 区块对齐
  let minGX = Infinity, minGY = Infinity;
  for (const p of placed) {
    minGX = Math.min(minGX, p.x);
    minGY = Math.min(minGY, p.y);
  }
  const shiftX = isFinite(minGX) ? 2 - minGX : 0;
  const shiftY = isFinite(minGY) ? 2 - minGY : 0;
  for (const p of placed) {
    p.x += shiftX;
    p.y += shiftY;
  }

  // 生成覆盖所有机器的连续 16×16 区块矩阵
  let maxCX = 0, maxCY = 0;
  for (const p of placed) {
    maxCX = Math.max(maxCX, chunkOf(p.x + p.meta.spec.w));
    maxCY = Math.max(maxCY, chunkOf(p.y + p.meta.spec.d));
  }
  const chunks: string[] = [];
  for (let cx = 0; cx <= maxCX; cx++) {
    for (let cy = 0; cy <= maxCY; cy++) chunks.push(chunkKey(cx, cy));
  }

  // 组装兼容 Renderer + Router 的 GameState
  const rawDevMap = new Map(raw.devices.map(d => [d.id, d]));
  const rawContMap = new Map(raw.containers.map(c => [c.id, c]));
  const machines: Machine[] = placed.map(p => {
    const rawEntity = rawDevMap.get(p.id) ?? rawContMap.get(p.id)!;
    const m = newMachine(p.id, p.meta.gtType, p.x, p.y, 0);
    m.status = mapStatus(rawEntity);
    m.progress = 'progress' in rawEntity && typeof rawEntity.progress === 'number' ? rawEntity.progress : 0;
    m.inBuf = p.meta.items;
    m.outBuf = p.meta.fluids;
    return m;
  });

  // 边去重（保留不同介质或方向）
  const wireSeen = new Set<string>();
  const wires: Wire[] = [];
  for (const e of dimEdges) {
    const medium = mapMedium(e.kind);
    const key = medium === 'power'
      ? `p:${[e.from, e.to].sort().join('|')}`
      : `${medium}:${e.from}->${e.to}`;
    if (wireSeen.has(key)) continue;
    wireSeen.add(key);
    wires.push({
      id: e.id,
      a: e.from,
      b: e.to,
      medium,
      material: e.material || (medium === 'power' ? 'tin_cable_4x' : medium === 'fluid' ? 'steam_pipe' : 'item_pipe'),
      level: 0,
    });
  }

  const state: GameState = {
    version: SAVE_VERSION,
    tick: 0,
    chunks,
    machines,
    wires,
    inventory: {},
    veins: [],
    regions: [],
    quests: {},
    stats: { everOwned: {}, produced: {}, powerGenerated: 0, prospects: 0, wired: wires.length, maxSteam: 0 },
    nextId: 10000,
  };

  const stats = computeSceneStats(state, meta);
  return { raw, dim: chosenDim, dims, layout, state, meta, scale, stats };
}

export function computeSceneStats(state: GameState, meta: Map<string, GtIdleNodeMeta>): GtIdleScene['stats'] {
  const byId = new Map(state.machines.map(m => [m.id, m]));
  let totalWireLen = 0;
  for (const w of state.wires) {
    const a = byId.get(w.a), b = byId.get(w.b);
    if (a && b) totalWireLen += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  const multiblocks = state.machines.filter(m => {
    const s = meta.get(m.id)?.spec;
    return !!s && (s.w > 1 || s.d > 1);
  }).length;
  return {
    nodes: state.machines.length,
    wires: state.wires.length,
    chunks: state.chunks.length,
    totalWireLen,
    avgWireLen: state.wires.length ? +(totalWireLen / state.wires.length).toFixed(1) : 0,
    multiblocks,
  };
}

/** 移动 GTIdle 场景中的机器（支持自由平移并自动扩展所需 16×16 区块） */
export function moveGtIdleMachine(
  scene: GtIdleScene,
  machineId: string,
  newX: number,
  newY: number,
): { ok: boolean; msg?: string } {
  const m = scene.state.machines.find(x => x.id === machineId);
  const nm = scene.meta.get(machineId);
  if (!m || !nm) return { ok: false, msg: '未找到机器' };
  const { w, d } = nm.spec;

  // 碰撞检测（忽略自己）
  for (const other of scene.state.machines) {
    if (other.id === machineId) continue;
    const os = scene.meta.get(other.id)?.spec ?? { w: 1, d: 1 };
    const overlapX = newX < other.x + os.w && newX + w > other.x;
    const overlapY = newY < other.y + os.d && newY + d > other.y;
    if (overlapX && overlapY) return { ok: false, msg: `与 ${scene.meta.get(other.id)?.spec.name ?? other.id} 重叠` };
  }

  m.x = newX;
  m.y = newY;

  // 若移入未覆盖区块，自动扩展对应区块
  const cxs = [chunkOf(newX), chunkOf(newX + w - 1)];
  const cys = [chunkOf(newY), chunkOf(newY + d - 1)];
  for (const cx of cxs) {
    for (const cy of cys) {
      const k = chunkKey(cx, cy);
      if (!scene.state.chunks.includes(k)) scene.state.chunks.push(k);
    }
  }

  scene.stats = computeSceneStats(scene.state, scene.meta);
  return { ok: true };
}

/**
 * 将编辑后的 3D 格坐标写回 GTIdle 存档的 positions，导出为原版 GTIdle 可直接导入的 JSON。
 */
export function exportGtIdleSave(scene: GtIdleScene): string {
  const clone = JSON.parse(JSON.stringify(scene.raw)) as GtIdleSave;
  clone.positions ??= {};

  const { originX, originY, pxPerCellX, pxPerCellY } = scene.scale;
  for (const m of scene.state.machines) {
    const k = `connection:${scene.dim}:${m.id}`;
    const prev = clone.positions[k] ?? scene.meta.get(m.id)?.origPos ?? { x: 0, y: 0, w: 300, h: 480, fitted: true };
    // 对齐 GTIdle 20px 画布栅格
    const gx = Math.round((originX + (m.x - 2) * pxPerCellX) / 20) * 20;
    const gy = Math.round((originY + (m.y - 2) * pxPerCellY) / 20) * 20;
    clone.positions[k] = { ...prev, x: gx, y: gy };
  }

  // 更新 boardBounds 以防卡片跑出 GTIdle 边界
  const bounds = (clone as Record<string, unknown>).boardBounds as Record<string, { left: number; top: number; right: number; bottom: number }> | undefined;
  if (bounds && bounds[scene.dim]) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const m of scene.state.machines) {
      const p = clone.positions[`connection:${scene.dim}:${m.id}`];
      if (!p) continue;
      minX = Math.min(minX, p.x - 200);
      minY = Math.min(minY, p.y - 200);
      maxX = Math.max(maxX, p.x + (p.w || 300) + 200);
      maxY = Math.max(maxY, p.y + (p.h || 500) + 200);
    }
    if (isFinite(minX)) {
      bounds[scene.dim] = {
        left: Math.min(bounds[scene.dim].left, Math.floor(minX / 200) * 200),
        top: Math.min(bounds[scene.dim].top, Math.floor(minY / 200) * 200),
        right: Math.max(bounds[scene.dim].right, Math.ceil(maxX / 200) * 200),
        bottom: Math.max(bounds[scene.dim].bottom, Math.ceil(maxY / 200) * 200),
      };
    }
  }

  return JSON.stringify(clone, null, 2);
}

export { CHUNK };
