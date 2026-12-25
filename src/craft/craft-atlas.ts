import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap, findDeployedMachinesForRecipe } from './checklist-engine';
import { formatCount } from '../gtidle/format';
import { CatalogQuery } from './catalog-query';
import { readBookmarks } from './bookmarks';
import { itemCapacity, itemPage } from './atlas-layout';

interface AtlasHost {
  dim(): string;
  add(id: string, count: number, recipe?: string): void;
  make(recipe: string, batches: number): void;
  machine(recipe: string, action: 'order' | 'locate', batches: number): void;
}

const CARDS = 4;
/** 批次快捷值按常见组数递进；仍可直接输入 1–999 的其他批数。 */
export const BATCH_PRESETS = [1, 8, 16, 32, 64] as const;
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const batches = (value: string) => Math.min(999, Math.max(1, Math.floor(Number(value)) || 1));
type Selection = { id: string; uses: boolean; page: number };

/** 物品索引与配方独立翻页，沿材料回溯不会丢失搜索结果和批次。 */
export class CraftAtlas {
  private query: HTMLInputElement;
  private sync: CatalogQuery;
  private group: HTMLSelectElement;
  private list: HTMLElement;
  private detail: HTMLElement;
  private filter = 'all';
  private grid: HTMLElement;
  private pagerEl: HTMLElement;
  private empty: HTMLElement;
  private capacity = 1;
  private anchor = 0;
  private selected: Selection = { id: '', uses: false, page: 0 };
  private history: Selection[] = [];
  private drafts = new Map<string, number>();
  private manual = new Map<string, GtIdleRecipe[]>();
  private stock?: ReturnType<NonNullable<GtIdleLiveBridge['Game']['craftQuantityReader']>>;
  private saved = new Set<string>();
  private savedItems = new Set<string>();
  private bookmarkSignature = '';
  private results: string[] = [];
  private timer = 0;

  constructor(private root: HTMLElement, private bridge: GtIdleLiveBridge, private host: AtlasHost) {
    root.innerHTML = `
      <div class="ca-row ca-switch"><button data-pane="index">物品列表</button><button data-pane="detail">配方详情</button></div>
      <aside class="ca-index">
        <div class="ca-row"><input type="search" placeholder="物品名 / 拼音 / ID" aria-label="搜索物品" autocomplete="off"><select aria-label="物品分类"></select></div>
        <div class="ca-row ca-filters"><button data-filter="all">全部</button><button data-filter="manual">手工</button><button data-filter="ready">可合成</button></div>
        <div class="ca-row ca-filters"><button data-filter="items">物品收藏</button><button data-filter="recipes">配方收藏</button></div>
        <div class="ca-row ca-pages"></div>
        <div class="ca-list"><div class="ca-grid"></div><div class="ca-empty" hidden></div></div>
        <div class="ca-tip">点击 / R 查配方 · 右键 / U 查用途</div>
      </aside><div class="ca-detail"></div>`;
    this.query = root.querySelector('input')!;
    this.group = root.querySelector('select')!;
    this.list = root.querySelector('.ca-list')!;
    this.detail = root.querySelector('.ca-detail')!;
    this.grid = this.list.querySelector('.ca-grid')!;
    this.empty = this.list.querySelector('.ca-empty')!;
    this.pagerEl = root.querySelector('.ca-index .ca-pages')!;
    this.setPane('detail');
    new ResizeObserver(() => {
      if (this.measure()) this.showList();
    }).observe(this.list);
    this.sync = new CatalogQuery(bridge, this.query, () => document.querySelector<HTMLInputElement>('#catalog-search'));
    const submit = (composing: boolean) => {
      if (!this.sync.fromCraft(composing)) return;
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.search(), 140);
    };
    this.query.addEventListener('compositionstart', () => this.sync.fromCraft(true));
    this.query.addEventListener('compositionend', () => submit(false));
    this.query.addEventListener('input', e => submit((e as InputEvent).isComposing));
    // 冒泡到 window 时，原版已处理输入及 compositionend 触发的最终 input。
    const receive = (e: Event) => {
      if (!(e.target instanceof HTMLInputElement) || e.target.id !== 'catalog-search') return;
      if (this.sync.fromCatalog(e.target.value, !!(e as InputEvent).isComposing)) {
        this.resetSelection();
        if (this.root.getClientRects().length) this.refresh(true);
      }
    };
    window.addEventListener('input', receive);
    window.addEventListener('compositionend', receive);
    this.query.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) this.search(); };
    this.group.onchange = () => this.search();
    root.addEventListener('click', e => this.click(e));
    root.addEventListener('contextmenu', e => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-gt3d-item]')?.dataset.gt3dItem;
      if (id) { e.preventDefault(); this.lookup(id, true); }
    });
    this.detail.oninput = e => {
      const input = e.target as HTMLInputElement;
      const id = input.dataset.batch;
      if (!id) return;
      this.drafts.set(id, batches(input.value));
      const card = input.closest<HTMLElement>('[data-rid]');
      const recipe = this.bridge.RECIPE_BY_ID?.[id];
      if (!card || !recipe) return;
      const next = document.createElement('template');
      next.innerHTML = this.card(recipe);
      for (const selector of ['.ca-flow', '.ca-tools', '.ca-controls span', '.ca-actions']) {
        const replacement = next.content.querySelector(selector);
        if (replacement) card.querySelector(selector)?.replaceWith(replacement);
      }
    };
    this.detail.onchange = e => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.batch) input.value = String(batches(input.value));
    };
  }

  private setPane(pane: 'index' | 'detail') {
    this.root.dataset.activePane = pane;
    this.root.querySelectorAll<HTMLButtonElement>('button[data-pane]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.pane === pane)));
  }

  private measure() {
    const height = this.list.getBoundingClientRect().height;
    if (!height) return false;
    const css = getComputedStyle(this.grid);
    const columns = css.gridTemplateColumns.split(' ').length;
    const capacity = itemCapacity(height, columns, parseFloat(css.gridAutoRows), parseFloat(css.rowGap));
    if (capacity === this.capacity) return false;
    this.capacity = capacity;
    return true;
  }

  private initialize() {
    if (this.group.options.length) return;
    const groups = new Set(Object.values(this.bridge.ITEMS).map(i => String(i.group || '')).filter(Boolean));
    this.group.add(new Option('全部分类', ''));
    for (const group of groups) this.group.add(new Option(group, group));
    for (const r of this.bridge.RECIPES ?? Object.values(this.bridge.RECIPE_BY_ID ?? {})) {
      if (!r.out || r.blocked || r.buildingOnly || r.castingOnly || !isManualCraftRecipe(this.bridge, r)) continue;
      if (!this.manual.has(r.out)) this.manual.set(r.out, []);
      this.manual.get(r.out)!.push(r);
    }
  }

  lookup(id: string, uses: boolean) {
    if (!this.bridge.ITEMS[id]) return;
    if (this.selected.id && (this.selected.id !== id || this.selected.uses !== uses)) {
      this.history.push(this.selected);
      if (this.history.length > 40) this.history.shift();
    }
    this.setPane('detail');
    this.selected = { id, uses, page: 0 };
    this.anchorSelection();
    this.showList();
    this.showRecipes();
    this.detail.scrollTop = 0;
  }

  private resetSelection() {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.anchor = 0;
    this.setPane('index');
    this.selected = { id: '', uses: false, page: 0 };
    this.detail.scrollTop = 0;
    this.list.scrollTop = 0;
  }

  private search() {
    this.resetSelection();
    this.refresh(true);
  }

  refresh(force: boolean) {
    if (this.sync.pull()) {
      this.resetSelection();
      force = true;
    }
    if (!force && (this.timer || this.root.matches(':active') || this.detail.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) return;
    this.initialize();
    const { Game, ITEMS, Catalog } = this.bridge;
    const stock = Game.craftQuantityReader?.(this.host.dim(), this.stock);
    const marks = readBookmarks(this.bridge);
    const changed = this.bookmarkSignature !== marks.signature;
    if (!force && !changed && stock && stock === this.stock) return;
    this.bookmarkSignature = marks.signature;
    this.saved = marks.savedRecipes;
    this.savedItems = marks.savedItems;
    this.stock = stock;
    const q = this.sync.value, group = this.group.value;
    const ids = Catalog?.search?.(q, group) ?? Object.keys(ITEMS).filter(id =>
      (!group || ITEMS[id].group === group) && (id + this.label(id)).toLowerCase().includes(q.trim().toLowerCase()));
    if (this.filter === 'items' || this.filter === 'recipes') {
      const saved = this.filter === 'items' ? marks.savedItems : marks.products;
      this.results = ids.filter(id => saved.has(id));
      if (changed && !this.results.includes(this.selected.id)) this.selected = { id: '', uses: false, page: 0 };
    } else if (this.filter === 'all') {
      this.results = ids;
    } else {
      this.results = ids.filter(id => this.manual.get(id)?.some(r => {
        if ((Game.state.settings as { strict?: boolean } | undefined)?.strict && !r.audited) return false;
        if (this.filter !== 'ready') return true;
        if (stock && Game.state.mode !== 'sandbox' && Object.entries(r.input ?? {}).some(([key, n]) => stock.owned(key) < n)) return false;
        return this.max(r) > 0;
      }));
    }
    this.measure();
    if (!this.selected.id) {
      this.selected.id = (!q && !group && this.results.slice(0, this.capacity).includes('bench') ? 'bench' : this.results[0]) || '';
      if (!this.selected.id) this.setPane('index');
    }
    this.anchorSelection();
    this.showList();
    this.showRecipes();
  }

  private label(id: string) { return this.bridge.ITEMS[id]?.name || id; }
  private icon(id: string) { return this.bridge.itemImage?.(id) || ''; }
  private owned(id: string) { return this.stock?.owned(id) ?? this.bridge.Game.count?.(id, this.host.dim()) ?? 0; }
  private max(r: GtIdleRecipe) { return Math.min(999, this.bridge.Game.craftMax?.(r.id, this.host.dim()) || 0); }
  private pager(kind: string, page: number, pages: number) {
    return `<button data-${kind}="-1" aria-label="上一页" ${page ? '' : 'disabled'}>‹</button> ${page + 1} / ${pages} <button data-${kind}="1" aria-label="下一页" ${page + 1 < pages ? '' : 'disabled'}>›</button>`;
  }

  // 查材料时若物品不在筛选结果中，仍保留此前浏览的位置。
  private anchorSelection() {
    const index = this.results.indexOf(this.selected.id);
    if (index >= 0) this.anchor = index;
    else if (this.anchor >= this.results.length) this.anchor = Math.max(0, this.results.length - 1);
  }

  private showList() {
    this.root.querySelectorAll<HTMLElement>('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.filter === this.filter)));
    const { page, pages, start, end } = itemPage(this.results.length, this.capacity, this.anchor);
    this.pagerEl.innerHTML = `<span>${this.results.length} 种物品</span>${this.pager('items', page, pages)}`;
    this.grid.innerHTML = this.results.slice(start, end).map(id => {
      const name = esc(this.label(id)), owned = this.owned(id);
      return `<button data-gt3d-item="${esc(id)}" aria-pressed="${this.selected.id === id}" title="${name} · 持有 ${owned}">${this.icon(id)}<span>${name}</span>${owned ? `<small>${formatCount(owned)}</small>` : ''}</button>`;
    }).join('');
    this.list.scrollTop = 0;
    this.empty.hidden = !!this.results.length;
    if (!this.results.length) this.empty.innerHTML = `${this.filter === 'items' ? '暂无匹配的物品收藏。点物品名称旁的 ☆ 即可收藏。'
        : this.filter === 'recipes' ? '暂无匹配的配方收藏。点配方卡上的 ☆ 即可收藏。' : '没有符合条件的物品'}<br><button data-reset>查看全部</button>`;
  }

  private showRecipes() {
    const { id, uses } = this.selected;
    const saved = this.savedItems.has(id);
    if (!id) { this.detail.innerHTML = '<div class="ca-empty">选择物品，查看配方和用途</div>'; return; }
    const { Catalog, Game } = this.bridge;
    const strict = (Game.state.settings as { strict?: boolean } | undefined)?.strict;
    const rows = (uses ? Catalog?.recipes?.(id, 'uses') ?? [] : getCandidateRecipes(this.bridge, id))
      .filter(r => !r.blocked && !r.buildingOnly && (!strict || r.audited));
    const rank = (r: GtIdleRecipe) => {
      const manual = !r.castingOnly && isManualCraftRecipe(this.bridge, r);
      if (this.filter === 'ready' && manual && this.max(r)) return 0;
      if (this.filter === 'manual' && manual) return 1;
      return this.saved.has(r.id) ? 2 : manual ? 3 : 4;
    };
    if (!uses) rows.sort((a, b) => rank(a) - rank(b));
    const pages = Math.max(1, Math.ceil(rows.length / CARDS));
    const page = this.selected.page = Math.min(pages - 1, Math.max(0, this.selected.page));
    const cards = rows.slice(page * CARDS, (page + 1) * CARDS).map(r => this.card(r)).join('');
    this.detail.innerHTML = `
      <div class="ca-row ca-heading"><button data-back ${this.history.length ? '' : 'disabled'} aria-label="返回上一物品">←</button>
        <b data-gt3d-item="${esc(id)}">${this.icon(id)}${esc(this.label(id))}</b>
        <button data-bookmark-item="${esc(id)}" aria-label="${saved ? '取消物品收藏' : '收藏物品'}" aria-pressed="${saved}">${saved ? '★' : '☆'}</button>
        <span>持有 ${formatCount(this.owned(id))}${this.unit(id)}</span></div>
      <div class="ca-row ca-pages"><button data-mode="makes" aria-pressed="${!uses}">合成配方</button><button data-mode="uses" aria-pressed="${uses}">用途</button>
        <span>${rows.length} 条</span>${pages > 1 ? this.pager('recipes', page, pages) : ''}</div>
      ${cards || `<div class="ca-empty">${uses ? '暂无已收录的用途' : '没有可用配方，可作为原料加入清单'}<br><button data-raw>＋ 加入清单</button></div>`}`;
  }

  private unit(id: string) { return this.bridge.ITEMS[id]?.fluid ? ' mB' : ''; }

  private slot(id: string, count: number, output: boolean) {
    const have = this.owned(id);
    const missing = !output && have < count && this.bridge.Game.state.mode !== 'sandbox';
    return `<button class="ca-slot ${missing ? 'ca-lack' : ''}" data-gt3d-item="${esc(id)}">${this.icon(id)}<span>${esc(this.label(id))}
      <small>${output ? '× ' : formatCount(have) + '/'}${formatCount(count)}${this.unit(id)}</small></span></button>`;
  }

  private card(r: GtIdleRecipe) {
    const { Game, Catalog } = this.bridge, dim = this.host.dim();
    const rid = esc(r.id), n = this.drafts.get(r.id) ?? 1;
    const manual = isManualCraftRecipe(this.bridge, r) && !r.castingOnly;
    const max = manual ? this.max(r) : 0;
    const machines = manual ? 0 : findDeployedMachinesForRecipe(this.bridge, dim, r).length;
    const reason = manual ? Game.craftError?.(r, n, dim) || (max < n ? '当前材料或空间不足' : '') : '';
    const status = manual ? [max ? `可合成 ${max} 批` : '', reason].filter(Boolean).join(' · ') : machines ? `${machines} 台设备可用` : '暂无可用设备';
    const meta = [manual ? '手工合成' : Game.recipeMachineLabel?.(r) || r.machine || '机器加工', r.seconds && `${r.seconds} 秒/批`, r.eut && `${r.eut} EU/t`, r.heat && `≥ ${r.heat} K`, r.circuit && `电路 ${r.circuit}`].filter(Boolean).join(' · ');
    const tools = Object.entries(recipeToolsMap(r)).map(([id, wear]) => `${Catalog?.toolLabel?.(id) || id} · 耐久 ${wear * n}`);
    const inputs = Object.entries(recipeInputsMap(r, manual)).map(([id, count]) => this.slot(id, count * n, false));
    const catalysts = Object.entries(r.catalysts ?? {}).map(([id, count]) => this.slot(id, count, false));
    const outputs = Object.entries(recipeOutputsMap(r)).map(([id, count]) => this.slot(id, count * n, true));
    const saved = this.saved.has(r.id);
    const presets = BATCH_PRESETS.map(count => `<button data-n="${count}">${count}</button>`).join('');
    return `<article class="ca-card" data-rid="${rid}">
      <div class="ca-row"><b>${esc(meta)}</b><button data-bookmark-recipe="${rid}" aria-label="${saved ? '取消配方收藏' : '收藏配方'}" aria-pressed="${saved}">${saved ? '★' : '☆'}</button></div>
      <div class="ca-flow"><div>${inputs.join('') || '无需原料'}</div><strong>→</strong><div>${outputs.join('')}</div></div>
      ${tools.length ? `<div class="ca-tools">${esc(tools.join('、'))}</div>` : ''}${catalysts.length ? `<div>催化剂 ${catalysts.join('')}</div>` : ''}
      <div class="ca-row ca-controls"><label>批次 <input type="number" min="1" max="999" value="${n}" data-batch="${rid}"></label>
        ${presets}${manual ? `<button data-n="${max}" ${max ? '' : 'disabled'}>最大</button>` : ''}
        <span class="${reason ? 'ca-lack' : ''}">${esc(status)}</span></div>
      <div class="ca-row ca-actions"><button data-plan>＋ 加入清单</button>
        ${manual ? `<button class="ca-primary" data-make ${reason ? 'disabled' : ''}>合成 ${n} 批</button>` : machines ? `<button data-machine="locate">定位机器</button><button class="ca-primary" data-machine="order">下单 ${n} 批</button>` : ''}</div>
    </article>`;
  }

  private click(e: MouseEvent) {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    const d = button.dataset;
    if (button.disabled) return;
    if (d.pane) this.setPane(d.pane === 'detail' ? 'detail' : 'index');
    else if (d.filter || 'reset' in d) {
      this.filter = d.filter || 'all';
      if (!d.filter) {
        this.group.value = this.query.value = '';
        this.sync.fromCraft(false);
      }
      this.search();
    } else if (d.items) {
      const { start } = itemPage(this.results.length, this.capacity, this.anchor);
      const next = start + Number(d.items) * this.capacity;
      if (!this.results[next]) return;
      this.anchor = next;
      this.selected = { id: this.results[next], uses: false, page: 0 };
      this.showList();
      this.showRecipes();
      this.detail.scrollTop = 0;
    } else if (d.gt3dItem) this.lookup(d.gt3dItem, false);
    else if (d.mode) this.lookup(this.selected.id, d.mode === 'uses');
    else if ('back' in d || d.recipes) {
      if (d.recipes) this.selected.page += Number(d.recipes);
      else { this.selected = this.history.pop() ?? this.selected; this.anchorSelection(); }
      this.showList();
      this.showRecipes();
      this.detail.scrollTop = 0;
    } else if ('raw' in d) this.host.add(this.selected.id, 1);
    else if (!d.bookmarkItem && !d.bookmarkRecipe) {
      const rid = button.closest<HTMLElement>('[data-rid]')?.dataset.rid;
      const r = rid && this.bridge.RECIPE_BY_ID?.[rid];
      if (!r) return;
      const n = this.drafts.get(r.id) ?? 1;
      if (d.n) { this.drafts.set(r.id, batches(d.n)); this.showRecipes(); }
      else if ('make' in d) this.host.make(r.id, n);
      else if ('plan' in d) {
        const id = this.selected.uses ? r.out : this.selected.id;
        this.host.add(id, n * (recipeOutputsMap(r)[id] || r.n || 1), r.id);
      } else if (d.machine === 'order' || d.machine === 'locate') this.host.machine(r.id, d.machine, n);
    }
  }
}
