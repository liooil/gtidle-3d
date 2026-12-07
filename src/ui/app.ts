import { ITEM_BY_ID, ITEMS, REGIONS, VEIN_BY_ID } from '../data/items';
import { MACHINE_BY_ID } from '../data/machines';
import { CHAPTERS, QUESTS } from '../data/quests';
import { RECIPES, RECIPE_BY_ID, RECIPES_FOR_OUTPUT } from '../data/recipes';
import type { Atlas } from '../render/atlas';
import { Renderer, type OverlayMode } from '../render/renderer';
import { Game } from '../sim/game';
import { canPlace, chunkOf } from '../sim/grid';
import { CABLES } from '../sim/power';
import type { Machine, MachineStatus } from '../sim/state';
import { TPS } from '../sim/tick';
import { clearSave, loadGame, saveGame } from '../storage/db';
import { IconCache } from './icons';

type Mode = 'select' | 'build' | 'wire';

const STATUS_TEXT: Record<MachineStatus, string> = {
  idle: '待机', running: '运行中', stalled: '停滞', 'no-power': '缺电',
  'no-input': '缺料', 'output-full': '输出满', depleted: '矿脉枯竭',
  'no-vein': '未绑定矿脉', 'no-recipe': '无配方', off: '离线',
};
const STATUS_COLOR: Record<MachineStatus, string> = {
  idle: '#6b7789', running: '#4fc98a', stalled: '#e0a13c', 'no-power': '#5aa0e0',
  'no-input': '#e0a13c', 'output-full': '#e07a3c', depleted: '#e05a5a',
  'no-vein': '#b07ad0', 'no-recipe': '#8a8f98', off: '#444',
};

const ZOOMS = [0.25, 0.5, 1, 2];

export class App {
  game: Game;
  renderer: Renderer;
  icons: IconCache;

  mode: Mode = 'select';
  selected: string | null = null;
  buildItem: string | null = null;
  wireMaterial: string | null = null;
  wireSource: string | null = null;
  wireLevel: 0 | -1 = 0;
  mezzanine = false;

  private hoverCell: { x: number; y: number } | null = null;
  private ghost = new Set<string>();
  private needsRebuild = true;
  private lastBuild = 0;
  private lastUi = 0;
  private acc = 0;
  private lastFrame = 0;
  private saveTimer = 0;
  private toasts: { text: string; kind: string; until: number }[] = [];
  private dragging = false;
  private moved = false;
  private dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  private inspectorSig = '';

  constructor(atlas: Atlas) {
    this.game = new Game();
    const canvas = document.getElementById('gl') as HTMLCanvasElement;
    this.renderer = new Renderer(canvas, atlas);
    this.icons = new IconCache(atlas);
    this.centerOnChunks();
    this.bindEvents();
    void this.boot();
  }

  private async boot(): Promise<void> {
    const json = await loadGame();
    if (json) {
      try {
        this.game = Game.deserialize(json);
        this.toast('已读取本地存档', 'info');
      } catch {
        this.toast('存档损坏，已新建', 'error');
      }
    }
    this.centerOnChunks();
    this.refreshUI(true);
    this.loop(performance.now());
  }

  // ── 主循环 ───────────────────────────────────────────
  private loop(now: number): void {
    requestAnimationFrame(t => this.loop(t));
    if (!this.lastFrame) this.lastFrame = now;
    const dt = Math.min(0.25, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    this.acc += dt * TPS;
    let steps = 0;
    while (this.acc >= 1 && steps < 6) {
      this.game.tick(1);
      this.acc -= 1;
      steps++;
    }

    if (this.needsRebuild || now - this.lastBuild > 180) {
      this.renderer.animFrame = Math.floor(now / 260) % 4;
      this.renderer.flowPhase = (now / 900) % 1;
      this.renderer.selectedId = this.selected;
      this.renderer.build(this.game, this.ghost);
      this.lastBuild = now;
      this.needsRebuild = false;
    }
    this.renderer.render(this.game);

    if (now - this.lastUi > 110) {
      this.lastUi = now;
      this.refreshUI(false);
      this.drawMinimap();
    }

    if (this.game.events.length) {
      for (const e of this.game.events.splice(0)) {
        this.toast(e.text, e.kind === 'quest' ? 'quest' : 'info');
      }
      this.refreshUI(true);
    }

    this.saveTimer += dt;
    if (this.saveTimer > 12) {
      this.saveTimer = 0;
      void saveGame(this.game.serialize());
    }
  }

  // ── 事件 ─────────────────────────────────────────────
  private bindEvents(): void {
    const canvas = document.getElementById('gl') as HTMLCanvasElement;
    canvas.addEventListener('pointerdown', e => this.onDown(e));
    canvas.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', e => this.onUp(e));
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const i = ZOOMS.indexOf(this.renderer.zoom);
      const next = e.deltaY < 0 ? Math.min(ZOOMS.length - 1, i + 1) : Math.max(0, i - 1);
      const z = ZOOMS[next === -1 ? 0 : next];
      const before = this.renderer.pickCell(e.clientX, e.clientY);
      this.renderer.zoom = z;
      this.renderer.resize();
      this.renderer.updateCamera();
      const after = this.renderer.pickCell(e.clientX, e.clientY);
      if (before && after) {
        this.renderer.center[0] += before.x - after.x;
        this.renderer.center[1] += before.y - after.y;
      }
      this.updateZoomLabel();
      this.needsRebuild = true;
    }, { passive: false });

    document.querySelectorAll<HTMLButtonElement>('.mode').forEach(btn => {
      btn.addEventListener('click', () => this.setMode(btn.dataset.mode as Mode));
    });
    document.querySelectorAll<HTMLButtonElement>('.ov').forEach(btn => {
      btn.addEventListener('click', () => {
        const ov = btn.dataset.ov as OverlayMode;
        this.renderer.overlay = ov;
        document.querySelectorAll<HTMLButtonElement>('.ov').forEach(b => b.classList.toggle('active', b === btn));
        this.needsRebuild = true;
      });
    });
    (document.getElementById('zoom-in') as HTMLButtonElement).addEventListener('click', () => this.stepZoom(1));
    (document.getElementById('zoom-out') as HTMLButtonElement).addEventListener('click', () => this.stepZoom(-1));

    document.querySelectorAll<HTMLButtonElement>('.tb').forEach(btn => {
      btn.addEventListener('click', () => {
        const which = btn.dataset.open!;
        if (which === 'stock') this.openStock();
        else if (which === 'recipes') this.openRecipes();
        else if (which === 'quests') this.openQuests();
        else if (which === 'prospect') this.openProspect();
        else if (which === 'save') this.openSave();
      });
    });

    window.addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === '1') this.setMode('select');
      else if (e.key === '2') this.setMode('build');
      else if (e.key === '3') this.setMode('wire');
      else if (e.key === 'Escape') { this.wireSource = null; this.selected = null; this.refreshUI(true); this.needsRebuild = true; }
      else if (e.key === 'u' || e.key === 'U') {
        this.mezzanine = !this.mezzanine;
        this.renderer.mezzanine = this.mezzanine;
        this.needsRebuild = true;
        this.toast(this.mezzanine ? '夹层视图：开' : '夹层视图：关', 'info');
      }
      else if (e.key === 'r' || e.key === 'R') this.rotateGhost();
      else if (e.key === 'Delete' && this.selected) this.removeSelected();
    });

    document.getElementById('minimap')!.addEventListener('pointerdown', e => {
      const rect = (e.target as HTMLElement).getBoundingClientRect();
      const { x0, y0, span } = this.mapBounds();
      const wx = x0 + ((e.clientX - rect.left) / rect.width) * span;
      const wy = y0 + ((e.clientY - rect.top) / rect.height) * span;
      this.renderer.center = [wx, wy];
      this.renderer.updateCamera();
      this.needsRebuild = true;
    });

    window.addEventListener('resize', () => { this.renderer.resize(); this.needsRebuild = true; });
  }

  private stepZoom(dir: number): void {
    const i = ZOOMS.indexOf(this.renderer.zoom);
    const next = Math.max(0, Math.min(ZOOMS.length - 1, i + dir));
    this.renderer.zoom = ZOOMS[next];
    this.updateZoomLabel();
    this.needsRebuild = true;
  }

  private updateZoomLabel(): void {
    document.getElementById('zoom-label')!.textContent = `${this.renderer.zoom}×`;
  }

  private setMode(m: Mode): void {
    this.mode = m;
    document.querySelectorAll<HTMLButtonElement>('.mode').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === m);
    });
    const names: Record<Mode, string> = { select: '选择', build: '建造', wire: '连线' };
    document.getElementById('mode-badge')!.textContent = names[m];
    if (m === 'build' && !this.buildItem) {
      this.buildItem = this.deployables()[0] ?? null;
    }
    if (m === 'wire' && !this.wireMaterial) {
      this.wireMaterial = this.wireMaterials()[0]?.id ?? null;
    }
    if (m !== 'wire') this.wireSource = null;
    this.refreshPalette();
    this.needsRebuild = true;
  }

  private onDown(e: PointerEvent): void {
    const canvas = document.getElementById('gl') as HTMLCanvasElement;
    canvas.setPointerCapture(e.pointerId);
    this.dragging = true;
    this.moved = false;
    this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };
    if (e.button === 2) {
      this.wireSource = null;
      this.selected = null;
      this.refreshUI(true);
      this.needsRebuild = true;
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.dragging) {
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.moved = true;
      if (this.moved && (e.buttons & 4 || e.buttons & 1)) {
        const [wdx, wdy] = this.renderer.screenDeltaToWorld(dx, dy);
        this.renderer.center = [
          this.dragStart.cx - wdx,
          this.dragStart.cy - wdy,
        ];
        this.renderer.updateCamera();
        this.needsRebuild = true;
        return;
      }
    }
    this.updateHover(e.clientX, e.clientY);
  }

  private onUp(e: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.moved) return;
    if (e.button !== 0) return;
    this.handleClick(e.clientX, e.clientY);
  }

  private updateHover(px: number, py: number): void {
    const cell = this.renderer.pickCell(px, py);
    const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
    this.hoverCell = cell;
    if (!cell) {
      this.renderer.setCursor(null);
      if (this.ghost.size) { this.ghost.clear(); this.needsRebuild = true; }
      return;
    }
    if (!changed) return;
    this.ghost = this.renderer.occluders(this.game.state, cell.x, cell.y);
    this.updateCursor();
    this.needsRebuild = true;
  }

  private updateCursor(): void {
    if (!this.hoverCell) return;
    if (this.mode === 'build' && this.buildItem) {
      const def = MACHINE_BY_ID[this.buildItem];
      if (!def) return;
      const filled = this.rotatedFootprint();
      const check = canPlace(this.game.state, this.buildItem, filled.x, filled.y);
      this.renderer.setCursor({ x: filled.x, y: filled.y, w: def.w, d: def.d, ok: check.ok, color: check.ok ? [0.3, 0.85, 0.55] : [0.9, 0.3, 0.3], rot: (this.ghostRot % 4) as 0 | 1 | 2 | 3 });
    } else if (this.mode === 'wire') {
      this.renderer.setCursor({ x: this.hoverCell.x, y: this.hoverCell.y, w: 1, d: 1, ok: true, color: [0.35, 0.7, 0.95] });
    } else {
      this.renderer.setCursor(null);
    }
  }

  private ghostRot = 0;

  private rotatedFootprint(): { x: number; y: number } {
    if (!this.hoverCell) return { x: 0, y: 0 };
    const def = this.buildItem ? MACHINE_BY_ID[this.buildItem] : null;
    if (!def) return this.hoverCell;
    const swap = this.ghostRot % 2 === 1;
    const w = swap ? def.d : def.w;
    const d = swap ? def.w : def.d;
    const dx = Math.floor((w - 1) / 2);
    const dy = Math.floor((d - 1) / 2);
    return { x: this.hoverCell.x - dx, y: this.hoverCell.y - dy };
  }

  private rotateGhost(): void {
    this.ghostRot = (this.ghostRot + 1) % 4;
    this.updateCursor();
    this.needsRebuild = true;
  }

  private handleClick(px: number, py: number): void {
    const hit = this.renderer.pickMachine(this.game.state, px, py);
    if (this.mode === 'select') {
      if (!hit) {
        const cell = this.renderer.pickCell(px, py);
        if (cell && !this.isClaimed(cell.x, cell.y)) {
          const res = this.game.claimChunk(chunkOf(cell.x), chunkOf(cell.y));
          if (res.ok) {
            this.toast('认领了新区块', 'quest');
            this.afterAction();
          } else if (res.msg && res.msg !== '已认领') {
            this.toast(res.msg, 'error');
          }
          return;
        }
      }
      this.selected = hit?.id ?? null;
      this.refreshUI(true);
      this.needsRebuild = true;
      return;
    }
    if (this.mode === 'build') {
      if (!this.buildItem) { this.toast('先在底部选一台机器', 'error'); return; }
      const pos = this.rotatedFootprint();
      const res = this.game.deploy(this.buildItem, pos.x, pos.y, (this.ghostRot % 4) as 0 | 1 | 2 | 3);
      if (!res.ok) { this.toast(res.msg ?? '无法放置', 'error'); return; }
      this.selected = this.game.state.machines[this.game.state.machines.length - 1].id;
      this.afterAction();
      return;
    }
    // wire
    if (!hit) { this.toast('请点击机器端口', 'error'); return; }
    if (!this.wireSource) {
      this.wireSource = hit.id;
      this.selected = hit.id;
      this.toast('已选择起点，再点一台机器完成连线', 'info');
      this.refreshUI(true);
      return;
    }
    if (hit.id === this.wireSource) { this.wireSource = null; return; }
    const res = this.game.connect(this.wireSource, hit.id, this.wireMaterial ?? 'item_pipe', this.wireLevel);
    this.wireSource = null;
    if (!res.ok) { this.toast(res.msg ?? '连线失败', 'error'); return; }
    this.afterAction();
  }

  private isClaimed(x: number, y: number): boolean {
    return this.game.state.chunks.includes(`${chunkOf(x)},${chunkOf(y)}`);
  }

  private afterAction(): void {
    this.needsRebuild = true;
    this.refreshUI(true);
    this.refreshPalette();
    void saveGame(this.game.serialize());
  }

  private centerOnChunks(): void {
    let sx = 0, sy = 0, n = 0;
    for (const key of this.game.state.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      sx += cx * 16 + 8; sy += cy * 16 + 8; n++;
    }
    if (n) this.renderer.center = [sx / n, sy / n];
    this.renderer.updateCamera();
  }

  private toast(text: string, kind: string): void {
    this.toasts.push({ text, kind, until: performance.now() + 3600 });
    if (this.toasts.length > 5) this.toasts.shift();
    const root = document.getElementById('toasts')!;
    root.innerHTML = this.toasts
      .map(t => `<div class="toast ${t.kind}">${t.text}</div>`)
      .join('');
    setTimeout(() => {
      this.toasts = this.toasts.filter(t => t.until > performance.now());
      root.innerHTML = this.toasts.map(t => `<div class="toast ${t.kind}">${t.text}</div>`).join('');
    }, 3800);
  }

  // ── 面板 ─────────────────────────────────────────────
  private deployables(): string[] {
    return ITEMS.filter(i => i.kind === 'machine' && this.game.count(i.id) > 0).map(i => i.id);
  }

  private wireMaterials(): { id: string; count: number }[] {
    const ids = ['item_pipe', 'steam_pipe', 'tin_cable_1x', 'tin_cable_2x', 'tin_cable_4x'];
    return ids.map(id => ({ id, count: this.game.count(id) }));
  }

  private refreshPalette(): void {
    const el = document.getElementById('palette')!;
    if (this.mode === 'build') {
      const list = this.deployables();
      if (!list.length) {
        el.innerHTML = '<div class="hint">没有可部署的机器——先去配方图鉴里手搓一台</div>';
        return;
      }
      el.innerHTML = list.map(id => {
        const n = this.game.count(id);
        return `<div class="pal-item ${this.buildItem === id ? 'selected' : ''}" data-id="${id}">
          ${this.icons.img(id, 24)}<span>${ITEM_BY_ID[id].name}</span><span>×${n}</span></div>`;
      }).join('');
      el.querySelectorAll<HTMLElement>('.pal-item').forEach(node => {
        node.addEventListener('click', () => { this.buildItem = node.dataset.id!; this.refreshPalette(); this.updateCursor(); });
      });
    } else if (this.mode === 'wire') {
      el.innerHTML = this.wireMaterials().map(m => `<div class="pal-item ${this.wireMaterial === m.id ? 'selected' : ''} ${m.count ? '' : 'none'}" data-id="${m.id}">
        ${this.icons.img(m.id, 24)}<span>${ITEM_BY_ID[m.id].name}</span><span>×${m.count}</span></div>`).join('')
        + `<div class="pal-item ${this.wireLevel === -1 ? 'selected' : ''}" data-level="1"><span>走夹层</span><span>${this.wireLevel === -1 ? 'ON' : 'OFF'}</span></div>`;
      el.querySelectorAll<HTMLElement>('.pal-item').forEach(node => {
        node.addEventListener('click', () => {
          if (node.dataset.level) { this.wireLevel = this.wireLevel === -1 ? 0 : -1; }
          else this.wireMaterial = node.dataset.id!;
          this.refreshPalette();
        });
      });
    } else {
      el.innerHTML = '<div class="hint">选择模式：点击机器查看详情；按住左键拖动画布；滚轮缩放</div>';
    }
  }

  private refreshUI(force: boolean): void {
    this.renderInspector(force);
    this.renderNextQuest();
    this.renderAlarms();
    this.renderTopbar();
  }

  private renderTopbar(): void {
    const p = this.game.power;
    const hasTripped = this.game.state.wires.some(w => w.tripped);
    const gen = Math.round(p.generated);
    const dem = Math.round(p.demand);
    document.getElementById('stat-power')!.innerHTML =
      `电力 <b>${gen}</b>/${dem} EU/t · 损耗 <b>${Math.round(p.loss)}</b>` + (hasTripped ? ' · <b style="color:#e05a5a">跳闸</b>' : '');
    const s = this.game.state;
    const stock = this.game.totalStock();
    const kinds = Object.keys(stock).length;
    const chests = s.machines.filter(m => MACHINE_BY_ID[m.type]?.kind === 'chest').length;
    const benignKinds = ['pump', 'boiler', 'turbine', 'chest', 'battery'];
    const alarms = s.machines.filter(m => {
      if (m.status === 'running' || m.status === 'idle') return false;
      const kind = MACHINE_BY_ID[m.type]?.kind ?? '';
      if (m.status === 'output-full' && benignKinds.includes(kind)) return false;
      return true;
    }).length;
    document.getElementById('stat-hub')!.innerHTML =
      `总库存 <b>${kinds}</b> 种 · 箱 <b>${chests}</b> · 区块 <b>${s.chunks.length}</b> · 异常 <b style="color:${alarms ? '#e0a13c' : '#4fc98a'}">${alarms}</b>`;
  }

  private renderNextQuest(): void {
    const el = document.getElementById('next-quest');
    if (!el) return;
    const q = QUESTS.find(x => (this.game.state.quests[x.id] ?? 0) < (x.goal.count ?? 1));
    if (!q) {
      el.innerHTML = '<b style="color:#4fc98a">全部任务完成</b>';
      return;
    }
    const prog = this.game.state.quests[q.id] ?? 0;
    const target = q.goal.count ?? 1;
    el.innerHTML = `<b>${q.title}</b><div>${q.desc}</div>
      <div class="nq-prog">${Math.min(target, Math.round(prog))} / ${target}</div>`;
  }

  private renderAlarms(): void {
    const el = document.getElementById('alarms')!;
    const benignKinds = ['pump', 'boiler', 'turbine', 'chest', 'battery'];
    const isBenign = (m: { type: string; status: string }) => {
      const kind = MACHINE_BY_ID[m.type]?.kind ?? '';
      if (m.status === 'running' || m.status === 'idle') return true;
      if (m.status === 'output-full' && benignKinds.includes(kind)) return true;
      return false;
    };
    const severity: Record<string, number> = {
      depleted: 0, 'no-power': 1, tripped: 2, 'no-vein': 3, stalled: 4,
      'output-full': 5, 'no-input': 6, 'no-recipe': 7, off: 8,
    };
    const bad = this.game.state.machines
      .filter(m => !isBenign(m))
      .sort((p, q) => (severity[p.status] ?? 9) - (severity[q.status] ?? 9));
    const tripped = this.game.state.wires.filter(w => w.tripped);
    if (!bad.length && !tripped.length) {
      el.innerHTML = '<div class="hint">一切正常</div>';
      return;
    }
    // 同类型同状态聚合成一行，避免 200 台机器刷屏
    const groups = new Map<string, { m: (typeof bad)[number]; n: number }>();
    for (const m of bad) {
      const k = `${m.type}|${m.status}`;
      const cur = groups.get(k);
      if (cur) cur.n++;
      else groups.set(k, { m, n: 1 });
    }
    const rows = [...groups.values()].slice(0, 9).map(({ m, n }) => {
      const sev = m.status === 'no-power' || m.status === 'depleted';
      return `<div class="alarm ${sev ? 'bad' : ''}" data-mid="${m.id}">
        <i class="dot" style="background:${STATUS_COLOR[m.status]}"></i>
        <span>${MACHINE_BY_ID[m.type].name} · ${STATUS_TEXT[m.status]}</span>
        ${n > 1 ? `<b class="count">×${n}</b>` : ''}</div>`;
    }).join('');
    el.innerHTML =
      tripped.slice(0, 4).map(w => {
        const a = this.game.machine(w.a);
        return `<div class="alarm bad" data-mid="${w.a}"><i class="dot"></i>跳闸：${a ? MACHINE_BY_ID[a.type].name : '?'} · ${w.tripReason ?? ''}</div>`;
      }).join('') + rows;
    el.querySelectorAll<HTMLElement>('.alarm').forEach(node => {
      node.addEventListener('click', () => {
        const m = this.game.machine(node.dataset.mid!);
        if (m) { this.selected = m.id; this.focusMachine(m); this.refreshUI(true); }
      });
    });
  }

  private focusMachine(m: Machine): void {
    const def = MACHINE_BY_ID[m.type];
    this.renderer.center = [m.x + def.w / 2, m.y + def.d / 2];
    this.renderer.updateCamera();
    this.needsRebuild = true;
  }

  private renderInspector(force = false): void {
    const el = document.getElementById('inspector')!;
    const activeEl = document.activeElement;
    if (!force && activeEl && el.contains(activeEl) && activeEl.tagName === 'SELECT') {
      return;
    }

    const m = this.selected ? this.game.machine(this.selected) : null;
    if (!m) {
      if (this.inspectorSig !== 'empty') {
        this.inspectorSig = 'empty';
        this.renderer.highlightedWire = null;
        el.innerHTML = '<div class="empty">点击任意机器查看详情</div>';
      }
      return;
    }

    const def = MACHINE_BY_ID[m.type];
    const recipe = m.recipe ? RECIPE_BY_ID[m.recipe] : null;
    const isProducer = ['miner', 'rubber', 'pump'].includes(def.kind);
    const vein = m.vein ? this.game.state.veins.find(v => v.id === m.vein) : null;
    const wires = this.game.state.wires.filter(w => w.a === m.id || w.b === m.id);
    const net = this.game.power.networks.find(n => n.machineIds.includes(m.id));

    const sig = JSON.stringify([
      m.id, m.status, m.recipe, m.auto, m.vein, Math.round(m.progress * 50),
      m.inBuf, m.outBuf,
      vein ? Math.round(vein.remaining) : null,
      wires.map(w => [w.id, w.tripped, w.tripReason, w.level]),
      net ? [Math.round(net.generators), Math.round(net.demand), Math.round(net.loss * 10), Math.round(net.batteryCharge), net.trippedWires.length] : null,
      this.wireSource === m.id,
    ]);
    if (!force && sig === this.inspectorSig) return;
    this.inspectorSig = sig;

    const bufHtml = (buf: Record<string, number>, title: string) => {
      const entries = Object.entries(buf).filter(([k, v]) => v > 0 && !k.startsWith('__'));
      if (!entries.length) return `<div class="sec"><h4>${title}</h4><div class="hint">空</div></div>`;
      return `<div class="sec"><h4>${title}</h4><div class="bufgrid">${entries.map(([k, v]) => {
        const it = ITEM_BY_ID[k];
        return `<div class="buf" title="${it?.name ?? k}">${this.icons.img(k, 16)}<span>${it?.fluid ? Math.round(v) + 'mB' : Math.round(v)}</span></div>`;
      }).join('')}</div></div>`;
    };

    let recipeHtml = '';
    if (!isProducer && def.kind !== 'chest' && def.kind !== 'battery' && def.kind !== 'boiler' && def.kind !== 'turbine') {
      const cands = RECIPES.filter(r => r.machine === def.kind && r.tier <= def.tier);
      recipeHtml = `<div class="sec"><h4>配方</h4>
        <select id="recipe-select">
          <option value="">自动（按原料选择）</option>
          ${cands.map(r => {
            const out = Object.keys(r.output).map(k => ITEM_BY_ID[k]?.name ?? k).join(' + ');
            const inNames = Object.keys(r.input).map(k => ITEM_BY_ID[k]?.name ?? k).join('+');
            return `<option value="${r.id}" ${(m.auto ? '' : m.recipe === r.id) ? 'selected' : ''}>${out} ← ${inNames}</option>`;
          }).join('')}
        </select>`;
      if (recipe) {
        const secs = recipe.seconds / def.speed;
        recipeHtml += `<div class="row"><span>${Object.entries(recipe.input).map(([k, v]) => `${ITEM_BY_ID[k]?.name ?? k}×${v}`).join(' + ')}</span><span>${secs.toFixed(1)}s</span></div>`;
      }
      recipeHtml += '</div>';
    }

    let veinHtml = '';
    if (def.kind === 'miner' || def.kind === 'rubber') {
      const usable = this.game.state.veins.filter(v => v.remaining > 0 || v.infinite);
      veinHtml = `<div class="sec"><h4>绑定矿脉</h4>
        <select id="vein-select">
          <option value="">未绑定</option>
          ${usable.map(v => `<option value="${v.id}" ${m.vein === v.id ? 'selected' : ''}>${VEIN_BY_ID[v.type].name} · ${v.infinite ? '∞' : Math.round(v.remaining)}</option>`).join('')}
        </select>
        ${vein ? `<div class="row"><span>剩余</span><span>${vein.infinite ? '∞' : Math.round(vein.remaining) + ' / ' + vein.total}</span></div>` : ''}
      </div>`;
    }

    const powerHtml = net ? `<div class="sec"><h4>电力网络</h4>
      <div class="row"><span>发电</span><span>${Math.round(net.generators)} EU/t</span></div>
      <div class="row"><span>需求</span><span>${Math.round(net.demand)} EU/t</span></div>
      <div class="row"><span>损耗</span><span>${net.loss.toFixed(1)} EU/t</span></div>
      <div class="row"><span>电池</span><span>${Math.round(net.batteryCharge)} EU</span></div>
      ${net.trippedWires.length ? '<div class="row" style="color:#e05a5a"><span>跳闸</span><span>' + net.trippedWires.length + ' 段</span></div>' : ''}
    </div>` : '';

    const mediumLabel: Record<string, string> = { item: '物品', fluid: '流体', power: '电力' };
    const wiresHtml = `<div class="sec"><h4>连线（${wires.length}）</h4>${
      wires.length
        ? `<div class="wire-list">${wires.map(w => {
            const isOut = w.a === m.id;
            const otherId = isOut ? w.b : w.a;
            const other = this.game.machine(otherId);
            const otherName = other ? MACHINE_BY_ID[other.type].name : otherId;
            const arrow = w.medium === 'power' ? '⚡' : (isOut ? '→' : '←');
            const matName = ITEM_BY_ID[w.material]?.name ?? w.material;
            const sub = w.tripped ? `<span style="color:#e05a5a">${w.tripReason ?? '跳闸'}</span>` : `${mediumLabel[w.medium] ?? w.medium} · ${matName}${(w.level ?? 0) < 0 ? ' · 夹层' : ''}`;
            return `<div class="wire-row ${w.tripped ? 'tripped' : ''}" data-wid="${w.id}">
              <div class="wire-meta">
                <div>${arrow} ${otherName}</div>
                <div class="insp-sub">${sub}</div>
              </div>
              ${w.medium !== 'power' ? `<button class="wire-btn" data-rev="${w.id}" title="反转流向">⇄</button>` : ''}
              ${w.tripped ? `<button class="wire-btn" data-reset="${w.id}">复位</button>` : ''}
              <button class="wire-btn danger" data-del="${w.id}" title="断开连线并退还管道/电缆">断</button>
            </div>`;
          }).join('')}</div>`
        : '<div class="hint">暂无连线</div>'
    }</div>`;

    let chestCtrlHtml = '';
    if (def.kind === 'chest') {
      const bagItems = Object.entries(this.game.state.inventory)
        .filter(([k, v]) => v > 0 && !ITEM_BY_ID[k]?.fluid && ITEM_BY_ID[k]?.kind !== 'tool');
      const chestItems = Object.entries(m.outBuf).filter(([, v]) => v > 0);
      chestCtrlHtml = `<div class="sec"><h4>背包 ↔ 箱子</h4>
        ${bagItems.length ? `<div class="chest-transfer">
          <select id="chest-dep-sel">${bagItems.map(([k, v]) => `<option value="${k}">${ITEM_BY_ID[k]?.name ?? k} (背包 ${Math.round(v)})</option>`).join('')}</select>
          <button id="chest-dep-btn">存入</button>
        </div>` : '<div class="hint">背包无可存入物品</div>'}
        ${chestItems.length ? `<div class="chest-transfer">
          <select id="chest-take-sel">${chestItems.map(([k, v]) => `<option value="${k}">${ITEM_BY_ID[k]?.name ?? k} (箱内 ${Math.round(v)})</option>`).join('')}</select>
          <button id="chest-take-btn">取出</button>
        </div>` : ''}
      </div>`;
    }

    el.innerHTML = `
      <div class="insp-head">
        ${this.icons.img(m.type, 32)}
        <div>
          <div class="insp-title">${def.name}</div>
          <div class="insp-sub">${def.w}×${def.d}×${def.h} · ${def.tier >= 2 ? 'LV' : '蒸汽'} · (${m.x}, ${m.y})</div>
        </div>
      </div>
      <div class="insp-sub">${def.desc}</div>
      <div>
        <span class="status-chip"><i class="dot" style="background:${STATUS_COLOR[m.status]}"></i>${STATUS_TEXT[m.status]}</span>
      </div>
      ${m.progress > 0 ? `<div class="bar"><i style="width:${Math.min(100, m.progress * 100)}%"></i></div>` : ''}
      ${recipeHtml}
      ${veinHtml}
      ${def.kind === 'chest' ? (bufHtml(m.outBuf, '箱内物品') + chestCtrlHtml) : (bufHtml(m.inBuf, '输入') + bufHtml(m.outBuf, '输出'))}
      ${powerHtml}
      ${wiresHtml}
      <div class="sec">
        <div class="btn-row">
          <button id="btn-wire" class="${this.wireSource === m.id ? 'active' : ''}">${this.wireSource === m.id ? '连线起点…' : '从这里连线'}</button>
          <button id="btn-remove" class="danger">拆除</button>
        </div>
      </div>`;

    const sel = document.getElementById('recipe-select') as HTMLSelectElement | null;
    sel?.addEventListener('change', () => {
      this.game.setRecipe(m.id, sel.value || null);
      this.refreshUI(true);
      this.needsRebuild = true;
    });
    const vs = document.getElementById('vein-select') as HTMLSelectElement | null;
    vs?.addEventListener('change', () => {
      this.game.bindVein(m.id, vs.value || null);
      this.refreshUI(true);
    });
    document.getElementById('btn-wire')?.addEventListener('click', () => {
      this.setMode('wire');
      this.wireSource = m.id;
      this.toast('已选择起点，点击目标机器', 'info');
    });
    document.getElementById('btn-remove')?.addEventListener('click', () => this.removeSelected());

    el.querySelectorAll<HTMLElement>('.wire-row').forEach(row => {
      const wid = row.dataset.wid!;
      row.addEventListener('mouseenter', () => {
        this.renderer.highlightedWire = wid;
        this.needsRebuild = true;
      });
      row.addEventListener('mouseleave', () => {
        if (this.renderer.highlightedWire === wid) {
          this.renderer.highlightedWire = null;
          this.needsRebuild = true;
        }
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-rev]').forEach(btn => {
      btn.addEventListener('click', () => {
        const res = this.game.reverseWire(btn.dataset.rev!);
        if (!res.ok) this.toast(res.msg ?? '无法反转', 'error');
        else { this.toast('已反转管道流向', 'info'); this.afterAction(); }
      });
    });
    document.getElementById('chest-dep-btn')?.addEventListener('click', () => {
      const selEl = document.getElementById('chest-dep-sel') as HTMLSelectElement | null;
      if (!selEl?.value) return;
      const n = this.game.state.inventory[selEl.value] ?? 0;
      const res = this.game.depositToChest(m.id, selEl.value, n);
      if (!res.ok) this.toast(res.msg ?? '存入失败', 'error');
      else this.afterAction();
    });
    document.getElementById('chest-take-btn')?.addEventListener('click', () => {
      const selEl = document.getElementById('chest-take-sel') as HTMLSelectElement | null;
      if (!selEl?.value) return;
      const n = m.outBuf[selEl.value] ?? 0;
      const res = this.game.takeFromChest(m.id, selEl.value, n);
      if (!res.ok) this.toast(res.msg ?? '取出失败', 'error');
      else this.afterAction();
    });
    el.querySelectorAll<HTMLButtonElement>('[data-reset]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.game.resetTrip(btn.dataset.reset!);
        this.toast('已复位跳闸线路', 'info');
        this.afterAction();
      });
    });
    el.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const res = this.game.disconnect(btn.dataset.del!);
        if (!res.ok) this.toast(res.msg ?? '断线失败', 'error');
        else {
          this.renderer.highlightedWire = null;
          this.toast('已断开连线', 'info');
          this.afterAction();
        }
      });
    });
  }

  private removeSelected(): void {
    if (!this.selected) return;
    const res = this.game.removeMachine(this.selected);
    if (!res.ok) { this.toast(res.msg ?? '无法拆除', 'error'); return; }
    this.selected = null;
    this.afterAction();
  }

  // ── 小地图 ───────────────────────────────────────────
  private mapBounds(): { x0: number; y0: number; span: number } {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const key of this.game.state.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      x0 = Math.min(x0, cx * 16); y0 = Math.min(y0, cy * 16);
      x1 = Math.max(x1, cx * 16 + 16); y1 = Math.max(y1, cy * 16 + 16);
    }
    if (!isFinite(x0)) { x0 = 0; y0 = 0; x1 = 16; y1 = 16; }
    const span = Math.max(x1 - x0, y1 - y0, 16) + 8;
    return { x0: x0 - 4, y0: y0 - 4, span };
  }

  private drawMinimap(): void {
    const canvas = document.getElementById('minimap') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { x0, y0, span } = this.mapBounds();
    const s = canvas.width / span;
    ctx.fillStyle = '#080a0d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const key of this.game.state.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      ctx.fillStyle = '#1b2430';
      ctx.fillRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
      ctx.strokeStyle = '#2b3746';
      ctx.strokeRect((cx * 16 - x0) * s, (cy * 16 - y0) * s, 16 * s, 16 * s);
    }
    for (const m of this.game.state.machines) {
      const def = MACHINE_BY_ID[m.type];
      ctx.fillStyle = m.id === this.selected ? '#ffffff' : STATUS_COLOR[m.status];
      ctx.fillRect((m.x - x0) * s, (m.y - y0) * s, Math.max(2, def.w * s), Math.max(2, def.d * s));
    }
    const [cx, cy] = this.renderer.center;
    ctx.strokeStyle = 'rgba(224,161,60,0.8)';
    ctx.lineWidth = 1;
    const halfSpan = span / (2 * this.renderer.zoom);
    ctx.strokeRect((cx - halfSpan / 2 - x0) * s, (cy - halfSpan / 2 - y0) * s, halfSpan * s, halfSpan * s);
  }

  // ── 弹窗 ─────────────────────────────────────────────
  private modal(title: string, body: string, onMount?: (root: HTMLElement) => void): void {
    const root = document.getElementById('modal-root')!;
    root.innerHTML = `<div class="modal-back"><div class="modal">
      <div class="modal-head"><h3>${title}</h3><div class="spacer"></div><button class="modal-close">关闭</button></div>
      <div class="modal-body">${body}</div>
    </div></div>`;
    const close = () => { root.innerHTML = ''; };
    root.querySelector('.modal-close')!.addEventListener('click', close);
    root.querySelector('.modal-back')!.addEventListener('click', e => {
      if (e.target === root.querySelector('.modal-back')) close();
    });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); window.removeEventListener('keydown', key); } };
    window.addEventListener('keydown', key);
    onMount?.(root.querySelector('.modal-body') as HTMLElement);
  }

  private costHtml(input: Record<string, number>): string {
    return Object.entries(input).map(([k, v]) => {
      const have = this.game.count(k);
      const ok = have >= v;
      const it = ITEM_BY_ID[k];
      return `<span class="cost-item ${ok ? 'ok' : 'lack'}">${this.icons.img(k, 16)}${it?.fluid ? Math.round(v) + 'mB' : v}${ok ? '' : `<em>(${Math.round(have)})</em>`}</span>`;
    }).join('');
  }

  private openRecipes(): void {
    const rows = RECIPES.map(r => {
      const outId = Object.keys(r.output)[0];
      const outName = Object.keys(r.output).map(k => `${ITEM_BY_ID[k]?.name ?? k}×${r.output[k]}`).join(' ');
      const machine = r.bench ? '手搓' : (MACHINE_BY_ID[Object.keys(MACHINE_BY_ID).find(k => MACHINE_BY_ID[k].kind === r.machine) ?? '']?.name ?? r.machine);
      const can = r.bench && this.game.canCraft(r.id);
      return `<div class="recipe-row ${can ? 'can' : ''}" data-out="${outId}">
        ${this.icons.img(outId, 24)}
        <div class="name">${outName}<div class="insp-sub">${machine} · ${(r.seconds).toFixed(0)}s${r.eu ? ' · ' + r.eu + ' EU/t' : ''}${r.steam ? ' · ' + r.steam + ' mB/t' : ''}</div></div>
        <div class="cost">${this.costHtml(r.input)}${r.tool ? `<span class="tag">需${ITEM_BY_ID[r.tool]?.name ?? r.tool}</span>` : ''}</div>
        ${r.bench ? `<button data-craft="${r.id}" ${can ? '' : 'disabled'}>制造</button>` : ''}
      </div>`;
    }).join('');

    this.modal('配方图鉴 · 缺料追踪', `
      <input type="text" id="recipe-search" placeholder="搜索物品（中文 / id）" />
      <div id="recipe-list" style="display:flex;flex-direction:column;gap:6px">${rows}</div>
    `, body => {
      const search = body.querySelector('#recipe-search') as HTMLInputElement;
      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        body.querySelectorAll<HTMLElement>('.recipe-row').forEach(row => {
          const out = row.dataset.out ?? '';
          const name = ITEM_BY_ID[out]?.name ?? out;
          row.style.display = (!q || name.toLowerCase().includes(q) || out.includes(q)) ? '' : 'none';
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-craft]').forEach(btn => {
        btn.addEventListener('click', () => {
          const res = this.game.craft(btn.dataset.craft!);
          if (!res.ok) this.toast(res.msg ?? '失败', 'error');
          else { this.toast('制造完成', 'info'); this.afterAction(); this.openRecipes(); }
        });
      });
      body.querySelectorAll<HTMLElement>('.recipe-row').forEach(row => {
        row.addEventListener('click', e => {
          if ((e.target as HTMLElement).tagName === 'BUTTON') return;
          this.showTree(row.dataset.out!);
        });
      });
    });
  }

  private showTree(itemId: string): void {
    const seen = new Map<string, number>();
    const lines: string[] = [];
    const walk = (id: string, depth: number, need: number): void => {
      if (depth > 4) return;
      const have = this.game.count(id);
      const deficit = Math.max(0, need - have);
      const it = ITEM_BY_ID[id];
      const color = deficit > 0 ? (RECIPES_FOR_OUTPUT[id]?.length ? '#e0a13c' : '#e05a5a') : '#9fb0c4';
      lines.push(`<div class="tree-item depth${depth}">${this.icons.img(id, 16)}<span style="color:${color}">${it?.name ?? id}</span><span class="n">需要 ${need} / 有 ${Math.round(have)}</span></div>`);
      if (deficit <= 0) return;
      const recipes = (RECIPES_FOR_OUTPUT[id] ?? []).filter(r => !r.bench).concat((RECIPES_FOR_OUTPUT[id] ?? []).filter(r => r.bench));
      const r = recipes[0];
      if (!r) return;
      const per = r.output[id] ?? 1;
      const batches = Math.ceil(deficit / per);
      seen.set(id, batches);
      for (const [k, v] of Object.entries(r.input)) walk(k, depth + 1, v * batches);
    };
    walk(itemId, 0, 1);
    const root = document.getElementById('modal-root')!;
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal"><div class="modal-head"><h3>配方树 · ${ITEM_BY_ID[itemId]?.name ?? itemId}</h3><div class="spacer"></div><button class="modal-close">关闭</button></div><div class="modal-body">${lines.join('')}</div></div></div>`;
    back.style.zIndex = '60';
    back.querySelector('.modal-close')!.addEventListener('click', () => back.remove());
    back.addEventListener('click', e => { if (e.target === back) back.remove(); });
    root.appendChild(back);
  }

  private openQuests(): void {
    const chapters = [...new Set(QUESTS.map(q => q.chapter))];
    const body = chapters.map(ch => {
      const items = QUESTS.filter(q => q.chapter === ch).map(q => {
        const prog = this.game.state.quests[q.id] ?? 0;
        const target = q.goal.count ?? 1;
        const done = prog >= target;
        return `<div class="quest ${done ? 'done' : ''}">
          <div>
            <div class="qtitle">${done ? '✔ ' : ''}${q.title}</div>
            <div class="qdesc">${q.desc}</div>
            ${q.hint ? `<div class="qdesc" style="color:#5d6675">${q.hint}</div>` : ''}
          </div>
          <div class="qprog">${Math.min(target, Math.round(prog))}/${target}</div>
        </div>`;
      }).join('');
      return `<div class="chapter">${CHAPTERS[ch] ?? '第' + ch + '章'}</div>${items}`;
    }).join('');
    this.modal('工业任务书（路线指引）', '<div class="hint">任务仅记录里程碑与指引进度，不提供奖励，也不限制制作或勘探解锁。</div>' + body);
  }

  private openStock(): void {
    const total = this.game.totalStock();
    const chests = this.game.state.machines.filter(m => MACHINE_BY_ID[m.type]?.kind === 'chest');
    const entries = Object.entries(total).sort((a, b) => b[1] - a[1]);
    const cards = entries.map(([id, n]) => {
      const bag = Math.round(this.game.state.inventory[id] ?? 0);
      const inChests = Math.round(n - bag);
      const it = ITEM_BY_ID[id];
      return `<div class="stock-card" data-item="${id}">
        ${this.icons.img(id, 22)}
        <div class="sname">
          <div>${it?.name ?? id}</div>
          <div class="insp-sub">背包 ${bag} · 箱内 ${inChests}</div>
        </div>
        <div class="scnt">${Math.round(n)}</div>
      </div>`;
    }).join('') || '<div class="hint">当前暂无物品</div>';

    const chestRows = chests.map(c => {
      const cnt = Object.values(c.outBuf).reduce((s, v) => s + v, 0);
      const kinds = Object.keys(c.outBuf).filter(k => (c.outBuf[k] ?? 0) > 0).length;
      return `<div class="vein" style="cursor:pointer" data-cid="${c.id}">
        ${this.icons.img('chest', 22)}
        <div style="flex:1">储物箱 (${c.x}, ${c.y})<div class="meta">${kinds} 种物品 · 共 ${Math.round(cnt)} 件</div></div>
        <button data-focus="${c.id}">定位</button>
      </div>`;
    }).join('') || '<div class="hint">场上还没有储物箱——可手搓并在地面部署</div>';

    this.modal('库存总览（背包 + 全部储物箱）', `
      <div class="hint">手搓配方、建造机器与拉线均自动汇总背包与场上全部储物箱库存；工厂物流仍按有向管道物理运输。</div>
      <div class="chapter">总库存（${entries.length} 种）</div>
      <div class="stock-grid">${cards}</div>
      <div class="chapter">场上储物箱（${chests.length} 个）</div>
      ${chestRows}
    `, body => {
      body.querySelectorAll<HTMLElement>('[data-focus]').forEach(btn => {
        btn.addEventListener('click', () => {
          const m = this.game.machine(btn.dataset.focus!);
          if (m) {
            this.selected = m.id;
            this.focusMachine(m);
            this.refreshUI(true);
            document.getElementById('modal-root')!.innerHTML = '';
          }
        });
      });
    });
  }

  private openProspect(): void {
    const s = this.game.state;
    const regions = REGIONS.map(r => {
      const st = s.regions.find(x => x.id === r.id)!;
      const unlocked = this.game.isRegionUnlocked(r.id);
      const cd = Math.max(0, st.cooldownUntil - s.tick);
      const ready = this.game.canProspect(r.id);
      const reqLabel = r.requireItem ? `需持有 ${ITEM_BY_ID[r.requireItem]?.name ?? r.requireItem}` : '无前置要求';
      return `<div class="region ${unlocked ? '' : 'locked'}">
        <h4>${r.name}</h4>
        <p>${r.desc}</p>
        <p>${reqLabel} · 已勘探 ${st.prospects} 次 · 冷却 ${r.cooldown}s</p>
        <button data-region="${r.id}" ${ready ? '' : 'disabled'}>${unlocked ? (cd > 0 ? `冷却 ${(cd / TPS).toFixed(0)}s` : '勘探') : reqLabel}</button>
      </div>`;
    }).join('');

    const veins = s.veins.filter(v => !v.infinite).map(v => {
      const pct = v.total ? (v.remaining / v.total) * 100 : 100;
      const bound = s.machines.filter(m => m.vein === v.id).length;
      return `<div class="vein">
        ${this.icons.img(v.item, 22)}
        <div style="min-width:110px">${VEIN_BY_ID[v.type].name}<div class="meta">绑定 ${bound}/4</div></div>
        <div class="bar" style="flex:1"><i style="width:${pct}%"></i></div>
        <div class="meta">${Math.round(v.remaining)} / ${v.total}</div>
      </div>`;
    }).join('') || '<div class="hint">还没有探明任何矿脉</div>';

    const stone = s.veins.filter(v => v.infinite).map(v => `<div class="vein">${this.icons.img(v.item, 22)}<div style="min-width:110px">${VEIN_BY_ID[v.type].name}</div><div class="meta">无限</div></div>`).join('');

    this.modal('勘探 · 已探明资源', `
      <div class="region-grid">${regions}</div>
      <div class="chapter">矿脉台账</div>
      ${veins}
      ${stone}
    `, body => {
      body.querySelectorAll<HTMLButtonElement>('[data-region]').forEach(btn => {
        btn.addEventListener('click', () => {
          const res = this.game.prospect(btn.dataset.region!);
          if (!res.ok) this.toast(res.msg ?? '勘探失败', 'error');
          else { this.toast(res.msg ?? '发现矿脉', 'quest'); this.openProspect(); }
        });
      });
    });
  }

  private openSave(): void {
    this.modal('存档', `
      <div class="hint">存档自动写入 IndexedDB，并备份一份到 localStorage。也可以导出 JSON 手动保管。</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="btn-export">导出 JSON</button>
        <button id="btn-import">导入 JSON</button>
        <button id="btn-reset" class="danger">重置存档</button>
      </div>
      <textarea id="save-text" style="width:100%;height:220px;background:#0d1116;color:#9fb0c4;border:1px solid #262d38;border-radius:4px;padding:8px;font-family:ui-monospace,monospace;font-size:11px"></textarea>
    `, body => {
      const ta = body.querySelector('#save-text') as HTMLTextAreaElement;
      body.querySelector('#btn-export')!.addEventListener('click', () => {
        ta.value = this.game.serialize();
        ta.select();
        void navigator.clipboard?.writeText(ta.value);
        this.toast('已导出并复制到剪贴板', 'info');
      });
      body.querySelector('#btn-import')!.addEventListener('click', () => {
        try {
          this.game = Game.deserialize(ta.value);
          this.toast('导入成功', 'info');
          this.afterAction();
        } catch {
          this.toast('JSON 无效', 'error');
        }
      });
      body.querySelector('#btn-reset')!.addEventListener('click', async () => {
        await clearSave();
        this.game = new Game();
        this.selected = null;
        this.centerOnChunks();
        this.afterAction();
        this.toast('已重置', 'info');
      });
    });
  }
}

export { chunkOf, CABLES };