import { GTIDLE_SPECS, specForGtIdle } from '../gtidle/catalog';
import type { Renderer, RenderVisual } from '../render/renderer';
import type { GtIdleLiveBridge } from './bridge';
import type { HybridAtlasManager } from './hybrid-atlas';
import { machineRoster, ownedMachineIds, type MachineEntry } from './machine-roster';
import { albumStyle } from './machine-album-style';

export interface AlbumHooks {
  graphics(): { renderer: Renderer; atlas: HybridAtlasManager } | undefined;
  recipe(id: string): void;
}

const normalize = (s: string) => s.toLowerCase().replaceAll('×', 'x');
const groups = ['多方块', '单方块', '配套'];

export class MachineAlbum {
  readonly root = document.createElement('section');
  private readonly grid: HTMLElement;
  private readonly filter: HTMLSelectElement;
  private readonly category: HTMLSelectElement;
  private readonly observer: IntersectionObserver;
  private readonly queued = new Set<HTMLButtonElement>();
  private readonly tiles = new Map<string, HTMLButtonElement>();
  private rows: MachineEntry[] = [];
  private owned = new Set<string>();
  private frame = 0;
  private timer?: number;
  private query = '';

  constructor(private bridge: GtIdleLiveBridge, private hooks: AlbumHooks, showStructure: (id: string) => void) {
    this.root.className = 'ma-album';
    this.root.hidden = true;
    this.root.innerHTML = `<style>${albumStyle}</style>
      <div class="ma-bar">
        <div class="ma-count"><strong>工厂全家福</strong><b></b><progress aria-label="持有进度"></progress></div>
        <span class="ma-hint">黑色为未拥有 · 统计各维度已放置及库存</span>
        <select aria-label="设备类型"><option value="">全部类型</option>${groups.map(g => `<option>${g}</option>`).join('')}</select>
        <select aria-label="拥有状态"><option value="">全部状态</option><option value="owned">已拥有</option><option value="missing">未拥有</option></select>
      </div>
      <div class="ma-grid"></div>`;
    this.grid = this.root.querySelector('.ma-grid')!;
    [this.category, this.filter] = this.root.querySelectorAll('select');
    this.category.onchange = this.filter.onchange = () => this.layout();
    this.observer = new IntersectionObserver(entries => {
      for (const e of entries) {
        const tile = e.target as HTMLButtonElement;
        if (e.isIntersecting && !this.root.hidden && tile.isConnected) this.queued.add(tile);
        else this.queued.delete(tile);
      }
      this.schedule();
    }, { root: this.grid, rootMargin: '100px' });
    this.grid.onclick = e => {
      const tile = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-machine]');
      if (!tile) return;
      const id = tile.dataset.machine!;
      if (tile.dataset.group === '多方块') showStructure(id);
      else this.hooks.recipe(id);
    };
  }

  show() {
    this.root.hidden = false;
    if (!this.rows.length) this.rows = machineRoster(this.bridge);
    this.refresh(true);
    this.timer ??= window.setInterval(() => this.refresh(false), 800);
  }

  hide() {
    this.root.hidden = true;
    clearInterval(this.timer); this.timer = undefined;
    cancelAnimationFrame(this.frame); this.frame = 0;
    this.observer.disconnect(); this.queued.clear();
  }

  search(text: string) {
    this.query = text;
    this.layout();
  }

  private refresh(force: boolean) {
    const next = ownedMachineIds(this.bridge);
    if (!force && this.rows.every(r => this.owned.has(r.id) === next.has(r.id))) return;
    this.owned = next;
    const n = this.rows.filter(r => next.has(r.id)).length;
    this.root.querySelector('b')!.textContent = `已拥有 ${n} / ${this.rows.length}`;
    const meter = this.root.querySelector('progress')!;
    meter.max = this.rows.length || 1; meter.value = n;
    if (force || this.filter.value) this.layout(false);
    else for (const row of this.rows) {
      const tile = this.tiles.get(row.id);
      if (tile) this.mark(tile, row);
    }
  }

  private mark(tile: HTMLButtonElement, row: MachineEntry) {
    const have = this.owned.has(row.id);
    if (have && tile.dataset.owned === 'false' && !GTIDLE_SPECS[row.id] && !this.prepared.has(row.id)) {
      tile.querySelector('canvas')?.remove();
      this.observer.observe(tile);
    }
    tile.dataset.owned = String(have);
    const state = have ? '已拥有' : '未拥有';
    const action = row.group === '多方块' ? '查看结构' : '查看配方';
    tile.title = `${row.name} · ${state} · ${action}\n${row.id}`;
    tile.setAttribute('aria-label', `${row.name}，${state}，${action}`);
  }

  private layout(reset = true) {
    const scroll = reset ? 0 : this.grid.scrollTop;
    const terms = normalize(this.query.trim()).split(/\s+/);
    this.observer.disconnect(); this.queued.clear();
    const frag = document.createDocumentFragment();
    for (const group of groups) {
      if (this.category.value && this.category.value !== group) continue;
      const matches = this.rows.filter(row => row.group === group &&
        (!this.filter.value || this.owned.has(row.id) === (this.filter.value === 'owned')) &&
        terms.every(t => normalize(row.search).includes(t)));
      if (!matches.length) continue;
      const head = document.createElement('h3');
      head.textContent = `${group}  ·  ${matches.length}`;
      frag.append(head);
      for (const row of matches) {
        let tile = this.tiles.get(row.id);
        if (!tile) {
          tile = document.createElement('button');
          tile.type = 'button'; tile.dataset.machine = row.id; tile.dataset.group = group;
          const label = document.createElement('span'); label.textContent = row.name;
          const id = document.createElement('small'); id.textContent = row.id;
          tile.append(label, id); this.tiles.set(row.id, tile);
        }
        this.mark(tile, row);
        frag.append(tile);
        if (!tile.querySelector('canvas')) this.observer.observe(tile);
      }
    }
    this.grid.replaceChildren(frag);
    if (!this.grid.childElementCount) this.grid.textContent = '没有符合条件的设备';
    this.grid.scrollTop = scroll;
  }

  private readonly prepared = new Set<string>();
  private preparing = false;

  private async prepare(atlas: HybridAtlasManager, renderer: Renderer, ids: string[]) {
    this.preparing = true;
    try {
      if (await atlas.ensureUnknownTypes(ids)) renderer.syncTexture();
    } catch (error) {
      console.warn('[GTIdle 3D] 图鉴贴图不可用，使用默认机壳', error);
    } finally {
      for (const id of ids) this.prepared.add(id);
      this.preparing = false;
      this.schedule();
    }
  }

  // Only draw visible models; never rebuild the factory scene for a thumbnail.
  private schedule() {
    if (this.frame || !this.queued.size || this.root.hidden) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const graphics = this.hooks.graphics();
      if (!graphics) return this.schedule();
      const { renderer, atlas } = graphics;
      const pending = [...this.queued].map(tile => tile.dataset.machine!).filter(id =>
        this.owned.has(id) && !GTIDLE_SPECS[id] && !this.prepared.has(id));
      if (pending.length && !this.preparing) void this.prepare(atlas, renderer, pending);
      const start = performance.now();
      for (const tile of this.queued) {
        if (pending.includes(tile.dataset.machine!)) continue;
        this.queued.delete(tile);
        if (!tile.isConnected || tile.querySelector('canvas')) continue;
        const id = tile.dataset.machine!;
        const sp = specForGtIdle(id);
        const key = sp.modelKey ?? atlas.tileKeyFor(id, sp.tileKey);
        const tank = key.startsWith('rcTank_');
        const def: RenderVisual = { ...sp, tileKey: key, textureKey: sp.tileKey,
          gauges: tank ? (sp.w - 2) * (sp.h - 2) : sp.gauges,
          liquid: tank || id === 'collector' || key === 'power_reactor' ? {level:.65, color:[.16,.56,.91]} : undefined,
        };
        const canvas = document.createElement('canvas');
        canvas.width = 224; canvas.height = 184;
        renderer.drawPortrait(canvas, def);
        tile.prepend(canvas); this.observer.unobserve(tile);
        if (performance.now() - start > 5) break;
      }
      if (!this.preparing) this.schedule();
    });
  }
}
