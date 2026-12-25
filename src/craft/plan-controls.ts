import type { CraftingPlanSpec } from './checklist-engine';
import { glyph, hint, setHint } from './presentation';

export const planControlsHtml = `
  <div class="gt3d-plan-bar gt3d-chk-hide-mini">
    <div class="gt3d-chk-sel">
      <strong aria-hidden="true"></strong><span aria-hidden="true"></span>${glyph('down')}
      <select id="gt3d-chk-plan-sel" ${hint('切换合成计划')}></select>
    </div>
    <div class="gt3d-plan-manage">
      <button type="button" class="gt3d-btn" id="gt3d-chk-manage" aria-expanded="false"
        aria-controls="gt3d-plan-actions" ${hint('管理当前计划')}>管理 ${glyph('down')}</button>
      <div class="gt3d-chk-pick-box" id="gt3d-plan-actions" role="group" aria-label="管理当前计划" hidden>
        <button type="button" class="gt3d-btn" id="gt3d-chk-ren" aria-haspopup="dialog" ${hint('重命名当前计划')}>重命名</button>
        <button type="button" class="gt3d-btn danger" id="gt3d-chk-del" aria-haspopup="dialog"></button>
      </div>
    </div>
    <button type="button" class="gt3d-btn" id="gt3d-chk-new" aria-haspopup="dialog" ${hint('新建计划')}><b aria-hidden="true">＋</b> 新建计划</button>
    <button type="button" class="gt3d-btn" id="gt3d-chk-deduct" ${hint('切换是否扣除当前维度库存', '扣库存')}>扣库存</button>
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
  private select: HTMLSelectElement;
  private manage: HTMLButtonElement;
  private actions: HTMLElement;
  private dialog: HTMLDialogElement;
  private remove: HTMLButtonElement;
  private plans: readonly CraftingPlanSpec[] = [];
  private current!: CraftingPlanSpec;
  private composing = false;

  constructor(root: HTMLElement, switchPlan: (id: string) => void,
    private apply: (action: PlanAction, name: string) => void) {
    this.select = root.querySelector('#gt3d-chk-plan-sel')!;
    this.manage = root.querySelector('#gt3d-chk-manage')!;
    this.actions = root.querySelector('#gt3d-plan-actions')!;
    this.dialog = root.querySelector('#gt3d-plan-dialog')!;
    this.remove = root.querySelector('#gt3d-chk-del')!;
    this.select.onchange = () => {
      this.close();
      switchPlan(this.select.value);
    };
    const group = this.manage.parentElement!;
    const rename = root.querySelector<HTMLButtonElement>('#gt3d-chk-ren')!;
    this.manage.onclick = () => {
      if (this.closeMenu()) return;
      this.actions.hidden = false;
      this.manage.setAttribute('aria-expanded', 'true');
      rename.focus();
    };
    this.dialog.addEventListener('compositionstart', () => { this.composing = true; });
    this.dialog.addEventListener('compositionend', () => { this.composing = false; });
    group.addEventListener('focusout', e => {
      if (!group.contains(e.relatedTarget as Node | null)) this.closeMenu();
    });
    document.addEventListener('pointerdown', e => {
      if (!this.actions.hidden && !group.contains(e.target as Node)) this.closeMenu();
    }, true);
    const create = root.querySelector<HTMLButtonElement>('#gt3d-chk-new')!;
    create.onclick = () => this.edit('new', create);
    rename.onclick = () => this.edit('rename', this.manage);
    this.remove.onclick = () => this.edit(this.plans.length === 1 ? 'clear' : 'delete', this.manage);
  }

  sync(plans: readonly CraftingPlanSpec[], active: CraftingPlanSpec) {
    this.current = active;
    this.plans = plans;
    this.select.replaceChildren(...plans.map(p => new Option(`${p.name} (${p.targets.length})`, p.id, p === active, p === active)));
    const box = this.select.parentElement!;
    box.querySelector('strong')!.textContent = active.name;
    box.querySelector('span')!.textContent = `${active.targets.length} 项`;
    this.remove.textContent = plans.length === 1 ? '清空清单' : '删除计划';
    setHint(this.remove, plans.length === 1 ? '清空清单，保留计划' : '删除当前计划');
  }

  closeMenu(restore = false) {
    if (this.actions.hidden) return false;
    this.actions.hidden = true;
    this.manage.setAttribute('aria-expanded', 'false');
    if (restore) this.manage.focus();
    return true;
  }

  close() {
    this.closeMenu();
    this.dialog.close();
  }

  private edit(action: PlanAction, trigger: HTMLButtonElement) {
    this.closeMenu();
    // 菜单项关闭后不可见，改由「管理」接收对话框归还的焦点。
    trigger.focus();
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
        ? '将清空目标、配方设置和工序记录，保留计划名称和库存开关。此操作无法撤销。'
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
