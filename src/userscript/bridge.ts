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
  };
  ui: {
    dim: string;
    tab?: string;
    factorySub?: string;
    [k: string]: unknown;
  };
  ITEMS: Record<string, { name?: string; [k: string]: unknown }>;
  render: () => void;
  attempt: (fn: () => unknown) => unknown;
  notify?: (msg: string) => void;
  configDialog?: (id: string) => void;
  focusEntity?: (id: string) => void;
}

declare global {
  interface Window {
    __GTIDLE_3D_BRIDGE__?: GtIdleLiveBridge;
  }
}

/**
 * 探测并绑定活体 GTIdle 运行时：
 * - 经典脚本版（B 站线上版 / 本地 classic.html）：通过页面上下文 <script> 读取全局词法作用域里的 const Game / let ui / const ITEMS；
 * - 本地 ESM 版：如果宿主挂了 window.__GTIDLE_3D_BRIDGE__ 则直接使用。
 */
export function probeGtIdleBridge(): GtIdleLiveBridge | null {
  if (window.__GTIDLE_3D_BRIDGE__?.Game?.state) {
    return window.__GTIDLE_3D_BRIDGE__;
  }

  // 在页面上下文注入一次性探针，把顶层 const/let 词法绑定暴露到 window.__GTIDLE_3D_BRIDGE__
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
          };
        }
      } catch (e) {}
    })();`;
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  } catch {
    // ignore CSP edge case, try direct indirect eval as fallback
    try {
      const fn = (0, eval)(`(function(){
        if (typeof Game !== 'undefined' && Game && Game.state) {
          return {
            Game, ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },
            ITEMS: typeof ITEMS !== 'undefined' ? ITEMS : {},
            render: typeof render === 'function' ? render : function(){},
            attempt: typeof attempt === 'function' ? attempt : function(f){ return f(); },
            notify: typeof notify === 'function' ? notify : undefined,
            configDialog: typeof configDialog === 'function' ? configDialog : undefined,
            focusEntity: typeof focusEntity === 'function' ? focusEntity : undefined,
          };
        }
        return null;
      })()`);
      if (fn) window.__GTIDLE_3D_BRIDGE__ = fn;
    } catch {
      /* not ready yet */
    }
  }

  return window.__GTIDLE_3D_BRIDGE__?.Game?.state ? window.__GTIDLE_3D_BRIDGE__ : null;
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
        // 流体按介质匹配，找不到再回退任意口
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
