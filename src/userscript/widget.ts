import { installBar, stored } from './navigation-bar';
import { board, cancelled, check, emit, hasBoard, isRequest, key, listen, message, occupied, racing, stop, unavailable, yieldOthers, type Outcome, type Request } from '../gtidle/navigation';
import { machineStatus } from '../core/industrial';
import { layerPitch, modelFor, parts, type Blueprint, type Cut, type Inspection } from '../core/multiblock';
import { assembledLayers, placementState, shortages, type Hologram } from '../core/hologram';
import { machineRows, rows as syncRows, syncFluids, syncGrid, text as setText } from './live-dom';
import {
  buildGtIdleScene,
  pxToCell,
  type GtIdleScene,
} from '../gtidle/importer';
import { registerStructures, specForGtIdle } from '../gtidle/catalog';
import { MachineAlbum } from './machine-album';
import { smelteryTopColor } from './smeltery-melt';
import { Renderer, resolveDimBiome, type OverlayMode, type RenderTheme, type RenderVisual, type WeatherKind } from '../render/renderer';
import { computePaths3D, type Cell, type RouteMetrics } from '../core/routing';
import type { SceneNode } from '../core/types';
import { PLUGIN_CHANGELOG, PLUGIN_VERSION } from './changelog';
import { Workshop } from './workshop';
import { DrawerFaceManager } from './drawer-faces';
import { prioritizeContainerItems } from './port-filter';
import { MachineOrderPanel } from './machine-order-panel';
import type { OrderDevice } from './machine-orders';
import { buildFloorZones, computeGroupBounds3D, findExactGroupForSelection, GROUP_COLOR_PRESETS, type GroupBounds3D } from './groups';
import { HybridAtlasManager } from './hybrid-atlas';
import type { GtIdle3DMultiplayerAdapter } from './mp-hooks';
import { computeNodeMeterData, FluidColorCache, resolveTopMeter, type NodeMeterData } from './top-meter';
import {
  canMoveLiveNode,
  canMoveLiveNodes,
  findLiveBoardGroupOf,
  getPageWindow,
  getLiveBoardGroups,
  liveDeployEntity,
  liveBuildStructure,
  livePackEntity,
  liveDismantleEntities,
  liveConnect,
  liveCreateBoardGroup,
  liveDisconnect,
  liveEditBoardGroup,
  liveMoveNode,
  liveMoveNodes,
  liveRemoveBoardGroup,
  liveRenameNode,
  liveSetBatchPaused,
  liveTogglePause,
  liveUpdateBoardGroupMembers,
  type GtIdleLiveBridge,
} from './bridge';
import { USERSCRIPT_CSS } from './styles';
import {

  describeQuickStackTarget,
  discardContainerFluid,
  discardTransferSource,
  formatCount,
  getDisplayCells,
  matchesItemQuery,
  matchesNodeQuery,
  organizeLiveStorage,
  quickStackBackpackToWorld,
  takeAllMachineOutputs,
  transferFluidCarrier,
  transferTo3DNode,
  transferToMachineSlot,
  transferToStorage,
  type TransferSource,
} from './transfer';

type ToolMode = 'select' | 'move' | 'wire' | 'chunk';
type WireKind = 'item' | 'pipe' | 'wire';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const DEFAULT_ZOOM = 0.5;
const WHEEL_STEP = 1.15;
const BTN_STEP = 1.25;
const SHOW_NAMES_KEY = 'gtidle3d.showNames.v1';
const SHOW_IDS_KEY = 'gtidle3d.showIds.v1';
const SHOW_GROUPS_KEY = 'gtidle3d.showGroups.v1';
const GLASS_ROOF_KEY = 'gtidle3d.showGlassRoof.v1';
const OVERHEAD_TRANSLUCENT_KEY = 'gtidle3d.overheadTranslucent.v1';
const MINIMAP_COLLAPSED_KEY = 'gtidle3d.minimapCollapsed.v1';

type DiagTab = 'issues' | 'hubs' | 'network';

interface NodeWindow {
  id: string;
  orders?: MachineOrderPanel;
  el: HTMLElement;
  lastItemsSig: string;
  z: number;
}
export class GtIdle3DWidget {
  private hybridAtlas: HybridAtlasManager | null = null;
  private drawerFaces: DrawerFaceManager;
  private fluidColors: FluidColorCache;
  private nodeMeters = new Map<string, NodeMeterData>();
  /** 管线流量防闪烁保持表：物品管按周期离散脉冲发包，保持最近 ~1.4s 内的真实流量避免一闪一灭 */
  private wireFlowHold = new Map<string, { flow: number; reverse: boolean; until: number }>();
  private renderer: Renderer | null = null;
  private scene: GtIdleScene | null = null;
  private paths: Record<string, Cell[]> = {};
  private routeMetrics: RouteMetrics = { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 };
  private routeMs = 0;
  /** 按维度缓存已求解的 3D 路由结果（key=dim, 校验 topologySig）：按 F9 或切维度秒开，仅拓扑变更时重算 */
  private routeCache = new Map<string, { sig: string; paths: Record<string, Cell[]>; metrics: RouteMetrics; ms: number }>();

  private rootEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private dockEl!: HTMLElement;
  private fabEl!: HTMLButtonElement;
  private canvasEl!: HTMLCanvasElement;
  private minimapEl!: HTMLCanvasElement;
  private inspectorEl!: HTMLElement;
  private mapCardEl!: HTMLElement;
  private mapToggleEl!: HTMLButtonElement;
  private statPowerEl!: HTMLElement;
  private searchDropEl!: HTMLElement;
  private diagEl!: HTMLElement;
  private diagBtnEl!: HTMLButtonElement;
  private diagBadgeEl!: HTMLElement;
  private diagBodyEl!: HTMLElement;
  private workshop!: Workshop;
  private album!: MachineAlbum;
  private changelogMaskEl!: HTMLElement;
  private confirmMaskEl!: HTMLElement;
  private verBtnEl!: HTMLButtonElement;
  private badgeEl!: HTMLElement;
  private labelsEl!: HTMLElement;
  private marqueeEl!: SVGSVGElement;
  private marqueePolyEl!: SVGPolygonElement;
  private toastsEl!: HTMLElement;
  private showNamesBtnEl!: HTMLButtonElement;
  private showIdsBtnEl!: HTMLButtonElement;
  private showGroupsBtnEl!: HTMLButtonElement;
  private glassRoofBtnEl!: HTMLButtonElement;
  private overheadTransBtnEl!: HTMLButtonElement;
  private bagEl!: HTMLElement;
  private bagBtnEl!: HTMLButtonElement;
  private themeBtnEl!: HTMLButtonElement;
  private currentTheme: RenderTheme = 'classic';
  private bagSearchEl!: HTMLInputElement;
  private bagSearchBadgeEl!: HTMLElement;
  private machineSearchEl!: HTMLInputElement;
  private machineSearchBadgeEl!: HTMLElement;
  private topSearchEl!: HTMLElement;
  private machineSearchBtnEl!: HTMLButtonElement;
  private mobileSearchOpen = false;
  private tipEl!: HTMLElement;
  private dimsEl!: HTMLElement;
  private zoomLabelEl!: HTMLElement;

  open = false;
  bagOpen = false;
  diagOpen = false;
  changelogOpen = false;
  confirmOpen = false;
  diagTab: DiagTab = 'issues';
  minimapCollapsed = false;
  showNames = true;
  showIds = false;
  showGroups = true;
  private showGlassRoof = false;
  overheadTranslucent = true;
  private lastDiagSig = '';
  private lastBagSig = '';
  private lastItemQuery = '';
  private pointerPos: { x: number; y: number } | null = null;
  /** 从 3D 按 R/U 跳去查配方后设为 true，再次按 F9 返回时保留原镜头与打开的浮窗 */
  private preserveViewOnResume = false;
  private lastMachineQuery = '';
  private itemDrag: {
    src: TransferSource;
    count: number;
    startX: number;
    startY: number;
    active: boolean;
    ghostEl: HTMLElement | null;
    hoverNodeId: string | null;
    hoverDropEl: HTMLElement | null;
  } | null = null;

  private labelEls = new Map<string, HTMLElement>();
  private zoneTagEls = new Map<string, HTMLElement>();
  private mpChunkEls = new Map<string, HTMLElement>();
  private mpCursorEls = new Map<string, HTMLElement>();
  /** 队友光标在世界坐标系下的平滑插值位置（镜头平移/缩放 0ms 紧贴地面，网络包到达时 60fps 丝滑跟随） */
  private mpCursorSmooth = new Map<string, { wx: number; wy: number; lastFrame: number }>();
  private mpSelBadgeEls = new Map<string, HTMLElement>();
  private mpFenceBtnEls = new Map<string, HTMLButtonElement>();
  private activePointers = new Map<number, { x: number; y: number }>();
  private pinchState: { dist: number; zoom: number; midX: number; midY: number } | null = null;
  /** 移动端右侧检查器抽屉开关状态（窄屏默认收起，选中机器/区块/点击面板按钮时平滑展开，随时可关） */
  private mobileSheetOpen = false;
  /** 最近一次交互是否为无悬停指针的触屏/移动设备 */
  private isTouchCursorMode = false;
  private lastMpCursorSent = 0;
  private groupBounds: GroupBounds3D[] = [];
  private lastGroupsSig = '';
  mode: ToolMode = 'select';
  wireKind: WireKind = 'item';
  currentDim = 'overworld';
  selectedId: string | null = null;
  private inspection?: Inspection;
  private hologram: (Hologram & { id: string; type: string; dim: string; options?: {gauges: number} }) | null = null;
  private readonly holoBar = document.createElement('section');
  private assembly?: { id: string; start: number; height: number };
  /** 多选/编组选中集合（单选时为空或仅含 selectedId，多选时含 ≥2 个节点 ID） */
  selectedIds = new Set<string>();
  /** 右侧检查器正在编辑或新建编组时锁定自动重绘，防止输入框失焦 */
  private editingGroupId: string | null = null;
  private creatingGroup = false;
  movingId: string | null = null;
  wireSourceId: string | null = null;
  /** 同时打开的多个非遮罩可拖拽机器/容器窗体 */
  private nodeWindows = new Map<string, NodeWindow>();
  private focusedWinId: string | null = null;
  private winZTop = 30;
  private winDrag: { el: HTMLElement; startX: number; startY: number; left: number; top: number } | null = null;

  private hoverCell: { x: number; y: number } | null = null;
  private ghost = new Set<string>();
  private needsRebuild = true;
  private pathsDirty = true;
  private lastBuild = 0;
  private lastSync = 0;
  private lastTopologySig = '';
  private lastInspectorSig = '';
  private renamingInspectorId: string | null = null;

  private raf = 0;
  private groundIdle?: number;
  private dragging = false;
  private moved = false;
  private dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  /** Shift+左键拖拽矩形框选 */
  private marquee: {
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    startWx: number;
    startWy: number;
    curWx: number;
    curWy: number;
    mode: 'select' | 'chunk';
    additive: boolean;
    active: boolean;
  } | null = null;
  /** 正在按住直接拖拽的单机或整组机器（移动模式下按住机器拖动） */
  private dragMove: { id: string; groupIds: string[]; origins: Map<string, { x: number; y: number }>; grabDx: number; grabDy: number; startX: number; startY: number; curX: number; curY: number; ok: boolean; active: boolean } | null = null;


  constructor(private bridge: GtIdleLiveBridge) {
    registerStructures(bridge.STRUCTURES ?? []);
    this.drawerFaces = new DrawerFaceManager(bridge);
    this.fluidColors = new FluidColorCache(bridge);
    this.showNames = stored(SHOW_NAMES_KEY) !== '0';
    this.showIds = stored(SHOW_IDS_KEY) === '1';
    this.showGroups = stored(SHOW_GROUPS_KEY) !== '0';
    this.showGlassRoof = stored(GLASS_ROOF_KEY) === '1';
    this.overheadTranslucent = stored(OVERHEAD_TRANSLUCENT_KEY) !== '0';
    this.minimapCollapsed = stored(MINIMAP_COLLAPSED_KEY) === '1';
    this.mountStyles();
    this.mountDOM();
    this.bindNavigation();
    this.bindEvents();
    this.syncLabelButtons();
    this.currentDim = bridge.ui?.dim || 'overworld';
    this.getMpAdapter()?.onWidgetReady?.({
      bridge: this.bridge,
      rootEl: this.rootEl,
      fabEl: this.fabEl,
      renderer: () => this.renderer,
      getDim: () => this.currentDim,
      getMode: () => this.mode,
      setMode: (m) => this.setMode(m),
      switchDim: (dim, focusNodeId = null) => this.switchToDimension(dim, focusNodeId),
      rebuild: () => { if (this.open) this.rebuildFromLive(false); },
      refreshInspector: () => { if (this.open) { this.syncGroupZones(); this.refreshInspector(true); this.needsRebuild = true; } },
      toast: (msg, kind = 'info') => this.toast(msg, kind),
      flyToWorld: (wx, wy, zoom) => {
        if (!this.renderer) return;
        this.renderer.center = [wx, wy];
        if (zoom !== undefined) this.setZoom(zoom);
        this.renderer.updateCamera();
        this.needsRebuild = true;
      },
    });
  }

  private getMpAdapter(): GtIdle3DMultiplayerAdapter | undefined {
    return getPageWindow().__GTIDLE_MP_ADAPTER__ ?? window.__GTIDLE_MP_ADAPTER__;
  }

  private mountStyles(): void {
    if (document.getElementById('gt3d-style')) return;
    const style = document.createElement('style');
    style.id = 'gt3d-style';
    style.textContent = USERSCRIPT_CSS;
    document.head.appendChild(style);
  }

  private mountDOM(): void {
    // 清理旧版本插件可能残留的 2D 加速状态（现已合入游戏本体）
    document.documentElement.classList.remove('gt3d-boost2d', 'gt3d-on-2dboard');
    try { localStorage.removeItem('gtidle3d.boost2d.enabled'); } catch {}

    // 联机客户端自行排列入口，独立油猴版在没有 GTOS 的旧页面保留浮栏。
    const dock = document.createElement('div');
    dock.className = 'gt3d-dock';
    dock.id = 'gt3d-dock';

    const fab = document.createElement('button');
    fab.className = 'gt3d-fab';
    fab.id = 'gt3d-fab';
    fab.type = 'button';
    fab.title = '打开 3D 工厂视图（F9）';
    fab.setAttribute('aria-keyshortcuts', 'F9');
    fab.innerHTML = '<b>3D</b> 工厂视图 <kbd>F9</kbd>';
    this.fabEl = fab;

    // 阻止原版 GTIdle 在拖动后 500ms 内的全局 suppressClickUntil 吞掉插件按钮点击
    window.addEventListener('click', e => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('#gt3d-fab')) {
        e.stopImmediatePropagation();
        e.preventDefault();
        void this.toggle();
      }
    }, { capture: true });

    this.dockEl = dock;
    if (this.getMpAdapter()?.onWidgetReady) {
      dock.append(fab);
      document.body.appendChild(dock);
    } else {
      const app = document.getElementById('app');
      const placeDock = () => {
        const gtos = app?.querySelector('.topbar .gtos-launch');
        fab.classList.toggle('gt3d-fab', !gtos);
        if (gtos) {
          dock.className = 'gt3d-actions';
          gtos.before(dock);
        } else {
          dock.className = 'gt3d-dock';
          document.body.appendChild(dock);
        }
      };
      fab.textContent = '3D 视图';
      dock.append(fab);
      placeDock();
      // GTIdle 整页渲染只替换 #app 的直接子节点，不监听高频生产状态更新。
      if (app) new MutationObserver(placeDock).observe(app, { childList: true });
    }

    // 独立保活全屏壳（挂载在 body 上，完全不受 GTIdle #app 重绘影响）
    const shell = document.createElement('div');
    shell.className = 'gt3d-shell';
    shell.id = 'gt3d-shell';
    shell.innerHTML = `
      <header class="gt3d-top">
        <div class="gt3d-brand">GT<span>IDLE</span> 3D</div>
        <button type="button" class="gt3d-btn gt3d-mob-only" id="gt3d-btn-machine-search" title="搜索机器 / 命名 / 编组（支持中文与拼音）" aria-label="搜索机器" aria-controls="gt3d-top-search" aria-expanded="false">搜机器</button>
        <button type="button" class="gt3d-ver-btn" id="gt3d-btn-ver" title="查看更新日志（Changelog）">v${PLUGIN_VERSION}</button>
        <div class="gt3d-stat" id="gt3d-stat-power"><b>加载中…</b><span></span></div>
        <div class="gt3d-top-search" id="gt3d-top-search">
          <input type="search" class="gt3d-search" id="gt3d-machine-search" placeholder="搜机器 / 命名 / ID（与2D同步）" aria-label="搜索机器" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
          <span class="gt3d-search-badge" id="gt3d-machine-search-cnt"></span>
          <button type="button" class="gt3d-btn gt3d-top-search-close" id="gt3d-btn-machine-search-close" aria-label="关闭机器搜索">×</button>
          <div class="gt3d-search-drop" id="gt3d-search-drop"></div>
        </div>
        <div class="gt3d-spacer"></div>
        <button type="button" class="gt3d-btn" id="gt3d-btn-build" title="摆放设备或建造多方块">建造 <kbd>G</kbd></button>
        <button type="button" class="gt3d-btn" id="gt3d-btn-guide" title="机器全家福">机器图鉴</button>
        <button class="gt3d-btn" id="gt3d-btn-bag" title="打开/关闭随身背包抽屉（可拖到 3D 机器/箱子投放）">背包 <kbd>B</kbd></button>
        <button class="gt3d-btn" id="gt3d-btn-diag" title="打开工厂诊断面板（异常告警、高扇出枢纽、3D 管网状态）">诊断<span class="gt3d-diag-badge" id="gt3d-diag-badge"></span></button>
        <button class="gt3d-btn" id="gt3d-btn-theme" title="切换界面风格（经典 / AE / 终末地，实时同步原版设置与存档）">风格：经典</button>
        <button class="gt3d-btn" id="gt3d-btn-sync" title="强制重新同步 GTIdle 状态">同步</button>
        <button class="gt3d-btn gt3d-mob-only" id="gt3d-btn-sheet" title="展开或收起底部属性/区块面板">面板</button>
        <button class="gt3d-btn danger" id="gt3d-btn-close">返回 2D <kbd>F9</kbd></button>
      </header>

      <main class="gt3d-stage">
        <canvas class="gt3d-gl" id="gt3d-gl"></canvas>
        <div class="gt3d-labels" id="gt3d-labels"></div>
        <svg class="gt3d-marquee" id="gt3d-marquee" aria-hidden="true"><polygon id="gt3d-marquee-poly" points="" /></svg>
        <div class="gt3d-map-card ${this.minimapCollapsed ? 'collapsed' : ''}" id="gt3d-map-card">
          <div class="gt3d-map-head">
            <span>区块小地图</span>
            <button type="button" class="gt3d-btn" id="gt3d-map-toggle" style="padding:1px 6px;font-size:11px">${this.minimapCollapsed ? '展开' : '收起'}</button>
          </div>
          <div class="gt3d-map-body">
            <canvas class="gt3d-minimap" id="gt3d-minimap" width="170" height="170"></canvas>
            <div class="gt3d-hint" style="margin:4px 0 0;font-size:10.5px">双击搬运 · B 背包 · U 夹层</div>
          </div>
        </div>
        <div class="gt3d-badge" id="gt3d-badge">选择模式</div>
        <aside class="gt3d-diag" id="gt3d-diag">
          <div class="gt3d-diag-head">
            <strong>工厂诊断</strong>
            <button type="button" class="gt3d-btn" id="gt3d-diag-close" style="padding:2px 7px;font-size:11px">×</button>
          </div>
          <div class="gt3d-diag-tabs">
            <button type="button" class="gt3d-btn active" data-gt3d-dtab="issues">异常告警</button>
            <button type="button" class="gt3d-btn" data-gt3d-dtab="hubs">高扇出枢纽</button>
            <button type="button" class="gt3d-btn" data-gt3d-dtab="network">3D 管网</button>
          </div>
          <div class="gt3d-diag-body" id="gt3d-diag-body"></div>
        </aside>
        <aside class="gt3d-bag" id="gt3d-bag">
          <div class="gt3d-bag-head" id="gt3d-bag-head">
            <strong>随身背包</strong>
            <span class="gt3d-sub" id="gt3d-bag-usage" style="margin-right:auto">0 / 0</span>
            <button type="button" class="gt3d-bag-trash" id="gt3d-bag-trash" data-gt3d-drop-trash="1" title="将背包、箱子或机器中的物品拖到此处丢弃（需二次确认）">🗑 丢弃</button>
            <button class="gt3d-btn qstack" id="gt3d-bag-qstack" title="将背包里与本维度箱子/抽屉同类的物品自动放回拥有该物品最多的箱子" style="padding:2px 7px;font-size:11px">快速归仓</button>
            <button class="gt3d-btn" id="gt3d-bag-sort" style="padding:2px 7px;font-size:11px">整理</button>
            <button class="gt3d-btn" id="gt3d-bag-close" style="padding:2px 7px;font-size:11px">×</button>
          </div>
          <div class="gt3d-bag-body">
            <div class="gt3d-search-wrap">
              <input type="search" class="gt3d-search" id="gt3d-bag-search" placeholder="搜物品名 / 拼音（与 2D 库存搜索同步，同时高亮 3D 箱子）" aria-label="搜索背包物品" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
              <span class="gt3d-search-badge" id="gt3d-bag-search-cnt"></span>
            </div>
            <div class="gt3d-cell-grid" id="gt3d-bag-grid" data-gt3d-drop-storage="inventory"></div>
            <div class="gt3d-hint" style="margin:0">设备拖到空地摆放 · 左拖整组 · 右拖半组 · Alt/中键拖1个</div>
          </div>
        </aside>
        <div class="gt3d-toasts" id="gt3d-toasts"></div>
        <div class="gt3d-tip" id="gt3d-tip"></div>
        <div class="gt3d-cl-mask" id="gt3d-cl-mask" role="dialog" aria-modal="true" aria-label="更新日志">
          <div class="gt3d-cl-dialog">
            <div class="gt3d-cl-head">
              <strong>GTIdle 3D 更新日志</strong>
              <span class="gt3d-cl-cur">v${PLUGIN_VERSION}</span>
              <a class="gt3d-btn" href="https://github.com/liooil/gtidle-3d" target="_blank" rel="noopener noreferrer" style="margin-left:auto;text-decoration:none;padding:2px 8px;font-size:11px">GitHub</a>
              <button type="button" class="gt3d-btn" id="gt3d-cl-close" style="padding:2px 8px;font-size:11px">×</button>
            </div>
            <div class="gt3d-cl-body" id="gt3d-cl-body"></div>
          </div>
        </div>
        <div class="gt3d-confirm-mask" id="gt3d-confirm-mask" role="dialog" aria-modal="true" aria-label="二次确认"></div>
      </main>

      <aside class="gt3d-right" id="gt3d-inspector">
        <div class="gt3d-hint">点击任意机器查看实时缓冲与连线，或按 4 移动机器、按 3 拉线</div>
      </aside>

      <footer class="gt3d-bottom">
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-mode="select">选择 <kbd>1</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="wire">连线 <kbd>3</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="move">移动 <kbd>4</kbd></button>
          ${this.getMpAdapter() ? '<button class="gt3d-btn" data-gt3d-mode="chunk" title="区块模式：选择、配置、扩张、移除或批量移动区块">区块 <kbd>5</kbd></button>' : ''}
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group" id="gt3d-wire-kinds" style="display:none">
          <button class="gt3d-btn active" data-gt3d-wkind="item">物品管</button>
          <button class="gt3d-btn" data-gt3d-wkind="pipe">流体管</button>
          <button class="gt3d-btn" data-gt3d-wkind="wire">电缆</button>
        </div>
        <div class="gt3d-group" id="gt3d-dims"></div>
        <div class="gt3d-spacer"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-btn-names" title="在 3D 地图上显示已重命名（rename）的机器/存储名称">显示命名</button>
          <button class="gt3d-btn" id="gt3d-btn-ids" title="在 3D 地图上显示每台机器/存储的唯一标识（如 d234、c908）">显示 ID</button>
          <button class="gt3d-btn" id="gt3d-btn-groups" title="在 3D 地板上显示产线编组地坪分区框与标题标牌">显示编组</button>
          <button type="button" class="gt3d-btn" id="gt3d-btn-glass-roof" title="显示或隐藏主世界机器上方的玻璃顶棚">玻璃顶棚</button>
          <button class="gt3d-btn" id="gt3d-btn-overhead-trans" title="常规视图下将架空管廊（z >= 1）以干净半透明显示，避免遮挡下方机器（流体视图和选中高亮时仍实心）">架空半透</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn ov-active" data-gt3d-ov="normal">常规</button>
          <button class="gt3d-btn" data-gt3d-ov="power">电力</button>
          <button class="gt3d-btn" data-gt3d-ov="fluid">流体</button>
          <button class="gt3d-btn" data-gt3d-ov="item">物流</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-zout" title="缩小">−</button>
          <button class="gt3d-btn" id="gt3d-zlabel" title="点击复位默认缩放 (50%)" style="min-width:48px;text-align:center;font-family:ui-monospace,Consolas,monospace">50%</button>
          <button class="gt3d-btn" id="gt3d-zin" title="放大">+</button>
        </div>
      </footer>
    `;
    document.body.appendChild(shell);

    this.rootEl = shell;
    this.stageEl = shell.querySelector('.gt3d-stage')!;
    this.canvasEl = shell.querySelector('#gt3d-gl')!;
    this.minimapEl = shell.querySelector('#gt3d-minimap')!;
    this.inspectorEl = shell.querySelector('#gt3d-inspector')!;
    this.mapCardEl = shell.querySelector('#gt3d-map-card')!;
    this.mapToggleEl = shell.querySelector('#gt3d-map-toggle')!;
    this.statPowerEl = shell.querySelector('#gt3d-stat-power')!;
    this.searchDropEl = shell.querySelector('#gt3d-search-drop')!;
    this.diagEl = shell.querySelector('#gt3d-diag')!;
    this.diagBtnEl = shell.querySelector('#gt3d-btn-diag')!;
    this.diagBadgeEl = shell.querySelector('#gt3d-diag-badge')!;
    this.diagBodyEl = shell.querySelector('#gt3d-diag-body')!;
    this.verBtnEl = shell.querySelector('#gt3d-btn-ver')!;
    this.changelogMaskEl = shell.querySelector('#gt3d-cl-mask')!;
    this.confirmMaskEl = shell.querySelector('#gt3d-confirm-mask')!;
    this.renderChangelogBody(shell.querySelector('#gt3d-cl-body')!);
    this.badgeEl = shell.querySelector('#gt3d-badge')!;
    this.labelsEl = shell.querySelector('#gt3d-labels')!;
    this.marqueeEl = shell.querySelector('#gt3d-marquee')!;
    this.marqueePolyEl = shell.querySelector('#gt3d-marquee-poly')!;
    this.toastsEl = shell.querySelector('#gt3d-toasts')!;
    this.showNamesBtnEl = shell.querySelector('#gt3d-btn-names')!;
    this.showIdsBtnEl = shell.querySelector('#gt3d-btn-ids')!;
    this.showGroupsBtnEl = shell.querySelector('#gt3d-btn-groups')!;
    this.glassRoofBtnEl = shell.querySelector('#gt3d-btn-glass-roof')!;
    this.overheadTransBtnEl = shell.querySelector('#gt3d-btn-overhead-trans')!;
    this.dimsEl = shell.querySelector('#gt3d-dims')!;
    this.zoomLabelEl = shell.querySelector('#gt3d-zlabel')!;
    this.bagEl = shell.querySelector('#gt3d-bag')!;
    this.bagBtnEl = shell.querySelector('#gt3d-btn-bag')!;
    this.themeBtnEl = shell.querySelector('#gt3d-btn-theme')!;
    this.bagSearchEl = shell.querySelector('#gt3d-bag-search')!;
    this.bagSearchBadgeEl = shell.querySelector('#gt3d-bag-search-cnt')!;
    this.machineSearchEl = shell.querySelector('#gt3d-machine-search')!;
    this.machineSearchBadgeEl = shell.querySelector('#gt3d-machine-search-cnt')!;
    this.topSearchEl = shell.querySelector('#gt3d-top-search')!;
    this.machineSearchBtnEl = shell.querySelector('#gt3d-btn-machine-search')!;
    this.tipEl = shell.querySelector('#gt3d-tip')!;
    this.holoBar.className = 'gt3d-holo';
    this.holoBar.hidden = true;
    this.holoBar.innerHTML = '<strong></strong><button class="gt3d-btn" type="button" data-cancel>取消</button><button class="gt3d-btn active" type="button" data-place disabled>确认建造</button><output></output><small>点击地面选址 · 拖动平移 · Esc 取消</small>';
    this.holoBar.querySelector('[data-cancel]')!.addEventListener('click', () => this.clearHologram());
    this.holoBar.querySelector('[data-place]')!.addEventListener('click', () => this.confirmHologram());
    this.stageEl.append(this.holoBar);
    shell.querySelector('#gt3d-btn-build')!.addEventListener('click', () => this.clearHologram());
    this.workshop = new Workshop(this.bridge, this.stageEl, shell.querySelector('#gt3d-btn-build')!, {
      dim: () => this.currentDim,
      visiting: () => !!this.getMpAdapter()?.getVisitingBanner?.(),
      notify: (msg, kind) => this.toast(this.esc(msg), kind),
      front: el => {
        if (window.innerWidth <= 820) { this.setMobileSheetOpen(false); this.toggleBag(false); }
        el.style.zIndex = String(++this.winZTop);
      },
      drag: (el, e) => { this.startWindowDrag(el, e); el.style.transform = 'none'; },
      changed: id => this.afterWorkshopAction(id),
      preview: (id, options) => this.previewStructure(id, options),
    });
    this.album = new MachineAlbum(this.bridge, shell, () => this.renderer,
      (type, instance) => {
        const def = this.machineVisual(type, specForGtIdle(type));
        if (instance && (type === 'collector' || def.tileKey === 'power_reactor' || type.startsWith('rcTank_'))) {
          const device = !type.startsWith('rcTank_');
          const { id, dim, type: gtType } = instance;
          const data = computeNodeMeterData({
            id, dim, gtType, spec: specForGtIdle(gtType), entityKind: device ? 'device' : 'container',
            statusText: instance.status ?? '', customLabel: '', energy: 0, items: {},
            lastRecipe: 'active' in instance ? instance.active?.recipe ?? null : null,
            fluids: { ...('buffer' in instance ? instance.buffer : {}), ...instance.fluids },
          }, instance, this.bridge, dim);
          if (data.hasFluid) def.liquid = { level: data.fluidRatio, color: this.fluidColors.colorOf(data.overlayFluidId) };
        }
        return def;
      }, () => this.startLoop());
    shell.querySelector('#gt3d-btn-guide')!.addEventListener('click', () => {
      this.workshop.close(); this.clearHologram(); this.album.toggle();
    });
  }

  private bindEvents(): void {
    this.canvasEl.addEventListener('webglcontextlost', e => {
      this.lost=true;
      e.preventDefault();
      this.cancelGroundWarmup();
      this.renderer?.disposeGroundTextures();
      this.album.close();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    });
    this.canvasEl.addEventListener('webglcontextrestored', () => {
      this.lost=false;
      const old = this.renderer;
      if (!old || !this.hybridAtlas) return;
      // All handles belong to the lost context, including the shader and atlas.
      const restored = new Renderer(this.canvasEl, this.hybridAtlas.atlas);
      restored.center = old.center;
      restored.zoom = old.zoom;
      restored.overlay = old.overlay;
      restored.mezzanine = old.mezzanine;
      restored.overheadTranslucent = this.overheadTranslucent;
      restored.showGlassRoof = this.showGlassRoof;
      this.renderer = restored;
      this.drawerFaces.reset();
      if (this.open) {
        this.syncUITheme();
        this.rebuildFromLive(false);
        this.startLoop();
      }
    });
    window.addEventListener('pagehide', () => {
      this.cancelGroundWarmup();
      this.renderer?.disposeGroundTextures();
    });
    this.rootEl.querySelector('#gt3d-btn-close')!.addEventListener('click', () => { if (!occupied() && yieldOthers()) this.close(); });
    this.rootEl.querySelector('#gt3d-btn-sheet')?.addEventListener('click', () => {
      this.setMobileSheetOpen(!this.mobileSheetOpen);
    });
    this.verBtnEl.addEventListener('click', () => this.toggleChangelog());
    this.rootEl.querySelector('#gt3d-cl-close')!.addEventListener('click', () => this.toggleChangelog(false));
    this.changelogMaskEl.addEventListener('pointerdown', e => {
      if (e.target === this.changelogMaskEl) this.toggleChangelog(false);
    });
    this.confirmMaskEl.addEventListener('pointerdown', e => {
      if (e.target === this.confirmMaskEl) this.closeConfirmDialog();
    });
    this.bagBtnEl.addEventListener('click', () => this.toggleBag());
    this.themeBtnEl.addEventListener('click', () => this.cycleUITheme());
    this.rootEl.querySelector('#gt3d-bag-close')!.addEventListener('click', () => this.toggleBag(false));
    this.rootEl.querySelector('#gt3d-bag-qstack')!.addEventListener('click', () => this.runQuickStack());
    this.rootEl.querySelector('#gt3d-bag-sort')!.addEventListener('click', () => {
      const r = organizeLiveStorage(this.bridge, this.currentDim, 'inventory');
      if (!r.ok) this.toast(r.msg ?? '整理失败', 'err');
      else { this.syncLiveState(); this.refreshBagPanel(true); this.toast('已整理随身背包', 'ok'); }
    });
    // 点击或拖动悬浮背包标题栏：自动置顶并自由移动
    this.bagEl.addEventListener('pointerdown', () => {
      this.bagEl.style.zIndex = String(++this.winZTop);
    });
    this.rootEl.querySelector('#gt3d-bag-head')!.addEventListener('pointerdown', e => {
      const pe = e as PointerEvent;
      if ((pe.target as HTMLElement).tagName === 'BUTTON' || pe.button !== 0) return;
      this.startWindowDrag(this.bagEl, pe);
    });
    this.bindSearchField(this.bagSearchEl, q => {
      this.bridge.ui.inventoryQuery = q;
      this.lastItemQuery = q;
      this.applySyncedSearches(true);
    });
    this.mapToggleEl.addEventListener('click', () => {
      this.minimapCollapsed = !this.minimapCollapsed;
      this.mapCardEl.classList.toggle('collapsed', this.minimapCollapsed);
      this.mapToggleEl.textContent = this.minimapCollapsed ? '展开' : '收起';
      try { localStorage.setItem(MINIMAP_COLLAPSED_KEY, this.minimapCollapsed ? '1' : '0'); } catch {}
    });
    this.diagBtnEl.addEventListener('click', () => this.toggleDiag());
    this.rootEl.querySelector('#gt3d-diag-close')!.addEventListener('click', () => this.toggleDiag(false));
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-dtab]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.diagTab = btn.dataset.gt3dDtab as DiagTab;
        this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-dtab]').forEach(b => b.classList.toggle('active', b === btn));
        this.lastDiagSig = '';
        this.refreshDiagnostics(true);
      });
    });
    this.bindSearchField(this.machineSearchEl, q => {
      this.bridge.ui.factoryQuery = q;
      this.lastMachineQuery = q;
      this.applySyncedSearches(true);
      this.renderSearchDropdown(!!q.trim());
    });
    this.machineSearchEl.addEventListener('focus', () => {
      if (this.machineSearchEl.value.trim()) this.renderSearchDropdown(true);
    });
    this.machineSearchBtnEl.addEventListener('click', () => {
      this.setMobileMachineSearchOpen(!this.mobileSearchOpen, true);
    });
    this.rootEl.querySelector('#gt3d-btn-machine-search-close')!.addEventListener('click', () => {
      this.setMobileMachineSearchOpen(false);
    });
    this.rootEl.addEventListener('pointerdown', e => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('#gt3d-top-search')) {
        this.searchDropEl.classList.remove('open');
      }
      if (this.mobileSearchOpen && !target?.closest('#gt3d-top-search') &&
          !target?.closest('#gt3d-btn-machine-search')) {
        this.setMobileMachineSearchOpen(false);
      }
    });
    this.bindItemTransferEvents();
    this.showNamesBtnEl.addEventListener('click', () => {
      this.showNames = !this.showNames;
      try { localStorage.setItem(SHOW_NAMES_KEY, this.showNames ? '1' : '0'); } catch {}
      this.syncLabelButtons();
      this.updateMapLabels();
    });
    this.showIdsBtnEl.addEventListener('click', () => {
      this.showIds = !this.showIds;
      try { localStorage.setItem(SHOW_IDS_KEY, this.showIds ? '1' : '0'); } catch {}
      this.syncLabelButtons();
      this.updateMapLabels();
    });
    this.showGroupsBtnEl.addEventListener('click', () => {
      this.showGroups = !this.showGroups;
      try { localStorage.setItem(SHOW_GROUPS_KEY, this.showGroups ? '1' : '0'); } catch {}
      this.syncLabelButtons();
      this.syncGroupZones();
      this.updateMapLabels();
      this.needsRebuild = true;
    });
    this.glassRoofBtnEl.addEventListener('click', () => {
      this.showGlassRoof = !this.showGlassRoof;
      try { localStorage.setItem(GLASS_ROOF_KEY, this.showGlassRoof ? '1' : '0'); } catch {}
      if (this.renderer) this.renderer.showGlassRoof = this.showGlassRoof;
      this.syncLabelButtons();
    });
    this.overheadTransBtnEl.addEventListener('click', () => {
      this.overheadTranslucent = !this.overheadTranslucent;
      try { localStorage.setItem(OVERHEAD_TRANSLUCENT_KEY, this.overheadTranslucent ? '1' : '0'); } catch {}
      if (this.renderer) this.renderer.overheadTranslucent = this.overheadTranslucent;
      this.syncLabelButtons();
    });
    this.rootEl.querySelector('#gt3d-btn-sync')!.addEventListener('click', () => {
      this.routeCache.delete(this.currentDim);
      this.rebuildFromLive(false);
      this.toast('已从 GTIdle 实时同步', 'ok');
    });


    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-mode]').forEach(btn => {
      btn.addEventListener('click', () => this.setMode(btn.dataset.gt3dMode as ToolMode));
    });
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-wkind]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.wireKind = btn.dataset.gt3dWkind as WireKind;
        this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-wkind]').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-ov]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!this.renderer) return;
        this.renderer.overlay = btn.dataset.gt3dOv as OverlayMode;
        this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-ov]').forEach(b => b.classList.toggle('ov-active', b === btn));
        this.needsRebuild = true;
      });
    });
    this.rootEl.querySelector('#gt3d-zin')!.addEventListener('click', () => this.stepZoom(1));
    this.rootEl.querySelector('#gt3d-zout')!.addEventListener('click', () => this.stepZoom(-1));
    this.zoomLabelEl.addEventListener('click', () => this.setZoom(DEFAULT_ZOOM));

    // 画布交互
    this.canvasEl.addEventListener('pointerdown', e => this.onDown(e));
    this.canvasEl.addEventListener('dblclick', e => this.onDblClick(e));
    this.canvasEl.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointermove', e => { if (this.dragging && this.open) this.onMove(e); });
    window.addEventListener('pointerup', e => this.onUp(e));
    window.addEventListener('pointercancel', e => this.onUp(e));
    this.canvasEl.addEventListener('contextmenu', e => e.preventDefault());
    this.canvasEl.addEventListener('wheel', e => {
      if (!this.open || !this.renderer) return;
      e.preventDefault();
      // 触控板/平滑滚轮按像素连续缩放，普通鼠标滚轮每格按 ×1.15 等比缩放
      const factor = Math.abs(e.deltaY) < 40
        ? Math.pow(1.0025, -e.deltaY)
        : (e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP);
      this.setZoom(this.renderer.zoom * factor, e.clientX, e.clientY);
    }, { passive: false });

    this.minimapEl.addEventListener('pointerdown', e => {
      if (!this.renderer || !this.scene) return;
      const rect = this.minimapEl.getBoundingClientRect();
      const { x0, y0, span } = this.mapBounds();
      this.renderer.center = [
        x0 + ((e.clientX - rect.left) / rect.width) * span,
        y0 + ((e.clientY - rect.top) / rect.height) * span,
      ];
      this.renderer.updateCamera();
      this.needsRebuild = true;
    });

    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
      if (e.key === 'F9') {
        if (e.repeat || occupied() || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')) return;
        e.preventDefault();
        void this.toggle();
        return;
      }
      if (document.querySelector('[data-gt-panel].open')) return;
      if (this.album.isOpen) {
        if (e.key === 'Escape') { e.preventDefault(); this.album.close(); }
        return;
      }
      if (!this.open) return;
      if (document.querySelector('#dialog[open]')) return;
      if (this.hologram && e.key === 'Escape') { e.preventDefault(); this.clearHologram(); return; }
      if (e.key === 'Escape' && this.workshop.isOpen && !this.confirmOpen) {
        e.preventDefault(); this.workshop.close(); return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !this.confirmOpen && !this.changelogOpen) {
        if (e.key.toLowerCase() === 'g') { this.clearHologram(); this.workshop.toggleBuild(); return; }
        if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectedId && this.selectedIds.size <= 1 && !this.workshop.isOpen) {
          e.preventDefault(); this.confirmRemoval(this.selectedId); return;
        }
      }
      if (e.key === '1') this.setMode('select');
      else if (e.key === '3') this.setMode('wire');
      else if (e.key === '4') this.setMode('move');
      else if (e.key === '5' && this.getMpAdapter()) this.setMode('chunk');
      else if (e.key === 'b' || e.key === 'B') this.toggleBag();
      else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const id = this.resolveItemAtPointer();
        if (id) {
          e.preventDefault();
          this.openRecipeLookup(id, 'makes');
        }
      } else if (e.key === 'u' || e.key === 'U') {
        // 悬停在物品格/流体条/配方图标/3D机器上按 U → 查用途（与原版 NEI 一致）；指向空白处按 U → 开关夹层透视
        const id = !e.ctrlKey && !e.altKey && !e.metaKey ? this.resolveItemAtPointer() : null;
        if (id && this.bridge.selectCatalogItem) {
          e.preventDefault();
          this.openRecipeLookup(id, 'uses');
          return;
        }
        if (!this.renderer) return;
        this.renderer.mezzanine = !this.renderer.mezzanine;
        this.needsRebuild = true;
        this.toast(this.renderer.mezzanine ? '夹层透视：开（查看地下 3 层管网）' : '夹层透视：关', 'info');
      } else if (e.key === 'Escape') {
        if (this.mobileSearchOpen) {
          e.preventDefault();
          this.setMobileMachineSearchOpen(false);
        } else if (this.confirmOpen) {
          this.closeConfirmDialog();
        } else if (this.changelogOpen) {
          this.toggleChangelog(false);
        } else if (this.nodeWindows.size > 0) {
          this.closeTopWindow();
        } else if (this.diagOpen) {
          this.toggleDiag(false);
        } else if (this.movingId || this.dragMove || this.wireSourceId) {
          this.movingId = null;
          this.dragMove = null;
          this.wireSourceId = null;
          if (this.renderer) { this.renderer.movePreview = null; this.renderer.setCursor(null); }
          this.refreshInspector(true);
          this.needsRebuild = true;
        } else if (this.selectedIds.size > 0 || this.selectedId) {
          this.setSelection([]);
        } else {
          this.close();
        }
      }
    });

    window.addEventListener('resize', () => {
      if (this.mobileSearchOpen && window.innerWidth > 820) this.setMobileMachineSearchOpen(false);
      if (this.open && this.renderer) {
        this.renderer.resize();
        this.needsRebuild = true;
      }
    });
  }

  private bar!: ReturnType<typeof installBar>;
  private opening?: Promise<void>;
  private epoch=0;
  private cameraEpoch=0;
  private automatic=false;
  private activeRequest?: string;
  private recent=new Map<string,Promise<Outcome>>();
  private lost=false;

  private editing(keepGroup=false) {
    return !!(this.dragging || this.dragMove || this.marquee || this.itemDrag || this.winDrag ||
      this.hologram || this.movingId || this.wireSourceId || (!keepGroup && (this.creatingGroup || this.editingGroupId)) ||
      this.workshop.isOpen || this.rootEl.querySelector('input:focus:not([type=search]),textarea:focus,[contenteditable=true]:focus'));
  }

  private preparePanel() {
    if (unavailable(this.bridge.Game) || occupied() || this.editing()) return false;
    this.toggleBag(false);
    this.toggleDiag(false);
    this.setMobileMachineSearchOpen(false);
    this.setMobileSheetOpen(false);
    this.hideItemTooltip();
    return true;
  }

  private cancelNavigation() {
    this.cameraEpoch++;
    this.activeRequest=undefined;
    if (this.automatic) this.close();
  }

  private bindNavigation() {
    // A shell-only modal would otherwise open behind a body-mounted panel.
    this.rootEl.addEventListener('click',event=>{
      if (!(event.target as Element).closest('#gt3d-btn-guide,#gt3d-btn-ver,#gt3d-btn-build,#gt3d-btn-bag,#gt3d-btn-diag')) return;
      if (occupied() || !yieldOthers()) {
        event.preventDefault();event.stopImmediatePropagation();
      }
    },true);
    this.bar=installBar(this.rootEl,this.dockEl,()=>this.preparePanel());
    listen('native-exit',(_,e)=>{
      if (!this.open || e.defaultPrevented || !this.preparePanel()) return;
      e.preventDefault();
      this.preserveViewOnResume=true;
      this.close(true);
    });
    listen('locate-cancel',d=>{
      if (this.activeRequest===d.requestId) this.cancelNavigation();
    });
    listen('locate',(d,e)=>{
      if (e.defaultPrevented || !isRequest(d)) return;
      e.preventDefault();
      void this.route(d).then(result=>emit('locate-result',{...d,...result}));
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancelNavigation();});
    for (const type of ['pointerdown','wheel']) this.canvasEl.addEventListener(type,()=>{
      this.cameraEpoch++;
      if (!this.automatic) this.activeRequest=undefined;
    },{passive:true});
    window.addEventListener('keydown',e=>{
      if (!this.open || e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const shortcut=e.key==='F8' || (e.shiftKey && e.key.toLowerCase()==='c') || e.code==='Backquote';
      if (!shortcut || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')) return;
      if (document.querySelector('dialog[open]')) return;
      if (!this.preparePanel() || (e.code==='Backquote' && !yieldOthers())) {
        e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
  }

  // Compatibility for agents that only probe the old open-shell API.
  async focusNode(nodeId:string) {
    if (!this.open) return stop('3D 未开启');
    if (typeof nodeId!=='string' || !/^[\w.:-]{1,128}$/.test(nodeId)) return stop('无效的定位目标');
    return this.navigateHere(nodeId,'auto');
  }

  private async navigateHere(nodeId:string,intent:Request['intent'],focus:Request['focus']='select') {
    const result=await this.route({v:1,requestId:key(),nodeId,source:'3d',intent,focus});
    if (result.reason && result.status!=='cancelled') {
      const state=this.bridge.Game.state;
      message(result.reason,result.offer && (()=>{if(this.bridge.Game.state===state)void this.navigateHere(nodeId,result.offer!);}));
    }
    return result;
  }

  private route(r:Request) {
    const existing=this.recent.get(r.requestId);
    if (existing) return existing;
    const result=this.perform(r).catch(()=>{
      if (this.activeRequest===r.requestId) this.cancelNavigation();
      return stop('未能显示目标','failed');
    });
    this.recent.set(r.requestId,result);
    if (this.recent.size>32) this.recent.delete(this.recent.keys().next().value!);
    window.setTimeout(()=>{if(this.recent.get(r.requestId)===result)this.recent.delete(r.requestId);},15000);
    return result;
  }

  private async perform(r:Request):Promise<Outcome> {
    const b=this.bridge, state=b.Game.state;
    const invalid=check(b,r);
    if (invalid) return stop(invalid);
    if (occupied() || (this.open && this.editing(r.focus==='center'))) return stop('请先完成当前操作');
    const node=b.Game.node(r.nodeId)!;
    const dim=node.dim as string;
    r.dim=dim;
    r.expectedType=node.type as string;
    const explicit=r.intent==='entity' || r.intent==='board2d';
    if (explicit || (!this.open && !this.bar.enabled() && r.intent==='auto')) {
      if (this.open) this.close();
      if (state!==b.Game.state) return cancelled();
      return board(b,r);
    }
    const keep=this.open && !this.automatic;
    const initialDim=b.ui.dim;
    this.activeRequest=r.requestId;
    this.stageEl.querySelector(".gt3d-located")?.remove();
    this.cameraEpoch++;
    const current=()=>this.activeRequest===r.requestId && state===b.Game.state;
    const gate=()=>this.getMpAdapter()?.canOpen3D?.();
    const fallback=(reason:string):Outcome=>{
      if (!current()) return cancelled();
      const why=check(b,r);
      if (why || occupied() || this.editing()) return stop(why || '请先完成当前操作');
      if (keep || r.intent==='scene3d') {
        const offer=hasBoard(b,r.nodeId)?'board2d':b.focusEntity?'entity':undefined;
        return {...stop(reason),offer};
      }
      if (this.automatic) this.close();
      if (state!==b.Game.state) return cancelled();
      return board(b,r,reason);
    };
    try {
      const allowed=gate();
      if (allowed && !allowed.ok) return fallback(allowed.reason || '3D 暂不可用');
      if (!node.deployed) return fallback('目标尚未部署');
      if (!this.open) this.automatic=true;
      if (this.lost) return fallback('3D 图形上下文已丢失');
      try {await this.show();} catch {return fallback('3D 加载失败或超时');}
      if (!current()) return cancelled();
      if (initialDim!==b.ui.dim) return cancelled();
      const stale=check(b,r);
      if (stale || occupied() || this.editing(r.focus==='center')) return stop(stale || '请先完成当前操作');
      const permission=gate();
      if (permission && !permission.ok) return fallback(permission.reason || '3D 暂不可用');
      const previous=this.currentDim;
      const oldCenter=this.renderer?.center;
      const previousSelection=[...this.selectedIds];
      const cross=previous!==dim;
      if (cross) {
        const preview=buildGtIdleScene(state,dim);
        if (preview.dim!==dim || !preview.meta.has(r.nodeId)) return fallback('该维度没有对应的 3D 模型');
        this.switchToDimension(dim,r.nodeId,true);
        if (this.currentDim!==dim) return stop("目标维度不可达");
      } else if (!this.scene?.meta.has(r.nodeId) || this.lastTopologySig!==this.topologySignature()) {
        this.rebuildFromLive(false);
      }
      this.preparePanel();
      if (this.mode!=='select' && r.focus!=='center') this.setMode('select');
      const ok=this.scene?.dim===dim && await this.aim(r.nodeId,r.focus!=='center',keep && !cross,current);
      if (!current()) return cancelled();
      if (b.ui.dim!==dim) return cancelled();
      const changed=check(b,r);
      const denied=gate();
      if (!ok || changed || this.lost || (denied && !denied.ok)) {
        if (cross && keep && !unavailable(b.Game)) {
          this.switchToDimension(previous,null,true);
          if (oldCenter && this.renderer) {this.renderer.center=oldCenter;this.renderer.updateCamera();}
          this.setSelection(previousSelection,{sync2D:false});
        }
        return changed?stop(changed):fallback(denied?.reason || '3D 未能显示目标');
      }
      this.automatic=false;
      return {status:'focused',view:'3d'};
    } finally {
      if (this.activeRequest===r.requestId) {
        this.activeRequest=undefined;
        if (this.automatic) this.close();
      }
    }
  }

  private async aim(id:string,select:boolean,animate:boolean,current:()=>boolean) {
    const renderer=this.renderer, scene=this.scene;
    const n=scene?.state.nodes.find(x=>x.id===id), meta=scene?.meta.get(id);
    if (!renderer || !scene || !n || !meta || this.lost) return false;
    const epoch=++this.cameraEpoch;
    const valid=()=>current() && this.open && epoch===this.cameraEpoch && !this.lost &&
      this.scene?.dim===scene.dim && !occupied() && !unavailable(this.bridge.Game);
    if (!valid()) return false;
    const {w,d,h}=meta.spec;
    const rect=this.canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    let left=rect.left,right=rect.right;
    for (const el of document.querySelectorAll('.gtag-panel.open,.gt3d-shell.open .gt3d-win')) {
      const box=el.getBoundingClientRect();
      if (box.top>rect.top+rect.height/2 || box.bottom<rect.top+rect.height/2 || box.left>=right || box.right<=left) continue;
      if (box.left-left>right-box.right) right=box.left;
      else left=box.right;
    }
    if (right-left<60) return false;
    const x=n.x+w/2,y=n.y+d/2;
    const start=renderer.center;
    const scale=Math.min((rect.height-40)/(h*40+(w+d)*16),(right-left-32)/((w+d)*32));
    this.setZoom(Math.min(scale,Math.max(.45,renderer.zoom)));
    renderer.updateCamera();
    const p=renderer.worldToScreen(x,y,h/2);
    const [dx,dy]=renderer.screenDeltaToWorld(p.x-(left+right)/2,p.y-rect.top-rect.height/2);
    if (!Number.isFinite(dx+dy)) return false;
    const motion=(this.bridge.Game.state as {settings?:{motion?:boolean}}).settings?.motion;
    const smooth=animate && motion!==false && !matchMedia('(prefers-reduced-motion: reduce)').matches && Math.hypot(dx,dy)<28;
    const now=performance.now();
    const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    do {
      if (!valid()) return false;
      const t=smooth?1-(1-Math.min(1,(performance.now()-now)/180))**3:1;
      renderer.center=[start[0]+dx*t,start[1]+dy*t];
      renderer.updateCamera();
      this.needsRebuild=true;
      if (t===1) break;
      await frame();
    } while (true);
    if (select) this.setSelection([id],{sync2D:false});
    await frame();
    if (!valid() || !this.scene?.meta.has(id)) return false;
    const hit=renderer.worldToScreen(x,y,h/2);
    const cover=document.elementFromPoint(hit.x,hit.y);
    if (hit.x<left || hit.x>right || hit.y<rect.top || hit.y>rect.bottom || !cover ||
        !this.stageEl.contains(cover) || cover.closest('.gt3d-win,.gt3d-bag,.gt3d-diag')) return false;
    const mark=document.createElement('div');
    mark.className='gt3d-located';
    mark.setAttribute('role','status');
    mark.textContent=(meta.customLabel || this.bridge.ITEMS[meta.gtType]?.name || meta.gtType)+' · '+id+' · '+scene.dim;
    mark.style.left=(hit.x-rect.left)+'px';
    mark.style.top=(hit.y-rect.top)+'px';
    this.stageEl.querySelector('.gt3d-located')?.remove();
    this.stageEl.append(mark);
    if (!document.querySelector('[data-gt-panel].open')) {
      this.canvasEl.tabIndex=0;
      this.canvasEl.setAttribute('aria-label','3D 工厂 · '+mark.textContent);
      this.canvasEl.focus({preventScroll:true});
    }
    setTimeout(()=>mark.remove(),2100);
    return true;
  }

  async toggle(): Promise<void> {
    if (occupied() || unavailable(this.bridge.Game)) return;
    if (this.open && !yieldOthers()) return;
    if (this.open) {
      this.close();
      return;
    }
    const gate = this.getMpAdapter()?.canOpen3D?.();
    if (gate && !gate.ok) {
      const msg = gate.reason || '请先在画布上部署至少 1 台建筑以解锁 3D 工厂视图与领地';
      this.bridge.notify?.(msg);
      return;
    }
    if (!yieldOthers()) return;
    const loading=this.show();
    const epoch=this.epoch;
    try {await loading;} catch {
      if (epoch===this.epoch) {this.close();message('3D 加载失败，请重试');}
    }
  }

  private detectHostTheme(): RenderTheme {
    const raw =
      (this.bridge.Game.state as { settings?: { uiTheme?: string } }).settings?.uiTheme ||
      document.documentElement.dataset.uiTheme ||
      'classic';
    return raw === 'ae' || raw === 'endfield' ? raw : 'classic';
  }

  private syncUITheme(): void {
    const next = this.detectHostTheme();
    if (document.documentElement.dataset.uiTheme !== next) {
      document.documentElement.dataset.uiTheme = next;
    }
    // 同步主世界 MC 空岛昼夜与天气天空状态（白昼晴空 / 日出黄昏 / 午夜星空 / 雨雪阴天）
    if (this.stageEl) {
      const env = (this.bridge.Game as { environment?: (dim?: string) => { day?: boolean; time?: number; weather?: string; rainAngle?: number } }).environment?.(this.currentDim);
      const t = typeof env?.time === 'number' ? env.time : 6000;
      const phase = !env ? 'day'
        : !env.day ? 'night'
        : (t < 1200 || t > 10800) ? 'sunset'
        : 'day';
      const rawW = env?.weather;
      const weather: WeatherKind = rawW === 'rain' || rawW === 'thunder' || rawW === 'snow' ? rawW : 'clear';
      const settings = (this.bridge.Game.state as { settings?: { weatherEffects?: string } }).settings;
      const fxOff = settings?.weatherEffects === 'off';
      const activeWeather: WeatherKind = fxOff ? 'clear' : weather;
      if (this.stageEl.dataset.skyPhase !== phase) this.stageEl.dataset.skyPhase = phase;
      if (this.stageEl.dataset.skyWeather !== activeWeather) this.stageEl.dataset.skyWeather = activeWeather;
      this.renderer?.setWeather(activeWeather, typeof env?.rainAngle === 'number' ? env.rainAngle : 0);
    }
    const labels: Record<RenderTheme, string> = { classic: '经典', ae: 'AE', endfield: '终末地' };
    setText(this.themeBtnEl, `风格：${labels[next]}`);
    if (next !== this.currentTheme) {
      this.currentTheme = next;
      if (this.renderer) {
        this.renderer.setTheme(next);
        this.needsRebuild = true;
      }
    } else if (this.renderer && this.renderer.theme !== next) {
      this.renderer.setTheme(next);
      this.needsRebuild = true;
    }
  }

  private cycleUITheme(): void {
    const order: RenderTheme[] = ['classic', 'ae', 'endfield'];
    const cur = this.detectHostTheme();
    const next = order[(order.indexOf(cur) + 1) % order.length];
    const st = this.bridge.Game.state as { settings?: { uiTheme?: string } };
    this.bridge.attempt(() => {
      st.settings ??= {};
      st.settings.uiTheme = next;
      document.documentElement.dataset.uiTheme = next;
    });
    this.syncUITheme();
    const labels: Record<RenderTheme, string> = { classic: '经典深色', ae: 'AE 灰紫终端', endfield: '终末地黑白工业风' };
    this.toast(`已切换风格：${labels[next]}（已同步原版设置）`, 'ok');
  }

  private syncLabelButtons(): void {
    this.showNamesBtnEl.classList.toggle('ov-active', this.showNames);
    this.showIdsBtnEl.classList.toggle('ov-active', this.showIds);
    this.showGroupsBtnEl.classList.toggle('ov-active', this.showGroups);
    this.glassRoofBtnEl.classList.toggle('ov-active', this.showGlassRoof);
    this.glassRoofBtnEl.setAttribute('aria-pressed', String(this.showGlassRoof));
    this.overheadTransBtnEl.classList.toggle('ov-active', this.overheadTranslucent);
  }

  show(): Promise<void> {
    if (this.opening) return this.opening;
    if (this.open) return Promise.resolve();
    if (unavailable(this.bridge.Game) || this.getMpAdapter()?.canOpen3D?.().ok===false) return Promise.reject(Error('不可用'));
    const epoch=++this.epoch;
    const state=this.bridge.Game.state;
    const valid=()=>epoch===this.epoch && this.open && state===this.bridge.Game.state && !unavailable(this.bridge.Game);
    const progress=window.setTimeout(()=>{
      if (!valid()) return;
      const info=document.createElement('button');
      info.className='gt3d-btn gt3d-loading';
      info.textContent='正在打开 3D… 取消';
      info.onclick=()=>this.close();
      this.rootEl.append(info);
    },300);
    let timer:number;
    const timeout=new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error('timeout')),8000);});
    this.opening=Promise.race([this.initialize(valid),timeout]).finally(()=>{
      clearTimeout(timer);
      clearTimeout(progress);
      if (epoch===this.epoch) {
        this.rootEl.querySelector('.gt3d-loading')?.remove();
        this.opening=undefined;
      }
    });
    return this.opening;
  }

  private async initialize(valid:()=>boolean) {
    this.bar.hide();
    document.getElementById("gt-navigation-message")?.remove();
    emit('probe');
    this.bar.refresh();
    this.open = true;
    this.rootEl.classList.add('open');
    this.dockEl.style.display = 'none';

    if (!this.hybridAtlas) {
      const atlas=new HybridAtlasManager(this.bridge);
      await atlas.init();
      if (!valid()) throw Error('cancelled');
      this.hybridAtlas=atlas;
    }
    if (!this.renderer) {
      this.renderer = new Renderer(this.canvasEl, this.hybridAtlas.atlas);
    }
    this.renderer.overheadTranslucent = this.overheadTranslucent;
    this.renderer.showGlassRoof = this.showGlassRoof;
    this.renderer.resize();
    if (window.innerWidth <= 820) {
      // 手机端进入 3D 视图：默认收起小地图与底部属性抽屉，保证满屏视野
      this.minimapCollapsed = true;
      this.mapCardEl.classList.add('collapsed');
      this.mapToggleEl.textContent = '展开';
      this.setMobileSheetOpen(false);
    }
    this.isTouchCursorMode = window.matchMedia?.('(pointer: coarse)')?.matches || ('ontouchstart' in window && window.innerWidth <= 960);
    const resume = this.preserveViewOnResume;
    this.preserveViewOnResume = false;
    this.currentDim = this.bridge.ui?.dim || this.currentDim || 'overworld';
    this.syncUITheme();
    this.pullQueriesFrom2D();
    this.rebuildFromLive(!resume);
    await this.syncHostTextures();
    if (!valid()) throw Error("cancelled");
    this.startLoop();
  }

  close(preserveWindows = false): void {
    this.bar.hide();
    this.stageEl.querySelector(".gt3d-located")?.remove();
    this.rootEl.querySelector(".gt3d-loading")?.remove();
    this.epoch++;
    this.cameraEpoch++;
    this.activeRequest=undefined;
    this.automatic=false;
    this.opening=undefined;
    this.setMobileMachineSearchOpen(false);
    this.cancelGroundWarmup();
    this.album.close();
    if (this.changelogOpen) this.toggleChangelog(false);
    if (this.confirmOpen) this.closeConfirmDialog();
    if (!preserveWindows) this.closeAllNodeWindows();
    this.open = false;
    this.clearHologram();
    this.assembly = undefined;
    if (this.renderer) this.renderer.assembly = null;
    this.workshop.close();
    this.rootEl.classList.remove('open');
    this.dockEl.style.display = '';
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    // The hidden shell owns all label pools; retain their DOM references on reopen.

    this.hideItemTooltip();
    try { this.bridge.render(); } catch {}
  }

  /**
   * 响应 R（怎么造）/ U（用途）快捷键：暂时收起 3D 但保留镜头与全部已开浮窗，
   * 跳到 GTIdle 原版「制造-配方」页，查完按 F9 即可瞬回原位。
   */
  private openRecipeLookup(itemId: string, mode: 'makes' | 'uses'): void {
    if (!this.bridge.selectCatalogItem || !this.bridge.ITEMS[itemId]) return;
    this.preserveViewOnResume = true;
    this.close(true);
    this.bridge.selectCatalogItem(itemId, mode);
    this.bridge.notify?.(`已查看「${this.itemLabel(itemId)}」${mode === 'makes' ? '合成配方' : '用途'}（按 F9 返回 3D 原位）`);
  }

  /** 解析当前鼠标指针下方对应的物品/流体/机器 ID（支持背包格、窗体槽、流体条、配方图标及 3D 场景中的机器/抽屉） */
  private resolveItemAtPointer(): string | null {
    if (!this.pointerPos) return null;
    const { x, y } = this.pointerPos;
    const under = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!under) return null;

    // 1. DOM 物品格 / 配方图标
    const itemEl = under.closest('[data-gt3d-item],[data-gt3d-ritem],[data-recipe-item]') as HTMLElement | null;
    if (itemEl) {
      const id = itemEl.dataset.gt3dItem || itemEl.dataset.gt3dRitem || itemEl.dataset.recipeItem;
      if (id && this.bridge.ITEMS[id]) return id;
    }
    // 2. 流体槽
    const fluidEl = under.closest('[data-gt3d-fluid-id]') as HTMLElement | null;
    if (fluidEl) {
      const fid = fluidEl.dataset.gt3dFluidId;
      if (fid && this.bridge.ITEMS[fid]) return fid;
    }
    // 3. 直接指向 3D 画布上的建筑：抽屉有单种物品时优先查该物品，否则查建筑本身
    if (under === this.canvasEl && this.renderer && this.scene) {
      const hit = this.renderer.pickMachine(this.scene.state, x, y, m => this.resolveVisual(m));
      if (hit) {
        const nm = this.scene.meta.get(hit.id);
        if (nm) {
          if (/^oak.*Drawer/i.test(nm.gtType)) {
            const topItem = Object.entries(nm.items).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
            if (topItem && this.bridge.ITEMS[topItem]) return topItem;
          }
          if (this.bridge.ITEMS[nm.gtType]) return nm.gtType;
        }
      }
    }
    return null;
  }

  /** 直接以 GTIdle 的 Game.state.positions 为唯一数据源映射 3D 场景 */
  rebuildFromLive(recenter: boolean): void {
    const raw = this.bridge.Game.state;
    const mp = this.getMpAdapter();
    const visiting = mp?.getVisitingBanner?.() ?? null;
    const scene = buildGtIdleScene(raw, visiting ? visiting.dim : this.currentDim);
    if (visiting) {
      scene.dim = visiting.dim;
      scene.state.nodes = [];
      scene.state.wires = [];
      scene.state.chunks = ['0,0'];
      scene.meta.clear();
    } else {
      this.currentDim = scene.dim;
    }
    const effectiveDim = visiting ? visiting.dim : this.currentDim;
    const biome = resolveDimBiome(effectiveDim);
    this.stageEl.dataset.dimBiome = biome;
    this.glassRoofBtnEl.style.display = biome === 'overworld' ? '' : 'none';
    this.renderer?.setDimension(effectiveDim);
    if (mp) {
      const off = visiting ? { gx: 0, gy: 0 } : mp.getLocalOffset?.(effectiveDim);
      if (off && (off.gx !== 0 || off.gy !== 0)) {
        for (const n of scene.state.nodes) {
          n.x += off.gx;
          n.y += off.gy;
        }
        const cSet = new Set<string>();
        for (const n of scene.state.nodes) {
          const sp = scene.meta.get(n.id)?.spec ?? { w: 1, d: 1 };
          const addC = (x: number, y: number) => cSet.add(`${Math.floor(x / 16)},${Math.floor(y / 16)}`);
          addC(n.x, n.y);
          addC(n.x + sp.w - 1, n.y + sp.d - 1);
        }
        cSet.add(`${Math.floor(off.gx / 16)},${Math.floor(off.gy / 16)}`);
        scene.state.chunks = [...cSet].sort();
      }
      mp.augmentScene(scene, effectiveDim);
    }

    this.scene = scene;
    this.pathsDirty = true;
    this.lastTopologySig = this.topologySignature();
    this.computeRoutes();
    this.syncWireFlows(performance.now());
    this.refreshNodeMeters();
    this.syncGroupZones();
    this.renderDimButtons();
    if (recenter) this.centerOnChunks();
    this.applySyncedSearches(false);
    this.refreshHUD();
    this.refreshInspector(true);
    this.needsRebuild = true;
    void this.syncHostTextures();
  }

  /** 对不在内置 GT5U+MC 三面图集里的未来新机器，从宿主同源按需补图 */
  private async syncHostTextures(): Promise<void> {
    if (!this.hybridAtlas || !this.scene) return;
    const types = [...new Set(this.scene.state.nodes.map(m => m.type))];
    const changed = await this.hybridAtlas.ensureUnknownTypes(types);
    if (changed && this.renderer) {
      this.renderer.syncTexture();
      this.needsRebuild = true;
    }
  }

  private topologySignature(): string {
    const raw = this.bridge.Game.state;
    const dim = this.currentDim;
    const positions = raw.positions || {};
    const prefix = `connection:${dim}:`;
    const devPart = raw.devices
      .filter(d => d.deployed && d.dim === dim)
      .map(d => {
        const p = positions[prefix + d.id];
        return p ? `${d.id}@${p.x},${p.y}` : d.id;
      })
      .join(',');
    const contPart = raw.containers
      .filter(c => c.deployed && c.dim === dim)
      .map(c => {
        const p = positions[prefix + c.id];
        return p ? `${c.id}@${p.x},${p.y}` : c.id;
      })
      .join(',');
    const edges = raw.edges.map(e => `${e.id}:${e.from}>${e.to}`).join(',');
    const mpSig = this.getMpAdapter()?.getTopologySig(dim) ?? '';
    return `${dim}|${devPart}|${contPart}|${edges}|${mpSig}`;
  }

  /** 轻量热同步：每 250ms 从活体 Game.state 拉最新状态、进度、缓冲；仅拓扑变动时才重路由 */
  private syncLiveState(): void {
    if (!this.scene) return;
    const sig = this.topologySignature();
    if (sig !== this.lastTopologySig) {
      this.rebuildFromLive(false);
      return;
    }

    const raw = this.bridge.Game.state;
    const devMap = new Map(raw.devices.map(d => [d.id, d]));
    const contMap = new Map(raw.containers.map(c => [c.id, c]));

    for (const m of this.scene.state.nodes) {
      const nm = this.scene.meta.get(m.id);
      if (!nm) continue;
      const d = devMap.get(m.id);
      if (d) {
        m.status = machineStatus(d);
        m.progress = typeof d.progress === 'number' ? d.progress : 0;
        nm.customLabel = typeof d.label === 'string' ? d.label.trim() : '';
        nm.statusText = d.paused ? '已暂停' : (d.status || '运行/待机');
        nm.energy = d.energy ?? 0;
        nm.lastRecipe = d.active?.recipe ?? d.lastRecipe ?? null;
        nm.items = {};
        for (const [k, v] of Object.entries(d.itemBuffer?.in ?? {})) if (v > 0) nm.items[k] = v;
        for (const [k, v] of Object.entries(d.itemBuffer?.out ?? {})) if (v > 0) nm.items[k] = (nm.items[k] ?? 0) + v;
        nm.fluids = {};
        for (const [k, v] of Object.entries(d.buffer ?? {})) if (v > 0) nm.fluids[k] = v;
        for (const [k, v] of Object.entries(d.fluids ?? {})) if (v > 0) nm.fluids[k] = v;
      } else {
        const c = contMap.get(m.id);
        if (c) {
          nm.customLabel = typeof c.label === 'string' ? c.label.trim() : '';
          nm.statusText = c.status || '储物';
          nm.items = {};
          for (const [k, v] of Object.entries(c.inventory ?? {})) if (v > 0) nm.items[k] = v;
          nm.fluids = {};
          for (const [k, v] of Object.entries(c.fluids ?? {})) if (v > 0) nm.fluids[k] = v;
        }
      }
    }
    this.syncUITheme();
    this.syncWireFlows(performance.now());
    this.refreshNodeMeters();
    const gSig = getLiveBoardGroups(this.bridge, this.currentDim)
      .map(g => `${g.id}:${g.name}:${g.color}:${g.members.join(',')}`).join('|');
    if (gSig !== this.lastGroupsSig) {
      this.lastGroupsSig = gSig;
      this.syncGroupZones();
      this.needsRebuild = true;
    }
    this.pullQueriesFrom2D();
    this.refreshHUD();
    this.refreshInspector(false);
    this.refreshAllNodeWindows(false);
    if (this.bagOpen) this.refreshBagPanel(false);
  }

  /** 从 GTIdle 活体边同步真实传输流量、实际流向与流体代表色（带短暂防闪烁保持） */
  private syncWireFlows(nowMs: number): void {
    if (!this.scene) return;
    const rawEdges = new Map(this.bridge.Game.state.edges.map(e => [e.id, e]));
    const HOLD_MS = 1400;
    let activeChanged = false;
    for (const w of this.scene.state.wires) {
      const re = rawEdges.get(w.id);
      const prevActive = (w.flow ?? 0) > 1e-4;
      const prevRev = !!w.reverse;
      const instantFlow = re && typeof re.flow === 'number' && Number.isFinite(re.flow) ? re.flow : 0;
      const instantRev = !!(re && (re.reverse || (typeof re.signedCurrent === 'number' && re.signedCurrent < 0)));
      if (instantFlow > 1e-4) {
        w.flow = instantFlow;
        w.reverse = instantRev;
        this.wireFlowHold.set(w.id, { flow: instantFlow, reverse: instantRev, until: nowMs + HOLD_MS });
      } else {
        const held = this.wireFlowHold.get(w.id);
        if (held && held.until > nowMs) {
          w.flow = held.flow;
          w.reverse = held.reverse;
        } else {
          w.flow = 0;
          w.reverse = false;
          this.wireFlowHold.delete(w.id);
        }
      }
      if (w.medium === 'fluid' && re?.fluid) {
        const base = this.fluidColors.colorOf(re.fluid);
        // 稍微提亮流体脉冲箭头，让深色流体（如原油/蓝水）在深色管壁上清晰可读
        w.flowColor = [
          Math.min(1, base[0] * 0.72 + 0.34),
          Math.min(1, base[1] * 0.72 + 0.34),
          Math.min(1, base[2] * 0.72 + 0.34),
        ];
      }
      const nextActive = (w.flow ?? 0) > 1e-4;
      if (nextActive !== prevActive || !!w.reverse !== prevRev) activeChanged = true;
    }
    if (activeChanged) this.needsRebuild = true;
  }

  /** 刷新当前维度全部节点的顶条数据（进度 / 电量 / 储量 / 液位） */
  private refreshNodeMeters(): void {
    if (!this.scene) return;
    const raw = this.bridge.Game.state;
    const devMap = new Map(raw.devices.map(d => [d.id, d]));
    const contMap = new Map(raw.containers.map(c => [c.id, c]));
    this.nodeMeters.clear();
    for (const m of this.scene.state.nodes) {
      const nm = this.scene.meta.get(m.id);
      if (!nm) continue;
      const rawEntity = nm.entityKind === 'device' ? devMap.get(m.id) : contMap.get(m.id);
      if (nm.gtType === 'smeltery') {
        const d = devMap.get(m.id);
        nm.smelteryColor = d?.deployed && d.type === 'smeltery' && d.dim === nm.dim
          ? smelteryTopColor(d.casting) : undefined;
      }
      this.nodeMeters.set(m.id, computeNodeMeterData(nm, rawEntity, this.bridge, this.currentDim));
    }
  }

  private machineVisual(type: string, sp: ReturnType<typeof specForGtIdle>): RenderVisual {
    return {
      w: sp.w, d: sp.d, h: sp.h, tier: sp.tier, gauges: sp.gauges,
      tileKey: sp.modelKey ?? this.hybridAtlas?.tileKeyFor(type, sp.tileKey) ?? sp.tileKey,
      textureKey: sp.tileKey, multiblock: sp.multiblock, coilKey: sp.coilKey,
    };
  }

  private resolveVisual(m: SceneNode): RenderVisual | null {
    if (!this.scene) return null;
    const nm = this.scene.meta.get(m.id);
    if (!nm) return null;
    const sp = nm.spec;
    const visual = this.machineVisual(nm.gtType, sp);
    const { tileKey } = visual;
    const overlay = this.renderer?.overlay ?? 'normal';
    const meterData = this.nodeMeters.get(m.id);
    const topMeter = resolveTopMeter(
      meterData,
      m.status,
      overlay,
      fid => this.fluidColors.colorOf(fid),
    );
    return {
      ...visual,
      smelteryColor: nm.smelteryColor,
      inspection: this.inspection?.id === m.id && this.selectedId === m.id ? this.inspection : undefined,
      emittingSteam: /产汽/.test(nm.statusText),
      residualHeat: /余热/.test(nm.statusText),
      liquid: (nm.gtType === 'collector' || tileKey === 'power_reactor' || tileKey.startsWith('rcTank_')) && meterData?.hasFluid ? {
        level: meterData.fluidRatio, color: this.fluidColors.colorOf(meterData.overlayFluidId),
      } : undefined,
      isPowerNode: Boolean(meterData?.hasEnergy || meterData?.primaryKind === 'energy' || sp.category === 'generator'),
      isFluidNode: Boolean(meterData?.hasFluid || /tank|boiler|turbine|pump|collector|fluid/i.test(nm.gtType)),
      isChest: Boolean(meterData?.hasItem || sp.category === 'container'),
      frontDecalUV: /^oak.*Drawer/i.test(nm.gtType) ? this.drawerFaces.uvFor(m.id) : null,
      topMeter,
    };
  }

  private computeRoutes(): void {
    if (!this.scene || !this.pathsDirty) return;
    const sc = this.scene;
    const cached = this.routeCache.get(sc.dim);
    if (cached && cached.sig === this.lastTopologySig) {
      this.paths = cached.paths;
      this.routeMetrics = cached.metrics;
      this.routeMs = 0;
      this.pathsDirty = false;
      return;
    }
    const t0 = performance.now();
    const res = computePaths3D(sc.state, m => {
      const sp = sc.meta.get(m.id)?.spec;
      return { w: sp?.w ?? 1, d: sp?.d ?? 1, h: sp?.h ?? 1 };
    });
    this.paths = res.paths;
    this.routeMetrics = res.metrics;
    this.routeMs = +(performance.now() - t0).toFixed(1);
    this.routeCache.set(sc.dim, { sig: this.lastTopologySig, paths: res.paths, metrics: res.metrics, ms: this.routeMs });
    this.pathsDirty = false;
  }

  private cancelGroundWarmup(): void {
    if (this.groundIdle !== undefined) window.cancelIdleCallback(this.groundIdle);
    this.groundIdle = undefined;
  }

  // Only prepare the alternate ground after the first 3D frame. Never wake
  // the 2D page or force a bake on a busy frame with an idle timeout.
  private scheduleGroundWarmup(): void {
    if (!window.requestIdleCallback || !this.renderer || !this.scene) return;
    const renderer = this.renderer;
    const target = renderer.dimBiome === 'overworld' ? 'garden' : 'overworld';
    if (!this.scene.dims.some(d => resolveDimBiome(d.id) === target)) return;
    this.cancelGroundWarmup();
    let attempts = 12;
    const prepare = (deadline: IdleDeadline) => {
      this.groundIdle = undefined;
      if (!this.open || document.hidden || this.album.isOpen || renderer !== this.renderer ||
          renderer.dimBiome === target) return;
      if (deadline.timeRemaining() >= 6) renderer.warmGround(target);
      else if (--attempts > 0) this.groundIdle = window.requestIdleCallback(prepare);
    };
    this.groundIdle = window.requestIdleCallback(prepare);
  }

  private startLoop(): void {
    if (this.raf) return;
    let firstFrame = true;
    const tick = (now: number) => {
      if (!this.open || this.album.isOpen) { this.raf = 0; return; }
      this.raf = requestAnimationFrame(tick);

      if (now - this.lastSync > 250) {
        if (racing(this.bridge.Game)) {this.close();return;}
        this.lastSync = now;
        this.syncLiveState();
        this.workshop.refresh(now);
        if (this.hologram) this.refreshHologram();
      }
      if (this.renderer && this.scene) {
        if (this.assembly) {
          const { id, height, start } = this.assembly;
          const layers = assembledLayers(now - start, height);
          if (layers !== this.renderer.assembly?.layers) {
            this.renderer.assembly = layers < height ? { id, layers } : null;
            if (layers >= height) this.assembly = undefined;
            this.needsRebuild = true;
          }
        }
        if (this.fluidColors.dirty) {
          this.fluidColors.dirty = false;
          this.needsRebuild = true;
        }
        if (this.drawerFaces.syncScene(this.scene)) {
          this.renderer.syncDecalTexture(this.drawerFaces.canvas);
          this.drawerFaces.dirty = false;
          this.needsRebuild = true;
        }
        if (this.needsRebuild || now - this.lastBuild > 200) {
          this.computeRoutes();
          this.renderer.selectedId = this.movingId ?? this.wireSourceId ?? this.selectedId;
          this.renderer.selectedIds = new Set(this.selectedIds);
          let ghost = this.ghost;
          if (this.inspection && !this.movingId) {
            const target = this.scene.state.nodes.find(n => n.id === this.inspection?.id);
            if (target) {
              ghost = new Set(this.ghost);
              const spec = this.scene.meta.get(target.id)!.spec;
              const blockers = this.renderer.occluders(this.scene.state, target.x + Math.floor(spec.w / 2), target.y + Math.floor(spec.d / 2), m => this.resolveVisual(m));
              for (const id of blockers) ghost.add(id);
              ghost.delete(target.id);
            }
          }
          this.renderer.buildScene(this.scene.state, this.paths, ghost, m => this.resolveVisual(m));
          this.lastBuild = now;
          this.needsRebuild = false;
        }
        // 独立 60fps 轻量化流向箭头层：每帧丝滑更新，不重传主建筑/管柱网格
        this.renderer.updateFlowPulses(now * 0.001);
        // 独立 60fps 3D 天气粒子层（雨丝 / 地面水花 / 雪花）
        this.renderer.updateWeather(now * 0.001);
        this.renderer.render();
        if (firstFrame) {
          firstFrame = false;
          this.scheduleGroundWarmup();
        }
        this.updateMapLabels();
        if (!this.minimapCollapsed) this.drawMinimap();
        // 移动触屏设备无鼠标指针：定时上报当前 3D 视野中心点，让队友看到你正在看哪里
        if (this.isTouchCursorMode && now - this.lastMpCursorSent > 1800) {
          const mp = this.getMpAdapter();
          if (mp?.onPointerWorld) {
            this.lastMpCursorSent = now;
            mp.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, 'viewport');
          }
        }
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private setMode(m: ToolMode): void {
    this.clearHologram();
    this.mode = m;
    if (m !== 'move') {
      this.movingId = null;
      this.dragMove = null;
      if (this.renderer) this.renderer.movePreview = null;
    }
    if (m !== 'wire') this.wireSourceId = null;
    this.renderer?.setCursor(null);
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.gt3dMode === m);
    });
    const wk = this.rootEl.querySelector('#gt3d-wire-kinds') as HTMLElement;
    wk.style.display = m === 'wire' ? 'flex' : 'none';
    const labels: Record<ToolMode, string> = {
      select: '选择模式（点选/框选机器；拖拽已选中的机器或整组可直接移动）',
      move: '移动模式（按住机器拖拽；已多选/选编组时支持整组同步拖拽 · 右键/Esc 取消）',
      wire: '连线模式（点出口机器 → 点入口机器，调用原版 Game.connect）',
      chunk: '区块模式（点击己方区块单选 / Shift+点击多选；点击栅栏「+」建造新区块；右侧移除或批量移动区块）',
    };
    this.badgeEl.textContent = labels[m];
    if (m === 'chunk') {
      this.selectedId = null;
      this.selectedIds.clear();
      if (window.innerWidth <= 820) this.setMobileSheetOpen(true);
    }
    this.getMpAdapter()?.onModeChange?.(m);
    this.syncGroupZones();
    this.refreshInspector(true);
    this.needsRebuild = true;
  }

  /** 控制移动端底部属性抽屉开关（桌面端忽略，始终固定右侧） */
  private setMobileSheetOpen(open: boolean): void {
    this.mobileSheetOpen = open;
    this.inspectorEl?.classList.toggle('mob-open', open);
    this.rootEl?.querySelector('#gt3d-btn-sheet')?.classList.toggle('active', open);
  }

  /** 在移动端抽屉顶部注入统一的「收起 ×」关闭条，确保任何面板内容（含访客参观/机器详情/区块面板）随时可一键关闭 */
  private ensureMobileSheetHandle(): void {
    if (window.innerWidth > 820 || !this.inspectorEl) return;
    if (this.inspectorEl.querySelector('.gt3d-mob-sheet-bar')) return;
    const bar = document.createElement('div');
    bar.className = 'gt3d-mob-sheet-bar';
    bar.innerHTML = `<span class="gt3d-mob-pill"></span><button type="button" class="gt3d-btn" id="gt3d-mob-sheet-close" style="padding:2px 9px;font-size:11px">收起 ×</button>`;
    bar.querySelector('#gt3d-mob-sheet-close')?.addEventListener('click', () => this.setMobileSheetOpen(false));
    this.inspectorEl.insertBefore(bar, this.inspectorEl.firstChild);
  }

  /** 统一更新选中集（支持单选 / 多选 / 清空，并同步原版 2D BoardTools.select 与地板分区高亮） */
  private setSelection(ids: string[], opts?: { sync2D?: boolean }): void {
    const valid = new Set(this.scene?.state.nodes.map(n => n.id) ?? []);
    const clean = [...new Set(ids)].filter(id => valid.has(id));
    this.selectedIds = new Set(clean);
    this.selectedId = clean.length === 1 ? clean[0] : (clean[0] ?? null);
    if (clean.length < 2) {
      this.creatingGroup = false;
      this.editingGroupId = null;
    }
    if (opts?.sync2D !== false) {
      try { this.bridge.BoardTools?.select?.(clean); } catch {}
    }
    // 选中变化时立刻广播一次 awareness（无需等鼠标移动，队友能瞬间看到你选了哪台机器！）
    const mp = this.getMpAdapter();
    if (mp?.onPointerWorld && this.open && this.renderer) {
      const selNode = this.selectedId ? this.scene?.state.nodes.find(n => n.id === this.selectedId) : null;
      const kind: 'pointer' | 'viewport' = this.isTouchCursorMode ? 'viewport' : 'pointer';
      const wx = kind === 'viewport' ? this.renderer.center[0] : (selNode ? selNode.x + 0.5 : this.renderer.center[0]);
      const wy = kind === 'viewport' ? this.renderer.center[1] : (selNode ? selNode.y + 0.5 : this.renderer.center[1]);
      mp.onPointerWorld(this.scene?.dim || this.currentDim, wx, wy, this.selectedId, kind);
    }
    this.syncGroupZones();
    this.refreshInspector(true);
    this.needsRebuild = true;
  }

  /** 同步当前维度 GTIdle boardGroups 到 3D 地板工业分区框（支持实时跟随整组拖拽虚影） */
  private syncGroupZones(): void {
    if (!this.scene) {
      this.groupBounds = [];
      if (this.renderer) this.renderer.zones = [];
      return;
    }
    const effectiveDim = this.scene.dim;
    const visiting = this.getMpAdapter()?.getVisitingBanner?.() ?? null;
    const groups = visiting ? [] : getLiveBoardGroups(this.bridge, effectiveDim);
    const previewMap = new Map<string, { x: number; y: number }>();
    const mp = this.renderer?.movePreview;
    if (mp) {
      if (mp.nodes?.length) {
        for (const n of mp.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
      } else {
        previewMap.set(mp.id, { x: mp.x, y: mp.y });
      }
    }
    this.groupBounds = computeGroupBounds3D(this.scene, groups, previewMap.size ? previewMap : undefined);
    if (this.renderer) {
      const selSet = new Set(this.selectedIds);
      if (this.selectedId) selSet.add(this.selectedId);
      const baseZones = this.showGroups ? buildFloorZones(this.groupBounds, selSet) : [];
      const mpZones = this.getMpAdapter()?.getFloorZones?.(effectiveDim) ?? [];
      this.renderer.zones = [...mpZones, ...baseZones];
      this.renderer.chunkOwners = this.getMpAdapter()?.getClaimedChunkOwners?.(effectiveDim) ?? null;
      this.renderer.worldAnchors = this.getMpAdapter()?.getWorldAnchors?.(effectiveDim) ?? [];
    }
  }

  /** 将镜头居中适配到指定编组并选中整组 */
  private flyToGroup(groupId: string): void {
    if (!this.scene || !this.renderer) return;
    this.syncGroupZones();
    const gb = this.groupBounds.find(b => b.group.id === groupId);
    if (!gb) return;
    this.setSelection(gb.memberIds);
    this.renderer.center = [(gb.x0 + gb.x1) * 0.5, (gb.y0 + gb.y1) * 0.5];
    const span = Math.max(gb.x1 - gb.x0, gb.y1 - gb.y0, 4);
    const targetZoom = Math.max(0.35, Math.min(1.0, 9.5 / span));
    this.setZoom(targetZoom);
    this.renderer.updateCamera();
    this.needsRebuild = true;
  }

  private setZoom(nextZoom: number, anchorX?: number, anchorY?: number): void {
    if (!this.renderer) return;
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    if (Math.abs(clamped - this.renderer.zoom) < 1e-4) return;
    const before = anchorX !== undefined && anchorY !== undefined
      ? this.renderer.pickWorld(anchorX, anchorY)
      : null;
    this.renderer.zoom = clamped;
    this.renderer.resize();
    this.renderer.updateCamera();
    if (before && anchorX !== undefined && anchorY !== undefined) {
      const after = this.renderer.pickWorld(anchorX, anchorY);
      if (after) {
        this.renderer.center[0] += before[0] - after[0];
        this.renderer.center[1] += before[1] - after[1];
        this.renderer.updateCamera();
      }
    }
    this.zoomLabelEl.textContent = `${Math.round(clamped * 100)}%`;
    this.needsRebuild = true;
  }

  private stepZoom(dir: number): void {
    if (!this.renderer) return;
    const factor = dir > 0 ? BTN_STEP : 1 / BTN_STEP;
    this.setZoom(this.renderer.zoom * factor);
  }

  private centerOnChunks(): void {
    if (!this.renderer || !this.scene) return;
    let sx = 0, sy = 0, n = 0;
    for (const m of this.scene.state.nodes) {
      const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
      sx += m.x + sp.w / 2;
      sy += m.y + sp.d / 2;
      n++;
    }
    if (n > 0) this.renderer.center = [sx / n, sy / n];
    this.renderer.zoom = DEFAULT_ZOOM;
    this.zoomLabelEl.textContent = `${Math.round(DEFAULT_ZOOM * 100)}%`;
    this.renderer.resize();
    this.renderer.updateCamera();
  }

  private clearMoveState(): void {
    this.movingId = null;
    this.dragMove = null;
    if (this.renderer) {
      this.renderer.movePreview = null;
      this.renderer.setCursor(null);
    }
    this.syncGroupZones();
  }

  private commitMove(id: string, nx: number, ny: number): boolean {
    if (!this.scene) return false;
    const mp = this.getMpAdapter();
    if (mp?.isRemoteNode(id)) {
      if (!mp.canEditRemoteNode?.(id, this.scene.dim) || !mp.editRemoteNode) {
        this.clearMoveState();
        this.toast('你没有该区块的「编辑」权限，无法移动此建筑', 'err');
        return false;
      }
      const res = mp.editRemoteNode({ nodeId: id, dim: this.scene.dim, op: 'move', gx: nx, gy: ny });
      this.clearMoveState();
      if (!res.ok) { this.toast(res.msg ?? '协同移动失败', 'err'); return false; }
      this.toast(res.msg ?? `已协同移动建筑至 (${nx}, ${ny})`, 'ok');
      this.needsRebuild = true;
      return true;
    }
    const off = this.getMpAdapter()?.getLocalOffset?.(this.scene.dim) ?? { gx: 0, gy: 0 };
    const localNx = nx - off.gx;
    const localNy = ny - off.gy;
    const m = this.scene.state.nodes.find(x => x.id === id);
    if (m && m.x === nx && m.y === ny) {
      this.clearMoveState();
      this.refreshInspector(true);
      this.needsRebuild = true;
      return true;
    }
    const res = liveMoveNode(this.bridge, this.scene.dim, id, localNx, localNy);
    if (!res.ok) {
      this.toast(res.msg ?? '此处不可放置', 'err');
      return false;
    }
    this.clearMoveState();
    this.rebuildFromLive(false);
    this.toast(`已移至 (${nx}, ${ny}) 并同步写回 2D (${res.px}, ${res.py}) · 3D 路由 ${this.routeMs}ms`, 'ok');
    return true;
  }

  private onDown(e: PointerEvent): void {
    if (!this.renderer || !this.scene) return;
    this.isTouchCursorMode = e.pointerType === 'touch';
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()];
      this.pinchState = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
        zoom: this.renderer.zoom,
        midX: (pts[0].x + pts[1].x) * 0.5,
        midY: (pts[0].y + pts[1].y) * 0.5,
      };
      this.dragging = false;
      this.dragMove = null;
      this.moved = true;
      return;
    }
    if (e.pointerType === 'touch') e.preventDefault();
    try { this.canvasEl.setPointerCapture(e.pointerId); } catch {}
    this.dragging = true;
    this.moved = false;
    this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };
    if (this.hologram) {
      if (e.button === 2) { this.clearHologram(); this.dragging = false; }
      return;
    }

    if (e.button === 2) {
      this.clearMoveState();
      this.wireSourceId = null;
      this.marquee = null;
      this.marqueeEl.classList.remove('open');
      this.refreshInspector(true);
      this.needsRebuild = true;
      return;
    }

    // 在「选择模式」或「区块模式」下按住 Shift + 左键拖拽：俯视世界坐标矩形（等距平行四边形）框选多台机器或多块区块
    if (e.button === 0 && (this.mode === 'select' || this.mode === 'chunk') && e.shiftKey) {
      const wp = this.renderer.pickWorld(e.clientX, e.clientY) ?? [this.renderer.center[0], this.renderer.center[1]];
      this.marquee = {
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        startWx: wp[0],
        startWy: wp[1],
        curWx: wp[0],
        curWy: wp[1],
        mode: this.mode,
        additive: true,
        active: false,
      };
      return;
    }

    // 在「移动模式」下点中任意己方机器，或在「选择模式」下点中【已选中】的单台/多选机器 → 直接按住拖拽移动！
    // 点中未选中的机器或空白处则照常平移视角 / 单击选中
    if (e.button === 0 && !this.movingId && (this.mode === 'move' || this.mode === 'select')) {
      const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
      const isAlreadySelected = !!hit && (this.selectedId === hit.id || this.selectedIds.has(hit.id));
      const mp = this.getMpAdapter();
      const canEditHit = !!hit && (!mp?.isRemoteNode(hit.id) || !!mp.canEditRemoteNode?.(hit.id, this.scene.dim));
      const canDirectDrag = !!hit && canEditHit && (this.mode === 'move' || isAlreadySelected);
      if (canDirectDrag && hit) {
        const cell = this.renderer.pickCell(e.clientX, e.clientY);
        const grabDx = cell ? cell.x - hit.x : 0;
        const grabDy = cell ? cell.y - hit.y : 0;
        const isGroupDrag = this.selectedIds.size >= 2 && this.selectedIds.has(hit.id);
        const groupIds = isGroupDrag ? [...this.selectedIds].filter(gid => !mp?.isRemoteNode(gid)) : [hit.id];
        const origins = new Map<string, { x: number; y: number }>();
        for (const gid of groupIds) {
          const gn = this.scene.state.nodes.find(n => n.id === gid);
          if (gn) origins.set(gid, { x: gn.x, y: gn.y });
        }
        this.dragMove = {
          id: hit.id,
          groupIds,
          origins,
          grabDx,
          grabDy,
          startX: hit.x,
          startY: hit.y,
          curX: hit.x,
          curY: hit.y,
          ok: true,
          active: false,
        };
        if (!isGroupDrag) {
          this.setSelection([hit.id]);
        } else {
          this.selectedId = hit.id;
        }
        this.refreshInspector(true);
        this.needsRebuild = true;
      }
    }
  }

  private onMove(e: PointerEvent): void {
    if (!this.renderer || !this.scene) return;
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.pinchState && this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const nextZoom = this.pinchState.zoom * (dist / this.pinchState.dist);
      this.setZoom(nextZoom, midX, midY);
      return;
    }

    // 0) Shift + 左键等距平行四边形框选（对应俯视角的正交世界坐标矩形）
    if (this.dragging && this.marquee && (e.buttons & 1)) {
      const mq = this.marquee;
      mq.curX = e.clientX;
      mq.curY = e.clientY;
      const wp = this.renderer.pickWorld(e.clientX, e.clientY);
      if (wp) {
        mq.curWx = wp[0];
        mq.curWy = wp[1];
      }
      if (!mq.active && Math.hypot(mq.curX - mq.startX, mq.curY - mq.startY) > 6) {
        mq.active = true;
        this.moved = true;
      }
      if (mq.active) {
        const sr = this.stageEl.getBoundingClientRect();
        let x0 = Math.min(mq.startWx, mq.curWx);
        let x1 = Math.max(mq.startWx, mq.curWx);
        let y0 = Math.min(mq.startWy, mq.curWy);
        let y1 = Math.max(mq.startWy, mq.curWy);
        // 区块模式下自动吸附到 16×16 区块网格，所见即所选！
        if (mq.mode === 'chunk') {
          x0 = Math.floor(x0 / 16) * 16;
          x1 = (Math.floor(x1 / 16) + 1) * 16;
          y0 = Math.floor(y0 / 16) * 16;
          y1 = (Math.floor(y1 / 16) + 1) * 16;
        }
        const corners = [
          this.renderer.worldToScreen(x0, y0, 0.08),
          this.renderer.worldToScreen(x1, y0, 0.08),
          this.renderer.worldToScreen(x1, y1, 0.08),
          this.renderer.worldToScreen(x0, y1, 0.08),
        ];
        const pts = corners.map(p => `${(p.x - sr.left).toFixed(1)},${(p.y - sr.top).toFixed(1)}`).join(' ');
        this.marqueePolyEl.setAttribute('points', pts);
        this.marqueeEl.classList.toggle('chunk-mode', mq.mode === 'chunk');
        this.marqueeEl.classList.add('open');
      }
      return;
    }

    // 1) 按住机器直接拖拽：实时更新 3D 虚影位置 + 简化正交连线预览（零 A* 延迟，满帧跟手）
    if (this.dragging && this.dragMove && (e.buttons & 1)) {
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (!this.dragMove.active && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        this.dragMove.active = true;
        this.moved = true;
      }
      if (this.dragMove.active) {
        const cell = this.renderer.pickCell(e.clientX, e.clientY);
        if (cell) {
          const dm = this.dragMove;
          const sp = this.scene.meta.get(dm.id)?.spec ?? { w: 1, d: 1 };
          const nx = cell.x - dm.grabDx;
          const ny = cell.y - dm.grabDy;
          if (nx !== dm.curX || ny !== dm.curY || !this.renderer.movePreview) {
            const dgx = nx - dm.startX;
            const dgy = ny - dm.startY;
            const isGroup = dm.groupIds.length >= 2;
            const ok = (dgx === 0 && dgy === 0)
              ? true
              : isGroup
                ? this.canMoveGroupBy(dm.groupIds, dm.origins, dgx, dgy)
                : this.canMoveTo(dm.id, nx, ny, sp.w, sp.d);
            dm.curX = nx;
            dm.curY = ny;
            dm.ok = ok;
            const previewNodes = isGroup
              ? dm.groupIds.map(gid => {
                  const orig = dm.origins.get(gid)!;
                  return { id: gid, x: orig.x + dgx, y: orig.y + dgy };
                })
              : undefined;
            this.renderer.movePreview = { id: dm.id, x: nx, y: ny, ok, nodes: previewNodes };
            this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
            this.syncGroupZones();
            this.needsRebuild = true;
          }
        }
        // 拖拽机器期间同步广播最新鼠标世界坐标，避免队友看到你的光标定在原地
        const mpDrag = this.getMpAdapter();
        const nowD = performance.now();
        if (mpDrag?.onPointerWorld && nowD - this.lastMpCursorSent > 45) {
          const wp = this.renderer.pickWorld(e.clientX, e.clientY);
          if (wp) {
            this.lastMpCursorSent = nowD;
            mpDrag.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, this.isTouchCursorMode ? 'viewport' : 'pointer');
          }
        }
        return;
      }
    }

    // 2) 普通平移视角
    if (this.dragging && !this.dragMove) {
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.moved = true;
      if (this.moved && (e.pointerType === 'touch' || (e.buttons & 1) || (e.buttons & 4))) {
        if (e.pointerType === 'touch') e.preventDefault();
        const [wdx, wdy] = this.renderer.screenDeltaToWorld(dx, dy);
        this.renderer.center = [this.dragStart.cx - wdx, this.dragStart.cy - wdy];
        this.renderer.updateCamera();
        // 镜头平移不改变任何建筑/管线网格，直接零开销重绘（无需每帧重建全场景 VBO！）
        this.renderer.render();
        this.updateMapLabels();
        const mpPan = this.getMpAdapter();
        const now = performance.now();
        if (mpPan?.onPointerWorld && now - this.lastMpCursorSent > 50) {
          if (e.pointerType === 'touch') {
            this.lastMpCursorSent = now;
            mpPan.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, 'viewport');
          } else {
            const wp = this.renderer.pickWorld(e.clientX, e.clientY);
            if (wp) {
              this.lastMpCursorSent = now;
              mpPan.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, 'pointer');
            }
          }
        }
        return;
      }
    }

    // 3) 悬停光标与「单击抓起」移动模式的实时 3D 虚影 + 连线预览
    if (this.hologram) return;
    const cell = this.renderer.pickCell(e.clientX, e.clientY);
    const mp = this.getMpAdapter();
    if (mp?.onPointerWorld && this.open) {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') this.isTouchCursorMode = false;
      const now = performance.now();
      if (now - this.lastMpCursorSent > 45) {
        if (this.isTouchCursorMode) {
          this.lastMpCursorSent = now;
          mp.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, 'viewport');
        } else {
          const wp = this.renderer.pickWorld(e.clientX, e.clientY);
          if (wp) {
            this.lastMpCursorSent = now;
            mp.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, 'pointer');
          }
        }
      }
    }
    const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
    this.hoverCell = cell;
    if (!cell || !changed) return;
    this.updateCursor();
    if (this.mode !== 'select') this.needsRebuild = true;
  }

  private onUp(e: PointerEvent): void {
    this.activePointers.delete(e.pointerId);
    if (this.pinchState) {
      if (this.activePointers.size < 2) {
        this.pinchState = null;
        this.dragging = false;
      }
      return;
    }
    if (e.type === 'pointercancel') {
      this.dragging = false;
      this.dragMove = null;
      this.marquee = null;
      this.marqueeEl.classList.remove('open');
      return;
    }
    if (!this.dragging) return;
    this.dragging = false;

    // 释放等距平行四边形框选（按俯视世界坐标矩形命中机器或区块）
    if (this.marquee) {
      const mq = this.marquee;
      this.marquee = null;
      this.marqueeEl.classList.remove('open');
      this.marqueePolyEl.setAttribute('points', '');
      if (mq.active && e.button === 0 && this.open && this.renderer && this.scene) {
        const wxMin = Math.min(mq.startWx, mq.curWx);
        const wxMax = Math.max(mq.startWx, mq.curWx);
        const wyMin = Math.min(mq.startWy, mq.curWy);
        const wyMax = Math.max(mq.startWy, mq.curWy);
        if (mq.mode === 'chunk') {
          const mp = this.getMpAdapter();
          const count = mp?.onChunkModeMarquee?.(this.scene.dim, wxMin, wyMin, wxMax, wyMax, true) ?? 0;
          this.syncGroupZones();
          this.refreshInspector(true);
          this.needsRebuild = true;
          if (count > 0) this.toast(`已框选 ${count} 个己方区块`, 'info');
          return;
        }
        const hitIds: string[] = [];
        for (const m of this.scene.state.nodes) {
          const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
          const mx0 = m.x, mx1 = m.x + sp.w;
          const my0 = m.y, my1 = m.y + sp.d;
          // 俯视世界坐标矩形相交检测（机器占地与框选平行四边形有重叠即命中）
          if (mx1 >= wxMin && mx0 <= wxMax && my1 >= wyMin && my0 <= wyMax) hitIds.push(m.id);
        }
        const next = e.shiftKey ? [...this.selectedIds, ...hitIds] : hitIds;
        this.setSelection(next);
        if (hitIds.length) this.toast(`已框选 ${this.selectedIds.size} 台建筑`, 'info');
        return;
      }
      // 未拖动成框 → 作为 Shift+单击处理
      if (e.button === 0 && this.open) {
        this.handleClick(e.clientX, e.clientY, true);
      }
      return;
    }

    // 释放正在拖拽的机器 → 校验并写回 GTIdle 2D 坐标，完成后触发完整 3D 体素 A* 布线
    if (this.dragMove) {
      const dm = this.dragMove;
      this.dragMove = null;
      if (dm.active && e.button === 0 && this.open) {
        if (!dm.ok) {
          this.clearMoveState();
          this.toast('目标位置在 2D 画布上被占用或超出边界，已回弹原位', 'err');
          this.needsRebuild = true;
        } else {
          if (dm.groupIds.length >= 2) {
            this.commitGroupMove(dm.groupIds, dm.curX - dm.startX, dm.curY - dm.startY);
          } else {
            this.commitMove(dm.id, dm.curX, dm.curY);
          }
        }
        return;
      }
      // 未发生拖拽（短按单击）：走下方单击逻辑（支持单击抓起 → 再单击放下）
    }

    if (this.moved || e.button !== 0 || !this.open) return;
    this.handleClick(e.clientX, e.clientY, e.shiftKey);
  }

  private canMoveGroupBy(
    ids: string[],
    origins: Map<string, { x: number; y: number }>,
    dgx: number,
    dgy: number,
  ): boolean {
    if (!this.scene) return false;
    const idSet = new Set(ids);
    // 1) 校验 3D 格不与组外建筑重叠
    for (const id of ids) {
      const orig = origins.get(id);
      if (!orig) return false;
      const sp = this.scene.meta.get(id)?.spec ?? { w: 1, d: 1 };
      const nx = orig.x + dgx;
      const ny = orig.y + dgy;
      for (const o of this.scene.state.nodes) {
        if (idSet.has(o.id)) continue;
        const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
        if (nx < o.x + ov.w && nx + sp.w > o.x && ny < o.y + ov.d && ny + sp.d > o.y) return false;
      }
    }
    // 2) 校验原版 2D 碰撞与 boardBounds 边界
    return canMoveLiveNodes(this.bridge, this.scene.dim, ids, dgx, dgy).ok;
  }

  private commitGroupMove(ids: string[], dgx: number, dgy: number): boolean {
    if (!this.scene) return false;
    if (dgx === 0 && dgy === 0) {
      this.clearMoveState();
      this.needsRebuild = true;
      return true;
    }
    const res = liveMoveNodes(this.bridge, this.scene.dim, ids, dgx, dgy);
    if (!res.ok) {
      this.clearMoveState();
      this.toast(res.msg ?? '整组移动失败', 'err');
      this.needsRebuild = true;
      return false;
    }
    this.clearMoveState();
    this.rebuildFromLive(false);
    this.toast(`已整组移动 ${ids.length} 台建筑 (${dgx >= 0 ? '+' : ''}${dgx}, ${dgy >= 0 ? '+' : ''}${dgy}) 并同步写回 2D · 3D 路由 ${this.routeMs}ms`, 'ok');
    return true;
  }

  private canMoveTo(id: string, x: number, y: number, w: number, d: number): boolean {
    if (!this.scene) return false;
    const mp = this.getMpAdapter();
    if (mp?.isRemoteNode(id)) {
      if (!mp.canEditRemoteNode?.(id, this.scene.dim)) return false;
      for (const o of this.scene.state.nodes) {
        if (o.id === id) continue;
        const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
        if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
      }
      return true;
    }
    for (const o of this.scene.state.nodes) {
      if (o.id === id) continue;
      const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
      if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
    }
    const off = this.getMpAdapter()?.getLocalOffset?.(this.scene.dim) ?? { gx: 0, gy: 0 };
    return canMoveLiveNode(this.bridge, this.scene.dim, id, x - off.gx, y - off.gy).ok;
  }

  private updateCursor(): void {
    if (!this.renderer || !this.scene || !this.hoverCell) return;
    if (this.mode === 'move' && this.movingId) {
      const m = this.scene.state.nodes.find(x => x.id === this.movingId);
      const sp = m ? this.scene.meta.get(m.id)?.spec : null;
      if (!m || !sp) return;
      const nx = this.hoverCell.x - Math.floor((sp.w - 1) / 2);
      const ny = this.hoverCell.y - Math.floor((sp.d - 1) / 2);
      const ok = (nx === m.x && ny === m.y) || this.canMoveTo(m.id, nx, ny, sp.w, sp.d);
      this.renderer.movePreview = { id: m.id, x: nx, y: ny, ok };
      this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
    } else if (this.mode === 'wire') {
      this.renderer.movePreview = null;
      this.renderer.setCursor({ x: this.hoverCell.x, y: this.hoverCell.y, w: 1, d: 1, ok: true, color: [0.35, 0.72, 0.96] });
    } else {
      this.renderer.movePreview = null;
      this.renderer.setCursor(null);
    }
  }

  private handleClick(px: number, py: number, shiftKey = false): void {
    if (!this.renderer || !this.scene) return;
    if (this.hologram) { this.positionHologram(px, py); return; }
    const hit = this.renderer.pickMachine(this.scene.state, px, py, m => this.resolveVisual(m));

    if (this.mode === 'move') {
      if (!this.movingId) {
        if (!hit) { this.toast('请按住机器直接拖拽，或单击机器后点击空地放下', 'info'); return; }
        const mpM = this.getMpAdapter();
        if (mpM?.isRemoteNode(hit.id) && !mpM.canEditRemoteNode?.(hit.id, this.scene.dim)) { this.toast('你没有该区块的「编辑」权限（只读）', 'err'); return; }
        this.movingId = hit.id;
        this.selectedId = hit.id;
        this.updateCursor();
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast('已抓起，移动鼠标预览位置并点击放下（右键/Esc 取消）', 'info');
        return;
      }
      const cell = this.renderer.pickCell(px, py);
      if (!cell) return;
      const sp = this.scene.meta.get(this.movingId)?.spec ?? { w: 1, d: 1 };
      const nx = cell.x - Math.floor((sp.w - 1) / 2);
      const ny = cell.y - Math.floor((sp.d - 1) / 2);
      this.commitMove(this.movingId, nx, ny);
      return;
    }

    if (this.mode === 'wire') {
      if (!hit) { this.toast('请点击机器节点', 'err'); return; }
      if (!this.wireSourceId) {
        this.wireSourceId = hit.id;
        this.selectedId = hit.id;
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast('已选起点，请再点目标机器', 'info');
        return;
      }
      if (hit.id === this.wireSourceId) { this.wireSourceId = null; this.needsRebuild = true; return; }
      const mp = this.getMpAdapter();
      const isCross = !!mp && (mp.isRemoteNode(this.wireSourceId) || mp.isRemoteNode(hit.id));
      const fromOwner = mp?.getNodeOwner?.(this.wireSourceId)?.playerId;
      const toOwner = mp?.getNodeOwner?.(hit.id)?.playerId;
      const isSameRemoteEditable = isCross && !!fromOwner && fromOwner === toOwner
        && !!mp?.canEditRemoteNode?.(this.wireSourceId, this.scene.dim)
        && !!mp?.canEditRemoteNode?.(hit.id, this.scene.dim)
        && !!mp?.editRemoteNode;
      const res = isSameRemoteEditable
        ? mp!.editRemoteNode!({ nodeId: this.wireSourceId, targetNodeId: hit.id, dim: this.scene.dim, op: 'connect', kind: this.wireKind })
        : (isCross && mp?.connectCrossEdge
          ? mp.connectCrossEdge(this.wireSourceId, hit.id, this.wireKind, this.currentDim)
          : liveConnect(this.bridge, this.wireSourceId, hit.id, this.wireKind));
      this.wireSourceId = null;
      if (!res.ok) {
        this.toast(res.msg ?? '连接失败', 'err');
      } else {
        this.rebuildFromLive(false);
        this.toast(res.msg ?? (isCross ? '跨区块连线成功！' : '连接成功（已同步至 GTIdle）'), 'ok');
      }
      return;
    }

    // chunk 区块模式：点击己方区块单选/Shift多选，点击栅栏或相邻空区块选中待建造区块
    if (this.mode === 'chunk') {
      const wp = this.renderer.pickWorld(px, py);
      if (wp) {
        const mp = this.getMpAdapter();
        const effectiveDim = this.scene.dim;
        const fenceBtns = mp?.getFenceExpandButtons?.(effectiveDim) ?? [];
        let pickedFence: { cx: number; cy: number } | null = null;
        let bestDist = 1.6;
        for (const fb of fenceBtns) {
          const bx0 = fb.cx * 16;
          const nearX = Math.abs(fb.wx - bx0) < 1 || Math.abs(fb.wx - (bx0 + 16)) < 1;
          const dPerp = nearX ? Math.abs(wp[0] - fb.wx) : Math.abs(wp[1] - fb.wy);
          const dPara = nearX ? Math.abs(wp[1] - fb.wy) : Math.abs(wp[0] - fb.wx);
          if (dPerp <= 1.35 && dPara <= 8.0 && dPerp < bestDist) {
            bestDist = dPerp;
            pickedFence = { cx: fb.cx, cy: fb.cy };
          }
        }
        if (pickedFence && mp?.onSelectFenceChunk) {
          mp.onSelectFenceChunk(effectiveDim, pickedFence.cx, pickedFence.cy);
        } else {
          const cx = Math.floor(wp[0] / 16);
          const cy = Math.floor(wp[1] / 16);
          mp?.onChunkModeClick?.(effectiveDim, cx, cy, shiftKey);
        }
        this.syncGroupZones();
        this.refreshInspector(true);
        this.needsRebuild = true;
      }
      return;
    }

    // select（支持 Shift + 单击多选/取消多选）
    if (shiftKey && hit) {
      const next = new Set(this.selectedIds);
      if (this.selectedId && next.size === 0) next.add(this.selectedId);
      if (next.has(hit.id)) next.delete(hit.id);
      else next.add(hit.id);
      this.setSelection([...next]);
      if (window.innerWidth <= 820 && next.size > 0) this.setMobileSheetOpen(true);
      return;
    }
    this.setSelection(hit ? [hit.id] : []);
    if (window.innerWidth <= 820) {
      this.setMobileSheetOpen(!!hit);
    }
    if (!hit) {
      // 建造区块属于低频操作，仅在「区块模式 (5)」下展示与响应，选择模式点击空地只清空选中
      this.syncGroupZones();
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
  }

  private onDblClick(e: MouseEvent): void {
    if (this.hologram) return;
    if (!this.open || !this.renderer || !this.scene) return;
    const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
    if (!hit) return;
    const nm = this.scene.meta.get(hit.id);
    const mp = this.getMpAdapter();
    if (nm && mp?.onDblClickNode?.(hit.id, nm, this.scene.dim)) {
      return;
    }
    if (nm && !mp?.isRemoteNode(hit.id) && (nm.gtType === 'portal' || nm.gtType === 'gardenPortal')) {
      const rawDev = this.bridge.Game.state.devices.find(d => d.id === hit.id) as { garden?: string; portal?: { peer?: string; peerDim?: string } } | undefined;
      const targetDim = nm.gtType === 'gardenPortal'
        ? rawDev?.garden
        : (rawDev?.portal?.peerDim || (this.currentDim === 'nether' ? 'overworld' : 'nether'));
      if (targetDim) {
        if (!this.switchToDimension(targetDim, rawDev?.portal?.peer ?? null)) return;
        this.toast(`🌀 已通过传送门抵达 ${targetDim}`, 'ok');
        return;
      }
    }
    if (this.getMpAdapter()?.isRemoteNode(hit.id)) {
      this.selectedId = hit.id;
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.toast('邻居建筑为只读视图；切换到连线模式 [3] 可与你的工厂跨区块互联', 'info');
      return;
    }
    this.selectedId = hit.id;
    this.refreshInspector(true);
    this.needsRebuild = true;
    this.openNodeModal(hit.id);
  }

  /** 切换到指定维度（可选聚焦目标节点，自动退出他人花园参观态） */
  private switchToDimension(dim: string, focusNodeId: string | null = null, locating=false): boolean {
    if (!locating) {
      if (this.opening || occupied() || this.editing() || unavailable(this.bridge.Game)) {message('请先完成当前操作');return false;}
      this.activeRequest=undefined;
      this.cameraEpoch++;
    }
    if (this.bridge.Game.dimensions?.().some(d => d.id === dim)) {
      try { this.bridge.Game.setDimension?.(dim); }
      catch { if (!locating) message('目标维度不可达'); return false; }
      this.bridge.ui.dim = dim;
    }
    this.clearHologram();
    this.assembly = undefined;
    if (this.renderer) this.renderer.assembly = null;
    this.workshop.close();
    if (this.confirmOpen) this.closeConfirmDialog();
    this.currentDim = dim;
    this.selectedId = null;
    this.selectedIds.clear();
    this.editingGroupId = null;
    this.creatingGroup = false;
    this.movingId = null;
    this.wireSourceId = null;
    this.closeAllNodeWindows();
    this.drawerFaces.reset();
    this.rebuildFromLive(!focusNodeId);
    if (!locating && focusNodeId) {
      if (this.scene?.meta.has(focusNodeId)) {
        void this.aim(focusNodeId,true,false,()=>this.currentDim===dim);
      } else {
        this.centerOnChunks();
        message('目标不存在或已变化');
      }
    }
    return true;
  }

  /**
   * 调起 GTIdle 原生 <dialog id="dialog">（位于 top-layer，天然浮在 3D 壳上方！），
   * 用户配完关闭原生弹窗后无缝留在 3D 视图并立刻同步最新状态。
   */
  private openNativeDialog(trigger: () => void): void {
    trigger();
    const dlg = document.getElementById('dialog') as HTMLDialogElement | null;
    if (dlg) {
      dlg.addEventListener('close', () => {
        this.rebuildFromLive(false);
        this.refreshAllNodeWindows(true);
      }, { once: true });
    }
  }

  private startWindowDrag(el: HTMLElement, pe: PointerEvent): void {
    const sr = this.stageEl.getBoundingClientRect();
    const wr = el.getBoundingClientRect();
    const left = wr.left - sr.left;
    const top = wr.top - sr.top;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    this.winDrag = { el, startX: pe.clientX, startY: pe.clientY, left, top };
  }

  private focusNodeWindow(nodeId: string): void {
    const w = this.nodeWindows.get(nodeId);
    if (!w) return;
    w.z = ++this.winZTop;
    w.el.style.zIndex = String(w.z);
    this.focusedWinId = nodeId;
    for (const [id, win] of this.nodeWindows) {
      win.el.classList.toggle('focused', id === nodeId);
    }
  }

  /**
   * 打开一个非遮罩、可拖拽的机器/容器悬浮窗体（支持同时打开多个窗体并互相拖拽物品）：
   * - 若已打开该节点窗体则直接置顶聚焦；
   * - 自动帮忙展开 B 键随身背包，无需在每个机器窗体下重复放一份背包！
   */
  openNodeModal(nodeId: string): void {
    const isMobile = window.innerWidth <= 820;
    if (isMobile) {
      // 手机端：单窗全宽抽屉模式，不自动弹出浮窗背包，先关闭其他旧窗体与右侧底栏，避免互相遮挡
      this.setMobileSheetOpen(false);
      if (this.bagOpen) this.toggleBag(false);
      for (const oldId of [...this.nodeWindows.keys()]) {
        if (oldId !== nodeId) this.closeNodeWindow(oldId);
      }
    } else {
      if (!this.bagOpen) this.toggleBag(true);
    }

    const existing = this.nodeWindows.get(nodeId);
    if (existing) {
      this.focusNodeWindow(nodeId);
      this.updateNodeWindow(existing, true);
      return;
    }

    const el = document.createElement('section');
    el.className = 'gt3d-win';
    el.dataset.gt3dWin = nodeId;

    if (!isMobile) {
      // 桌面端：级联错位排布，避开左上角小地图与左下角随身背包，让同时打开 2~3 个窗口一目了然
      const idx = this.nodeWindows.size;
      const sr = this.stageEl.getBoundingClientRect();
      const baseLeft = Math.min(Math.max(210, Math.round(sr.width * 0.24)), Math.max(20, sr.width - 440));
      const left = Math.min(Math.max(16, baseLeft + (idx % 5) * 44), Math.max(16, sr.width - 420));
      const top = Math.min(Math.max(46, 48 + (idx % 5) * 34), Math.max(46, sr.height - 260));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    }

    const win: NodeWindow = { id: nodeId, el, lastItemsSig: '', z: ++this.winZTop };
    el.style.zIndex = String(win.z);
    el.addEventListener('pointerdown', () => this.focusNodeWindow(nodeId));

    this.stageEl.appendChild(el);
    this.nodeWindows.set(nodeId, win);
    this.buildNodeWindowShell(win);
    this.focusNodeWindow(nodeId);
    this.updateNodeWindow(win, true);
  }

  closeNodeWindow(nodeId: string): void {
    const win = this.nodeWindows.get(nodeId);
    if (!win) return;
    win.el.remove();
    this.nodeWindows.delete(nodeId);
    if (this.focusedWinId === nodeId) {
      let topWin: NodeWindow | null = null;
      for (const w of this.nodeWindows.values()) {
        if (!topWin || w.z > topWin.z) topWin = w;
      }
      this.focusedWinId = topWin?.id ?? null;
      if (topWin) topWin.el.classList.add('focused');
    }
  }

  private closeTopWindow(): void {
    let topWin: NodeWindow | null = null;
    for (const w of this.nodeWindows.values()) {
      if (!topWin || w.z > topWin.z) topWin = w;
    }
    if (topWin) this.closeNodeWindow(topWin.id);
  }

  closeAllNodeWindows(): void {
    for (const w of this.nodeWindows.values()) w.el.remove();
    this.nodeWindows.clear();
    this.focusedWinId = null;
  }

  private refreshAllNodeWindows(force: boolean): void {
    if (!this.nodeWindows.size) return;
    for (const win of [...this.nodeWindows.values()]) {
      this.updateNodeWindow(win, force);
    }
  }

  runQuickStack(): void {
    const res = quickStackBackpackToWorld(this.bridge, this.currentDim);
    this.syncLiveState();
    this.refreshBagPanel(true);
    this.refreshAllNodeWindows(true);
    this.refreshInspector(true);
    if (!res.ok) {
      this.toast(res.msg, 'err');
    } else if (res.movedStacks === 0) {
      this.toast(res.msg, 'info');
    } else {
      this.toast(res.msg, 'ok');
    }
  }

  private commitRename(nodeId: string, nextLabel: string): boolean {
    const res = liveRenameNode(this.bridge, nodeId, nextLabel);
    if (!res.ok) {
      this.toast(res.msg ?? '重命名失败', 'err');
      return false;
    }
    if (this.scene) {
      const nm = this.scene.meta.get(nodeId);
      if (nm) nm.customLabel = res.label;
    }
    this.renamingInspectorId = null;
    this.syncLiveState();
    this.refreshInspector(true);
    this.refreshAllNodeWindows(true);
    this.updateMapLabels();
    this.toast(res.label ? `已命名为「${res.label}」` : '已恢复默认名称', 'ok');
    return true;
  }

  private canDropAt(x: number, y: number, type: string): boolean {
    const mp = this.getMpAdapter();
    if (!this.scene || mp?.getVisitingBanner?.()) return false;
    const { w, d } = specForGtIdle(type);
    for (let i = x; i < x + w; i++) for (let j = y; j < y + d; j++) {
      if (mp?.canPlaceCell?.(this.currentDim, i, j) === false) return false;
    }
    return !this.scene.state.nodes.some(n => {
      const size = this.scene!.meta.get(n.id)?.spec;
      return x < n.x + (size?.w ?? 1) && x + w > n.x && y < n.y + (size?.d ?? 1) && y + d > n.y;
    });
  }

  private afterWorkshopAction(id?: string, focus = true): void {
    this.clearHologram();
    if (id) {
      this.setMode('select');
      this.rebuildFromLive(false);
      if (focus) this.flyToNode(id);
      else this.setSelection([id]);
    } else this.syncLiveState();
    this.refreshBagPanel(true);
    this.refreshAllNodeWindows(true);
    this.refreshInspector(true);
  }

  private clearHologram(): void {
    this.hologram = null;
    this.holoBar.hidden = true;
    this.renderer?.setHologram(null);
  }

  private previewStructure(id: string, options?: {gauges: number}): void {
    const s = this.bridge.STRUCTURES?.find(row => row.id === id);
    if (!s?.out || !this.renderer || !this.scene || this.getMpAdapter()?.getVisitingBanner?.()) return;
    const plan = modelFor({...specForGtIdle(s.out), gauges:options?.gauges});
    if (!plan) return;
    this.setMode('select');
    this.setSelection([]);
    this.setMobileSheetOpen(false);
    const [cx, cy] = this.renderer.center;
    const x = Math.round(cx - plan.w / 2), y = Math.round(cy - plan.d / 2);
    const off = this.getMpAdapter()?.getLocalOffset?.(this.currentDim);
    const h = { id, type: s.out, dim: this.currentDim, plan, options, x, y, state: 'conflict' as const };
    // Only adjust the initial suggestion. A deliberate click on a blocked cell stays red.
    search: for (let radius = 0; radius <= 4; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const dy = radius - Math.abs(dx);
        for (const offset of dy ? [-dy, dy] : [0]) {
          const gx = x + dx, gy = y + offset;
          if (!this.canDropAt(gx, gy, h.type)) continue;
          if (!canMoveLiveNode(this.bridge, h.dim, '@new', gx - (off?.gx ?? 0), gy - (off?.gy ?? 0), h.type).ok) continue;
          h.x = gx; h.y = gy; break search;
        }
      }
    }
    this.hologram = h;
    this.holoBar.hidden = false;
    this.holoBar.querySelector('strong')!.textContent = (s.name || this.itemLabel(s.out)) + (options ? ` · 仪表玻璃 ×${options.gauges}` : ` · ${plan.w}×${plan.d}×${plan.h}`);
    this.refreshHologram(true);
  }

  private positionHologram(px: number, py: number): void {
    const h = this.hologram, cell = this.renderer?.pickCell(px, py);
    if (!h || !cell) return;
    const x = cell.x - Math.floor(h.plan.w/2), y = cell.y - Math.floor(h.plan.d/2);
    if (x === h.x && y === h.y) return;
    h.x = x; h.y = y;
    this.refreshHologram(true);
  }

  private refreshHologram(moved = false): void {
    const h = this.hologram, mp = this.getMpAdapter();
    if (!h || !this.renderer) return;
    const { Game, STRUCTURES } = this.bridge;
    const row = STRUCTURES?.find(s => s.id === h.id);
    if (!row || row.out !== h.type || this.currentDim !== h.dim || mp?.getVisitingBanner?.()) {
      this.clearHologram(); return;
    }
    const off = mp?.getLocalOffset?.(h.dim);
    const dest = canMoveLiveNode(this.bridge, h.dim, '@new', h.x-(off?.gx ?? 0), h.y-(off?.gy ?? 0), h.type);
    const reason = !this.canDropAt(h.x,h.y,h.type) ? '占地冲突或不在可建区域' : dest.reason;
    const inactive = row.retiredStructure || row.blocked;
    const costs = inactive ? {} : Game.structureInputs?.(h.id, h.options) ?? row.input ?? {};
    const sandbox = Game.state.mode === 'sandbox';
    const stock = Game.craftQuantityReader?.(h.dim);
    const lack = sandbox ? [] : shortages(costs, k => stock?.owned(k) ?? Game.count?.(k, h.dim) ?? 0);
    const ready = !inactive && !!Game.buildMax?.(h.id, h.options);
    const state = placementState(!!reason, ready);
    if (moved || h.state !== state) { h.state = state; this.renderer.setHologram(h); }
    const msg = inactive ? '旧版或禁用结构 · 仅供查看' : reason || (ready ? '可建造' : lack.length ? '材料不足' : '暂不可建，请检查库存空间');
    const missing = !ready && lack.length ? ' · 缺 ' + lack.map(s => this.itemLabel(s.id) + ' ×' + s.missing).join('、') : '';
    this.holoBar.dataset.state = state;
    setText(this.holoBar.querySelector('output')!, `(${h.x}, ${h.y}) ${msg}${missing}`);
    this.holoBar.querySelector<HTMLButtonElement>('[data-place]')!.disabled = state !== 'ok';
  }

  private confirmHologram(): void {
    if (!this.hologram || !this.open || !this.renderer) return;
    this.syncLiveState();
    this.refreshHologram();
    const h = this.hologram;
    if (!h || h.state !== 'ok') return;
    const off = this.getMpAdapter()?.getLocalOffset?.(h.dim);
    const result = liveBuildStructure(this.bridge, h.dim, h.id, { type: h.type, x: h.x-(off?.gx ?? 0), y: h.y-(off?.gy ?? 0) }, h.options);
    if (!result.ok) { this.toast(this.esc(result.msg), 'err'); return; }
    this.afterWorkshopAction(result.id);
    const actual = this.scene?.state.nodes.find(n => n.id === result.id);
    if (!result.relocated || actual?.x !== h.x || actual.y !== h.y) {
      this.toast('已建成，原版调整了位置，已定位到实际建筑。请勿重复建造。', 'info');
    } else this.toast('建造完成', 'ok');
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.assembly = { id: result.id, start: performance.now(), height: h.plan.h };
      this.renderer.assembly = {id: result.id, layers: 1};
      this.needsRebuild = true;
    }
  }

  private canRemove(id: string): boolean {
    const mp = this.getMpAdapter();
    const n = this.bridge.Game.node(id);
    if (mp?.getVisitingBanner?.() || mp?.isRemoteNode(id) || !n?.deployed || n.dim !== this.currentDim) {
      this.toast('只能操作当前维度的己方建筑', 'err'); return false;
    }
    if (mp?.hasCrossLink?.(id)) {
      this.toast('请先在联机面板断开该建筑的跨区连线或撤回申请', 'err'); return false;
    }
    return true;
  }

  private finishRemoval(id: string): void {
    this.closeNodeWindow(id);
    this.workshop.close();
    this.clearMoveState();
    this.wireSourceId = null;
    this.setSelection([]);
    this.rebuildFromLive(false);
    this.refreshBagPanel(true);
    this.refreshAllNodeWindows(true);
    this.setMobileSheetOpen(false);
  }

  private packNode(id: string): void {
    if (!this.canRemove(id)) return;
    const res = livePackEntity(this.bridge, this.currentDim, id);
    if (!res.ok) { this.toast(this.esc(res.msg || '回收失败'), 'err'); return; }
    this.finishRemoval(id);
    this.toast('已回收到背包', 'ok');
  }

  private confirmRemoval(id: string): void {
    if (!this.canRemove(id)) return;
    const dim = this.currentDim;
    const node = this.scene?.meta.get(id);
    if (!node) return;
    // 工作台不属于连接画布卡片；原版只能完整回收到背包。
    const packOnly = node.gtType === 'bench';
    const pre = packOnly ? { ok: true, result: {} as import('./bridge').GtIdleDismantleResult, msg: '' }
      : liveDismantleEntities(this.bridge, dim, [id], { preview: true });
    const p = pre.result;
    if (!pre.ok || !p) { this.toast(this.esc(pre.msg || '无法拆除此建筑'), 'err'); return; }
    const list = (items?: Record<string, number>) => Object.entries(items ?? {})
      .map(([item, n]) => `${this.esc(this.itemLabel(item))} ×${n}`).join('、');
    const title = node.customLabel || this.itemLabel(node.gtType);
    this.setMobileSheetOpen(false);
    this.confirmOpen = true;
    this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认拆除 ${this.esc(title)}（${this.esc(id)}）？</h3>
        <p>${packOnly ? '工作台将完整回收到背包。' : `拆除 ${p.machines ?? 0} 台机器，断开 ${p.connections ?? 0} 条连线。`}</p>
        ${p.cards ? '<p>普通容器只移除连接卡片，仍保留容器和内容。要收回背包，请使用回收。</p>' : ''}
        ${node.gtType === 'portal' ? '<p>另一端传送门也会被拆除。</p>' : ''}
        ${list(p.returned) ? `<p>预计返还：${list(p.returned)}</p>` : ''}
        ${p.contentsLost ? `<p class="gt3d-loss">将销毁内部物品或流体：${list(p.destroyed) || '无'}。加工 ${p.processing} 批、储能 ${p.energy}、热量 ${p.heat} 将丢失。${list(p.unfinished)}</p>` : ''}
        ${p.overflow ? `<p class="gt3d-loss">背包空间不足，将丢弃：${list(p.lost)}</p>` : ''}
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">${p.contentsLost || p.overflow ? '确认损失并拆除' : '确认拆除'}</button>
        </div>
      </div>`;
    this.confirmMaskEl.classList.add('open');
    this.confirmMaskEl.querySelector('#gt3d-cf-cancel')!.addEventListener('click', () => this.closeConfirmDialog());
    this.confirmMaskEl.querySelector('#gt3d-cf-ok')!.addEventListener('click', () => {
      this.closeConfirmDialog();
      if (dim !== this.currentDim || !this.canRemove(id)) return;
      if (packOnly) { this.packNode(id); return; }
      const res = liveDismantleEntities(this.bridge, dim, [id], {
        discardContents: !!p.contentsLost, contentsKey: p.contentsKey,
        discardOverflow: !!p.overflow, lossKey: p.lossKey,
      });
      if (!res.ok) { this.toast(this.esc(res.msg || '拆除失败'), 'err'); return; }
      if (!res.result?.completed) { this.confirmRemoval(id); return; }
      this.finishRemoval(id);
      this.toast(res.result.cards ? '已移除容器连接卡片' : '已完成拆除', 'ok');
    });
  }

  private toggleBag(force?: boolean): void {
    this.bagOpen = force !== undefined ? force : !this.bagOpen;
    this.bagEl.classList.toggle('open', this.bagOpen);
    this.bagBtnEl.classList.toggle('active', this.bagOpen);
    if (this.bagOpen) {
      this.setMobileMachineSearchOpen(false);
      this.bagEl.style.zIndex = String(++this.winZTop);
      this.refreshBagPanel(true);
    }
  }

  /** Search fields sit inside a user-select:none shell; keep IME composition
   *  untouched until the candidate is committed, then sync/search once. */
  private bindSearchField(el: HTMLInputElement, commit: (value: string) => void): void {
    let composing = false;
    const apply = () => commit(el.value);
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => {
      composing = false;
      queueMicrotask(apply);
    });
    el.addEventListener('input', (e) => {
      if (composing || (e as InputEvent).isComposing || (e as KeyboardEvent).keyCode === 229) return;
      apply();
    });
    el.addEventListener('blur', () => {
      if (!composing) return;
      composing = false;
      apply();
    });
  }

  /** Mobile top bar keeps the desktop search hidden; a button opens this fixed overlay. */
  private setMobileMachineSearchOpen(open: boolean, focus = false): void {
    const next = open && window.innerWidth <= 820;
    this.mobileSearchOpen = next;
    this.topSearchEl.classList.toggle('gt3d-mobile-open', next);
    this.machineSearchBtnEl.classList.toggle('active', next);
    this.machineSearchBtnEl.setAttribute('aria-expanded', String(next));
    if (next) {
      if (focus) {
        this.machineSearchEl.focus();
        if (this.machineSearchEl.value.trim()) this.renderSearchDropdown(true);
      }
    } else {
      this.searchDropEl.classList.remove('open');
      this.machineSearchEl.blur();
    }
  }

  /** 从原版 2D ui.inventoryQuery / ui.factoryQuery 同步最新搜索词到 3D 输入框 */
  private pullQueriesFrom2D(): void {
    const iq = typeof this.bridge.ui.inventoryQuery === 'string' ? this.bridge.ui.inventoryQuery : '';
    const fq = typeof this.bridge.ui.factoryQuery === 'string' ? this.bridge.ui.factoryQuery : '';
    let changed = false;
    if (iq !== this.lastItemQuery) {
      this.lastItemQuery = iq;
      if (document.activeElement !== this.bagSearchEl) this.bagSearchEl.value = iq;
      changed = true;
    }
    if (fq !== this.lastMachineQuery) {
      this.lastMachineQuery = fq;
      if (document.activeElement !== this.machineSearchEl) this.machineSearchEl.value = fq;
      changed = true;
    }
    if (changed) this.applySyncedSearches(false);
  }

  /** 根据双向同步的物品搜索 & 机器搜索，刷新 3D 场景高亮、左栏匹配列表与背包/弹窗高亮格 */
  private applySyncedSearches(refreshGrids: boolean): void {
    const iq = this.lastItemQuery.trim();
    const fq = this.lastMachineQuery.trim();

    if (this.scene && this.renderer) {
      if (!iq && !fq) {
        this.renderer.searchMatchIds = null;
        setText(this.machineSearchBadgeEl, '');
        setText(this.bagSearchBadgeEl, '');
      } else {
        const matched = new Set<string>();
        let machineHits = 0;
        let containerItemHits = 0;
        for (const m of this.scene.state.nodes) {
          const nm = this.scene.meta.get(m.id);
          if (!nm) continue;
          let hit = false;
          if (fq && matchesNodeQuery(this.bridge, nm, fq)) {
            hit = true;
            machineHits++;
          }
          if (iq) {
            const hasItem = Object.keys(nm.items).some(k => matchesItemQuery(this.bridge, k, iq))
              || Object.keys(nm.fluids).some(k => matchesItemQuery(this.bridge, k, iq));
            if (hasItem) {
              hit = true;
              containerItemHits++;
            }
          }
          if (hit) matched.add(m.id);
        }
        this.renderer.searchMatchIds = matched;
        setText(this.machineSearchBadgeEl, fq ? `${machineHits} 台` : '');
        setText(this.bagSearchBadgeEl, iq ? `${containerItemHits} 箱` : '');
      }
      this.needsRebuild = true;
    }

    this.refreshHUD();
    if (refreshGrids) {
      this.lastBagSig = '';
      if (this.bagOpen) this.refreshBagPanel(true);
      this.refreshAllNodeWindows(true);
    }
  }

  private showItemTooltip(el: HTMLElement, x: number, y: number): void {
    const item = el.dataset.gt3dItem;
    const owner = el.dataset.gt3dOwner;
    if (!item) { this.hideItemTooltip(); return; }
    const label = el.dataset.gt3dTip || this.itemLabel(item);
    const n = Number(el.dataset.gt3dN ?? 1);
    const isEntity = !!el.dataset.gt3dEnt;
    const isBag = owner === 'inventory';
    const qstack = isBag && !isEntity ? describeQuickStackTarget(this.bridge, this.currentDim, item) : null;

    const qHtml = qstack
      ? `<div class="gt3d-tip-qstack">归仓去向：${this.esc(qstack.targetName)}（已有 ×${formatCount(qstack.count)}）</div>`
      : '';
    const keysHtml = n > 1 && !isEntity
      ? '<div class="gt3d-tip-keys">左拖 整组 · 右拖 半组 · Alt/中键拖 1个<br>Shift+滚轮 ±1个 · Shift+点 转移 · R/U 查配方</div>'
      : '<div class="gt3d-tip-keys">左键拖到 3D 建筑 · Shift+点 转移 · R/U 查配方</div>';

    this.tipEl.innerHTML = `<div class="gt3d-tip-name">${this.esc(label)}</div>${qHtml}${keysHtml}`;
    this.tipEl.classList.add('show');

    const pad = 12;
    const tw = this.tipEl.offsetWidth || 220;
    const th = this.tipEl.offsetHeight || 60;
    let left = x + 16;
    let top = y + 18;
    if (left + tw > window.innerWidth - pad) left = x - tw - 14;
    if (top + th > window.innerHeight - pad) top = y - th - 14;
    this.tipEl.style.left = `${Math.max(pad, left)}px`;
    this.tipEl.style.top = `${Math.max(pad, top)}px`;
  }

  private showRecipeItemTooltip(el: HTMLElement, x: number, y: number): void {
    const id = el.dataset.gt3dRitem;
    if (!id) { this.hideItemTooltip(); return; }
    const tip = el.dataset.gt3dTip || this.itemLabel(id);
    const qstack = describeQuickStackTarget(this.bridge, this.currentDim, id);
    const qHtml = qstack
      ? `<div class="gt3d-tip-qstack">本维度主力库存：${this.esc(qstack.targetName)}（×${formatCount(qstack.count)}）</div>`
      : '';
    this.tipEl.innerHTML = `<div class="gt3d-tip-name">${this.esc(tip)}</div>${qHtml}<div class="gt3d-tip-keys">点击高亮 3D 含料箱子 · R 查配方 · U 查用途</div>`;
    this.tipEl.classList.add('show');
    const pad = 12;
    const tw = this.tipEl.offsetWidth || 220;
    const th = this.tipEl.offsetHeight || 56;
    let left = x + 16, top = y + 18;
    if (left + tw > window.innerWidth - pad) left = x - tw - 14;
    if (top + th > window.innerHeight - pad) top = y - th - 14;
    this.tipEl.style.left = `${Math.max(pad, left)}px`;
    this.tipEl.style.top = `${Math.max(pad, top)}px`;
  }

  private hideItemTooltip(): void {
    this.tipEl?.classList.remove('show');
  }

  /** 将内部 recipeId（如 lv_distill_1128_10）渲染为图文配方条（含点击原料高亮 3D 箱子与 R/U 查配方） */
  private renderRecipeBarHtml(recipeId: string | null | undefined, title = '当前配方', machine?: Pick<OrderDevice, 'type' | 'config'>): string {
    if (!recipeId) return '';
    const base = this.bridge.RECIPE_BY_ID?.[recipeId];
    if (!base) return `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${this.esc(recipeId)}</div>`;
    const r = machine ? this.bridge.Game.recipeForMachine?.(base, machine.type) ?? base : base;
    const stats = machine && this.bridge.Game.machineRecipeStats?.(machine, r);

    const chip = (itemId: string, qty: number, isCatalyst = false): string => {
      const def = this.bridge.ITEMS[itemId];
      const isFluid = !!def?.fluid;
      const name = this.itemLabel(itemId);
      const tip = `${name} × ${qty}${isFluid ? ' mB' : ''}${isCatalyst ? '（催化剂/模具，不消耗）' : ''}`;
      const icon = this.bridge.itemImage ? this.bridge.itemImage(itemId) : '';
      return `<button type="button" class="gt3d-ritem${isCatalyst ? ' catalyst' : ''}" data-gt3d-ritem="${this.esc(itemId)}" data-gt3d-tip="${this.esc(tip)}">${icon}${isFluid ? '<span class="rf">mB</span>' : ''}<span class="rq">${formatCount(qty)}</span></button>`;
    };

    const inputs = Object.entries(r.input ?? {}).filter(([, n]) => n > 0);
    const catalysts = Object.entries(r.catalysts ?? {}).filter(([k, n]) => n > 0 && !this.bridge.ITEMS[k]?.device);
    const outputs = r.outputs && Object.keys(r.outputs).length
      ? Object.entries(r.outputs).filter(([, n]) => n > 0)
      : (r.out ? [[r.out, r.n || 1] as [string, number]] : []);

    const pills: string[] = [];
    const eut = stats?.eut ?? r.eut;
    const seconds = stats?.seconds ?? r.seconds;
    if (eut) pills.push(`${+eut.toFixed(4)} EU/t`);
    if (seconds) pills.push(`${+seconds.toFixed(4)}s`);
    if (r.circuit !== undefined) pills.push(`电路 ${r.circuit}`);
    if (r.heat) pills.push(`${r.heat}K`);

    return `<div class="gt3d-recipe-box">
      <div class="gt3d-recipe-meta">
        <span>${this.esc(title)}</span>
        ${pills.map(p => `<span class="gt3d-recipe-pill">${this.esc(p)}</span>`).join('')}
      </div>
      <div class="gt3d-recipe-flow">
        ${inputs.map(([k, v]) => chip(k, v)).join('')}
        ${catalysts.map(([k, v]) => chip(k, v, true)).join('')}
        <span class="gt3d-recipe-arrow">→</span>
        ${outputs.map(([k, v]) => chip(k, v)).join('')}
      </div>
    </div>`;
  }

  private syncRecipe(el: HTMLElement, recipe: string | null | undefined): void {
    const id = recipe || '';
    if (el.dataset.rk === id) return;
    el.dataset.rk = id;
    el.style.display = id ? '' : 'none';
    el.replaceChildren();
    if (id) el.insertAdjacentHTML('afterbegin', this.renderRecipeBarHtml(id));
  }

  private refreshBagPanel(force: boolean): void {
    if (!this.bagOpen) return;
    const rows = getDisplayCells(this.bridge, 'inventory', this.currentDim);
    const sig = this.lastItemQuery + '|' + JSON.stringify(rows.map(r => r.cell ? [r.index, r.cell.item, r.cell.n, r.total, r.cell.entity ?? ''] : [r.index]));
    if (!force && sig === this.lastBagSig) return;
    this.lastBagSig = sig;
    const usage = this.bridge.Game.storage?.('inventory', this.currentDim);
    const cap = this.bridge.Game.sharedCapacity?.() ?? rows.length;
    const uEl = this.bagEl.querySelector('#gt3d-bag-usage');
    if (uEl && usage) setText(uEl, `${usage.used} / ${cap}`);
    const grid = this.bagEl.querySelector('#gt3d-bag-grid');
    syncGrid(grid, this.bridge, 'inventory', rows, this.lastItemQuery.trim());
  }

  /**
   * 统一物品格子交互引擎（作用于双击弹窗、悬浮背包与右侧检查器）：
   * - 按住有物格子拖拽：可拖放到弹窗内任意目标格/流体槽、悬浮背包格，或直接拖到 3D 画布上的任意机器/箱子/储罐上投放！
   * - Shift+单击 或 双击：一键快捷在「机器/容器 ↔ 随身背包」之间整格转移。
   */
  /**
   * MC MouseTweaks 风格精准搬运与增强悬浮提示引擎：
   * - 左键拖拽：搬运整组；右键拖拽：搬运半组（⌈n/2⌉）；中键拖拽 或 Alt+左键拖拽：精准搬运 1 个；
   * - Shift+左键 / 双击：快捷整组转移；Shift+右键：快捷转移半组；Alt+左键单击：快捷转移 1 个；
   * - 悬停格子按 Shift+滚轮（或 Alt+滚轮）：每格滚轮精准移走 1 个（不冲突普通滚轮翻页）；
   * - 悬停任意格子 0 延迟浮层显示物品全名、数量、归仓主力箱提示与操作按键。
   */
  private bindItemTransferEvents(): void {
    const parseSource = (el: HTMLElement): TransferSource | null => {
      const kind = el.dataset.gt3dCellKind as 'storage' | 'machine' | undefined;
      const ownerId = el.dataset.gt3dOwner;
      const item = el.dataset.gt3dItem;
      if (!kind || !ownerId || !item) return null;
      return {
        kind,
        ownerId,
        index: Number(el.dataset.gt3dIdx ?? 0),
        side: (el.dataset.gt3dSide as 'in' | 'out' | undefined),
        item,
        n: Number(el.dataset.gt3dN ?? 1),
        entity: el.dataset.gt3dEnt || undefined,
      };
    };

    const doQuickTransfer = (el: HTMLElement, count?: number) => {
      const src = parseSource(el);
      if (!src) return;
      const want = count !== undefined ? Math.max(1, Math.min(src.n, count)) : src.n;
      let res;
      if (src.kind === 'machine') {
        res = transferToStorage(this.bridge, this.currentDim, src, 'inventory', null, want);
      } else if (src.ownerId !== 'inventory') {
        res = transferToStorage(this.bridge, this.currentDim, src, 'inventory', null, want);
      } else {
        const targetId = this.focusedWinId || this.selectedId;
        if (!targetId) {
          this.toast('请先在 3D 地图选中一台机器/箱子，或直接把物品拖到 3D 建筑上', 'info');
          return;
        }
        res = transferTo3DNode(this.bridge, this.currentDim, src, targetId, false, want);
      }
      if (!res.ok) this.toast(res.msg ?? '转移失败', 'err');
      else {
        this.syncLiveState();
        this.refreshBagPanel(true);
        this.refreshAllNodeWindows(true);
        this.refreshInspector(true);
      }
    };

    // 跟踪指针位置（供 R/U 快捷键即时解析）+ 0 延迟增强悬浮提示
    window.addEventListener('pointermove', e => {
      this.pointerPos = { x: e.clientX, y: e.clientY };
    }, { capture: true, passive: true });
    this.rootEl.addEventListener('pointermove', e => {
      this.pointerPos = { x: e.clientX, y: e.clientY };
      if (this.itemDrag?.active) { this.hideItemTooltip(); return; }
      const cellEl = (e.target as HTMLElement | null)?.closest('.gt3d-cell.filled') as HTMLElement | null;
      if (cellEl) { this.showItemTooltip(cellEl, e.clientX, e.clientY); return; }
      const rItemEl = (e.target as HTMLElement | null)?.closest('.gt3d-ritem') as HTMLElement | null;
      if (rItemEl) { this.showRecipeItemTooltip(rItemEl, e.clientX, e.clientY); return; }
      this.hideItemTooltip();
    });

    // 点击图文配方条中的任意原料/产物图标 → 自动填入物品搜索框，高亮 3D 地图中所有存有该物品的箱子/机器！
    this.rootEl.addEventListener('click', e => {
      const fDiscBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gt3d-discard-fluid]');
      if (fDiscBtn) {
        e.stopPropagation();
        const fid = fDiscBtn.dataset.gt3dDiscardFluid!;
        const cid = fDiscBtn.dataset.gt3dDiscardCid!;
        this.openFluidDiscard(fid, cid);
        return;
      }
      const rEl = (e.target as HTMLElement | null)?.closest('.gt3d-ritem') as HTMLElement | null;
      if (!rEl) return;
      const itemId = rEl.dataset.gt3dRitem;
      if (!itemId) return;
      e.stopPropagation();
      const name = this.itemLabel(itemId);
      const next = this.lastItemQuery === name ? '' : name;
      this.bagSearchEl.value = next;
      this.bridge.ui.inventoryQuery = next;
      this.lastItemQuery = next;
      this.applySyncedSearches(true);
      if (next) {
        const hits = this.renderer?.searchMatchIds?.size ?? 0;
        this.toast(`已高亮含「${name}」的容器（本维度 ${hits} 处，再次点击取消）`, hits ? 'ok' : 'info');
      } else {
        this.toast('已取消物品高亮', 'info');
      }
    });
    this.rootEl.addEventListener('pointerleave', () => this.hideItemTooltip());

    // 屏蔽格子右键默认菜单，留给「右键拖半组 / Shift+右键半组快捷转移」
    this.rootEl.addEventListener('contextmenu', e => {
      if ((e.target as HTMLElement | null)?.closest('.gt3d-cell')) {
        e.preventDefault();
      }
    });

    // 悬停格子 + Shift/Alt 滚轮：每格精准转移 1 个
    this.rootEl.addEventListener('wheel', e => {
      const we = e as WheelEvent;
      if (!we.shiftKey && !we.altKey) return;
      const cellEl = (we.target as HTMLElement | null)?.closest('.gt3d-cell.filled') as HTMLElement | null;
      if (!cellEl) return;
      we.preventDefault();
      we.stopPropagation();
      doQuickTransfer(cellEl, 1);
    }, { passive: false });

    // 开始拖拽：左键整组 / 右键半组 / 中键或 Alt+左键 单个
    this.rootEl.addEventListener('pointerdown', e => {
      const pe = e as PointerEvent;
      if (pe.button !== 0 && pe.button !== 1 && pe.button !== 2) return;
      const cellEl = (pe.target as HTMLElement | null)?.closest('.gt3d-cell.filled') as HTMLElement | null;
      if (!cellEl) return;
      const src = parseSource(cellEl);
      if (!src) return;
      pe.stopPropagation();
      if (pe.button === 1) pe.preventDefault();
      this.hideItemTooltip();

      let count = src.n;
      if (!src.entity && src.n > 1) {
        if (pe.button === 2) count = Math.ceil(src.n / 2);          // 右键：半组
        else if (pe.button === 1 || pe.altKey) count = 1;            // 中键或 Alt+左键：1 个
      }

      // Shift+右键短按：直接快捷转半组
      if (pe.button === 2 && pe.shiftKey) {
        pe.preventDefault();
        doQuickTransfer(cellEl, count);
        return;
      }

      this.itemDrag = {
        src,
        count,
        startX: pe.clientX,
        startY: pe.clientY,
        active: false,
        ghostEl: null,
        hoverNodeId: null,
        hoverDropEl: null,
      };
    });

    this.rootEl.addEventListener('click', e => {
      const me = e as MouseEvent;
      const cellEl = (me.target as HTMLElement | null)?.closest('.gt3d-cell.filled') as HTMLElement | null;
      if (!cellEl) return;
      const isMob = window.innerWidth <= 820;
      if (!me.shiftKey && !me.altKey && !isMob) return;
      me.preventDefault();
      me.stopPropagation();
      // 移动端无 Shift/悬停：轻点物品格直接一键快转（进出随身背包/当前窗体）；桌面端 Alt=1个 / Shift=整组
      doQuickTransfer(cellEl, me.altKey ? 1 : undefined);
    });

    this.rootEl.addEventListener('dblclick', e => {
      const cellEl = (e.target as HTMLElement | null)?.closest('.gt3d-cell.filled') as HTMLElement | null;
      if (!cellEl) return;
      e.preventDefault();
      e.stopPropagation();
      doQuickTransfer(cellEl);
    });

    window.addEventListener('pointermove', e => {
      if (this.winDrag) {
        const sr = this.stageEl.getBoundingClientRect();
        const wr = this.winDrag.el.getBoundingClientRect();
        const dx = e.clientX - this.winDrag.startX;
        const dy = e.clientY - this.winDrag.startY;
        const maxL = Math.max(0, sr.width - Math.min(wr.width, 120));
        const maxT = Math.max(0, sr.height - 44);
        this.winDrag.el.style.left = `${Math.max(0, Math.min(maxL, this.winDrag.left + dx))}px`;
        this.winDrag.el.style.top = `${Math.max(0, Math.min(maxT, this.winDrag.top + dy))}px`;
        return;
      }
      const d = this.itemDrag;
      if (!d) return;
      if (!d.active && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 5) {
        d.active = true;
        this.hideItemTooltip();
        const g = document.createElement('div');
        g.className = 'gt3d-drag-ghost';
        const modeTag = d.count < d.src.n ? ` <em style="color:#7ee2a8;font-style:normal">(分出 ${d.count})</em>` : '';
        g.innerHTML = `${this.bridge.itemImage ? this.bridge.itemImage(d.src.item) : ''}<span>${this.esc(this.itemLabel(d.src.item))} × ${d.count}${modeTag}</span><span class="gt3d-sub" id="gt3d-ghost-hint"></span>`;
        document.body.appendChild(g);
        d.ghostEl = g;
      }
      if (!d.active || !d.ghostEl) return;
      d.ghostEl.style.left = `${e.clientX}px`;
      d.ghostEl.style.top = `${e.clientY}px`;

      d.hoverDropEl?.classList.remove('drop-over');
      d.hoverDropEl = null;
      d.hoverNodeId = null;

      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const dropTarget = under?.closest('[data-gt3d-drop-trash],.gt3d-cell,[data-gt3d-drop-fluid],[data-gt3d-drop-storage]') as HTMLElement | null;
      const hintEl = d.ghostEl.querySelector('#gt3d-ghost-hint') as HTMLElement | null;

      if (dropTarget) {
        dropTarget.classList.add('drop-over');
        d.hoverDropEl = dropTarget;
        d.ghostEl.classList.add('target-ok');
        if (hintEl) hintEl.textContent = dropTarget.hasAttribute('data-gt3d-drop-trash') ? '→ 松手确认丢弃' : '→ 放入此格';
      } else if (under === this.canvasEl && this.renderer && this.scene) {
        const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
        if (hit) {
          d.hoverNodeId = hit.id;
          const nm = this.scene.meta.get(hit.id);
          const label = nm?.customLabel || (nm ? this.itemLabel(nm.gtType) : hit.id);
          this.renderer.selectedId = hit.id;
          this.needsRebuild = true;
          d.ghostEl.classList.add('target-ok');
          if (hintEl) hintEl.textContent = `→ 投放到「${label}」`;
        } else if (d.src.entity && this.workshop.deployable(d.src.item)) {
          const cell = this.renderer.pickCell(e.clientX, e.clientY);
          const ok = cell && this.canDropAt(cell.x, cell.y, d.src.item);
          d.ghostEl.classList.toggle('target-ok', !!ok);
          if (hintEl) hintEl.textContent = ok ? `→ 摆放到 (${cell.x}, ${cell.y})` : '请选择己方空地';
        } else {
          d.ghostEl.classList.remove('target-ok');
          if (hintEl) hintEl.textContent = '';
        }
      } else {
        d.ghostEl.classList.remove('target-ok');
        if (hintEl) hintEl.textContent = '';
      }
    });

    const finishDrag = (e: PointerEvent) => {
      if (this.winDrag) this.winDrag = null;
      const d = this.itemDrag;
      if (!d) return;
      this.itemDrag = null;
      d.hoverDropEl?.classList.remove('drop-over');
      d.ghostEl?.remove();
      if (!d.active || !this.open || e.type === 'pointercancel') return;

      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const trashTarget = under?.closest('[data-gt3d-drop-trash]') as HTMLElement | null;
      const cellTarget = under?.closest('.gt3d-cell') as HTMLElement | null;
      const fluidTarget = under?.closest('[data-gt3d-drop-fluid]') as HTMLElement | null;
      const storageArea = under?.closest('[data-gt3d-drop-storage]') as HTMLElement | null;

      if (trashTarget) {
        this.openItemDiscardConfirm(d.src, d.count);
        return;
      }

      let res: { ok: boolean; msg?: string } | null = null;
      if (cellTarget) {
        const tk = cellTarget.dataset.gt3dCellKind;
        const tOwner = cellTarget.dataset.gt3dOwner!;
        const tIdx = Number(cellTarget.dataset.gt3dIdx ?? 0);
        if (tk === 'storage') {
          res = transferToStorage(this.bridge, this.currentDim, d.src, tOwner, tIdx, d.count);
        } else if (tk === 'machine') {
          const tSide = (cellTarget.dataset.gt3dSide as 'in' | 'out') || 'in';
          res = transferToMachineSlot(this.bridge, this.currentDim, d.src, tOwner, tSide, tIdx, d.count);
        }
      } else if (fluidTarget) {
        const tNode = fluidTarget.dataset.gt3dDropFluid!;
        const tFluid = fluidTarget.dataset.gt3dFluidId || undefined;
        const tSlot = fluidTarget.dataset.gt3dFluidSlot !== undefined ? Number(fluidTarget.dataset.gt3dFluidSlot) : null;
        res = transferFluidCarrier(this.bridge, this.currentDim, d.src, tNode, tFluid, tSlot, e.ctrlKey);
      } else if (storageArea) {
        res = transferToStorage(this.bridge, this.currentDim, d.src, storageArea.dataset.gt3dDropStorage!, null, d.count);
      } else if (under === this.canvasEl && this.renderer && this.scene) {
        const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
        if (hit) {
          res = transferTo3DNode(this.bridge, this.currentDim, d.src, hit.id, e.ctrlKey, d.count);
          if (res.ok) {
            const nm = this.scene.meta.get(hit.id);
            const label = nm?.customLabel || (nm ? this.itemLabel(nm.gtType) : hit.id);
            this.toast(`已投放 ${this.itemLabel(d.src.item)} × ${d.count} → ${label}`, 'ok');
          }
        } else if (d.src.entity && this.workshop.deployable(d.src.item)) {
          const cell = this.renderer.pickCell(e.clientX, e.clientY);
          if (!cell || !this.canDropAt(cell.x, cell.y, d.src.item)) {
            this.toast('请选择己方领地内的空地', 'err'); return;
          }
          const off = this.getMpAdapter()?.getLocalOffset?.(this.currentDim) ?? { gx: 0, gy: 0 };
          const dep = liveDeployEntity(this.bridge, this.currentDim, d.src.entity, cell.x - off.gx, cell.y - off.gy);
          if (dep.ok) {
            this.afterWorkshopAction(dep.id, false);
            this.toast(`已摆放 ${this.esc(this.itemLabel(d.src.item))}`, 'ok');
          } else this.toast(this.esc(dep.msg || '摆放失败'), 'err');
          return;
        }
      }

      if (res) {
        if (!res.ok) this.toast(res.msg ?? '搬运失败', 'err');
        this.syncLiveState();
        this.refreshBagPanel(true);
        this.refreshAllNodeWindows(true);
        this.refreshInspector(true);
      }
    };
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  }

  private portFilterMarkup(ports: ReturnType<NonNullable<GtIdleLiveBridge['Game']['ports']>>): string {
    if (!ports.length || !this.bridge.filterDialog) return '';
    const groups = ['in', 'out'].map(direction => {
      const group = ports.filter(p => p.direction === direction);
      if (!group.length) return '';
      const label = direction === 'in' ? '输入' : '输出';
      const names = group.map(p => p.kind === 'item' ? '物品' : p.fluid ? this.itemLabel(p.fluid) : '流体');
      // 同方向的同名接口按游戏顺序编号，触屏也能直接区分。
      const counts = new Map<string, number>();
      for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
      const seen = new Map<string, number>();
      const chips = group.map((p, i) => {
        const name = names[i];
        const index = (seen.get(name) ?? 0) + 1;
        seen.set(name, index);
        const text = counts.get(name)! > 1 ? `${name} ${index}` : name;
        const item = p.kind === 'item';
        const tip = this.esc(`${label} · ${item ? '' : '流体 '}${text}（${p.key}）`);
        const icon = item
          ? '<path d="M8 1 14.5 4.5V11.5L8 15 1.5 11.5V4.5Z M1.5 4.5 8 8 14.5 4.5 M8 8V15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>'
          : '<path fill="currentColor" d="M8 1C6 4 2.8 7.2 2.8 10a5.2 5.2 0 1 0 10.4 0C13.2 7.2 10 4 8 1ZM5 9a.7.7 0 0 1 1.4 0q0 1.7 1.4 2.4a.7.7 0 0 1-.6 1.3Q5 11.7 5 9Z" fill-rule="evenodd"/>';
        return `<button type="button" class="gt3d-port-chip" data-pkey="${this.esc(p.key)}" data-kind="${p.kind}" title="${tip}" aria-label="${tip}">
          <svg aria-hidden="true" viewBox="0 0 16 16">${icon}</svg><span>${this.esc(text)}</span>
        </button>`;
      }).join('');
      return `<div class="gt3d-port-group" data-direction="${direction}" role="group" aria-label="${label}">
        <span class="gt3d-port-label"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 10v3.5h12V10 M8 2v8 ${direction === 'in' ? 'M4.5 6.5 8 10l3.5-3.5' : 'M4.5 5.5 8 2l3.5 3.5'}"/>
        </svg>${label}</span>
        <div class="gt3d-port-list">${chips}</div>
      </div>`;
    });
    return `<div class="gt3d-sec gt3d-ports"><h4>端口过滤</h4>${groups.join('')}</div>`;
  }

  /**
   * 仅首次构建单个非遮罩可拖拽节点窗体 DOM 骨架（不再内置重复背包，直接与 B 键背包及其他节点窗体互通拖拽）。
   */
  private buildNodeWindowShell(win: NodeWindow): void {
    if (!this.scene) return;
    const id = win.id;
    const sc = this.scene;
    const nm = sc.meta.get(id);
    if (!nm) return;

    const rawNode = this.bridge.Game.node(id) as Record<string, any> | null;
    const isDevice = nm.entityKind === 'device';
    const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
    const isItemContainer = !isDevice && !!itemDef.slots;
    const baseName = itemDef.name || nm.spec.name;
    const title = nm.customLabel
      ? `${nm.customLabel} · ${baseName} (${id})`
      : baseName + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : '');
    const iconHtml = this.bridge.itemImage ? this.bridge.itemImage(nm.gtType) : '';

    const ports = this.bridge.Game.ports ? this.bridge.Game.ports(id) : [];
    const filterablePorts = ports.filter(p => p.kind === 'item' || p.kind === 'pipe');
    const isDrawer = /^oakDrawer/.test(nm.gtType);
    const orderPanel = isDevice && !!this.bridge.Game.orderSlots;
    const hasCircuit = isDevice && rawNode?.config && typeof rawNode.config.circuit === 'number';
    const slotsCap = isDevice && rawNode && this.bridge.Game.itemSlots ? this.bridge.Game.itemSlots(rawNode) : { in: 0, out: 0 };

    win.el.innerHTML = `
      <div class="gt3d-win-mob-handle" aria-hidden="true"><i></i></div>
      <div class="gt3d-win-head" data-role="head">
        ${iconHtml}
        <div style="flex:1;min-width:0">
          <div class="gt3d-win-title" data-role="title">${this.esc(title)}</div>
          <div class="gt3d-sub" data-role="sub"></div>
        </div>
        <button type="button" class="gt3d-btn gt3d-mob-only" data-role="mob-bag" style="padding:3px 8px;font-size:11px">🎒背包</button>
        <button type="button" class="gt3d-btn" data-role="rename-btn" title="修改自定义名称（最多 24 字符，留空恢复默认）" style="padding:2px 7px;font-size:11px">改名</button>
        <button type="button" class="gt3d-btn" data-role="close" style="padding:2px 8px;font-size:11.5px">×</button>
      </div>
      <div class="gt3d-rename-bar" data-role="rename-bar" style="display:none;padding:6px 12px 0;margin:0">
        <input type="text" maxlength="24" data-role="rename-input" placeholder="输入新名称（留空恢复默认）" />
        <button type="button" class="gt3d-btn active" data-role="rename-save" style="padding:2px 8px;font-size:11.5px">保存</button>
        <button type="button" class="gt3d-btn" data-role="rename-cancel" style="padding:2px 7px;font-size:11.5px">取消</button>
      </div>
      <div class="gt3d-win-body">
        ${isDevice ? `
          <div>
            <div class="gt3d-row"><span>当前进度</span><span data-role="pct">0%</span></div>
            <div class="gt3d-meter"><i data-role="pct-bar" style="width:0%"></i></div>
            <div data-role="eu-wrap" style="display:none">
              <div class="gt3d-row" style="margin-top:5px"><span>内部电量</span><span data-role="eu"></span></div>
              <div class="gt3d-meter energy"><i data-role="eu-bar" style="width:0%"></i></div>
            </div>
            <div data-role="recipe-txt" style="display:none"></div>
          </div>
        ` : ''}

        <div class="gt3d-actions gt3d-win-acts">
          ${isDevice ? '<button type="button" class="gt3d-btn" data-role="pause">暂停机器</button>' : ''}
          ${isDevice && slotsCap.out > 0 ? '<button type="button" class="gt3d-btn" data-role="takeall">全部取出</button>' : ''}
          ${isDevice && nm.gtType !== 'bench' && !orderPanel && (this.bridge.factoryRecipePicker || this.bridge.recipeDialog) ? '<button type="button" class="gt3d-btn" data-role="recipe">配方/下单</button>' : ''}
          ${isItemContainer ? '<button type="button" class="gt3d-btn" data-role="sort">整理容器</button>' : ''}
          ${this.bridge.configDialog ? '<button type="button" class="gt3d-btn" data-role="cfg">端口与配置</button>' : ''}
          ${isDrawer && this.bridge.drawerUpgradeDialog ? '<button type="button" class="gt3d-btn" data-role="drawer">抽屉升级</button>' : ''}
          <button type="button" class="gt3d-btn" data-role="pack">回收</button>
          <button type="button" class="gt3d-btn danger" data-role="dismantle">拆除</button>
          <button type="button" class="gt3d-btn" data-role="board2d">2D画布</button>
          ${this.bridge.focusEntity ? '<button type="button" class="gt3d-btn" data-role="focus2d">设备/存储</button>' : ''}
        </div>

        ${hasCircuit ? `
          <div class="gt3d-row" style="align-items:center">
            <span>编程电路</span>
            <span style="display:flex;gap:6px;align-items:center">
              <input data-role="circuit" class="gt3d-num-input" type="number" min="0" max="24" value="${rawNode!.config.circuit}" />
              <button type="button" class="gt3d-btn" data-role="circuit-apply" style="padding:2px 8px">应用</button>
            </span>
          </div>
        ` : ''}

        <div class="gt3d-sec" data-role="fluids-sec" style="margin-top:0;display:none">
          <div class="gt3d-sec-head"><h4>流体槽（拖入桶/单元装卸）</h4></div>
          <div data-role="fluids"></div>
        </div>

        ${isItemContainer ? `
          <div class="gt3d-sec" style="margin-top:0">
            <div class="gt3d-sec-head">
              <h4 data-role="items-title">容器格子</h4>
              <span class="gt3d-sub gt3d-desk-hint">可跨窗体/背包互拖</span>
              <span class="gt3d-sub gt3d-mob-only">轻点物品一键取出</span>
            </div>
            <div class="gt3d-cell-grid" data-role="items" data-gt3d-drop-storage="${this.esc(id)}"></div>
          </div>
        ` : (isDevice && (slotsCap.in > 0 || slotsCap.out > 0)) ? `
          <div class="gt3d-sec" style="margin-top:0">
            <div class="gt3d-sec-head">
              <h4>物品槽</h4>
              <span class="gt3d-sub gt3d-mob-only">轻点一键取/放</span>
            </div>
            ${slotsCap.in > 0 ? '<div class="gt3d-sub" style="margin-bottom:3px">输入格</div><div class="gt3d-cell-grid compact" data-role="in"></div>' : ''}
            ${slotsCap.out > 0 ? '<div class="gt3d-sub" style="margin:6px 0 3px">输出格</div><div class="gt3d-cell-grid compact" data-role="out"></div>' : ''}
          </div>
        ` : ''}

        ${this.portFilterMarkup(filterablePorts)}
      </div>
    `;

    const q = (role: string) => win.el.querySelector(`[data-role="${role}"]`);
    if (orderPanel) {
      const root = q('recipe-txt') as HTMLElement;
      root.style.display = '';
      win.orders = new MachineOrderPanel(root, id, this.bridge, {
        recipe: (rid, title, preview) => this.renderRecipeBarHtml(rid, title, preview),
        dialog: trigger => this.openNativeDialog(trigger),
        notify: message => this.toast(message, 'info'),
        leave: () => this.close(),
      });
    }

    // 标题栏自由拖拽移动窗体
    q('head')?.addEventListener('pointerdown', e => {
      if (window.innerWidth <= 820) return;
      const pe = e as PointerEvent;
      if ((pe.target as HTMLElement).tagName === 'BUTTON' || pe.button !== 0) return;
      this.startWindowDrag(win.el, pe);
    });
    // 手机端：点击窗体内的「🎒背包」在窗体和背包抽屉间平滑切换，避免重叠遮挡
    q('mob-bag')?.addEventListener('click', () => {
      this.toggleBag(!this.bagOpen);
    });
    const renameBar = q('rename-bar') as HTMLElement | null;
    const renameInput = q('rename-input') as HTMLInputElement | null;
    const openWinRename = () => {
      if (!renameBar || !renameInput) return;
      renameInput.value = this.scene?.meta.get(id)?.customLabel ?? '';
      renameBar.style.display = 'flex';
      renameInput.focus();
      renameInput.select();
    };
    const closeWinRename = () => {
      if (renameBar) renameBar.style.display = 'none';
    };
    q('rename-btn')?.addEventListener('click', () => {
      if (renameBar?.style.display === 'flex') closeWinRename();
      else openWinRename();
    });
    q('rename-save')?.addEventListener('click', () => {
      if (renameInput && this.commitRename(id, renameInput.value)) closeWinRename();
    });
    q('rename-cancel')?.addEventListener('click', closeWinRename);
    renameInput?.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.commitRename(id, renameInput.value)) closeWinRename();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeWinRename();
      }
    });
    q('close')?.addEventListener('click', () => this.closeNodeWindow(id));
    q('pause')?.addEventListener('click', () => {
      const paused = liveTogglePause(this.bridge, id);
      this.syncLiveState();
      this.updateNodeWindow(win, true);
      this.toast(paused ? '已暂停' : '已启动', 'info');
    });
    q('takeall')?.addEventListener('click', () => {
      const r = takeAllMachineOutputs(this.bridge, this.currentDim, id);
      if (!r.ok) this.toast(r.msg ?? '取出失败', 'err');
      else { this.syncLiveState(); this.refreshBagPanel(true); this.updateNodeWindow(win, true); this.toast(r.msg ?? '已取出产物', 'ok'); }
    });
    q('sort')?.addEventListener('click', () => {
      const r = organizeLiveStorage(this.bridge, this.currentDim, id);
      if (!r.ok) this.toast(r.msg ?? '整理失败', 'err');
      else { this.syncLiveState(); this.updateNodeWindow(win, true); this.toast('已整理容器', 'ok'); }
    });
    q('pack')?.addEventListener('click', () => this.packNode(id));
    q('dismantle')?.addEventListener('click', () => this.confirmRemoval(id));
    q('recipe')?.addEventListener('click', () => {
      this.openNativeDialog(() => {
        if (this.bridge.factoryRecipePicker) this.bridge.factoryRecipePicker(id, false, false);
        else this.bridge.recipeDialog?.(id);
      });
    });
    q('cfg')?.addEventListener('click', () => {
      this.openNativeDialog(() => this.bridge.configDialog?.(id));
    });
    q('drawer')?.addEventListener('click', () => {
      this.openNativeDialog(() => this.bridge.drawerUpgradeDialog?.(id));
    });
    q('board2d')?.addEventListener('click', () => {
      void this.navigateHere(id,'board2d');
    });
    q('focus2d')?.addEventListener('click', () => {
      void this.navigateHere(id,'entity');
    });
    q('circuit-apply')?.addEventListener('click', () => {
      const inp = q('circuit') as HTMLInputElement | null;
      const val = Number(inp?.value);
      if (!Number.isInteger(val) || val < 0 || val > 24) { this.toast('电路号须在 0–24 之间', 'err'); return; }
      this.bridge.attempt(() => {
        const cur = this.bridge.Game.node(id) as Record<string, any> | null;
        if (this.bridge.Game.setCircuit) this.bridge.Game.setCircuit(id, val);
        else if (cur?.config) cur.config.circuit = val;
      });
      this.toast(`已设置编程电路 #${val}`, 'ok');
      this.updateNodeWindow(win, true);
    });
    win.el.querySelectorAll<HTMLButtonElement>('[data-pkey]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.pkey!;
        this.openNativeDialog(() => {
          this.bridge.filterDialog?.(id, key);
          if (nm.entityKind === 'container' && filterablePorts.some(p => p.key === key && p.kind === 'item')) {
            prioritizeContainerItems(this.bridge, id);
          }
        });
      });
    });
  }

  /** 原地增量更新单个悬浮窗体的进度、电量、流体条和物品格（零闪烁、多窗口互不干扰） */
  private updateNodeWindow(win: NodeWindow, force: boolean): void {
    if (!this.scene) return;
    const id = win.id;
    const sc = this.scene;
    const m = sc.state.nodes.find(x => x.id === id);
    const nm = sc.meta.get(id);
    if (!m || !nm) { this.closeNodeWindow(id); return; }

    const rawNode = this.bridge.Game.node(id) as Record<string, any> | null;
    const isDevice = nm.entityKind === 'device';
    const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
    const isItemContainer = !isDevice && !!itemDef.slots;
    const q = (role: string) => win.el.querySelector(`[data-role="${role}"]`);

    const titleEl = q('title');
    if (titleEl) {
      const baseName = itemDef.name || nm.spec.name;
      const nextTitle = nm.customLabel
        ? `${nm.customLabel} · ${baseName} (${id})`
        : baseName + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : '');
      if (titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;
    }
    const subEl = q('sub');
    if (subEl) setText(subEl, `${id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${nm.statusText}`);

    if (isDevice) {
      let progressPct = 0;
      const jobs = this.bridge.Game.state.jobs as { machines?: string[]; total: number; remaining: number }[] | undefined;
      const active = jobs?.find(j => j.machines?.includes(id)) ?? rawNode?.active;
      if (active && active.total > 0) {
        progressPct = Math.max(0, Math.min(100, (1 - active.remaining / active.total) * 100));
      } else if (typeof rawNode?.progress === 'number') {
        progressPct = Math.max(0, Math.min(100, rawNode.progress * 100));
      }
      const pctEl = q('pct');
      const pctBar = q('pct-bar') as HTMLElement | null;
      if (pctEl) setText(pctEl, `${progressPct.toFixed(0)}%`);
      if (pctBar) pctBar.style.width = `${progressPct}%`;

      const maxEu = (this.bridge.Game.energyCapacity && rawNode && itemDef.voltage)
        ? this.bridge.Game.energyCapacity(rawNode)
        : 0;
      const euWrap = q('eu-wrap') as HTMLElement | null;
      if (euWrap) {
        if (maxEu > 0) {
          euWrap.style.display = '';
          const euPct = Math.max(0, Math.min(100, ((nm.energy || 0) / maxEu) * 100));
          const euEl = q('eu');
          const euBar = q('eu-bar') as HTMLElement | null;
          if (euEl) setText(euEl, `${Math.round(nm.energy)} / ${Math.round(maxEu)} EU`);
          if (euBar) euBar.style.width = `${euPct}%`;
        } else {
          euWrap.style.display = 'none';
        }
      }
      const recEl = q('recipe-txt') as HTMLElement | null;
      if (win.orders && rawNode) win.orders.sync(rawNode as OrderDevice);
      else if (recEl) this.syncRecipe(recEl, nm.lastRecipe);
      const pauseBtn = q('pause');
      if (pauseBtn) setText(pauseBtn, rawNode?.paused ? '启动机器' : '暂停机器');
    }

    if (this.itemDrag?.active) return;

    const nodeCells = isItemContainer ? getDisplayCells(this.bridge, id, this.currentDim) : [];
    const inCells = isDevice ? machineRows(this.bridge, rawNode, 'in') : [];
    const outCells = isDevice ? machineRows(this.bridge, rawNode, 'out') : [];
    const fluidRows = Object.entries(nm.fluids).slice(0, 12);
    const mFluidSlots = isDevice && rawNode && this.bridge.Game.machineFluidSlots ? this.bridge.Game.machineFluidSlots(rawNode)?.slots ?? [] : [];

    const contentSig = this.lastItemQuery + '|' + JSON.stringify([
      nodeCells, inCells, outCells, fluidRows, mFluidSlots,
    ]);

    if (!force && contentSig === win.lastItemsSig) return;
    win.lastItemsSig = contentSig;

    const fSec = q('fluids-sec') as HTMLElement | null;
    const fEl = q('fluids');
    const isTank = !isDevice && !!itemDef.volume;
    const tankCap = (isTank && rawNode && this.bridge.Game.fluidStorageInfo)
      ? this.bridge.Game.fluidStorageInfo(rawNode).capacity
      : (itemDef.volume || 16000);
    if (fSec && fEl) {
      const fluids = mFluidSlots.length
        ? mFluidSlots.map((s, slot) => ({ ...s, slot }))
        : isTank && !fluidRows.length ? [{ fluid: '', n: 0, capacity: tankCap }]
        : fluidRows.map(([fluid, n]) => ({ fluid, n, capacity: tankCap }));
      fSec.style.display = fluids.length ? '' : 'none';
      syncFluids(fEl, this.bridge, id, fluids, false, isTank);
    }

    if (isItemContainer) {
      const iTitle = q('items-title');
      const iEl = q('items');
      const used = this.bridge.Game.storage?.(id, this.currentDim)?.used ?? nodeCells.filter(r => r.cell).length;
      if (iTitle) setText(iTitle, `容器格子（${used} / ${itemDef.slots}）`);
      syncGrid(iEl, this.bridge, id, nodeCells, this.lastItemQuery.trim());
    } else if (isDevice) {
      const inEl = q('in');
      const outEl = q('out');
      syncGrid(inEl, this.bridge, id, inCells, this.lastItemQuery.trim(), 'in');
      syncGrid(outEl, this.bridge, id, outCells, this.lastItemQuery.trim(), 'out');
    }
  }

  /** 与 GTIdle 原版一致的维度图标（主世界草方块 / 下界地狱岩 / 花园传送门 / 末地石 / 月球火箭） */
  private dimIconHtml(dimId: string): string {
    if (dimId === 'overworld') {
      if (this.bridge.tabItemIcon) return this.bridge.tabItemIcon('world');
    } else if (dimId === 'nether' || dimId === 'end') {
      if (this.bridge.dimensionBlockIcon) return this.bridge.dimensionBlockIcon(dimId);
      if (this.bridge.tabItemIcon) return this.bridge.tabItemIcon(dimId);
    } else if (dimId === 'garden' || /^garden\d+$/.test(dimId)) {
      if (this.bridge.itemImage) return this.bridge.itemImage('gardenPortal');
    } else if (dimId === 'moon') {
      if (this.bridge.itemImage) return this.bridge.itemImage('rocket');
    }
    return '';
  }

  private renderDimButtons(): void {
    if (!this.scene) return;
    const visiting = this.getMpAdapter()?.getVisitingBanner?.() ?? null;
    const dims = visiting ? [null, ...this.scene.dims] : this.scene.dims;
    syncRows(this.dimsEl, dims, d => d ? `dim:${d.id}` : 'visit', d => {
      const btn = document.createElement('button');
      btn.type = 'button';
      if (d) {
        btn.className = 'gt3d-btn gt3d-dim-btn';
        btn.dataset.dim = d.id;
        btn.insertAdjacentHTML('afterbegin', this.dimIconHtml(d.id));
        btn.append(document.createElement('span'));
      } else {
        btn.className = 'gt3d-btn active';
        btn.id = 'gt3d-leave-visit';
        btn.style.background = 'rgba(28,58,42,0.92)';
      }
      btn.addEventListener('click', () => {
        this.getMpAdapter()?.onLeaveVisiting?.();
        if (d) this.switchToDimension(d.id, null);
        else this.rebuildFromLive(true);
      });
      return btn;
    }, (btn, d) => {
      if (d) {
        btn.classList.toggle('active', !visiting && d.id === this.currentDim);
        setText(btn.lastElementChild, `${d.label} (${d.count})`);
      } else if (visiting) {
        btn.style.borderColor = visiting.color;
        setText(btn, `🌿 正在参观 ${visiting.ownerName} 的${visiting.label} · 点击返回`);
      }
    });
  }

  private toggleDiag(force?: boolean): void {
    this.diagOpen = force !== undefined ? force : !this.diagOpen;
    this.diagEl.classList.toggle('open', this.diagOpen);
    this.diagBtnEl.classList.toggle('active', this.diagOpen);
    if (this.diagOpen) {
      this.lastDiagSig = '';
      this.refreshDiagnostics(true);
    }
  }

  private toggleChangelog(force?: boolean): void {
    this.changelogOpen = force !== undefined ? force : !this.changelogOpen;
    this.changelogMaskEl.classList.toggle('open', this.changelogOpen);
    this.verBtnEl.classList.toggle('active', this.changelogOpen);
  }

  private closeConfirmDialog(): void {
    this.confirmOpen = false;
    this.confirmMaskEl.classList.remove('open');
    this.confirmMaskEl.innerHTML = '';
  }

  /** 液体容器丢弃入口：优先调用 GTIdle 原生 fluidDiscardDialog（浮在 3D 上方），不可用时退回内置二次确认弹窗 */
  private openFluidDiscard(fluidId: string, containerId: string): void {
    if (this.bridge.fluidDiscardDialog) {
      // 原版 fluidDiscardDialog 内部读取 ui.invDim，先同步为当前 3D 维度防止跨维丢错
      this.bridge.ui.invDim = this.currentDim;
      this.bridge.ui.dim = this.currentDim;
      this.bridge.Game.setDimension?.(this.currentDim);
      this.openNativeDialog(() => this.bridge.fluidDiscardDialog!(fluidId, containerId));
      return;
    }
    const c = this.bridge.Game.storageEntity?.(containerId) as { fluids?: Record<string, number> } | null;
    const avail = c?.fluids?.[fluidId] ?? 0;
    if (!(avail > 0)) { this.toast('该储罐中没有该流体', 'info'); return; }
    const name = this.itemLabel(fluidId);
    this.confirmOpen = true;
    this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认丢弃 ${this.esc(name)}</h3>
        <p>仅丢弃储罐 <b>#${this.esc(containerId.slice(1))}</b> 内的流体（当前 <b>${Math.floor(avail)} mB</b>）。此操作不可撤销。</p>
        <div class="gt3d-confirm-qty">
          <input type="number" class="gt3d-num-input" id="gt3d-cf-qty" min="1" max="${Math.floor(avail)}" step="1" value="${Math.floor(avail)}" />
          <button type="button" class="gt3d-btn" id="gt3d-cf-all">全部</button>
        </div>
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">确认丢弃</button>
        </div>
      </div>
    `;
    this.confirmMaskEl.classList.add('open');
    let useAll = true;
    const qtyInp = this.confirmMaskEl.querySelector('#gt3d-cf-qty') as HTMLInputElement;
    qtyInp.addEventListener('input', () => { useAll = false; });
    qtyInp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') this.closeConfirmDialog(); });
    this.confirmMaskEl.querySelector('#gt3d-cf-all')!.addEventListener('click', () => { useAll = true; qtyInp.value = String(Math.floor(avail)); });
    this.confirmMaskEl.querySelector('#gt3d-cf-cancel')!.addEventListener('click', () => this.closeConfirmDialog());
    this.confirmMaskEl.querySelector('#gt3d-cf-ok')!.addEventListener('click', () => {
      const amt: number | 'all' = useAll ? 'all' : Number(qtyInp.value);
      const res = discardContainerFluid(this.bridge, this.currentDim, containerId, fluidId, amt);
      this.closeConfirmDialog();
      if (!res.ok) { this.toast(res.msg ?? '丢弃流体失败', 'err'); return; }
      this.syncLiveState();
      this.refreshAllNodeWindows(true);
      this.refreshInspector(true);
      this.toast(`已丢弃 ${name}`, 'ok');
    });
  }

  /** 物品拖入垃圾桶后的二次确认弹窗（支持确认/调整丢弃数量，防止误丢贵重物品或带液桶） */
  private openItemDiscardConfirm(src: TransferSource, defaultCount: number): void {
    const name = this.itemLabel(src.item);
    const ent = src.entity ? this.bridge.Game.storageEntity?.(src.entity) : null;
    const bucketContent = ent?.content as { id: string; n: number } | undefined;
    const bucketNote = bucketContent && bucketContent.n > 0
      ? `（桶内 <b>${Math.floor(bucketContent.n)} mB ${this.esc(this.itemLabel(bucketContent.id))}</b> 也会一并永久销毁）`
      : '';
    const maxN = Math.max(1, src.n);
    const initN = Math.max(1, Math.min(maxN, defaultCount));
    const canPickQty = !src.entity && maxN > 1;
    this.confirmOpen = true;
    this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认丢弃物品？</h3>
        <p>即将永久丢弃 <b>${this.esc(name)}</b> × <b id="gt3d-cf-preview-n">${initN}</b>${bucketNote}。丢弃后无法找回。</p>
        ${canPickQty ? `
          <div class="gt3d-confirm-qty">
            <input type="number" class="gt3d-num-input" id="gt3d-cf-qty" min="1" max="${maxN}" step="1" value="${initN}" />
            <button type="button" class="gt3d-btn" id="gt3d-cf-half">半组</button>
            <button type="button" class="gt3d-btn" id="gt3d-cf-all">整格(${maxN})</button>
          </div>
        ` : ''}
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">确认永久丢弃</button>
        </div>
      </div>
    `;
    this.confirmMaskEl.classList.add('open');
    const qtyInp = this.confirmMaskEl.querySelector('#gt3d-cf-qty') as HTMLInputElement | null;
    const previewN = this.confirmMaskEl.querySelector('#gt3d-cf-preview-n');
    const syncPreview = () => {
      if (qtyInp && previewN) {
        const v = Math.max(1, Math.min(maxN, Math.floor(Number(qtyInp.value) || 1)));
        previewN.textContent = String(v);
      }
    };
    qtyInp?.addEventListener('input', syncPreview);
    qtyInp?.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') this.closeConfirmDialog(); });
    this.confirmMaskEl.querySelector('#gt3d-cf-half')?.addEventListener('click', () => { if (qtyInp) { qtyInp.value = String(Math.ceil(maxN / 2)); syncPreview(); } });
    this.confirmMaskEl.querySelector('#gt3d-cf-all')?.addEventListener('click', () => { if (qtyInp) { qtyInp.value = String(maxN); syncPreview(); } });
    this.confirmMaskEl.querySelector('#gt3d-cf-cancel')!.addEventListener('click', () => this.closeConfirmDialog());
    const okBtn = this.confirmMaskEl.querySelector('#gt3d-cf-ok') as HTMLButtonElement;
    okBtn.addEventListener('click', () => {
      const want = qtyInp ? Math.max(1, Math.min(maxN, Math.floor(Number(qtyInp.value) || 1))) : initN;
      const res = discardTransferSource(this.bridge, this.currentDim, src, want);
      this.closeConfirmDialog();
      if (!res.ok) { this.toast(res.msg ?? '丢弃失败', 'err'); return; }
      this.syncLiveState();
      this.refreshBagPanel(true);
      this.refreshAllNodeWindows(true);
      this.refreshInspector(true);
      this.toast(`已丢弃 ${name} × ${want}`, 'ok');
    });
  }

  private renderChangelogBody(container: HTMLElement): void {
    container.innerHTML = PLUGIN_CHANGELOG.map((entry, idx) => `
      <section class="gt3d-cl-entry ${idx === 0 ? 'current' : ''}">
        <div class="gt3d-cl-ver-row">
          <span class="gt3d-cl-ver">v${entry.version}</span>
          ${idx === 0 ? '<span class="gt3d-cl-cur">当前版本</span>' : ''}
          <span class="gt3d-cl-date">${entry.date}</span>
        </div>
        <ul class="gt3d-cl-list">
          ${entry.highlights.map(item => `<li>${item}</li>`).join('')}
        </ul>
      </section>
    `).join('');
  }

  private flyToNode(id: string): void {
    void this.navigateHere(id,'scene3d');
  }

  private renderSearchDropdown(open: boolean): void {
    if (!open || !this.scene) {
      this.searchDropEl.classList.remove('open');
      return;
    }
    const fq = this.lastMachineQuery.trim();
    if (!fq) {
      this.searchDropEl.classList.remove('open');
      return;
    }
    const sc = this.scene;
    // 优先匹配本维度产线编组（支持直接搜「聚乙烯」「硫酸」「矿物」一键飞跃整组）
    const lowQ = fq.toLowerCase();
    const groupMatches = getLiveBoardGroups(this.bridge, this.currentDim).filter(g => {
      if (g.name.toLowerCase().includes(lowQ)) return true;
      const scFn = this.bridge.Search?.score;
      return typeof scFn === 'function' ? scFn(fq, g.name) > 0 : false;
    }).slice(0, 8);
    const matches = sc.state.nodes.filter(n => {
      const nm = sc.meta.get(n.id);
      return nm ? matchesNodeQuery(this.bridge, nm, fq) : false;
    }).slice(0, 24);

    const groupHtml = groupMatches.map(g => `
      <div class="gt3d-item" data-sgroup="${this.esc(g.id)}" style="border-left-color:${this.esc(g.color)}">
        <span style="display:inline-flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
          <span class="gt3d-zone-dot" style="--zc:${this.esc(g.color)}"></span>
          <b>编组</b> ${this.esc(g.name)}
        </span>
        <span class="cnt">${g.members.length} 台</span>
      </div>
    `).join('');
    const nodeHtml = matches.map(m => {
          const nm = sc.meta.get(m.id)!;
          const base = this.itemLabel(nm.gtType) || nm.spec.name;
          const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
          const warn = m.status === 'no-power' || m.status === 'output-full' || m.status === 'no-input';
          return `<div class="gt3d-item ${warn ? 'warn' : ''}" data-sdrop="${m.id}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <span class="cnt">${this.esc(m.id)}</span>
          </div>`;
        }).join('');

    this.searchDropEl.innerHTML = (groupHtml || nodeHtml)
      ? (groupHtml + nodeHtml)
      : '<div class="gt3d-hint" style="margin:4px">当前维度无匹配编组或机器</div>';

    this.searchDropEl.querySelectorAll<HTMLElement>('[data-sgroup]').forEach(el => {
      el.addEventListener('click', () => {
        this.flyToGroup(el.dataset.sgroup!);
        this.searchDropEl.classList.remove('open');
        if (this.mobileSearchOpen) this.setMobileMachineSearchOpen(false);
      });
    });
    this.searchDropEl.querySelectorAll<HTMLElement>('[data-sdrop]').forEach(el => {
      el.addEventListener('click', () => {
        this.flyToNode(el.dataset.sdrop!);
        this.searchDropEl.classList.remove('open');
        if (this.mobileSearchOpen) this.setMobileMachineSearchOpen(false);
      });
    });
    this.searchDropEl.classList.add('open');
  }

  private refreshHUD(): void {
    if (!this.scene) return;
    const sc = this.scene;
    const dimLabel = sc.dims.find(d => d.id === sc.dim)?.label ?? sc.dim;
    setText(this.statPowerEl.firstElementChild, dimLabel);
    setText(this.statPowerEl.lastElementChild, ` · ${sc.stats.nodes} 机 · ${sc.stats.wires} 线`);

    // 实时统计异常机器数（缺电 / 输出满·堵液 / 缺料）并显示在顶栏「诊断」角标上
    let issueCount = 0;
    for (const m of sc.state.nodes) {
      const nm = sc.meta.get(m.id);
      if (nm?.entityKind !== 'device') continue;
      if (m.status === 'no-power' || m.status === 'output-full' || m.status === 'no-input') issueCount++;
    }
    setText(this.diagBadgeEl, issueCount > 0 ? String(issueCount) : '');

    if (this.diagOpen) this.refreshDiagnostics(false);
  }

  /** 二级诊断面板渲染（仅在用户点开「诊断」时更新）：按需展示异常告警 / 高扇出枢纽 / 3D 管网指标 */
  private refreshDiagnostics(force: boolean): void {
    if (!this.diagOpen || !this.scene) return;
    const sc = this.scene;

    if (this.diagTab === 'network') {
      const rm = this.routeMetrics;
      const sig = `net|${sc.dim}|${sc.stats.nodes}|${sc.stats.wires}|${rm.totalVoxels}|${rm.elevatedWires}|${rm.collisions}|${this.routeMs}|${this.renderer?.mezzanine}`;
      if (!force && sig === this.lastDiagSig) return;
      this.lastDiagSig = sig;
      this.diagBodyEl.innerHTML = `
        <div class="gt3d-row"><span>已部署建筑 / 容器</span><span>${sc.stats.nodes}</span></div>
        <div class="gt3d-row"><span>多方块数量</span><span>${sc.stats.multiblocks}</span></div>
        <div class="gt3d-row"><span>逻辑连线数</span><span>${sc.stats.wires}</span></div>
        <div class="gt3d-row"><span>覆盖区块（16×16）</span><span>${sc.stats.chunks}</span></div>
        <div class="gt3d-row"><span>3D 路径总体素</span><span>${rm.totalVoxels}</span></div>
        <div class="gt3d-row"><span>跨层立交管线</span><span>${rm.elevatedWires}</span></div>
        <div class="gt3d-row"><span>3D 碰撞体素</span><span style="color:${rm.collisions ? '#e05a5a' : '#4fc98a'}">${rm.collisions}</span></div>
        <div class="gt3d-row"><span>回退软碰撞管线</span><span>${rm.fallbackWires}</span></div>
        <div class="gt3d-row"><span>本次 3D 路由耗时</span><span>${this.routeMs} ms</span></div>
        <div class="gt3d-actions" style="margin-top:6px">
          <button type="button" class="gt3d-btn" id="gt3d-diag-mezz">${this.renderer?.mezzanine ? '关闭夹层透视 (U)' : '开启夹层透视 (U)'}</button>
          <button type="button" class="gt3d-btn" id="gt3d-diag-reroute">重新计算 3D 路由</button>
        </div>
      `;
      this.diagBodyEl.querySelector('#gt3d-diag-mezz')?.addEventListener('click', () => {
        if (!this.renderer) return;
        this.renderer.mezzanine = !this.renderer.mezzanine;
        this.needsRebuild = true;
        this.refreshDiagnostics(true);
      });
      this.diagBodyEl.querySelector('#gt3d-diag-reroute')?.addEventListener('click', () => {
        if (this.scene) this.routeCache.delete(this.scene.dim);
        this.pathsDirty = true;
        this.computeRoutes();
        this.needsRebuild = true;
        this.refreshDiagnostics(true);
        this.toast(`已重新计算 3D 路由（${this.routeMs} ms）`, 'ok');
      });
      return;
    }

    if (this.diagTab === 'hubs') {
      const deg = new Map<string, number>();
      for (const w of sc.state.wires) {
        deg.set(w.a, (deg.get(w.a) ?? 0) + 1);
        deg.set(w.b, (deg.get(w.b) ?? 0) + 1);
      }
      const hubs = [...deg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
      const sig = 'hubs|' + hubs.map(([id, c]) => `${id}:${c}`).join(',');
      if (!force && sig === this.lastDiagSig) return;
      this.lastDiagSig = sig;
      this.diagBodyEl.innerHTML = hubs.length
        ? `<div class="gt3d-list">${hubs.map(([id, cnt]) => {
            const nm = sc.meta.get(id);
            const base = nm ? (this.itemLabel(nm.gtType) || nm.spec.name) : id;
            const disp = nm?.customLabel ? `${nm.customLabel} (${base})` : base;
            return `<div class="gt3d-item" data-dnode="${id}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
              <span class="cnt">${cnt} 线</span>
            </div>`;
          }).join('')}</div>`
        : '<div class="gt3d-hint">当前维度暂无连线</div>';
      this.diagBodyEl.querySelectorAll<HTMLElement>('[data-dnode]').forEach(el => {
        el.addEventListener('click', () => this.flyToNode(el.dataset.dnode!));
      });
      return;
    }

    // 默认 Tab：异常告警（按真实故障分组：缺电 / 输出满·堵液 / 缺料 / 已暂停）
    const groups: { title: string; cls: string; ids: string[] }[] = [
      { title: '缺电 / 过载跳闸', cls: 'err', ids: [] },
      { title: '输出满 / 流体槽满', cls: 'warn', ids: [] },
      { title: '缺料 / 等待输入', cls: 'warn', ids: [] },
      { title: '已暂停', cls: 'paused', ids: [] },
    ];
    for (const m of sc.state.nodes) {
      const nm = sc.meta.get(m.id);
      if (nm?.entityKind !== 'device') continue;
      if (m.status === 'no-power') groups[0].ids.push(m.id);
      else if (m.status === 'output-full') groups[1].ids.push(m.id);
      else if (m.status === 'no-input') groups[2].ids.push(m.id);
      else if (m.status === 'off') groups[3].ids.push(m.id);
    }
    const sig = 'issues|' + groups.map(g => g.ids.map(id => `${id}:${sc.meta.get(id)?.statusText}`).join(',')).join(';');
    if (!force && sig === this.lastDiagSig) return;
    this.lastDiagSig = sig;

    const nonEmpty = groups.filter(g => g.ids.length > 0);
    if (!nonEmpty.length) {
      this.diagBodyEl.innerHTML = '<div class="gt3d-hint" style="color:#7ee2a8">本维度所有设备状态正常，无异常告警。</div>';
      return;
    }
    this.diagBodyEl.innerHTML = nonEmpty.map(g => `
      <div>
        <div class="gt3d-diag-group"><span>${g.title}</span><span>${g.ids.length} 台</span></div>
        <div class="gt3d-list">${g.ids.slice(0, 20).map(id => {
          const nm = sc.meta.get(id)!;
          const base = this.itemLabel(nm.gtType) || nm.spec.name;
          const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
          return `<div class="gt3d-item ${g.cls}" data-dnode="${id}" title="${this.esc(nm.statusText)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <span class="cnt" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(nm.statusText)}</span>
          </div>`;
        }).join('')}</div>
      </div>
    `).join('');
    this.diagBodyEl.querySelectorAll<HTMLElement>('[data-dnode]').forEach(el => {
      el.addEventListener('click', () => this.flyToNode(el.dataset.dnode!));
    });
  }

  private esc(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  private itemLabel(id: string): string {
    return this.bridge.ITEMS[id]?.name || id;
  }

  /** 将 3D 场景中的自定义命名、唯一 ID 与产线编组标牌投影到画布覆盖层（仅显示在视口内，节点池复用零抖动） */
  private updateMapLabels(): void {
    if (!this.renderer || !this.scene) return;

    const sc = this.scene;
    const rect = this.canvasEl.getBoundingClientRect();
    const cw = rect.width, ch = rect.height;
    if (cw <= 0 || ch <= 0) return;

    const preview = this.renderer.movePreview;
    const previewMap = new Map<string, { x: number; y: number }>();
    if (preview) {
      if (preview.nodes?.length) {
        for (const n of preview.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
      } else {
        previewMap.set(preview.id, { x: preview.x, y: preview.y });
      }
    }

    const activeIds = new Set<string>();

    for (const m of sc.state.nodes) {
      const nm = sc.meta.get(m.id);
      if (!nm) continue;
      const isPortal = nm.gtType === 'portal' || nm.gtType === 'gardenPortal';
      const portalDest = isPortal ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
      const hasName = this.showNames && !!nm.customLabel;
      const hasId = this.showIds;
      if (!hasName && !hasId && !portalDest) continue;

      const mp = previewMap.get(m.id);
      const gx = mp ? mp.x : m.x;
      const gy = mp ? mp.y : m.y;
      const sp = nm.spec;
      const pt = this.renderer.worldToScreen(gx + sp.w / 2, gy + sp.d / 2, sp.h + 0.15);
      const lx = pt.x - rect.left;
      const ly = pt.y - rect.top;
      if (lx < -180 || lx > cw + 180 || ly < -40 || ly > ch + 40) continue;

      activeIds.add(m.id);
      let el = this.labelEls.get(m.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'gt3d-tag';
        this.labelsEl.appendChild(el);
        this.labelEls.set(m.id, el);
      }

      const portalText = portalDest
        ? `${portalDest.isGarden ? '🌿' : '🌀'} → ${portalDest.ownerName ? `${portalDest.ownerName}·` : ''}${portalDest.dimLabel} (${portalDest.wx}, ${portalDest.wy})`
        : '';
      const contentKey = `${hasName ? nm.customLabel : ''}|${hasId ? m.id : ''}|${portalText}`;
      if (el.dataset.k !== contentKey) {
        el.dataset.k = contentKey;
        const parts: string[] = [];
        if (portalText) parts.push(`<span>${this.esc(portalText)}</span>`);
        if (hasName) parts.push(`<span>${this.esc(nm.customLabel)}</span>`);
        if (hasId) parts.push(`<span class="tid">${this.esc(m.id)}</span>`);
        el.innerHTML = parts.join('');
      }
      el.classList.toggle('portal', !!portalDest);
      el.classList.toggle('garden', !!portalDest?.isGarden);
      el.classList.toggle('named', hasName && !portalDest);
      el.classList.toggle('selected', m.id === this.selectedId || this.selectedIds.has(m.id) || previewMap.has(m.id));
      el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
    }

    for (const [id, el] of this.labelEls) {
      if (!activeIds.has(id)) {
        el.remove();
        this.labelEls.delete(id);
      }
    }

    // 2) 产线编组地坪悬浮标牌（单击选中整组并高亮关联管线，双击进入右侧编辑）
    const activeZones = new Set<string>();
    if (this.showGroups && this.groupBounds.length > 0) {
      for (const gb of this.groupBounds) {
        const pt = this.renderer.worldToScreen(gb.anchorX, gb.anchorY, 0.08);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -140 || lx > cw + 140 || ly < -40 || ly > ch + 40) continue;

        const gid = gb.group.id;
        activeZones.add(gid);
        let el = this.zoneTagEls.get(gid);
        if (!el) {
          const btn = document.createElement('button');
          btn.type = 'button';
          el = btn;
          el.className = 'gt3d-zone-tag';
          el.title = '单击选中编组全部成员与关联管线；双击编辑编组';
          el.dataset.gid = gid;
          el.addEventListener('pointerdown', ev => ev.stopPropagation());
          el.addEventListener('click', ev => {
            ev.stopPropagation();
            const cur = this.groupBounds.find(x => x.group.id === gid);
            if (cur) this.setSelection(cur.memberIds);
          });
          el.addEventListener('dblclick', ev => {
            ev.stopPropagation();
            const cur = this.groupBounds.find(x => x.group.id === gid);
            if (cur) {
              this.editingGroupId = gid;
              this.setSelection(cur.memberIds);
            }
          });
          this.labelsEl.appendChild(el);
          this.zoneTagEls.set(gid, el);
        }
        const isSel = gb.memberIds.length > 0 && gb.memberIds.every(id => this.selectedIds.has(id));
        const contentKey = `${gb.group.name}|${gb.group.color}|${gb.memberIds.length}`;
        if (el.dataset.k !== contentKey) {
          el.dataset.k = contentKey;
          el.style.setProperty('--zc', gb.group.color);
          el.innerHTML = `<span class="gt3d-zone-dot"></span><span>${this.esc(gb.group.name)}</span><span class="gt3d-zone-cnt">· ${gb.memberIds.length}</span>`;
        }
        el.classList.toggle('selected', isSel);
        el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
      }
    }
    for (const [gid, el] of this.zoneTagEls) {
      if (!activeZones.has(gid)) {
        el.remove();
        this.zoneTagEls.delete(gid);
      }
    }

    // 3) 多人领地区块归属标牌 & 在线队友 3D 实时光标
    const mp = this.getMpAdapter();
    const effectiveDim = this.scene.dim;
    const activeChunks = new Set<string>();
    if (mp?.getChunkBadges) {
      for (const b of mp.getChunkBadges(effectiveDim)) {
        const pt = this.renderer.worldToScreen(b.cx * 16 + 8, b.cy * 16 + 0.4, 0.12);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -160 || lx > cw + 160 || ly < -40 || ly > ch + 40) continue;
        activeChunks.add(b.key);
        let el = this.mpChunkEls.get(b.key);
        if (!el) {
          el = document.createElement('div');
          el.className = 'gt3d-mp-chunk-tag';
          this.labelsEl.appendChild(el);
          this.mpChunkEls.set(b.key, el);
        }
        const k = `${b.ownerName}|${b.color}|${b.online}|${b.isSelf}`;
        if (el.dataset.k !== k) {
          el.dataset.k = k;
          el.style.setProperty('--mc', b.color);
          el.innerHTML = `<span class="dot ${b.online ? 'on' : ''}"></span><span>${this.esc(b.ownerName)}${b.isSelf ? ' (你)' : ''}</span><span class="ck">[${b.cx},${b.cy}]</span>`;
        }
        el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
      }
    }
    for (const [k, el] of this.mpChunkEls) {
      if (!activeChunks.has(k)) { el.remove(); this.mpChunkEls.delete(k); }
    }

    const activeCursors = new Set<string>();
    if (mp?.getRemoteCursors) {
      const nowF = performance.now();
      for (const c of mp.getRemoteCursors(effectiveDim)) {
        // 在世界坐标系下做指数平滑（而非屏幕 CSS transition），镜头拖动/缩放时 0ms 紧贴地面不漂移！
        let sm = this.mpCursorSmooth.get(c.playerId);
        if (!sm || Math.hypot(c.wx - sm.wx, c.wy - sm.wy) > 28) {
          sm = { wx: c.wx, wy: c.wy, lastFrame: nowF };
          this.mpCursorSmooth.set(c.playerId, sm);
        } else {
          const dt = Math.min(0.08, Math.max(0.001, (nowF - sm.lastFrame) * 0.001));
          const alpha = 1 - Math.exp(-dt * 26);
          sm.wx += (c.wx - sm.wx) * alpha;
          sm.wy += (c.wy - sm.wy) * alpha;
          sm.lastFrame = nowF;
        }
        const pt = this.renderer.worldToScreen(sm.wx, sm.wy, 0.25);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -100 || lx > cw + 100 || ly < -40 || ly > ch + 40) continue;
        activeCursors.add(c.playerId);
        let el = this.mpCursorEls.get(c.playerId);
        if (!el) {
          el = document.createElement('div');
          el.className = 'gt3d-mp-cursor';
          this.labelsEl.appendChild(el);
          this.mpCursorEls.set(c.playerId, el);
        }
        const kind = c.kind === 'viewport' ? 'viewport' : 'pointer';
        const k = `${c.name}|${c.color}|${kind}`;
        if (el.dataset.k !== k) {
          el.dataset.k = k;
          el.style.setProperty('--mc', c.color);
          el.classList.toggle('viewport', kind === 'viewport');
          if (kind === 'viewport') {
            el.innerHTML = `<svg class="vp-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="rgba(10,16,24,0.45)" stroke="${this.esc(c.color)}" stroke-width="2" stroke-dasharray="4 2"/><circle cx="12" cy="12" r="2.4" fill="${this.esc(c.color)}" stroke="#fff" stroke-width="1"/><path d="M12 1.5V5.2M12 18.8V22.5M1.5 12H5.2M18.8 12H22.5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg><span class="nm">📱 ${this.esc(c.name)}</span>`;
          } else {
            el.innerHTML = `<svg class="ptr-svg" viewBox="0 0 18 22" aria-hidden="true"><path d="M1.5 1.5L1.5 17.5L5.8 13.5L8.9 20L11.5 18.8L8.4 12.3L14.5 12.1L1.5 1.5Z" fill="${this.esc(c.color)}" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="nm">${this.esc(c.name)}</span>`;
          }
        }
        el.style.transform = kind === 'viewport'
          ? `translate(${Math.round(lx - 11)}px,${Math.round(ly - 11)}px)`
          : `translate(${Math.round(lx - 1)}px,${Math.round(ly - 1)}px)`;
      }
    }
    for (const [k, el] of this.mpCursorEls) {
      if (!activeCursors.has(k)) { el.remove(); this.mpCursorEls.delete(k); this.mpCursorSmooth.delete(k); }
    }

    // 3.5) 队友选中机器角标（直接贴在被队友选中的 3D 机器顶部，支持多人同选合并显示）
    const activeSelBadges = new Set<string>();
    if (mp?.getRemoteCursors) {
      const byNode = new Map<string, { name: string; color: string }[]>();
      for (const c of mp.getRemoteCursors(effectiveDim)) {
        if (!c.selectedId) continue;
        const list = byNode.get(c.selectedId) ?? [];
        list.push({ name: c.name, color: c.color });
        byNode.set(c.selectedId, list);
      }
      for (const [nodeId, peers] of byNode) {
        const node = sc.state.nodes.find(n => n.id === nodeId);
        if (!node) continue;
        const sp = sc.meta.get(nodeId)?.spec ?? { w: 1, d: 1, h: 1 };
        const pt = this.renderer.worldToScreen(node.x + sp.w * 0.88, node.y + sp.d * 0.18, sp.h + 0.22);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -140 || lx > cw + 140 || ly < -40 || ly > ch + 40) continue;
        activeSelBadges.add(nodeId);
        let el = this.mpSelBadgeEls.get(nodeId);
        if (!el) {
          el = document.createElement('div');
          el.className = 'gt3d-mp-sel-badges';
          this.labelsEl.appendChild(el);
          this.mpSelBadgeEls.set(nodeId, el);
        }
        const sig = peers.map(p => `${p.name}:${p.color}`).join('|');
        if (el.dataset.k !== sig) {
          el.dataset.k = sig;
          el.innerHTML = peers.map(p => `<span class="gt3d-mp-sel-pill" style="--mc:${this.esc(p.color)}"><i></i>${this.esc(p.name)}</span>`).join('');
        }
        el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-15%,-100%)`;
      }
    }
    for (const [k, el] of this.mpSelBadgeEls) {
      if (!activeSelBadges.has(k)) { el.remove(); this.mpSelBadgeEls.delete(k); }
    }

    // 4) 主世界己方栅栏上的「+ 建造区块」快捷按钮（低频操作，仅在「区块模式 5」下显示）
    const activeFences = new Set<string>();
    if (mp?.getFenceExpandButtons && this.mode === 'chunk') {
      for (const fb of mp.getFenceExpandButtons(effectiveDim)) {
        const pt = this.renderer.worldToScreen(fb.wx, fb.wy, 0.72);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -40 || lx > cw + 40 || ly < -40 || ly > ch + 40) continue;
        activeFences.add(fb.key);
        let btn = this.mpFenceBtnEls.get(fb.key);
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gt3d-mp-fence-btn';
          btn.textContent = '+';
          const cx = fb.cx, cy = fb.cy;
          btn.addEventListener('pointerdown', ev => ev.stopPropagation());
          btn.addEventListener('click', ev => {
            ev.stopPropagation();
            this.selectedId = null;
            this.selectedIds.clear();
            this.getMpAdapter()?.onSelectFenceChunk?.(this.currentDim, cx, cy);
            if (window.innerWidth <= 820) this.setMobileSheetOpen(true);
            this.syncGroupZones();
            this.refreshInspector(true);
            this.needsRebuild = true;
          });
          this.labelsEl.appendChild(btn);
          this.mpFenceBtnEls.set(fb.key, btn);
        }
        if (btn.title !== fb.title) btn.title = fb.title;
        btn.classList.toggle('selected', fb.selected);
        setText(btn, fb.selected ? '🧱 建造' : '+');
        btn.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-50%)`;
      }
    }
    for (const [k, el] of this.mpFenceBtnEls) {
      if (!activeFences.has(k)) { el.remove(); this.mpFenceBtnEls.delete(k); }
    }
  }

  /** 解析任意传送门（自己或邻居的下界门/花园门）的目标世界名称与精确落地坐标 */
  private resolvePortalDest(nodeId: string, nm: GtIdleScene['meta'] extends Map<string, infer V> ? V : never, dim: string): { dim: string; dimLabel: string; wx: number; wy: number; ownerName?: string; isGarden?: boolean } | null {
    if (nm.gtType !== 'portal' && nm.gtType !== 'gardenPortal') return null;
    const mpDest = this.getMpAdapter()?.getPortalDestination?.(nodeId, dim);
    if (mpDest) return mpDest;
    const rawDev = this.bridge.Game.state.devices.find(d => d.id === nodeId) as { garden?: string; portal?: { peer?: string; peerDim?: string } } | undefined;
    if (!rawDev) return null;
    if (nm.gtType === 'gardenPortal') {
      const gDim = rawDev.garden;
      if (!gDim) return null;
      const label = this.bridge.Game.dimensions?.().find(d => d.id === gDim)?.name || gDim;
      return { dim: gDim, dimLabel: label, wx: 0, wy: 0, isGarden: true };
    }
    const targetDim = rawDev.portal?.peerDim || (dim === 'nether' ? 'overworld' : 'nether');
    const dimLabel = this.bridge.Game.dimensions?.().find(d => d.id === targetDim)?.name || (targetDim === 'nether' ? '下界' : targetDim === 'overworld' ? '主世界' : targetDim);
    const peerId = rawDev.portal?.peer;
    const pos = peerId ? this.bridge.Game.state.positions?.[`connection:${targetDim}:${peerId}`] : undefined;
    const localCell = pos ? pxToCell(pos.x, pos.y) : { x: 0, y: 0 };
    const off = this.getMpAdapter()?.getLocalOffset?.(targetDim) ?? { gx: 0, gy: 0 };
    return { dim: targetDim, dimLabel, wx: localCell.x + off.gx, wy: localCell.y + off.gy, isGarden: targetDim === 'garden' || /^garden\d+$/.test(targetDim) };
  }

  /** Only switch the inspector body when its structure changes. Keep the mobile handle mounted. */
  private mountInspector(signature: string, markup: string): void {
    for (const child of Array.from(this.inspectorEl.childNodes)) {
      if (!(child instanceof Element && child.classList.contains('gt3d-mob-sheet-bar'))) child.remove();
    }
    this.inspectorEl.insertAdjacentHTML('beforeend', markup);
    this.lastInspectorSig = signature;
  }

  private updateInspectorReadings(status: string, energy: number, recipe: string | null | undefined): void {
    setText(this.inspectorEl.querySelector('[data-reading=status]'), status);
    const eu = this.inspectorEl.querySelector<HTMLElement>('[data-reading=eu]')!;
    eu.style.display = energy > 0 ? '' : 'none';
    setText(eu.lastElementChild, `${Math.round(energy)} EU`);
    this.syncRecipe(this.inspectorEl.querySelector<HTMLElement>('[data-reading=recipe]')!, recipe);
  }

  private updateInspectorList(role: string, entries: [string, number][], unit = ''): void {
    const list = this.inspectorEl.querySelector<HTMLElement>(`[data-list="${role}"]`)!;
    list.parentElement!.style.display = entries.length ? '' : 'none';
    syncRows(list, entries, ([id]) => id, () => {
      const row = document.createElement('div');
      row.className = 'gt3d-row';
      row.append(document.createElement('span'), document.createElement('span'));
      return row;
    }, (row, [id, count]) => {
      setText(row.firstElementChild, this.itemLabel(id));
      setText(row.lastElementChild, Math.round(count) + unit);
    });
  }

  private frameStructure(id: string, plan: Blueprint, mode: Cut): void {
    const r = this.renderer, node = this.scene?.state.nodes.find(n => n.id === id);
    if (!r || !node) return;
    const rect = this.canvasEl.getBoundingClientRect();
    const bottom = this.mobileSheetOpen && window.innerWidth <= 820
      ? Math.min(rect.bottom, this.inspectorEl.getBoundingClientRect().top) : rect.bottom;
    const available = Math.max(160, bottom - rect.top);
    const h = mode === 'explode' ? (plan.h - 1) * layerPitch + 1 : plan.h;
    // Fit the projected height, including the diamond footprint. No camera changes during live refresh.
    const scale = Math.min((available - 42) / (h * 40 + (plan.w + plan.d) * 16), (rect.width - 32) / ((plan.w + plan.d) * 32));
    this.setZoom(Math.min(1.45, scale));
    r.updateCamera();
    const p = r.worldToScreen(node.x + plan.w / 2, node.y + plan.d / 2, h / 2);
    const [dx, dy] = r.screenDeltaToWorld(p.x - rect.left - rect.width / 2, p.y - rect.top - available / 2);
    r.center = [r.center[0] + dx, r.center[1] + dy];
    r.updateCamera();
  }

  private bindBlueprint(id: string, plan: Blueprint): void {
    const panel = this.inspectorEl.querySelector<HTMLElement>('.gt3d-blueprint')!;
    const modes: [Cut, string][] = [['full', '完整'], ['section', '剖视'], ['layer', '分层'], ['explode', '展开']];
    const view = this.inspection ?? { id, mode: 'full', layer: 0 };
    const buttons = document.createElement('div');
    buttons.className = 'gt3d-cuts';
    const layers = document.createElement('div');
    layers.className = 'gt3d-cuts';
    const note = document.createElement('div');
    note.className = 'gt3d-sub';
    note.setAttribute('aria-live', 'polite');
    const refresh = () => {
      for (const b of buttons.querySelectorAll('button')) {
        const on = b.dataset.cut === view.mode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      layers.hidden = view.mode !== 'layer';
      for (const b of layers.querySelectorAll('button')) {
        const on = Number(b.dataset.floor) === view.layer;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const z = view.layer;
      const names = new Set(plan.blocks.filter(b => b.z === z && b.part !== 'c').map(b => parts[b.part]));
      note.textContent = view.mode === 'layer'
        ? `${plan.layers[z]} · ${plan.blocks.filter(b => b.z === z).length} 块` + (names.size > 1 ? `（${[...names].join('、')}）` : '')
        : view.mode === 'section' ? '切去前侧与右侧，保留炉底和后壁'
        : view.mode === 'explode' ? '各层垂直展开 · 不影响实际占地' : plan.note;
    };
    const choose = (mode: Cut, layer = view.layer) => {
      if (mode !== 'full' && mode !== view.mode) this.frameStructure(id, plan, mode);
      view.mode = mode; view.layer = layer;
      this.inspection = mode === 'full' ? undefined : view;
      this.needsRebuild = true;
      refresh();
    };
    for (const [mode, label] of modes) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gt3d-btn'; b.textContent = label;
      b.dataset.cut = mode; b.onclick = () => choose(mode); buttons.append(b);
    }
    plan.layers.forEach((name, z) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gt3d-btn'; b.textContent = `第 ${z + 1} 层`;
      b.title = name; b.dataset.floor = String(z); b.onclick = () => choose('layer', z);
      layers.append(b);
    });
    panel.append(buttons, layers, note);
    refresh();
  }

  private refreshInspector(force: boolean): void {
    if (!this.scene) return;
    if (this.inspection && (this.inspection.id !== this.selectedId || this.selectedIds.size > 1 || this.mode === 'chunk' || !this.scene.meta.has(this.inspection.id))) {
      this.inspection = undefined;
      this.needsRebuild = true;
    }
    this.renderInspectorInner(force);
    this.ensureMobileSheetHandle();
  }

  private renderInspectorInner(force: boolean): void {
    if (!this.scene) return;
    const sc = this.scene;
    if (this.mode === 'chunk') {
      const mp = this.getMpAdapter();
      if (mp?.renderChunkModeInspector && mp.renderChunkModeInspector(sc.dim, this.inspectorEl, force)) {
        this.lastInspectorSig = 'chunk-mode';
        return;
      }
    }
    // 多选 / 编组检查器面板（选中 ≥ 2 台建筑时激活）
    if (this.selectedIds.size >= 2) {
      this.renderMultiInspector();
      return;
    }
    const m = this.selectedId ? sc.state.nodes.find(x => x.id === this.selectedId) ?? null : null;
    if (!m) {
      this.renderEmptyInspector(force);
      return;
    }
    const nm = sc.meta.get(m.id)!;
    const wires = sc.state.wires.filter(w => w.a === m.id || w.b === m.id);
    const mp = this.getMpAdapter();
    const wireLayout = wires.slice(0, 18).map(w => {
      const other = sc.meta.get(w.a === m.id ? w.b : w.a);
      return [w.id, w.a, w.b, w.medium, w.material, other?.gtType, other?.customLabel];
    });
    const remoteOwner = mp?.isRemoteNode(m.id) ? (mp.getNodeOwner?.(m.id) ?? { playerId: 'remote', name: '邻居', color: '#58b4ff', online: true, rawId: m.id }) : null;
    if (remoteOwner) {
      const medText: Record<string, string> = { item: '物品', fluid: '流体', power: '电力' };
      const baseTitle = this.itemLabel(nm.gtType) || nm.spec.name;
      const itemRows = Object.entries(nm.items).slice(0, 12);
      const fluidRows = Object.entries(nm.fluids).slice(0, 8);
      const canEditRemote = !!mp?.canEditRemoteNode?.(m.id, sc.dim);

      const isPortal = nm.gtType === 'portal' || nm.gtType === 'gardenPortal';
      const portalDest = isPortal ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
      const isVisitingGarden = !!mp?.getVisitingBanner?.();
      const extra = mp?.renderRemoteNodeExtra?.(m.id, nm) ?? '';
      const sig = JSON.stringify(['remote', sc.dim, m.id, remoteOwner, canEditRemote, nm.customLabel, nm.gtType,
        m.x, m.y, portalDest, isVisitingGarden, wires.length, wireLayout, extra]);
      if (sig !== this.lastInspectorSig) {
        this.mountInspector(sig, `
          <div class="gt3d-head-row">
            <div class="gt3d-head-title">${nm.customLabel ? this.esc(nm.customLabel) : this.esc(baseTitle)}</div>
            <span class="gt3d-mp-owner-pill" style="--mc:${this.esc(remoteOwner.color)}">${this.esc(remoteOwner.name)} · ${remoteOwner.online ? '在线' : '离线'}</span>
          </div>
          <div class="gt3d-sub">${canEditRemote ? '🔑 协同编辑授权建筑（可移动/启停/改名/内部连线）' : '邻居领地只读建筑'} · ${this.esc(remoteOwner.rawId)} · ${this.esc(nm.gtType)}</div>
          <div class="gt3d-sec">
            <div class="gt3d-row"><span>状态</span><span data-reading="status"></span></div>
            <div class="gt3d-row"><span>世界坐标</span><span>(${m.x}, ${m.y})</span></div>
            ${portalDest ? `<div class="gt3d-row"><span>🌀 传送目标</span><span style="color:#d8b4fe"><b>${this.esc(portalDest.ownerName ? `${portalDest.ownerName} · ${portalDest.dimLabel}` : portalDest.dimLabel)}</b> (${portalDest.wx}, ${portalDest.wy}) [区块 ${Math.floor(portalDest.wx / 16)},${Math.floor(portalDest.wy / 16)}]</span></div>` : ''}
            <div class="gt3d-row" data-reading="eu"><span>电量</span><span></span></div>
            <div data-reading="recipe"></div>
          </div>
          ${canEditRemote ? `
            <div class="gt3d-actions">
              <button class="gt3d-btn active" id="gt3d-act-rem-move">移动建筑</button>
              ${nm.entityKind === 'device' ? `<button class="gt3d-btn" id="gt3d-act-rem-pause">${nm.statusText === '已暂停' ? '启动机器' : '暂停机器'}</button>` : ''}
              <button class="gt3d-btn" id="gt3d-act-rem-rename">协同改名</button>
            </div>
          ` : ''}
          ${isPortal ? `<div class="gt3d-actions"><button class="gt3d-btn active" id="gt3d-act-portal-enter" style="width:100%;justify-content:center;border-color:#a78bfa;color:#efe5ff">${portalDest ? `${portalDest.isGarden ? '🌿' : '🌀'} 传送至 ${this.esc(portalDest.ownerName ? `${portalDest.ownerName}·${portalDest.dimLabel}` : portalDest.dimLabel)} (${portalDest.wx}, ${portalDest.wy})` : '🌀 通过此传送门前往参观（双击亦可）'}</button></div>` : ''}
          ${!isVisitingGarden ? `
            <div class="gt3d-actions">
              <button class="gt3d-btn active" id="gt3d-act-cross-from">申请从这里连线到我家</button>
              <button class="gt3d-btn" id="gt3d-act-cross-to">申请从我家连线到这里</button>
            </div>
          ` : '<div class="gt3d-hint">🌿 正在参观他人私人花园（只读，花园不与其他玩家连线）。</div>'}
          ${extra}
          <div class="gt3d-sec"><h4>存货（快照）</h4><div data-list="items"></div></div>
          <div class="gt3d-sec"><h4>流体（快照）</h4><div data-list="fluids"></div></div>
          <div class="gt3d-sec"><h4>关联连线（${wires.length}）</h4>
            <div class="gt3d-list">${wires.slice(0, 18).map(w => {
              const isOut = w.a === m.id;
              const oid = isOut ? w.b : w.a;
              const on = sc.meta.get(oid);
              const arrow = w.medium === 'power' ? '⚡' : (isOut ? '→' : '←');
              const isCrossWire = w.id.startsWith('cross:');
              return `<div class="gt3d-wire" data-wid="${w.id}" data-oid="${oid}">
                <div class="gt3d-wire-meta">
                  <div>${arrow} ${on ? this.esc(on.customLabel || this.itemLabel(on.gtType) || on.spec.name) : oid}</div>
                  <div class="gt3d-sub">${medText[w.medium]}${isCrossWire ? ' · 跨区块' : ''}</div>
                </div>
                ${(isCrossWire || canEditRemote) ? `<button class="gt3d-btn danger" data-dis="${w.id}" style="padding:2px 6px;font-size:11px">断</button>` : ''}
              </div>`;
            }).join('') || '<div class="gt3d-hint">暂无连线</div>'}</div>
          </div>
        `);
        this.inspectorEl.querySelector('#gt3d-act-rem-move')?.addEventListener('click', () => {
          this.setMode('move');
          this.movingId = m.id;
          this.updateCursor();
          this.toast('已抓起协同建筑，点击目标空地即可放置（选择模式下直接拖拽亦可）', 'info');
        });
        this.inspectorEl.querySelector('#gt3d-act-rem-pause')?.addEventListener('click', () => {
          const r = mp?.editRemoteNode?.({ nodeId: m.id, dim: sc.dim, op: 'toggle_pause' });
          if (r) this.toast(r.msg ?? (r.ok ? '已发送协同启停指令' : '操作失败'), r.ok ? 'ok' : 'err');
        });
        this.inspectorEl.querySelector('#gt3d-act-rem-rename')?.addEventListener('click', () => {
          const next = prompt('输入新的协同建筑名称（留空恢复默认）：', nm.customLabel || '');
          if (next === null) return;
          const r = mp?.editRemoteNode?.({ nodeId: m.id, dim: sc.dim, op: 'rename', label: next.trim().slice(0, 24) });
          if (r) this.toast(r.msg ?? (r.ok ? '已发送协同改名指令' : '操作失败'), r.ok ? 'ok' : 'err');
        });
        this.inspectorEl.querySelector('#gt3d-act-portal-enter')?.addEventListener('click', () => {
          mp?.onDblClickNode?.(m.id, nm, sc.dim);
        });
        this.inspectorEl.querySelector('#gt3d-act-cross-from')?.addEventListener('click', () => {
          this.setMode('wire');
          this.wireSourceId = m.id;
          this.toast('已选中邻居出口，请点击你自己的箱子/机器发送跨区连线申请', 'info');
        });
        this.inspectorEl.querySelector('#gt3d-act-cross-to')?.addEventListener('click', () => {
          this.setMode('wire');
          this.toast('请先点击你自己的出口建筑，再点击此邻居建筑发送跨区连线申请', 'info');
        });
        this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-dis]').forEach(btn => {
          btn.addEventListener('click', () => {
            const wid = btn.dataset.dis!;
            if (wid.startsWith('cross:')) {
              const r = mp?.disconnectCrossEdge?.(wid);
              if (r) {
                if (!r.ok) this.toast(r.msg ?? '断开失败', 'err');
                else { this.rebuildFromLive(false); this.toast('已断开跨区块连线', 'ok'); }
              }
            } else if (canEditRemote && mp?.editRemoteNode) {
              const r = mp.editRemoteNode({ nodeId: m.id, dim: sc.dim, op: 'disconnect', edgeId: wid });
              this.toast(r.msg ?? (r.ok ? '已发送协同断开连线指令' : '断开失败'), r.ok ? 'ok' : 'err');
            }
          });
        });
      }
      this.updateInspectorReadings(nm.statusText, nm.energy, nm.lastRecipe);
      setText(this.inspectorEl.querySelector('#gt3d-act-rem-pause'), nm.statusText === '已暂停' ? '启动机器' : '暂停机器');
      this.updateInspectorList('items', itemRows);
      this.updateInspectorList('fluids', fluidRows, ' mB');
      return;
    }
    const ownerGroup = findLiveBoardGroupOf(this.bridge, this.currentDim, m.id);

    const tierName = ['石器', '蒸汽', 'LV', 'MV', 'HV'][nm.spec.tier] ?? `T${nm.spec.tier}`;
    const isDevice = nm.entityKind === 'device';
    const rawDev = isDevice ? this.bridge.Game.state.devices.find(d => d.id === m.id) : null;
    const itemRows = Object.entries(nm.items).slice(0, 10);
    const fluidRows = Object.entries(nm.fluids).slice(0, 8);
    const medText: Record<string, string> = { item: '物品', fluid: '流体', power: '电力' };

    const baseTitle = this.itemLabel(nm.gtType) || nm.spec.name;
    const isRenaming = this.renamingInspectorId === m.id;
    const localPortalDest = (nm.gtType === 'portal' || nm.gtType === 'gardenPortal') ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
    const raw = this.bridge.Game.node(m.id);
    const def = this.bridge.ITEMS[nm.gtType] ?? {};
    const storage = !isDevice && !!def.slots;
    const inputs = isDevice ? machineRows(this.bridge, raw, 'in') : [];
    const outputs = isDevice ? machineRows(this.bridge, raw, 'out') : [];
    const machine = !!(inputs.length || outputs.length);
    const plan = modelFor(nm.spec);
    const sig = JSON.stringify(['node', sc.dim, m.id, nm.gtType, nm.customLabel, m.x, m.y, nm.origPos, isRenaming,
      ownerGroup, localPortalDest, storage, !!inputs.length, !!outputs.length, wires.length, wireLayout]);
    if (sig !== this.lastInspectorSig) {
      this.mountInspector(sig, `
        <div class="gt3d-head-row">
          <div class="gt3d-head-title" title="${this.esc(nm.customLabel ? `${nm.customLabel} (${baseTitle})` : baseTitle)}">${nm.customLabel ? `${this.esc(nm.customLabel)} <span style="color:#8994a5;font-weight:400;font-size:12px">(${this.esc(baseTitle)})</span>` : this.esc(baseTitle)}</div>
          <button type="button" class="gt3d-btn" id="gt3d-act-rename" style="padding:2px 7px;font-size:11px;flex:none">改名</button>
        </div>
        ${isRenaming ? `
          <div class="gt3d-rename-bar">
            <input type="text" maxlength="24" id="gt3d-rename-input" value="${this.esc(nm.customLabel)}" placeholder="输入自定义名称（留空恢复默认）" />
            <button type="button" class="gt3d-btn active" id="gt3d-rename-save" style="padding:2px 8px;font-size:11.5px">保存</button>
            <button type="button" class="gt3d-btn" id="gt3d-rename-cancel" style="padding:2px 7px;font-size:11.5px">取消</button>
          </div>
        ` : ''}
        <div class="gt3d-sub">${m.id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${tierName}</div>
        ${plan ? `<section class="gt3d-sec gt3d-blueprint"><h4>多方块结构${plan.schematic ? '（示意）' : ''} · ${plan.blocks.length} 块</h4></section>` : ''}
        <div class="gt3d-sec">
          ${nm.customLabel ? `<div class="gt3d-row"><span>自定义名称</span><span style="color:#ffe4a8">${this.esc(nm.customLabel)}</span></div>` : ''}
          ${ownerGroup ? `<div class="gt3d-row"><span>所属编组</span><button type="button" class="gt3d-group-chip" id="gt3d-act-selgroup" style="--zc:${this.esc(ownerGroup.color)}" title="点击选中整个编组"><span class="gt3d-zone-dot"></span>${this.esc(ownerGroup.name)} · ${ownerGroup.members.length}</button></div>` : ''}
          <div class="gt3d-row"><span>状态</span><span data-reading="status"></span></div>
          <div class="gt3d-row"><span>3D 格坐标</span><span>(${m.x}, ${m.y})</span></div>
          ${localPortalDest ? `<div class="gt3d-row"><span>🌀 传送目标</span><span style="color:#d8b4fe"><b>${this.esc(localPortalDest.dimLabel)}</b> (${localPortalDest.wx}, ${localPortalDest.wy}) [区块 ${Math.floor(localPortalDest.wx / 16)},${Math.floor(localPortalDest.wy / 16)}]</span></div>` : ''}
          ${nm.origPos ? `<div class="gt3d-row"><span>2D 原版坐标</span><span>(${nm.origPos.x}, ${nm.origPos.y})</span></div>` : ''}
          <div class="gt3d-row" data-reading="eu"><span>电量</span><span></span></div>
          <div data-reading="recipe"></div>
        </div>
        <div class="gt3d-actions">
          ${localPortalDest ? `<button class="gt3d-btn active" id="gt3d-act-local-portal" style="border-color:#a78bfa;color:#efe5ff">${localPortalDest.isGarden ? '🌿' : '🌀'} 传送至 ${this.esc(localPortalDest.dimLabel)} (${localPortalDest.wx}, ${localPortalDest.wy})</button>` : ''}
          <button class="gt3d-btn" id="gt3d-act-modal">打开详情窗</button>
          <button class="gt3d-btn" id="gt3d-act-pack">回收</button>
          <button class="gt3d-btn danger" id="gt3d-act-dismantle">拆除</button>
          <button class="gt3d-btn" id="gt3d-act-move">${this.movingId === m.id ? '点地图放下…' : '移动'}</button>
          ${isDevice ? `<button class="gt3d-btn" id="gt3d-act-pause">${rawDev?.paused ? '启动' : '暂停'}</button>` : ''}
          ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-act-cfg">原版配置</button>' : ''}
          <button class="gt3d-btn" id="gt3d-act-board2d" title="切换到 工厂/连接 2D 画布并居中选中该卡片">2D连接画布</button>
          ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-act-2d" title="切换到 工厂/设备 或 库存/容器 列表定位">设备/存储页</button>' : ''}
        </div>
        <div class="gt3d-sec" data-reading="items">
          ${storage ? `<div class="gt3d-sec-head"><h4>物品（可拖到 3D 建筑投放）</h4></div><div class="gt3d-cell-grid compact" data-grid="storage"></div>`
            : machine ? `<div class="gt3d-sec-head"><h4>机器物品槽（可拖拽搬运）</h4></div>
              ${inputs.length ? '<div class="gt3d-sub" style="margin-bottom:3px">输入</div><div class="gt3d-cell-grid compact" data-grid="in"></div>' : ''}
              ${outputs.length ? '<div class="gt3d-sub" style="margin:6px 0 3px">输出</div><div class="gt3d-cell-grid compact" data-grid="out"></div>' : ''}`
            : '<h4>物品</h4><div data-list="items"></div>'}
        </div>
        <div class="gt3d-sec"><h4>流体</h4><div data-list="fluids"></div></div>
        <div class="gt3d-sec"><h4>连线（${wires.length}）</h4>
          <div class="gt3d-list">${wires.slice(0, 18).map(w => {
            const isOut = w.a === m.id;
            const oid = isOut ? w.b : w.a;
            const on = sc.meta.get(oid);
            const arrow = w.medium === 'power' ? '⚡' : (isOut ? '→' : '←');
            return `<div class="gt3d-wire" data-wid="${w.id}" data-oid="${oid}">
              <div class="gt3d-wire-meta">
                <div>${arrow} ${on ? (on.customLabel ? `${this.esc(on.customLabel)} (${this.esc(this.itemLabel(on.gtType) || on.spec.name)})` : this.esc(this.itemLabel(on.gtType) || on.spec.name)) : oid}</div>
                <div class="gt3d-sub">${medText[w.medium]} · ${this.itemLabel(w.material)}</div>
              </div>
              <button class="gt3d-btn danger" data-dis="${w.id}" style="padding:2px 6px;font-size:11px">断</button>
            </div>`;
          }).join('') || '<div class="gt3d-hint">暂无连线</div>'}</div>
        </div>
      `);

      if (plan) this.bindBlueprint(m.id, plan);
      this.inspectorEl.querySelector('#gt3d-act-rename')?.addEventListener('click', () => {
        this.renamingInspectorId = this.renamingInspectorId === m.id ? null : m.id;
        this.refreshInspector(true);
        const inp = this.inspectorEl.querySelector('#gt3d-rename-input') as HTMLInputElement | null;
        if (inp) { inp.focus(); inp.select(); }
      });
      this.inspectorEl.querySelector('#gt3d-act-selgroup')?.addEventListener('click', () => {
        if (ownerGroup) this.setSelection(ownerGroup.members);
      });
      const inspRenameInput = this.inspectorEl.querySelector('#gt3d-rename-input') as HTMLInputElement | null;
      this.inspectorEl.querySelector('#gt3d-rename-save')?.addEventListener('click', () => {
        if (inspRenameInput) this.commitRename(m.id, inspRenameInput.value);
      });
      this.inspectorEl.querySelector('#gt3d-rename-cancel')?.addEventListener('click', () => {
        this.renamingInspectorId = null;
        this.refreshInspector(true);
      });
      inspRenameInput?.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          this.commitRename(m.id, inspRenameInput.value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.renamingInspectorId = null;
          this.refreshInspector(true);
        }
      });
      this.inspectorEl.querySelector('#gt3d-act-move')?.addEventListener('click', () => {
        this.setMode('move');
        this.movingId = m.id;
        this.updateCursor();
        this.refreshInspector(true);
      });
      this.inspectorEl.querySelector('#gt3d-act-pause')?.addEventListener('click', () => {
        const paused = liveTogglePause(this.bridge, m.id);
        this.syncLiveState();
        this.toast(paused ? '已暂停机器' : '已启动机器', 'info');
      });
      this.inspectorEl.querySelector('#gt3d-act-pack')?.addEventListener('click', () => this.packNode(m.id));
      this.inspectorEl.querySelector('#gt3d-act-dismantle')?.addEventListener('click', () => this.confirmRemoval(m.id));
      this.inspectorEl.querySelector('#gt3d-act-modal')?.addEventListener('click', () => {
        this.openNodeModal(m.id);
      });
      this.inspectorEl.querySelector('#gt3d-act-local-portal')?.addEventListener('click', () => {
        if (!mp?.onDblClickNode?.(m.id, nm, sc.dim) && localPortalDest) {
          const rawP = rawDev as { portal?: { peer?: string } } | null;
          if (!this.switchToDimension(localPortalDest.dim, rawP?.portal?.peer ?? null)) return;
          this.toast(`🌀 已传送至 ${localPortalDest.dimLabel} (${localPortalDest.wx}, ${localPortalDest.wy})`, 'ok');
        }
      });
      this.inspectorEl.querySelector('#gt3d-act-cfg')?.addEventListener('click', () => {
        this.openNativeDialog(() => this.bridge.configDialog?.(m.id));
      });
      this.inspectorEl.querySelector('#gt3d-act-board2d')?.addEventListener('click', () => {
        void this.navigateHere(m.id,'board2d');
      });
      this.inspectorEl.querySelector('#gt3d-act-2d')?.addEventListener('click', () => {
        void this.navigateHere(m.id,'entity');
      });
      this.inspectorEl.querySelectorAll<HTMLElement>('.gt3d-wire').forEach(row => {
        const wid = row.dataset.wid!;
        row.addEventListener('mouseenter', () => {
          if (this.renderer) { this.renderer.highlightedWire = wid; this.needsRebuild = true; }
        });
        row.addEventListener('mouseleave', () => {
          if (this.renderer && this.renderer.highlightedWire === wid) { this.renderer.highlightedWire = null; this.needsRebuild = true; }
        });
        row.addEventListener('click', e => {
          if ((e.target as HTMLElement).tagName === 'BUTTON') return;
          this.flyToNode(row.dataset.oid!);
        });
      });
      this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-dis]').forEach(btn => {
        btn.addEventListener('click', () => {
          const wid = btn.dataset.dis!;
          const crossRes = this.getMpAdapter()?.disconnectCrossEdge?.(wid);
          const res = crossRes ?? liveDisconnect(this.bridge, wid);
          if (!res.ok) this.toast(res.msg ?? '断开失败', 'err');
          else {
            this.rebuildFromLive(false);
            this.toast(crossRes ? '已断开跨区块连线' : '已断开连线（同步至 GTIdle）', 'ok');
          }
        });
      });
    }
    this.updateInspectorReadings(nm.statusText, nm.energy, nm.lastRecipe);
    setText(this.inspectorEl.querySelector('#gt3d-act-pause'), rawDev?.paused ? '启动' : '暂停');
    setText(this.inspectorEl.querySelector('#gt3d-act-move'), this.movingId === m.id ? '点地图放下…' : '移动');
    if (this.itemDrag?.active) return;
    if (storage) {
      const cells = getDisplayCells(this.bridge, m.id, this.currentDim).filter(r => r.cell).slice(0, 18);
      const section = this.inspectorEl.querySelector<HTMLElement>('[data-reading=items]')!;
      section.style.display = cells.length ? '' : 'none';
      if (cells.length) syncGrid(section.querySelector('[data-grid=storage]'), this.bridge, m.id, cells, '');
    } else if (machine) {
      syncGrid(this.inspectorEl.querySelector('[data-grid=in]'), this.bridge, m.id, inputs, this.lastItemQuery.trim(), 'in');
      syncGrid(this.inspectorEl.querySelector('[data-grid=out]'), this.bridge, m.id, outputs, this.lastItemQuery.trim(), 'out');
    } else this.updateInspectorList('items', itemRows);
    const slots = isDevice && raw ? this.bridge.Game.machineFluidSlots?.(raw)?.slots : null;
    const tank = !isDevice && !!def.volume;
    const capacity = (!isDevice && raw ? this.bridge.Game.fluidStorageInfo?.(raw)?.capacity : null) ?? (def.volume || 16000);
    const fluids = slots?.length
      ? slots.map((s, slot) => ({ ...s, slot })).filter(s => s.fluid || s.n > 0)
      : fluidRows.map(([fluid, n]) => ({ fluid, n, capacity }));
    const list = this.inspectorEl.querySelector<HTMLElement>('[data-list=fluids]')!;
    list.parentElement!.style.display = fluids.length ? '' : 'none';
    syncFluids(list, this.bridge, m.id, fluids, true, tank);
  }

  /** 空选态右侧检查器：展示操作提示 + 本维度产线编组目录（一键飞跃并选中整组） */
  private renderEmptyInspector(force: boolean): void {
    const mp = this.getMpAdapter();
    if (mp?.renderSelectedChunkInspector) {
      const handled = mp.renderSelectedChunkInspector(this.currentDim, this.inspectorEl, force);
      if (handled) {
        this.lastInspectorSig = 'mp-chunk-expand';
        return;
      }
    }
    const groups = getLiveBoardGroups(this.bridge, this.currentDim);
    const sig = 'empty|' + groups.map(g => `${g.id}:${g.name}:${g.color}:${g.members.length}`).join(',');
    if (sig === this.lastInspectorSig) return;

    const listHtml = groups.length
      ? `<div class="gt3d-sec">
          <h4>本维度产线编组（${groups.length}）</h4>
          <div class="gt3d-list">${groups.map(g => `
            <div class="gt3d-item" data-egroup="${this.esc(g.id)}" style="border-left-color:${this.esc(g.color)}">
              <span style="display:inline-flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                <span class="gt3d-zone-dot" style="--zc:${this.esc(g.color)}"></span>
                <span>${this.esc(g.name)}</span>
              </span>
              <span class="cnt">${g.members.length} 台</span>
            </div>
          `).join('')}</div>
        </div>`
      : '';
    this.mountInspector(sig, `
      <div class="gt3d-hint">点击任意机器查看实时缓冲与连线；按 <b>Shift + 点击/拖拽</b> 框选多台机器创建编组；按 <b>4</b> 移动、按 <b>3</b> 拉线。</div>
      ${listHtml}
    `);
    this.inspectorEl.querySelectorAll<HTMLElement>('[data-egroup]').forEach(el => {
      el.addEventListener('click', () => this.flyToGroup(el.dataset.egroup!));
    });
  }

  /** 多选 / 编组管理面板（创建、编辑名称与颜色、解散、增减成员、一键启停、整组移动） */
  private renderMultiInspector(): void {
    if (!this.scene) return;
    const sc = this.scene;
    const ids = [...this.selectedIds];
    const groups = getLiveBoardGroups(this.bridge, this.currentDim);
    const exactGroup = findExactGroupForSelection(groups, this.selectedIds);

    const nodes = ids.map(id => sc.state.nodes.find(n => n.id === id)).filter((x): x is SceneNode => !!x);
    const devMap = new Map(this.bridge.Game.state.devices.map(d => [d.id, d]));
    let devCount = 0, runningCount = 0, pausedCount = 0, issueCount = 0, contCount = 0;
    for (const n of nodes) {
      const nm = sc.meta.get(n.id);
      if (nm?.entityKind === 'device') {
        devCount++;
        const rd = devMap.get(n.id);
        if (rd?.paused || n.status === 'off') pausedCount++;
        else if (n.status === 'running') runningCount++;
        else if (n.status === 'no-power' || n.status === 'no-input' || n.status === 'output-full') issueCount++;
      } else {
        contCount++;
      }
    }

    // 检查选区与已有编组的归属冲突 / 扩展可能
    const touchedGroups = groups.filter(g => g.members.some(mid => this.selectedIds.has(mid)));
    const singleTouched = !exactGroup && touchedGroups.length === 1 ? touchedGroups[0] : null;
    const canExtendSingle = !!singleTouched && singleTouched.members.every(mid => this.selectedIds.has(mid));
    const canShrinkSingle = !!singleTouched && ids.every(id => singleTouched.members.includes(id));

    // 统计编组进出外部连线与内部连线
    let internalWires = 0, externalWires = 0;
    for (const w of sc.state.wires) {
      const aIn = this.selectedIds.has(w.a), bIn = this.selectedIds.has(w.b);
      if (aIn && bIn) internalWires++;
      else if (aIn || bIn) externalWires++;
    }

    const isEditing = !!(exactGroup && this.editingGroupId === exactGroup.id);
    const sig = JSON.stringify(['multi', this.currentDim, ids, touchedGroups, isEditing, this.creatingGroup, devCount, contCount,
      nodes.slice(0, 32).map(n => [n.id, sc.meta.get(n.id)?.customLabel])]);
    const updateCounts = () => {
      setText(this.inspectorEl.querySelector('[data-running]'), `${runningCount} / ${pausedCount}`);
      const issues = this.inspectorEl.querySelector<HTMLElement>('[data-issues]')!;
      issues.style.color = issueCount ? '#f0a642' : '#7ee2a8';
      setText(issues, `${issueCount} 台`);
      for (const row of this.inspectorEl.querySelectorAll<HTMLElement>('[data-mnode]')) {
        const status = nodes.find(n => n.id === row.dataset.mnode)?.status;
        row.classList.toggle('warn', status === 'no-power' || status === 'output-full' || status === 'no-input');
      }
      setText(this.inspectorEl.querySelector('[data-wires]'), `${internalWires} / ${externalWires} 条`);
    };
    if (sig === this.lastInspectorSig) return updateCounts();

    const renderColorForm = (formId: string, initName: string, initColor: string, submitLabel: string) => `
      <div class="gt3d-group-form" id="${formId}">
        <div class="gt3d-group-form-row">
          <input type="text" maxlength="48" id="gt3d-gf-name" value="${this.esc(initName)}" placeholder="输入编组名称" />
          <input type="color" id="gt3d-gf-color" value="${this.esc(initColor)}" title="自定义颜色" />
        </div>
        <div class="gt3d-color-swatches">
          ${GROUP_COLOR_PRESETS.map(c => `<button type="button" class="gt3d-swatch ${c.toLowerCase() === initColor.toLowerCase() ? 'active' : ''}" data-swatch="${c}" style="background:${c}" title="${c}"></button>`).join('')}
        </div>
        <div class="gt3d-actions" style="margin-top:2px">
          <button type="button" class="gt3d-btn active" id="gt3d-gf-save">${submitLabel}</button>
          <button type="button" class="gt3d-btn" id="gt3d-gf-cancel">取消</button>
        </div>
      </div>
    `;

    const headerTitle = exactGroup
      ? `<span style="display:inline-flex;align-items:center;gap:6px"><span class="gt3d-zone-dot" style="--zc:${this.esc(exactGroup.color)}"></span>${this.esc(exactGroup.name)}</span>`
      : `已多选 ${nodes.length} 台建筑`;

    this.mountInspector(sig, `
      <div class="gt3d-head-row">
        <div class="gt3d-head-title">${headerTitle}</div>
        <button type="button" class="gt3d-btn" id="gt3d-multi-clear" style="padding:2px 7px;font-size:11px;flex:none">取消选择</button>
      </div>
      <div class="gt3d-sub">${exactGroup ? `编组 ${exactGroup.id} · ` : ''}${devCount} 台机器 · ${contCount} 个容器</div>
      ${isEditing && exactGroup ? renderColorForm('gt3d-edit-g', exactGroup.name, exactGroup.color, '保存编组') : ''}
      ${!exactGroup && this.creatingGroup ? renderColorForm('gt3d-new-g', '新编组', GROUP_COLOR_PRESETS[groups.length % GROUP_COLOR_PRESETS.length], '创建编组') : ''}
      <div class="gt3d-sec">
        <div class="gt3d-row"><span>运行中 / 已暂停</span><span data-running></span></div>
        <div class="gt3d-row"><span>异常告警</span><span data-issues></span></div>
        <div class="gt3d-row"><span>组内连线 / 进出外线</span><span data-wires></span></div>
      </div>
      <div class="gt3d-actions">
        ${exactGroup ? `
          <button type="button" class="gt3d-btn" id="gt3d-g-edit">${isEditing ? '收起编辑' : '改名/换色'}</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-g-dissolve">解散编组</button>
        ` : `
          ${touchedGroups.length === 0 ? `<button type="button" class="gt3d-btn active" id="gt3d-g-create">创建编组</button>` : ''}
          ${canExtendSingle ? `<button type="button" class="gt3d-btn active" id="gt3d-g-sync-members">加入「${this.esc(singleTouched!.name)}」(${ids.length})</button>` : ''}
          ${canShrinkSingle && ids.length >= 2 ? `<button type="button" class="gt3d-btn" id="gt3d-g-sync-members">仅保留选中到「${this.esc(singleTouched!.name)}」</button>` : ''}
        `}
        <button type="button" class="gt3d-btn" id="gt3d-g-move" title="切到移动模式，按住组内任意一台机器即可整组拖拽">整组移动</button>
        ${devCount > 0 ? `
          <button type="button" class="gt3d-btn" id="gt3d-g-start">全部启动</button>
          <button type="button" class="gt3d-btn" id="gt3d-g-pause">全部暂停</button>
        ` : ''}
      </div>
      ${!exactGroup && touchedGroups.length > 0 && !canExtendSingle && !canShrinkSingle ? `
        <div class="gt3d-hint" style="margin-top:6px">选区跨越已有编组（${touchedGroups.map(g => this.esc(g.name)).join('、')}），如需重新编组请先解散原编组。</div>
      ` : ''}
      <div class="gt3d-sec">
        <h4>成员列表（${nodes.length} · Shift+点地图可增减）</h4>
        <div class="gt3d-list">${nodes.slice(0, 32).map(n => {
          const nm = sc.meta.get(n.id)!;
          const base = this.itemLabel(nm.gtType) || nm.spec.name;
          const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
          const warn = n.status === 'no-power' || n.status === 'output-full' || n.status === 'no-input';
          return `<div class="gt3d-item ${warn ? 'warn' : ''}" data-mnode="${n.id}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <button type="button" class="gt3d-btn" data-mrem="${n.id}" title="${exactGroup ? '从编组移出' : '移出选区'}" style="padding:1px 6px;font-size:10.5px;flex:none">×</button>
          </div>`;
        }).join('')}</div>
      </div>
    `);
    updateCounts();

    this.inspectorEl.querySelector('#gt3d-multi-clear')?.addEventListener('click', () => this.setSelection([]));
    this.inspectorEl.querySelector('#gt3d-g-move')?.addEventListener('click', () => {
      this.setMode('move');
      this.toast('移动模式已开启：按住组内任意一台建筑拖拽即可整组移动', 'info');
    });
    this.inspectorEl.querySelector('#gt3d-g-start')?.addEventListener('click', () => {
      const r = liveSetBatchPaused(this.bridge, ids, false);
      this.syncLiveState();
      this.refreshInspector(true);
      this.toast(r.changed > 0 ? `已启动 ${r.changed} 台设备（共 ${r.totalDevices} 台）` : '组内设备均已处于运行状态', 'ok');
    });
    this.inspectorEl.querySelector('#gt3d-g-pause')?.addEventListener('click', () => {
      const r = liveSetBatchPaused(this.bridge, ids, true);
      this.syncLiveState();
      this.refreshInspector(true);
      this.toast(r.changed > 0 ? `已暂停 ${r.changed} 台设备（共 ${r.totalDevices} 台）` : '组内设备均已暂停', 'info');
    });

    // 创建 / 编辑编组表单事件
    const bindGroupForm = (onCommit: (name: string, color: string) => void, onCancel: () => void) => {
      const nameInp = this.inspectorEl.querySelector('#gt3d-gf-name') as HTMLInputElement | null;
      const colInp = this.inspectorEl.querySelector('#gt3d-gf-color') as HTMLInputElement | null;
      this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-swatch]').forEach(sw => {
        sw.addEventListener('click', () => {
          if (colInp) colInp.value = sw.dataset.swatch!;
          this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-swatch]').forEach(b => b.classList.toggle('active', b === sw));
        });
      });
      const submit = () => {
        if (!nameInp || !colInp) return;
        onCommit(nameInp.value, colInp.value);
      };
      this.inspectorEl.querySelector('#gt3d-gf-save')?.addEventListener('click', submit);
      this.inspectorEl.querySelector('#gt3d-gf-cancel')?.addEventListener('click', onCancel);
      nameInp?.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); onCancel(); }
      });
    };

    if (isEditing && exactGroup) {
      bindGroupForm(
        (name, color) => {
          const r = liveEditBoardGroup(this.bridge, this.currentDim, exactGroup.id, name, color);
          if (!r.ok) { this.toast(r.msg ?? '保存失败', 'err'); return; }
          this.editingGroupId = null;
          this.syncGroupZones();
          this.updateMapLabels();
          this.refreshInspector(true);
          this.needsRebuild = true;
          this.toast(`已更新编组「${name.trim()}」`, 'ok');
        },
        () => { this.editingGroupId = null; this.refreshInspector(true); },
      );
    } else if (!exactGroup && this.creatingGroup) {
      bindGroupForm(
        (name, color) => {
          const r = liveCreateBoardGroup(this.bridge, this.currentDim, ids, name, color);
          if (!r.ok) { this.toast(r.msg ?? '创建失败', 'err'); return; }
          this.creatingGroup = false;
          this.syncGroupZones();
          this.updateMapLabels();
          this.refreshInspector(true);
          this.needsRebuild = true;
          this.toast(`已创建编组「${r.group?.name ?? name}」（${ids.length} 台）`, 'ok');
        },
        () => { this.creatingGroup = false; this.refreshInspector(true); },
      );
    }

    this.inspectorEl.querySelector('#gt3d-g-create')?.addEventListener('click', () => {
      this.creatingGroup = !this.creatingGroup;
      this.refreshInspector(true);
      const inp = this.inspectorEl.querySelector('#gt3d-gf-name') as HTMLInputElement | null;
      if (inp) { inp.focus(); inp.select(); }
    });
    this.inspectorEl.querySelector('#gt3d-g-edit')?.addEventListener('click', () => {
      if (!exactGroup) return;
      this.editingGroupId = this.editingGroupId === exactGroup.id ? null : exactGroup.id;
      this.refreshInspector(true);
      const inp = this.inspectorEl.querySelector('#gt3d-gf-name') as HTMLInputElement | null;
      if (inp) { inp.focus(); inp.select(); }
    });
    this.inspectorEl.querySelector('#gt3d-g-dissolve')?.addEventListener('click', () => {
      if (!exactGroup) return;
      const r = liveRemoveBoardGroup(this.bridge, this.currentDim, exactGroup.id);
      if (!r.ok) { this.toast(r.msg ?? '解散失败', 'err'); return; }
      this.editingGroupId = null;
      this.syncGroupZones();
      this.updateMapLabels();
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.toast(`已解散编组「${exactGroup.name}」（保留所有机器）`, 'info');
    });
    this.inspectorEl.querySelector('#gt3d-g-sync-members')?.addEventListener('click', () => {
      if (!singleTouched) return;
      const r = liveUpdateBoardGroupMembers(this.bridge, this.currentDim, singleTouched.id, ids);
      if (!r.ok) { this.toast(r.msg ?? '更新成员失败', 'err'); return; }
      this.syncGroupZones();
      this.updateMapLabels();
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.toast(`已更新编组「${singleTouched.name}」成员（共 ${ids.length} 台）`, 'ok');
    });

    // 成员列表点击定位 / 移出
    this.inspectorEl.querySelectorAll<HTMLElement>('[data-mnode]').forEach(row => {
      row.addEventListener('click', ev => {
        if ((ev.target as HTMLElement).closest('[data-mrem]')) return;
        const nid = row.dataset.mnode!;
        void this.navigateHere(nid,'scene3d','center');
      });
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-mrem]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const remId = btn.dataset.mrem!;
        const next = ids.filter(x => x !== remId);
        if (exactGroup) {
          const r = liveUpdateBoardGroupMembers(this.bridge, this.currentDim, exactGroup.id, next);
          if (!r.ok) { this.toast(r.msg ?? '移出成员失败', 'err'); return; }
          this.setSelection(r.dissolved ? [] : next);
          this.toast(r.dissolved ? `编组「${exactGroup.name}」不足 2 台，已自动解散` : `已从「${exactGroup.name}」移出 ${remId}`, 'info');
        } else {
          this.setSelection(next);
        }
      });
    });
  }

  private mapBounds(): { x0: number; y0: number; span: number } {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const key of this.scene?.state.chunks ?? []) {
      const [cx, cy] = key.split(',').map(Number);
      x0 = Math.min(x0, cx * 16); y0 = Math.min(y0, cy * 16);
      x1 = Math.max(x1, cx * 16 + 16); y1 = Math.max(y1, cy * 16 + 16);
    }
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 16; y1 = 16; }
    const span = Math.max(x1 - x0, y1 - y0, 16) + 8;
    return { x0: x0 - 4, y0: y0 - 4, span };
  }

  private drawMinimap(): void {
    if (!this.scene || !this.renderer) return;
    const ctx = this.minimapEl.getContext('2d')!;
    const { x0, y0, span } = this.mapBounds();
    const s = this.minimapEl.width / span;
    const th = this.currentTheme;
    const pal = th === 'endfield'
      ? { bg: '#eaeae6', chunk: '#ffffff', border: '#c4c4bc', sel: '#161616', run: '#1c7c48', pow: '#0068a8', idle: '#c27b00', dim: '#d0d0c8', hit: '#161616', vp: '#161616' }
      : th === 'ae'
        ? { bg: '#8a8fa6', chunk: '#b5bacd', border: '#6e738a', sel: '#ffffff', run: '#087f96', pow: '#4d5cc2', idle: '#8c6520', dim: '#7e839a', hit: '#00c4e8', vp: '#007d97' }
        : { bg: '#080a0d', chunk: '#1b2430', border: '#2b3746', sel: '#ffffff', run: '#4fc98a', pow: '#5aa0e0', idle: '#e0a13c', dim: '#2a3340', hit: '#ffe066', vp: 'rgba(224,161,60,0.85)' };

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
    if (resolveDimBiome(this.currentDim) === 'garden') {
      // 花园为无限无边界地图：小地图整面铺满草坪底色 + 区块网格线
      ctx.fillStyle = th === 'classic' ? '#1c3323' : pal.chunk;
      ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
      ctx.strokeStyle = th === 'classic' ? 'rgba(92, 168, 104, 0.28)' : pal.border;
      const cMinX = Math.floor(x0 / 16) - 1;
      const cMaxX = Math.ceil((x0 + span) / 16) + 1;
      const cMinY = Math.floor(y0 / 16) - 1;
      const cMaxY = Math.ceil((y0 + span) / 16) + 1;
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        const px = (cx * 16 - x0) * s;
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, this.minimapEl.height); ctx.stroke();
      }
      for (let cy = cMinY; cy <= cMaxY; cy++) {
        const py = (cy * 16 - y0) * s;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(this.minimapEl.width, py); ctx.stroke();
      }
    } else {
      for (const key of this.scene.state.chunks) {
        const [cx, cy] = key.split(',').map(Number);
        ctx.fillStyle = pal.chunk;
        ctx.fillRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
        ctx.strokeStyle = pal.border;
        ctx.strokeRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
      }
    }
    // 编组分区色块（与 3D 地板标线同步）
    if (this.showGroups && this.groupBounds.length > 0) {
      for (const gb of this.groupBounds) {
        const rx = (gb.zx0 - x0) * s;
        const ry = (gb.zy0 - y0) * s;
        const rw = Math.max(4, (gb.zx1 - gb.zx0) * s);
        const rh = Math.max(4, (gb.zy1 - gb.zy0) * s);
        ctx.fillStyle = gb.group.color + '2e';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = gb.group.color;
        ctx.lineWidth = gb.memberIds.every(id => this.selectedIds.has(id)) ? 1.8 : 1;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.lineWidth = 1;
    }
    for (const m of this.scene.state.nodes) {
      const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
      const sMatch = this.renderer.searchMatchIds;
      ctx.fillStyle = (m.id === this.selectedId || this.selectedIds.has(m.id))
        ? pal.sel
        : sMatch
          ? (sMatch.has(m.id) ? pal.hit : pal.dim)
          : (m.status === 'running' ? pal.run : m.status === 'no-power' ? pal.pow : pal.idle);
      ctx.fillRect((m.x - x0) * s, (m.y - y0) * s, Math.max(2, sp.w * s), Math.max(2, sp.d * s));
    }
    const [cx, cy] = this.renderer.center;
    ctx.strokeStyle = pal.vp;
    const half = span / (2 * this.renderer.zoom);
    ctx.strokeRect((cx - half / 2 - x0) * s, (cy - half / 2 - y0) * s, half * s, half * s);
  }

  private toast(text: string, kind: 'info' | 'ok' | 'err'): void {
    const toast = document.createElement('div');
    toast.className = `gt3d-toast ${kind}`;
    toast.textContent = text;
    this.toastsEl.append(toast);
    if (this.toastsEl.childElementCount > 4) this.toastsEl.firstElementChild?.remove();
    window.setTimeout(() => toast.remove(), 3200);
  }
}
