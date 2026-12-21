import { FamilyPicker } from './family-picker';
import { familyOf, groupStructures, inactive, variantText } from './structure-family';
import { liveDeployEntity, type GtIdleLiveBridge } from './bridge';
import { TankPicker, previewHint, readyTank, tankChoices } from './tank-picker';
import { matchesItemQuery } from './transfer';

interface WorkshopHost {
  preview(id: string, options?: { gauges: number }): void;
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
  private readonly variants: FamilyPicker;
  private readonly picker: TankPicker;
  private readonly panel = document.createElement('aside');
  private readonly body: HTMLElement;
  private readonly query: HTMLInputElement;
  private readonly ready: HTMLInputElement;
  private tab: 'deploy' | 'multiblock' = 'deploy';
  private dim = '';
  private page = 0;
  private lastRefresh = 0;
  private previous = '';
  private searchTimer = 0;

  constructor(private bridge: GtIdleLiveBridge, stage: HTMLElement, private button: HTMLButtonElement, private host: WorkshopHost) {
    this.panel.id = this.panel.className = 'gt3d-build';
    this.panel.innerHTML = `
      <div class="gt3d-diag-head"><strong>建造与部署</strong><button type="button" id="gt3d-build-close" class="gt3d-btn" aria-label="关闭">×</button></div>
      <div class="gt3d-diag-tabs">
        <button type="button" class="gt3d-btn" data-gt3d-btab="deploy">待部署设备</button>
        <button type="button" class="gt3d-btn" data-gt3d-btab="multiblock">多方块建造</button>
      </div>
      <div class="gt3d-panel-toolbar">
        <input id="gt3d-build-search" type="search" class="gt3d-search" placeholder="名称 / 拼音 / ID" aria-label="搜索" />
        <label class="gt3d-chk-toggle"><input id="gt3d-build-only-ready" type="checkbox" />仅看可用</label>
      </div>
      <div id="gt3d-build-body" class="gt3d-diag-body"></div>`;
    stage.append(this.panel);
    this.variants = new FamilyPicker(bridge, stage, input => this.inventory().materials(input), id => {
      if (!this.valid()) return;
      this.close(); this.host.preview(id);
    });
    this.picker = new TankPicker(bridge, stage, input => this.inventory().materials(input), (id, options) => {
      if (!this.valid()) return;
      this.close(); this.host.preview(id, options);
    });
    this.body = this.panel.querySelector('.gt3d-diag-body')!;
    this.query = this.panel.querySelector('input[type=search]')!;
    this.ready = this.panel.querySelector('input[type=checkbox]')!;
    button.addEventListener('click', () => this.toggleBuild());
    this.panel.querySelector('button')!.addEventListener('click', () => this.close());
    this.panel.querySelector<HTMLElement>('.gt3d-diag-head')!.onpointerdown = e => {
      if (e.button === 0 && window.innerWidth > 820 && !(e.target as Element).closest('button')) this.host.drag(this.panel, e);
    };
    this.panel.onpointerdown = () => this.host.front(this.panel);
    this.panel.querySelectorAll<HTMLButtonElement>('[data-gt3d-btab]').forEach(btn => {
      btn.onclick = () => {
        this.tab = btn.dataset.gt3dBtab === 'deploy' ? 'deploy' : 'multiblock';
        this.show();
      };
    });
    this.query.oninput = () => {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.resetList(), 90);
    };
    this.ready.onchange = () => this.resetList();
    this.body.onclick = e => {
      const btn = (e.target as Element).closest('button');
      if (!btn || btn.disabled || !this.valid()) return;
      const { page, deploy, tank } = btn.dataset;
      if (btn.dataset.family) {
        const all = this.bridge.STRUCTURES ?? [];
        const initial = all.find(s => s.id === btn.dataset.family);
        const family = initial && familyOf(initial);
        if (initial && family) this.variants.open(all.filter(s => familyOf(s)?.key === family.key), initial);
        return;
      }
      if (tank) { this.openTankPicker(tank); return; }
      if (page) { this.page += Number(page); this.render(); this.body.scrollTop = 0; return; }
      if (btn.dataset.preview) {
        this.close(); this.host.preview(btn.dataset.preview); return;
      }
      if (deploy) {
        const result = liveDeployEntity(this.bridge, this.dim, deploy);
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
    this.picker.dialog.close();
    this.variants.dialog.close();
    this.panel.classList.remove('open'); this.button.classList.remove('active');
  }
  toggleBuild(): void {
    if (this.isOpen) this.close();
    else this.show();
  }
  public openTankPicker(id?: string): void {
    if (!this.isOpen || this.tab !== 'multiblock') {
      this.tab = 'multiblock'; this.show();
    }
    if (!this.isOpen || !this.valid()) return;
    const tanks = tankChoices(this.bridge);
    const requested = id ? tanks.filter(t => t.row.id === id || t.out === id) : tanks;
    if (!requested.length) { this.host.notify('未找到对应的蓄水器规格', 'err'); return; }
    const ready = readyTank(this.bridge.Game, requested, this.inventory().owned);
    this.picker.open(tanks, ready?.tank ?? requested[0], ready?.gauges ?? 0);
  }
  deployable(type: string): boolean {
    const def = this.bridge.ITEMS[type];
    return !!(def?.device || def?.container) && !def.global && !def.equipBackpack && !def.seedBag && (!def.portableFluid || !!def.portableDeployable);
  }

  private valid(): boolean {
    if (this.host.visiting() || this.dim !== this.host.dim()) {
      this.close(); this.host.notify('仅可操作当前维度的己方设备', 'err'); return false;
    }
    return this.isOpen;
  }

  private show(): void {
    this.dim = this.host.dim();
    this.panel.classList.add('open');
    if (!this.valid()) return;
    this.panel.style.cssText = '';
    this.host.front(this.panel);
    this.button.classList.add('active');
    this.panel.querySelectorAll<HTMLButtonElement>('[data-gt3d-btab]').forEach(b => b.classList.toggle('active', this.tab === b.dataset.gt3dBtab));
    this.query.value = '';
    this.ready.checked = false;
    this.ready.parentElement!.style.display = this.tab === 'deploy' ? 'none' : '';
    this.resetList();
  }
  private resetList(): void {
    window.clearTimeout(this.searchTimer);
    this.searchTimer = 0;
    this.page = 0; this.render(); this.body.scrollTop = 0;
  }
  refresh(now: number): void {
    if (this.isOpen && !this.searchTimer && now - this.lastRefresh >= 1000 && !this.body.matches(':active')) this.render();
  }
  private inventory() {
    const { Game, ITEMS } = this.bridge;
    const stock = Game.craftQuantityReader?.(this.dim);
    const owned = (id: string) => stock?.owned(id) ?? Game.count?.(id, this.dim) ?? 0;
    const sandbox = Game.state.mode === 'sandbox';
    const materials = (input: Record<string, number>) => Object.entries(input).map(([id, need]) => {
      const have = owned(id);
      const lack = !sandbox && have < need;
      const quantity = sandbox ? `×${need}` : `${have}/${need}${lack ? `（缺 ${need - have}）` : ''}`;
      return `<span class="gt3d-ing-chip ${lack ? 'lack' : 'ok'}" data-gt3d-item="${esc(id)}">${this.bridge.itemImage?.(id) || ''}${esc(ITEMS[id]?.name || id)} ${quantity}</span>`;
    }).join('');
    return { owned, materials };
  }
  private render(): void {
    if (!this.valid()) return;
    this.lastRefresh = performance.now();
    if (this.variants.dialog.open) { this.variants.refresh(); return; }
    if (this.picker.dialog.open) { this.picker.refresh(); return; }
    const { Game, ITEMS, STRUCTURES } = this.bridge;
    const q = this.query.value.trim().toLowerCase();
    const label = (id: string) => ITEMS[id]?.name || id;
    const icon = (id: string) => this.bridge.itemImage?.(id) || '';
    const matches = (item: string, extra: string) => !q || extra.toLowerCase().includes(q) || matchesItemQuery(this.bridge, item, q);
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
    if (this.tab === 'deploy') {
      for (const e of Game.deployables?.(this.dim) ?? []) {
        if (!this.deployable(e.type) || !matches(e.type, `${e.id} ${e.label || ''}`)) continue;
        const source = !e.storage || e.storage === 'inventory' ? '随身背包' : `容器 ${e.storage}`;
        rows.push({ ready: true, html: () => card(e.type, e.label || label(e.type), `${source} · ${e.id}`,
          `<button type="button" class="gt3d-btn active" data-deploy="${esc(e.id)}">摆放</button>`) });
      }
    } else {
      const { owned, materials } = this.inventory();
      const tanks = tankChoices(this.bridge);
      const hits = tanks.filter(t => matches(t.out, `RC 蓄水器 储罐 ${t.row.id} ${t.row.name || ''} ${t.material} ${t.width}x${t.width}x${t.height}`));
      if (hits.length) {
        const ready = readyTank(Game, hits, owned);
        const choice = ready?.tank ?? hits[0];
        if (ready || !this.ready.checked) rows.push({ ready: !!ready, html: () => card(choice.out, 'RC 蓄水器',
          `${ready ? '有可建规格' : '暂不可建'} · ${new Set(tanks.map(t => t.material)).size} 种材质 · ${tanks.length} 种规格`,
          `<button type="button" class="gt3d-btn" data-tank="${esc(choice.row.id)}">选择规格</button>`) });
      }
      const candidates = (STRUCTURES ?? []).filter(s => s.out && !ITEMS[s.out]?.rcTank);
      const groups = groupStructures(candidates, s => matches(s.out!, variantText(s)) ||
        q.split(/\s+/).every(term => variantText(s).toLowerCase().includes(term)));
      for (const group of groups) {
        const ready = group.hits.find(s => !inactive(s) && (Game.buildMax?.(s.id) ?? 0) > 0);
        if (!ready && this.ready.checked) continue;
        const s = ready ?? group.hits.find(row => !inactive(row)) ?? group.hits[0];
        if (group.family) {
          const count = group.rows.filter(row => !inactive(row)).length;
          const detail = q ? (s.name ?? s.id) : `${group.family.axes.join(' / ')} · ${count} 种现行规格`;
          const state = inactive(s) ? '已停用 · 仅供预览' : ready ? '有可建规格' : '暂不可建';
          rows.push({ ready: !!ready, html: () => card(s.out!, group.family!.title, `${state} · ${detail}`,
            `<button type="button" class="gt3d-btn" data-family="${esc(s.id)}">选择规格</button>`) });
          continue;
        }
        const max = ready ? Game.buildMax?.(s.id) ?? 0 : 0;
        const status = inactive(s) ? '已停用 · 仅供预览' : max ? `可建 ${max}` : '暂不可建';
        rows.push({ ready: max > 0, html: () => card(s.out!, s.name || label(s.out!),
          `${status} · ${s.note || s.id}`,
          `<button type="button" class="gt3d-btn" data-preview="${esc(s.id)}">预览/选址</button>`,
          materials((inactive(s) ? undefined : Game.structureInputs?.(s.id)) ?? s.input ?? {})) });
      }
    }
    rows.sort((a,b) => Number(b.ready) - Number(a.ready));
    this.page = Math.min(this.page, Math.max(0, Math.ceil(rows.length / PAGE) - 1));
    this.display(rows.slice(this.page * PAGE, (this.page + 1) * PAGE), rows.length);
  }

  private display(rows: { html: () => string }[], total: number): void {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const pager = pages < 2 ? '' : `<div class="gt3d-diag-tabs">
      <button type="button" class="gt3d-btn" data-page="-1" ${this.page ? '' : 'disabled'}>上一页</button>
      <span>${this.page + 1}/${pages}</span>
      <button type="button" class="gt3d-btn" data-page="1" ${this.page + 1 < pages ? '' : 'disabled'}>下一页</button></div>`;
    const hint = this.tab === 'multiblock' ? `<div class="gt3d-build-card-sub">${previewHint}</div>` : '';
    const html = pager + hint + (rows.map(row => row.html()).join('') ||
      (this.tab === 'deploy' ? '没有匹配的待部署设备。可先打开「合成」制作工作台。' : '暂无匹配结果，试试其他关键词或取消筛选。'));
    if (html !== this.previous) { this.body.innerHTML = html; this.previous = html; }
  }
}
