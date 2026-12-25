import { ensureBookmarks } from './bookmarks';
import { CraftAtlas } from './craft-atlas';
import { focusBoard2D, liveCraftRecipe, type GtIdleLiveBridge, type GtIdleRecipe } from '../gtidle/bridge';
import {
  findDeployedMachinesForRecipe,
  getBookmarkedRecipeIds,
  getCandidateRecipes,
  isManualCraftRecipe,
  readDeviceFluids,
  recipeInputsMap,
  recipeOutputsMap,
  solveCraftingChecklist,
  type ChecklistStep,
  type CraftingPlanSpec,
  type MaterialSummaryRow,
  type SolvedChecklist,
} from './checklist-engine';
import { formatCount } from '../gtidle/format';

const SIZE_KEY = 'gtidle.craft.atlasSize.v1';
const STORAGE_KEY = 'gtidle3d.checklists.v1';

interface PersistedChecklistStore {
  activeId: string;
  plans: CraftingPlanSpec[];
}

function makeDefaultPlan(name = '默认清单'): CraftingPlanSpec {
  return {
    id: 'pl_' + Math.random().toString(36).slice(2, 8),
    name,
    targets: [],
    recipeOverrides: {},
    stopItems: [],
    checkedSteps: [],
    deductStock: true,
  };
}

function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 全局可用的 AE2 风格手工合成 Checklist 悬浮窗（实时同步库存） */
export class CraftingChecklistUI {
  private store: PersistedChecklistStore;
  private atlas: CraftAtlas;
  private view: 'atlas' | 'plan' = 'atlas';
  private feedbackTimer = 0;
  private rootEl: HTMLElement;
  private bodyEl: HTMLElement;
  private planSelectEl: HTMLSelectElement;
  private deductBtnEl: HTMLButtonElement;
  private miniBtnEl: HTMLButtonElement;
  private addSearchEl: HTMLInputElement;
  private addQtyEl: HTMLInputElement;
  private addDropEl: HTMLElement;
  private pickerOverlayEl: HTMLElement;
  private size = { width: 960, height: 670 };
  private refreshTimer = 0;
  private injectObserver: MutationObserver | null = null;
  private lastRenderSig = '';
  private lastSolved: SolvedChecklist | null = null;
  private expandedStepFeeds = new Set<string>();
  private showOkMats = false;

  open = false;
  mini = false;

  constructor(private bridge: GtIdleLiveBridge, private visiting: () => boolean) {
    ensureBookmarks(bridge.Game.state);
    this.store = this.loadStore();
    this.rootEl = document.createElement('section');
    this.rootEl.className = 'gt3d-chk';
    this.rootEl.id = 'gt3d-checklist';
    this.rootEl.innerHTML = this.buildShellHtml();
    document.body.appendChild(this.rootEl);

    this.bodyEl = this.rootEl.querySelector('#gt3d-chk-body')!;
    this.planSelectEl = this.rootEl.querySelector('#gt3d-chk-plan-sel')!;
    this.deductBtnEl = this.rootEl.querySelector('#gt3d-chk-deduct')!;
    this.miniBtnEl = this.rootEl.querySelector('#gt3d-chk-mini')!;
    this.addSearchEl = this.rootEl.querySelector('#gt3d-chk-search')!;
    this.addQtyEl = this.rootEl.querySelector('#gt3d-chk-qty')!;
    this.addDropEl = this.rootEl.querySelector('#gt3d-chk-drop')!;
    this.pickerOverlayEl = this.rootEl.querySelector('#gt3d-chk-picker')!;

    this.atlas = new CraftAtlas(this.rootEl.querySelector('.gt3d-atlas')!, bridge, {
      dim: () => this.currentDim(),
      add: (id, n, recipe) => this.addTarget(id, n, recipe),
      make: (rid, n) => this.executeCraftStep(rid, n),
      machine: (rid, action, n) => this.openMachineChooser(rid, action, n),
    });
    try {
      const size = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null');
      if (size && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0) {
        this.setSize(size.width, size.height);
      }
    } catch {}
    this.bindEvents();
    this.syncPlanSelector();
    this.install2DRecipeButtons();
    this.install2DMachineDialogEnhancer();
  }

  private buildShellHtml(): string {
    return `
      <div class="gt3d-chk-head" id="gt3d-chk-head">
        <strong>合成中心</strong>
        <button class="gt3d-btn" data-view="atlas">配方</button>
        <button class="gt3d-btn" data-view="plan">清单 <span id="gt3d-target-count"></span></button>
        <span class="gt3d-feedback" role="status"></span>
        <button type="button" class="gt3d-btn" id="gt3d-chk-mini" title="切换迷你模式">迷你</button>
        <button type="button" class="gt3d-btn" id="gt3d-chk-close">×</button>
      </div>
      <div class="gt3d-atlas"></div>
      <button class="ca-resize" type="button" aria-label="调整窗口大小，方向键缩放" title="拖动或按方向键调整大小"></button>
      <div class="gt3d-plan-bar gt3d-chk-hide-mini">
        <select class="gt3d-chk-sel" id="gt3d-chk-plan-sel" title="切换合成计划"></select>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-new" title="新建一份合成计划">+</button>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-ren" title="重命名当前计划">改名</button>
        <button type="button" class="gt3d-btn danger gt3d-chk-hide-mini" id="gt3d-chk-del" title="删除当前计划">删</button>
        <span style="flex:1"></span>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-deduct" title="开关是否扣除当前维度已有库存（关闭可查看完整总原料表）">扣库存</button>
      </div>
      <div class="gt3d-chk-add" id="gt3d-chk-add">
        <div class="gt3d-chk-search-box">
          <input type="search" class="gt3d-search" id="gt3d-chk-search" placeholder="添加目标：搜物品 / 机器名 / 拼音首字母…" autocomplete="off" />
          <div class="gt3d-chk-drop" id="gt3d-chk-drop"></div>
        </div>
        <input type="number" class="gt3d-num-input" id="gt3d-chk-qty" min="1" max="99999" value="1" title="目标数量" style="width:58px" />
      </div>
      <div class="gt3d-chk-body" id="gt3d-chk-body"></div>
      <div class="gt3d-chk-picker" id="gt3d-chk-picker"></div>
    `;
  }

  private loadStore(): PersistedChecklistStore {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedChecklistStore;
        if (parsed && Array.isArray(parsed.plans) && parsed.plans.length > 0) {
          for (const p of parsed.plans) {
            p.targets ??= [];
            p.recipeOverrides ??= {};
            p.stopItems ??= [];
            p.checkedSteps ??= [];
            if (typeof p.deductStock !== 'boolean') p.deductStock = true;
          }
          const activeOk = parsed.plans.some(p => p.id === parsed.activeId);
          return { activeId: activeOk ? parsed.activeId : parsed.plans[0].id, plans: parsed.plans };
        }
      }
    } catch {}
    const def = makeDefaultPlan('默认清单');
    return { activeId: def.id, plans: [def] };
  }

  private saveStore(): void {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.store)); } catch {}
  }

  get activePlan(): CraftingPlanSpec {
    return this.store.plans.find(p => p.id === this.store.activeId) ?? this.store.plans[0];
  }

  private currentDim(): string {
    return this.bridge.ui?.dim || 'overworld';
  }

  private itemLabel(id: string): string {
    return this.bridge.ITEMS[id]?.name || id;
  }

  private itemIcon(id: string): string {
    return this.bridge.itemImage ? this.bridge.itemImage(id) : '';
  }

  lookup(itemId: string, uses: boolean): void {
    this.setView('atlas');
    this.refresh(true);
    this.atlas.lookup(itemId, uses);
  }

  private setView(view: 'atlas' | 'plan', mini = this.mini): void {
    this.view = view;
    this.mini = mini;
    this.rootEl.classList.toggle('mini', mini);
    this.miniBtnEl.textContent = mini ? '展开' : '迷你';
    this.rootEl.dataset.view = view;
    this.rootEl.querySelectorAll<HTMLElement>('button[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    this.pickerOverlayEl.classList.remove('open');
    this.addDropEl.classList.remove('open');
    this.clampPosition();
  }

  private clampPosition() {
    const el = this.rootEl;
    if (!this.open || !el.style.left || matchMedia('(max-width: 820px)').matches) return;
    this.position(el.offsetLeft, el.offsetTop);
  }

  private position(x: number, y: number) {
    const el = this.rootEl;
    el.style.right = 'auto';
    el.style.left = `${Math.max(6, Math.min(x, innerWidth - el.offsetWidth - 6))}px`;
    el.style.top = `${Math.max(6, Math.min(y, innerHeight - el.offsetHeight - 6))}px`;
  }

  private setSize(width: number, height: number) {
    this.size = { width: Math.max(760, Math.round(width)), height: Math.max(420, Math.round(height)) };
    this.rootEl.style.setProperty('--atlas-width', this.size.width + 'px');
    this.rootEl.style.setProperty('--atlas-height', this.size.height + 'px');
  }

  private bindWindowControls(head: HTMLElement) {
    const el = this.rootEl;
    const grip = el.querySelector<HTMLButtonElement>('.ca-resize')!;
    const save = () => {
      try { localStorage.setItem(SIZE_KEY, JSON.stringify(this.size)); } catch {}
    };
    // CSS 约束恢复尺寸，小视口不会覆盖上一次在大屏上保存的偏好。
    const resize = (width: number, height: number, x: number, y: number) => {
      this.setSize(Math.min(width, innerWidth - 24), Math.min(height, innerHeight - 24));
      this.position(x, y);
    };
    for (const target of [head, grip]) {
      target.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0 || matchMedia('(max-width: 820px)').matches) return;
        if (target === head && (e.target as Element).closest('button,select,input')) return;
        const rect = el.getBoundingClientRect();
        target.setPointerCapture(e.pointerId);
        target.onpointermove = move => {
          if (move.pointerId !== e.pointerId) return;
          const dx = move.clientX - e.clientX, dy = move.clientY - e.clientY;
          if (target === grip) resize(rect.width + dx, rect.height + dy, rect.left, rect.top);
          else this.position(rect.left + dx, rect.top + dy);
        };
        target.onlostpointercapture = lost => {
          if (lost.pointerId !== e.pointerId) return;
          target.onpointermove = null;
          if (target === grip) save();
        };
        e.preventDefault();
      };
    }
    grip.onkeydown = e => {
      const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
      const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
      if (!dx && !dy) return;
      e.preventDefault();
      e.stopPropagation();
      resize(el.offsetWidth + dx * 20, el.offsetHeight + dy * 20, el.offsetLeft, el.offsetTop);
      save();
    };
    window.addEventListener('resize', () => this.clampPosition());
    new ResizeObserver(() => this.clampPosition()).observe(el);
  }

  private feedback(message: string, ok: boolean): void {
    const el = this.rootEl.querySelector<HTMLElement>('.gt3d-feedback')!;
    el.textContent = el.title = message;
    el.classList.toggle('ca-lack', !ok);
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => { el.textContent = el.title = ''; }, 3500);
    this.bridge.notify?.(message);
  }

  toggle(force?: boolean): void {
    this.open = force !== undefined ? force : !this.open;
    this.rootEl.classList.toggle('open', this.open);
    if (this.open) {
      this.setView(this.view, this.mini);
      this.refresh(true);
      if (!this.open) return;
      if (!this.refreshTimer) {
        this.refreshTimer = window.setInterval(() => {
          if (this.open) this.refresh(false);
        }, 500);
      }
    } else {
      this.pickerOverlayEl.classList.remove('open');
      this.addDropEl.classList.remove('open');
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer);
        this.refreshTimer = 0;
      }
    }
  }

  /** 添加目标到当前计划（可由搜索框、2D 配方卡「+清单」按钮调用） */
  addTarget(itemId: string, qty = 1, recipeId?: string): void {
    const normId = this.bridge.Catalog?.itemId ? this.bridge.Catalog.itemId(itemId) : itemId;
    if (!this.bridge.ITEMS[normId]) return;
    const count = Math.max(1, Math.floor(qty) || 1);
    const plan = this.activePlan;
    const existing = plan.targets.find(t => t.itemId === normId);
    if (existing) {
      existing.qty += count;
      if (recipeId) existing.recipeId = recipeId;
    } else {
      plan.targets.push({ itemId: normId, qty: count, ...(recipeId ? { recipeId } : {}) });
    }
    if (recipeId) {
      plan.recipeOverrides[normId] = recipeId;
    }
    // 若目标曾被标记为底层停展，移除停展以便展开工序
    plan.stopItems = plan.stopItems.filter(x => x !== normId);
    this.saveStore();
    this.setView('plan');
    if (!this.open) this.toggle(true);
    else this.refresh(true);
    this.feedback(`已加入合成清单：${this.itemLabel(normId)} × ${count}`, true);
  }

  private bindEvents(): void {
    const head = this.rootEl.querySelector('#gt3d-chk-head') as HTMLElement;
    this.bindWindowControls(head);

    this.rootEl.querySelector('#gt3d-chk-close')!.addEventListener('click', () => this.toggle(false));
    head.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach(button => {
      button.onclick = () => { this.setView(button.dataset.view === 'plan' ? 'plan' : 'atlas'); this.refresh(true); };
    });
    this.miniBtnEl.onclick = () => { this.setView(this.view, !this.mini); this.refresh(true); };
    this.deductBtnEl.addEventListener('click', () => {
      this.activePlan.deductStock = !this.activePlan.deductStock;
      this.saveStore();
      this.refresh(true);
    });
    this.planSelectEl.addEventListener('change', () => {
      this.store.activeId = this.planSelectEl.value;
      this.saveStore();
      this.refresh(true);
    });
    this.rootEl.querySelector('#gt3d-chk-new')!.addEventListener('click', () => {
      const name = window.prompt('新合成计划名称：', `计划 ${this.store.plans.length + 1}`);
      if (!name || !name.trim()) return;
      const p = makeDefaultPlan(name.trim().slice(0, 32));
      this.store.plans.push(p);
      this.store.activeId = p.id;
      this.saveStore();
      this.syncPlanSelector();
      this.refresh(true);
    });
    this.rootEl.querySelector('#gt3d-chk-ren')!.addEventListener('click', () => {
      const cur = this.activePlan;
      const name = window.prompt('重命名当前合成计划：', cur.name);
      if (!name || !name.trim()) return;
      cur.name = name.trim().slice(0, 32);
      this.saveStore();
      this.syncPlanSelector();
    });
    this.rootEl.querySelector('#gt3d-chk-del')!.addEventListener('click', () => {
      if (this.store.plans.length <= 1) {
        this.activePlan.targets = [];
        this.activePlan.recipeOverrides = {};
        this.activePlan.stopItems = [];
        this.activePlan.checkedSteps = [];
        this.saveStore();
        this.refresh(true);
        this.bridge.notify?.('已清空当前合成清单');
        return;
      }
      const idx = this.store.plans.findIndex(p => p.id === this.store.activeId);
      this.store.plans.splice(idx, 1);
      this.store.activeId = this.store.plans[Math.max(0, idx - 1)].id;
      this.saveStore();
      this.syncPlanSelector();
      this.refresh(true);
      this.bridge.notify?.('已删除该合成计划');
    });

    // 搜索物品加入目标（复用 GTIdle 原生 Catalog.search 拼音/标签/中英文索引）
    this.addSearchEl.addEventListener('input', () => this.renderAddDropdown());
    this.addSearchEl.addEventListener('focus', () => { if (this.addSearchEl.value.trim()) this.renderAddDropdown(); });
    this.addSearchEl.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { this.addDropEl.classList.remove('open'); }
      else if (e.key === 'Enter') {
        const first = this.addDropEl.querySelector<HTMLElement>('[data-add-item]');
        if (first) { e.preventDefault(); first.click(); }
      }
    });
    this.addQtyEl.addEventListener('keydown', e => e.stopPropagation());
    document.addEventListener('pointerdown', e => {
      if (!(e.target as HTMLElement | null)?.closest('#gt3d-chk-add')) {
        this.addDropEl.classList.remove('open');
      }
    });

    // 事件委托处理 Checklist 内部交互（防 500ms 刷新丢失监听）
    // 原版在 document 上更新收藏和存档，事件冒泡到 window 时状态已提交。
    window.addEventListener('click', e => {
      if (this.open && e.target instanceof Element && e.target.closest('[data-bookmark-item],[data-bookmark-recipe]')) {
        this.refresh(true);
      }
    });
    this.bodyEl.addEventListener('click', e => this.handleBodyClick(e));
    this.bodyEl.addEventListener('change', e => this.handleBodyChange(e));
    this.pickerOverlayEl.addEventListener('click', e => this.handlePickerClick(e));
  }

  private syncPlanSelector(): void {
    this.planSelectEl.innerHTML = this.store.plans
      .map(p => `<option value="${esc(p.id)}" ${p.id === this.store.activeId ? 'selected' : ''}>${esc(p.name)} (${p.targets.length})</option>`)
      .join('');
  }

  private renderAddDropdown(): void {
    const q = this.addSearchEl.value.trim();
    if (!q) { this.addDropEl.classList.remove('open'); return; }
    let ids: string[] = [];
    if (this.bridge.Catalog?.search) {
      ids = this.bridge.Catalog.search(q).slice(0, 18);
    } else {
      const low = q.toLowerCase();
      ids = Object.entries(this.bridge.ITEMS)
        .filter(([id, def]) => id.toLowerCase().includes(low) || (def.name || '').toLowerCase().includes(low))
        .slice(0, 18)
        .map(([id]) => id);
    }
    this.addDropEl.innerHTML = ids.length
      ? ids.map(id => {
          const cands = getCandidateRecipes(this.bridge, id).length;
          return `<button type="button" class="gt3d-chk-drop-row" data-add-item="${esc(id)}" data-gt3d-item="${esc(id)}" data-recipe-item="${esc(id)}">
            ${this.itemIcon(id)}
            <span class="nm">${esc(this.itemLabel(id))}</span>
            <span class="sub">${cands ? `${cands} 配方` : '原料'}</span>
          </button>`;
        }).join('')
      : '<div class="gt3d-hint" style="margin:6px">无匹配物品</div>';
    this.addDropEl.querySelectorAll<HTMLElement>('[data-add-item]').forEach(btn => {
      btn.addEventListener('click', () => {
        const qty = Math.max(1, Math.floor(Number(this.addQtyEl.value) || 1));
        this.addTarget(btn.dataset.addItem!, qty);
        this.addSearchEl.value = '';
        this.addDropEl.classList.remove('open');
        this.syncPlanSelector();
      });
    });
    this.addDropEl.classList.add('open');
  }

  /** 在原版 2D「制造-配方」页的每张配方卡片上无侵入注入「+ 清单」快捷按钮 */
  private install2DRecipeButtons(): void {
    const decorate = () => {
      const cards = document.querySelectorAll<HTMLElement>('#catalog-recipes [data-recipe]');
      cards.forEach(card => {
        if (card.querySelector('.gt3d-add-chk-btn')) return;
        const rid = card.dataset.recipe;
        if (!rid) return;
        const head = card.querySelector('.recipe-head');
        if (!head) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gt3d-add-chk-btn';
        btn.textContent = '+ 清单';
        btn.title = '将该配方产物加入全局 AE2 合成清单（使用此配方展开）';
        btn.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          const r = this.bridge.RECIPE_BY_ID?.[rid];
          if (!r) return;
          const qtyInput = document.getElementById('qty-' + rid) as HTMLInputElement | null;
          const batches = Math.max(1, Math.floor(Number(qtyInput?.value) || 1));
          this.addTarget(r.out, batches * (r.n || 1), rid);
          this.syncPlanSelector();
        });
        head.appendChild(btn);
      });
    };
    decorate();
    const app = document.getElementById('app') || document.body;
    this.injectObserver = new MutationObserver(() => decorate());
    this.injectObserver.observe(app, { childList: true, subtree: true });
  }

  /** 增强原版 2D「选择加工设备」弹窗：在每台候选机器下方自动补齐自定义名、电路号与内部流体储量 */
  private install2DMachineDialogEnhancer(): void {
    const decorateDialog = () => {
      const box = document.getElementById('catalog-machine-targets');
      if (!box) return;
      box.querySelectorAll<HTMLElement>('[data-catalog-machine]').forEach(btn => {
        if (btn.querySelector('.gt3d-mach-fluids')) return;
        const id = btn.dataset.catalogMachine;
        if (!id) return;
        const raw = this.bridge.Game.node(id) as { label?: string; config?: { circuit?: number | null }; buffer?: Record<string, number>; fluids?: Record<string, number> } | null;
        if (!raw) return;
        const fluids = readDeviceFluids(this.bridge, raw);
        const parts: string[] = [];
        if (raw.label?.trim()) parts.push(`名称: ${raw.label.trim()}`);
        if (raw.config?.circuit !== undefined && raw.config?.circuit !== null) parts.push(`电路 ${raw.config.circuit}`);
        if (fluids.length) {
          parts.push('流体: ' + fluids.slice(0, 3).map(f => `${this.itemLabel(f.fluidId)} ${formatCount(Math.round(f.n))} mB`).join(' · '));
        } else {
          parts.push('无流体');
        }
        const info = document.createElement('small');
        info.className = 'gt3d-mach-fluids';
        info.textContent = parts.join(' · ');
        const span = btn.querySelector('span');
        (span || btn).appendChild(info);
      });
    };
    const dlg = document.getElementById('dialog') || document.body;
    const obs = new MutationObserver(() => decorateDialog());
    obs.observe(dlg, { childList: true, subtree: true });
  }

  refresh(force: boolean): void {
    const plan = this.activePlan;
    this.rootEl.querySelector('#gt3d-target-count')!.textContent = String(plan.targets.length);
    if (this.view === 'atlas') { this.atlas.refresh(force); return; }
    const dim = this.currentDim();
    this.deductBtnEl.classList.toggle('active', plan.deductStock);
    this.deductBtnEl.textContent = plan.deductStock ? '扣库存：开' : '扣库存：关';
    if (force) this.syncPlanSelector();

    const solved = solveCraftingChecklist(this.bridge, plan, dim);
    this.lastSolved = solved;

    const sig = JSON.stringify([
      this.mini, this.showOkMats, dim, getBookmarkedRecipeIds(this.bridge), plan.id, plan.deductStock, [...this.expandedStepFeeds],
      solved.targets.map(t => [t.itemId, t.targetQty, t.owned]),
      solved.materials.map(m => [m.itemId, m.needed, m.owned, m.missing, m.stopped]),
      solved.steps.map(s => [s.recipeId, s.batches, s.status, s.craftableBatches, s.ownedOutput, s.deployedMachineIds.length]),
    ]);
    if (!force && (sig === this.lastRenderSig || this.bodyEl.matches(':active') || this.bodyEl.querySelector('input[type=number]:focus'))) return;
    this.lastRenderSig = sig;

    if (plan.targets.length === 0) {
      this.bodyEl.innerHTML = `<div class="gt3d-chk-empty">
        <p>还没有合成目标</p>
        <button class="gt3d-btn active" data-browse>从配方选择目标 →</button>
        <p class="gt3d-hint">默认优先按你的 <b>原版收藏配方（${getBookmarkedRecipeIds(this.bridge).length} 条）</b> 自动展开整棵合成树。</p>
      </div>`;
      return;
    }

    if (this.mini) {
      this.bodyEl.innerHTML = this.renderMiniHtml(solved);
      return;
    }

    const targetsHtml = solved.targets.map(t => {
      const unit = this.bridge.ITEMS[t.itemId]?.fluid ? ' mB' : '';
      return `<div class="gt3d-chk-target ${t.done ? 'done' : ''}" data-gt3d-item="${esc(t.itemId)}" data-recipe-item="${esc(t.itemId)}">
        ${this.itemIcon(t.itemId)}
        <button class="nm ca-link" data-lookup="${esc(t.itemId)}" title="${esc(this.itemLabel(t.itemId))}">${esc(this.itemLabel(t.itemId))}</button>
        <span class="own">已有 ${formatCount(t.owned)}${unit}</span>
        <input type="number" class="gt3d-num-input" data-tqty="${esc(t.itemId)}" min="1" max="999999" value="${t.targetQty}" style="width:58px" />
        ${t.recipeId ? `<button type="button" class="gt3d-btn" data-pick-rec="${esc(t.itemId)}" title="切换该目标所用配方" style="padding:1px 6px;font-size:10.5px">换配方</button>` : ''}
        <button type="button" class="gt3d-btn danger" data-trem="${esc(t.itemId)}" title="移除目标" style="padding:1px 6px;font-size:10.5px">×</button>
      </div>`;
    }).join('');

    const missMats = solved.materials.filter(m => m.missing > 0);
    const okMats = solved.materials.filter(m => m.missing <= 0);
    const visibleMats = (this.showOkMats || missMats.length === 0) ? solved.materials : missMats;
    const matsHtml = visibleMats.length
      ? `<div class="gt3d-chk-mat-grid">${visibleMats.map(m => this.renderMaterialChip(m)).join('')}</div>`
      : '<div class="gt3d-hint">目标已全部拥有，无需额外原料！</div>';

    const stepsHtml = solved.steps.length
      ? solved.steps.map(s => this.renderStepRow(s)).join('')
      : '<div class="gt3d-hint">当前库存已满足全部目标（关闭「扣库存」可查看完整理论步骤）。</div>';

    const bypHtml = solved.byproducts.length
      ? `<div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>副产物（${solved.byproducts.length}）</span></div>
          <div class="gt3d-chk-byp">${solved.byproducts.map(b => `<span class="gt3d-chk-byp-pill" data-gt3d-item="${esc(b.itemId)}" data-recipe-item="${esc(b.itemId)}">${this.itemIcon(b.itemId)}${esc(this.itemLabel(b.itemId))} × ${formatCount(b.qty)}${b.isFluid ? ' mB' : ''}</span>`).join('')}</div>
        </div>`
      : '';

    const readyCount = solved.counts.readyManualSteps;
    const finished = solved.targets.filter(t => t.done).length;
    this.bodyEl.innerHTML = `
      <div class="ca-progress">
        <div class="ca-row"><b>已达成 ${finished} / ${solved.targets.length} 个目标</b><span>${plan.deductStock ? `缺 ${missMats.length} 种原料 · ${readyCount} 步可合成` : '理论用量 · 仅可逐步合成'}</span></div>
        <progress max="${solved.targets.length}" value="${finished}"></progress>
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>目标（${solved.targets.length}）</span>
          <span class="gt3d-hint">持有 / 目标数量</span>
        </div>
        <div class="gt3d-chk-targets">${targetsHtml}</div>
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>原料总览（缺 ${missMats.length} · 已齐 ${okMats.length}）</span>
          ${missMats.length > 0 && okMats.length > 0
            ? `<button type="button" class="gt3d-mini-btn" data-toggle-ok-mats="1">${this.showOkMats ? '收起已备齐' : `展开已备齐 (${okMats.length})`}</button>`
            : '<span class="gt3d-hint" style="margin:0;font-size:10.5px">点原料查配方 · 展开拆解</span>'}
        </div>
        ${matsHtml}
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>合成顺序（${solved.steps.length}）</span>
          ${plan.deductStock && readyCount > 0 ? `<button type="button" class="gt3d-btn active" data-craft-all-ready="1" style="padding:2px 8px;font-size:11px">合成就绪步骤 (${readyCount})</button>` : ''}
        </div>
        <div class="gt3d-chk-steps">${stepsHtml}</div>
      </div>
      ${bypHtml}
    `;
  }

  private renderMiniHtml(solved: SolvedChecklist): string {
    const missing = solved.materials.filter(m => m.missing > 0).slice(0, 6);
    const nextSteps = solved.steps.filter(s => s.status !== 'done').slice(0, 5);
    return `
      <div class="gt3d-chk-mini-bar">
        <span>缺料 <b>${solved.counts.missingMaterials}</b></span>
        <span>工序 <b>${solved.counts.doneSteps}/${solved.counts.totalSteps}</b></span>
        ${this.activePlan.deductStock && solved.counts.readyManualSteps > 0 ? `<button type="button" class="gt3d-btn active" data-craft-all-ready="1" style="margin-left:auto;padding:1px 7px;font-size:11px">合成就绪 (${solved.counts.readyManualSteps})</button>` : ''}
      </div>
      ${missing.length ? `<div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>当前缺料</span></div>
        <div class="gt3d-chk-mat-grid compact">${missing.map(m => this.renderMaterialChip(m)).join('')}</div></div>` : ''}
      <div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>下一步工序</span></div>
        <div class="gt3d-chk-steps">${nextSteps.length ? nextSteps.map(s => this.renderStepRow(s)).join('') : '<div class="gt3d-hint" style="color:#7ee2a8">全部目标已完成！</div>'}</div>
      </div>
    `;
  }

  private renderMaterialChip(m: MaterialSummaryRow): string {
    const unit = m.isTool ? '耐久' : m.isFluid ? 'mB' : '';
    const label = m.isTool && m.toolKind && this.bridge.Catalog?.toolLabel
      ? this.bridge.Catalog.toolLabel(m.toolKind)
      : this.itemLabel(m.itemId);
    const stateCls = m.missing > 0 ? 'miss' : 'ok';
    const hasBox = m.stockNodeIds.length > 0;
    const machTag = m.machineOwned > 0 ? ` <span class="gt3d-mach-tag" title="其中 ${formatCount(m.machineOwned)}${unit} 位于本维度机器内部缓存">含机缓</span>` : '';
    return `<div class="gt3d-chk-mat ${stateCls}" data-gt3d-item="${esc(m.itemId)}" data-recipe-item="${esc(m.itemId)}">
      <div class="gt3d-chk-mat-top" data-lookup="${esc(m.itemId)}" title="${esc(label)}${m.machineOwned > 0 ? `（含机器缓存 ${formatCount(m.machineOwned)}${unit}）` : ''}${hasBox ? ` · 本维度 ${m.stockNodeIds.length} 处库存位置` : ''}">
        ${this.itemIcon(m.itemId)}
        <div class="gt3d-chk-mat-info">
          <div class="nm">${esc(label)}</div>
          <div class="qty">
            <b class="${stateCls}-txt">${formatCount(m.owned)}/${formatCount(m.needed)}${unit}</b>${machTag}
          </div>
        </div>
      </div>
      <div class="gt3d-chk-mat-acts">
        ${hasBox ? `<button type="button" class="gt3d-mini-btn" data-find-item="${esc(m.itemId)}" title="在地图中高亮本维度 ${m.stockNodeIds.length} 处含该原料的箱子">找(${m.stockNodeIds.length})</button>` : ''}
        ${!m.isTool && m.expandable ? `<button type="button" class="gt3d-mini-btn" data-pick-rec="${esc(m.itemId)}" title="${m.stopped ? '取消停展并选择配方继续拆解' : '选择配方展开该原料的下游工序'}">${m.stopped ? '重展' : `展开(${m.recipeCount})`}</button>` : ''}
      </div>
    </div>`;
  }

  private renderStepRow(s: ChecklistStep): string {
    const unit = this.bridge.ITEMS[s.itemId]?.fluid ? ' mB' : '';
    const statusBadge = s.status === 'done'
      ? '<span class="gt3d-step-st done">✓ 已完成</span>'
      : s.status === 'ready'
        ? `<span class="gt3d-step-st ready">可合成 (${s.craftableBatches}/${s.batches}批)</span>`
        : s.status === 'machine'
          ? '<span class="gt3d-step-st mach">机器加工</span>'
          : '<span class="gt3d-step-st wait">缺前置料</span>';
    const feedOpen = this.expandedStepFeeds.has(s.recipeId);
    const circuitPill = s.recipe.circuit !== undefined ? `<span class="gt3d-recipe-pill">电路 ${s.recipe.circuit}</span>` : '';
    const heatPill = s.recipe.heat ? `<span class="gt3d-recipe-pill">${s.recipe.heat}K</span>` : '';
    return `<div class="gt3d-chk-step st-${s.status}" data-step-rid="${esc(s.recipeId)}" data-gt3d-item="${esc(s.itemId)}" data-recipe-item="${esc(s.itemId)}">
      <div class="gt3d-chk-step-main">
        <input type="checkbox" data-step-check="${esc(s.recipeId)}" ${s.manualChecked ? 'checked' : ''} title="手动标记此步完成" />
        ${this.itemIcon(s.itemId)}
        <div class="gt3d-chk-step-info">
          <div class="top">
            <b class="nm">${esc(this.itemLabel(s.itemId))} × ${formatCount(s.outputQty)}${unit}</b>
            ${statusBadge}
          </div>
          <div class="sub">
            <span>${esc(s.machineLabel)} · ${s.batches} 批</span>
            ${circuitPill}${heatPill}
            <span>现有 ${formatCount(s.ownedOutput)}${unit}</span>
          </div>
        </div>
      </div>
      <div class="gt3d-chk-step-acts">
        ${s.isManual && s.canCraftNow
          ? `<button type="button" class="gt3d-mini-btn primary" data-craft-step="${esc(s.recipeId)}" data-craft-n="${s.craftableBatches}">合成 ×${s.craftableBatches}批</button>`
          : ''}
        ${!s.isManual && s.deployedMachineIds.length > 0
          ? `<button type="button" class="gt3d-mini-btn primary" data-loc-step="${esc(s.recipeId)}" title="定位到本维度可运行此配方的机器（共 ${s.deployedMachineIds.length} 台；多台时展开带流体详情的选择列表）">定位机器(${s.deployedMachineIds.length})</button>`
          : ''}
        ${!s.isManual && (this.bridge.factoryRecipePicker || this.bridge.openCatalogOrder) && s.deployedMachineIds.length > 0
          ? `<button type="button" class="gt3d-mini-btn" data-order-rec="${esc(s.recipeId)}" data-order-batches="${s.batches}" title="选择具体机器（显示内部溶液、电路与订单）并下单">下单</button>`
          : ''}
        <button type="button" class="gt3d-mini-btn" data-toggle-feed="${esc(s.recipeId)}" title="查看本步所需原料与库存去向">${feedOpen ? '收起料单' : '喂料清单'}</button>
        ${s.altRecipeCount > 1 ? `<button type="button" class="gt3d-mini-btn" data-pick-rec="${esc(s.itemId)}" title="原地切换该物品的配方路线">换配方(${s.altRecipeCount})</button>` : ''}
        <button type="button" class="gt3d-mini-btn" data-stop-item="${esc(s.itemId)}" title="将此中间品视为底层原料（不再继续展开上游）">视为原料</button>
      </div>
      ${feedOpen ? `<div class="gt3d-chk-feed">${s.inputs.map(inp => {
        const ok = inp.owned >= inp.needed;
        const u = inp.isFluid ? ' mB' : '';
        return `<button type="button" class="gt3d-chk-feed-pill ${ok ? 'ok' : 'miss'}" data-find-item="${esc(inp.itemId)}" data-gt3d-item="${esc(inp.itemId)}" data-recipe-item="${esc(inp.itemId)}" title="点击高亮含该原料的箱子/机器 · R/U 查配方">
          ${this.itemIcon(inp.itemId)}
          <span>${esc(this.itemLabel(inp.itemId))}</span>
          <b>${formatCount(inp.owned)}/${formatCount(inp.needed)}${u}</b>
        </button>`;
      }).join('')}</div>` : ''}
    </div>`;
  }

  private handleBodyChange(e: Event): void {
    const t = e.target as HTMLInputElement | null;
    if (!t) return;
    if (t.dataset.tqty) {
      const itemId = t.dataset.tqty;
      const val = Math.max(1, Math.floor(Number(t.value) || 1));
      const target = this.activePlan.targets.find(x => x.itemId === itemId);
      if (target) {
        target.qty = val;
        this.saveStore();
        this.refresh(true);
      }
    } else if (t.dataset.stepCheck) {
      const rid = t.dataset.stepCheck;
      const list = this.activePlan.checkedSteps;
      if (t.checked) { if (!list.includes(rid)) list.push(rid); }
      else { this.activePlan.checkedSteps = list.filter(x => x !== rid); }
      this.saveStore();
      this.refresh(true);
    }
  }

  private handleBodyClick(e: Event): void {
    const item = (e.target as HTMLElement).closest<HTMLElement>('[data-lookup]')?.dataset.lookup;
    if (item) { this.lookup(item, false); return; }
    if ((e.target as HTMLElement).closest('[data-browse]')) { this.setView('atlas'); this.refresh(true); return; }
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-trem],[data-pick-rec],[data-stop-item],[data-find-item],[data-craft-step],[data-craft-all-ready],[data-loc-step],[data-order-rec],[data-toggle-feed],[data-toggle-ok-mats]');
    if (!el) return;

    if (el.dataset.toggleOkMats) {
      this.showOkMats = !this.showOkMats;
      this.refresh(true);
      return;
    }
    if (el.dataset.trem) {
      const id = el.dataset.trem;
      this.activePlan.targets = this.activePlan.targets.filter(t => t.itemId !== id);
      this.saveStore();
      this.refresh(true);
      return;
    }
    if (el.dataset.pickRec) {
      this.openRecipePicker(el.dataset.pickRec);
      return;
    }
    if (el.dataset.stopItem) {
      const id = el.dataset.stopItem;
      if (!this.activePlan.stopItems.includes(id)) this.activePlan.stopItems.push(id);
      delete this.activePlan.recipeOverrides[id];
      this.saveStore();
      this.refresh(true);
      this.bridge.notify?.(`已将「${this.itemLabel(id)}」设为底层原料（可随时点「重展」恢复）`);
      return;
    }
    if (el.dataset.findItem) {
      const id = el.dataset.findItem;
      const name = this.itemLabel(id);
      this.bridge.ui.inventoryQuery = name;
      this.bridge.render();
      this.bridge.notify?.(`已将库存搜索同步为「${name}」`);
      return;
    }
    if (el.dataset.toggleFeed) {
      const rid = el.dataset.toggleFeed;
      if (this.expandedStepFeeds.has(rid)) this.expandedStepFeeds.delete(rid);
      else this.expandedStepFeeds.add(rid);
      this.refresh(true);
      return;
    }
    if (el.dataset.craftStep) {
      const rid = el.dataset.craftStep;
      const n = Math.max(1, Math.floor(Number(el.dataset.craftN) || 1));
      this.executeCraftStep(rid, n);
      return;
    }
    if (el.dataset.craftAllReady) {
      this.executeAllReadyManualSteps();
      return;
    }
    if (el.dataset.locStep) {
      this.openMachineChooser(el.dataset.locStep, 'locate', 1);
      return;
    }
    if (el.dataset.orderRec) {
      const rid = el.dataset.orderRec;
      const batches = Math.max(1, Math.floor(Number(el.dataset.orderBatches) || 1));
      this.openMachineChooser(rid, 'order', batches);
      return;
    }
  }

  private executeCraftStep(rid: string, batches: number): void {
    if (!this.activePlan.deductStock || this.visiting()) return;
    const r = this.bridge.RECIPE_BY_ID?.[rid];
    if (!r || typeof this.bridge.Game.craft !== 'function') {
      this.bridge.notify?.('当前版本未暴露 Game.craft 接口');
      return;
    }
    const dim = this.currentDim();
    const max = typeof this.bridge.Game.craftMax === 'function' ? Math.max(0, this.bridge.Game.craftMax(rid, dim) || 0) : batches;
    if (!isManualCraftRecipe(this.bridge, r) || batches < 1 || batches > Math.min(999, max)) {
      this.feedback(this.bridge.Game.craftError?.(r, batches, dim) || '库存已变化，请重新选择批次', false);
      this.refresh(true);
      return;
    }
    const result = liveCraftRecipe(this.bridge, dim, rid, batches);
    this.refresh(true);
    this.feedback(result.ok ? `已合成 ${this.itemLabel(r.out)} × ${batches * (recipeOutputsMap(r)[r.out] || r.n || 1)}` : result.msg || '合成失败', result.ok);
  }

  /** 按自底向上拓扑顺序循环执行所有当前原料已齐的手工步骤（最多 16 轮，防死循环） */
  private executeAllReadyManualSteps(): void {
    if (this.visiting()) return;
    if (typeof this.bridge.Game.craft !== 'function') return;
    const dim = this.currentDim();
    let totalOps = 0;
    for (let round = 0; round < 16; round++) {
      const solved = solveCraftingChecklist(this.bridge, this.activePlan, dim);
      const next = solved.steps.find(s => s.isManual && s.canCraftNow && s.craftableBatches > 0 && s.status !== 'done');
      if (!next) break;
      const runN = Math.min(next.craftableBatches, 999);
      const result = liveCraftRecipe(this.bridge, dim, next.recipeId, runN);
      if (!result.ok) { this.feedback(result.msg || '合成失败', false); this.refresh(true); return; }
      totalOps++;
      if (!this.activePlan.deductStock) break;
    }
    this.refresh(true);
    this.feedback(totalOps > 0 ? `已连续完成 ${totalOps} 道就绪手工工序` : '当前没有可直接合成的就绪步骤', totalOps > 0);
  }

  private openRecipePicker(itemId: string): void {
    const candidates = getCandidateRecipes(this.bridge, itemId);
    const bmSet = new Set(getBookmarkedRecipeIds(this.bridge));
    const curOverride = this.activePlan.recipeOverrides[itemId];
    const isStopped = this.activePlan.stopItems.includes(itemId);

    const rowHtml = (r: GtIdleRecipe): string => {
      const manual = isManualCraftRecipe(this.bridge, r);
      const mach = manual ? '工作台 / 手工' : (this.bridge.Game.recipeMachineLabel?.(r) || r.machine || '机器');
      const ins = Object.entries(recipeInputsMap(r, manual)).filter(([, n]) => n > 0);
      const outs = Object.entries(recipeOutputsMap(r)).filter(([, n]) => n > 0);
      const isBm = bmSet.has(r.id);
      const isCur = curOverride === r.id;
      return `<button type="button" class="gt3d-chk-pick-row ${isCur ? 'active' : ''}" data-choose-item="${esc(itemId)}" data-choose-rid="${esc(r.id)}">
        <div class="meta">
          <b>${esc(mach)}</b>
          ${isBm ? '<span class="gt3d-recipe-pill">★ 已收藏</span>' : ''}
          ${r.circuit !== undefined ? `<span class="gt3d-recipe-pill">电路 ${r.circuit}</span>` : ''}
          ${r.eut ? `<span class="gt3d-recipe-pill">${r.eut} EU/t</span>` : ''}
          ${r.seconds ? `<span class="gt3d-recipe-pill">${r.seconds}s</span>` : ''}
        </div>
        <div class="flow">
          ${ins.slice(0, 6).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc(k)}" data-recipe-item="${esc(k)}" title="${esc(this.itemLabel(k))} · R/U 查配方">${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join('')}
          <span class="gt3d-recipe-arrow">→</span>
          ${outs.slice(0, 3).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc(k)}" data-recipe-item="${esc(k)}" title="${esc(this.itemLabel(k))} · R/U 查配方">${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join('')}
        </div>
      </button>`;
    };

    this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(itemId)}
          <strong>选择「${esc(this.itemLabel(itemId))}」配方路线（${candidates.length}）</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" style="margin-left:auto;padding:2px 7px;font-size:11px">×</button>
        </div>
        <div class="gt3d-chk-pick-list">
          <button type="button" class="gt3d-chk-pick-row ${isStopped ? 'active' : ''}" data-choose-item="${esc(itemId)}" data-choose-stop="1">
            <div class="meta"><b>视为底层原料（不再继续展开）</b></div>
            <div class="sub">适合已有自动化产线或准备直接从库存取用的中间品</div>
          </button>
          ${candidates.slice(0, 30).map(rowHtml).join('')}
        </div>
      </div>
    `;
    this.pickerOverlayEl.classList.add('open');
  }

  /** 机器选择器（多台同类机器时，直观展示每台机器内的流体溶液、电路号、命名与运行状态，匹配所需流体的自动置顶标绿） */
  private openMachineChooser(recipeId: string, action: 'locate' | 'order', batches: number): void {
    if (this.visiting()) return;
    const r = this.bridge.RECIPE_BY_ID?.[recipeId];
    if (!r) return;
    const dim = this.currentDim();
    const ids = findDeployedMachinesForRecipe(this.bridge, dim, r);
    if (!ids.length) {
      this.bridge.notify?.('当前维度没有已部署且可运行此配方的机器');
      return;
    }
    // 只有 1 台时直接执行，无需多点一次
    if (ids.length === 1) {
      this.dispatchMachineAction(ids[0], recipeId, action, batches);
      return;
    }
    const reqFluids = new Set(
      Object.entries(recipeInputsMap(r, false))
        .filter(([k, v]) => v > 0 && this.bridge.ITEMS[k]?.fluid)
        .map(([k]) => k),
    );
    const rowsHtml = ids.map(id => {
      const dev = this.bridge.Game.state.devices.find(d => d.id === id) as (
        typeof this.bridge.Game.state.devices[number] & { config?: { circuit?: number | null }; queue?: unknown[]; order?: unknown }
      ) | undefined;
      if (!dev) return '';
      const base = this.itemLabel(dev.type);
      const num = this.bridge.Game.containerNumber ? this.bridge.Game.containerNumber(dev) : id.slice(1);
      const title = dev.label?.trim() ? `${dev.label.trim()} (${base} #${num})` : `${base} #${num}`;
      const fluids = readDeviceFluids(this.bridge, dev);
      const matchedFluid = fluids.some(f => reqFluids.has(f.fluidId));
      const circuit = dev.config?.circuit;
      const circuitMatch = r.circuit !== undefined && circuit === r.circuit;
      const orderCnt = (dev.queue?.length ?? 0) + (dev.order ? 1 : 0);
      const fluidChips = fluids.length
        ? fluids.slice(0, 4).map(f => {
            const hit = reqFluids.has(f.fluidId);
            return `<span class="gt3d-mfluid-pill ${hit ? 'hit' : ''}" data-gt3d-item="${esc(f.fluidId)}" data-recipe-item="${esc(f.fluidId)}" title="${esc(this.itemLabel(f.fluidId))} · R/U 查配方">${this.itemIcon(f.fluidId)}<span>${esc(this.itemLabel(f.fluidId))}</span><b>${formatCount(Math.round(f.n))} mB</b></span>`;
          }).join('')
        : '<span class="sub">内部无流体</span>';
      return `<div class="gt3d-chk-pick-row ${matchedFluid ? 'active' : ''}" data-gt3d-item="${esc(dev.type)}" data-recipe-item="${esc(dev.type)}" data-mchoose-id="${esc(id)}" data-mchoose-rid="${esc(recipeId)}" data-mchoose-act="${action}" data-mchoose-n="${batches}">
        <div class="meta">
          ${this.itemIcon(dev.type)}
          <b>${esc(title)}</b>
          ${matchedFluid ? '<span class="gt3d-step-st ready">含所需流体</span>' : ''}
          ${circuit !== undefined && circuit !== null ? `<span class="gt3d-recipe-pill" style="${circuitMatch ? 'border-color:#4fc98a;color:#7ef0b1' : ''}">电路 ${circuit}</span>` : ''}
          <span class="sub" style="margin-left:auto">${dev.paused ? '已暂停' : (dev.status || '待机')} · 订单 ${orderCnt}</span>
        </div>
        <div class="flow">${fluidChips}</div>
        <div class="gt3d-chk-mat-acts" style="margin-top:2px">
          <button type="button" class="gt3d-mini-btn ${action === 'order' ? 'primary' : ''}" data-mbtn-act="order">在此机下单</button>
          <button type="button" class="gt3d-mini-btn ${action === 'locate' ? 'primary' : ''}" data-mbtn-act="locate">定位此机</button>
        </div>
      </div>`;
    }).join('');

    const reqDesc = reqFluids.size
      ? ` · 配方需要：${[...reqFluids].map(f => this.itemLabel(f)).join('、')}`
      : '';
    this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(r.out)}
          <strong>选择机器（${ids.length} 台${esc(reqDesc)}）</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" style="margin-left:auto">×</button>
        </div>
        <div class="gt3d-chk-pick-list">${rowsHtml}</div>
      </div>
    `;
    this.pickerOverlayEl.classList.add('open');
  }

  private dispatchMachineAction(nodeId: string, recipeId: string, action: 'locate' | 'order', batches: number): void {
    if (action === 'locate') {
      focusBoard2D(this.bridge, nodeId);
      return;
    }
    if (typeof this.bridge.factoryRecipePicker === 'function') {
      this.bridge.factoryRecipePicker(nodeId, false, false, { recipe: recipeId, batches: Math.min(999, Math.max(1, batches)) });
      const dlg = document.getElementById('dialog') as HTMLDialogElement | null;
      if (dlg) {
        dlg.addEventListener('close', () => {
          this.refresh(true);
        }, { once: true });
      }
    } else {
      this.bridge.openCatalogOrder?.(recipeId);
    }
  }

  private handlePickerClick(e: Event): void {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === this.pickerOverlayEl || t.closest('[data-pick-close]')) {
      this.pickerOverlayEl.classList.remove('open');
      return;
    }
    const mRow = t.closest<HTMLElement>('[data-mchoose-id]');
    if (mRow) {
      const btnAct = t.closest<HTMLElement>('[data-mbtn-act]')?.dataset.mbtnAct as 'locate' | 'order' | undefined;
      const act = btnAct || (mRow.dataset.mchooseAct as 'locate' | 'order') || 'order';
      const id = mRow.dataset.mchooseId!;
      const rid = mRow.dataset.mchooseRid!;
      const n = Math.max(1, Math.floor(Number(mRow.dataset.mchooseN) || 1));
      this.pickerOverlayEl.classList.remove('open');
      this.dispatchMachineAction(id, rid, act, n);
      return;
    }
    const row = t.closest<HTMLElement>('[data-choose-item]');
    if (!row) return;
    const itemId = row.dataset.chooseItem!;
    const plan = this.activePlan;
    if (row.dataset.chooseStop) {
      if (!plan.stopItems.includes(itemId)) plan.stopItems.push(itemId);
      delete plan.recipeOverrides[itemId];
    } else if (row.dataset.chooseRid) {
      plan.stopItems = plan.stopItems.filter(x => x !== itemId);
      plan.recipeOverrides[itemId] = row.dataset.chooseRid;
      const tgt = plan.targets.find(x => x.itemId === itemId);
      if (tgt) tgt.recipeId = row.dataset.chooseRid;
    }
    this.saveStore();
    this.pickerOverlayEl.classList.remove('open');
    this.refresh(true);
  }

  /** 供外部测试或诊断读取最近一次求解结果 */
  getSolvedSnapshot(): SolvedChecklist | null {
    return this.lastSolved;
  }
}
