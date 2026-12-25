import type { CraftView } from '../gtidle/bridge';

type Field = { value: string };
type CatalogField = Field & { dispatchEvent(event: Event): boolean };

/** 只对原版输入框派发事件。原版比较 query 后才会局部刷新，必须先派发再兜底写入。 */
export class CatalogQuery {
  value = '';
  private composing = false;

  constructor(
    private bridge: { craftView?: Pick<CraftView, 'query' | 'itemPage' | 'recipePage'> },
    private field: Field,
    private catalog: () => CatalogField | null,
  ) {}

  fromCraft(composing: boolean) {
    this.composing = composing;
    if (composing) return false;
    const q = this.field.value;
    if (this.value === q) return false;
    this.value = q;
    const input = this.catalog();
    if (input && (input.value !== q || this.bridge.craftView?.query !== q)) {
      if (input.value !== q) input.value = q;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this.commit(q);
    return true;
  }

  fromCatalog(q: string, composing: boolean) {
    if (composing || this.composing) return false;
    this.commit(q);
    return this.mirror(q);
  }

  pull() {
    if (this.composing) return false;
    return this.mirror(this.bridge.craftView?.query ?? this.catalog()?.value ?? this.value);
  }

  private mirror(q: string) {
    if (this.field.value !== q) this.field.value = q;
    if (this.value === q) return false;
    this.value = q;
    return true;
  }

  private commit(q: string) {
    const view = this.bridge.craftView;
    if (view && view.query !== q) {
      view.query = q;
      view.itemPage = view.recipePage = 0;
    }
  }
}
