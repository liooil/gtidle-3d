import { demandStep, receiptText } from './checklist-pin';
import { readingMarkup } from './star-quantity';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { readMachineBufferStock, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap, type SolvedChecklist } from './checklist-engine';
import type { StarHost } from './star-actions';
import { upstream, type Star } from './star-tree';
import { escapeHtml as esc } from './presentation';

export function starCaption(b: GtIdleLiveBridge, host: StarHost, dialog: HTMLElement,
  icon: (id:string)=>string, solved: ()=>SolvedChecklist | undefined, unreadable: ReadonlySet<string>, readingFor: (s: Star)=>string,
  locate: (s: Star)=>void) {
  const panel = dialog.querySelector<HTMLElement>('.cs-caption')!;
  const label = (id:string) => esc(b.ITEMS[id]?.name || id);
  const unit = (id:string) => b.ITEMS[id]?.fluid ? ' mB' : '';
  const button = (key:string,text:string) => {
    const aria = key==='plus' ? ' aria-label="增加试算批数"' : key==='minus' ? ' aria-label="减少试算批数"' : '';
    return '<button class="cs-inline" data-cs="'+key+'"'+aria+'>'+text+'</button>';
  };
  let selected: Star, previewing: Star | undefined, stale = false;
  let uses = false, previous = '';
  const portrait = (s:Star,value:string,pinned:boolean,explore:boolean) => {
    const stamp = pinned ? '<span class="cs-stamp"><svg viewBox="0 0 16 17" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 7V5a4 4 0 018 0v2"/><rect x="2" y="7" width="12" height="9" rx="2"/></svg>'+
      (value?'固定时':'已固定')+'</span>' : '';
    const count=explore ? (unreadable.has(s.id) ? '' :
      ' <span class="cs-reading"><small>持有 </small>'+(value || '0')+unit(s.id)+'</span>') : value?' <span class="cs-reading">'+readingMarkup(value)+'</span>'+unit(s.id):unit(s.id);
    const expanded=panel.parentElement!.classList.contains('expanded');
    const fold=previewing?'':'<button data-cs="fold" aria-label="'+label(s.id)+' 详情" aria-expanded="'+expanded+'"></button>';
    return '<div class="cs-portrait">'+icon(s.id)+'</div><strong'+(pinned?' class="snapshot"':'')+'><span class="cs-name-line">'+
      label(s.id)+'</span>'+stamp+count+'</strong>'+fold;
  };
  function update() {
    const s = previewing ?? selected;
    const explore = dialog.dataset.display === 'all';
    const plan = explore ? undefined : solved(), r = s.recipe, id = s.id;
    const space = r && ['rocket','launchPad'].includes(r.out);
    const manual = r && !space && !r.structure && !r.castingOnly && isManualCraftRecipe(b,r);
    const actionable = !previewing && r && !space && (manual || r.machine) && !host.visiting() &&
      !stale && !s.planRecipe && s.stop !== 'cycle' && !r.structure && !r.castingOnly;
    const demand = host.demand();
    const target = plan?.targets.find(t=>t.itemId===id);
    const material = plan?.materials.find(m=>m.itemId===id && !m.isTool);
    const step = r && plan && demandStep(plan,id,r.id);
    const value=readingFor(s);
    let html = portrait(s,value,!explore && demand.pinned,explore);
    const context = stale ? '选方已变，请重开' : !plan ? '' :
      (demand.pinned?'固定时 · ':'') + esc(host.plan().name);
    const missing = target?.remaining ?? material?.missing;
    if (missing != null) {
      const [owned,need]=value.split('/').map(Number);
      html += '<div class="'+(missing===Math.max(0,need-owned)?'cs-extra':'')+'">'+(demand.pinned?'固定时':'清单')+'缺 '+missing+unit(id)+'</div>';
    }
    if (step) {
      html += '<div class="cs-extra">'+(host.plan().targets.length>1?'整单':'计划')+' '+step.batches+' 批</div>';
    }
    if (r && (step || explore)) {
      const receipt=demand.receipts.get(r.id);
      const result = receiptText(receipt);
      if (result) html += '<div class="'+(receipt?.failure||/未确认|未交付/.test(result)?'cs-alert':'')+'">'+esc(result)+'</div>';
    }
    if (context) html += '<div class="cs-context ' + (stale?'cs-alert':'cs-extra') + '">'+context+'</div>';
    if (unreadable.has(id)) html += '<div class="cs-alert">当前维度库存不可读</div>';
    if (s.planRecipe && !stale && s.stop !== 'cycle') html += '<div class="cs-alert">与清单选方不同 · 仅试算</div>';
    if (s.stop === 'cycle') {
      html += '<div>配方回环';
      s.backs?.forEach((back,i) => {
        const text = '回到 '+label(back.id);
        html += ' · '+(previewing || !back.up ? text : button('backlink-'+i,text+' ›'));
      });
      html += '</div>';
    }
    if (r && s.stop !== 'cycle') {
      const route = space ? 'NASA 工作台 · 航天组装' : manual ? '手工' :
        esc(b.Game.recipeMachineLabel?.(r) || (r.machine && b.ITEMS[r.machine]?.name) || '加工');
      const output = recipeOutputsMap(r)[id];
      html += '<div class="cs-method">'+(actionable ? button('preview',route+(manual?'合成 ›':' · 下单 ›')) : route)+'</div>';
      const max = manual && !stale && b.Game.craftMax ? b.Game.craftMax(r.id,host.dim()) : 0;
      const known = manual && !stale && b.Game.craftMax && Number.isSafeInteger(max) && max>=0;
      if (known && (explore || !demand.pinned)) html += '<div class="cs-direct">本地可做 '+max+' 批 · 产出 '+(max*output)+unit(id)+'</div>';
      const entries = (map:Record<string,number>, multiplier = 1) => Object.entries(map).filter(([,q])=>q>0)
        .map(([k,q])=>'<span aria-label="'+label(k)+' '+(q*multiplier)+unit(k)+'">'+icon(k)+(q*multiplier)+unit(k)+'</span>').join('');
      html += '<div class="cs-items cs-extra">'+entries(recipeInputsMap(r,!!manual))+' → '+entries(recipeOutputsMap(r))+'</div>';
      for (const [tool,wear] of Object.entries(recipeToolsMap(r)))
        html += '<div>'+esc(b.Catalog?.toolLabel?.(tool) || tool)+' 耐久 −'+wear+'</div>';
      const kept = r.catalysts && entries(r.catalysts,1);
      if (kept) html += '<div class="cs-items">保留 '+kept+'</div>';
      if (step && host.checked(step.recipeId)) html += '<div>清单已手动勾选</div>';
    }
    if (s.boundary) html += '<div>'+esc(s.boundary)+'</div>';
    if (s.omitted) html += '<div>'+(s.depthLimit?'六层边界':'星图容量边界')+' · 未展开 '+
      s.omitted.map(label).join('、')+'</div>';
    const machine = material?.machineOwned ?? (!explore && demand.pinned ? 0 : readMachineBufferStock(b,host.dim(),id));
    if (machine) html += '<div>'+(!explore && demand.pinned?'固定时':'')+'机器内 '+machine+unit(id)+'</div>';
    if (!previewing && plan && !stale) {
      const rows = plan.steps.flatMap(t=>t.inputs.filter(i=>i.itemId===id).map(i=>
        '<div>'+label(t.itemId)+'用 '+i.needed+unit(id)+'</div>'));
      if (rows.length) html += button('uses','材料用途 '+(uses?'⌃':'›')) + (uses ? rows.join('') : '')+' ';
      else html += button('catalog-uses','材料用途 ›')+' ';
    }
    if (!previewing && !plan) html += button('catalog-uses','材料用途 ›')+' ';
    if (!previewing) html += button('relation','<span class="cs-wide">看清单</span><span class="cs-plan">'+(plan?esc(host.plan().name):'看清单')+'</span> ›');
    if (html === previous) return;
    const focused = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.cs : '';
    panel.innerHTML = previous = html;
    if (focused) panel.querySelector<HTMLElement>('[data-cs="'+focused+'"]')?.focus({preventScroll:true});
  }
  return {
    show(s:Star, changed:boolean) {
      selected=s;
      stale=changed;
      update();
    },
    reset() {
      previewing=undefined;
      uses=false;
      panel.parentElement!.scrollTop=0;
    },
    update,
    preview(s:Star) { previewing=s; update(); },
    restore() { previewing=undefined; update(); },
    handle(key:string) {
      if (key.startsWith('backlink-')) {
        locate(upstream(selected,selected.backs![Number(key.slice(9))].up));
        return true;
      }
      else if (key==='uses') uses=!uses;
      else return false;
      update();
      return true;
    },
  };
}
