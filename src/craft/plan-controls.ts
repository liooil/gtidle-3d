import type { CraftingPlanSpec } from './checklist-engine';
import { glyph, hint, setHint } from './presentation';

export const planControlsHtml = `
  <div class="gt3d-plan-bar gt3d-chk-hide-mini">
    <button type="button" class="gt3d-chk-sel" id="gt3d-chk-plan-sel" aria-haspopup="menu"
      aria-expanded="false" aria-controls="gt3d-plan-actions">
      ${glyph('plan')}<strong></strong><span></span>${glyph('down')}
    </button>
    <button type="button" class="gt3d-btn" id="gt3d-chk-pin" aria-pressed="false" ${hint('固定此刻的清单需求')}>${glyph('unlock')}</button>
    <div id="gt3d-plan-actions" role="menu" aria-label="切换与管理计划" hidden>
      <div class="gt3d-plan-list" role="group" aria-label="合成计划"></div>
      <div class="gt3d-plan-commands" role="group" aria-label="计划操作">
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-new" aria-haspopup="dialog" ${hint('新建计划')}><b aria-hidden="true">＋</b>新建计划</button>
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-ren" aria-haspopup="dialog" ${hint('重命名当前计划')}>重命名</button>
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-del" aria-haspopup="dialog"></button>
      </div>
    </div>
  </div>
  <dialog id="gt3d-plan-dialog" class="gt3d-chk-pick-box" aria-modal="true"
    aria-labelledby="gt3d-plan-title" aria-describedby="gt3d-plan-description">
    <h2 id="gt3d-plan-title"></h2>
    <p id="gt3d-plan-description"></p>
    <input type="text" aria-label="计划名称" autocomplete="off" aria-describedby="gt3d-plan-description gt3d-plan-error">
    <div id="gt3d-plan-error" role="alert"></div>
    <footer>
      <button type="button" class="gt3d-btn" data-cancel>取消</button>
      <button type="button" class="gt3d-btn" data-accept></button>
    </footer>
  </dialog>`;

export type PlanAction = 'new' | 'rename' | 'delete' | 'clear';

export class PlanControls {
  private trigger: HTMLButtonElement;
  private list: HTMLElement;
  private actions: HTMLElement;
  private dialog: HTMLDialogElement;
  private remove: HTMLButtonElement;
  private plans: readonly CraftingPlanSpec[] = [];
  private current!: CraftingPlanSpec;
  private composing = false;

  constructor(root: HTMLElement, switchPlan: (id: string) => void,
    private apply: (action: PlanAction, name: string) => void) {
    this.trigger = root.querySelector('#gt3d-chk-plan-sel')!;
    this.list = root.querySelector('.gt3d-plan-list')!;
    this.actions = root.querySelector('#gt3d-plan-actions')!;
    this.dialog = root.querySelector('#gt3d-plan-dialog')!;
    this.remove = root.querySelector('#gt3d-chk-del')!;
    this.dialog.addEventListener('compositionstart', () => { this.composing = true; });
    this.dialog.addEventListener('compositionend', () => { this.composing = false; });
    this.trigger.onclick = () => {
      if (!this.closeMenu(true)) this.openMenu();
    };
    this.trigger.onkeydown = e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      e.stopPropagation();
      this.openMenu(e.key === 'ArrowUp');
    };
    this.list.onclick = e => {
      const item = (e.target as Element).closest<HTMLButtonElement>('[role=menuitemradio]');
      if (!item) return;
      this.closeMenu(true);
      if (item.value !== this.current.id) switchPlan(item.value);
    };
    this.actions.onkeydown = e => {
      if (e.key === 'Tab') {
        // 从触发器继续正常的 Tab 顺序，不让隐藏的菜单项截留焦点。
        this.closeMenu(true);
        return;
      }
      const buttons = [...this.actions.querySelectorAll('button')];
      const i = buttons.indexOf(e.target as HTMLButtonElement);
      let next: number;
      switch (e.key) {
        case 'Home': next = 0; break;
        case 'End': next = buttons.length - 1; break;
        case 'ArrowDown': case 'ArrowRight': next = (i + 1) % buttons.length; break;
        case 'ArrowUp': case 'ArrowLeft': next = (i + buttons.length - 1) % buttons.length; break;
        default: return;
      }
      e.preventDefault();
      e.stopPropagation();
      buttons[next].focus();
    };
    // 菜单在文档流中展开。等点击目标确定后再收起，避免按下时移走搜索框。
    window.addEventListener('click', e => {
      const target = e.target as Node;
      if (!this.actions.hidden && !this.trigger.contains(target) && !this.actions.contains(target)) this.closeMenu();
    }, true);
    root.querySelector<HTMLButtonElement>('#gt3d-chk-new')!.onclick = () => this.edit('new');
    root.querySelector<HTMLButtonElement>('#gt3d-chk-ren')!.onclick = () => this.edit('rename');
    this.remove.onclick = () => this.edit(this.plans.length === 1 ? 'clear' : 'delete');
  }

  sync(plans: readonly CraftingPlanSpec[], active: CraftingPlanSpec) {
    this.current = active;
    this.plans = plans;
    this.trigger.value = active.id;
    this.trigger.querySelector('strong')!.textContent = active.name;
    this.trigger.querySelector('span')!.textContent = `${active.targets.length} 项`;
    setHint(this.trigger, `${active.name} · ${active.targets.length} 项 · 切换或管理计划`);
    this.list.replaceChildren(...plans.map(p => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.value = p.id;
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-checked', String(p === active));
      button.innerHTML = glyph('done') + '<strong></strong><span>' + p.targets.length + ' 项</span>';
      button.querySelector('strong')!.textContent = p.name;
      return button;
    }));
    this.remove.textContent = plans.length === 1 ? '清空清单' : '删除计划';
    setHint(this.remove, plans.length === 1 ? '清空清单，保留计划' : '删除当前计划');
  }

  private openMenu(last = false) {
    this.actions.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    const current = this.list.querySelector<HTMLButtonElement>('[aria-checked=true]')!;
    (last ? this.remove : current).focus();
  }

  closeMenu(restore = false) {
    if (this.actions.hidden) return false;
    this.actions.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    if (restore) this.trigger.focus();
    return true;
  }

  close() {
    this.closeMenu();
    this.dialog.close();
  }

  private edit(action: PlanAction) {
    this.closeMenu(true);
    const dialog = this.dialog;
    const input = dialog.querySelector('input')!;
    const error = dialog.querySelector<HTMLElement>('[role=alert]')!;
    const cancel = dialog.querySelector<HTMLButtonElement>('[data-cancel]')!;
    const accept = dialog.querySelector<HTMLButtonElement>('[data-accept]')!;
    const plan = this.current;
    const destructive = action === 'delete' || action === 'clear';
    const title = { new: '新建计划', rename: '重命名计划', delete: '删除计划', clear: '清空清单' }[action];
    dialog.querySelector('h2')!.textContent = title;
    dialog.querySelector('p')!.textContent = destructive
      ? `「${plan.name}」含 ${plan.targets.length} 个目标。` + (action === 'clear'
        ? '将清空目标、配方设置和工序记录，保留计划名称。此操作无法撤销。'
        : '将删除整个计划及其工序记录。此操作无法撤销。')
      : '请输入 1–32 个字符，名称不能与其他计划重复。';
    accept.textContent = destructive ? title : action === 'new' ? '创建' : '保存';
    accept.classList.toggle('danger', destructive);
    input.hidden = destructive;
    input.autofocus = !destructive;
    cancel.autofocus = destructive;
    const names = new Set(this.plans.filter(p => action === 'new' || p !== plan).map(p => p.name.trim()));
    input.value = plan.name;
    if (action === 'new') {
      let n = this.plans.length + 1;
      while (names.has(`计划 ${n}`)) n++;
      input.value = `计划 ${n}`;
    }
    const validate = () => {
      const name = input.value.trim();
      const message = destructive ? '' : !name ? '请输入计划名称' : [...name].length > 32
        ? '计划名称最多 32 个字符' : names.has(name) ? '已有同名计划，请换个名称' : '';
      error.textContent = message;
      input.setAttribute('aria-invalid', String(!!message));
      accept.disabled = !!message;
    };
    input.oninput = validate;
    validate();
    this.composing = false;
    cancel.onclick = () => dialog.close();
    accept.onclick = () => {
      if (this.composing || !dialog.open) return;
      validate();
      if (accept.disabled) return;
      dialog.close();
      this.apply(action, input.value.trim());
    };
    dialog.onclick = e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    };
    const first = destructive ? cancel : input;
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing || this.composing || e.keyCode === 229) return;
      if (e.key === 'Enter' && e.target === input) {
        e.preventDefault();
        accept.click();
      } else if (e.key === 'Tab') {
        const last = accept.disabled ? cancel : accept;
        if (e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    dialog.showModal();
    first.focus();
    if (!destructive) input.select();
  }
}
