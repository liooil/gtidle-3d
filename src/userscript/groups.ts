import type { GtIdleBoardGroup, GtIdleScene } from '../gtidle/importer';
import type { FloorZone } from '../render/renderer';
import { hexToRgb01 } from './top-meter';

export interface GroupBounds3D {
  group: GtIdleBoardGroup;
  /** 当前维度实际存在且已渲染的成员节点 ID */
  memberIds: string[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 地坪标线外扩后的边界 */
  zx0: number;
  zy0: number;
  zx1: number;
  zy1: number;
  /** 3D 顶部悬浮标牌锚点（选右上角 -Y 侧，正对标准等距顶角不遮机器） */
  anchorX: number;
  anchorY: number;
}

export const GROUP_COLOR_PRESETS: string[] = [
  '#65c7b6', '#3d9bd6', '#7165c8', '#ad65c8', '#c1c865',
  '#e09a3e', '#d96b6b', '#5cc46d', '#50b5d6', '#c87ca8',
];

/** 计算每个编组在 3D 地板上的工业分区框（支持实时叠加拖拽移动预览偏移） */
export function computeGroupBounds3D(
  scene: GtIdleScene,
  groups: GtIdleBoardGroup[],
  previewMap?: Map<string, { x: number; y: number }>,
  pad = 0.45,
): GroupBounds3D[] {
  const nodeMap = new Map(scene.state.nodes.map(n => [n.id, n]));
  const out: GroupBounds3D[] = [];

  for (const g of groups) {
    if (g.dim !== scene.dim) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const memberIds: string[] = [];
    for (const id of g.members) {
      const n = nodeMap.get(id);
      if (!n) continue;
      const sp = scene.meta.get(id)?.spec ?? { w: 1, d: 1 };
      const pos = previewMap?.get(id);
      const nx = pos ? pos.x : n.x;
      const ny = pos ? pos.y : n.y;
      memberIds.push(id);
      if (nx < x0) x0 = nx;
      if (ny < y0) y0 = ny;
      if (nx + sp.w > x1) x1 = nx + sp.w;
      if (ny + sp.d > y1) y1 = ny + sp.d;
    }
    if (!memberIds.length) continue;
    const zx0 = x0 - pad;
    const zy0 = y0 - pad;
    const zx1 = x1 + pad;
    const zy1 = y1 + pad;
    out.push({
      group: g,
      memberIds,
      x0, y0, x1, y1,
      zx0, zy0, zx1, zy1,
      // 标准等距下 (-X, -Y) 在屏幕正上方，放顶角最醒目且不挡建筑
      anchorX: (zx0 + zx1) * 0.5,
      anchorY: zy0,
    });
  }
  return out;
}

/** 将 GroupBounds3D 列表转为 WebGL2 渲染器可直接绘制的 FloorZone 列表 */
export function buildFloorZones(
  bounds: GroupBounds3D[],
  selectedSet: Set<string>,
): FloorZone[] {
  return bounds.map(b => {
    const rgb = hexToRgb01(b.group.color) ?? [0.4, 0.78, 0.71];
    const selected = b.memberIds.length > 0 && b.memberIds.every(id => selectedSet.has(id));
    return {
      id: b.group.id,
      x0: b.zx0,
      y0: b.zy0,
      x1: b.zx1,
      y1: b.zy1,
      color: rgb,
      selected,
    };
  });
}

/** 判断当前多选集合是否恰好匹配某个已存在的编组 */
export function findExactGroupForSelection(
  groups: GtIdleBoardGroup[],
  selectedIds: Set<string>,
): GtIdleBoardGroup | null {
  if (selectedIds.size === 0) return null;
  for (const g of groups) {
    if (g.members.length === selectedIds.size && g.members.every(id => selectedIds.has(id))) {
      return g;
    }
  }
  return null;
}
