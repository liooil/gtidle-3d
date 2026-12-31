import type { GtIdleBoardBounds, GtIdleBoardGroup, GtIdleSave } from './importer';

export interface StorageCell {
  item: string;
  n: number;
  entity?: string;
}

export interface DisplayStorageCell {
  cell: StorageCell | null;
  index: number;
  total: number;
}

export interface GtIdleRecipe {
  id: string;
  out: string;
  n: number;
  input?: Record<string, number>;
  catalogInput?: Record<string, number>;
  outputs?: Record<string, number>;
  catalysts?: Record<string, number>;
  seconds?: number;
  eut?: number;
  eu?: number;
  steam?: number;
  fuelTicks?: number;
  circuit?: number;
  heat?: number;
  machine?: string;
  cat?: string;
  tool?: string;
  wear?: number;
  structure?: boolean;
  blocked?: boolean;
  buildingOnly?: boolean;
  cauldronCraft?: boolean;
  castingOnly?: boolean;
  audited?: boolean;
  chanceOutputs?: Record<string, number> | Array<Record<string, unknown>>;
  tools?: Record<string, number>;
  hvContent?: boolean;
  cleanroom?: boolean;
  minMachineTier?: string | number;
  [k: string]: unknown;
}

export interface GtIdleDismantleResult {
  completed?: boolean;
  machines?: number;
  cards?: number;
  connections?: number;
  overflow?: boolean;
  lossKey?: string;
  lost?: Record<string, number>;
  returned?: Record<string, number>;
  contentsLost?: boolean;
  contentsKey?: string;
  destroyed?: Record<string, number>;
  unfinished?: Record<string, number>;
  processing?: number;
  energy?: number;
  heat?: number;
}

export interface CatalogHistoryEntry {
  id: string;
  mode: 'makes' | 'uses' | 'runs' | 'mineral';
  flowRoot: string;
}

export interface CraftView {
  query: string;
  itemPage: number;
  recipePage: number;
  selected: string;
  mode: CatalogHistoryEntry['mode'];
  flowRoot: string;
  flowPage: number;
  flowStep: string;
  history: CatalogHistoryEntry[];
  future: CatalogHistoryEntry[];
}

export interface GtIdleLiveBridge {
  Game: {
    state: GtIdleSave;
    node: (id: string) => Record<string, unknown> | null;
    connect: (
      kind: 'item' | 'pipe' | 'wire',
      from: string,
      to: string,
      network?: string | null,
      fromPort?: string,
      toPort?: string,
      selectedMaterial?: string,
    ) => unknown;
    disconnect: (edgeId: string, opts?: Record<string, unknown>) => unknown;
    ports?: (id: string) => { key: string; kind: string; direction: string; fluid?: string }[];
    save: () => unknown;
    setDimension?: (dim: string) => void;
    moveNode?: (id: string, x: number, y: number) => { x: number; y: number; w: number; h: number };
    moveNodes?: (ids: string[], dx: number, dy: number, preview?: boolean) => unknown;
    createNodeMovePreview?: (ids: string[]) => (dx: number, dy: number) => unknown;
    createBoardGroup?: (ids: string[], name: string, color?: string) => GtIdleBoardGroup;
    editBoardGroup?: (id: string, name: string, color: string) => void;
    removeBoardGroup?: (id: string) => void;
    boardBounds?: (dim?: string) => GtIdleBoardBounds | null | undefined;
    cardSize?: (d: {type: string; dim: string; id: string}) => {width: number; height: number};
    dimensions?: () => { id: string; name: string }[];
    energyCapacity?: (d: unknown) => number;
    setCircuit?: (id: string, n: number) => unknown;
    setAutoRecipe?: (id: string, on: boolean) => unknown;
    autoRecipeEnabled?: (d: unknown) => boolean;
    containerNumber?: (d: unknown) => number | string;
    containerSlots?: (c: unknown) => number;
    drawerUnits?: (c: unknown) => number;
    drawerCapacity?: (c: unknown, item?: string) => number;
    configureContainer?: (id: string, label?: string, bookmark?: boolean) => unknown;
    storage?: (id: string, dim?: string) => { used: number; capacity?: number };
    sharedCapacity?: () => number;
    storageEntity?: (id: string) => Record<string, any> | null;
    storageCells?: (id: string, dim?: string) => (StorageCell | null)[];
    organizeStorage?: (id: string, mode: string, dim?: string) => unknown;
    splitStorageCell?: (id: string, index: number, n: number, dim?: string) => number;
    moveStorageCell?: (from: string, index: number, to: string, target: number | null, dim?: string) => unknown;
    discardStorageCell?: (id: string, index: number, dim?: string) => unknown;
    discard?: (id: string, n: number, dim?: string, containerId?: string | null, storageId?: string | null) => unknown;
    itemSlots?: (d: unknown) => { in: number; out: number };
    machineItemCells?: (d: unknown, side: 'in' | 'out') => ({ item: string; n: number } | null)[];
    machineFluidSlots?: (d: unknown) => {
      spec?: { input?: Set<string>; output?: Set<string> };
      slots: { fluid: string | null; n: number; capacity: number }[];
      legacy: unknown[];
    } | null;
    fluidStorageInfo?: (d: unknown) => { capacity: number; entries: [string, number][]; fixedFluid?: string };
    putStorageCellInMachine?: (storageId: string, index: number, deviceId: string, side: 'in', targetIndex: number, dim?: string) => unknown;
    takeMachineItemToStorage?: (deviceId: string, side: 'in' | 'out', item: string, n: number, storageId: string, targetIndex: number | null, dim?: string, sourceIndex?: number | null) => unknown;
    moveMachineCell?: (from: string, side: 'in' | 'out', index: number, to: string, targetSide: 'in' | 'out', targetIndex: number, dim?: string) => unknown;
    isBucket?: (type?: string) => boolean;
    isFluidCell?: (item?: string) => boolean;
    bucketDragDirection?: (bucketId: string, targetId: string, fluid?: string, slotIndex?: number | null) => 'take' | 'pour';
    useBucketOnMachine?: (bucketId: string, deviceId: string, fluid: string, dim?: string, slotIndex?: number | null, options?: { direction?: 'take' | 'pour' }) => unknown;
    useBucketOnContainer?: (bucketId: string, containerId: string, dim?: string, options?: { direction?: 'take' | 'pour' }) => unknown;
    useFluidCellOnMachine?: (storage: string, index: number, deviceId: string, fluid: string, dim?: string, slotIndex?: number | null, options?: { direction?: 'take' | 'pour' }) => unknown;
    useFluidCellOnContainer?: (storage: string, index: number, containerId: string, dim?: string, options?: { direction?: 'take' | 'pour' }) => unknown;
    count?: (itemId: string, dim?: string) => number;
    machineRecipes?: (type: string) => GtIdleRecipe[];
    machineRecipeStats?: (machine: unknown, recipe: GtIdleRecipe) => { seconds: number; eut: number };
    automaticOnlyMachine?: (type: string) => boolean;
    isForestryFarm?: (device: unknown) => boolean;
    isTrash?: (device: unknown) => boolean;
    isSmeltery?: (device: unknown) => boolean;
    minerSpec?: (type: string) => unknown;
    order?: (id: string, rid: string, mode: 'finite', batches: number, output: 'machine', priority: false) => void;
    orderSlots?: () => number;
    cancel?: (id: string) => void;
    prioritizeMachineOrder?: (id: string, index: number) => void;
    removeMachineQueue?: (id: string, index: number) => void;
    redirectOrderToMachine?: (id: string, expectedOutput: string, queueId?: string) => void;
    recipeForMachine?: (r: GtIdleRecipe, type: string) => GtIdleRecipe;
    recipeMachineTypes?: (r: GtIdleRecipe) => string[];
    recipeMachineLabel?: (r: GtIdleRecipe) => string;
    automaticMachine?: (type: string) => boolean;
    isAutoCraftRecipe?: (r: GtIdleRecipe) => boolean;
    craftMax?: (rid: string, dim?: string) => number;
    craftError?: (r: GtIdleRecipe, n: number, dim?: string) => string | null;
    craft?: (rid: string, n: number, dim?: string) => unknown;
    autoCraft?: (rid: string, n?: number, dim?: string) => { completed?: boolean; ready?: boolean; errors?: string[]; missing?: unknown[]; pending?: unknown[]; steps?: { recipe: string; n: number }[] };
    autoCraftPlan?: (rid: string, n?: number, dim?: string) => { ready?: boolean; errors?: string[]; missing?: unknown[]; pending?: unknown[]; steps?: { recipe: string; n: number }[] };
    craftQuantityReader?: (dim?: string, previous?: unknown) => { owned: (id: string) => number; amount: (id: string, recipe?: string) => number; wear: (id: string) => number };
    importSave?: (raw: string) => unknown;
    exportSave?: () => string;
    environment?: (dim: string) => Record<string, unknown>;
    buildMax?: (structureId: string, opts?: Record<string, unknown>) => number;
    structureInputs?: (structureId: string, opts?: Record<string, unknown>) => Record<string, number>;
    build?: (structureId: string, opts?: Record<string, unknown>) => { id: string; type: string; [k: string]: unknown };
    deployables?: (dim?: string) => Array<{ id: string; type: string; dim?: string; storage?: string | null; label?: string; deployed?: boolean; [k: string]: unknown }>;
    deploy?: (id: string, dim?: string) => { id: string; type: string; [k: string]: unknown };
    deployStorageMachine?: (entityId: string, x: number, y: number) => string;
    placeFactoryEntity?: (action: 'deploy' | 'build' | 'node', id: string, label?: string, options?: Record<string, unknown>) => { id: string; type: string; [k: string]: unknown };
    attachCard?: (id: string) => unknown;
    pack?: (id: string) => unknown;
    dismantle?: (ids: string[], options?: { preview?: boolean; discardContents?: boolean; contentsKey?: string; discardOverflow?: boolean; lossKey?: string }) => GtIdleDismantleResult;
    hasDeployed?: (type: string, dim?: string) => boolean;
    canAdjustOverclock?: (type: string) => boolean;
  };
  ui: {
    dim: string;
    tab?: string;
    factorySub?: string;
    boardExpanded?: boolean;
    selectedPort?: unknown;
    inventoryQuery?: string;
    factoryQuery?: string;
    [k: string]: unknown;
  };
  ITEMS: Record<string, { name?: string; icon?: string; fluid?: boolean; container?: boolean; device?: boolean; slots?: number; drawer?: boolean; volume?: number; voltage?: number; tier?: string; [k: string]: unknown }>;
  RECIPE_BY_ID?: Record<string, GtIdleRecipe>;
  RECIPES?: GtIdleRecipe[];
  STRUCTURES?: Array<{ id: string; name?: string; out?: string; input?: Record<string, number>; note?: string; retiredStructure?: boolean; blocked?: boolean; [k: string]: unknown }>;
  EDITION?: { version?: string; [k: string]: unknown };
  GAME_CHANGELOG?: unknown[];
  runGTOS?: (cmd: string) => { text: string; changed?: boolean; open?: () => void };
  GTOS_GUIDE?: Array<[string, Array<[string, string, string]>]>;
  FLUID_TEXTURES?: Record<string, { asset?: string; width?: number; height?: number; frame?: [number, number, number, number]; tint?: [number, number, number] }>;
  BUCKET_FLUID_COLORS?: Record<string, string>;
  selectCatalogItem?: (id: string, mode?: CatalogHistoryEntry['mode'], push?: boolean, flowRoot?: string) => void;
  assetURL?: (iconId: string) => string;
  storageDisplayCells?: (storage: string, dim: string) => DisplayStorageCell[];
  storageItemName?: (cell: StorageCell, entity?: Record<string, any> | null) => string;
  bucketImage?: (entity: Record<string, any>, cls?: string) => string;
  bucketContentLabel?: (entity: Record<string, any>) => string;
  fluidSurfaceTexture?: (fluidId: string, scope: string) => string;
  Search?: { score?: (query: string, ...fields: unknown[]) => number };
  craftView?: CraftView;
  Catalog?: {
    itemDocument?: (id: string) => unknown;
    recipes?: (id: string, mode?: 'makes' | 'uses') => GtIdleRecipe[];
    search?: (query?: string, group?: string) => string[];
    toolChoices?: (kind: string) => string[];
    toolLabel?: (kind: string) => string;
    itemId?: (id: string) => string;
    recipeId?: (id: string) => string;
  };
  openCatalogOrder?: (rid: string) => void;
  render: () => void;
  attempt: (fn: () => unknown) => unknown;
  notify?: (msg: string) => void;
  configDialog?: (id: string) => void;
  focusEntity?: (id: string) => void;
  camera?: () => { x: number; y: number; z: number };
  applyCamera?: () => unknown;
  BoardTools?: { select?: (ids: string[]) => void };
  recipeDialog?: (id: string) => void;
  factoryRecipePicker?: (id: string, edit?: boolean, group?: boolean, initial?: { recipe?: string; batches?: number }) => void;
  machineInputDialog?: (id: string) => void;
  filterDialog?: (id: string, key: string) => void;
  drawerUpgradeDialog?: (id: string) => void;
  fluidDiscardDialog?: (fluidId: string, containerId: string) => void;
  discardDialog?: (id: string, containerId?: string | null, storageId?: string | null) => void;
  itemImage?: (id: string) => string;
  customTitles?: (root: Element) => void;
  tabItemIcon?: (id: string) => string;
  dimensionBlockIcon?: (id: string) => string;
  __agentPatched?: boolean;
}

declare const unsafeWindow: (Window & typeof globalThis) | undefined;

declare global {
  interface Window {
    __GTIDLE_3D_BRIDGE__?: GtIdleLiveBridge;
    __GTIDLE_3D_ATLAS_URL__?: string;
  }
}

/** 获取真实页面 window（兼容 Tampermonkey @grant 沙箱下的 unsafeWindow 与普通模式 window） */
export function getPageWindow(): Window & typeof globalThis {
  return (typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow : window) as Window & typeof globalThis;
}

/**
 * 探测并绑定活体 GTIdle 运行时：
 * - 经典脚本版（B 站线上版 / 本地 classic.html）：通过页面上下文 <script> 读取全局词法作用域里的 const Game / let ui / const ITEMS；
 * - 本地 ESM 版：如果宿主挂了 window.__GTIDLE_3D_BRIDGE__ 则直接使用。
 */
export function probeGtIdleBridge(): GtIdleLiveBridge | null {
  const pw = getPageWindow();
  if (pw.__GTIDLE_3D_BRIDGE__?.Game?.state && pw.__GTIDLE_3D_BRIDGE__.craftView && pw.__GTIDLE_3D_BRIDGE__.__agentPatched) {
    return pw.__GTIDLE_3D_BRIDGE__;
  }

  try {
    const s = document.createElement('script');
    s.textContent = `(function(){
      try {
        var prev = window.__GTIDLE_3D_BRIDGE__ || {};
        var view = typeof craftView !== 'undefined' ? craftView : undefined;
        if (prev.Game?.state && prev.__agentPatched) {
          if (view) prev.craftView = view;
          return;
        }
        if (typeof Game !== 'undefined' && Game && Game.state && typeof ITEMS !== 'undefined') {
          window.__GTIDLE_3D_BRIDGE__ = Object.assign(prev, {
            Game: Game,
            craftView: view ?? prev.craftView,
            ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },
            ITEMS: ITEMS,
            RECIPE_BY_ID: typeof RECIPE_BY_ID !== 'undefined' ? RECIPE_BY_ID : undefined,
            RECIPES: typeof RECIPES !== 'undefined' ? RECIPES : undefined,
            STRUCTURES: typeof STRUCTURES !== 'undefined' ? STRUCTURES : undefined,
            EDITION: typeof EDITION !== 'undefined' ? EDITION : undefined,
            GAME_CHANGELOG: typeof GAME_CHANGELOG !== 'undefined' ? GAME_CHANGELOG : undefined,
            runGTOS: typeof runGTOS === 'function' ? runGTOS : undefined,
            GTOS_GUIDE: typeof GTOS_GUIDE !== 'undefined' ? GTOS_GUIDE : undefined,
            FLUID_TEXTURES: typeof FLUID_TEXTURES !== 'undefined' ? FLUID_TEXTURES : undefined,
            BUCKET_FLUID_COLORS: typeof BUCKET_FLUID_COLORS !== 'undefined' ? BUCKET_FLUID_COLORS : undefined,
            selectCatalogItem: typeof selectCatalogItem === 'function' ? selectCatalogItem : undefined,
            render: typeof render === 'function' ? render : function(){},
            attempt: typeof attempt === 'function' ? attempt : function(fn){ var r = fn(); if (Game.save) Game.save(); if (typeof render === 'function') render(); return r; },
            notify: typeof notify === 'function' ? notify : undefined,
            configDialog: typeof configDialog === 'function' ? configDialog : undefined,
            focusEntity: typeof focusEntity === 'function' ? focusEntity : undefined,
            camera: typeof camera === 'function' ? camera : undefined,
            applyCamera: typeof applyCamera === 'function' ? applyCamera : undefined,
            BoardTools: typeof BoardTools !== 'undefined' ? BoardTools : undefined,
            recipeDialog: typeof recipeDialog === 'function' ? recipeDialog : undefined,
            factoryRecipePicker: typeof factoryRecipePicker === 'function' ? factoryRecipePicker : undefined,
            machineInputDialog: typeof machineInputDialog === 'function' ? machineInputDialog : undefined,
            filterDialog: typeof filterDialog === 'function' ? filterDialog : undefined,
            drawerUpgradeDialog: typeof drawerUpgradeDialog === 'function' ? drawerUpgradeDialog : undefined,
            fluidDiscardDialog: typeof fluidDiscardDialog === 'function' ? fluidDiscardDialog : undefined,
            discardDialog: typeof discardDialog === 'function' ? discardDialog : undefined,
            itemImage: typeof itemImage === 'function' ? itemImage : undefined,
            customTitles: typeof customTitles === 'function' ? customTitles : undefined,
            tabItemIcon: typeof tabItemIcon === 'function' ? tabItemIcon : undefined,
            dimensionBlockIcon: typeof dimensionBlockIcon === 'function' ? dimensionBlockIcon : undefined,
            assetURL: typeof assetURL === 'function' ? assetURL : (typeof nativeAssetURL === 'function' ? nativeAssetURL : undefined),
            storageDisplayCells: typeof storageDisplayCells === 'function' ? storageDisplayCells : undefined,
            storageItemName: typeof storageItemName === 'function' ? storageItemName : undefined,
            bucketImage: typeof bucketImage === 'function' ? bucketImage : undefined,
            bucketContentLabel: typeof bucketContentLabel === 'function' ? bucketContentLabel : undefined,
            fluidSurfaceTexture: typeof fluidSurfaceTexture === 'function' ? fluidSurfaceTexture : undefined,
            Search: typeof Search !== 'undefined' ? Search : undefined,
            Catalog: typeof Catalog !== 'undefined' ? Catalog : undefined,
            openCatalogOrder: typeof openCatalogOrder === 'function' ? openCatalogOrder : undefined,
            __agentPatched: true,
          });
        }
      } catch (e) {}
    })();`;
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  } catch {
    /* fallback */
  }

  return pw.__GTIDLE_3D_BRIDGE__?.Game?.state ? pw.__GTIDLE_3D_BRIDGE__ : null;
}

/** 轮询等待 GTIdle 加载完成（最多等待 20 秒） */
export function waitForGtIdleBridge(timeoutMs = 20000): Promise<GtIdleLiveBridge | null> {
  return new Promise(resolve => {
    const hit = probeGtIdleBridge();
    if (hit) { resolve(hit); return; }
    const start = Date.now();
    const timer = window.setInterval(() => {
      const b = probeGtIdleBridge();
      if (b) {
        clearInterval(timer);
        resolve(b);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        resolve(null);
      }
    }, 300);
  });
}

/**
 * 真正的「切到 2D 连接画布定位」：
 * 切换到 工厂 -> 连接 视图，展开画布，把 2D 相机平滑居中到该卡片坐标并高亮选中。
 */
export function focusBoard2D(bridge: GtIdleLiveBridge, nodeId: string): boolean {
  const node = bridge.Game.node(nodeId) as { id: string; dim: string } | null;
  if (!node) return false;
  bridge.Game.setDimension?.(node.dim);
  bridge.ui.dim = node.dim;
  bridge.ui.tab = 'factory';
  bridge.ui.factorySub = '连接';
  bridge.ui.boardExpanded = true;
  bridge.ui.selectedPort = null;
  bridge.render();

  const p = bridge.Game.state.positions?.[`connection:${node.dim}:${node.id}`];
  const frame = document.querySelector('.board-scroll') as HTMLElement | null;
  if (p && frame && bridge.camera && bridge.applyCamera) {
    const cam = bridge.camera();
    const z = Math.max(0.55, Math.min(1, (frame.clientWidth - 40) / (p.w || 300)));
    cam.z = z;
    const rect=frame.getBoundingClientRect();
    const overlay=document.querySelector('.gtag-panel.open')?.getBoundingClientRect();
    let left=rect.left,right=rect.right;
    if (overlay && overlay.left<right && overlay.right>left) {
      if (overlay.left-left>right-overlay.right) right=overlay.left;
      else left=overlay.right;
    }
    cam.x = frame.scrollLeft + (left+right)/2 - rect.left - ((p.w || 300)/2+p.x)*z;
    cam.y = frame.scrollTop + (frame.clientHeight - (p.h || 480) * z) / 2 - p.y * z;
    bridge.applyCamera();
  }
  bridge.BoardTools?.select?.([node.id]);
  return true;
}

type LiveResult<T> = {ok: true; value: T} | {ok: false; msg: string};

// 宿主 attempt 会捕获异常并返回 false，保留原始报错供插件界面展示。
export function runAction<T>(bridge: GtIdleLiveBridge, dim: string, action: () => T, preview = false): LiveResult<T> {
  try {
    bridge.Game.setDimension?.(dim);
    bridge.ui.dim = dim;
    if (preview) return { ok: true, value: action() };
    let result: LiveResult<T> = {ok: false, msg: '操作未执行'};
    const status = bridge.attempt(() => {
      try { result = {ok: true, value: action()}; }
      catch (e) { result = {ok: false, msg: e instanceof Error ? e.message : String(e)}; throw e; }
    });
    if (status === false && (result as LiveResult<T>).ok) return {ok: false, msg: '操作失败，请检查存档状态'};
    return result as LiveResult<T>;
  } catch (e) { return {ok: false, msg: e instanceof Error ? e.message : String(e)}; }
}

export function liveCraftRecipe(bridge: GtIdleLiveBridge, dim: string, id: string, batches: number) {
  return runAction(bridge, dim, () => {
    if (!bridge.Game.craft) throw Error('当前版本不支持手动合成');
    bridge.Game.craft(id, batches, dim);
  });
}
