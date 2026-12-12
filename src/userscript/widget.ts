import {
  buildGtIdleScene,
  type GtIdleScene,
} from '../gtidle/importer';
import { Renderer, type OverlayMode, type RenderVisual } from '../render/renderer';
import { computePaths3D, type Cell, type RouteMetrics } from '../core/routing';
import type { SceneNode } from '../core/types';
import { Board2DBooster } from './boost2d';
import { HybridAtlasManager } from './hybrid-atlas';
import {
  canMoveLiveNode,
  focusBoard2D,
  liveConnect,
  liveDisconnect,
  liveMoveNode,
  liveTogglePause,
  type GtIdleLiveBridge,
} from './bridge';
import { USERSCRIPT_CSS } from './styles';

type ToolMode = 'select' | 'move' | 'wire';
type WireKind = 'item' | 'pipe' | 'wire';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const DEFAULT_ZOOM = 0.5;
const WHEEL_STEP = 1.15;
const BTN_STEP = 1.25;
const SHOW_NAMES_KEY = 'gtidle3d.showNames.v1';
const SHOW_IDS_KEY = 'gtidle3d.showIds.v1';
export class GtIdle3DWidget {
  private hybridAtlas: HybridAtlasManager | null = null;
  private renderer: Renderer | null = null;
  private scene: GtIdleScene | null = null;
  private paths: Record<string, Cell[]> = {};
  private routeMetrics: RouteMetrics = { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 };
  private routeMs = 0;

  readonly boost2d: Board2DBooster;
  private rootEl!: HTMLElement;
  private dockEl!: HTMLElement;
  private boostFabEl!: HTMLButtonElement;
  private boostTopBtnEl!: HTMLButtonElement;
  private canvasEl!: HTMLCanvasElement;
  private minimapEl!: HTMLCanvasElement;
  private inspectorEl!: HTMLElement;
  private hubsEl!: HTMLElement;
  private statPowerEl!: HTMLElement;
  private statMetaEl!: HTMLElement;
  private badgeEl!: HTMLElement;
  private labelsEl!: HTMLElement;
  private toastsEl!: HTMLElement;
  private showNamesBtnEl!: HTMLButtonElement;
  private showIdsBtnEl!: HTMLButtonElement;
  private dimsEl!: HTMLElement;
  private zoomLabelEl!: HTMLElement;

  open = false;
  showNames = true;
  showIds = false;
  private labelEls = new Map<string, HTMLElement>();
  mode: ToolMode = 'select';
  wireKind: WireKind = 'item';
  currentDim = 'overworld';
  selectedId: string | null = null;
  movingId: string | null = null;
  wireSourceId: string | null = null;
  private modalNodeId: string | null = null;
  private modalEl: HTMLElement | null = null;

  private hoverCell: { x: number; y: number } | null = null;
  private ghost = new Set<string>();
  private needsRebuild = true;
  private pathsDirty = true;
  private lastBuild = 0;
  private lastSync = 0;
  private lastTopologySig = '';
  private lastInspectorSig = '';
  private lastHubsSig = '';
  private modalBuiltForId: string | null = null;
  private lastModalItemsSig = '';
  private raf = 0;
  private dragging = false;
  private moved = false;
  private dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  /** 正在按住直接拖拽的机器（移动模式下按住机器拖动，或任意模式按住机器拖动） */
  private dragMove: { id: string; grabDx: number; grabDy: number; startX: number; startY: number; curX: number; curY: number; ok: boolean; active: boolean } | null = null;
  private toasts: { text: string; kind: string; until: number }[] = [];

  constructor(private bridge: GtIdleLiveBridge) {
    this.boost2d = new Board2DBooster(bridge);
    this.showNames = localStorage.getItem(SHOW_NAMES_KEY) !== '0';
    this.showIds = localStorage.getItem(SHOW_IDS_KEY) === '1';
    this.mountStyles();
    this.mountDOM();
    this.bindEvents();
    this.syncBoostButtons();
    this.syncLabelButtons();
    this.currentDim = bridge.ui?.dim || 'overworld';
  }

  private mountStyles(): void {
    if (document.getElementById('gt3d-style')) return;
    const style = document.createElement('style');
    style.id = 'gt3d-style';
    style.textContent = USERSCRIPT_CSS;
    document.head.appendChild(style);
  }

  private mountDOM(): void {
    // 右下角悬浮栏：2D 画布流畅加速开关 + 3D 工厂视图入口
    const dock = document.createElement('div');
    dock.className = 'gt3d-dock';
    dock.id = 'gt3d-dock';

    const boostFab = document.createElement('button');
    boostFab.className = 'gt3d-fab';
    boostFab.id = 'gt3d-boost2d-fab';
    boostFab.type = 'button';
    boostFab.title = '加速原版 2D「工厂/连接」画布拖动：启用纯 GPU 合成平移快路径，暂停拖动期天气/小地图/模拟切片干扰';

    const fab = document.createElement('button');
    fab.className = 'gt3d-fab';
    fab.id = 'gt3d-fab';
    fab.type = 'button';
    fab.innerHTML = '<b>3D</b> 工厂视图 <kbd>F9</kbd>';

    // 阻止原版 GTIdle 在拖动后 500ms 内的全局 suppressClickUntil 吞掉右下角插件按钮点击
    window.addEventListener('click', e => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('#gt3d-boost2d-fab')) {
        e.stopImmediatePropagation();
        e.preventDefault();
        this.toggleBoost2D();
      } else if (t?.closest('#gt3d-fab')) {
        e.stopImmediatePropagation();
        e.preventDefault();
        void this.toggle();
      }
    }, { capture: true });

    dock.append(boostFab, fab);
    document.body.appendChild(dock);
    this.dockEl = dock;
    this.boostFabEl = boostFab;

    // 独立保活全屏壳（挂载在 body 上，完全不受 GTIdle #app 重绘影响）
    const shell = document.createElement('div');
    shell.className = 'gt3d-shell';
    shell.id = 'gt3d-shell';
    shell.innerHTML = `
      <header class="gt3d-top">
        <div class="gt3d-brand">GT<span>IDLE</span> 3D <em>OVERLAY</em></div>
        <div class="gt3d-stat" id="gt3d-stat-power">加载中…</div>
        <div class="gt3d-stat" id="gt3d-stat-meta">—</div>
        <div class="gt3d-spacer"></div>
        <button class="gt3d-btn" id="gt3d-btn-boost2d" title="开关原版 2D 连接画布流畅加速">2D 加速：关</button>
        <button class="gt3d-btn" id="gt3d-btn-sync" title="强制重新同步 GTIdle 状态">同步</button>
        <button class="gt3d-btn danger" id="gt3d-btn-close">返回 2D <kbd>F9</kbd></button>
      </header>

      <aside class="gt3d-left">
        <div class="gt3d-title">区块小地图</div>
        <canvas class="gt3d-minimap" id="gt3d-minimap" width="210" height="210"></canvas>
        <div class="gt3d-hint">左键拖拽平移 · 滚轮缩放 · 双击机器开详情窗 · U 键透视夹层</div>
        <div class="gt3d-title">高扇出枢纽 / 异常</div>
        <div class="gt3d-list" id="gt3d-hubs"></div>
      </aside>

      <main class="gt3d-stage">
        <canvas class="gt3d-gl" id="gt3d-gl"></canvas>
        <div class="gt3d-labels" id="gt3d-labels"></div>
        <div class="gt3d-badge" id="gt3d-badge">选择模式</div>
        <div class="gt3d-toasts" id="gt3d-toasts"></div>
      </main>

      <aside class="gt3d-right" id="gt3d-inspector">
        <div class="gt3d-hint">点击任意机器查看实时缓冲与连线，或按 4 移动机器、按 3 拉线</div>
      </aside>

      <footer class="gt3d-bottom">
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-mode="select">选择 <kbd>1</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="wire">连线 <kbd>3</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="move">移动 <kbd>4</kbd></button>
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
    this.canvasEl = shell.querySelector('#gt3d-gl')!;
    this.minimapEl = shell.querySelector('#gt3d-minimap')!;
    this.inspectorEl = shell.querySelector('#gt3d-inspector')!;
    this.hubsEl = shell.querySelector('#gt3d-hubs')!;
    this.statPowerEl = shell.querySelector('#gt3d-stat-power')!;
    this.statMetaEl = shell.querySelector('#gt3d-stat-meta')!;
    this.badgeEl = shell.querySelector('#gt3d-badge')!;
    this.labelsEl = shell.querySelector('#gt3d-labels')!;
    this.toastsEl = shell.querySelector('#gt3d-toasts')!;
    this.showNamesBtnEl = shell.querySelector('#gt3d-btn-names')!;
    this.showIdsBtnEl = shell.querySelector('#gt3d-btn-ids')!;
    this.dimsEl = shell.querySelector('#gt3d-dims')!;
    this.zoomLabelEl = shell.querySelector('#gt3d-zlabel')!;
    this.boostTopBtnEl = shell.querySelector('#gt3d-btn-boost2d')!;
  }

  private bindEvents(): void {
    this.rootEl.querySelector('#gt3d-btn-close')!.addEventListener('click', () => this.close());
    this.boostTopBtnEl.addEventListener('click', () => this.toggleBoost2D());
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
    this.rootEl.querySelector('#gt3d-btn-sync')!.addEventListener('click', () => {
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
    window.addEventListener('pointerup', e => this.onUp(e));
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
      if (e.key === 'F9') {
        e.preventDefault();
        void this.toggle();
        return;
      }
      if (!this.open) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') this.setMode('select');
      else if (e.key === '3') this.setMode('wire');
      else if (e.key === '4') this.setMode('move');
      else if (e.key === 'u' || e.key === 'U') {
        if (!this.renderer) return;
        this.renderer.mezzanine = !this.renderer.mezzanine;
        this.needsRebuild = true;
        this.toast(this.renderer.mezzanine ? '夹层透视：开（查看地下 3 层管网）' : '夹层透视：关', 'info');
      } else if (e.key === 'Escape') {
        if (this.modalNodeId) {
          this.closeNodeModal();
        } else if (this.movingId || this.dragMove || this.wireSourceId) {
          this.movingId = null;
          this.dragMove = null;
          this.wireSourceId = null;
          if (this.renderer) { this.renderer.movePreview = null; this.renderer.setCursor(null); }
          this.refreshInspector(true);
          this.needsRebuild = true;
        } else {
          this.close();
        }
      }
    });

    window.addEventListener('resize', () => {
      if (this.open && this.renderer) {
        this.renderer.resize();
        this.needsRebuild = true;
      }
    });
  }

  async toggle(): Promise<void> {
    if (this.open) this.close();
    else await this.show();
  }

  private syncLabelButtons(): void {
    this.showNamesBtnEl.classList.toggle('ov-active', this.showNames);
    this.showIdsBtnEl.classList.toggle('ov-active', this.showIds);
  }

  private syncBoostButtons(): void {
    const on = this.boost2d.enabled;
    this.boostFabEl.classList.toggle('boost-on', on);
    this.boostFabEl.innerHTML = on ? '<b>⚡</b> 2D 加速：开' : '<b>⚡</b> 2D 加速：关';
    this.boostTopBtnEl.classList.toggle('active', on);
    this.boostTopBtnEl.textContent = on ? '2D 加速：开' : '2D 加速：关';
  }

  private toggleBoost2D(): void {
    const on = this.boost2d.toggle();
    this.syncBoostButtons();
    const msg = on
      ? '已开启 2D 画布深度加速（消除 300+ 合成层与全画布重绘 + 离屏裁剪 + 纯 GPU 拖动）'
      : '已关闭 2D 画布深度加速（恢复原版行为）';
    if (this.open) this.toast(msg, on ? 'ok' : 'info');
    else this.bridge.notify?.(msg);
  }

  async show(): Promise<void> {
    this.open = true;
    this.rootEl.classList.add('open');
    this.dockEl.style.display = 'none';

    if (!this.hybridAtlas) {
      this.hybridAtlas = new HybridAtlasManager(this.bridge);
      await this.hybridAtlas.init();
    }
    if (!this.renderer) {
      this.renderer = new Renderer(this.canvasEl, this.hybridAtlas.atlas);
    }
    this.currentDim = this.bridge.ui?.dim || this.currentDim || 'overworld';
    this.rebuildFromLive(true);
    await this.syncHostTextures();
    this.startLoop();
  }

  close(): void {
    this.closeNodeModal();
    this.open = false;
    this.rootEl.classList.remove('open');
    this.dockEl.style.display = '';
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    this.labelsEl.innerHTML = '';
    this.labelEls.clear();
  }

  /** 直接以 GTIdle 的 Game.state.positions 为唯一数据源映射 3D 场景 */
  rebuildFromLive(recenter: boolean): void {
    const raw = this.bridge.Game.state;
    const scene = buildGtIdleScene(raw, this.currentDim);
    this.currentDim = scene.dim;

    this.scene = scene;
    this.pathsDirty = true;
    this.lastTopologySig = this.topologySignature();
    this.computeRoutes();
    this.renderDimButtons();
    if (recenter) this.centerOnChunks();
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
    return `${dim}|${devPart}|${contPart}|${edges}`;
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
        const s = (d.status ?? '').trim();
        m.status = d.paused ? 'off'
          : d.active ? 'running'
          : /运行|工作|发电|产汽|产出|采矿|冶炼|加工|抽水/.test(s) ? 'running'
          : /缺电|无电|电压|跳闸|过载/.test(s) ? 'no-power'
          : /等待|缺料|缺少|输入/.test(s) ? 'no-input'
          : /满|堵/.test(s) ? 'output-full'
          : 'idle';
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
    this.refreshHUD();
    this.refreshInspector(false);
    if (this.modalNodeId) this.renderNodeModal();
  }

  private resolveVisual(m: SceneNode): RenderVisual | null {
    if (!this.scene) return null;
    const nm = this.scene.meta.get(m.id);
    if (!nm) return null;
    const sp = nm.spec;
    const tileKey = this.hybridAtlas ? this.hybridAtlas.tileKeyFor(nm.gtType, sp.tileKey) : sp.tileKey;
    return {
      w: sp.w, d: sp.d, h: sp.h, tier: sp.tier,
      tileKey,
      multiblock: sp.multiblock,
      coilKey: sp.coilKey,
      isPowerNode: sp.category === 'generator' || sp.tier >= 2,
      isFluidNode: /tank|boiler|turbine|pump|collector|fluid/i.test(nm.gtType),
      isChest: sp.category === 'container',
    };
  }

  private computeRoutes(): void {
    if (!this.scene || !this.pathsDirty) return;
    const t0 = performance.now();
    const sc = this.scene;
    const res = computePaths3D(sc.state, m => {
      const sp = sc.meta.get(m.id)?.spec;
      return { w: sp?.w ?? 1, d: sp?.d ?? 1, h: sp?.h ?? 1 };
    });
    this.paths = res.paths;
    this.routeMetrics = res.metrics;
    this.routeMs = +(performance.now() - t0).toFixed(1);
    this.pathsDirty = false;
  }

  private startLoop(): void {
    if (this.raf) return;
    const tick = (now: number) => {
      if (!this.open) { this.raf = 0; return; }
      this.raf = requestAnimationFrame(tick);

      if (now - this.lastSync > 250) {
        this.lastSync = now;
        this.syncLiveState();
      }
      if (this.renderer && this.scene) {
        if (this.needsRebuild || now - this.lastBuild > 200) {
          this.computeRoutes();
          this.renderer.animFrame = Math.floor(now / 260) % 4;
          this.renderer.flowPhase = (now / 900) % 1;
          this.renderer.selectedId = this.movingId ?? this.wireSourceId ?? this.selectedId;
          this.renderer.buildScene(this.scene.state, this.paths, this.ghost, m => this.resolveVisual(m));
          this.lastBuild = now;
          this.needsRebuild = false;
        }
        this.renderer.render();
        this.updateMapLabels();
        this.drawMinimap();
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private setMode(m: ToolMode): void {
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
      select: '选择模式',
      move: '移动模式（按住机器直接拖拽，或单击抓起再点空地放下 · 右键/Esc 取消）',
      wire: '连线模式（点出口机器 → 点入口机器，调用原版 Game.connect）',
    };
    this.badgeEl.textContent = labels[m];
    this.refreshInspector(true);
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
  }

  private commitMove(id: string, nx: number, ny: number): boolean {
    if (!this.scene) return false;
    const m = this.scene.state.nodes.find(x => x.id === id);
    if (m && m.x === nx && m.y === ny) {
      this.clearMoveState();
      this.refreshInspector(true);
      this.needsRebuild = true;
      return true;
    }
    const res = liveMoveNode(this.bridge, this.scene.dim, id, nx, ny);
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
    this.canvasEl.setPointerCapture(e.pointerId);
    this.dragging = true;
    this.moved = false;
    this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };

    if (e.button === 2) {
      this.clearMoveState();
      this.wireSourceId = null;
      this.refreshInspector(true);
      this.needsRebuild = true;
      return;
    }

    // 在「移动模式」下，左键点中机器（且未处于单击抓起等待落点态）→ 直接进入按住拖拽机器态！
    // 点中空白处则照常拖拽平移视角
    if (e.button === 0 && this.mode === 'move' && !this.movingId) {
      const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
      if (hit) {
        const cell = this.renderer.pickCell(e.clientX, e.clientY);
        const grabDx = cell ? cell.x - hit.x : 0;
        const grabDy = cell ? cell.y - hit.y : 0;
        this.dragMove = {
          id: hit.id,
          grabDx,
          grabDy,
          startX: hit.x,
          startY: hit.y,
          curX: hit.x,
          curY: hit.y,
          ok: true,
          active: false,
        };
        this.selectedId = hit.id;
        this.refreshInspector(true);
        this.needsRebuild = true;
      }
    }
  }

  private onMove(e: PointerEvent): void {
    if (!this.renderer || !this.scene) return;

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
            const ok = (nx === dm.startX && ny === dm.startY) || this.canMoveTo(dm.id, nx, ny, sp.w, sp.d);
            dm.curX = nx;
            dm.curY = ny;
            dm.ok = ok;
            this.renderer.movePreview = { id: dm.id, x: nx, y: ny, ok };
            this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
            this.needsRebuild = true;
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
      if (this.moved && (e.buttons & 1 || e.buttons & 4)) {
        const [wdx, wdy] = this.renderer.screenDeltaToWorld(dx, dy);
        this.renderer.center = [this.dragStart.cx - wdx, this.dragStart.cy - wdy];
        this.renderer.updateCamera();
        this.needsRebuild = true;
        return;
      }
    }

    // 3) 悬停光标与「单击抓起」移动模式的实时 3D 虚影 + 连线预览
    const cell = this.renderer.pickCell(e.clientX, e.clientY);
    const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
    this.hoverCell = cell;
    if (!cell || !changed) return;
    this.updateCursor();
    if (this.mode !== 'select') this.needsRebuild = true;
  }

  private onUp(e: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;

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
          this.commitMove(dm.id, dm.curX, dm.curY);
        }
        return;
      }
      // 未发生拖拽（短按单击）：走下方单击逻辑（支持单击抓起 → 再单击放下）
    }

    if (this.moved || e.button !== 0 || !this.open) return;
    this.handleClick(e.clientX, e.clientY);
  }

  private canMoveTo(id: string, x: number, y: number, w: number, d: number): boolean {
    if (!this.scene) return false;
    for (const o of this.scene.state.nodes) {
      if (o.id === id) continue;
      const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
      if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
    }
    return canMoveLiveNode(this.bridge, this.scene.dim, id, x, y).ok;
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

  private handleClick(px: number, py: number): void {
    if (!this.renderer || !this.scene) return;
    const hit = this.renderer.pickMachine(this.scene.state, px, py, m => this.resolveVisual(m));

    if (this.mode === 'move') {
      if (!this.movingId) {
        if (!hit) { this.toast('请按住机器直接拖拽，或单击机器后点击空地放下', 'info'); return; }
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
      const res = liveConnect(this.bridge, this.wireSourceId, hit.id, this.wireKind);
      this.wireSourceId = null;
      if (!res.ok) {
        this.toast(res.msg ?? '连接失败', 'err');
      } else {
        this.rebuildFromLive(false);
        this.toast('连接成功（已同步至 GTIdle）', 'ok');
      }
      return;
    }

    // select
    this.selectedId = hit?.id ?? null;
    this.refreshInspector(true);
    this.needsRebuild = true;
  }

  private onDblClick(e: MouseEvent): void {
    if (!this.open || !this.renderer || !this.scene) return;
    const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, m => this.resolveVisual(m));
    if (!hit) return;
    this.selectedId = hit.id;
    this.refreshInspector(true);
    this.needsRebuild = true;
    this.openNodeModal(hit.id);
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
        if (this.modalNodeId) this.renderNodeModal();
      }, { once: true });
    }
  }

  openNodeModal(nodeId: string): void {
    this.modalNodeId = nodeId;
    this.modalBuiltForId = null;
    this.lastModalItemsSig = '';
    if (!this.modalEl) {
      const back = document.createElement('div');
      back.className = 'gt3d-modal-back';
      back.id = 'gt3d-node-modal';
      back.addEventListener('click', e => {
        if (e.target === back) this.closeNodeModal();
      });
      this.rootEl.appendChild(back);
      this.modalEl = back;
    }
    this.renderNodeModal();
  }

  closeNodeModal(): void {
    this.modalNodeId = null;
    this.modalBuiltForId = null;
    this.lastModalItemsSig = '';
    if (this.modalEl) {
      this.modalEl.remove();
      this.modalEl = null;
    }
  }

  /**
   * 弹窗采用「首次构建 DOM 骨架 + 后续 250ms 仅原地更新文本/进度条/变动槽位」：
   * 绝不重刷整个 modalEl.innerHTML，彻底消除按钮点不下去、输入框失焦和画面闪烁。
   */
  private renderNodeModal(): void {
    if (!this.modalNodeId || !this.modalEl || !this.scene) return;
    const id = this.modalNodeId;
    const sc = this.scene;
    const m = sc.state.nodes.find(x => x.id === id);
    const nm = sc.meta.get(id);
    if (!m || !nm) { this.closeNodeModal(); return; }

    const rawNode = this.bridge.Game.node(id) as Record<string, any> | null;
    const isDevice = nm.entityKind === 'device';
    const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
    const baseModalName = itemDef.name || nm.spec.name;
    const title = nm.customLabel
      ? `${nm.customLabel} · ${baseModalName} (${id})`
      : baseModalName + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : '');
    const iconHtml = this.bridge.itemImage ? this.bridge.itemImage(nm.gtType) : '';

    // 1) 仅当首次打开或切换了 nodeId 时才构建一次 DOM 骨架并绑定按钮事件
    if (this.modalBuiltForId !== id) {
      this.modalBuiltForId = id;
      this.lastModalItemsSig = '';
      const ports = this.bridge.Game.ports ? this.bridge.Game.ports(id) : [];
      const filterablePorts = ports.filter(p => p.kind === 'item' || p.kind === 'pipe');
      const isDrawer = /^oakDrawer/.test(nm.gtType);
      const hasCircuit = isDevice && rawNode?.config && typeof rawNode.config.circuit === 'number';

      this.modalEl.innerHTML = `
        <div class="gt3d-modal">
          <div class="gt3d-modal-head">
            ${iconHtml}
            <div style="flex:1;min-width:0">
              <div class="gt3d-modal-title">${title}</div>
              <div class="gt3d-sub" id="gt3d-m-sub"></div>
            </div>
            <button class="gt3d-btn" id="gt3d-m-close">关闭</button>
          </div>
          <div class="gt3d-modal-body">
            ${isDevice ? `
              <div>
                <div class="gt3d-row"><span>当前进度</span><span id="gt3d-m-pct">0%</span></div>
                <div class="gt3d-meter"><i id="gt3d-m-pct-bar" style="width:0%"></i></div>
                <div id="gt3d-m-eu-wrap" style="display:none">
                  <div class="gt3d-row" style="margin-top:6px"><span>内部电量</span><span id="gt3d-m-eu"></span></div>
                  <div class="gt3d-meter energy"><i id="gt3d-m-eu-bar" style="width:0%"></i></div>
                </div>
                <div class="gt3d-sub" id="gt3d-m-recipe-txt" style="margin-top:6px;display:none"></div>
              </div>
            ` : ''}

            <div class="gt3d-actions" style="grid-template-columns:repeat(3, 1fr)">
              ${isDevice ? '<button class="gt3d-btn" id="gt3d-m-pause">暂停机器</button>' : ''}
              ${isDevice && this.bridge.machineInputDialog ? '<button class="gt3d-btn" id="gt3d-m-input">放入物品</button>' : ''}
              ${isDevice && (this.bridge.factoryRecipePicker || this.bridge.recipeDialog) ? '<button class="gt3d-btn" id="gt3d-m-recipe">配方 / 下单</button>' : ''}
              ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-m-cfg">端口与配置</button>' : ''}
              ${isDrawer && this.bridge.drawerUpgradeDialog ? '<button class="gt3d-btn" id="gt3d-m-drawer">抽屉升级</button>' : ''}
              <button class="gt3d-btn" id="gt3d-m-board2d">2D连接画布</button>
              ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-m-2d">设备/存储页</button>' : ''}
            </div>

            ${hasCircuit ? `
              <div class="gt3d-row" style="align-items:center">
                <span>编程电路编号</span>
                <span style="display:flex;gap:6px;align-items:center">
                  <input id="gt3d-m-circuit" type="number" min="0" max="24" value="${rawNode!.config.circuit}" style="width:68px;background:#0c1015;color:#eef3fa;border:1px solid #2b3644;border-radius:4px;padding:3px 6px" />
                  <button class="gt3d-btn" id="gt3d-m-circuit-apply">应用</button>
                </span>
              </div>
            ` : ''}

            <div class="gt3d-sec" id="gt3d-m-fluids-sec" style="margin-top:0;display:none">
              <h4>流体缓冲</h4>
              <div id="gt3d-m-fluids"></div>
            </div>

            <div class="gt3d-sec" style="margin-top:0">
              <h4 id="gt3d-m-items-title">物品缓冲</h4>
              <div id="gt3d-m-items"></div>
            </div>

            ${filterablePorts.length && this.bridge.filterDialog ? `
              <div class="gt3d-sec" style="margin-top:0">
                <h4>端口过滤（点击打开原版过滤弹窗）</h4>
                <div class="gt3d-port-list">${filterablePorts.slice(0, 12).map(p => `
                  <button class="gt3d-port-chip" data-pkey="${p.key}">${p.kind === 'item' ? '物品' : (p.fluid ? this.itemLabel(p.fluid) : '流体')} · ${p.direction === 'in' ? '入口' : '出口'} (${p.key})</button>
                `).join('')}</div>
              </div>
            ` : ''}
          </div>
        </div>
      `;

      this.modalEl.querySelector('#gt3d-m-close')?.addEventListener('click', () => this.closeNodeModal());
      this.modalEl.querySelector('#gt3d-m-pause')?.addEventListener('click', () => {
        const paused = liveTogglePause(this.bridge, id);
        this.syncLiveState();
        this.renderNodeModal();
        this.toast(paused ? '已暂停' : '已启动', 'info');
      });
      this.modalEl.querySelector('#gt3d-m-input')?.addEventListener('click', () => {
        this.openNativeDialog(() => this.bridge.machineInputDialog?.(id));
      });
      this.modalEl.querySelector('#gt3d-m-recipe')?.addEventListener('click', () => {
        this.openNativeDialog(() => {
          if (this.bridge.factoryRecipePicker) this.bridge.factoryRecipePicker(id, false, false);
          else this.bridge.recipeDialog?.(id);
        });
      });
      this.modalEl.querySelector('#gt3d-m-cfg')?.addEventListener('click', () => {
        this.openNativeDialog(() => this.bridge.configDialog?.(id));
      });
      this.modalEl.querySelector('#gt3d-m-drawer')?.addEventListener('click', () => {
        this.openNativeDialog(() => this.bridge.drawerUpgradeDialog?.(id));
      });
      this.modalEl.querySelector('#gt3d-m-board2d')?.addEventListener('click', () => {
        this.close();
        focusBoard2D(this.bridge, id);
      });
      this.modalEl.querySelector('#gt3d-m-2d')?.addEventListener('click', () => {
        this.close();
        this.bridge.focusEntity?.(id);
      });
      this.modalEl.querySelector('#gt3d-m-circuit-apply')?.addEventListener('click', () => {
        const inp = this.modalEl?.querySelector('#gt3d-m-circuit') as HTMLInputElement | null;
        const val = Number(inp?.value);
        if (!Number.isInteger(val) || val < 0 || val > 24) { this.toast('电路号须在 0–24 之间', 'err'); return; }
        this.bridge.attempt(() => {
          const cur = this.bridge.Game.node(id) as Record<string, any> | null;
          if (this.bridge.Game.setCircuit) this.bridge.Game.setCircuit(id, val);
          else if (cur?.config) cur.config.circuit = val;
        });
        this.toast(`已设置编程电路 #${val}`, 'ok');
        this.renderNodeModal();
      });
      this.modalEl.querySelectorAll<HTMLButtonElement>('[data-pkey]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.openNativeDialog(() => this.bridge.filterDialog?.(id, btn.dataset.pkey!));
        });
      });
    }

    // 2) 原地增量更新动态字段（按钮和输入框节点始终保持不变，不闪烁、不丢点击）
    const subEl = this.modalEl.querySelector('#gt3d-m-sub');
    if (subEl) subEl.textContent = `${id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · 状态：${nm.statusText}`;

    if (isDevice) {
      let progressPct = 0;
      if (rawNode?.active && rawNode.active.total > 0) {
        progressPct = Math.max(0, Math.min(100, (1 - rawNode.active.remaining / rawNode.active.total) * 100));
      } else if (typeof rawNode?.progress === 'number') {
        progressPct = Math.max(0, Math.min(100, rawNode.progress * 100));
      }
      const pctEl = this.modalEl.querySelector('#gt3d-m-pct');
      const pctBar = this.modalEl.querySelector('#gt3d-m-pct-bar') as HTMLElement | null;
      if (pctEl) pctEl.textContent = `${progressPct.toFixed(0)}%`;
      if (pctBar) pctBar.style.width = `${progressPct}%`;

      const maxEu = (this.bridge.Game.energyCapacity && rawNode && itemDef.voltage)
        ? this.bridge.Game.energyCapacity(rawNode)
        : 0;
      const euWrap = this.modalEl.querySelector('#gt3d-m-eu-wrap') as HTMLElement | null;
      if (euWrap) {
        if (maxEu > 0) {
          euWrap.style.display = '';
          const euPct = Math.max(0, Math.min(100, ((nm.energy || 0) / maxEu) * 100));
          const euEl = this.modalEl.querySelector('#gt3d-m-eu');
          const euBar = this.modalEl.querySelector('#gt3d-m-eu-bar') as HTMLElement | null;
          if (euEl) euEl.textContent = `${Math.round(nm.energy)} / ${Math.round(maxEu)} EU`;
          if (euBar) euBar.style.width = `${euPct}%`;
        } else {
          euWrap.style.display = 'none';
        }
      }
      const recEl = this.modalEl.querySelector('#gt3d-m-recipe-txt') as HTMLElement | null;
      if (recEl) {
        if (nm.lastRecipe) {
          recEl.style.display = '';
          recEl.textContent = `当前/最近配方：${nm.lastRecipe}`;
        } else {
          recEl.style.display = 'none';
        }
      }
      const pauseBtn = this.modalEl.querySelector('#gt3d-m-pause');
      if (pauseBtn) pauseBtn.textContent = rawNode?.paused ? '启动机器' : '暂停机器';
    }

    // 仅当物品或流体数量真正变化时才刷新列表区域
    const itemSlots = Object.entries(nm.items).slice(0, 24);
    const fluidSlots = Object.entries(nm.fluids).slice(0, 12);
    const contentSig = JSON.stringify([
      itemSlots.map(([k, v]) => [k, Math.round(v)]),
      fluidSlots.map(([k, v]) => [k, Math.round(v)]),
    ]);
    if (contentSig !== this.lastModalItemsSig) {
      this.lastModalItemsSig = contentSig;
      const fSec = this.modalEl.querySelector('#gt3d-m-fluids-sec') as HTMLElement | null;
      const fEl = this.modalEl.querySelector('#gt3d-m-fluids');
      if (fSec && fEl) {
        if (fluidSlots.length) {
          fSec.style.display = '';
          fEl.innerHTML = fluidSlots.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)} mB</span></div>`).join('');
        } else {
          fSec.style.display = 'none';
        }
      }
      const iTitle = this.modalEl.querySelector('#gt3d-m-items-title');
      const iEl = this.modalEl.querySelector('#gt3d-m-items');
      if (iTitle) iTitle.textContent = `物品缓冲（${itemSlots.length} 种）`;
      if (iEl) {
        iEl.innerHTML = itemSlots.length
          ? `<div class="gt3d-slot-grid">${itemSlots.map(([k, v]) => `
              <div class="gt3d-slot" title="${this.itemLabel(k)}">
                ${this.bridge.itemImage ? this.bridge.itemImage(k) : ''}
                <span class="sn">${this.itemLabel(k)}</span>
                <span class="sq">${Math.round(v)}</span>
              </div>
            `).join('')}</div>`
          : '<div class="gt3d-hint" style="margin:0">空</div>';
      }
    }
  }

  private renderDimButtons(): void {
    if (!this.scene) return;
    this.dimsEl.innerHTML = this.scene.dims.map(d =>
      `<button class="gt3d-btn ${d.id === this.currentDim ? 'active' : ''}" data-dim="${d.id}">${d.label} (${d.count})</button>`,
    ).join('');
    this.dimsEl.querySelectorAll<HTMLButtonElement>('[data-dim]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.currentDim = btn.dataset.dim!;
        this.bridge.ui.dim = this.currentDim;
        this.bridge.Game.setDimension?.(this.currentDim);
        this.selectedId = null;
        this.movingId = null;
        this.wireSourceId = null;
        this.rebuildFromLive(true);
      });
    });
  }

  private refreshHUD(): void {
    if (!this.scene) return;
    const sc = this.scene;
    const rm = this.routeMetrics;
    const dimLabel = sc.dims.find(d => d.id === sc.dim)?.label ?? sc.dim;
    this.statPowerEl.innerHTML = `维度 <b>${dimLabel}</b> · 节点 <b>${sc.stats.nodes}</b> · 管线 <b>${sc.stats.wires}</b>`;
    this.statMetaEl.innerHTML = `立交 <b>${rm.elevatedWires}</b> · 3D碰撞 <b style="color:${rm.collisions ? '#e05a5a' : '#4fc98a'}">${rm.collisions}</b> · 路由 <b>${this.routeMs}ms</b>`;

    // 左侧列出高扇出枢纽 + 缺电/缺料异常
    const deg = new Map<string, number>();
    for (const w of sc.state.wires) {
      deg.set(w.a, (deg.get(w.a) ?? 0) + 1);
      deg.set(w.b, (deg.get(w.b) ?? 0) + 1);
    }
    const items = [...deg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const hubsSig = items.map(([id, cnt]) => {
      const m = sc.state.nodes.find(x => x.id === id);
      return `${id}:${cnt}:${m?.status ?? ''}`;
    }).join('|');
    if (hubsSig === this.lastHubsSig) return;
    this.lastHubsSig = hubsSig;
    this.hubsEl.innerHTML = items.map(([id, cnt]) => {
      const m = sc.state.nodes.find(x => x.id === id);
      const nm = sc.meta.get(id);
      const warn = m && (m.status === 'no-power' || m.status === 'no-input');
      const baseName = nm ? (this.itemLabel(nm.gtType) || nm.spec.name) : id;
      const dispName = nm?.customLabel ? `${nm.customLabel} (${baseName})` : baseName;
      return `<div class="gt3d-item ${warn ? 'warn' : ''}" data-mid="${id}">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(dispName)}</span>
        <span class="cnt">${cnt} 线</span>
      </div>`;
    }).join('') || '<div class="gt3d-hint">当前维度暂无连线</div>';
    this.hubsEl.querySelectorAll<HTMLElement>('[data-mid]').forEach(el => {
      el.addEventListener('click', () => {
        const m = sc.state.nodes.find(x => x.id === el.dataset.mid);
        if (m && this.renderer) {
          const sp = sc.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
          this.selectedId = m.id;
          this.renderer.center = [m.x + sp.w / 2, m.y + sp.d / 2];
          this.renderer.updateCamera();
          this.refreshInspector(true);
          this.needsRebuild = true;
        }
      });
    });
  }

  private esc(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  private itemLabel(id: string): string {
    return this.bridge.ITEMS[id]?.name || id;
  }

  /** 将 3D 场景中的自定义命名与唯一 ID 投影到画布覆盖层（仅显示在视口内，节点池复用零抖动） */
  private updateMapLabels(): void {
    if (!this.renderer || !this.scene) return;
    if (!this.showNames && !this.showIds) {
      if (this.labelEls.size) {
        this.labelsEl.innerHTML = '';
        this.labelEls.clear();
      }
      return;
    }

    const sc = this.scene;
    const rect = this.canvasEl.getBoundingClientRect();
    const cw = rect.width, ch = rect.height;
    if (cw <= 0 || ch <= 0) return;

    const preview = this.renderer.movePreview;
    const activeIds = new Set<string>();

    for (const m of sc.state.nodes) {
      const nm = sc.meta.get(m.id);
      if (!nm) continue;
      const hasName = this.showNames && !!nm.customLabel;
      const hasId = this.showIds;
      if (!hasName && !hasId) continue;

      const gx = preview && preview.id === m.id ? preview.x : m.x;
      const gy = preview && preview.id === m.id ? preview.y : m.y;
      const sp = nm.spec;
      const pt = this.renderer.worldToScreen(gx + sp.w / 2, gy + sp.d / 2, sp.h + 0.15);
      const lx = pt.x - rect.left;
      const ly = pt.y - rect.top;
      if (lx < -120 || lx > cw + 120 || ly < -40 || ly > ch + 40) continue;

      activeIds.add(m.id);
      let el = this.labelEls.get(m.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'gt3d-tag';
        this.labelsEl.appendChild(el);
        this.labelEls.set(m.id, el);
      }

      const contentKey = `${hasName ? nm.customLabel : ''}|${hasId ? m.id : ''}`;
      if (el.dataset.k !== contentKey) {
        el.dataset.k = contentKey;
        const parts: string[] = [];
        if (hasName) parts.push(`<span>${this.esc(nm.customLabel)}</span>`);
        if (hasId) parts.push(`<span class="tid">${this.esc(m.id)}</span>`);
        el.innerHTML = parts.join('');
      }
      el.classList.toggle('named', hasName);
      el.classList.toggle('selected', m.id === this.selectedId || m.id === preview?.id);
      el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
    }

    for (const [id, el] of this.labelEls) {
      if (!activeIds.has(id)) {
        el.remove();
        this.labelEls.delete(id);
      }
    }
  }

  private refreshInspector(force: boolean): void {
    if (!this.scene) return;
    const sc = this.scene;
    const m = this.selectedId ? sc.state.nodes.find(x => x.id === this.selectedId) ?? null : null;
    if (!m) {
      if (this.lastInspectorSig !== 'empty' || force) {
        this.lastInspectorSig = 'empty';
        this.inspectorEl.innerHTML = '<div class="gt3d-hint">点击任意机器查看实时缓冲与连线，按 4 移动机器、按 3 拉线</div>';
      }
      return;
    }
    const nm = sc.meta.get(m.id)!;
    const wires = sc.state.wires.filter(w => w.a === m.id || w.b === m.id);
    const sig = JSON.stringify([
      m.id, nm.customLabel, m.x, m.y, m.status, nm.statusText, Math.round(nm.energy),
      Object.entries(nm.items).map(([k, v]) => [k, Math.round(v)]),
      Object.entries(nm.fluids).map(([k, v]) => [k, Math.round(v)]),
      wires.length, this.movingId === m.id,
    ]);
    if (!force && (sig === this.lastInspectorSig || this.inspectorEl.matches(':active'))) return;
    this.lastInspectorSig = sig;

    const tierName = ['石器', '蒸汽', 'LV', 'MV', 'HV'][nm.spec.tier] ?? `T${nm.spec.tier}`;
    const isDevice = nm.entityKind === 'device';
    const rawDev = isDevice ? this.bridge.Game.state.devices.find(d => d.id === m.id) : null;
    const itemRows = Object.entries(nm.items).slice(0, 10);
    const fluidRows = Object.entries(nm.fluids).slice(0, 8);
    const medText: Record<string, string> = { item: '物品', fluid: '流体', power: '电力' };

    const baseTitle = this.itemLabel(nm.gtType) || nm.spec.name;
    this.inspectorEl.innerHTML = `
      <div style="font-size:15px;font-weight:650">${nm.customLabel ? `${this.esc(nm.customLabel)} <span style="color:#8994a5;font-weight:400;font-size:12px">(${this.esc(baseTitle)})</span>` : this.esc(baseTitle)}</div>
      <div class="gt3d-sub">${m.id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${tierName}</div>
      <div class="gt3d-sec">
        ${nm.customLabel ? `<div class="gt3d-row"><span>自定义名称</span><span style="color:#ffe4a8">${this.esc(nm.customLabel)}</span></div>` : ''}
        <div class="gt3d-row"><span>状态</span><span>${nm.statusText}</span></div>
        <div class="gt3d-row"><span>3D 格坐标</span><span>(${m.x}, ${m.y})</span></div>
        ${nm.origPos ? `<div class="gt3d-row"><span>2D 原版坐标</span><span>(${nm.origPos.x}, ${nm.origPos.y})</span></div>` : ''}
        ${nm.energy > 0 ? `<div class="gt3d-row"><span>电量</span><span>${Math.round(nm.energy)} EU</span></div>` : ''}
        ${nm.lastRecipe ? `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${nm.lastRecipe}</div>` : ''}
      </div>
      <div class="gt3d-actions">
        <button class="gt3d-btn" id="gt3d-act-modal">打开详情窗</button>
        <button class="gt3d-btn" id="gt3d-act-move">${this.movingId === m.id ? '点地图放下…' : '移动'}</button>
        ${isDevice ? `<button class="gt3d-btn" id="gt3d-act-pause">${rawDev?.paused ? '启动' : '暂停'}</button>` : ''}
        ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-act-cfg">原版配置</button>' : ''}
        <button class="gt3d-btn" id="gt3d-act-board2d" title="切换到 工厂/连接 2D 画布并居中选中该卡片">2D连接画布</button>
        ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-act-2d" title="切换到 工厂/设备 或 库存/容器 列表定位">设备/存储页</button>' : ''}
      </div>
      ${itemRows.length ? `<div class="gt3d-sec"><h4>物品</h4>${itemRows.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)}</span></div>`).join('')}</div>` : ''}
      ${fluidRows.length ? `<div class="gt3d-sec"><h4>流体</h4>${fluidRows.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)} mB</span></div>`).join('')}</div>` : ''}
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
    `;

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
    this.inspectorEl.querySelector('#gt3d-act-modal')?.addEventListener('click', () => {
      this.openNodeModal(m.id);
    });
    this.inspectorEl.querySelector('#gt3d-act-cfg')?.addEventListener('click', () => {
      this.openNativeDialog(() => this.bridge.configDialog?.(m.id));
    });
    this.inspectorEl.querySelector('#gt3d-act-board2d')?.addEventListener('click', () => {
      this.close();
      focusBoard2D(this.bridge, m.id);
    });
    this.inspectorEl.querySelector('#gt3d-act-2d')?.addEventListener('click', () => {
      this.close();
      this.bridge.focusEntity?.(m.id);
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
        const target = sc.state.nodes.find(x => x.id === row.dataset.oid);
        if (target && this.renderer) {
          const sp = sc.meta.get(target.id)?.spec ?? { w: 1, d: 1 };
          this.selectedId = target.id;
          this.renderer.center = [target.x + sp.w / 2, target.y + sp.d / 2];
          this.renderer.updateCamera();
          this.refreshInspector(true);
          this.needsRebuild = true;
        }
      });
    });
    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-dis]').forEach(btn => {
      btn.addEventListener('click', () => {
        const res = liveDisconnect(this.bridge, btn.dataset.dis!);
        if (!res.ok) this.toast(res.msg ?? '断开失败', 'err');
        else {
          this.rebuildFromLive(false);
          this.toast('已断开连线（同步至 GTIdle）', 'ok');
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
    ctx.fillStyle = '#080a0d';
    ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
    for (const key of this.scene.state.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      ctx.fillStyle = '#1b2430';
      ctx.fillRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
      ctx.strokeStyle = '#2b3746';
      ctx.strokeRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
    }
    for (const m of this.scene.state.nodes) {
      const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
      ctx.fillStyle = m.id === this.selectedId ? '#ffffff' : (m.status === 'running' ? '#4fc98a' : m.status === 'no-power' ? '#5aa0e0' : '#e0a13c');
      ctx.fillRect((m.x - x0) * s, (m.y - y0) * s, Math.max(2, sp.w * s), Math.max(2, sp.d * s));
    }
    const [cx, cy] = this.renderer.center;
    ctx.strokeStyle = 'rgba(224,161,60,0.85)';
    const half = span / (2 * this.renderer.zoom);
    ctx.strokeRect((cx - half / 2 - x0) * s, (cy - half / 2 - y0) * s, half * s, half * s);
  }

  private toast(text: string, kind: 'info' | 'ok' | 'err'): void {
    this.toasts.push({ text, kind, until: performance.now() + 3200 });
    if (this.toasts.length > 4) this.toasts.shift();
    const paint = () => {
      this.toastsEl.innerHTML = this.toasts.map(t => `<div class="gt3d-toast ${t.kind}">${t.text}</div>`).join('');
    };
    paint();
    window.setTimeout(() => {
      this.toasts = this.toasts.filter(t => t.until > performance.now());
      paint();
    }, 3400);
  }
}