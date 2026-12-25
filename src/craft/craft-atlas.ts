import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap, findDeployedMachinesForRecipe } from './checklist-engine';
import { formatCount } from '../gtidle/format';
import { CatalogQuery } from './catalog-query';
import { CategoryPicker, itemCategories } from './category-picker';
import { navigateCatalog, switchCatalogMode } from './catalog-navigation';
import { favoriteFirst, orderRecipes, readBookmarks } from './bookmarks';
import { itemCapacity, itemPage } from './atlas-layout';
import { openStarMap } from './star-map';
import { craftIcon, escapeHtml as esc, glyph, hint, issueLabel, recipeFacts, stockBar } from './presentation';

interface AtlasHost {
  dim(): string;
  add(id: string, count: number, recipe?: string): void;
  make(recipe: string, batches: number): void;
  machine(recipe: string, action: 'order' | 'locate', batches: number): void;
}

const CARDS = 4;
/** 批次快捷值按常见组数递进；仍可直接输入 1–999 的其他批数。 */
export const BATCH_PRESETS = [1, 8, 16, 32, 64] as const;
const batches = (value: string) => Math.min(999, Math.max(1, Math.floor(Number(value)) || 1));

/** 物品索引与配方独立翻页，沿材料回溯不会丢失搜索结果和批次。 */
export class CraftAtlas {
  private query: HTMLInputElement;
  private sync: CatalogQuery;
  readonly group: CategoryPicker;
  private list: HTMLElement;
  private detail: HTMLElement;
  private filter = 'all';
  private grid: HTMLElement;
  private pagerEl: HTMLElement;
  private empty: HTMLElement;
  private capacity = 1;
  private anchor = 0;
  // 只缓存上次绘制的状态，导航始终读取原版 craftView。
  private selected = { id: '', mode: '', flowRoot: '', back: 0, forward: 0 };
  private recipePage = 0;
  private expanded = new Set<string>();
  private drafts = new Map<string, number>();
  private manual = new Map<string, GtIdleRecipe[]>();
  private stock?: ReturnType<NonNullable<GtIdleLiveBridge['Game']['craftQuantityReader']>>;
  private saved = new Set<string>();
  private savedItems = new Set<string>();
  private bookmarkSignature = '';
  private results: string[] = [];
  private timer = 0;
  private stars?: ReturnType<typeof openStarMap>;
  closeStars() { this.stars?.close(); }
  private rendered = new WeakMap<HTMLElement, string>();

  // 500 ms 的库存刷新不应让内容未变的控件丢失焦点和悬浮提示。
  private updateContent(el: HTMLElement, html: string) {
    if (this.rendered.get(el) === html) return;
    const keepStarFocus = el === this.detail && el.querySelector('[data-starmap]:focus');
    el.innerHTML = html;
    this.rendered.set(el, html);
    if (keepStarFocus) el.querySelector<HTMLElement>('[data-starmap]')?.focus({ preventScroll: true });
  }

  constructor(private root: HTMLElement, private bridge: GtIdleLiveBridge, private host: AtlasHost) {
    root.innerHTML = `
      <div class="ca-row ca-switch"><button data-pane="index">物品列表</button><button data-pane="detail">配方详情</button></div>
      <aside class="ca-index">
        <div class="ca-row"><input type="search" placeholder="搜索 · 拼音 / ID" aria-label="搜索物品" autocomplete="off"></div>
        <div class="ca-row ca-filters">
          <div class="ca-category"></div>
          <button data-filter="all" ${hint('全部物品', '全部')}>全部</button>
          <button data-filter="manual" ${hint('可手工合成', '手工')}>手工</button>
          <button data-filter="ready" ${hint('当前可合成', '可做')}>可做</button>
        </div>
        <div class="ca-row ca-pages"></div>
        <div class="ca-list"><div class="ca-grid"></div><div class="ca-empty" hidden></div></div>
        <div class="ca-tip">R 配方　 U 用途</div>
      </aside><div class="ca-detail"></div>`;
    this.query = root.querySelector('input')!;
    this.group = new CategoryPicker(root.querySelector('.ca-category')!, itemCategories(bridge.ITEMS), id => this.icon(id), () => this.search());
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
        this.resetList();
        if (this.root.getClientRects().length) this.refresh(true);
      }
    };
    window.addEventListener('input', receive);
    window.addEventListener('compositionend', receive);
    this.query.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) this.search(); };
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
      this.rendered.delete(this.detail);
      next.innerHTML = this.card(recipe);
      for (const selector of ['.ca-meta', '.ca-facts', '.ca-flow', '.ca-presets', '.ca-actions']) {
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
    if (pane === 'detail') this.group.close();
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
    if (this.manual.size) return;
    for (const r of this.bridge.RECIPES ?? Object.values(this.bridge.RECIPE_BY_ID ?? {})) {
      if (!r.out || r.blocked || r.buildingOnly || r.castingOnly || !isManualCraftRecipe(this.bridge, r)) continue;
      if (!this.manual.has(r.out)) this.manual.set(r.out, []);
      this.manual.get(r.out)!.push(r);
    }
  }

  lookup(id: string, uses: boolean) {
    if (!this.bridge.ITEMS[id]) return;
    navigateCatalog(this.bridge, { id, mode: uses ? 'uses' : 'makes' });
    this.refresh(true, true);
  }

  private resetList() {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.anchor = 0;
    this.setPane('index');
    this.list.scrollTop = 0;
  }

  private search() {
    this.resetList();
    this.refresh(true);
  }

  refresh(force: boolean, navigate = false) {
    if (this.stars) {
      // 原版已在 document 提交收藏，window 的点击委托会强制刷新。
      if (force) this.stars.refreshBookmarks();
      return;
    }
    if (this.sync.pull()) {
      this.resetList();
      force = true;
    }
    const view = this.bridge.craftView;
    if (view) {
      const { selected: id, mode, flowRoot, history, future } = view;
      const last = this.selected;
      navigate ||= last.id !== id || last.mode !== mode || last.flowRoot !== flowRoot;
      force ||= navigate || last.back !== history.length || last.forward !== future.length;
      this.selected = { id, mode, flowRoot, back: history.length, forward: future.length };
    }
    if (navigate) {
      // 本次刷新已使用最新查询，避免延迟搜索又切回迷你列表。
      window.clearTimeout(this.timer);
      this.timer = 0;
      this.recipePage = 0;
      this.detail.scrollTop = 0;
      this.setPane(this.selected.id ? 'detail' : 'index');
    }
    if (!force && (this.timer || this.root.matches(':active') || this.detail.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) return;
    this.initialize();
    const { Game, ITEMS, Catalog } = this.bridge;
    const stock = Game.craftQuantityReader?.(this.host.dim(), this.stock);
    const marks = readBookmarks(this.bridge);
    const changed = this.bookmarkSignature !== marks.signature;
    if (!force && !changed && stock && stock === this.stock) return;
    this.bookmarkSignature = marks.signature;
    const previousRecipes = this.saved;
    const pinChanged = this.savedItems.has(this.selected.id) !== marks.savedItems.has(this.selected.id);
    this.saved = marks.savedRecipes;
    this.savedItems = marks.savedItems;
    this.stock = stock;
    const q = this.sync.value, group = this.group.value;
    const ids = Catalog?.search?.(q, group) ?? Object.keys(ITEMS).filter(id =>
      (!group || ITEMS[id].group === group) && (id + this.label(id)).toLowerCase().includes(q.trim().toLowerCase()));
    const matches = this.filter === 'all' ? ids : ids.filter(id => this.manual.get(id)?.some(r => {
      if ((Game.state.settings as { strict?: boolean } | undefined)?.strict && !r.audited) return false;
      if (this.filter !== 'ready') return true;
      if (stock && Game.state.mode !== 'sandbox' && Object.entries(r.input ?? {}).some(([key, n]) => stock.owned(key) < n)) return false;
      return this.max(r) > 0;
    }));
    this.results = favoriteFirst(matches, this.savedItems);
    this.measure();
    if (navigate || pinChanged) this.anchorSelection();
    this.showList();
    this.showRecipes(changed ? previousRecipes : undefined);
  }

  private label(id: string) { return this.bridge.ITEMS[id]?.name || id; }
  private icon(id: string) { return craftIcon(this.bridge.itemImage?.(id)); }
  private owned(id: string) { return this.stock?.owned(id) ?? this.bridge.Game.count?.(id, this.host.dim()) ?? 0; }
  private max(r: GtIdleRecipe) { return Math.min(999, this.bridge.Game.craftMax?.(r.id, this.host.dim()) || 0); }
  private pager(kind: string, page: number, pages: number) {
    return `<button data-${kind}="-1" ${hint('上一页')} ${page ? '' : 'disabled'}>‹</button> ${page + 1} / ${pages} <button data-${kind}="1" ${hint('下一页')} ${page + 1 < pages ? '' : 'disabled'}>›</button>`;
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
    this.updateContent(this.pagerEl, `<span>${this.results.length} 种</span>${this.pager('items', page, pages)}`);
    this.updateContent(this.grid, this.results.slice(start, end).map(id => {
      const name = this.label(id), owned = this.owned(id);
      const saved = this.savedItems.has(id);
      const label = `${name}${saved ? ' · 已收藏' : ''} · 持有 ${owned}${this.unit(id)}`;
      return `<button data-gt3d-item="${esc(id)}" aria-pressed="${this.selected.id === id}" ${hint(label)}>${saved ? '<i aria-hidden="true">★</i>' : ''}${this.icon(id)}<span>${esc(name)}</span>${owned ? `<small>${formatCount(owned)}</small>` : ''}</button>`;
    }).join(''));
    this.list.scrollTop = 0;
    this.empty.hidden = !!this.results.length;
    if (!this.results.length) this.empty.innerHTML = '没有符合条件的物品<br><button data-reset>查看全部</button>';
  }

  private showRecipes(previousRecipes?: ReadonlySet<string>) {
    const { id, mode, back, forward } = this.selected;
    const uses = mode === 'uses';
    const saved = this.savedItems.has(id);
    if (!id) { this.updateContent(this.detail, '<div class="ca-empty">选择物品，查看配方和用途</div>'); return; }
    const { Catalog, Game } = this.bridge;
    const strict = (Game.state.settings as { strict?: boolean } | undefined)?.strict;
    const candidates = (uses ? Catalog?.recipes?.(id, 'uses') ?? [] : getCandidateRecipes(this.bridge, id))
      .filter(r => !r.blocked && !r.buildingOnly && (!strict || r.audited));
    const rows = orderRecipes(candidates, this.saved, uses,
      r => !r.castingOnly && isManualCraftRecipe(this.bridge, r),
      this.filter === 'ready' ? r => this.max(r) > 0 : undefined);
    // 仅新收藏当前物品的合成配方时跟到首页，其他书签变化不打断翻页。
    if (!uses && previousRecipes && rows.some(r => this.saved.has(r.id) && !previousRecipes.has(r.id))) {
      this.recipePage = 0;
      this.detail.scrollTop = 0;
    }
    const pages = Math.max(1, Math.ceil(rows.length / CARDS));
    const page = this.recipePage = Math.min(pages - 1, Math.max(0, this.recipePage));
    const cards = rows.slice(page * CARDS, (page + 1) * CARDS).map(r => this.card(r)).join('');
    this.updateContent(this.detail, `
      <div class="ca-row ca-heading"><button data-back ${back ? '' : 'disabled'} ${hint('返回上一物品')}>←</button>
        <button data-forward ${forward ? '' : 'disabled'} ${hint('前进下一物品')}>→</button>
        <b data-gt3d-item="${esc(id)}" ${hint(this.label(id))}>${this.icon(id)}${esc(this.label(id))}</b>
        <button data-bookmark-item="${esc(id)}" ${hint(saved ? '取消物品收藏' : '收藏物品')} aria-pressed="${saved}">${saved ? '★' : '☆'}</button>
        <span class="ca-stock" ${hint(`持有 ${this.owned(id)}${this.unit(id)}`)}>${glyph('stock')}${formatCount(this.owned(id))}${this.unit(id)}</span></div>
      <div class="ca-row ca-pages"><button data-mode="makes" aria-pressed="${!uses}">配方</button><button data-mode="uses" aria-pressed="${uses}">用途</button>
        <button data-starmap aria-haspopup="dialog" ${hint('展开合成星图')}>✧ 星图</button>
        <span>${rows.length} 条</span>${pages > 1 ? this.pager('recipes', page, pages) : ''}</div>
      ${cards || `<div class="ca-empty">${uses ? '暂无用途' : '暂无配方'}<br><button data-raw>＋ 加入清单</button></div>`}`);
  }

  private unit(id: string) { return this.bridge.ITEMS[id]?.fluid ? ' mB' : ''; }

  private slot(id: string, count: number, output: boolean) {
    const have = this.owned(id), unit = this.unit(id), label = this.label(id);
    const missing = !output && have < count && this.bridge.Game.state.mode !== 'sandbox';
    const title = `${label} · ${output ? '产出' : '需要'} ${count}${unit} · 持有 ${have}${unit}`;
    const repeat = output && this.selected.id === id;
    return `<button class="ca-slot ${missing ? 'ca-lack' : ''}" data-gt3d-item="${esc(id)}" ${hint(title)}>
      ${this.icon(id)}<span>${repeat ? '' : `<span class="ca-slot-name">${esc(label)}</span>`}
      <b>×${formatCount(count)}${unit}</b>${output ? '' : stockBar(have, count)}</span></button>`;
  }

  private card(r: GtIdleRecipe) {
    const { Game, Catalog, ITEMS } = this.bridge, dim = this.host.dim();
    const rid = esc(r.id), n = this.drafts.get(r.id) ?? 1;
    const manual = isManualCraftRecipe(this.bridge, r) && !r.castingOnly;
    const max = manual ? this.max(r) : 0;
    const machines = manual ? 0 : findDeployedMachinesForRecipe(this.bridge, dim, r).length;
    const reason = manual ? Game.craftError?.(r, n, dim) || (max < n ? '当前材料或空间不足' : '') : '';
    const status = manual ? (reason ? issueLabel(reason) : `可做 ${max}`) : machines ? `${machines} 台` : '无设备';
    const machine = manual ? '手工' : Game.recipeMachineLabel?.(r) || r.machine || '机器';
    const icon = manual ? 'bench' : r.machine;
    const facts = recipeFacts(r);
    const full = manual ? `可合成 ${max} 批` : machines ? `${machines} 台设备可用` : '暂无可用设备';
    const tools = Object.entries(recipeToolsMap(r)).map(([id, wear]) => `${Catalog?.toolLabel?.(id) || id} · 耐久 ${wear * n}`);
    const inputs = Object.entries(recipeInputsMap(r, manual));
    const catalysts = Object.entries(r.catalysts ?? {});
    const outputs = Object.entries(recipeOutputsMap(r));
    const saved = this.saved.has(r.id), open = this.expanded.has(r.id);
    const presets = BATCH_PRESETS.map(count => `<button data-n="${count}" aria-pressed="${n === count}" aria-label="${count} 批">${count}</button>`).join('');
    const details = [machine, full, ...facts, ...tools, reason].filter(Boolean).join(' · ');
    const amount = (id: string, count: number) => `${esc(this.label(id))} ${this.owned(id)}/${count}${this.unit(id)}`;
    return `<article class="ca-card" data-rid="${rid}">
      <div class="ca-row ca-meta">
        <button data-facts aria-expanded="${open}" ${hint(open ? '收起配方详情' : '展开配方详情', '配方详情 · ' + details)}>
          ${icon && ITEMS[icon] ? this.icon(icon) : glyph('machine')}<b>${esc(machine)}</b>
          ${r.seconds ? `<span class="ca-time">${glyph('clock')}${r.seconds}s</span>` : ''}
          ${tools.length ? glyph('tool') : ''}${catalysts.length ? '<span>催化</span>' : ''}
          <span class="ca-badge ${reason || (!manual && !machines) ? 'ca-lack' : ''}">${status}</span>${glyph('down')}
        </button>
        <button data-bookmark-recipe="${rid}" ${hint(saved ? '取消配方收藏' : '收藏配方')} aria-pressed="${saved}">${saved ? '★' : '☆'}</button>
      </div>
      ${open ? `<div class="ca-facts">
        ${reason ? `<strong class="ca-lack">${esc(reason)}</strong>` : ''}
        <div>${esc([machine, full, ...facts].join(' · '))}</div>
        ${inputs.length ? `<div>持有 / 需要　${inputs.map(([id, count]) => amount(id, count * n)).join(' · ')}</div>` : ''}
        ${tools.length ? `<div>${esc(tools.join(' · '))}</div>` : ''}
        ${catalysts.map(([id, count]) => `<button data-gt3d-item="${esc(id)}" ${hint(`催化剂 · ${this.label(id)} × ${count}`)}>${this.icon(id)}催化剂 · ${amount(id, count)}</button>`).join('')}
      </div>` : ''}
      <div class="ca-flow"><div>${inputs.map(([id, count]) => this.slot(id, count * n, false)).join('') || '免原料'}</div>
        <strong>→</strong><div>${outputs.map(([id, count]) => this.slot(id, count * n, true)).join('')}</div></div>
      <div class="ca-row ca-footer">
        <div class="ca-row ca-controls"><label><input type="number" min="1" max="999" value="${n}" data-batch="${rid}" aria-label="批次"> 批</label>
          <div class="ca-row ca-presets">${presets}${manual ? `<button data-n="${max}" ${max ? '' : 'disabled'}>最大</button>` : ''}</div>
        </div>
        <div class="ca-row ca-actions"><button data-plan ${hint('加入清单')}>${glyph('plan')}加清单</button>
          ${manual ? `<button class="ca-primary" data-make aria-label="合成 ${n} 批" ${reason ? 'disabled' : ''}>合成</button>` : machines ? `<button data-machine="locate" ${hint('定位机器')}>${glyph('locate')}</button><button class="ca-primary" data-machine="order" aria-label="下单 ${n} 批">下单</button>` : ''}</div>
      </div>
    </article>`;
  }

  private click(e: MouseEvent) {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    const d = button.dataset;
    if (button.disabled) return;
    if ('starmap' in d) {
      if (this.stars) return;
      window.clearTimeout(this.timer);
      this.timer = 0;
      this.group.close();
      this.stars = openStarMap(this.bridge, this.selected.id, button, id => {
        this.stars = undefined;
        if (id) {
          this.lookup(id, false);
          this.detail.querySelector<HTMLElement>('[data-starmap]')?.focus({ preventScroll: true });
        } else this.refresh(true);
      });
    } else if (d.pane) this.setPane(d.pane === 'detail' ? 'detail' : 'index');
    else if (d.filter) {
      this.filter = d.filter;
      this.search();
    } else if ('reset' in d) {
      this.filter = 'all';
      this.group.reset();
      this.query.value = '';
      this.sync.fromCraft(false);
      this.search();
    } else if (d.items) {
      const { start } = itemPage(this.results.length, this.capacity, this.anchor);
      const next = start + Number(d.items) * this.capacity;
      if (!this.results[next]) return;
      this.anchor = next;
      this.showList();
    } else if (d.gt3dItem) this.lookup(d.gt3dItem, false);
    else if (d.mode === 'makes' || d.mode === 'uses') {
      switchCatalogMode(this.bridge, d.mode);
      this.refresh(true, true);
    } else if ('back' in d || 'forward' in d) {
      navigateCatalog(this.bridge, 'back' in d ? 'back' : 'forward');
      this.refresh(true, true);
    } else if (d.recipes) {
      this.recipePage += Number(d.recipes);
      this.showRecipes();
      this.detail.scrollTop = 0;
    } else if ('raw' in d) this.host.add(this.selected.id, 1);
    else if (!d.bookmarkItem && !d.bookmarkRecipe) {
      const rid = button.closest<HTMLElement>('[data-rid]')?.dataset.rid;
      const r = rid && this.bridge.RECIPE_BY_ID?.[rid];
      if (!r) return;
      const n = this.drafts.get(r.id) ?? 1;
      if ('facts' in d) {
        if (this.expanded.has(r.id)) this.expanded.delete(r.id);
        else this.expanded.add(r.id);
        const card = button.closest('article')!;
        const template = document.createElement('template');
        template.innerHTML = this.card(r);
        const toggle = template.content.querySelector<HTMLButtonElement>('[data-facts]')!;
        this.rendered.delete(this.detail);
        card.replaceWith(template.content);
        toggle.focus({ preventScroll: true });
        if (this.expanded.has(r.id)) toggle.closest('article')?.scrollIntoView({ block: 'nearest' });
      } else if (d.n) { this.drafts.set(r.id, batches(d.n)); this.showRecipes(); }
      else if ('make' in d) this.host.make(r.id, n);
      else if ('plan' in d) {
        const id = this.selected.mode === 'uses' ? r.out : this.selected.id;
        this.host.add(id, n * (recipeOutputsMap(r)[id] || r.n || 1), r.id);
      } else if (d.machine === 'order' || d.machine === 'locate') this.host.machine(r.id, d.machine, n);
    }
  }
}
