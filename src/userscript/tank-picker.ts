import type { GtIdleLiveBridge } from './bridge';

type Game = GtIdleLiveBridge['Game'] & { tankGaugeLimit?: (type: string) => number };
type Structure = NonNullable<GtIdleLiveBridge['STRUCTURES']>[number];
interface TankData { material: string; width: number; height: number; wall: string; gauge?: string }
interface Tank extends TankData {
  row: Structure; out: string; label: string; limit: number; volume?: number;
}

export function tankChoices({ Game, ITEMS, STRUCTURES }: GtIdleLiveBridge): Tank[] {
  const tanks: Tank[] = [];
  for (const row of STRUCTURES ?? []) {
    const out = row.out;
    if (!out) continue;
    const item = ITEMS[out];
    const r = item?.rcTank as TankData | undefined;
    if (!r) continue;
    // Older bridges: only face interiors can be glass, minus the bottom valve.
    const side = r.width - 2;
    const limit = !r.gauge || row.blocked || row.retiredStructure ? 0 :
      (Game as Game).tankGaugeLimit?.(out) ?? 2 * side ** 2 + 4 * side * (r.height - 2) - 1;
    const label = (row.name || item.name)?.split('蓄水器')[0] || r.material;
    tanks.push({ ...r, row, out, label, limit, volume: item.volume });
  }
  return tanks;
}

export function tankPlan(game: Game, tank: Tank, count: number) {
  const { row, limit, wall, gauge } = tank;
  const gauges = Number.isFinite(count) ? Math.max(0, Math.min(limit, Math.floor(count))) : 0;
  if (row.retiredStructure || row.blocked) return { gauges, input: row.input ?? {}, max: 0 };
  const input = game.structureInputs?.(row.id, { gauges }) ?? { ...row.input };
  if (!game.structureInputs && gauges && gauge) { input[wall] -= gauges; input[gauge] = gauges; }
  return { gauges, input, max: game.buildMax?.(row.id, { gauges }) ?? 0 };
}

// The smallest replacement covering the wall shortage is sufficient: more glass
// cannot fix a missing valve or a shortage of glass itself.
export function readyTank(game: Game, tanks: Tank[], owned: (id: string) => number) {
  for (const tank of tanks) {
    const need = tank.row.input?.[tank.wall] ?? 0;
    const gauges = game.state.mode === 'sandbox' ? 0 : Math.max(0, need - owned(tank.wall));
    if (gauges > tank.limit || (gauges && (!tank.gauge || gauges > owned(tank.gauge)))) continue;
    if (tankPlan(game, tank, gauges).max > 0) return { tank, gauges };
  }
}

export const previewHint = '预览/选址不扣料，确认建造时才扣料。';

export class TankPicker {
  readonly dialog = document.createElement('dialog');
  private readonly material: HTMLSelectElement;
  private readonly width: HTMLSelectElement;
  private readonly height: HTMLSelectElement;
  private readonly gauge: HTMLInputElement;
  private readonly summary: HTMLElement;
  private selected!: Tank;

  constructor(private bridge: GtIdleLiveBridge, stage: HTMLElement,
    private materials: (input: Record<string, number>) => string,
    preview: (id: string, options: { gauges: number }) => void) {
    const el = this.dialog;
    el.id = 'gt3d-tank-picker';
    el.setAttribute('aria-label', 'RC 蓄水器规格');
    el.innerHTML = `
      <style>
        #gt3d-tank-picker { margin:auto; padding:0; width:min(390px,92vw); max-height:90dvh; overflow:auto;
          border:1px solid #435366; border-radius:8px; background:#141921; color:#eef4fc; font-size:13px; }
        #gt3d-tank-picker::backdrop { background:rgba(0,0,0,.56); }
        #gt3d-tank-picker section { display:grid; gap:10px; padding:12px; }
        #gt3d-tank-picker .tank-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
        #gt3d-tank-picker label { display:grid; gap:4px; color:#b6c8db; }
        #gt3d-tank-picker :is(input,select) { box-sizing:border-box; min-width:0; width:100%; background:#10151c;
          color:#eef4fc; padding:5px; border:1px solid #435366; border-radius:4px; font-size:16px; }
        #gt3d-tank-picker :is(input,select,button) { min-height:36px; }
        #gt3d-tank-picker .gt3d-ing-chip { font-size:12px; padding:4px; overflow-wrap:anywhere; }
        #gt3d-tank-picker .gt3d-build-card { gap:8px; }
      </style>
      <div class="gt3d-diag-head"><strong>RC 蓄水器 · 选择规格</strong><button type="button" class="gt3d-btn" aria-label="关闭规格选择">×</button></div>
      <section>
        <div class="tank-fields">
          <label>材质<select name="material"></select></label>
          <label>底面<select name="width"></select></label>
          <label>高度<select name="height"></select></label>
          <label>仪表玻璃（块）<input type="number" min="0" step="1" inputmode="numeric" name="gauges" /></label>
        </div>
        <div aria-live="polite" class="gt3d-build-card"></div>
        <small>${previewHint}</small>
        <button type="button" class="gt3d-btn active">预览/选址</button>
      </section>`;
    stage.append(el);
    this.material = el.querySelector('[name=material]')!;
    this.width = el.querySelector('[name=width]')!;
    this.height = el.querySelector('[name=height]')!;
    this.gauge = el.querySelector('input')!;
    this.summary = el.querySelector('.gt3d-build-card')!;
    el.querySelector('button')!.onclick = () => el.close();
    el.onkeydown = e => e.stopPropagation();
    this.gauge.oninput = () => this.refresh();
    // Reflowing the cost summary on blur can move the button between pointerdown and click.
    this.gauge.onblur = () => { if (!this.gauge.value) this.gauge.value = '0'; };
    el.querySelector<HTMLButtonElement>('section button')!.onclick = () => {
      const gauges = this.refresh(true);
      preview(this.selected.row.id, { gauges });
    };
  }

  open(tanks: Tank[], tank: Tank, gauges: number): void {
    const options = (el: HTMLSelectElement, values: Map<string, string>, value: string) => {
      el.replaceChildren(...Array.from(values, ([id, name]) => new Option(name, id)));
      if (values.has(value)) el.value = value;
    };
    options(this.material, new Map(tanks.map(t => [t.material, t.label])), tank.material);
    this.width.value = this.height.value = '';
    this.gauge.value = String(gauges);
    const select = () => {
      const family = tanks.filter(t => t.material === this.material.value);
      options(this.width, new Map(family.map(t => [String(t.width), `${t.width} × ${t.width}`])), this.width.value || String(tank.width));
      const sizes = family.filter(t => t.width === Number(this.width.value));
      options(this.height, new Map(sizes.map(t => [String(t.height), `${t.height} 格`])), this.height.value || String(tank.height));
      this.selected = sizes.find(t => t.height === Number(this.height.value))!;
      this.gauge.max = String(this.selected.limit);
      this.gauge.disabled = !this.selected.limit;
      this.refresh(true);
    };
    this.material.onchange = this.width.onchange = this.height.onchange = select;
    select();
    this.dialog.showModal();
    this.dialog.scrollTop = 0;
  }

  refresh(normalize = false): number {
    const tank = this.selected;
    const { gauges, input, max } = tankPlan(this.bridge.Game, tank, this.gauge.valueAsNumber);
    if (normalize || (this.gauge.value && this.gauge.valueAsNumber !== gauges)) this.gauge.value = String(gauges);
    const capacity = tank.volume ? ` · ${tank.volume.toLocaleString()} mB` : '';
    const status = max ? `可建 ${max} 座` : '暂不可建 · 仍可预览';
    this.summary.classList.toggle('ready', max > 0);
    this.summary.innerHTML = `
      <strong>${tank.width} × ${tank.width} × ${tank.height}${capacity}</strong>
      <div>仪表玻璃可替换 0–${tank.limit} 块非框架壁板，保留底部阀门。</div>
      <div>${status} · 材料（可用/需要）</div>
      <div class="gt3d-build-ings">${this.materials(input)}</div>`;
    return gauges;
  }
}
