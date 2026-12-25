import type { GtIdleLiveBridge } from './bridge';
import { rows, text } from './live-dom';
import {
  matchesOrder, orderContext, orderHint, orderSlots, orderSummary, orderTarget,
  type OrderDevice, type OrderTarget,
} from './machine-orders';

interface PanelHost {
  recipe: (id: string, title: string, preview?: Pick<OrderDevice, 'type' | 'config'>) => string;
  dialog: (trigger: () => void) => void;
  notify: (message: string) => void;
  leave: () => void;
}

let panelId = 0;

// 仅替换内容已变化的配方、图标或操作区，订单计数更新不动按钮和焦点。
function markup(el: HTMLElement, html: string) {
  if (html === fragments.get(el)) return;
  fragments.set(el, html);
  el.innerHTML = html;
}
const fragments = new WeakMap<HTMLElement, string>();

export class MachineOrderPanel {
  private readonly prefix = `gt3d-orders-${++panelId}`;
  private expanded = false;
  private selected = 0;
  private menu: OrderTarget | null = null;
  private confirming = false;
  private displayed: (OrderTarget | null)[] = [];
  private lastSignature = '';

  constructor(private root: HTMLElement, private id: string, private bridge: GtIdleLiveBridge, private host: PanelHost) {
    root.className = 'gt3d-orders';
    root.innerHTML = `
      <div class="oq-head">
        <button type="button" data-oq="toggle" aria-controls="${this.prefix}"></button>
        <button type="button" data-oq="add">＋ 添加</button>
      </div>
      <div class="oq-list" id="${this.prefix}"></div>
      <div class="oq-next"></div>
      <div class="oq-notice"></div>
      <div class="oq-special"></div>`;
    root.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button[data-oq]');
      if (!button || button.disabled) return;
      const row = button.closest<HTMLElement>('[data-row-key]');
      this.act(button.dataset.oq!, Number(row?.dataset.rowKey ?? 0));
    });
    root.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || (!this.menu && !this.expanded)) return;
      e.stopPropagation();
      e.preventDefault();
      this.act(this.menu ? 'back' : 'toggle', this.selected);
    });
  }

  private name(recipe: string) {
    const output = this.bridge.RECIPE_BY_ID?.[recipe]?.out;
    return output ? this.bridge.ITEMS[output]?.name || output : recipe;
  }

  private destination(output?: string) {
    if (!output || output === 'machine') return '机器输出格';
    if (output === 'inventory') return '随身库存';
    const c = this.bridge.Game.state.containers.find(c => c.id === output);
    return c ? c.label || `${this.bridge.ITEMS[c.type]?.name ?? c.type} #${this.bridge.Game.containerNumber?.(c) ?? c.id}` : output;
  }

  private resetMenu() {
    this.menu = null;
    this.confirming = false;
  }

  private stale() {
    this.resetMenu();
    this.host.notify('订单已变化，请重新选择。');
  }

  sync(d: OrderDevice) {
    const ctx = orderContext(d, this.bridge);
    const manual = ctx.kind === 'manual';
    if (this.menu && (!manual || !matchesOrder(d, this.menu))) this.stale();
    // 独立于库存签名和逐帧加工进度。订单即使同配方同数量，也可能已经换了一批。
    const selectedOrder = this.selected && this.displayed[this.selected]?.order;
    if (selectedOrder) this.selected = (d.queue?.indexOf(selectedOrder) ?? -1) + 1;
    if (!this.expanded) this.selected = 0;
    const job = ctx.kind === 'prepaid' ? ctx.job : null;
    const signature = JSON.stringify([
      job ? [job.recipe, job.n, job.completed, job.blocked, job.stopAt, job.machineOutput] : ctx,
      d.order, d.queue, d.pendingOrder, d.output, d.paused, d.config, d.active?.recipe, d.active?.total, d.active?.euRate,
      this.expanded, this.selected, this.menu?.position, this.confirming,
      this.menu && this.destination(this.menu.output),
    ]);
    if (signature === this.lastSignature && this.displayed.every(t => !t ||
      t.order === (t.position ? d.queue?.[t.index] : d.order))) return;
    this.lastSignature = signature;
    const get = (selector: string) => this.root.querySelector<HTMLElement>(selector)!;
    const focus = this.root.contains(document.activeElement);
    get('.oq-head').hidden = get('.oq-list').hidden = !manual;
    const notice = get('.oq-notice');
    const special = get('.oq-special');
    const next = get('.oq-next');
    next.hidden = !manual || this.expanded || !d.queue?.length;
    if (!manual) {
      this.displayed = [];
      get('.oq-list').replaceChildren();
      let message = '', link = '', recipe = d.active?.recipe || d.order?.recipe;
      if (ctx.kind === 'prepaid') {
        const j = ctx.job;
        recipe = j.recipe;
        message = `制造任务 · ${this.name(j.recipe)} · 已完成 ${j.completed ?? 0}/${j.n} 次 · ${j.machineOutput ? '机器输出格' : '送库存'}`;
        if (j.stopAt) message += ' · 本次后停止';
        if (j.blocked) message += ` · ${j.blocked}`;
        message += ' · 任务期间不可下单';
      } else if (ctx.kind === 'group') {
        message = `由设备组 ${ctx.name ?? ''} 分配订单 · 工厂 / 设备`;
        link = '<button type="button" data-oq="group">查看设备组</button>';
      } else if (ctx.kind === 'auto') {
        message = d.paused ? '自动运行已暂停' : '按输入自动运行 · 无手动订单';
        if (ctx.canView && this.bridge.factoryRecipePicker) link = '<button type="button" data-oq="view">查看配方</button>';
      } else if (ctx.kind === 'smeltery' && this.bridge.factoryRecipePicker) {
        link = '<button type="button" data-oq="smeltery">匠魂熔炼与浇铸</button>';
      }
      text(notice, message);
      markup(special, link + (recipe && recipe !== 'boil' ? this.host.recipe(recipe, '当前配方', ctx.kind === 'prepaid' ? undefined : d) : ''));
      this.root.hidden = !message && !special.childElementCount;
      return;
    }
    this.root.hidden = false;
    markup(special, '');
    const model = orderSlots(d, ctx.limit);
    const toggle = get('[data-oq=toggle]');
    text(toggle, `${this.expanded ? '▾' : '▸'} 订单队列  ${model.count}/${ctx.limit}`);
    toggle.setAttribute('aria-expanded', String(this.expanded));
    const add = get('[data-oq=add]') as HTMLButtonElement;
    add.disabled = model.full || !this.bridge.factoryRecipePicker;
    text(add, model.full ? '队列已满' : add.disabled ? '下单不可用' : '＋ 添加');
    text(notice, model.pending ? `待切换配方 · ${this.name(model.pending)}（当前批次完成后生效）` : '');
    const first = d.queue?.[0];
    if (first && !next.hidden) {
      const more = (d.queue?.length ?? 0) - 1;
      text(next, `${first.runNext ? '下一批优先' : '排队首位'} · ${this.name(first.recipe)}${more ? ' · 另有 ' + more + ' 单' : ''}`);
    }
    this.displayed = model.slots.map(s => orderTarget(d, s.position));
    const visible = this.expanded ? model.slots : model.slots.filter(s => !s.position && s.order);
    rows(get('.oq-list'), visible, s => String(s.position), s => {
      const el = document.createElement('div');
      const key = this.prefix + '-' + s.position;
      el.innerHTML = `<div class="oq-row">
        <button type="button" data-oq="select" aria-controls="${key}">
          <b></b><i></i><strong></strong><small></small>
        </button>
        <button type="button" data-oq="more" aria-controls="${key}-actions">•••</button>
      </div>
      <div class="oq-detail" id="${key}"></div>
      <div class="oq-actions" id="${key}-actions"></div>`;
      return el;
    }, (el, s) => {
      const { order, position, status } = s;
      const selected = !!order && position === this.selected;
      const activeMenu = position === this.menu?.position;
      const main = el.querySelector<HTMLButtonElement>('[data-oq=select]')!;
      const more = el.querySelector<HTMLButtonElement>('[data-oq=more]')!;
      const out = order && this.bridge.RECIPE_BY_ID?.[order.recipe]?.out;
      const name = order ? this.name(order.recipe) : '空槽 · 添加订单';
      el.dataset.state = !order ? 'empty' : !position ? 'current' : order.runNext ? 'priority' : 'queued';
      main.disabled = !order && add.disabled;
      main.setAttribute('aria-expanded', String(selected));
      text(main.querySelector('b'), order ? status : '＋');
      const icon = main.querySelector('i')!;
      if (icon.dataset.out !== (out ?? '')) {
        icon.dataset.out = out ?? '';
        icon.innerHTML = out ? this.bridge.itemImage?.(out) ?? '' : '';
      }
      text(main.querySelector('strong'), name);
      text(main.querySelector('small'), order ? orderSummary(order) : '');
      more.hidden = !order;
      more.setAttribute('aria-label', `${status} · ${name} · 订单操作`);
      more.setAttribute('aria-expanded', String(activeMenu));
      const detail = el.querySelector<HTMLElement>('.oq-detail')!;
      const preview = position ? { type: d.type, config: d.config } : d;
      markup(detail, selected ? this.host.recipe(order!.recipe, position ? '排队配方' : '当前配方', preview) : '');
      const actions = el.querySelector<HTMLElement>('.oq-actions')!;
      if (activeMenu && order) this.renderMenu(actions, d, this.menu!);
      else markup(actions, '');
    });
    if (focus && !this.root.contains(document.activeElement)) this.focusRow(this.selected);
  }

  private focusRow(position: number) {
    const row = this.root.querySelector<HTMLButtonElement>(`[data-row-key="${position}"] [data-oq=select]`);
    (row ?? this.root.querySelector<HTMLButtonElement>('[data-oq=toggle]'))?.focus({ preventScroll: true });
  }

  private renderMenu(el: HTMLElement, d: OrderDevice, target: OrderTarget) {
    const { Game, factoryRecipePicker } = this.bridge;
    const { position, order, output } = target;
    const button = (action: string, label: string, disabled = false) =>
      `<button type="button" data-oq="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
    let buttons = '';
    let hint = orderHint(d, order, !position);
    if (this.confirming) {
      const action = position ? '移除' : '取消';
      hint = `${action}「${this.name(order.recipe)}」？${orderSummary(order)}。`;
      if (!position) hint += d.active ? '已投料，将解除暂停并完成当前批次；后续排队订单保留。' : '尚未投料，立即取消并保留后续排队订单。';
      if (!position && d.pendingOrder) hint += '待切换配方也会取消。';
      buttons = button('back', '返回') + button('confirm', '确认' + action);
    } else if (position) {
      buttons = button('priority', '下一批优先', !!order.runNext || !Game.prioritizeMachineOrder)
        + button('remove', '移除订单', !Game.removeMachineQueue);
    } else {
      buttons = button('edit', '修改配方', !factoryRecipePicker);
      if (output && output !== 'machine' && !order.automatic && Game.redirectOrderToMachine) {
        buttons += button('redirect', '改送机器');
      }
      buttons += button('cancel', '取消当前', !Game.cancel);
    }
    markup(el, '<div></div><small></small>' + buttons);
    text(el.firstElementChild, this.confirming ? '' : '输出至 ' + this.destination(output));
    text(el.querySelector('small'), hint);
  }

  private act(action: string, position: number) {
    const { Game, factoryRecipePicker } = this.bridge;
    const d = Game.node(this.id) as OrderDevice | null;
    if (!d) return this.stale();
    const ctx = orderContext(d, this.bridge);
    if (action === 'group' && ctx.kind === 'group') {
      this.host.leave();
      Object.assign(this.bridge.ui, { tab: 'factory', factorySub: '设备', dim: d.dim, boardExpanded: false });
      this.bridge.render();
      document.querySelector('#factory-groups-live')?.scrollIntoView({ block: 'start' });
      return;
    }
    if (action === 'smeltery' && ctx.kind === 'smeltery') {
      this.host.leave();
      factoryRecipePicker?.(this.id);
      return;
    }
    if (action === 'view' && ctx.kind === 'auto' && ctx.canView) {
      this.host.dialog(() => factoryRecipePicker?.(this.id));
      return;
    }
    const refresh = () => this.sync(d);
    const reject = () => { this.stale(); refresh(); };
    if (ctx.kind !== 'manual') return reject();
    if (action === 'toggle' || action === 'back') {
      this.resetMenu();
      if (action === 'toggle') this.expanded = !this.expanded;
      refresh();
      return;
    }
    const target = this.displayed[position];
    if (action === 'add' || (action === 'select' && !target)) {
      if (orderSlots(d, ctx.limit).full || !factoryRecipePicker) return reject();
      this.pickRecipe(factoryRecipePicker);
      return;
    }
    if (!target || !matchesOrder(d, target)) return reject();
    if (action === 'select' || action === 'more') {
      const show = action === 'more' && this.menu?.position !== position;
      this.resetMenu();
      if (action === 'select') this.expanded = true;
      this.selected = position;
      if (show) this.menu = target;
      refresh();
      return;
    }
    // 打开操作区后可能跨过多次刷新，不能使用刷新后的同一槽号代替原目标。
    const menu = this.menu;
    if (!menu || menu.position !== position || !matchesOrder(d, menu)) return reject();
    if (action === 'edit' && !position && factoryRecipePicker) {
      this.resetMenu();
      refresh();
      this.pickRecipe(factoryRecipePicker, menu);
      return;
    }
    if (action === 'cancel' || action === 'remove') {
      this.confirming = true;
      refresh();
      this.root.querySelector<HTMLButtonElement>('[data-oq=back]')?.focus();
      return;
    }
    const { index } = menu;
    let apply: (() => void) | undefined;
    if (action === 'confirm' && this.confirming) {
      if (position && Game.removeMachineQueue) apply = () => Game.removeMachineQueue!(d.id, index);
      if (!position && Game.cancel) apply = () => Game.cancel!(d.id);
    } else if (action === 'priority' && position && !target.order.runNext && Game.prioritizeMachineOrder) {
      apply = () => Game.prioritizeMachineOrder!(d.id, index);
    } else if (action === 'redirect' && !position && Game.redirectOrderToMachine && !menu.order.automatic
      && menu.output && menu.output !== 'machine') {
      apply = () => Game.redirectOrderToMachine!(d.id, menu.output!);
    }
    if (!apply) return reject();
    this.resetMenu();
    this.bridge.attempt(apply);
    const live = Game.node(this.id);
    if (live) this.sync(live as OrderDevice);
  }

  private pickRecipe(picker: NonNullable<GtIdleLiveBridge['factoryRecipePicker']>, edit?: OrderTarget) {
    this.host.dialog(() => {
      picker(this.id, !!edit, false);
      // 原版新增订单时工厂仍在运行。仅保护本次选择器的提交，不接管原生保存流程。
      const dialog = document.querySelector<HTMLDialogElement>('#dialog[open]');
      dialog?.querySelector('#factory-order-confirm')?.addEventListener('click', event => {
        const live = this.bridge.Game.node(this.id) as OrderDevice | null;
        const ctx = live && orderContext(live, this.bridge);
        if (live && ctx?.kind === 'manual' && (edit ? matchesOrder(live, edit) : !orderSlots(live, ctx.limit).full)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dialog.close();
        this.stale();
      }, true);
    });
  }
}
