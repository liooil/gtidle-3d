import { expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/gtidle/bridge';
import { solveCraftingChecklist, type CraftingPlanSpec } from '../src/craft/checklist-engine';
import { batches } from '../src/craft/recipe-action';
import { demandStep, demandOwned, pinChecklist, planRoute } from '../src/craft/checklist-pin';
import { starTree, type Star } from '../src/craft/star-tree';
import { starView } from '../src/craft/star-view';
import { field,refit } from '../src/craft/star-field';
import { quantities, starReading, readingMarkup, shortReading } from '../src/craft/star-quantity';
import { newOpportunities, relation } from '../src/craft/star-actions';
import { inspectMachine, submitOrder } from '../src/craft/star-order';

function trip() {
  const plan: CraftingPlanSpec = { id:'trip', name:'出发前', deductStock:true, checkedSteps:[],
    targets:[{ itemId:'box', qty:1 },{ itemId:'rod', qty:2 }],
    recipeOverrides:{ plank:'plank' }, stopItems:['log'] };
  const recipes: GtIdleRecipe[] = [
    {id:'box',out:'box',n:1,input:{plank:4,log:4}},
    {id:'sticks',out:'rod',n:2,input:{plank:2}},
    {id:'saw',out:'plank',n:4,input:{log:1}},
    {id:'plank',out:'plank',n:2,input:{log:1}},
    {id:'log',out:'log',n:1,input:{box:1}},
  ];
  const stock: Record<string,number> = {log:7};
  const b = { ITEMS:{box:{},log:{},plank:{},rod:{}}, RECIPES:recipes,
    Game:{state:{containers:[],devices:[]},count:(id:string)=>stock[id]||0,
      craftMax:(rid:string)=>rid==='plank' ? stock.log : (stock.plank||0) >= (rid==='sticks'?2:4) ? 1 : 0}
  } as unknown as GtIdleLiveBridge;
  const solve = () => solveCraftingChecklist(b,plan,'overworld');
  const tree = () => starTree(b,'box',new Set(['saw']),{plan,rootRecipe:''});
  return {plan,stock,b,solve,tree};
}

it('omits only stockless unplanned labels and never fabricates missing stock',()=>{
  expect(starReading(0,undefined)).toBe('');
  expect(starReading(6,undefined)).toBe('6');
  expect(starReading(6,NaN)).toBe('6');
  expect(starReading(0,3)).toBe('0/3');
  expect(starReading(30,12)).toBe('30/12');
  expect(starReading(6,0)).toBe('6/0');
  expect(starReading(undefined,3)).toBe('?/3');
  expect(starReading(NaN,undefined)).toBe('');
});

it('exploration uses neutral single counts even for items with planned shortages',()=>{
  for (const n of [undefined,NaN,-1,0,2,2048,12345678]) {
    const label=starReading(n,undefined);
    expect(label).toBe(n && n>0 ? String(n) : '');
    expect(shortReading(label)).toBe(false);
    expect(readingMarkup(label)).toBe(label);
  }
  expect(readingMarkup(starReading(2,4))).toBe('<b>2</b>/4');
});

it('keeps the target quantity when the same item is an input elsewhere',()=>{
  const {plan,solve,tree}=trip();
  plan.targets.push({itemId:'plank',qty:12,recipeId:'plank'});
  const need=quantities(solve());
  expect(need.get(tree()[1].id)).toBe(12);
  plan.targets=[];
  expect(quantities(solve()).size).toBe(0);
});

it('uses whole-plan inputs for intermediates and materials for repeated leaves',()=>{
  const {stock,tree,solve,plan,b}=trip();
  stock.log=1;
  const stars=tree();
  const observed=new Map<string,number>();
  const solved=solveCraftingChecklist(b,plan,'overworld',{total:observed,accessible:new Map()});
  const need=quantities(solved);
  expect(stars.filter(s=>s.id==='log').map(s=>s.parents.length)).toEqual([2]);
  expect(stars.map(s=>need.get(s.id))).toEqual([1,6,7]);
  expect(observed.get('plank')).toBe(0);
  plan.checkedSteps=['plank'];
  plan.deductStock=false;
  expect([...quantities(solve()).entries()].sort()).toEqual([['box',1],['log',7],['plank',6],['rod',2]]);
  expect(relation(plan,solve(),'log',undefined,true).text).toBe('清单缺 6');
  stock.log=9;
  expect([...quantities(solve()).entries()].sort()).toEqual([['box',1],['log',7],['plank',6],['rod',2]]);
});

it('marks only known stock below known demand',()=>{
  for (const text of ['0/3','6/12','3/13']) expect(shortReading(text)).toBe(true);
  for (const text of ['0/0','30/12','4/4','?/12','6','']) expect(shortReading(text)).toBe(false);
  for (const text of ['0/3','6/12','3/13','1.5/2']) {
    const [owned, need] = text.split('/');
    expect(readingMarkup(text)).toBe('<b>'+owned+'</b>/'+need);
  }
  for (const text of ['0/0','30/12','12/12','?/12','6','']) expect(readingMarkup(text)).toBe(text);
});

it('distinguishes zero, unknown, tool wear and cycles; keeps the full graph intact',()=>{
  const {tree,solve,plan,b}=trip();
  const stars=tree(), solved=solve();
  const row=solved.materials.find(m=>m.itemId==='log')!;
  row.isTool=true;
  expect(quantities(solved).get(stars[2].id)).toBeUndefined();
  row.isTool=false;
  row.needed=0;
  expect(quantities(solved).get(stars[2].id)).toBe(0);
  expect(quantities(undefined).get(stars[2].id)).toBeUndefined();
  expect(stars[1].children).toHaveLength(1);
  for(const w of [360,390,651,960,1440]){
    const labels=stars.map(()=>'128/234')
    const f=field(stars,labels,w,844,w>890)
    expect(f.edges.length).toBe(stars.reduce((n,s)=>n+s.parents.length,0))
    for(const p of f.pos){
      expect(p.box!.x+p.box!.w).toBeLessThan(f.D/2)
      expect(p.stretch).toBeGreaterThan(0)
    }
    expect(refit(f,stars.map(()=>'12345678/12345678')).every(r=>r>0)).toBe(true)
  }
  plan.stopItems=[];
  const cycled=tree();
  const cycle=cycled.find(s=>s.stop==='cycle')!;
  expect(cycle.id).toBe('box');
  expect(quantities(solve()).get(cycle.id)).toBe(1);
  plan.stopItems=['plank'];
  delete plan.recipeOverrides.plank;
  expect(starTree(b,'box',new Set(),{plan,rootRecipe:''})[1].material).toBe(true);
});

it('keeps path quantities separate from aggregated batches and honors the pinned step',()=>{
  const {plan,tree,b,solve}=trip();
  plan.targets[0].qty=8;
  const [root,plank,log]=tree();
  expect(root.count).toBe(1);
  expect(plank.count).toBe(4);
  expect(plank.recipe?.id).toBe('plank');
  expect(log.boundary).toBe('清单到此为止');
  expect(relation(plan,solve(),'plank',plank.recipe).text).toContain('17 批');
  expect(starTree(b,'plank',new Set(),{plan,rootRecipe:'saw'})[0].recipe?.id).toBe('saw');
});

it('does not silently substitute an invalid override or follow a cycle',()=>{
  const {plan,tree}=trip();
  plan.recipeOverrides.plank='removed';
  expect(tree()[1].boundary).toContain('不可用');
  delete plan.recipeOverrides.plank;
  expect(tree()[1].recipe?.id).toBe('saw');
  plan.stopItems=[];
  expect(tree().some(s=>s.stop==='cycle')).toBe(true);
});

it('links only a direct newly ready target, never a checked, indirect or spent opportunity',()=>{
  const {plan,stock,solve}=trip();
  const before=solve();
  stock.plank=2;
  const opportunities=()=>newOpportunities(before,solve(),new Set(['plank']));
  expect(opportunities().map(t=>t.itemId)).toEqual(['rod']);
  expect(newOpportunities(before,solve(),new Set(['log']))).toHaveLength(0);
  expect(newOpportunities(before,solve(),new Set(['plank']),'rod')).toHaveLength(0);
  plan.checkedSteps=['sticks'];
  expect(opportunities()).toHaveLength(0);
  plan.checkedSteps=[];
  plan.deductStock=false;
  expect(opportunities().map(t=>t.itemId)).toEqual(['rod']);
  expect(newOpportunities(before,{...solve(),dim:'garden'},new Set(['plank']))).toHaveLength(0);
  plan.deductStock=true;
  stock.plank=0;
  expect(opportunities()).toHaveLength(0);
});

it('distinguishes other routes, legacy inventory settings, raw materials and secondary products',()=>{
  const {plan,solve,stock}=trip();
  stock.plank=2;
  plan.deductStock=false;
  const solved=solve();
  expect(relation(plan,solved,'box').different).toBe(true);
  expect(relation(plan,solved,'log').row?.kind).toBe('material');
  const r=solved.steps.find(s=>s.recipeId==='plank')!.recipe;
  expect(relation(plan,solved,'plank',r).text).toBe('同配方共 2 批');
  expect(solved.deductStock).toBe(true);
  plan.deductStock=true;
  expect(solve()).toEqual(solved);
  solved.byproducts.push({itemId:'extra',qty:1,isFluid:false});
  expect(relation(plan,solved,'extra').text).toContain('预计');
  expect(relation(plan,solved,'unknown').row).toBeUndefined();
});

it('rejects changed machine state and never treats a no-op or failed save as acceptance',()=>{
  const dev={id:'d',dim:'m',type:'mill',deployed:true,paused:false,status:'空转',order:null as unknown};
  const r={id:'r',out:'x',n:1,machine:'mill'};
  let writes=0;
  const b={ITEMS:{mill:{}},Game:{state:{devices:[dev]},order:()=>{writes++;},save:()=>true,
    orderSlots:()=>4,automaticOnlyMachine:()=>false,machineRecipes:()=>[r]},render:()=>{} } as unknown as GtIdleLiveBridge;
  const preview=inspectMachine(b,'m','d',r)!;
  dev.paused=true;
  expect(submitOrder(b,'m',r,preview)).toMatch(/暂停/);
  dev.paused=false;
  dev.status='等待供电';
  expect(submitOrder(b,'m',r,preview)).toMatch(/供电/);
  expect(writes).toBe(0);
  dev.status='空转';
  expect(submitOrder(b,'m',r,preview)).toMatch(/未确认/);
  b.Game.order=()=>{dev.order={recipe:'r',batch:1,mode:'finite',done:0,remaining:1}; Object.assign(dev,{output:'machine'});};
  b.Game.save=()=>false;
  expect(submitOrder(b,'m',r,preview)).toMatch(/未确认/);
});

it('submits the requested finite batch count and verifies primary and queued entries',()=>{
  const dev = {id:'d',dim:'m',type:'mill',deployed:true,paused:false,status:'空转',order:null as unknown,queue:[] as unknown[]};
  const r = {id:'r',out:'x',n:1,machine:'mill'};
  let ordered = 0;
  const b = {ITEMS:{mill:{}},Game:{state:{devices:[dev]},
    order:(_id:string,_rid:string,_mode:string,n:number)=>{
      ordered=n; const next={recipe:'r',mode:'finite',batch:n,remaining:n,done:0};
      if(dev.order)(dev.queue as any[]).push({...next,output:'machine'}); else dev.order=next;
      Object.assign(dev,{output:'machine'});
    }, save:()=>true, orderSlots:()=>8, automaticOnlyMachine:()=>false, machineRecipes:()=>[r]},
    render:()=>{}} as unknown as GtIdleLiveBridge;
  const accepted=submitOrder(b,'m',r,inspectMachine(b,'m','d',r)!,36);
  expect(ordered).toBe(36);
  expect(accepted).toMatchObject({text:'已接单 · 定量 36 批',id:'d'});
  expect(dev.order).toMatchObject({recipe:'r',mode:'finite',batch:36,remaining:36,done:0});
  const queued=submitOrder(b,'m',r,inspectMachine(b,'m','d',r)!,5);
  expect(ordered).toBe(5);
  expect(queued).toMatchObject({text:'已排队 · 前有 1 单 · 定量 5 批',id:'d'});
  expect(dev.queue[0]).toMatchObject({recipe:'r',mode:'finite',batch:5,remaining:5,output:'machine'});
  expect(submitOrder(b,'m',r,inspectMachine(b,'m','d',r)!,0)).toMatch(/1–999/);
});

it('prefills aggregate batches only for the requested deterministic product and displayed route',()=>{
  const {solve,plan,stock,b}=trip();
  const solved=solve();
  const plank=demandStep(solved,'plank','plank')!;
  expect(plank.batches).toBe(3); // 4 for the box and 2 for sticks, 2 per batch
  expect(demandStep(solved,'plank','plank',true)).toBeUndefined();
  expect(demandStep(solved,'plank','saw')).toBeUndefined();
  expect(demandStep({...solved,steps:[plank,plank]},'plank','plank')).toBeUndefined();
  plan.targets.push({itemId:'plank',qty:2,recipeId:'saw'});
  const both=solve();
  expect(demandStep(both,'plank','saw')?.batches).toBe(1);
  expect(demandStep(both,'plank','plank')?.batches).toBe(3);
  const fixed=pinChecklist(b,both,planRoute(b,plan),plan);
  plan.recipeOverrides.plank='saw';
  stock.plank=80;
  const root=starTree(b,'plank',new Set(),{plan:fixed.plan,pin:fixed,rootRecipe:'saw'});
  expect(root[0].recipe?.id).toBe('saw');
  expect(starTree(b,'box',new Set(),{plan:fixed.plan,pin:fixed,rootRecipe:'box'})[1].recipe?.id).toBe('plank');
  expect(demandOwned(fixed.solved,'plank')).toBe(0);
  expect(demandOwned(solve(),'plank')).toBe(80);
  expect(demandStep(solve(),'plank','saw')).toBeUndefined();
});

it('rejects byproducts, chance-only outputs, stopped branches and missing ownership',()=>{
  const {plan,solve}=trip();
  const solved=solve(), step=demandStep(solved,'plank','plank')!;
  step.recipe.outputs={plank:2,dust:1};
  expect(demandStep(solved,'dust','plank')).toBeUndefined();
  delete step.recipe.outputs.plank;
  expect(demandStep(solved,'plank','plank')).toBeUndefined();
  expect(demandOwned(solved,'dust')).toBeUndefined();
  delete plan.recipeOverrides.plank;
  plan.stopItems.push('plank');
  expect(demandStep(solve(),'plank','plank')).toBeUndefined();
  expect([0,1,36,999,1200].map(batches)).toEqual([1,1,36,999,999]);
});

it('keeps 216 long numeric strings, real edges and positive label clearance on short and wide screens',()=>{
  const stars:Star[]=[];
  for(let index=0;index<216;index++){
    const parent=index?stars[Math.floor((index-1)/5)]:undefined;
    const depth=parent?parent.depth+1:0;
    const a=index*2.4, radius=110*depth;
    const node:Star={id:'i'+index,index,depth,parent,parents:parent?[parent]:[],children:[],
      count:1,alternatives:0,x:Math.cos(a)*radius,y:Math.sin(a)*radius,angle:a,radius,size:42,weight:1};
    stars.push(node);
    parent?.children.push(node);
  }
  const labels=stars.map(()=>'12345678/12345678');
  for(const [width,height] of [[360,800],[390,667],[651,844],[1440,900]]){
    const graph=field(stars,labels,width,height,width>890);
    expect(graph.edges.length).toBe(215);
    expect(field(stars,labels,width,height,width>890)).toBe(graph);
    for(const p of graph.pos){
      const b=p.box!;
      expect(b.w).toBeGreaterThan(0);
      expect(b.x+b.w).toBeLessThan(graph.D/2);
      expect(graph.cy+b.y+b.h).toBeLessThan(height-(width>890?0:height<711?116:127));
      expect(graph.pos.some(q=>{
        const r=q.box!;
        return p!==q && ((b.x<r.x+r.w&&b.x+b.w>r.x&&b.y<r.y+r.h&&b.y+b.h>r.y)||
          (b.x<q.x+q.size/2&&b.x+b.w>q.x-q.size/2&&b.y<q.y+q.size/2&&b.y+b.h>q.y-q.size/2));
      }),JSON.stringify([width,p, graph.pos.filter(q=>q!==p&&Math.hypot(p.x-q.x,p.y-q.y)<22)])).toBe(false);
    }
  }
});

it('filters only blank occurrences, keeps the root, and traces actual visible parents',()=>{
  const graph:Star[]=[];
  function node(id:string,...parents:number[]){
    const links=parents.map(i=>graph[i]);
    const s:Star={id,index:graph.length,parent:links[0],parents:links,children:[],
      depth:links[0]?links[0].depth+1:0,count:1,alternatives:0,x:0,y:0,angle:0,radius:0,size:45,weight:1};
    graph.push(s);
    for(const p of links)p.children.push(s);
  }
  node('root'); node('hidden',0); node('input',0); node('other',0);
  node('shared',1,2,3); node('island',1); node('shared',5);
  graph[4].backs=[{id:'hidden',up:1}];
  const readings=['','','?/1','0/1','44/4','6/0','44/4'];
  const {stars,source}=starView(graph,readings,true);
  expect(source.map(s=>s.index)).toEqual([0,2,3,4,5,6]);
  expect(stars[3].parents.map(s=>s.id)).toEqual(['input','other']);
  expect(stars[3].parent).toBe(stars[1]);
  expect(stars[3].backs?.[0].up).toBe(0);
  expect(stars[4].parents).toHaveLength(0);
  expect(stars[4].children[0]).toBe(stars[5]);
  expect(stars[5].parent).toBeUndefined();
  expect(graph[4].parent).toBe(graph[1]);
  expect(starView(graph,readings,false).stars).toBe(graph);
  const solo=starView(graph,graph.map(()=>''),true).stars;
  expect(solo).toHaveLength(1);
  expect(field(solo,[''],390,844,false).edges).toHaveLength(0);
  const layout=field(stars,source.map(s=>readings[s.index]),390,844,false);
  expect(layout.edges).toHaveLength(5);
  expect(layout.pos.every(p=>Number.isFinite(p.x+p.y))).toBe(true);
});

it('places all 25 stars in islands without inventing edges, independent of recipe depth',()=>{
  const root=trip().tree()[0];
  const stars:Star[]=Array.from({length:25},(_,index)=>({...root,index,depth:index?1:0,parents:[],children:[]}));
  stars[0].children=stars.slice(1);
  for (const s of stars.slice(1))s.parents=[stars[0]];
  for(const [w,h] of [[390,844],[651,844],[960,670],[1440,900]]){
    const f=field(stars,stars.map(()=>'2/4'),w,h,w>890);
    expect(f.groups).toHaveLength(4);
    expect(f.edges).toHaveLength(24);
    expect(f.groups.flat().sort((a,b)=>a-b)).toEqual(stars.map(s=>s.index));
    expect(f.pos[0].size).toBeGreaterThan(Math.max(...f.pos.slice(1).map(p=>p.size)));
    expect(f.pos.every(p=>Math.abs(p.x)+p.size/2<f.D/2)).toBe(true);
  }
});
