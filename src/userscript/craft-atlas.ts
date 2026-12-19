import type { GtIdleLiveBridge, GtIdleRecipe } from './bridge';
import { getBookmarkedRecipeIds, getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap, findDeployedMachinesForRecipe } from './checklist-engine';
import { formatCount } from './transfer';

interface AtlasHost {
  dim(): string;
  add(id: string, count: number, recipe?: string): void;
  make(recipe: string, batches: number): void;
  machine(recipe: string, action: 'order' | 'locate', batches: number): void;
}

const PAGE = 32, CARDS = 4;
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const batches = (value: string) => Math.min(999, Math.max(1, Math.floor(Number(value)) || 1));
type Selection = { id: string; uses: boolean; page: number };

/** 物品索引与配方独立翻页，沿材料回溯不会丢失搜索结果和批次。 */
export class CraftAtlas {
  private query: HTMLInputElement;
  private group: HTMLSelectElement;
  private list: HTMLElement;
  private detail: HTMLElement;
  private filter = 'all';
  private page = 0;
  private selected: Selection = { id: '', uses: false, page: 0 };
  private history: Selection[] = [];
  private drafts = new Map<string, number>();
  private manual = new Map<string, GtIdleRecipe[]>();
  private stock?: ReturnType<NonNullable<GtIdleLiveBridge['Game']['craftQuantityReader']>>;
  private saved = new Set<string>();
  private results: string[] = [];
  private timer = 0;

  constructor(private root: HTMLElement, private bridge: GtIdleLiveBridge, private host: AtlasHost) {
    root.innerHTML = `
      <aside class="ca-index">
        <div class="ca-row"><input type="search" placeholder="物品名 / 拼音 / ID" aria-label="搜索物品" autocomplete="off"><select aria-label="物品分类"></select></div>
        <div class="ca-row ca-filters"><button data-filter="all">全部</button><button data-filter="manual">手工</button><button data-filter="ready">可合成</button><button data-filter="saved">★ 收藏</button></div>
        <div class="ca-list"></div>
        <div class="ca-tip">点击 / R 查配方 · 右键 / U 查用途</div>
      </aside><div class="ca-detail"></div>`;
    this.query = root.querySelector('input')!;
    this.group = root.querySelector('select')!;
    this.list = root.querySelector('.ca-list')!;
    this.detail = root.querySelector('.ca-detail')!;
    this.query.oninput = () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.search(), 140);
    };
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

  openBench() {
    this.filter = 'manual';
    this.query.value = this.group.value = '';
    this.history = [];
    this.search();
  }

  lookup(id: string, uses: boolean) {
    if (!this.bridge.ITEMS[id]) return;
    if (this.selected.id && (this.selected.id !== id || this.selected.uses !== uses)) {
      this.history.push(this.selected);
      if (this.history.length > 40) this.history.shift();
    }
    this.selected = { id, uses, page: 0 };
    this.showList();
    this.showRecipes();
    this.detail.scrollTop = 0;
  }

  private search() {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.page = 0;
    this.selected = { id: '', uses: false, page: 0 };
    this.refresh(true);
    this.detail.scrollTop = 0;
    this.list.scrollTop = 0;
  }

  refresh(force: boolean) {
    if (!force && (this.timer || this.root.matches(':active') || this.detail.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) return;
    this.initialize();
    const { Game, ITEMS, Catalog, RECIPE_BY_ID } = this.bridge;
    const stock = Game.craftQuantityReader?.(this.host.dim(), this.stock);
    if (!force && stock && stock === this.stock) return;
    this.stock = stock;
    this.saved = new Set(getBookmarkedRecipeIds(this.bridge));
    const q = this.query.value.trim().toLowerCase(), group = this.group.value;
    const ids = q || group ? Catalog?.search?.(q, group) ?? Object.keys(ITEMS).filter(id =>
      (!group || ITEMS[id].group === group) && (id + this.label(id)).toLowerCase().includes(q)) : null;
    const matches = ids && new Set(ids);
    if (this.filter === 'saved') {
      this.results = [...new Set([...this.saved].map(rid => RECIPE_BY_ID?.[rid]?.out).filter((id): id is string => !!id && (!matches || matches.has(id))))];
    } else if (this.filter === 'all') {
      this.results = ids ?? [...new Set([...this.manual.keys(), ...Object.keys(ITEMS)])];
    } else {
      this.results = (ids ?? [...this.manual.keys()]).filter(id => this.manual.get(id)?.some(r => {
        if ((Game.state.settings as { strict?: boolean } | undefined)?.strict && !r.audited) return false;
        if (this.filter !== 'ready') return true;
        if (stock && Game.state.mode !== 'sandbox' && Object.entries(r.input ?? {}).some(([key, n]) => stock.owned(key) < n)) return false;
        return this.max(r) > 0;
      }));
    }
    if (!this.selected.id) this.selected.id = (!q && !group && this.results.includes('bench') ? 'bench' : this.results[0]) || '';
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

  private showList() {
    this.root.querySelectorAll<HTMLElement>('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.filter === this.filter)));
    const pages = Math.max(1, Math.ceil(this.results.length / PAGE));
    this.page = Math.min(pages - 1, Math.max(0, this.page));
    const grid = this.results.slice(this.page * PAGE, (this.page + 1) * PAGE).map(id => {
      const name = esc(this.label(id)), owned = this.owned(id);
      return `<button data-gt3d-item="${esc(id)}" aria-pressed="${this.selected.id === id}" title="${name} · 持有 ${owned}">${this.icon(id)}<span>${name}</span>${owned ? `<small>${formatCount(owned)}</small>` : ''}</button>`;
    }).join('');
    this.list.innerHTML = `<div class="ca-row ca-pages"><span>${this.results.length} 种物品</span>${this.pager('items', this.page, pages)}</div>
      ${grid ? `<div class="ca-grid">${grid}</div>` : `<div class="ca-empty">${this.filter === 'saved' ? '暂无匹配的收藏。点配方上的 ☆ 即可收藏。' : '没有符合条件的物品'}<br><button data-reset>查看全部</button></div>`}`;
  }

  private showRecipes() {
    const { id, uses } = this.selected;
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
        <b data-gt3d-item="${esc(id)}">${this.icon(id)}${esc(this.label(id))}</b><span>持有 ${formatCount(this.owned(id))}${this.unit(id)}</span></div>
      <div class="ca-row ca-pages"><button data-mode="makes" aria-pressed="${!uses}">合成配方</button><button data-mode="uses" aria-pressed="${uses}">用途</button>
        <span>${rows.length} 条</span>${pages > 1 ? this.pager('recipes', page, pages) : ''}</div>
      ${cards || `<div class="ca-empty">${uses ? '暂无已收录的用途' : '没有可用配方，可作为原料加入清单'}<br><button data-raw>＋ 加入清单</button></div>`}`;
  }

  private unit(id: string) { return this.bridge.ITEMS[id]?.fluid ? ' mB' : ''; }

  private slot(id: string, count: number, output: boolean) {
    const have = this.owned(id);
    const missing = !output && have < count && this.bridge.Game.state.mode !== 'sandbox';
    return `<button class="ca-slot ${missing ? 'ca-lack' : ''}" data-gt3d-item="${esc(id)}">${this.icon(id)}<span>${esc(this.label(id))}
      <small>${output ? '× ' : formatCount(have) + ' / '}${formatCount(count)}${this.unit(id)}${missing ? ` · 缺 ${formatCount(count - have)}` : ''}</small></span></button>`;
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
    return `<article class="ca-card" data-rid="${rid}">
      <div class="ca-row"><b>${esc(meta)}</b><button data-bookmark-recipe="${rid}" aria-label="${saved ? '取消收藏' : '收藏配方'}" aria-pressed="${saved}">${saved ? '★' : '☆'}</button></div>
      <div class="ca-flow"><div>${inputs.join('') || '无需原料'}</div><strong>→</strong><div>${outputs.join('')}</div></div>
      ${tools.length ? `<div class="ca-tools">${esc(tools.join('、'))}</div>` : ''}${catalysts.length ? `<div>催化剂 ${catalysts.join('')}</div>` : ''}
      <div class="ca-row ca-controls"><label>批次 <input type="number" min="1" max="999" value="${n}" data-batch="${rid}"></label>
        <button data-n="1">1</button><button data-n="10">10</button>${manual ? `<button data-n="${max}" ${max ? '' : 'disabled'}>最大</button>` : ''}
        <span class="${reason ? 'ca-lack' : ''}">${esc(status)}</span></div>
      <div class="ca-row ca-actions"><button data-plan>＋ 加入清单</button>
        ${manual ? `<button class="ca-primary" data-make ${reason ? 'disabled' : ''}>合成 ${n} 批</button>` : machines ? `<button data-machine="locate">定位机器</button><button class="ca-primary" data-machine="order">下单 ${n} 批</button>` : ''}</div>
    </article>`;
  }

  private click(e: MouseEvent) {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    const d = button.dataset;
    if (d.filter || 'reset' in d) {
      this.filter = d.filter || 'all';
      if (!d.filter) this.group.value = this.query.value = '';
      this.search();
    } else if (d.items) {
      this.page += Number(d.items);
      this.showList();
      this.list.scrollTop = 0;
    } else if (d.gt3dItem) this.lookup(d.gt3dItem, false);
    else if (d.mode) this.lookup(this.selected.id, d.mode === 'uses');
    else if ('back' in d || d.recipes) {
      if (d.recipes) this.selected.page += Number(d.recipes);
      else this.selected = this.history.pop() ?? this.selected;
      this.showList();
      this.showRecipes();
      this.detail.scrollTop = 0;
    } else if ('raw' in d) this.host.add(this.selected.id, 1);
    else if (d.bookmarkRecipe) {
      // 交给原版 document 的收藏事件写入存档，随后同步排序和星标。
      window.setTimeout(() => this.refresh(true), 0);
    } else {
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
