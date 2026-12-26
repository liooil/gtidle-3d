import { expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/gtidle/bridge';
import { solveCraftingChecklist, type CraftingPlanSpec } from '../src/craft/checklist-engine';
import { starTree } from '../src/craft/star-tree';
import { placeNames, starFacts } from '../src/craft/star-names';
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

it('names a shared shortfall once and never divides it among the paths',()=>{
  const {stock,tree,solve,plan,b}=trip();
  stock.log=1;
  const stars=tree();
  const observed=new Map<string,number>();
  const solved=solveCraftingChecklist(b,plan,'overworld',{total:observed,accessible:new Map()});
  const facts=starFacts(stars,solved);
  const logs=stars.filter(s=>s.id==='log');
  expect(logs.map(s=>s.count)).toEqual([4,2]);
  expect(logs.map(s=>facts.get(s.index)?.short)).toEqual(['共缺 6','共缺 6']);
  for (const disc of [386,855]) {
    const names=placeNames(stars,facts,false,disc,{zoom:1,x:0,y:0},id=>id);
    expect(names.filter(t=>t.label==='log')).toHaveLength(1);
    expect(names.find(t=>t.label==='plank')?.short).toBe('可手作');
  }
  expect(observed.get('plank')).toBe(0);
  expect(facts.get(1)?.text).toBe('计划 3 批 · 可手作');
  expect(starFacts(stars,solved,true).get(1)?.kind).toBe('step');
  plan.checkedSteps=['plank'];
  plan.deductStock=false;
  const theoretical=starFacts(stars,solve());
  expect(theoretical.get(1)?.text).toBe('理论 3 批 · 已手动勾选');
  expect(theoretical.get(2)?.text).toContain('理论差额 6');
  expect(relation(plan,solve(),'log',undefined,true).text).toBe('理论差额 6');
  stock.log=7;
  expect(starFacts(stars,solve()).get(2)?.kind).toBe('quiet');
});

it('does not attach tool, cycle or changed recipe facts to a material star',()=>{
  const {tree,solve,stock,plan,b}=trip();
  stock.log=0;
  const stars=tree(), solved=solve();
  const row=solved.materials.find(m=>m.itemId==='log')!;
  row.isTool=true;
  expect(starFacts(stars,solved).has(2)).toBe(false);
  row.isTool=false;
  row.isFluid=true;
  expect(starFacts(stars,solved).get(2)?.short).toBe('共缺 7 mB');
  plan.recipeOverrides.plank='saw';
  expect(starFacts(stars,solve()).has(1)).toBe(false);
  plan.stopItems=[];
  const cycled=tree();
  expect(starFacts(cycled,solve()).has(cycled.find(s=>s.stop==='cycle')!.index)).toBe(false);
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
  expect(opportunities()).toHaveLength(0);
  plan.deductStock=true;
  stock.plank=0;
  expect(opportunities()).toHaveLength(0);
});

it('distinguishes other routes, theoretical totals, raw materials and secondary products',()=>{
  const {plan,solve}=trip();
  plan.deductStock=false;
  const solved=solve();
  expect(relation(plan,solved,'box').different).toBe(true);
  expect(relation(plan,solved,'log').row?.kind).toBe('material');
  const r=solved.steps.find(s=>s.recipeId==='plank')!.recipe;
  expect(relation(plan,solved,'plank',r).text).toContain('理论');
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
