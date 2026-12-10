import {
  buildGtIdleScene,
  computeSceneStats,
  moveGtIdleMachine,
  type GtIdleScene,
  type LayoutMode,
} from '../gtidle/importer';
import { Atlas } from '../render/atlas';
import { Renderer, type OverlayMode, type RenderVisual } from '../render/renderer';
import { computePaths3D, type Cell, type RouteMetrics } from '../sim/routing';
import { chunkKey, type Machine } from '../sim/state';
import { chunkOf } from '../sim/grid';
import { BAKED_ATLAS } from './baked-atlas';
import {
  liveConnect,
  liveDisconnect,
  liveTogglePause,
  type GtIdleLiveBridge,
} from './bridge';
import { USERSCRIPT_CSS } from './styles';

type ToolMode = 'select' | 'move' | 'wire';
type WireKind = 'item' | 'pipe' | 'wire';

const ZOOMS = [0.25, 0.5, 1, 2];
const LAYOUT_STORAGE_PREFIX = 'gtidle3d.pos3d.v1.';

interface SavedCoord { x: number; y: number; rot?: 0 | 1 | 2 | 3; }

export class GtIdle3DWidget {
  private atlas: Atlas | null = null;
  private renderer: Renderer | null = null;
  private scene: GtIdleScene | null = null;
  private paths: Record<string, Cell[]> = {};
  private routeMetrics: RouteMetrics = { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 };
  private routeMs = 0;

  private rootEl!: HTMLElement;
  private fabEl!: HTMLButtonElement;
  private canvasEl!: HTMLCanvasElement;
  private minimapEl!: HTMLCanvasElement;
  private inspectorEl!: HTMLElement;
  private hubsEl!: HTMLElement;
  private statPowerEl!: HTMLElement;
  private statMetaEl!: HTMLElement;
  private badgeEl!: HTMLElement;
  private toastsEl!: HTMLElement;
  private dimsEl!: HTMLElement;
  private zoomLabelEl!: HTMLElement;

  open = false;
  mode: ToolMode = 'select';
  wireKind: WireKind = 'item';
  layoutMode: LayoutMode = 'preserve';
  currentDim = 'overworld';
  selectedId: string | null = null;
  movingId: string | null = null;
  wireSourceId: string | null = null;

  private hoverCell: { x: number; y: number } | null = null;
  private ghost = new Set<string>();
  private needsRebuild = true;
  private pathsDirty = true;
  private lastBuild = 0;
  private lastSync = 0;
  private lastTopologySig = '';
  private lastInspectorSig = '';
  private raf = 0;
  private dragging = false;
  private moved = false;
  private dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  private toasts: { text: string; kind: string; until: number }[] = [];

  constructor(private bridge: GtIdleLiveBridge) {
    this.mountStyles();
    this.mountDOM();
    this.bindEvents();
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
    // 悬浮开关按钮
    const fab = document.createElement('button');
    fab.className = 'gt3d-fab';
    fab.id = 'gt3d-fab';
    fab.innerHTML = '<b>3D</b> 工厂视图 <kbd>F9</kbd>';
    fab.addEventListener('click', () => void this.toggle());
    document.body.appendChild(fab);
    this.fabEl = fab;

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
        <button class="gt3d-btn" id="gt3d-btn-sync" title="强制重新同步 GTIdle 状态">同步</button>
        <button class="gt3d-btn danger" id="gt3d-btn-close">返回 2D <kbd>F9</kbd></button>
      </header>

      <aside class="gt3d-left">
        <div class="gt3d-title">区块小地图</div>
        <canvas class="gt3d-minimap" id="gt3d-minimap" width="210" height="210"></canvas>
        <div class="gt3d-hint">左键拖拽平移 · 滚轮缩放 · U 键透视地下 3 层夹层</div>
        <div class="gt3d-title">高扇出枢纽 / 异常</div>
        <div class="gt3d-list" id="gt3d-hubs"></div>
      </aside>

      <main class="gt3d-stage">
        <canvas class="gt3d-gl" id="gt3d-gl"></canvas>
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
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-layout="preserve" title="按原版 2D 卡片方位映射，并保留手动移动坐标">保形</button>
          <button class="gt3d-btn" data-gt3d-layout="topology" title="按拓扑分层 + 弹簧松弛重排并覆盖当前维度 3D 坐标">拓扑重排</button>
          <button class="gt3d-btn" id="gt3d-btn-reset-pos" title="清除本维度保存的 3D 手动位置">重置位置</button>
        </div>
        <div class="gt3d-spacer"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn ov-active" data-gt3d-ov="normal">常规</button>
          <button class="gt3d-btn" data-gt3d-ov="power">电力</button>
          <button class="gt3d-btn" data-gt3d-ov="fluid">流体</button>
          <button class="gt3d-btn" data-gt3d-ov="item">物流</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-zout">−</button>
          <span class="gt3d-sub" id="gt3d-zlabel" style="width:36px;text-align:center">0.5×</span>
          <button class="gt3d-btn" id="gt3d-zin">+</button>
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
    this.toastsEl = shell.querySelector('#gt3d-toasts')!;
    this.dimsEl = shell.querySelector('#gt3d-dims')!;
    this.zoomLabelEl = shell.querySelector('#gt3d-zlabel')!;
  }

  private bindEvents(): void {
    this.rootEl.querySelector('#gt3d-btn-close')!.addEventListener('click', () => this.close());
    this.rootEl.querySelector('#gt3d-btn-sync')!.addEventListener('click', () => {
      this.rebuildFromLive(false);
      this.toast('已从 GTIdle 实时同步', 'ok');
    });
    this.rootEl.querySelector('#gt3d-btn-reset-pos')!.addEventListener('click', () => {
      localStorage.removeItem(LAYOUT_STORAGE_PREFIX + this.currentDim);
      this.rebuildFromLive(true);
      this.toast('已重置本维度 3D 坐标', 'info');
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
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-layout]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.layoutMode = btn.dataset.gt3dLayout as LayoutMode;
        this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-layout]').forEach(b => b.classList.toggle('active', b === btn));
        // 切换为拓扑重排时清除旧手动坐标并保存新重排结果
        localStorage.removeItem(LAYOUT_STORAGE_PREFIX + this.currentDim);
        this.rebuildFromLive(true);
        this.savePositions3D();
        this.toast(this.layoutMode === 'topology' ? '已按拓扑重排缩短管线' : '已切换为保形 2D 方位', 'ok');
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

    // 画布交互
    this.canvasEl.addEventListener('pointerdown', e => this.onDown(e));
    this.canvasEl.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', e => this.onUp(e));
    this.canvasEl.addEventListener('contextmenu', e => e.preventDefault());
    this.canvasEl.addEventListener('wheel', e => {
      if (!this.open || !this.renderer) return;
      e.preventDefault();
      const i = ZOOMS.indexOf(this.renderer.zoom);
      const next = e.deltaY < 0 ? Math.min(ZOOMS.length - 1, i + 1) : Math.max(0, i - 1);
      const z = ZOOMS[next === -1 ? 1 : next];
      const before = this.renderer.pickCell(e.clientX, e.clientY);
      this.renderer.zoom = z;
      this.renderer.resize();
      this.renderer.updateCamera();
      const after = this.renderer.pickCell(e.clientX, e.clientY);
      if (before && after) {
        this.renderer.center[0] += before.x - after.x;
        this.renderer.center[1] += before.y - after.y;
      }
      this.zoomLabelEl.textContent = `${z}×`;
      this.needsRebuild = true;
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
        if (this.movingId || this.wireSourceId) {
          this.movingId = null;
          this.wireSourceId = null;
          this.renderer?.setCursor(null);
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

  async show(): Promise<void> {
    this.open = true;
    this.rootEl.classList.add('open');
    this.fabEl.style.display = 'none';

    if (!this.atlas) {
      this.atlas = await Atlas.fromBaked(BAKED_ATLAS);
    }
    if (!this.renderer) {
      this.renderer = new Renderer(this.canvasEl, this.atlas);
    }
    this.currentDim = this.bridge.ui?.dim || this.currentDim || 'overworld';
    this.rebuildFromLive(true);
    this.startLoop();
  }

  close(): void {
    this.open = false;
    this.rootEl.classList.remove('open');
    this.fabEl.style.display = '';
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private loadSavedPositions(dim: string): Record<string, SavedCoord> {
    try {
      const raw = localStorage.getItem(LAYOUT_STORAGE_PREFIX + dim);
      return raw ? (JSON.parse(raw) as Record<string, SavedCoord>) : {};
    } catch {
      return {};
    }
  }

  private savePositions3D(): void {
    if (!this.scene) return;
    const out: Record<string, SavedCoord> = {};
    for (const m of this.scene.state.machines) {
      out[m.id] = { x: m.x, y: m.y, rot: m.rot };
    }
    try {
      localStorage.setItem(LAYOUT_STORAGE_PREFIX + this.scene.dim, JSON.stringify(out));
    } catch {
      /* ignore quota */
    }
  }

  /** 从活体 GTIdle Game.state 重建场景并合并已保存的 3D 坐标 */
  rebuildFromLive(recenter: boolean): void {
    const raw = this.bridge.Game.state;
    const scene = buildGtIdleScene(raw, this.currentDim, this.layoutMode);
    this.currentDim = scene.dim;

    // 合并 localStorage 中玩家手动调整过的 3D 坐标
    const saved = this.loadSavedPositions(scene.dim);
    const savedKeys = Object.keys(saved);
    if (savedKeys.length) {
      const occupied = new Set<string>();
      // 先把已有保存坐标的节点按原位放回（无冲突则采用）
      for (const m of scene.state.machines) {
        const sp = scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        const pos = saved[m.id];
        if (!pos) continue;
        let ok = true;
        for (let dx = 0; dx < sp.w && ok; dx++) {
          for (let dy = 0; dy < sp.d && ok; dy++) {
            if (occupied.has(`${pos.x + dx},${pos.y + dy}`)) ok = false;
          }
        }
        if (ok) {
          m.x = pos.x;
          m.y = pos.y;
          if (pos.rot !== undefined) m.rot = pos.rot;
          for (let dx = 0; dx < sp.w; dx++) {
            for (let dy = 0; dy < sp.d; dy++) occupied.add(`${m.x + dx},${m.y + dy}`);
          }
        }
      }
      // 补齐覆盖所有机器的区块
      for (const m of scene.state.machines) {
        const sp = scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        for (const cx of [chunkOf(m.x), chunkOf(m.x + sp.w - 1)]) {
          for (const cy of [chunkOf(m.y), chunkOf(m.y + sp.d - 1)]) {
            const k = chunkKey(cx, cy);
            if (!scene.state.chunks.includes(k)) scene.state.chunks.push(k);
          }
        }
      }
      scene.stats = computeSceneStats(scene.state, scene.meta);
    }

    this.scene = scene;
    this.pathsDirty = true;
    this.lastTopologySig = this.topologySignature();
    this.computeRoutes();
    this.renderDimButtons();
    if (recenter) this.centerOnChunks();
    this.refreshHUD();
    this.refreshInspector(true);
    this.needsRebuild = true;
  }

  private topologySignature(): string {
    const raw = this.bridge.Game.state;
    const dim = this.currentDim;
    const devs = raw.devices.filter(d => d.deployed && d.dim === dim).map(d => d.id).join(',');
    const conts = raw.containers.filter(c => c.deployed && c.dim === dim).map(c => c.id).join(',');
    const edges = raw.edges.map(e => `${e.id}:${e.from}>${e.to}`).join(',');
    return `${dim}|${devs}|${conts}|${edges}`;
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

    for (const m of this.scene.state.machines) {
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
  }

  private resolveVisual(m: Machine): RenderVisual | null {
    if (!this.scene) return null;
    const nm = this.scene.meta.get(m.id);
    if (!nm) return null;
    const sp = nm.spec;
    return {
      w: sp.w, d: sp.d, h: sp.h, tier: sp.tier, tileKey: sp.tileKey,
      multiblock: sp.multiblock, coilKey: sp.coilKey,
      isPowerNode: sp.category === 'generator' || sp.tier >= 2,
      isFluidNode: sp.tileKey === 'gt_tank' || sp.tileKey === 'gt_rc_tank' || sp.category === 'generator',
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
        this.renderer.render(null as never);
        this.drawMinimap();
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private setMode(m: ToolMode): void {
    this.mode = m;
    if (m !== 'move') this.movingId = null;
    if (m !== 'wire') this.wireSourceId = null;
    this.renderer?.setCursor(null);
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-gt3d-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.gt3dMode === m);
    });
    const wk = this.rootEl.querySelector('#gt3d-wire-kinds') as HTMLElement;
    wk.style.display = m === 'wire' ? 'flex' : 'none';
    const labels: Record<ToolMode, string> = {
      select: '选择模式',
      move: '移动模式（点机器抓起，再点空地放下）',
      wire: '连线模式（点出口机器 → 点入口机器，调用原版 Game.connect）',
    };
    this.badgeEl.textContent = labels[m];
    this.refreshInspector(true);
    this.needsRebuild = true;
  }

  private stepZoom(dir: number): void {
    if (!this.renderer) return;
    const i = ZOOMS.indexOf(this.renderer.zoom);
    const next = Math.max(0, Math.min(ZOOMS.length - 1, (i === -1 ? 1 : i) + dir));
    this.renderer.zoom = ZOOMS[next];
    this.zoomLabelEl.textContent = `${this.renderer.zoom}×`;
    this.needsRebuild = true;
  }

  private centerOnChunks(): void {
    if (!this.renderer || !this.scene) return;
    let sx = 0, sy = 0, n = 0;
    for (const m of this.scene.state.machines) {
      const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
      sx += m.x + sp.w / 2;
      sy += m.y + sp.d / 2;
      n++;
    }
    if (n > 0) this.renderer.center = [sx / n, sy / n];
    this.renderer.zoom = 0.5;
    this.zoomLabelEl.textContent = '0.5×';
    this.renderer.resize();
    this.renderer.updateCamera();
  }

  private onDown(e: PointerEvent): void {
    if (!this.renderer) return;
    this.canvasEl.setPointerCapture(e.pointerId);
    this.dragging = true;
    this.moved = false;
    this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };
    if (e.button === 2) {
      this.movingId = null;
      this.wireSourceId = null;
      this.renderer.setCursor(null);
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
  }

  private onMove(e: PointerEvent): void {
    if (!this.renderer || !this.scene) return;
    if (this.dragging) {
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
    const cell = this.renderer.pickCell(e.clientX, e.clientY);
    const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
    this.hoverCell = cell;
    if (!cell || !changed) return;
    this.ghost = this.renderer.occluders(this.scene.state, cell.x, cell.y, m => this.resolveVisual(m));
    this.updateCursor();
    this.needsRebuild = true;
  }

  private onUp(e: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.moved || e.button !== 0 || !this.open) return;
    this.handleClick(e.clientX, e.clientY);
  }

  private canMoveTo(id: string, x: number, y: number, w: number, d: number): boolean {
    if (!this.scene) return false;
    for (const o of this.scene.state.machines) {
      if (o.id === id) continue;
      const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
      if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
    }
    return true;
  }

  private updateCursor(): void {
    if (!this.renderer || !this.scene || !this.hoverCell) return;
    if (this.mode === 'move' && this.movingId) {
      const m = this.scene.state.machines.find(x => x.id === this.movingId);
      const sp = m ? this.scene.meta.get(m.id)?.spec : null;
      if (!m || !sp) return;
      const nx = this.hoverCell.x - Math.floor((sp.w - 1) / 2);
      const ny = this.hoverCell.y - Math.floor((sp.d - 1) / 2);
      const ok = this.canMoveTo(m.id, nx, ny, sp.w, sp.d);
      this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
    } else if (this.mode === 'wire') {
      this.renderer.setCursor({ x: this.hoverCell.x, y: this.hoverCell.y, w: 1, d: 1, ok: true, color: [0.35, 0.72, 0.96] });
    } else {
      this.renderer.setCursor(null);
    }
  }

  private handleClick(px: number, py: number): void {
    if (!this.renderer || !this.scene) return;
    const hit = this.renderer.pickMachine(this.scene.state, px, py, m => this.resolveVisual(m));

    if (this.mode === 'move') {
      if (!this.movingId) {
        if (!hit) { this.toast('请点击一台要移动的机器', 'info'); return; }
        this.movingId = hit.id;
        this.selectedId = hit.id;
        this.updateCursor();
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast('已抓起，点击目标空地放下', 'info');
        return;
      }
      const cell = this.renderer.pickCell(px, py);
      if (!cell) return;
      const sp = this.scene.meta.get(this.movingId)?.spec ?? { w: 1, d: 1 };
      const nx = cell.x - Math.floor((sp.w - 1) / 2);
      const ny = cell.y - Math.floor((sp.d - 1) / 2);
      const res = moveGtIdleMachine(this.scene, this.movingId, nx, ny);
      if (!res.ok) { this.toast(res.msg ?? '此处被占用', 'err'); return; }
      this.savePositions3D();
      this.pathsDirty = true;
      this.computeRoutes();
      this.movingId = null;
      this.renderer.setCursor(null);
      this.refreshHUD();
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.toast(`已移至 (${nx}, ${ny}) · 3D 路由 ${this.routeMs}ms`, 'ok');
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
    this.hubsEl.innerHTML = items.map(([id, cnt]) => {
      const m = sc.state.machines.find(x => x.id === id);
      const nm = sc.meta.get(id);
      const warn = m && (m.status === 'no-power' || m.status === 'no-input');
      return `<div class="gt3d-item ${warn ? 'warn' : ''}" data-mid="${id}">
        <span>${nm?.spec.name ?? id}</span>
        <span class="cnt">${cnt} 线</span>
      </div>`;
    }).join('') || '<div class="gt3d-hint">当前维度暂无连线</div>';
    this.hubsEl.querySelectorAll<HTMLElement>('[data-mid]').forEach(el => {
      el.addEventListener('click', () => {
        const m = sc.state.machines.find(x => x.id === el.dataset.mid);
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

  private itemLabel(id: string): string {
    return this.bridge.ITEMS[id]?.name || id;
  }

  private refreshInspector(force: boolean): void {
    if (!this.scene) return;
    const sc = this.scene;
    const m = this.selectedId ? sc.state.machines.find(x => x.id === this.selectedId) ?? null : null;
    if (!m) {
      if (this.lastInspectorSig !== 'empty' || force) {
        this.lastInspectorSig = 'empty';
        this.inspectorEl.innerHTML = '<div class="gt3d-hint">点击任意机器查看实时缓冲与连线，按 4 移动机器、按 3 拉线</div>';
      }
      return;
    }
    const nm = sc.meta.get(m.id)!;
    const wires = sc.state.wires.filter(w => w.a === m.id || w.b === m.id);
    const sig = JSON.stringify([m.id, m.x, m.y, m.status, nm.statusText, Math.round(nm.energy), nm.items, nm.fluids, wires.length, this.movingId === m.id]);
    if (!force && sig === this.lastInspectorSig) return;
    this.lastInspectorSig = sig;

    const tierName = ['石器', '蒸汽', 'LV', 'MV', 'HV'][nm.spec.tier] ?? `T${nm.spec.tier}`;
    const isDevice = nm.entityKind === 'device';
    const rawDev = isDevice ? this.bridge.Game.state.devices.find(d => d.id === m.id) : null;
    const itemRows = Object.entries(nm.items).slice(0, 10);
    const fluidRows = Object.entries(nm.fluids).slice(0, 8);
    const medText: Record<string, string> = { item: '物品', fluid: '流体', power: '电力' };

    this.inspectorEl.innerHTML = `
      <div style="font-size:15px;font-weight:650">${this.itemLabel(nm.gtType) || nm.spec.name}</div>
      <div class="gt3d-sub">${m.id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${tierName}</div>
      <div class="gt3d-sec">
        <div class="gt3d-row"><span>状态</span><span>${nm.statusText}</span></div>
        <div class="gt3d-row"><span>3D 格坐标</span><span>(${m.x}, ${m.y})</span></div>
        ${nm.energy > 0 ? `<div class="gt3d-row"><span>电量</span><span>${Math.round(nm.energy)} EU</span></div>` : ''}
        ${nm.lastRecipe ? `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${nm.lastRecipe}</div>` : ''}
      </div>
      <div class="gt3d-actions">
        <button class="gt3d-btn" id="gt3d-act-move">${this.movingId === m.id ? '点地图放下…' : '移动'}</button>
        ${isDevice ? `<button class="gt3d-btn" id="gt3d-act-pause">${rawDev?.paused ? '启动' : '暂停'}</button>` : ''}
        ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-act-cfg">原版配置</button>' : ''}
        ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-act-2d">切到2D定位</button>' : ''}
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
              <div>${arrow} ${on ? (this.itemLabel(on.gtType) || on.spec.name) : oid}</div>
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
    this.inspectorEl.querySelector('#gt3d-act-cfg')?.addEventListener('click', () => {
      this.close();
      this.bridge.configDialog?.(m.id);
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
        const target = sc.state.machines.find(x => x.id === row.dataset.oid);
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
    for (const m of this.scene.state.machines) {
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
