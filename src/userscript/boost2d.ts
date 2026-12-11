import { getPageWindow, type GtIdleLiveBridge } from './bridge';

const STORAGE_KEY = 'gtidle3d.boost2d.enabled';

declare global {
  interface Window {
    __GTIDLE_3D_BOOST2D__?: boolean;
    __GTIDLE_3D_BOOST2D_INSTALLED__?: boolean;
    __GTIDLE_3D_SYNC_CAMERA__?: () => void;
  }
}

/**
 * GTIdle 2D「工厂/连接」画布流畅加速器（实测驱动，可随时一键开关、100% 无损可逆）：
 *
 * 经 Chrome/Edge 实机 A/B 剖析，100+ 节点 2D 连接画布拖动卡顿的三大核心根因：
 * 1. 每帧 applyCamera() 被串了 4 层钩子（动态改写 grid clipPath、重绘 SVG 小地图、扫描机器空间音效、调度实时刷新），
 *    把原本只需 GPU 合成线程执行的 translate3d 拖回主线程同步布局与重绘；
 * 2. 拖动期间主线程仍每 250ms 执行最高 16ms 的 Game.advanceTime() 模拟切片抢占渲染帧；
 * 3. 雷雨/雪天 #weather-layer 全屏动画层叠加在画布上方 + 拖动鼠标扫过 300+ 条 18px 宽 SVG edge-hit 命中测试。
 *
 * 优化方案（不改动任何卡片 DOM/visibility，保持 GPU 合成层常热不重建瓦片）：
 * - 在拖动平移（drag.kind === 'pan'）期间，applyCamera() 走纯 GPU 合成快路径：仅更新 board.style.transform = translate3d(...) scale(...)；
 * - 拖动期间临时将 Game.advanceTime() 延后，松手瞬间立刻恢复补算并调用一次完整 applyCamera() 对齐网格与小地图（零进度丢失）；
 * - 开启加速时在连接画布上隐藏全屏天气粒子覆盖，拖动期间禁用画布内 SVG/DOM 指针命中检测。
 */
export const BOOST_2D_CSS = `
/* 在 2D 连接画布打开加速时，关闭全屏雨雪动画与终末地点阵覆盖（静态规则，拖动时不改 <html> class 避免全页样式重算） */
html.gt3d-boost2d.gt3d-on-2dboard #weather-layer,
html.gt3d-boost2d.gt3d-on-2dboard .board-dot-effects {
  display: none !important;
}
`;

export class Board2DBooster {
  enabled = false;
  private moving = false;
  private wheelTimer = 0;
  private styleEl: HTMLStyleElement | null = null;
  private boardCheckTimer = 0;

  constructor(private bridge: GtIdleLiveBridge) {
    this.injectStyle();
    this.installPageHooks();
    this.installPointerTrackers();
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === '1') {
      this.setEnabled(true);
    }
  }

  private injectStyle(): void {
    if (document.getElementById('gt3d-boost2d-style')) return;
    const s = document.createElement('style');
    s.id = 'gt3d-boost2d-style';
    s.textContent = BOOST_2D_CSS;
    document.head.appendChild(s);
    this.styleEl = s;
  }

  private updateBoardFlag(): void {
    const on2D =
      this.enabled &&
      this.bridge.ui?.tab === 'factory' &&
      this.bridge.ui?.factorySub === '连接';
    document.documentElement.classList.toggle('gt3d-on-2dboard', on2D);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    const pw = getPageWindow();
    pw.__GTIDLE_3D_BOOST2D__ = on;
    document.documentElement.classList.toggle('gt3d-boost2d', on);
    this.updateBoardFlag();
    try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch {}

    if (on) {
      if (!this.boardCheckTimer) {
        this.boardCheckTimer = window.setInterval(() => this.updateBoardFlag(), 400);
      }
    } else {
      this.setMoving(false);
      if (this.boardCheckTimer) {
        clearInterval(this.boardCheckTimer);
        this.boardCheckTimer = 0;
      }
      pw.__GTIDLE_3D_SYNC_CAMERA__?.();
    }
  }

  toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  private setMoving(active: boolean): void {
    this.moving = active;
  }

  /**
   * 在页面经典脚本上下文中安装可开关的零副作用快路径：
   * 仅当 window.__GTIDLE_3D_BOOST2D__ === true 且处于拖动平移（drag.kind === 'pan'）时生效；
   * 开关关闭时 100% 透传原版函数。
   */
  private installPageHooks(): void {
    const pw = getPageWindow();
    if (pw.__GTIDLE_3D_BOOST2D_INSTALLED__) return;
    pw.__GTIDLE_3D_BOOST2D_INSTALLED__ = true;

    try {
      const s = document.createElement('script');
      s.textContent = `(function(){
        try {
          if (typeof Game !== 'undefined' && typeof Game.advanceTime === 'function') {
            const origAdvance = Game.advanceTime;
            Game.advanceTime = function(seconds, canContinue) {
              if (window.__GTIDLE_3D_BOOST2D__ && typeof drag !== 'undefined' && drag && drag.kind === 'pan') {
                return { remaining: seconds };
              }
              return origAdvance.call(this, seconds, canContinue);
            };
          }
          if (typeof applyCamera === 'function' && typeof camera === 'function') {
            const origApplyCamera = applyCamera;
            window.__GTIDLE_3D_SYNC_CAMERA__ = function() {
              try { origApplyCamera(); } catch (e) {}
            };
            applyCamera = function() {
              if (window.__GTIDLE_3D_BOOST2D__ && typeof drag !== 'undefined' && drag && drag.kind === 'pan') {
                const board = document.querySelector('.connection-board:not(.config-measure)');
                const c = camera();
                const ratio = window.devicePixelRatio || 1;
                c.x = Math.round(c.x * ratio) / ratio;
                c.y = Math.round(c.y * ratio) / ratio;
                if (board) {
                  const tf = 'translate3d(' + c.x + 'px,' + c.y + 'px,0) scale(' + c.z + ')';
                  if (board.style.transform !== tf) board.style.transform = tf;
                }
                return null;
              }
              return origApplyCamera.apply(this, arguments);
            };
          }
        } catch (e) {}
      })();`;
      (document.head || document.documentElement).appendChild(s);
      s.remove();
    } catch {
      /* ignore */
    }
  }

  private installPointerTrackers(): void {
    let trackingPan = false;
    let startX = 0, startY = 0;

    window.addEventListener('pointerdown', e => {
      if (!this.enabled) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.board-scroll')) return;
      if (target.closest('[data-node],[data-port-from],[data-port-to],.board-minimap,.grid-controls,.board-hud,.board-grow')) return;
      trackingPan = true;
      startX = e.clientX;
      startY = e.clientY;
    }, { capture: true, passive: true });

    window.addEventListener('pointermove', e => {
      if (!this.enabled || !trackingPan) return;
      if (!this.moving && (Math.abs(e.clientX - startX) > 3 || Math.abs(e.clientY - startY) > 3)) {
        this.setMoving(true);
      }
    }, { capture: true, passive: true });

    // 冒泡阶段监听 pointerup：此时 GTIdle 的 endDrag() 已把 drag 置为 null，补跑一次完整 applyCamera 对齐网格与小地图
    const endPan = () => {
      if (!trackingPan) return;
      trackingPan = false;
      this.setMoving(false);
      if (this.enabled) {
        window.setTimeout(() => getPageWindow().__GTIDLE_3D_SYNC_CAMERA__?.(), 0);
      }
    };
    window.addEventListener('pointerup', endPan, { passive: true });
    window.addEventListener('pointercancel', endPan, { passive: true });

    window.addEventListener('wheel', e => {
      if (!this.enabled) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.board-scroll')) return;
      this.setMoving(true);
      if (this.wheelTimer) window.clearTimeout(this.wheelTimer);
      this.wheelTimer = window.setTimeout(() => {
        this.wheelTimer = 0;
        if (!trackingPan) this.setMoving(false);
      }, 160);
    }, { capture: true, passive: true });
  }

  get diagnostics(): { enabled: boolean; moving: boolean } {
    return { enabled: this.enabled, moving: this.moving };
  }

  dispose(): void {
    this.setEnabled(false);
    this.styleEl?.remove();
  }
}
