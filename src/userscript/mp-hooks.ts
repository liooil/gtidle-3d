import type { GtIdleNodeMeta, GtIdleScene } from '../gtidle/importer';
import type { FloorZone, Renderer } from '../render/renderer';
import type { GtIdleLiveBridge } from './bridge';

export interface MpRemoteCursor {
  playerId: string;
  name: string;
  color: string;
  dim: string;
  wx: number;
  wy: number;
  selectedId?: string | null;
  /** 'pointer' = 桌面真实鼠标箭头光标；'viewport' = 移动触屏设备无鼠标时的屏幕视野中心准星 */
  kind?: 'pointer' | 'viewport';
}

export interface MpChunkBadge {
  key: string;
  cx: number;
  cy: number;
  ownerId: string;
  ownerName: string;
  color: string;
  online: boolean;
  isSelf: boolean;
}

export interface MpFenceButton {
  /** 唯一标识，如 "overworld:2,-1" */
  key: string;
  /** 目标未建造区块的世界区块坐标 */
  cx: number;
  cy: number;
  /** 按钮锚定在栅栏中点的 3D 世界坐标 */
  wx: number;
  wy: number;
  /** 是否为当前选中的待建造区块 */
  selected: boolean;
  /** 简短提示文案 */
  title: string;
}

export interface GtIdle3DMultiplayerAdapter {
  canPlaceCell?: (dim: string, gx: number, gy: number) => boolean;
  hasCrossLink?: (nodeId: string) => boolean;
  /** 本地领地在 3D 大世界中的坐标偏移（以格为单位，通常为 originChunk * 16） */
  getLocalOffset?: (dim: string) => { gx: number; gy: number };
  /** 将邻居区块与跨区块连线合并进 3D 场景 */
  augmentScene: (scene: GtIdleScene, dim: string) => void;
  /** 返回包含邻居拓扑与跨区连线的签名片段（变化时触发 3D 重建） */
  getTopologySig: (dim: string) => string;
  /** 返回额外地坪区块归属框（绘制在 3D 地板上） */
  getFloorZones?: (dim: string) => FloorZone[];
  /** 返回当前维度实际已申领的区块归属表（chunkKey -> ownerId），用于在主世界沿已领区块外沿绘制 3D 木栅栏与火把 */
  getClaimedChunkOwners?: (dim: string) => Record<string, string> | null;
  /** 返回当前维度已安装世界锚的区块列表，用于在 3D 中绘制世界锚与激活光柱 */
  getWorldAnchors?: (dim: string) => { cx: number; cy: number; enabled: boolean }[];
  /** 返回主世界己方栅栏外沿的「+」可扩展区块交互按钮列表 */
  getFenceExpandButtons?: (dim: string) => MpFenceButton[];
  /** 点击某段栅栏或栅栏按钮时，选中该未建造区块 */
  onSelectFenceChunk?: (dim: string, cx: number, cy: number) => void;
  /** 当 3D 视图空选态但选中了某待建造区块时，允许在右侧检查器直接渲染建造卡片 */
  renderSelectedChunkInspector?: (dim: string, container: HTMLElement, force?: boolean) => boolean;
  /** 双击任意传送门（自己或他人的下界门 / 花园门）时优先交由联机适配器处理传送 */
  onDblClickNode?: (nodeId: string, meta: GtIdleNodeMeta, dim: string) => boolean;
  /** 查询任意传送门（自己或他人的下界门/花园门）的明确目标世界名称与落地世界坐标 */
  getPortalDestination?: (nodeId: string, dim: string) => { dim: string; dimLabel: string; wx: number; wy: number; ownerName?: string; isGarden?: boolean } | null;
  /** 切换工具模式时通知联机适配器（如进入/退出 'chunk' 区块模式） */
  onModeChange?: (mode: 'select' | 'move' | 'wire' | 'chunk') => void;
  /** 区块模式（mode === 'chunk'）下点击世界区块格时调用，支持 Shift 多选 */
  onChunkModeClick?: (dim: string, cx: number, cy: number, shiftKey: boolean) => void;
  /** 区块模式下 Shift + 拖拽俯视等距平行四边形框选区块 */
  onChunkModeMarquee?: (dim: string, minWx: number, minWy: number, maxWx: number, maxWy: number, additive: boolean) => number;
  /** 区块模式下渲染右侧「区块管理面板」（配置/扩张/移除/批量移动区块） */
  renderChunkModeInspector?: (dim: string, container: HTMLElement, force?: boolean) => boolean;
  /** 获取当前是否正在参观他人私密维度（如别人花园），返回展示信息 */
  getVisitingBanner?: () => { ownerId: string; ownerName: string; dim: string; label: string; color: string } | null;
  /** 退出他人花园参观，回到自己的维度 */
  onLeaveVisiting?: () => void;
  /** 返回区块标签（用于 3D 覆盖层显示归属牌） */
  getChunkBadges?: (dim: string) => MpChunkBadge[];
  /** 返回在线队友的 3D 实时光标 */
  getRemoteCursors?: (dim: string) => MpRemoteCursor[];
  /** 判断节点是否属于其他玩家（只读，不可拖拽/改名/打开本地弹窗） */
  isRemoteNode: (nodeId: string) => boolean;
  /** 判断当前玩家是否对某个远端节点（所在区块）拥有「编辑」权限 */
  canEditRemoteNode?: (nodeId: string, dim: string) => boolean;
  /** 对有编辑权限的远端节点执行协同操作（移动 / 启停 / 改名 / 断开原版内部连线 / 创建原版内部连线） */
  editRemoteNode?: (args: {
    nodeId: string;
    dim: string;
    op: 'move' | 'toggle_pause' | 'rename' | 'connect' | 'disconnect';
    gx?: number;
    gy?: number;
    label?: string;
    targetNodeId?: string;
    kind?: 'item' | 'pipe' | 'wire';
    edgeId?: string;
  }) => { ok: boolean; msg?: string };
  /** 获取远端节点归属信息（用于在右侧面板展示） */
  getNodeOwner?: (nodeId: string) => { playerId: string; name: string; color: string; online: boolean; rawId: string } | null;
  /** 跨区块连线：从任意一端为远端节点时拦截 liveConnect */
  connectCrossEdge?: (fromId: string, toId: string, kind: 'item' | 'pipe' | 'wire', dim: string) => { ok: boolean; msg?: string };
  /** 断开跨区块连线（若 edgeId 为跨区边则返回结果，否则返回 null 走原版） */
  disconnectCrossEdge?: (edgeId: string) => { ok: boolean; msg?: string } | null;
  /** 本地光标在 3D 世界移动时回调，用于广播 Awareness */
  onPointerWorld?: (dim: string, wx: number, wy: number, selectedId: string | null, kind?: 'pointer' | 'viewport') => void;
  /** 玩家点击空地区块时是否支持认领（右键/按钮或选点） */
  onSelectEmptyCell?: (dim: string, gx: number, gy: number) => void;
  /** 渲染远端节点的只读右侧检查器额外信息 HTML */
  renderRemoteNodeExtra?: (nodeId: string, meta: GtIdleNodeMeta) => string;
  /** 是否允许打开 3D 工厂视图（联机模式下用于校验是否已部署至少 1 台建筑解锁工厂与领地） */
  canOpen3D?: () => { ok: boolean; reason?: string };
  /** 当 3D 壳挂载完成时通知适配器（可用于注入顶栏联机状态栏与回调） */
  onWidgetReady?: (api: {
    bridge: GtIdleLiveBridge;
    rootEl: HTMLElement;
    fabEl: HTMLElement;
    renderer: () => Renderer | null;
    getDim: () => string;
    getMode: () => 'select' | 'move' | 'wire' | 'chunk';
    setMode: (mode: 'select' | 'move' | 'wire' | 'chunk') => void;
    switchDim: (dim: string, focusNodeId?: string | null) => void;
    rebuild: () => void;
    refreshInspector: () => void;
    toast: (msg: string, kind?: 'info' | 'ok' | 'err') => void;
    flyToWorld: (wx: number, wy: number, zoom?: number) => void;
  }) => void;
}

declare global {
  interface Window {
    __GTIDLE_MP_ADAPTER__?: GtIdle3DMultiplayerAdapter;
  }
}
