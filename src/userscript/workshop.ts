import { liveBuildStructure, liveCraftRecipe, liveDeployEntity, type GtIdleLiveBridge, type GtIdleRecipe } from './bridge';
import { isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap } from './checklist-engine';
import { matchesItemQuery } from './transfer';

interface WorkshopHost {
  dim(): string;
  visiting(): boolean;
  notify(message: string, kind: 'ok' | 'err'): void;
  front(el: HTMLElement): void;
  drag(el: HTMLElement, e: PointerEvent): void;
  changed(id?: string): void;
}

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const PAGE = 24;

export class Workshop {
  private readonly panel = document.createElement('aside');
  private readonly body: HTMLElement;
  private readonly query: HTMLInputElement;
  private readonly ready: HTMLInputElement;
  private readonly category: HTMLSelectElement;
  private benchId = '';
  private tab: 'deploy' | 'multiblock' = 'deploy';
  private dim = '';
  private page = 0;
  private lastRefresh = 0;
  private previous = '';
  private recipes?: GtIdleRecipe[];
  private stock?: ReturnType<NonNullable<GtIdleLiveBridge['Game']['craftQuantityReader']>>;
  private filtered?: { key: string; recipes: GtIdleRecipe[] };
  private searchTimer = 0;
  private readonly inputs = new Map<GtIdleRecipe, [string, number][]>();

  constructor(private bridge: GtIdleLiveBridge, stage: HTMLElement, private button: HTMLButtonElement, private host: WorkshopHost) {
    this.panel.innerHTML = `
      <div class="gt3d-diag-head"><strong></strong><button type="button" class="gt3d-btn" aria-label="关闭">×</button></div>
      <div class="gt3d-diag-tabs">
        <button type="button" class="gt3d-btn" data-gt3d-btab="deploy">待部署设备</button>
        <button type="button" class="gt3d-btn" data-gt3d-btab="multiblock">多方块建造</button>
      </div>
      <div class="gt3d-panel-toolbar">
        <input type="search" class="gt3d-search" placeholder="名称 / 拼音 / ID" aria-label="搜索" />
        <select aria-label="配方分类"></select>
        <label class="gt3d-chk-toggle"><input type="checkbox" />仅看可用</label>
      </div>
      <div class="gt3d-diag-body"></div>`;
    stage.append(this.panel);
    this.body = this.panel.querySelector('.gt3d-diag-body')!;
    this.query = this.panel.querySelector('input[type=search]')!;
    this.ready = this.panel.querySelector('input[type=checkbox]')!;
    this.category = this.panel.querySelector('select')!;
    button.addEventListener('click', () => this.toggleBuild());
    this.panel.querySelector('button')!.addEventListener('click', () => this.close());
    this.panel.querySelector<HTMLElement>('.gt3d-diag-head')!.onpointerdown = e => {
      if (e.button === 0 && window.innerWidth > 820 && !(e.target as Element).closest('button')) this.host.drag(this.panel, e);
    };
    this.panel.onpointerdown = () => this.host.front(this.panel);
    this.panel.querySelectorAll<HTMLButtonElement>('[data-gt3d-btab]').forEach(btn => {
      btn.onclick = () => {
        this.tab = btn.dataset.gt3dBtab === 'deploy' ? 'deploy' : 'multiblock';
        this.show('');
      };
    });
    this.query.oninput = () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.resetList(), 90);
    };
    this.ready.onchange = this.category.onchange = () => this.resetList();
    this.body.onclick = e => {
      const btn = (e.target as Element).closest('button');
      if (!btn || btn.disabled || !this.valid()) return;
      const { page, deploy, build, recipe, batches } = btn.dataset;
      if (page) { this.page += Number(page); this.render(); this.body.scrollTop = 0; return; }
      if (recipe && this.benchId) {
        const n = Number(batches);
        const result = liveCraftRecipe(this.bridge, this.dim, recipe, n);
        if (result.ok) {
          this.host.changed();
          this.host.notify(`已手动合成 ${n} 批`, 'ok');
        } else this.host.notify(result.msg || '合成失败', 'err');
        this.render();
      } else if (!this.benchId && (deploy || build)) {
        const result = deploy ? liveDeployEntity(this.bridge, this.dim, deploy) : liveBuildStructure(this.bridge, this.dim, build!);
        if (!result.ok) { this.host.notify(result.msg || '摆放失败', 'err'); this.render(); return; }
        this.close();
        this.host.changed(result.id);
        this.host.notify('已定位到新建筑，按 4 可调整位置', 'ok');
      }
    };
  }

  get isOpen(): boolean { return this.panel.classList.contains('open'); }
  close(): void {
    window.clearTimeout(this.searchTimer);
    this.searchTimer = 0;
    this.stock = undefined;
    this.panel.classList.remove('open'); this.button.classList.remove('active'); this.benchId = '';
  }
  toggleBuild(): void {
    if (this.isOpen && !this.benchId) this.close();
    else this.show('');
  }
  openBench(id: string): void { this.show(id); }
  deployable(type: string): boolean {
    const def = this.bridge.ITEMS[type];
    return !!(def?.device || def?.container) && !def.global && !def.equipBackpack && !def.seedBag && (!def.portableFluid || !!def.portableDeployable);
  }

  private valid(): boolean {
    const bench = this.benchId && this.bridge.Game.node(this.benchId);
    if (this.host.visiting() || this.dim !== this.host.dim() || (this.benchId &&
        (!bench || !bench.deployed || bench.type !== 'bench' || bench.dim !== this.dim))) {
      this.close(); this.host.notify('仅可操作当前维度的己方设备', 'err'); return false;
    }
    return this.isOpen;
  }

  private show(id: string): void {
    const bench = !!id;
    this.dim = this.host.dim(); this.benchId = id;
    const key = bench ? 'gt3d-bench' : 'gt3d-build';
    this.panel.className = key + ' open'; this.panel.id = key;
    if (!this.valid()) return;
    this.panel.style.cssText = '';
    this.host.front(this.panel);
    this.button.classList.toggle('active', !bench);
    this.panel.querySelector('strong')!.textContent = bench ? '工作台 · 手动合成' : '建造与部署';
    this.panel.querySelector('button')!.id = key + '-close';
    this.panel.querySelector<HTMLElement>('.gt3d-diag-tabs')!.style.display = bench ? 'none' : '';
    this.panel.querySelectorAll<HTMLButtonElement>('[data-gt3d-btab]').forEach(b => b.classList.toggle('active', this.tab === b.dataset.gt3dBtab));
    this.body.id = key + '-body'; this.query.id = key + '-search'; this.query.value = '';
    this.ready.id = key + '-only-ready'; this.ready.checked = false;
    this.ready.parentElement!.style.display = !bench && this.tab === 'deploy' ? 'none' : '';
    this.category.style.display = bench ? '' : 'none';
    if (bench) {
      this.recipes ??= (this.bridge.RECIPES ?? Object.values(this.bridge.RECIPE_BY_ID ?? {})).filter(r =>
        r.out && !r.blocked && !r.castingOnly && !r.buildingOnly && isManualCraftRecipe(this.bridge, r));
      const cats = new Set(this.recipes.map(r => this.group(r)));
      this.category.replaceChildren(new Option('全部分类', ''), ...Array.from(cats, c => new Option(c, c)));
    }
    this.resetList();
  }
  private group(r: GtIdleRecipe): string { return String(r.cat || this.bridge.ITEMS[r.out]?.group || '其他'); }
  private resetList(): void {
    window.clearTimeout(this.searchTimer);
    this.searchTimer = 0;
    this.page = 0; this.render(); this.body.scrollTop = 0;
  }
  refresh(now: number): void {
    if (this.isOpen && !this.searchTimer && now - this.lastRefresh >= 1000 && !this.body.matches(':active')) this.render(true);
  }
  private render(automatic = false): void {
    if (!this.valid()) return;
    this.lastRefresh = performance.now();
    const { Game, ITEMS, STRUCTURES } = this.bridge;
    const q = this.query.value.trim().toLowerCase();
    const label = (id: string) => ITEMS[id]?.name || id;
    const icon = (id: string) => this.bridge.itemImage?.(id) || '';
    const matches = (item: string, extra: string) => !q || extra.toLowerCase().includes(q) || matchesItemQuery(this.bridge, item, q);
    // 原版在库存、工具、维度和核验状态相同时返回同一份快照。
    const stock = Game.craftQuantityReader?.(this.dim, this.stock);
    if (automatic && this.benchId && stock && stock === this.stock) return;
    this.stock = this.benchId ? stock : undefined;
    const owned = (id: string) => stock?.owned(id) ?? Game.count?.(id, this.dim) ?? 0;
    const materials = (input: Record<string, number>) => Object.entries(input).map(([id, need]) => {
      const have = owned(id);
      return `<span class="gt3d-ing-chip ${have >= need ? 'ok' : 'lack'}" data-gt3d-item="${esc(id)}">${icon(id)}${esc(label(id))} ${have}/${need}</span>`;
    }).join('');
    const rows: { ready: boolean; html: () => string }[] = [];
    const card = (item: string, title: string, note: string, buttons: string, ingredients = '') => `
      <div class="gt3d-build-card">
        <div class="gt3d-build-card-top">
          <span data-gt3d-item="${esc(item)}">${icon(item)}</span>
          <div class="gt3d-build-card-meta"><div class="gt3d-build-card-name">${esc(title)}</div>
            <div class="gt3d-build-card-sub">${esc(note)}</div></div>
          <div class="gt3d-build-card-acts">${buttons}</div>
        </div>
        ${ingredients ? `<div class="gt3d-build-ings">${ingredients}</div>` : ''}
      </div>`;
    if (this.benchId) {
      const strict = (Game.state.settings as {strict?: boolean} | undefined)?.strict;
      const category = this.category.value;
      const key = JSON.stringify([q, category, !!strict]);
      if (this.filtered?.key !== key) {
        const recipes = (this.recipes ?? []).filter(r => (!strict || r.audited) &&
          (!category || this.group(r) === category) && matches(r.out, r.id));
        this.filtered = { key, recipes };
      }
      // craftMax 会反复扫描所有容器并模拟批量消耗。用一次库存快照预筛，
      // 只在生成当页卡片时询问最大批数，不对整个目录调用 craftMax。
      const candidates: GtIdleRecipe[] = [];
      const missing: GtIdleRecipe[] = [];
      for (const r of this.filtered.recipes) {
        let input = this.inputs.get(r);
        if (!input) { input = Object.entries(recipeInputsMap(r, true)); this.inputs.set(r, input); }
        const enough = !stock || Game.state.mode === 'sandbox' || input.every(([id, need]) => stock.owned(id) >= need);
        if (enough) candidates.push(r);
        else if (!this.ready.checked) missing.push(r);
      }
      const first = this.page * PAGE;
      const last = first + PAGE;
      const available = this.ready.checked;
      const maxima = new Map<GtIdleRecipe, number>();
      if (available) {
        // 仅看可用：逐页找够下一页的第一个匹配项就停止；工具、容量仍由原版判断。
        for (const r of candidates) {
          const max = Game.craftMax?.(r.id, this.dim) || 0;
          if (max) maxima.set(r, max);
          if (maxima.size > last) break;
        }
      }
      const ordered = available ? [...maxima.keys()] : candidates.concat(missing);
      const start = Math.min(first, Math.max(0, Math.floor((ordered.length - 1) / PAGE) * PAGE));
      for (const r of ordered.slice(start, start + PAGE)) {
        rows.push({ ready: true, html: () => {
          const max = Math.min(999, maxima.get(r) ?? Game.craftMax?.(r.id, this.dim) ?? 0);
          const output = recipeOutputsMap(r)[r.out] || r.n || 1;
          const batches = [1, ...(max >= 10 ? [10] : []), ...(max > 1 && max !== 10 ? [max] : [])];
          const buttons = batches.map(n => `<button type="button" class="gt3d-btn" data-recipe="${esc(r.id)}" data-batches="${n}" ${max ? '' : 'disabled'}>${n === max && n !== 1 && n !== 10 ? '全部' : '×' + n}</button>`).join('');
          const tools = Object.entries(recipeToolsMap(r)).map(([t, n]) => `${this.bridge.Catalog?.toolLabel?.(t) || t} ×${n}`).join('、');
          const why = max ? `可做 ${max} 批` : Game.craftError?.(r, 1, this.dim) || '暂不可做';
          return card(r.out, `${label(r.out)} ×${output}`, `持有 ${owned(r.out)} · ${why}${tools ? ' · ' + tools : ''}`, buttons, materials(recipeInputsMap(r, true)));
        }});
      }
      this.page = start / PAGE;
      this.display(rows, ordered.length, available && ordered.length > last);
      return;
    } else if (this.tab === 'deploy') {
      for (const e of Game.deployables?.(this.dim) ?? []) {
        if (!this.deployable(e.type) || !matches(e.type, `${e.id} ${e.label || ''}`)) continue;
        const source = !e.storage || e.storage === 'inventory' ? '随身背包' : `容器 ${e.storage}`;
        rows.push({ ready: true, html: () => card(e.type, e.label || label(e.type), `${source} · ${e.id}`,
          `<button type="button" class="gt3d-btn active" data-deploy="${esc(e.id)}">摆放</button>`) });
      }
    } else {
      for (const s of STRUCTURES ?? []) {
        if (!s.out || s.blocked || s.retiredStructure || !matches(s.out, `${s.id} ${s.name || ''}`)) continue;
        const max = Game.buildMax?.(s.id) || 0;
        if (!max && this.ready.checked) continue;
        rows.push({ ready: max > 0, html: () => card(s.out!, s.name || label(s.out!),
          `${max ? '可建 ' + max : '暂不可建'} · ${s.note || s.id}`,
          `<button type="button" class="gt3d-btn" data-build="${esc(s.id)}" ${max ? '' : 'disabled'}>建造</button>`,
          materials(Game.structureInputs?.(s.id) ?? s.input ?? {})) });
      }
    }
    rows.sort((a,b) => Number(b.ready) - Number(a.ready));
    this.page = Math.min(this.page, Math.max(0, Math.ceil(rows.length / PAGE) - 1));
    this.display(rows.slice(this.page * PAGE, (this.page + 1) * PAGE), rows.length);
  }

  private display(rows: { html: () => string }[], total: number, more = false): void {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    this.page = Math.min(pages - 1, this.page);
    const pager = pages < 2 ? '' : `<div class="gt3d-diag-tabs">
      <button type="button" class="gt3d-btn" data-page="-1" ${this.page ? '' : 'disabled'}>上一页</button>
      <span>${this.page + 1}/${more ? '…' : pages}</span>
      <button type="button" class="gt3d-btn" data-page="1" ${this.page + 1 < pages ? '' : 'disabled'}>下一页</button></div>`;
    const html = pager + (rows.map(row => row.html()).join('') ||
      (!this.benchId && this.tab === 'deploy' ? '没有匹配的待部署设备。可先通过合成清单制作工作台。' : '暂无匹配结果，试试其他关键词或取消筛选。'));
    if (html !== this.previous) { this.body.innerHTML = html; this.previous = html; }
  }
}
