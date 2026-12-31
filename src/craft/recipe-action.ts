import { type GtIdleLiveBridge, type GtIdleRecipe } from '../gtidle/bridge';
import { findDeployedMachinesForRecipe, isManualCraftRecipe, readMachineBufferStock, recipeInputsMap, recipeOutputsMap,
  recipeToolsMap, type SolvedChecklist } from './checklist-engine';
import { formatCount } from '../gtidle/format';
import { craftIcon, escapeHtml as esc, glyph, hint, issueLabel, recipeFacts, stockBar } from './presentation';
import { demandStep, receiptText, STALE, type PlanDemand, type Receipt } from './checklist-pin';
import { makeManual, manualIssue, validRecipe } from './star-actions';
import { inspectMachine, submitOrder, type MachineChoice } from './star-order';

export const BATCH_PRESETS = [1, 8, 16, 32, 64] as const;
export const batches = (n: number) => Math.min(999, Math.max(1, Math.floor(n) || 1));

export interface ActionHost {
  dim(): string;
  visiting(): boolean;
  locate(id:string): void;
  demand(fresh?: boolean): PlanDemand;
  refresh(): void;
}

interface Card {
  saved: boolean;
  open: boolean;
  uses: boolean;
}

// One mounted action owns one draft and one device preview. A failed attempt keeps
// the last verified result in the shared ledger. A vanished step cannot become a free order.
export class RecipeAction {
  readonly el = document.createElement('div');
  private binding: PlanDemand;
  private step?: number;
  private lost = false;
  private world: string;
  private readonly state;
  private readonly fingerprint: string;
  private edited = false;
  private raw = '';
  private selected = '';
  private choosing = false;
  private choice?: MachineChoice;
  private confirm = '';
  private busy = false;
  private previous = '';
  private local: Receipt = {};
  private error = '';
  private stock?: ReturnType<NonNullable<GtIdleLiveBridge['Game']['craftQuantityReader']>>;
  beforeCraft?: () => void;
  crafted?: (before: SolvedChecklist, after: SolvedChecklist) => void;
  get count() { return batches(Number(this.raw)); }
  get draft() { return this.edited ? this.raw : undefined; }
  get expired() { return this.lost; }
  private get manual() { return isManualCraftRecipe(this.bridge,this.recipe) && !this.recipe.castingOnly; }
  private get record() { return this.step ? this.binding.receipts.get(this.recipe.id) : this.local; }
  private match(d: PlanDemand) { return demandStep(d.solved,this.item,this.recipe.id,this.card?.uses)?.batches; }

  constructor(private bridge: GtIdleLiveBridge, private host: ActionHost, readonly item: string,
    readonly recipe: GtIdleRecipe, readonly card?: Card, draft?: string, private explore = false) {
    this.binding = host.demand();
    this.state = bridge.Game.state;
    this.fingerprint = JSON.stringify(recipe);
    this.world = host.dim();
    this.step = this.match(this.binding);
    this.raw = draft ?? String(batches(this.step ?? 1));
    this.edited = draft != null;
    this.choosing = !card;
    this.el.className = 'ca-operation';
    this.el.oninput = e => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.batch) this.edit(input.value);
    };
    this.el.onchange = e => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.batch && this.raw !== String(this.count)) this.edit(String(this.count));
    };
    this.el.onclick = e => {
      const btn = (e.target as HTMLElement).closest('button');
      if (!btn || btn.disabled || !this.el.contains(btn)) return;
      const {n, machine, cs} = btn.dataset;
      if (!n && !machine && !cs) return;
      e.stopPropagation();
      if (this.busy || e.detail > 1) return;
      if (n) return this.edit(n);
      this.busy = true;
      try {
        if (machine) {
          this.choosing = !this.choosing || machine === 'locate';
          this.confirm = '';
          this.update();
          this.el.querySelector<HTMLElement>(machine === 'locate' ? '[data-cs=locate]' : '[data-cs=order]')?.focus();
        } else if (cs?.endsWith('-machine')) {
          const ids = this.ids();
          this.selected = ids[(ids.indexOf(this.selected) + (cs === 'next-machine' ? 1 : -1) + ids.length) % ids.length];
          this.confirm = this.error = '';
          this.update();
        } else if (cs === 'reopen') {
          this.binding = this.host.demand(true);
          this.step = this.match(this.binding);
          this.lost = this.edited = false;
          this.selected = this.confirm = this.error = '';
          this.update();
        } else if (cs) this.submit(cs);
      } finally { this.busy = false; }
    };
  }

  private ids() { return findDeployedMachinesForRecipe(this.bridge,this.host.dim(),this.recipe); }
  private edit(value: string) {
    this.edited = true;
    this.raw = value;
    this.error = this.confirm = '';
    this.update();
  }
  private label(id: string) { return this.bridge.ITEMS[id]?.name || id; }
  private icon(id: string) { return craftIcon(this.bridge.itemImage?.(id)); }
  private owned(id: string) { return this.stock?.owned(id) ?? this.bridge.Game.count?.(id,this.host.dim()) ?? 0; }
  private get issue() {
    const r = this.recipe;
    if (this.binding.stale) return STALE;
    if (this.lost) return '计划步骤已变化，请重新查看';
    if (this.host.visiting()) return '参观中，无法操作';
    if (!Number.isInteger(Number(this.raw)) || Number(this.raw) !== this.count) return '请输入 1–999 的整数批数';
    if (this.fingerprint !== JSON.stringify(r)) return '配方已变化，请重新查看';
    if (!validRecipe(this.bridge,this.card?.uses ? r.out : this.item,r) || r.structure || r.castingOnly ||
      ['rocket','launchPad'].includes(r.out)) return '此配方仅供查看';
    if (this.manual && typeof (this.state.stats as {crafted?:number})?.crafted !== 'number') return '当前版本无法核对合成回执';
    return '';
  }

  private sync(d: PlanDemand) {
    const step = this.match(d);
    if (this.binding.receipts !== d.receipts || d.stale) this.confirm = '';
    if ((this.binding.receipts !== d.receipts && this.step != null) || this.state !== this.bridge.Game.state ||
        (this.step != null && step == null)) this.lost = true;
    if (!this.lost) {
      this.binding = d;
      if (step !== this.step) this.confirm = '';
      this.step = step;
      if (!this.edited) this.raw = String(batches(step ?? 1));
    }
    if (this.world !== this.host.dim()) {
      this.world = this.host.dim();
      this.stock = undefined;
      this.choosing = false;
      this.selected = this.confirm = '';
      this.error = '世界已变化，请重新核对';
    }
  }

  update() {
    this.sync(this.host.demand());
    this.stock = this.bridge.Game.craftQuantityReader?.(this.world,this.stock);
    const html = this.render();
    if (html === this.previous) return;
    this.previous = html;
    const focused = this.el.querySelector<HTMLElement>(':focus');
    const key = focused?.getAttributeNames().find(k => ['data-cs','data-n','data-batch','data-facts','data-machine','data-plan','data-bookmark-recipe'].includes(k));
    const template = document.createElement('template');
    template.innerHTML = html;
    // Moving an editing number input fires change and normalizes an empty draft
    // before the next keystroke. Leave the entire input ancestry connected.
    const input = this.el.querySelector<HTMLInputElement>('[data-batch]');
    if (input) {
      if (input.value !== this.raw) input.value = this.raw;
      const footer = this.el.querySelector('.ca-footer')!;
      const next = template.content.querySelector('.ca-footer')!;
      for (const selector of ['.ca-presets','.ca-actions'])
        footer.querySelector(selector)!.replaceWith(next.querySelector(selector)!);
      for (const child of [...this.el.childNodes]) if (child !== footer) child.remove();
      while (next.previousSibling) this.el.prepend(next.previousSibling);
      while (next.nextSibling) this.el.append(next.nextSibling);
    } else this.el.replaceChildren(template.content);
    if (key && focused) this.el.querySelector<HTMLElement>(`[${key}="${CSS.escape(focused.getAttribute(key)!)}"]`)?.focus({preventScroll:true});
  }

  private submit(key: string) {
    const n = this.count, dim = this.world, step = this.step, r = this.recipe, b = this.bridge;
    const device = this.choice;
    const d = this.host.demand(true);
    this.sync(d);
    const fail = (msg: string) => { this.error = msg; this.confirm = ''; this.update(); };
    if (this.issue || dim !== this.world || step !== this.step || document.hidden || !this.el.isConnected)
      return fail(this.issue || '预览已变化，请重新核对');
    if (!this.manual && (!device || !this.ids().includes(device.id) ||
      inspectMachine(b,dim,device.id,r)?.stamp !== device.stamp)) return fail('设备或队列已变化，请重新选择');
    if (device && key === 'locate') { this.confirm = ""; this.host.locate(device.id); return; }
    if (device && key === 'native' && b.factoryRecipePicker) {
      this.choosing = false;
      this.confirm = this.error = '';
      this.update();
      b.factoryRecipePicker(device.id,false,false,{recipe:r.id,batches:n});
      document.getElementById('dialog')?.addEventListener('close',()=>this.host.refresh(),{once:true});
      return;
    }
    if (key !== (this.manual ? 'make' : 'order')) return;
    const blocked = this.manual ? manualIssue(b,dim,r,n) : device?.reason;
    if (blocked) return fail(blocked);
    const stamp = JSON.stringify([n,dim,device?.stamp,this.record]);
    if ((this.record?.success || this.record?.failure || device?.list.some(o=>o.recipe===r.id)) && this.confirm !== stamp) {
      this.confirm = stamp;
      this.update();
      return;
    }
    this.error = this.confirm = '';
    const world = b.Game.dimensions?.().find(w=>w.id===dim)?.name || dim;
    let failure = '', result = '';
    if (device) {
      const order = submitOrder(b,dim,r,device,n);
      if (typeof order === 'string') failure = order;
      else result = device.name + (device.list.length ? ' 已排队 ' : ' 已接单 ') + n + ' 批，未确认交付';
    } else {
      const crafted = () => (b.Game.state.stats as {crafted:number}).crafted;
      this.beforeCraft?.();
      const before = crafted();
      const made = makeManual(b,dim,r,n,this.host.visiting());
      if (!made.ok) failure = made.msg || '操作未确认，请核对库存';
      else if (crafted() !== before + n) failure = '合成结果未确认，请核对库存';
      else result = '已合成 ' + n + ' 批';
    }
    const record = failure
      ? {success:this.record?.success,failure:[world,device?.name,n+' 批',failure].filter(Boolean).join(' · ')}
      : {success:world+' · '+result};
    if (this.step) d.receipts.set(r.id,record);
    else this.local = record;
    this.host.refresh();
    if (!device && !failure && !d.pinned) this.crafted?.(d.solved,this.host.demand().solved);
    this.update();
  }
  private unit(id: string) { return this.bridge.ITEMS[id]?.fluid ? ' mB' : ''; }

  private slot(id: string, count: number, output: boolean) {
    const have = this.owned(id), unit = this.unit(id), label = this.label(id);
    const missing = !output && have < count && this.bridge.Game.state.mode !== 'sandbox';
    const title = `${label} · ${output ? '产出' : '需要'} ${count}${unit} · 本地持有 ${have}${unit}`;
    const repeat = output && this.item === id;
    const tag = this.card ? 'button' : 'span';
    return `<${tag} class="ca-slot ${missing ? 'ca-lack' : ''}" data-gt3d-item="${esc(id)}" ${hint(title)}>
      ${this.icon(id)}<span>${repeat ? '' : `<span class="ca-slot-name">${esc(label)}</span>`}
      <b>×${formatCount(count)}${unit}</b>${output ? '' : stockBar(have, count)}</span></${tag}>`;
  }

  private render() {
    const r = this.recipe;
    const { Game, Catalog, ITEMS } = this.bridge, dim = this.host.dim();
    const rid = esc(r.id), n = this.count;
    const manual = this.manual;
    const max = manual ? Math.min(999,Game.craftMax?.(r.id,dim) || 0) : 0;
    const ids = manual ? [] : this.ids();
    const machines = ids.length;
    const reason = this.issue || (manual ? manualIssue(this.bridge,dim,r,n) : '');
    const status = manual ? (reason ? issueLabel(reason) : `可做 ${max}`) : machines ? `${machines} 台` : '无设备';
    const machine = manual ? '手工' : Game.recipeMachineLabel?.(r) || r.machine || '机器';
    const icon = manual ? 'bench' : r.machine;
    const facts = recipeFacts(r);
    const full = manual ? `可合成 ${max} 批` : machines ? `${machines} 台设备可用` : '暂无可用设备';
    const tools = Object.entries(recipeToolsMap(r)).map(([id, wear]) => `${Catalog?.toolLabel?.(id) || id} · 耐久 ${wear * n}`);
    const inputs = Object.entries(recipeInputsMap(r, manual));
    const catalysts = Object.entries(r.catalysts ?? {});
    const outputs = Object.entries(recipeOutputsMap(r));
    const saved = this.card?.saved, open = this.card?.open;
    const presets = BATCH_PRESETS.map(count => `<button data-n="${count}" aria-pressed="${n === count}" aria-label="${count} 批">${count}</button>`).join('');
    const details = [machine, full, ...facts, ...tools, reason].filter(Boolean).join(' · ');
    const amount = (id: string, count: number) => `${esc(this.label(id))} ${this.owned(id)}/${count}${this.unit(id)}`;
    const meta = !this.card ? '' : `
      <div class="ca-row ca-meta">
        <button data-facts aria-expanded="${open}" ${hint(open ? '收起配方详情' : '展开配方详情', '配方详情 · ' + details)}>
          ${icon && ITEMS[icon] ? this.icon(icon) : glyph('machine')}<b>${esc(machine)}</b>
          ${r.seconds ? `<span class="ca-time">${glyph('clock')}${r.seconds}s</span>` : ''}
          ${tools.length ? glyph('tool') : ''}${catalysts.length ? '<span>催化</span>' : ''}
          <span class="ca-badge ${reason || (!manual && !machines) ? 'ca-lack' : ''}">${status}</span>${glyph('down')}
        </button>
        <button data-bookmark-recipe="${rid}" ${hint(saved ? '取消配方收藏' : '收藏配方')} aria-pressed="${saved}">${saved ? '★' : '☆'}</button>
      </div>
      ${open ? `<div class="ca-facts">
        ${reason ? `<strong class="ca-lack">${esc(reason)}</strong>` : ''}
        <div>${esc([machine, full, ...facts].join(' · '))}</div>
        ${inputs.length ? `<div>持有 / 需要　${inputs.map(([id, count]) => amount(id, count * n)).join(' · ')}</div>` : ''}
        ${tools.length ? `<div>${esc(tools.join(' · '))}</div>` : ''}
        ${catalysts.map(([id, count]) => `<button data-gt3d-item="${esc(id)}" ${hint(`催化剂 · ${this.label(id)} × ${count}`)}>${this.icon(id)}催化剂 · ${amount(id, count)}</button>`).join('')}
      </div>` : ''}`;

    const old = this.choice;
    this.choice = undefined;
    let picker = '';
    if (!manual && this.choosing && !this.lost && !this.binding.stale) {
      if (!this.selected) this.selected = ids[0];
      const c = this.choice = ids.includes(this.selected) ? inspectMachine(this.bridge,dim,this.selected,r) : undefined;
      if (old && (!c || old.stamp !== c.stamp || old.dev !== c.dev)) this.confirm = '';
      const nav = (key:string,text:string) => `<button data-cs="${key}-machine" aria-label="${key==='next'?'下一':'上一'}台机器">${text}</button>`;
      if (!c && ids.length) picker = '设备已变化，请重新选择 ' + nav('next','›');
      if (c) picker = `<div class="cs-machine">${ids.length>1 ? nav('prev','‹') : ''}
        <span>${esc(c.name)}${ids.length>1?' · '+(ids.indexOf(c.id)+1)+'/'+ids.length:''}</span>
        ${ids.length>1 ? nav('next','›') : ''}</div>
        <div>${esc([c.status,...c.fluids,c.reason].filter(Boolean).join(' · '))}</div>
        <div>定量 ${n} 批 · 输出到机器</div>
        <div class="ca-row ca-actions"><button data-cs="locate">定位</button>
        ${this.bridge.factoryRecipePicker ? `<button data-cs="native" ${reason?'disabled':''}>原版下单</button>` : ''}
        ${c.reason?'':`<button class="ca-primary" data-cs="order" ${reason?'disabled':''}>${this.confirm?'确认':''}${c.list.length?'排队':'下单'} ${n} 批</button>`}</div>`;
    }
    const buffered = readMachineBufferStock(this.bridge,dim,this.item);
    const context = this.explore ? (this.step ? '' : '自由制作 · ')+'本次 '+n+' 批'+(this.step && !this.edited ?
      (this.binding.pinned ? ' · 固定清单预填' : ' · 清单预填') : '') : this.step ? (this.binding.pinned?'固定时 · ':'') +
      (this.binding.plan.targets.length>1?'整单':'计划')+' '+this.step+' 批 · 本次 '+n+' 批' : '自由制作';
    const receipt = receiptText(this.record);
    const detail = [...(!this.card ? facts : []),...tools,...catalysts.map(([id,q])=>'保留 '+this.label(id)+' ×'+q)];
    return `${meta}
      <div class="ca-context">${context}${manual?' · 本地可做 '+max+' 批':''}</div>
      ${!this.card ? '<div class="ca-available">本地可用 '+esc(this.label(this.item))+' '+this.owned(this.item)+this.unit(this.item)+
        (buffered ? ' · 机器内 '+buffered+this.unit(this.item) : '')+'</div>' : ''}
      <div class="ca-flow"><div>${inputs.map(([id,count])=>this.slot(id,count*n,false)).join('') || '免原料'}</div>
        <strong>→</strong><div>${outputs.map(([id,count])=>this.slot(id,count*n,true)).join('')}</div></div>
      ${detail.length && !open?`<div>${esc(detail.join(' · '))}</div>`:''}
      <div class="ca-row ca-footer">
        <div class="ca-row ca-controls"><label><input type="number" min="1" max="999" value="${esc(this.raw)}" data-batch="${rid}" aria-label="批次"> 批</label>
          <div class="ca-row ca-presets">${presets}${manual ? `<button data-n="${max}" ${max ? '' : 'disabled'}>最大</button>` : ''}</div>
        </div>
        <div class="ca-row ca-actions">${this.card?`<button data-plan ${hint('加入清单')}>${glyph('plan')}加清单</button>`:''}
          ${manual ? `<button class="ca-primary" data-make data-cs="make" ${reason ? 'disabled' : ''}>${this.confirm?'确认':''}合成 ${n} 批</button>` :
            machines && (this.card || !this.choosing) ? `<button data-machine="locate" ${hint('定位机器')}>${glyph('locate')}</button><button class="ca-primary" data-machine="order" aria-expanded="${this.choosing}">选机</button>` : ''}</div>
      </div>
      ${picker ? `<div class="ca-device">${picker}</div>` : ''}
      <div role="status" class="ca-result">
        ${receipt?`<div class="ca-recent">${esc(receipt)}</div>`:''}
        ${this.confirm?'请核对上次操作，确认再次'+(manual?'合成':'下单'):''}
        ${esc(this.error || reason || (!manual && !machines?'本维度未部署匹配设备':''))}
        ${this.lost && this.card?'<button data-cs="reopen">重新查看</button>':''}
      </div>`;
  }
}
