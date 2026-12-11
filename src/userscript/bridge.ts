import type { GtIdleSave } from '../gtidle/importer';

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
    dimensions?: () => { id: string; name: string }[];
    energyCapacity?: (d: unknown) => number;
    setCircuit?: (id: string, n: number) => unknown;
    setAutoRecipe?: (id: string, on: boolean) => unknown;
    autoRecipeEnabled?: (d: unknown) => boolean;
    containerNumber?: (d: unknown) => number | string;
    takeFromMachine?: (id: string, side: string, item: string, count?: number) => unknown;
    transfer?: (from: string, to: string, item: string, count: number, dim?: string) => unknown;
  };
  ui: {
    dim: string;
    tab?: string;
    factorySub?: string;
    boardExpanded?: boolean;
    selectedPort?: unknown;
    [k: string]: unknown;
  };
  ITEMS: Record<string, { name?: string; icon?: string; container?: boolean; device?: boolean; volume?: number; voltage?: number; tier?: string; [k: string]: unknown }>;
  assetURL?: (iconId: string) => string;
  render: () => void;
  attempt: (fn: () => unknown) => unknown;
  notify?: (msg: string) => void;
  configDialog?: (id: string) => void;
  focusEntity?: (id: string) => void;
  camera?: () => { x: number; y: number; z: number };
  applyCamera?: () => unknown;
  BoardTools?: { select?: (ids: string[]) => void };
  recipeDialog?: (id: string) => void;
  factoryRecipePicker?: (id: string, edit?: boolean, group?: boolean) => void;
  machineInputDialog?: (id: string) => void;
  filterDialog?: (id: string, key: string) => void;
  drawerUpgradeDialog?: (id: string) => void;
  itemImage?: (id: string) => string;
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
  if (pw.__GTIDLE_3D_BRIDGE__?.Game?.state) {
    return pw.__GTIDLE_3D_BRIDGE__;
  }

  try {
    const s = document.createElement('script');
    s.textContent = `(function(){
      try {
        if (typeof Game !== 'undefined' && Game && Game.state && typeof ITEMS !== 'undefined') {
          window.__GTIDLE_3D_BRIDGE__ = {
            Game: Game,
            ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },
            ITEMS: ITEMS,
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
            itemImage: typeof itemImage === 'function' ? itemImage : undefined,
            assetURL: typeof assetURL === 'function' ? assetURL : (typeof nativeAssetURL === 'function' ? nativeAssetURL : undefined),
          };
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
  bridge.ui.dim = node.dim;
  bridge.ui.tab = 'factory';
  bridge.ui.factorySub = '连接';
  bridge.ui.boardExpanded = true;
  bridge.ui.selectedPort = null;
  bridge.Game.setDimension?.(node.dim);
  bridge.render();

  const p = bridge.Game.state.positions?.[`connection:${node.dim}:${node.id}`];
  const frame = document.querySelector('.board-scroll') as HTMLElement | null;
  if (p && frame && bridge.camera && bridge.applyCamera) {
    const cam = bridge.camera();
    const z = Math.max(0.55, Math.min(1, (frame.clientWidth - 40) / (p.w || 300)));
    cam.z = z;
    cam.x = (frame.clientWidth - (p.w || 300) * z) / 2 - p.x * z;
    cam.y = Math.max(80, (frame.clientHeight - (p.h || 480) * z) / 2) - p.y * z;
    bridge.applyCamera();
  }
  bridge.BoardTools?.select?.([node.id]);
  return true;
}

/** 根据两端可用端口自动为 GTIdle 的 Game.connect 挑选兼容端口并执行连接 */
export function liveConnect(
  bridge: GtIdleLiveBridge,
  fromId: string,
  toId: string,
  kind: 'item' | 'pipe' | 'wire',
): { ok: boolean; msg?: string } {
  try {
    const { Game, attempt } = bridge;
    let fromPort: string | undefined;
    let toPort: string | undefined;

    if (Game.ports) {
      const aPorts = Game.ports(fromId).filter(p => p.kind === kind && p.direction === 'out');
      const bPorts = Game.ports(toId).filter(p => p.kind === kind && p.direction === 'in');
      if (kind === 'pipe') {
        const match = aPorts.find(ap => bPorts.some(bp => !ap.fluid || !bp.fluid || ap.fluid === bp.fluid));
        if (match) {
          fromPort = match.key;
          toPort = bPorts.find(bp => !match.fluid || !bp.fluid || match.fluid === bp.fluid)?.key;
        }
      }
      fromPort ??= aPorts[0]?.key;
      toPort ??= bPorts[0]?.key;
    }

    let ok = true;
    let errMsg: string | undefined;
    const res = attempt(() => {
      try {
        return Game.connect(kind, fromId, toId, null, fromPort, toPort);
      } catch (e) {
        ok = false;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (!ok || res === false) return { ok: false, msg: errMsg ?? 'GTIdle 拒绝了此连接（请检查端口、材料或工具）' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

export function liveDisconnect(bridge: GtIdleLiveBridge, edgeId: string): { ok: boolean; msg?: string } {
  try {
    let errMsg: string | undefined;
    let failed = false;
    const res = bridge.attempt(() => {
      try {
        return bridge.Game.disconnect(edgeId);
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) return { ok: false, msg: errMsg ?? '断开失败（检查扳手/剪线钳或背包空间）' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

export function liveTogglePause(bridge: GtIdleLiveBridge, deviceId: string): boolean {
  const dev = bridge.Game.state.devices.find(d => d.id === deviceId);
  if (!dev) return false;
  bridge.attempt(() => { dev.paused = !dev.paused; });
  return !!dev.paused;
}