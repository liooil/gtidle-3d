import { openStarMap } from './star-map';
import { makeManual, newOpportunities } from './star-actions';
import { inspectMachine, submitOrder, type MachineChoice } from './star-order';
import { localAction, pinChecklist, planRoute, routeChanged, type ChecklistPin, type LocalAction } from './checklist-pin';
import { ensureBookmarks } from './bookmarks';
import { PlanControls, planControlsHtml, type PlanAction } from './plan-controls';
import { CraftAtlas } from './craft-atlas';
import { focusBoard2D, liveCraftRecipe, type GtIdleLiveBridge, type GtIdleRecipe } from '../gtidle/bridge';
import {
  findDeployedMachinesForRecipe,
  getBookmarkedRecipeIds,
  getCandidateRecipes,
  isManualCraftRecipe,
  readDeviceFluids,
  readLiveStock,
  recipeInputsMap,
  recipeOutputsMap,
  solveCraftingChecklist,
  type ChecklistStep,
  type CraftingPlanSpec,
  type MaterialSummaryRow,
  type SolvedChecklist,
} from './checklist-engine';
import { craftIcon, escapeHtml as esc, glyph, hint, setHint, recipeFacts, stockBar } from './presentation';
import { formatCount } from '../gtidle/format';

const SIZE_KEY = 'gtidle.craft.atlasSize.v1';
const STORAGE_KEY = 'gtidle3d.checklists.v1';
const STALE = '计划已变化，解除固定后查看';
const UNPIN = '请先解除固定再编辑清单';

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

/** 全局可用的 AE2 风格手工合成 Checklist 悬浮窗（实时同步库存） */
export class CraftingChecklistUI {
  private store: PersistedChecklistStore;
  private stars?: ReturnType<typeof openStarMap>;
  private atlas: CraftAtlas;
  private view: 'atlas' | 'plan' = 'atlas';
  private feedbackTimer = 0;
  private rootEl: HTMLElement;
  private bodyEl: HTMLElement;
  private controls: PlanControls;
  private deductBtnEl: HTMLButtonElement;
  private pinBtnEl: HTMLButtonElement;
  private pins = new Map<string, ChecklistPin>();
  private gameState: GtIdleLiveBridge['Game']['state'];
  private renderedRoute = '';
  private renderedDim = '';
  private machinePreview?: {
    pin: ChecklistPin; dim: string; rid: string; choices: MachineChoice[]; trigger: HTMLElement;
  };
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
  private sections = new Map<string, boolean>();
  private showStock = false;
  private showOkMats = false;

  open = false;
  mini = false;

  constructor(private bridge: GtIdleLiveBridge, private visiting: () => boolean) {
    this.gameState = bridge.Game.state;
    ensureBookmarks(bridge.Game.state);
    this.store = this.loadStore();
    this.rootEl = document.createElement('section');
    this.rootEl.className = 'gt3d-chk';
    this.rootEl.id = 'gt3d-checklist';
    this.rootEl.innerHTML = this.buildShellHtml();
    document.body.appendChild(this.rootEl);

    this.bodyEl = this.rootEl.querySelector('#gt3d-chk-body')!;
    this.controls = new PlanControls(this.rootEl, id => {
      this.store.activeId = id;
      this.saveStore();
      this.refresh(true);
    }, (action, name) => this.applyPlanAction(action, name));
    this.deductBtnEl = this.rootEl.querySelector('#gt3d-chk-deduct')!;
    this.pinBtnEl = this.rootEl.querySelector('#gt3d-chk-pin')!;
    this.miniBtnEl = this.rootEl.querySelector('#gt3d-chk-mini')!;
    this.addSearchEl = this.rootEl.querySelector('#gt3d-chk-search')!;
    this.addQtyEl = this.rootEl.querySelector('#gt3d-chk-qty')!;
    this.addDropEl = this.rootEl.querySelector('#gt3d-chk-drop')!;
    this.pickerOverlayEl = this.rootEl.querySelector('#gt3d-chk-picker')!;

    this.atlas = new CraftAtlas(this.rootEl.querySelector('.gt3d-atlas')!, bridge, {
      starsOpen: () => !!this.stars,
      openStars: (id, trigger) => this.openStars(id, trigger),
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
        <button type="button" class="gt3d-btn" data-view="atlas">配方</button>
        <button type="button" class="gt3d-btn" data-view="plan">清单 <span id="gt3d-target-count"></span></button>
        <span class="gt3d-feedback" role="status"></span>
        <button type="button" class="gt3d-btn" id="gt3d-chk-mini" ${hint('切换迷你模式')}>迷你</button>
        <button type="button" class="gt3d-btn" id="gt3d-chk-close" ${hint('关闭合成中心')}>×</button>
      </div>
      <div class="gt3d-atlas"></div>
      <button class="ca-resize" type="button" ${hint('拖动或按方向键调整大小', '调整窗口大小，方向键缩放')}></button>
      ${planControlsHtml}
      <div class="gt3d-chk-add" id="gt3d-chk-add">
        <div class="gt3d-chk-search-box">
          <input type="search" class="gt3d-search" id="gt3d-chk-search" placeholder="＋ 搜索目标" aria-label="搜索目标物品、机器名或拼音" autocomplete="off" />
          <div class="gt3d-chk-drop" id="gt3d-chk-drop"></div>
        </div>
        <input type="number" class="gt3d-num-input" id="gt3d-chk-qty" min="1" max="99999" value="1" ${hint('目标数量')} />
        <button type="button" class="gt3d-btn" id="gt3d-chk-pin" aria-pressed="false">固定</button>
      </div>
      <strong class="ca-lack ca-pin-warning" role="alert" hidden>${STALE}</strong>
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

  private get pin() { return this.pins.get(this.activePlan.id); }

  private resetOnImport() {
    if (this.gameState === this.bridge.Game.state) return false;
    this.gameState = this.bridge.Game.state;
    this.pins.clear();
    this.lastSolved = null;
    this.lastRenderSig = '';
    this.closePicker();
    return true;
  }

  private togglePin() {
    if (this.resetOnImport()) { this.refresh(true); return; }
    const plan = this.activePlan;
    if (this.pin) this.pins.delete(plan.id);
    else {
      const solved = this.lastSolved;
      if (!solved?.targets.length || solved.dim !== this.currentDim() || this.renderedRoute !== planRoute(this.bridge, plan)) {
        this.refresh(true);
        this.feedback(solved?.targets.length ? '清单已更新，请核对后再固定' : '先添加目标再固定', false);
        return;
      }
      this.pins.set(plan.id, pinChecklist(this.bridge, solved, this.renderedRoute));
    }
    this.closePicker();
    this.addDropEl.classList.remove('open');
    this.rootEl.querySelector('.gt3d-feedback')!.textContent = '';
    this.refresh(true);
  }

  private blockEdit() {
    if (this.resetOnImport() && this.open) this.refresh(true);
    if (!this.pin) return false;
    if (!this.open || this.view !== 'plan') {
      this.setView('plan');
      this.toggle(true);
    }
    this.feedback(this.pin.stale ? STALE : UNPIN, false);
    this.pinBtnEl.focus();
    return true;
  }

  private itemLabel(id: string): string {
    return this.bridge.ITEMS[id]?.name || id;
  }

  private itemIcon(id: string): string {
    return craftIcon(this.bridge.itemImage?.(id));
  }

  lookup(itemId: string, uses: boolean): void {
    this.setView('atlas');
    this.refresh(true);
    this.atlas.lookup(itemId, uses);
  }

  private setView(view: 'atlas' | 'plan', mini = this.mini): void {
    this.stars?.close();
    this.controls.close();
    this.view = view;
    this.mini = mini;
    this.rootEl.classList.toggle('mini', mini);
    this.miniBtnEl.textContent = mini ? '展开' : '迷你';
    this.rootEl.dataset.view = view;
    this.rootEl.querySelectorAll<HTMLElement>('button[data-view]').forEach(b => {
      b.classList.toggle('active', b.dataset.view === view);
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    });
    this.closePicker();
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
    el.textContent = message;
    el.classList.toggle('ca-lack', !ok);
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => { el.textContent = ''; }, 3500);
    this.bridge.notify?.(message);
  }

  escape(): void {
    if (this.controls.closeMenu(true)) return;
    if (this.atlas.group.close(true)) return;
    if (this.pickerOverlayEl.classList.contains('open')) this.closePicker(true);
    else if (this.addDropEl.classList.contains('open')) this.addDropEl.classList.remove('open');
    else this.toggle(false);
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
      this.stars?.close();
      this.controls.close();
      this.atlas.group.close();
      this.closePicker();
      this.addDropEl.classList.remove('open');
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer);
        this.refreshTimer = 0;
      }
    }
  }

  /** 添加目标到当前计划（可由搜索框、2D 配方卡「+清单」按钮调用） */
  addTarget(itemId: string, qty = 1, recipeId?: string): void {
    if (this.blockEdit()) return;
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
    this.feedback(`＋ ${this.itemLabel(normId)} × ${count}`, true);
  }

  private bindEvents(): void {
    const head = this.rootEl.querySelector('#gt3d-chk-head') as HTMLElement;
    this.bindWindowControls(head);

    this.rootEl.querySelector('#gt3d-chk-close')!.addEventListener('click', () => this.toggle(false));
    head.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach(button => {
      button.onclick = () => { this.setView(button.dataset.view === 'plan' ? 'plan' : 'atlas'); this.refresh(true); };
    });
    this.miniBtnEl.onclick = () => { this.setView(this.view, !this.mini); this.refresh(true); };
    this.pinBtnEl.onclick = () => this.togglePin();
    this.deductBtnEl.addEventListener('click', () => {
      if (this.blockEdit()) return;
      this.activePlan.deductStock = !this.activePlan.deductStock;
      this.saveStore();
      this.refresh(true);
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
    window.addEventListener('storage', e => {
      if (e.key !== STORAGE_KEY || e.storageArea !== localStorage) return;
      const next = this.loadStore();
      for (const id of this.pins.keys()) if (!next.plans.some(p => p.id === id)) this.pins.delete(id);
      if (next.plans.some(p => p.id === this.activePlan.id)) next.activeId = this.activePlan.id;
      this.store = next;
      this.controls.close();
      this.closePicker();
      if (this.open) this.refresh(true);
    });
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
    this.controls.sync(this.store.plans, this.activePlan);
  }

  private applyPlanAction(action: PlanAction, name: string) {
    if (action === 'clear' && this.blockEdit()) return;
    const current = this.activePlan;
    const plans = this.store.plans;
    if (action === 'new') {
      const plan = makeDefaultPlan(name);
      plans.push(plan);
      this.store.activeId = plan.id;
    } else if (action === 'rename') {
      current.name = name;
    } else if (action === 'clear') {
      current.targets = [];
      current.recipeOverrides = {};
      current.stopItems = [];
      current.checkedSteps = [];
    } else {
      const index = plans.indexOf(current);
      this.pins.delete(current.id);
      plans.splice(index, 1);
      this.store.activeId = plans[Math.max(0, index - 1)].id;
    }
    this.saveStore();
    this.refresh(true);
    if (action === 'clear') this.bridge.notify?.('已清空当前合成清单');
    if (action === 'delete') this.bridge.notify?.('已删除该合成计划');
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
          return `<button type="button" class="gt3d-chk-drop-row" data-add-item="${esc(id)}" ${hint(`添加目标 · ${this.itemLabel(id)}`)} data-gt3d-item="${esc(id)}" data-recipe-item="${esc(id)}">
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
        if (!this.pin) this.addSearchEl.value = '';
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
        setHint(btn, '按此配方加入合成清单');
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

  private openStars(id: string, trigger: HTMLElement) {
    if (this.stars) return;
    const body = this.bodyEl;
    const top = body.scrollTop;
    const rowKey = (b: HTMLElement) => b.dataset.sky + ':' + (b.dataset.rid || b.dataset.item);
    const buttons = () => [...body.querySelectorAll<HTMLElement>('[data-sky]')];
    const rows = buttons();
    const start = rows.indexOf(trigger);
    const anchors = rows.map((b, i) => ({ key: rowKey(b), y: b.getBoundingClientRect().top, distance: Math.abs(start - i) }))
      .sort((a,b) => a.distance - b.distance);
    // Include intermediate stock even when it satisfied the whole branch on entry.
    const watch: NonNullable<Parameters<typeof solveCraftingChecklist>[3]> = { total: new Map<string, number>(), accessible: new Map<string, number>() };
    const solve = () => solveCraftingChecklist(this.bridge,this.activePlan,this.currentDim(),watch);
    const owned = (id: string) => {
      if (watch.accessible.has(id)) return watch.accessible.get(id);
      const n = watch.reader?.owned(id) ?? this.bridge.Game.count?.(id,this.currentDim());
      if (n != null) watch.accessible.set(id,n);
      return n;
    };
    const stockChanged = () => {
      const dim = this.currentDim(), reader = this.bridge.Game.craftQuantityReader?.(dim);
      for (const [key, value] of watch.accessible)
        if (!Object.is(reader?.owned(key) ?? this.bridge.Game.count?.(key,dim),value)) return true;
      for (const [key, value] of watch.total)
        if (readLiveStock(this.bridge, dim, key, reader) !== value) return true;
      return false;
    };
    const planId = this.activePlan.id;
    const snapshot = JSON.stringify(this.activePlan);
    const entry = this.activePlan.targets.some(t=>t.itemId && t.qty>0) ? solve() : undefined;
    const produced = new Set<string>();
    this.stars = openStarMap(this.bridge, id, trigger, {
      plan: () => this.activePlan, dim: () => this.currentDim(), visiting: this.visiting, solve, produced, entry, owned, stockChanged,
    }, (lookup, locate, uses) => {
      this.stars = undefined;
      if (!this.open) return;
      if (lookup) {
        this.lookup(lookup, !!uses);
        this.rootEl.querySelector<HTMLElement>('[data-starmap]')?.focus({ preventScroll:true });
        return;
      }
      if (locate) {
        if (this.view !== 'plan') this.setView('plan');
        if (locate.kind === 'step' && locate.recipe) this.expandedStepFeeds.add(locate.recipe);
        if (locate.kind === 'material') {
          this.sections.set(this.mini + 'materials', true);
          this.showStock = this.showOkMats = true;
        }
        if (locate.kind === 'target') this.sections.set(this.mini + 'targets', true);
      }
      this.refresh(true);
      if (this.view !== 'plan') return;
      let focus: HTMLElement | undefined;
      if (locate) {
        focus = buttons().find(b => b.dataset.sky === locate.kind &&
          (locate.kind === 'step' ? b.dataset.rid === locate.recipe : b.dataset.item === locate.id));
        if (!focus && locate.kind === 'material') focus = body.querySelector<HTMLElement>('[data-section=materials]') ?? undefined;
        focus?.scrollIntoView({block:'nearest'});
      } else if (planId === this.activePlan.id) {
        body.scrollTop = top;
        const byKey = new Map(buttons().map(b => [rowKey(b), b]));
        for (const a of anchors) {
          focus = byKey.get(a.key);
          if (focus) {
            body.scrollTop += focus.getBoundingClientRect().top - a.y;
            break;
          }
        }
      }
      if (!this.pin && !locate && entry && this.lastSolved && produced.size && snapshot === JSON.stringify(this.activePlan)) {
        const now = this.lastSolved;
        const change = now.targets.find(t => produced.has(t.itemId) && t.done &&
          entry.targets.some(x => x.itemId === t.itemId && !x.done)) || newOpportunities(entry,now,produced)[0];
        const mark = change && buttons().find(b => b.dataset.sky === 'target' && b.dataset.item === change.itemId);
        if (mark) {
          mark.classList.add('ca-echo');
          mark.addEventListener('animationend', () => mark.classList.remove('ca-echo'), {once:true});
          mark.addEventListener('pointerdown', () => mark.classList.remove('ca-echo'), {once:true});
        }
      }
      (focus || this.rootEl.querySelector<HTMLElement>('button[data-view=plan]'))?.focus({preventScroll:true});
    });
  }

  refresh(force: boolean): void {
    if (this.resetOnImport()) force = true;
    if (this.stars) { this.stars.tick(force); return; }
    const plan = this.activePlan;
    const pin = this.pin;
    this.rootEl.querySelector('#gt3d-target-count')!.textContent = String(pin?.solved.targets.length ?? plan.targets.length);
    if (this.view === 'atlas') { this.atlas.refresh(force); return; }
    const dim = this.currentDim();
    const solved = pin?.solved ?? solveCraftingChecklist(this.bridge, plan, dim);
    const route = pin?.route ?? planRoute(this.bridge, plan);
    const actions = new Map<string, LocalAction>();
    if (pin) {
      pin.stale ||= routeChanged(this.bridge, plan, pin);
      if (!pin.stale) {
        const visiting = this.visiting();
        for (const s of solved.steps) actions.set(s.recipeId, localAction(this.bridge, dim, s, visiting));
      }
    }
    if (this.machinePreview && !this.previewValid(this.machinePreview)) {
      this.closePicker(true);
      this.feedback(pin?.stale ? STALE : '设备或世界已变化，请重新选择', false);
    }
    const sig = JSON.stringify([this.mini, dim, route, plan.checkedSteps, pin
      ? [pin.time, pin.stale, ...pin.receipts, ...actions]
      : [solved.targets, solved.materials, solved.byproducts,
        solved.steps.map(s => [s.recipeId, s.batches, s.status, s.craftableBatches, s.ownedOutput, s.deployedMachineIds, s.inputs])]]);
    if (!force && (sig === this.lastRenderSig || this.bodyEl.matches(':active') ||
      (!pin && this.bodyEl.querySelector('input[type=number]:focus')))) {
      if (pin && !pin.stale) this.updateLocalStock(dim);
      return;
    }
    // Commit the result together with the DOM. A deferred render must never become the source of a pin.
    this.lastRenderSig = sig;
    if (!pin) this.lastSolved = solved;
    this.renderedRoute = route;
    this.renderedDim = dim;
    const then = pin ? '当时' : '';
    this.deductBtnEl.classList.toggle('active', solved.deductStock);
    this.deductBtnEl.textContent = solved.deductStock ? '✓ 扣库存' : '理论用量';
    this.deductBtnEl.setAttribute('aria-pressed', String(solved.deductStock));
    setHint(this.deductBtnEl, pin ? (solved.deductStock ? '当时扣库存' : '当时用理论用量') + ' · ' + UNPIN : '切换是否扣除当前维度库存');
    if (!pin) this.deductBtnEl.setAttribute('aria-label', '扣库存');
    this.rootEl.querySelector<HTMLElement>('.ca-pin-warning')!.hidden = !pin?.stale;
    if (force) this.syncPlanSelector();
    const button = this.pinBtnEl;
    button.textContent = pin ? (this.mini ? '已固定' : '已固定 · ' + pin.time) : '固定';
    button.classList.toggle('active', !!pin);
    button.setAttribute('aria-pressed', String(!!pin));
    button.setAttribute('aria-disabled', String(!pin && !solved.targets.length));
    setHint(button, pin ? `已固定 · ${pin.time} · 来源：${pin.source} · 再点解除`
      : solved.targets.length ? '固定此刻的清单需求' : '先添加目标再固定');

    if (!solved.targets.length) {
      this.bodyEl.innerHTML = `<div class="gt3d-chk-empty">
        <p>还没有合成目标</p>
        <button class="gt3d-btn active" data-browse>从配方选择目标 →</button>
        <p class="gt3d-hint">优先使用收藏配方 · ${getBookmarkedRecipeIds(this.bridge).length} 条</p>
      </div>`;
      return;
    }

    const { targets, materials, steps, byproducts, counts } = solved;
    const finished = targets.filter(t => t.done).length;
    const missing = materials.filter(m => m.missing > 0);
    const stocked = materials.length - missing.length;
    const visible = this.showOkMats || !missing.length ? materials : missing;
    const targetOpen = this.isExpanded('targets');
    const matOpen = this.isExpanded('materials');
    const section = (key: string, label: string, preview = '') => {
      const open = this.isExpanded(key);
      return `<button class="ca-section" data-section="${key}" aria-expanded="${open}">${label}${open ? '' : preview}${glyph('down')}</button>`;
    };
    const preview = (rows: { itemId: string }[]) => `<span class="ca-preview">${rows.slice(0, 4).map(t => `<span ${hint(this.itemLabel(t.itemId))}>${this.itemIcon(t.itemId)}</span>`).join('')}${rows.length > 4 ? '+' + (rows.length - 4) : ''}</span>`;
    const shortage = `<span class="ca-preview">${missing.slice(0, 3).map(m =>
      `<span ${hint(this.itemLabel(m.itemId))}>${this.itemIcon(m.itemId)}${formatCount(m.missing)}</span>`).join('')}</span>`;
    // 库存刷新会替换整份列表。按物品找回键盘焦点，不能把焦点从计划对话框抢走。
    const focused = this.bodyEl.querySelector<HTMLElement>(':focus');
    const step = focused?.closest<HTMLElement>('[data-step-rid]')?.dataset.stepRid;
    const scope = step ? `[data-step-rid="${CSS.escape(step)}"]` :
      ['.gt3d-chk-mat', '.gt3d-chk-target', '.gt3d-chk-byp'].find(s => focused?.closest(s)) ?? '';
    const restore = focused?.getAttributeNames()
      .filter(a => a.startsWith('data-') && !['data-craft-tip','data-craft-n','data-confirm'].includes(a))
      .map(a => `[${a}="${CSS.escape(focused.getAttribute(a)!)}"]`).join('');
    this.bodyEl.innerHTML = `
      <section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h ${this.mini ? 'gt3d-chk-mini-bar' : ''}">
          ${section('targets', `${then}目标 ${finished}/${targets.length}`, preview(targets))}
          <progress aria-label="${then}目标进度" max="${targets.length}" value="${finished}"></progress>
        </div>
        ${targetOpen ? `<div class="gt3d-chk-targets">${targets.map(t => {
          const id = esc(t.itemId), name = this.itemLabel(t.itemId);
          const unit = this.bridge.ITEMS[t.itemId]?.fluid ? ' mB' : '';
          return `<div class="gt3d-chk-target" data-gt3d-item="${id}" data-recipe-item="${id}">
            <button class="ca-link" data-lookup="${id}" ${hint(name + ' · 查配方')}>${this.itemIcon(t.itemId)}<b>${esc(name)}</b></button>
            <button data-sky="target" data-item="${id}" aria-haspopup="dialog" ${hint('打开' + name + '的合成星图')}>✧</button>
            <span class="ca-owned" ${hint(`${then}持有 ${t.owned}${unit}` + (pin ? ` · 当时还需 ${t.remaining}${unit}` : ''))}>${t.done ? glyph('done') : glyph('stock')}${formatCount(t.owned)}${unit} /</span>
            <input type="number" class="gt3d-num-input" data-tqty="${id}" min="1" max="999999" value="${t.targetQty}" ${pin ? 'readonly' : ''} ${hint(name + ' · 目标数量' + unit + (pin ? ' · ' + UNPIN : ''))}>
            ${t.recipeId ? `<button data-pick-rec="${id}" ${hint(name + ' · 换配方')}>${glyph('swap')}</button>` : ''}
            <button data-trem="${id}" ${hint('移除目标 · ' + name)}>${glyph('remove')}</button>
          </div>`;
        }).join('')}</div>` : ''}
      </section>
      ${materials.length ? `<section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          ${section('materials', `原料 <span class="ca-badge ${missing.length ? 'ca-lack' : ''}">${then}${missing.length ? '缺 ' + missing.length : '齐备'}</span>`, missing.length ? shortage : preview(visible))}
          ${matOpen ? `<button class="ca-stock-toggle" data-stock aria-pressed="${this.showStock}" ${hint('原料库存与需求明细')}>${glyph('stock')}明细</button>` : ''}
          ${matOpen && missing.length && stocked ? `<button data-toggle-ok-mats="1" aria-expanded="${this.showOkMats}">${then}已齐 ${stocked} ${glyph('down')}</button>` : ''}
        </div>
        ${matOpen ? `<div class="gt3d-chk-mat-grid">${visible.map(m => this.renderMaterialChip(m)).join('')}</div>` : ''}
      </section>` : ''}
      <section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>工序　${pin ? '已标记 ' + steps.filter(s => plan.checkedSteps.includes(s.recipeId)).length : counts.doneSteps}/${steps.length}</span>
          ${!pin && plan.deductStock && counts.readyManualSteps ? `<button class="primary" data-craft-all-ready="1" ${hint('连续合成就绪的手工工序')}>合成就绪 · ${counts.readyManualSteps}</button>` : ''}
        </div>
        <div class="gt3d-chk-steps">${steps.map(s => this.renderStepRow(s, actions.get(s.recipeId))).join('') ||
          `<div class="gt3d-hint">${finished === targets.length ? then + '目标达成' : '直接备料'}</div>`}</div>
      </section>
      ${byproducts.length ? `<section class="gt3d-chk-sec">
        ${section('byproducts', '副产物 ' + byproducts.length, preview(byproducts))}
        ${this.isExpanded('byproducts') ? `<div class="gt3d-chk-byp">${byproducts.map(b =>
          `<button data-lookup="${esc(b.itemId)}" data-gt3d-item="${esc(b.itemId)}" ${hint(this.itemLabel(b.itemId) + ' × ' + b.qty)}>${this.itemIcon(b.itemId)}${esc(this.itemLabel(b.itemId))} ×${formatCount(b.qty)}${b.isFluid ? ' mB' : ''}</button>`).join('')}</div>` : ''}
      </section>` : ''}`;
    if (pin && !pin.stale) this.updateLocalStock(dim);
    if (restore) (this.bodyEl.querySelector<HTMLElement>(scope + ' ' + restore) ??
      (step ? this.bodyEl.querySelector<HTMLElement>(scope + ' [data-toggle-feed]') : null))?.focus({ preventScroll: true });
  }

  // Only open feeds read accessible stock. Changes to these numbers need no row replacement.
  private updateLocalStock(dim: string) {
    const game = this.bridge.Game;
    if (!game.count || !this.expandedStepFeeds.size) return;
    for (const line of this.bodyEl.querySelectorAll<HTMLElement>('.ca-pin-stock')) {
      const inputs = line.closest('.gt3d-chk-feed')!.querySelectorAll<HTMLElement>('[data-find-item]');
      const stock = [...inputs].map(input => {
        const id = input.dataset.findItem!;
        return this.itemLabel(id) + ' ' + formatCount(game.count!(id, dim)) + (this.bridge.ITEMS[id]?.fluid ? ' mB' : '');
      });
      const text = stock.length ? '本地现有 · ' + stock.join('、') : '本地';
      if (line.textContent !== text) line.textContent = text;
    }
  }

  // 迷你默认只预览图标。两种布局分别记忆用户展开的区域。
  private isExpanded(key: string) {
    return this.sections.get(this.mini + key) ?? (!this.mini && key !== 'byproducts');
  }

  private renderMaterialChip(m: MaterialSummaryRow): string {
    const unit = m.isTool ? ' 耐久' : m.isFluid ? ' mB' : '';
    const id = esc(m.itemId);
    const label = m.isTool && m.toolKind ? this.bridge.Catalog?.toolLabel?.(m.toolKind) || this.itemLabel(m.itemId) : this.itemLabel(m.itemId);
    const locations = m.stockNodeIds.length;
    const then = this.pin ? '当时' : '';
    const info = `${label} · ${then}持有 ${m.owned}/需求 ${m.needed}${unit} · 机器缓存 ${m.machineOwned}${unit} · ${locations} 处库存`;
    return `<div class="gt3d-chk-mat" data-gt3d-item="${id}" data-recipe-item="${id}">
      <button class="ca-link" data-lookup="${id}" ${hint(`${label} · ${then}持有 ${m.owned}/需求 ${m.needed}${unit}`, info + ' · 查配方')}>
        ${this.itemIcon(m.itemId)}<span class="ca-mat-info ${m.missing ? 'ca-lack' : ''}">
          <b>${esc(label)}</b>
          <span>${then}${m.missing ? '缺 ' + formatCount(m.missing) : (then ? '已齐 ' : '✓ ') + formatCount(m.needed)}${unit}</span>
          ${stockBar(m.owned, m.needed)}
        </span>
      </button>
      ${locations || this.pin ? `<button data-find-item="${id}" ${hint(this.pin ? '查本地库存' : `查库存 · ${locations} 处`)}>${glyph('locate')}</button>` : ''}
      ${!m.isTool && m.expandable ? `<button data-pick-rec="${id}" ${hint(`${m.stopped ? '重展' : '展开'} · ${m.recipeCount} 条配方`)}>${m.stopped ? '重展' : glyph('split')}</button>` : ''}
      ${this.showStock && !m.isTool ? `<button data-sky="material" data-item="${id}" aria-haspopup="dialog">✧ 看来路</button>` : ''}
      ${this.showStock ? `<span class="ca-stock-info">${then}持有 / 需求　${m.owned}/${m.needed}${unit}${m.machineOwned ? ` · 机内 ${m.machineOwned}${unit}` : ''}${locations ? ` · ${locations} 处` : ''}</span>` : ''}
    </div>`;
  }

  private renderStepRow(s: ChecklistStep, local?: LocalAction): string {
    const pin = this.pin;
    const then = pin ? '当时' : '';
    const receipt = pin?.receipts.get(s.recipeId);
    const checked = pin ? this.activePlan.checkedSteps.includes(s.recipeId) : s.manualChecked;
    const unit = this.bridge.ITEMS[s.itemId]?.fluid ? ' mB' : '';
    const id = esc(s.itemId), rid = esc(s.recipeId), name = this.itemLabel(s.itemId);
    const feedOpen = this.expandedStepFeeds.has(s.recipeId);
    const devices = pin ? local?.machines.length ?? 0 : s.deployedMachineIds.length;
    const machine = !pin && s.status === 'machine' && s.recipe.machine;
    const machineIcon = machine && this.bridge.ITEMS[machine] ? this.itemIcon(machine) : '';
    const state = pin ? `计划 ${formatCount(s.batches)}批` :
      { done: '完成', ready: '可做', blocked: '缺料', machine: devices ? '机器' : '无设备' }[s.status];
    const facts = [s.machineLabel, `${s.batches} 批`, ...recipeFacts(s.recipe), `${then}持有 ${s.ownedOutput}${unit}`];
    if (!pin && s.status === 'blocked') {
      const reason = this.bridge.Game.craftError?.(s.recipe, 1, this.currentDim());
      if (reason) facts.push(reason);
    }
    if (s.isManual) facts.push(`${then}可做 ${s.craftableBatches}/${s.batches} 批`);
    else if (!pin) facts.push(`${devices} 台设备`);
    const n = pin ? local?.batches ?? 0 : s.isManual && s.canCraftNow ? Math.min(999, s.craftableBatches) : 0;
    const order = pin ? !local?.issue : this.bridge.factoryRecipePicker || this.bridge.openCatalogOrder;
    const repeat = receipt ? (s.isManual ? '再做前请核对库存' : '再下单前请核对设备') : '';
    const live = local && (local.issue || (n ? `可手作 ${n} 批` : `${devices} 台设备`));
    return `<div class="gt3d-chk-step st-${pin ? 'pinned' : s.status}" data-step-rid="${rid}" data-gt3d-item="${id}" data-recipe-item="${id}">
      <div class="gt3d-chk-step-main">
        <input type="checkbox" data-step-check="${rid}" ${checked ? 'checked' : ''} ${pin?.stale ? 'disabled' : ''} ${hint((pin ? '手动记号（不代表交付）· ' : '标记完成（仅记录进度，不消耗材料）· ') + name)}>
        <button data-toggle-feed="${rid}" aria-expanded="${feedOpen}" ${hint(`${name} · 喂料与详情`, `${name} ×${s.outputQty}${unit} · ${state} · 喂料与详情 · ${facts.join(' · ')}`)}>
          ${this.itemIcon(s.itemId)}<b>${esc(name)}</b><strong>×${formatCount(s.outputQty)}${unit}</strong>
          <span class="ca-badge">${machineIcon}${state}</span>${glyph('down')}
        </button>
        ${n ? `<button class="primary" data-craft-step="${rid}" data-craft-n="${n}" ${hint(`${repeat}${pin ? '本地' : ''}合成 ${name} × ${n} 批`)}>${receipt ? '再做' : '合成'} ${n}批</button>` : ''}
        ${devices ? `<button data-loc-step="${rid}" ${hint(`定位机器 · ${devices} 台`)}>${glyph('locate')}</button>` : ''}
        ${devices && order ? `<button class="primary" data-order-rec="${rid}" data-order-batches="${pin ? 1 : s.batches}" ${hint(`下单 ${name} · ${pin ? 1 : s.batches} 批`)}>下单</button>` : ''}
      </div>
      ${receipt ? `<div class="ca-receipt" role="status">${esc(receipt)} · ${repeat}</div>` : ''}
      ${feedOpen ? `<div class="gt3d-chk-feed">
        <div class="ca-step-facts">${esc(facts.join(' · '))}</div>
        ${s.inputs.length ? `<b>${then}喂料</b>` : ''}${s.inputs.map(inp => {
          const u = inp.isFluid ? ' mB' : '';
          return `<button class="${inp.owned < inp.needed ? 'ca-lack' : ''}" data-find-item="${esc(inp.itemId)}" data-gt3d-item="${esc(inp.itemId)}" ${hint(`查库存 · ${this.itemLabel(inp.itemId)} · ${then}持有 ${inp.owned}/需要 ${inp.needed}${u}`)}>
            ${this.itemIcon(inp.itemId)}${esc(this.itemLabel(inp.itemId))} ${formatCount(inp.owned)}/${formatCount(inp.needed)}${u}
          </button>`;
        }).join('')}
        ${live ? `<div class="ca-pin-live"><span class="ca-pin-stock">本地</span> · ${esc(live)}</div>` : ''}
        <div class="ca-step-actions">
          <button data-sky="step" data-item="${id}" data-rid="${rid}" aria-haspopup="dialog">✧ 星图</button>
          ${s.altRecipeCount > 1 ? `<button data-pick-rec="${id}">${glyph('swap')}换配方 ${s.altRecipeCount}</button>` : ''}
          <button data-stop-item="${id}" ${hint('停止拆解上游')}>视为原料</button>
        </div>
      </div>` : ''}
    </div>`;
  }

  private handleBodyChange(e: Event): void {
    const t = e.target as HTMLInputElement | null;
    if (!t) return;
    if (this.resetOnImport()) { this.refresh(true); return; }
    if (t.dataset.tqty) {
      if (this.blockEdit()) { t.value = t.defaultValue; return; }
      const itemId = t.dataset.tqty;
      const val = Math.max(1, Math.floor(Number(t.value) || 1));
      const target = this.activePlan.targets.find(x => x.itemId === itemId);
      if (target) {
        target.qty = val;
        this.saveStore();
        this.refresh(true);
      }
    } else if (t.dataset.stepCheck) {
      if (this.pin && routeChanged(this.bridge, this.activePlan, this.pin)) { this.refresh(true); return; }
      const rid = t.dataset.stepCheck;
      const list = this.activePlan.checkedSteps;
      if (t.checked) { if (!list.includes(rid)) list.push(rid); }
      else { this.activePlan.checkedSteps = list.filter(x => x !== rid); }
      this.saveStore();
      this.refresh(true);
    }
  }

  private handleBodyClick(e: Event): void {
    if (this.resetOnImport()) { this.refresh(true); return; }
    if ((e.target as Element).closest('[data-tqty],[data-trem],[data-pick-rec],[data-stop-item]') && this.blockEdit()) return;
    const sky = (e.target as Element).closest<HTMLElement>('[data-sky]');
    if (sky) {
      const id = sky.dataset.item!;
      this.openStars(id, sky);
      return;
    }
    if ((e.target as Element).closest('[data-stock]')) {
      this.showStock = !this.showStock;
      this.refresh(true);
      return;
    }
    const key = (e.target as Element).closest<HTMLElement>('[data-section]')?.dataset.section;
    if (key) {
      this.sections.set(this.mini + key, !this.isExpanded(key));
      this.refresh(true);
      this.bodyEl.querySelector<HTMLButtonElement>('[data-section="' + key + '"]')?.focus({ preventScroll: true });
      return;
    }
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
      this.stopExpansion(id);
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
      Array.from(this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-toggle-feed]'))
        .find(button => button.dataset.toggleFeed === rid)?.focus({ preventScroll: true });
      return;
    }
    if (this.pin) {
      this.handlePinnedAction(this.pin, el);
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

  private handlePinnedAction(pin: ChecklistPin, el: HTMLElement) {
    const rid = el.dataset.craftStep || el.dataset.locStep || el.dataset.orderRec;
    const step = pin.solved.steps.find(s => s.recipeId === rid);
    const dim = this.currentDim();
    if (!step || dim !== this.renderedDim || routeChanged(this.bridge, this.activePlan, pin)) {
      this.refresh(true);
      this.feedback(pin.stale ? STALE : '世界已变化，请重新核对', false);
      return;
    }
    const action = localAction(this.bridge, dim, step, this.visiting());
    const n = Number(el.dataset.craftN);
    if ((!el.dataset.locStep && action.issue) || (el.dataset.craftStep ? !n || n > action.batches : !action.machines.length)) {
      this.refresh(true);
      this.feedback(action.issue || '本地库存或设备已变化，请重新核对', false);
      return;
    }
    if (!el.dataset.craftStep) {
      this.openMachineChooser(step.recipeId, el.dataset.locStep ? 'locate' : 'order', 1, el);
      return;
    }
    if (pin.receipts.has(step.recipeId) && !el.dataset.confirm) {
      const label = el.dataset.craftTip!;
      el.addEventListener('blur', () => {
        delete el.dataset.confirm;
        el.textContent = `再做 ${n}批`;
        setHint(el, label);
      }, { once: true });
      el.dataset.confirm = '1';
      el.textContent = `确认 ${n}批`;
      setHint(el, `此前已操作，请核对库存后确认再做 ${n} 批`);
      this.feedback('此前已操作，请核对库存后再确认', false);
      return;
    }
    const stats = () => (this.bridge.Game.state.stats as { crafted: number }).crafted;
    const before = stats();
    const result = makeManual(this.bridge, dim, this.bridge.RECIPE_BY_ID![step.recipeId], n, this.visiting());
    const ok = result.ok && stats() === before + n;
    const text = ok ? `刚手作 ${n} 批` : (!result.ok && result.msg) || '手作结果未确认，请核对库存';
    pin.receipts.set(step.recipeId, text);
    this.refresh(true);
    this.feedback(text, ok);
  }

  private executeCraftStep(rid: string, batches: number): void {
    if (this.visiting()) return;
    const r = this.bridge.RECIPE_BY_ID?.[rid];
    if (!r || typeof this.bridge.Game.craft !== 'function') {
      this.bridge.notify?.('当前版本未暴露 Game.craft 接口');
      return;
    }
    const dim = this.currentDim();
    const result = makeManual(this.bridge, dim, r, batches, this.visiting());
    this.refresh(true);
    this.feedback(result.ok ? `✓ ${this.itemLabel(r.out)} × ${batches * (recipeOutputsMap(r)[r.out] || r.n || 1)}` : result.msg || '合成失败', result.ok);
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
    this.feedback(totalOps > 0 ? `✓ 完成 ${totalOps} 步` : '暂无就绪工序', totalOps > 0);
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
          ${ins.slice(0, 6).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc(k)}" data-recipe-item="${esc(k)}" ${hint(this.itemLabel(k) + ' · R/U 查配方')}>${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join('')}
          <span class="gt3d-recipe-arrow">→</span>
          ${outs.slice(0, 3).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc(k)}" data-recipe-item="${esc(k)}" ${hint(this.itemLabel(k) + ' · R/U 查配方')}>${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join('')}
        </div>
      </button>`;
    };

    this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(itemId)}
          <strong>${esc(this.itemLabel(itemId))} · 路线 ${candidates.length}</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" ${hint('关闭选择器')} style="margin-left:auto;padding:2px 7px;font-size:11px">×</button>
        </div>
        <div class="gt3d-chk-pick-list">
          <button type="button" class="gt3d-chk-pick-row ${isStopped ? 'active' : ''}" data-choose-item="${esc(itemId)}" data-choose-stop="1">
            <div class="meta"><b>视为原料</b></div>
            <div class="sub">从库存取用，停止拆解</div>
          </button>
          ${candidates.slice(0, 30).map(rowHtml).join('')}
        </div>
      </div>
    `;
    this.pickerOverlayEl.classList.add('open');
  }

  /** 机器选择器（多台同类机器时，直观展示每台机器内的流体溶液、电路号、命名与运行状态，匹配所需流体的自动置顶标绿） */
  private openMachineChooser(recipeId: string, action: 'locate' | 'order', batches: number, trigger?: HTMLElement): void {
    if (this.visiting()) return;
    const r = this.bridge.RECIPE_BY_ID?.[recipeId];
    if (!r) return;
    const dim = this.currentDim();
    const ids = findDeployedMachinesForRecipe(this.bridge, dim, r);
    if (!ids.length) {
      this.bridge.notify?.('当前维度没有已部署且可运行此配方的机器');
      return;
    }
    // 固定时即使只有一台也要先看设备与订单，再明确确认一批。
    const pin = trigger && this.pin;
    if (ids.length === 1 && (!pin || action === 'locate')) {
      this.dispatchMachineAction(ids[0], recipeId, action, batches);
      return;
    }
    if (pin && trigger) {
      const choices = ids.map(id => inspectMachine(this.bridge, dim, id, r)).filter((d): d is MachineChoice => !!d);
      this.machinePreview = { pin, dim, rid: recipeId, choices, trigger };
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
      const choice = this.machinePreview?.choices.find(d => d.id === id);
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
            return `<span class="gt3d-mfluid-pill ${hit ? 'hit' : ''}" data-gt3d-item="${esc(f.fluidId)}" data-recipe-item="${esc(f.fluidId)}" ${hint(this.itemLabel(f.fluidId) + ' · R/U 查配方')}>${this.itemIcon(f.fluidId)}<span>${esc(this.itemLabel(f.fluidId))}</span><b>${formatCount(Math.round(f.n))} mB</b></span>`;
          }).join('')
        : '<span class="sub">内部无流体</span>';
      return `<div class="gt3d-chk-pick-row ${matchedFluid ? 'active' : ''}" data-gt3d-item="${esc(dev.type)}" data-recipe-item="${esc(dev.type)}" data-mchoose-id="${esc(id)}" data-mchoose-rid="${esc(recipeId)}" data-mchoose-act="${action}" data-mchoose-n="${batches}">
        <div class="meta">
          ${this.itemIcon(dev.type)}
          <b>${esc(title)}</b>
          ${matchedFluid ? '<span class="gt3d-step-st ready">含所需流体</span>' : ''}
          ${circuit !== undefined && circuit !== null ? `<span class="gt3d-recipe-pill" style="${circuitMatch ? 'border-color:var(--ca-accent);color:var(--ca-accent);background:var(--ca-well)' : ''}">电路 ${circuit}</span>` : ''}
          <span class="sub" style="margin-left:auto">${esc(choice?.status ?? ((dev.paused ? '已暂停' : dev.status || '待机') + ' · 订单 ' + orderCnt))}</span>
        </div>
        <div class="flow">${fluidChips}</div>
        <div class="ca-row">
          ${pin && (!choice || choice.reason) ? `<span class="ca-lack">${esc(choice?.reason || '设备不可用')}</span>` :
            `<button type="button" class="gt3d-mini-btn ${action === 'order' ? 'primary' : ''}" data-mbtn-act="order">${pin ? (choice?.list.length ? '排队' : '下单') + ' 1 批' : '下单'}</button>`}
          <button type="button" class="gt3d-mini-btn ${action === 'locate' ? 'primary' : ''}" data-mbtn-act="locate">定位</button>
        </div>
      </div>`;
    }).join('');

    const receipt = pin?.receipts.get(recipeId);
    const reqDesc = reqFluids.size
      ? ` · 配方需要：${[...reqFluids].map(f => this.itemLabel(f)).join('、')}`
      : '';
    this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(r.out)}
          <strong>选择机器（${ids.length} 台${esc(reqDesc)}）${pin ? ' · 输出到机器' : ''}</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" ${hint('关闭选择器')} style="margin-left:auto">×</button>
        </div>
        <div class="gt3d-chk-pick-list">${receipt ? `<b class="ca-lack">${esc(receipt)}，请先核对设备</b>` : ''}${rowsHtml}</div>
      </div>
    `;
    this.pickerOverlayEl.classList.add('open');
    if (pin) {
      for (const el of this.rootEl.children) if (el !== this.pickerOverlayEl) (el as HTMLElement).inert = true;
      this.pickerOverlayEl.querySelector<HTMLElement>('[data-pick-close]')?.focus();
    }
  }

  private closePicker(restore = false) {
    this.pickerOverlayEl.classList.remove('open');
    const preview = this.machinePreview;
    if (!preview) return;
    this.machinePreview = undefined;
    this.pickerOverlayEl.replaceChildren();
    for (const el of this.rootEl.children) (el as HTMLElement).inert = false;
    if (restore) {
      const button = preview.trigger.isConnected ? preview.trigger :
        this.bodyEl.querySelector<HTMLElement>(`[data-toggle-feed="${CSS.escape(preview.rid)}"]`);
      button?.focus({ preventScroll: true });
    }
  }

  private previewValid(preview: NonNullable<CraftingChecklistUI['machinePreview']>) {
    const { pin, rid, choices, dim } = preview;
    const recipe = this.bridge.RECIPE_BY_ID?.[rid];
    if (!recipe || pin !== this.pin || pin.stale || dim !== this.currentDim() || this.visiting()) return false;
    const ids = findDeployedMachinesForRecipe(this.bridge, dim, recipe);
    return ids.length === choices.length && choices.every(old => {
      const now = inspectMachine(this.bridge, dim, old.id, recipe);
      return ids.includes(old.id) && now && now.dev === old.dev && now.stamp === old.stamp && now.reason === old.reason &&
        now.status === old.status && now.fluids.join() === old.fluids.join() &&
        now.list.every((o, i) => old.list[i] === o);
    });
  }

  private submitPinnedMachine(id: string, action: 'locate' | 'order') {
    const preview = this.machinePreview!;
    const { pin, rid, choices, dim } = preview;
    const choice = choices.find(d => d.id === id);
    this.closePicker(true);
    if (!choice || !this.previewValid(preview) || routeChanged(this.bridge, this.activePlan, pin)) {
      this.refresh(true);
      this.feedback(pin.stale ? STALE : '设备或世界已变化，请重新选择', false);
      return;
    }
    if (action === 'locate') { focusBoard2D(this.bridge, id); return; }
    const result = submitOrder(this.bridge, dim, this.bridge.RECIPE_BY_ID![rid], choice);
    const text = typeof result === 'string' ? result :
      (choice.list.length ? '已排队' : '已接单') + ' 1 批，未确认交付';
    pin.receipts.set(rid, text);
    this.refresh(true);
    this.feedback(text, typeof result !== 'string');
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

  private stopExpansion(id: string) {
    const plan = this.activePlan;
    if (!plan.stopItems.includes(id)) plan.stopItems.push(id);
    delete plan.recipeOverrides[id];
    const target = plan.targets.find(t => t.itemId === id);
    if (target) delete target.recipeId;
  }

  private handlePickerClick(e: Event): void {
    if (this.resetOnImport()) { this.refresh(true); return; }
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === this.pickerOverlayEl || t.closest('[data-pick-close]')) {
      this.closePicker(true);
      return;
    }
    const mRow = t.closest<HTMLElement>('[data-mchoose-id]');
    if (mRow) {
      const btnAct = t.closest<HTMLElement>('[data-mbtn-act]')?.dataset.mbtnAct as 'locate' | 'order' | undefined;
      const act = btnAct || (mRow.dataset.mchooseAct as 'locate' | 'order') || 'order';
      const id = mRow.dataset.mchooseId!;
      if (this.machinePreview) {
        if (btnAct) this.submitPinnedMachine(id, btnAct);
        return;
      }
      const rid = mRow.dataset.mchooseRid!;
      const n = Math.max(1, Math.floor(Number(mRow.dataset.mchooseN) || 1));
      this.pickerOverlayEl.classList.remove('open');
      this.dispatchMachineAction(id, rid, act, n);
      return;
    }
    const row = t.closest<HTMLElement>('[data-choose-item]');
    if (!row || this.blockEdit()) return;
    const itemId = row.dataset.chooseItem!;
    const plan = this.activePlan;
    if (row.dataset.chooseStop) {
      this.stopExpansion(itemId);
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
    if (this.gameState !== this.bridge.Game.state) return null;
    return this.pin ? structuredClone(this.pin.solved) : this.lastSolved;
  }
}
