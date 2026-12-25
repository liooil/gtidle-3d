import { escapeHtml as esc, glyph, hint, setHint } from './presentation';

const representatives = new Map(Object.entries({
  物品: 'iron', 流体: 'water', 工具: 'wrench', 容器: 'superTankLV',
  农业: 'wheat', 设备: 'gardenPortal', 资源: 'leaves', 材料: 'book',
}));

/** 保留原版分类顺序。代表物缺失或改类时，仍取本类的首件物品。 */
export function itemCategories(items: Record<string, Record<string, unknown>>) {
  const groups = new Map<string, string>([['', '']]);
  for (const [id, item] of Object.entries(items)) {
    const group = String(item.group || '');
    if (group && (!groups.has(group) || representatives.get(group) === id)) groups.set(group, id);
  }
  return groups;
}

export class CategoryPicker {
  private trigger: HTMLButtonElement;
  private list: HTMLElement;
  private options: HTMLButtonElement[];
  private rows: number;

  constructor(root: HTMLElement, groups: Map<string, string>, icon: (id: string) => string, change: () => void) {
    root.innerHTML = `
      <button class="ca-group" aria-haspopup="listbox" aria-expanded="false" aria-controls="ca-groups"></button>
      <div id="ca-groups" role="listbox" aria-label="物品分类" hidden>${Array.from(groups, ([group, id]) => {
        const label = group || '全部分类';
        const image = id ? icon(id) || glyph('stock') : glyph('grid');
        return `<button role="option" tabindex="-1" value="${esc(group)}" ${hint('筛选 · ' + label, label)}>
          <span aria-hidden="true">${image}</span>${esc(label)}${glyph('done')}</button>`;
      }).join('')}</div>`;
    this.trigger = root.querySelector('.ca-group')!;
    this.list = root.querySelector('[role=listbox]')!;
    this.options = Array.from(this.list.querySelectorAll('button'));
    this.rows = Math.ceil((groups.size - 1) / 2);
    this.list.style.gridTemplateRows = `repeat(${this.rows + 1}, auto)`;
    this.reset();

    this.trigger.onclick = () => {
      if (!this.close()) this.open();
    };
    this.options.forEach(option => {
      option.onclick = () => {
        const changed = option.value !== this.value;
        if (changed) this.select(option);
        this.close(true);
        if (changed) change();
      };
    });
    root.onkeydown = e => {
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      const index = this.options.indexOf(e.target as HTMLButtonElement);
      let next: number;
      switch (e.key) {
        case 'ArrowDown': next = index + 1; break;
        case 'ArrowUp': next = index - 1; break;
        case 'ArrowRight': next = index + this.rows; break;
        case 'ArrowLeft': next = index - this.rows; break;
        case 'Home': next = 0; break;
        case 'End': next = this.options.length - 1; break;
        default: return; // 原生按钮处理 Enter 和空格。
      }
      e.preventDefault();
      e.stopPropagation();
      if (this.list.hidden) this.open();
      else this.options[next]?.focus();
    };
    root.addEventListener('focusout', e => {
      if (!root.contains(e.relatedTarget as Node | null)) this.close();
    });
    window.addEventListener('pointerdown', e => {
      if (!this.list.hidden && !root.contains(e.target as Node)) this.close();
    }, true);
  }

  get value() { return this.trigger.value; }
  reset() { this.select(this.options[0]); }

  private select(option: HTMLButtonElement) {
    this.trigger.value = option.value;
    const label = option.value || '全部分类';
    setHint(this.trigger, '物品分类 · ' + label);
    this.trigger.innerHTML = option.firstElementChild!.outerHTML + esc(label) + glyph('down');
    for (const button of this.options) button.setAttribute('aria-selected', String(button === option));
  }

  private open() {
    this.list.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.options.find(button => button.value === this.value)!.focus();
  }

  close(restoreFocus = false) {
    if (this.list.hidden) return false;
    this.list.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) this.trigger.focus();
    return true;
  }
}
