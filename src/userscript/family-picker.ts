import { familyOf, inactive, mountOptions, type Structure } from './structure-family';
import type { GtIdleLiveBridge } from './bridge';
import { previewHint } from './tank-picker';

export class FamilyPicker {
  readonly dialog = document.createElement('dialog');
  private selected?: Structure;
  private summary: HTMLElement;
  private action: HTMLButtonElement;

  constructor(private bridge: GtIdleLiveBridge, stage: HTMLElement,
    private materials: (input: Record<string,number>) => string, preview: (id:string) => void) {
    const el = this.dialog;
    el.id = 'gt3d-family-picker';
    el.setAttribute('aria-labelledby', 'gt3d-family-title');
    el.innerHTML = `
      <div class="gt3d-diag-head"><strong id="gt3d-family-title"></strong><button type="button" class="gt3d-btn" aria-label="关闭规格选择">×</button></div>
      <section><div class="gt3d-variant-fields"></div>
        <div class="gt3d-build-card" aria-live="polite"><strong></strong><div></div><div></div><div class="gt3d-build-ings"></div></div>
        <small>${previewHint}</small><button type="button" class="gt3d-btn active">预览/选址</button>
      </section>`;
    stage.append(el);
    this.summary = el.querySelector('.gt3d-build-card')!;
    this.action = el.querySelector('section > button')!;
    el.querySelector('button')!.onclick = () => el.close();
    el.onkeydown = e => e.stopPropagation();
    this.action.onclick = () => { if (this.selected) preview(this.selected.id); };
  }

  open(rows: Structure[], initial: Structure) {
    this.dialog.querySelector('#gt3d-family-title')!.textContent = `${familyOf(initial)!.title} · 选择规格`;
    const fields = this.dialog.querySelector<HTMLElement>('.gt3d-variant-fields')!;
    fields.replaceChildren();
    mountOptions(fields, rows, initial, row => { this.selected = row; this.refresh(); });
    this.selected = initial;
    this.refresh();
    this.dialog.showModal();
    this.dialog.scrollTop = 0;
  }

  refresh() {
    const row = this.selected;
    if (!row) return;
    const { Game, ITEMS } = this.bridge;
    const retired = inactive(row);
    const max = retired ? 0 : Game.buildMax?.(row.id) ?? 0;
    const cost = (retired ? undefined : Game.structureInputs?.(row.id)) ?? row.input ?? {};
    const [title, note, status, chips] = this.summary.children;
    title.textContent = row.name || ITEMS[row.out!]?.name || row.id;
    note.textContent = row.note || '';
    status.textContent = (retired ? '旧版已停用 · 仅供预览' : max ? `可建 ${max} 座` : '暂不可建 · 仍可预览') + ' · 材料（可用/需要）';
    this.summary.classList.toggle('ready', max > 0);
    const html = this.materials(cost);
    if (chips.innerHTML !== html) chips.innerHTML = html;
    this.action.textContent = retired ? '仅预览' : '预览/选址';
  }
}
