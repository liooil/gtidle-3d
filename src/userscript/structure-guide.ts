import { modelFor, parts, type Blueprint, type Cut, type Part } from '../core/multiblock';
import { specForGtIdle } from '../gtidle/catalog';
import type { GtIdleLiveBridge } from './bridge';
import { blockColor, GuideCanvas } from './structure-guide-canvas';
import { guideStyle } from './structure-guide-style';
import { MachineAlbum, type AlbumHooks } from './machine-album';

type Structure = NonNullable<GtIdleLiveBridge['STRUCTURES']>[number];
const portals = ['portal', 'gardenPortal'];
const modes: Record<Cut, string> = { full: '完整', section: '剖视', layer: '分层', explode: '展开' };
const typeOf = (s: Structure) => s.out || s.id;
const isTank = (s: Structure) => typeOf(s).startsWith('rcTank_');
const status = (s: Structure) => s.retiredStructure ? '已退役' : s.blocked || s.disabled ? '已禁用'
  : !s.out || portals.includes(typeOf(s)) ? '仅展示' : '';
const esc = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const normalize = (text: string) => text.toLowerCase().replaceAll('×', 'x');

export class StructureGuide {
  private root = document.createElement('div');
  private search: HTMLInputElement;
  private list: HTMLElement;
  private content: HTMLElement;
  private info: HTMLElement;
  private layers: HTMLSelectElement;
  private canvas: GuideCanvas;
  private rows: Structure[] = [];
  private current?: Structure;
  private model?: Blueprint;
  private mode: Cut = 'full';
  private layer = 0;
  private returnFocus?: HTMLElement;
  private album: MachineAlbum;
  private albumQuery = '';

  constructor(private bridge: GtIdleLiveBridge, host: HTMLElement, private onPreview: (id: string) => void, hooks: AlbumHooks) {
    const root = this.root;
    root.className = 'gt3d-guide';
    root.hidden = true;
    root.innerHTML = `<style>${guideStyle}</style>
      <div class="sg-box" role="dialog" aria-modal="true" aria-label="机器图鉴">
        <div class="sg-head">
          <button type="button" data-page="album">全家福</button>
          <button type="button" data-page="structure">结构图鉴</button>
          <input type="search" placeholder="搜索结构、材料或 ID" aria-label="搜索结构、材料或 ID">
          <button type="button" data-close>关闭</button></div>
        <div class="sg-body"><div class="sg-list"></div>
          <div class="sg-content">
            <div class="sg-title sg-row"></div>
            <div class="sg-view">
              <div class="sg-row">${Object.entries(modes).map(([key, name]) =>
                `<button type="button" data-mode="${key}">${name}</button>`).join('')}</div>
              <select aria-label="查看层数"></select>
              <canvas aria-label="结构等距模型"></canvas>
              <div class="sg-row">
                <button type="button" data-turn="-1" aria-label="左转">↶</button>
                <button type="button" data-turn="1" aria-label="右转">↷</button>
                <button type="button" data-reset>复位</button>
                <button type="button" data-scale="0.8" aria-label="缩小">−</button>
                <button type="button" data-scale="1.25" aria-label="放大">＋</button>
              </div><div class="sg-sub">拖动旋转 · 滚轮或双指缩放</div>
            </div>
            <div class="sg-info"></div>
          </div>
        </div>
      </div>`;
    host.append(root);
    this.search = root.querySelector('input')!;
    this.list = root.querySelector('.sg-list')!;
    this.info = root.querySelector('.sg-info')!;
    this.content = root.querySelector('.sg-content')!;
    this.layers = root.querySelector('select')!;
    this.canvas = new GuideCanvas(root.querySelector('canvas')!);
    this.album = new MachineAlbum(bridge, hooks, id => {
      this.page(false, id);
      this.list.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
    });
    root.querySelector('.sg-box')!.append(this.album.root);
    this.search.oninput = () => {
      if (this.album.root.hidden) this.filter();
      else this.album.search(this.albumQuery = this.search.value);
    };
    this.layers.onchange = () => this.view('layer', this.layers.selectedIndex);
    root.onkeydown = e => {
      if (e.key !== 'Escape' && e.key !== 'F9') e.stopPropagation();
      if (e.key !== 'Tab') return;
      const controls = [...root.querySelectorAll<HTMLElement>('button,input,select,canvas[tabindex]')].filter(el => el.getClientRects().length);
      const end = controls.at(-1);
      if (e.shiftKey && e.target === controls[0]) { e.preventDefault(); end?.focus(); }
      if (!e.shiftKey && e.target === end) { e.preventDefault(); controls[0]?.focus(); }
    };
    root.onclick = e => {
      if (e.target === root) return this.close();
      const btn = (e.target as Element).closest('button');
      if (!btn) return;
      const d = btn.dataset;
      if ('close' in d) this.close();
      else if (d.page) this.page(d.page === 'album');
      else if (d.row) this.select(this.rows[Number(d.row)]);
      else if (d.mode) this.view(d.mode as Cut);
      else if (d.turn) this.canvas.turn(Number(d.turn));
      else if (d.scale) this.canvas.scale(Number(d.scale));
      else if ('reset' in d) this.canvas.reset();
      else if (d.layer) { this.view('layer', Number(d.layer)); this.content.scrollTop = 0; }
      else if ('preview' in d && this.current && !status(this.current)) {
        const id = this.current.id;
        this.close();
        this.onPreview(id);
      }
    };
  }

  get isOpen(): boolean { return !this.root.hidden; }

  private page(album: boolean, id?: string) {
    this.root.querySelector<HTMLElement>('.sg-body')!.hidden = album;
    this.root.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => {
      button.setAttribute('aria-pressed', String((button.dataset.page === 'album') === album));
    });
    this.search.placeholder = album ? '搜索机器、名称或 ID' : '搜索结构、材料或 ID';
    this.search.setAttribute('aria-label', this.search.placeholder);
    if (album) {
      this.search.value = this.albumQuery;
      this.album.show();
    } else {
      this.album.hide();
      this.search.value = '';
      this.filter(id);
    }
  }

  toggle(): void {
    if (this.isOpen) return this.close();
    if (document.activeElement instanceof HTMLElement) this.returnFocus = document.activeElement;
    this.root.hidden = false;
    this.page(true);
    if (window.matchMedia('(pointer:fine)').matches) this.search.focus();
    else this.root.querySelector<HTMLButtonElement>('[data-close]')!.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.album.hide();
    this.root.hidden = true;
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = undefined;
  }

  private name(s: Structure) {
    return s.name || this.bridge.ITEMS[typeOf(s)]?.name || specForGtIdle(typeOf(s)).name || s.id;
  }

  private filter(selectedId?: string) {
    const all = [...this.bridge.STRUCTURES ?? []];
    for (const id of portals) if (!all.some(s => typeOf(s) === id)) all.push({ id });
    const terms = normalize(this.search.value.trim()).split(/\s+/);
    const tanks = all.filter(isTank);
    let tankShown = false;
    this.rows = all.filter(s => {
      if (selectedId?.startsWith('rcTank_') && isTank(s) && typeOf(s) !== selectedId) return false;
      if (tankShown && isTank(s)) return false;
      const materials = Object.keys(s.input ?? {}).map(id => `${id} ${this.bridge.ITEMS[id]?.name ?? ''}`);
      const text = normalize([s.id, s.out, this.name(s), status(s), isTank(s) ? 'RC 储罐 蓄水器' : '', ...materials].join(' '));
      if (!terms.every(t => text.includes(t))) return false;
      if (isTank(s)) tankShown = true;
      return true;
    });
    this.list.innerHTML = this.rows.map((s, i) => {
      const spec = specForGtIdle(typeOf(s));
      const title = isTank(s) ? 'RC 储罐' : this.name(s);
      const detail = isTank(s) ? `${tanks.length} 种规格` : `${spec.w} × ${spec.d} × ${spec.h}`;
      return `<button type="button" data-row="${i}">${esc(title)}<small>${detail} ${status(s)}</small></button>`;
    }).join('') || '未找到匹配的结构';
    this.list.scrollTo(0, 0);
    this.content.hidden = !this.rows.length;
    if (this.rows.length) this.select(this.rows.find(s => typeOf(s) === selectedId) ?? this.rows[0]);
  }

  private select(s: Structure) {
    this.current = s;
    this.list.querySelectorAll('button').forEach((btn, i) => btn.setAttribute('aria-pressed', String(this.rows[i] === s)));
    const type = typeOf(s), spec = specForGtIdle(type);
    const b = this.model = modelFor(spec);
    const label = status(s);
    const detail = b ? `${b.w} × ${b.d} × ${b.h} · ${b.blocks.length} 方块${'schematic' in b && b.schematic ? ' · 示意模型' : ''}` : '未提供模型';
    const action = label ? `<strong>${label}</strong>`
      : `<button class="sg-go" type="button" data-preview>${isTank(s) ? '选择规格' : '预览选址'}</button>`;
    this.root.querySelector('.sg-title')!.innerHTML = `<div><strong>${esc(this.name(s))}</strong>
      <div class="sg-sub">${detail}</div></div>${action}`;
    const { Game, ITEMS, ui } = this.bridge;
    const input = (!label && Game.structureInputs?.(s.id)) || s.input || {};
    const stock = Game.craftQuantityReader?.(ui.dim);
    const materials = Object.entries(input).map(([id, need]) => {
      const have = stock?.owned(id) ?? Game.count?.(id, ui.dim);
      const lack = have !== undefined && have < need;
      return `<div class="sg-row"><span>${esc(ITEMS[id]?.name || id)}</span>
        <b class="${lack ? 'sg-lack' : ''}">${have ?? '—'} / ${need}</b></div>`;
    }).join('');
    const levels = b?.layers.map((name, z) => `第 ${z + 1} 层 · ${esc(name)} · ${b.blocks.filter(p => p.z === z).length} 块`) ?? [];
    this.layers.innerHTML = levels.map(name => `<option>${name}</option>`).join('');
    this.info.innerHTML = `<strong>建造材料</strong> <span class="sg-sub">库存 / 需要</span>
      ${materials || '<div class="sg-sub">无建造配方</div>'}
      <div class="sg-sub">${label ? `${label} · 不可建造` : '缺料也可预览选址，不消耗材料'}</div>
      <div>${esc(s.note ?? '')}</div>
      ${b ? `<div class="sg-rule">模型部件</div><div class="sg-legend"></div>
      <div class="sg-sub">${esc(b.note)}</div><div class="sg-rule">分层查看 · 共 ${b.h} 层</div>
      ${levels.map((name, z) => `<button type="button" class="sg-layer" data-layer="${z}">${name}</button>`).join('')}` : ''}`;
    this.info.scrollTop = this.content.scrollTop = 0;
    this.canvas.reset();
    this.view('full', 0);
  }

  private view(mode: Cut, layer = this.layer) {
    this.mode = mode; this.layer = layer;
    this.layers.hidden = mode !== 'layer' || !this.model;
    this.layers.selectedIndex = layer;
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode],[data-layer]').forEach(btn => {
      const active = btn.dataset.mode === mode || (mode === 'layer' && Number(btn.dataset.layer) === layer);
      btn.setAttribute('aria-pressed', String(active));
    });
    const type = typeOf(this.current!);
    this.canvas.show(type, this.model, this.mode, layer);
    if (!this.model) return;
    const counts = new Map<Part, number>();
    for (const { part, z } of this.model.blocks) {
      if (mode !== 'layer' || z === layer) counts.set(part, (counts.get(part) ?? 0) + 1);
    }
    this.info.querySelector('.sg-legend')!.innerHTML = [...counts].map(([part, n]) =>
      `<span class="sg-key"><i style="background:${blockColor(part, type)}"></i>${parts[part]} ×${n}</span>`).join('');
  }
}
