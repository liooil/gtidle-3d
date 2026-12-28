import { demandStep, receiptText } from './checklist-pin';
import { readingMarkup } from './star-quantity';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { readMachineBufferStock, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap, type SolvedChecklist } from './checklist-engine';
import type { StarHost } from './star-actions';
import { starPaths, upstream, type Star } from './star-tree';
import { escapeHtml as esc } from './presentation';

export function starCaption(b: GtIdleLiveBridge, host: StarHost, dialog: HTMLElement,
  icon: (id:string)=>string, solved: ()=>SolvedChecklist | undefined, unreadable: ReadonlySet<string>, readingFor: (s: Star)=>string,
  choose: (path: Star[])=>void, locate: (s: Star)=>void) {
  const panel = dialog.querySelector<HTMLElement>('.cs-caption')!;
  const label = (id:string) => esc(b.ITEMS[id]?.name || id);
  const unit = (id:string) => b.ITEMS[id]?.fluid ? ' mB' : '';
  const button = (key:string,text:string) => {
    const aria = key==='paths' ? ' aria-expanded="'+expanded+'"' : '';
    return '<button class="cs-inline" data-cs="'+key+'"'+aria+'>'+text+'</button>';
  };
  let selected: Star, previewing: Star | undefined, stale = false;
  let uses = false, previous = '';
  let paths: Star[][] = [], expanded = false;
  const portrait = (s: Star, reading: string) =>
    '<div class="cs-portrait">'+icon(s.id)+'</div><strong>'+label(s.id)+
    (reading ? ' <span class="cs-reading">'+readingMarkup(reading)+'</span>' : '')+unit(s.id)+'</strong>';
  function update() {
    const s = previewing ?? selected;
    const plan = solved(), r = s.recipe, id = s.id;
    const space = r && ['rocket','launchPad'].includes(r.out);
    const manual = r && !space && !r.structure && !r.castingOnly && isManualCraftRecipe(b,r);
    const actionable = !previewing && r && !space && (manual || r.machine) && !host.visiting() &&
      !stale && s.stop !== 'cycle' && !r.structure && !r.castingOnly;
    const demand = host.demand();
    const target = plan?.targets.find(t=>t.itemId===id);
    const material = plan?.materials.find(m=>m.itemId===id && !m.isTool);
    const step = r && plan && demandStep(plan,id,r.id);
    let html = portrait(s,readingFor(s));
    const context = !plan ? '' : stale ? '选方已变，请重开' :
      (demand.pinned?'固定时 · ':'') + esc(host.plan().name);
    const missing = target?.remaining ?? material?.missing;
    if (missing != null) html += '<div>'+(demand.pinned?'固定时':'清单')+'缺 '+missing+unit(id)+'</div>';
    if (step) {
      html += '<div>'+(host.plan().targets.length>1?'整单':'计划')+' '+step.batches+' 批</div>';
      const result = receiptText(demand.receipts.get(step.recipeId));
      if (result) html += '<div>'+esc(result)+'</div>';
    }
    if (context) html += '<div class="cs-context">'+context+'</div>';
    if (unreadable.has(id)) html += '<div>当前维度库存不可读</div>';
    if (s.revisit) html += '<div>回到 '+label(id)+'（换了配方）</div>';
    if (s.stop === 'cycle') {
      html += '<div>配方回环';
      s.backs?.forEach((back,i) => {
        const text = '回到 '+label(back.id);
        html += ' · '+(previewing || !back.up ? text : button('backlink-'+i,text+' ›'));
      });
      html += '</div>';
    }
    if (!previewing && paths.length>1) {
      const current = paths.findIndex(path => path.every((p,i) => !i || p.parent === path[i-1]));
      html += '<div>'+button('paths','来路 '+(current+1)+'/'+paths.length+(expanded?' ⌃':' ›'))+'</div>';
      if (expanded) html += '<div class="cs-paths" role="group" aria-label="切换来路">'+paths.map((path,i) =>
        '<button class="cs-inline" data-cs="via-'+i+'" aria-pressed="'+(i===current)+'">'+
        (i+1)+' · '+path.slice(0,-1).map(p => label(p.id)).join(' → ')+'</button>').join('')+'</div>';
    }
    if (r && s.stop !== 'cycle') {
      const route = space ? 'NASA 工作台 · 航天组装' : manual ? '手工' :
        esc(b.Game.recipeMachineLabel?.(r) || (r.machine && b.ITEMS[r.machine]?.name) || '加工');
      const output = recipeOutputsMap(r)[id];
      html += '<div>'+(actionable ? button('preview',route+(manual?'合成 ›':' · 下单 ›')) : route)+'</div>';
      const max = manual && !stale && b.Game.craftMax ? b.Game.craftMax(r.id,host.dim()) : 0;
      const known = manual && !stale && b.Game.craftMax && Number.isSafeInteger(max) && max>=0;
      if (known && !demand.pinned) html += '<div class="cs-direct">本地可做 '+max+' 批 · 产出 '+(max*output)+unit(id)+'</div>';
      const entries = (map:Record<string,number>, multiplier = 1) => Object.entries(map).filter(([,q])=>q>0)
        .map(([k,q])=>'<span aria-label="'+label(k)+' '+(q*multiplier)+unit(k)+'">'+icon(k)+(q*multiplier)+unit(k)+'</span>').join('');
      html += '<div class="cs-items">'+entries(recipeInputsMap(r,!!manual))+' → '+entries(recipeOutputsMap(r))+'</div>';
      for (const [tool,wear] of Object.entries(recipeToolsMap(r)))
        html += '<div>'+esc(b.Catalog?.toolLabel?.(tool) || tool)+' 耐久 −'+wear+'</div>';
      if (r.catalysts) html += '<div class="cs-items">保留 '+entries(r.catalysts,1)+'</div>';
      if (step && host.checked(step.recipeId)) html += '<div>清单已手动勾选</div>';
    }
    if (s.boundary) html += '<div>'+esc(s.boundary)+'</div>';
    if (s.omitted) html += '<div>'+(s.depthLimit?'六层边界':'星图容量边界')+' · 未展开 '+
      s.omitted.map(label).join('、')+'</div>';
    const machine = material?.machineOwned ?? (demand.pinned ? 0 : readMachineBufferStock(b,host.dim(),id));
    if (machine) html += '<div>'+(demand.pinned?'固定时':'')+'机器内 '+machine+unit(id)+'</div>';
    if (!previewing && plan && !stale) {
      const rows = plan.steps.flatMap(t=>t.inputs.filter(i=>i.itemId===id).map(i=>
        '<div>'+label(t.itemId)+'用 '+i.needed+unit(id)+'</div>'));
      if (rows.length) html += button('uses','材料用途 '+(uses?'⌃':'›')) + (uses ? rows.join('') : '')+' ';
      else html += button('catalog-uses','材料用途 ›')+' ';
    }
    if (!previewing && !plan) html += button('catalog-uses','材料用途 ›')+' ';
    if (!previewing) html += button('relation','看清单 ›');
    if (html === previous) return;
    const focused = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.cs : '';
    const scroll = panel.querySelector('.cs-paths')?.scrollTop;
    panel.innerHTML = previous = html;
    if (scroll) panel.querySelector('.cs-paths')?.scrollTo(0,scroll);
    if (focused) panel.querySelector<HTMLElement>('[data-cs="'+focused+'"]')?.focus({preventScroll:true});
  }
  return {
    show(s:Star, changed:boolean) {
      if (selected!==s) paths=starPaths(s);
      selected=s;
      stale=changed;
      update();
    },
    reset() {
      previewing=undefined;
      uses=false;
      expanded=false;
      panel.parentElement!.scrollTop=0;
    },
    update,
    preview(s:Star) { previewing=s; update(); },
    restore() { previewing=undefined; update(); },
    handle(key:string) {
      if (key==='paths') expanded=!expanded;
      else if (key.startsWith('via-')) choose(paths[Number(key.slice(4))]);
      else if (key.startsWith('backlink-')) {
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
