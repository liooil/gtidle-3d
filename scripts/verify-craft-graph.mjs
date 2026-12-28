import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRoute } from './verify-craft-colors.mjs';

const copper = {
  "root": "mvAssembler",
  "target": "mvAssembler",
  "books": [
    "lv_craft_MTERecipeLoader_182",
    "lv_craft_MetaGeneratedItem01_4287",
    "lv_craft_GT_CraftingRecipeLoader_539",
    "lv_craft_MetaGeneratedItem01_4254",
    "lv_gt_AssemblerRecipes_2832",
    "lv_cable_Copper1",
    "lv_craft_MetaGeneratedItem01_4140",
    "lv_craft_MetaGeneratedItem01_4176",
    "lv_rod_Aluminium",
    "lv_plate_Aluminium",
    "lv_hand_smallGear_Aluminium",
    "lv_craft_MTERecipeLoader_1871",
    "lv_wire_Copper",
    "lv_wirePack_Cupronickel2",
    "lv_wire_Cupronickel",
    "lv_polarize_Steelstick",
    "lv_rod_Steel",
    "nativeRubber_solid_plate",
    "nativePlate_Steel_426_steel",
    "lv_core_CircuitAssemblerRecipes_592",
    "lv_craft_GT_CraftingRecipeLoader_546",
    "lv_core_AssemblerRecipes_4281",
    "lv_wire_Gold",
    "lv_wire_RedAlloy",
    "circuitBoard",
    "coatedBoard",
    "vacuumTube",
    "resistor",
    "lv_fine_Copper",
    "glassTube",
    "redAlloyBolt",
    "lv_core_AssemblerRecipes_4061"
  ],
  "inventory": {
    "copper": 2048,
    "aluminium": 416,
    "cupronickel": 948,
    "steelRod": 18,
    "circuitBoard": 80,
    "resistor": 164,
    "redAlloyWire1": 28,
    "vacuumTube": 86,
    "diode": 2,
    "copperFineWire": 44,
    "gold": 50,
    "coalDust": 675,
    "phenolicBoard": 11
  },
  "buffer": 44
};
const wood = ['oakDrawer','woodSlab','chest','plank','flint'];
const drawer = {root:'oakDrawer',target:'mvAssembler',inventory:{log:12},books:wood};

export async function checkGraph(page) {
  const dir = process.env.STAR_DIR;
  if (dir) mkdirSync(dir,{recursive:true});
  const shot = async name => { if (dir) await page.screenshot({path:dir+'/'+name+'.png'}); };
  const $ = sel => page.locator('#craft-stars '+sel);
  const star = id => $('[data-star]:has([data-recipe-item="'+id+'"])');
  const act = key => $('[data-cs="'+key+'"]');
  const caption = $('.cs-caption');
  const size = width => page.setViewportSize({width,height:width===1440?900:width===960?670:844});
  await page.addInitScript(()=>localStorage.removeItem('idle-greg-save-v081-moon'));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#gtidle-craft-launch').waitFor();
  async function open(config, count, edges) {
    await size(1440);
    await page.evaluate(({target,explicit})=>{
      const plan={id:'a',name:'路径核对',targets:target?[{itemId:target,qty:1,recipeId:explicit||''}]:[],
        recipeOverrides:{},stopItems:[],checkedSteps:[],deductStock:true};
      localStorage.setItem('gtidle3d.checklists.v1',JSON.stringify({activeId:'a',plans:[plan]}));
    },config);
    await page.reload();
    await page.locator('#gtidle-craft-launch').waitFor();
    await page.evaluate(({root,books=[],inventory={},buffer})=>{
      Game.sandbox({powerGrid:false});
      const s=Game.state;
      Object.assign(s,{mode:'normal',inventory,containers:[],devices:s.devices.filter(d=>d.type==='bench'||(buffer&&d.type==='lvWiremill')),
        edges:[],groups:[],bookmarks:{items:[root,'diode','glassDust'],recipes:books}});
      s.settings.strict=true;
      // The sandbox seeds an eight-batch running order. Start with a free mill.
      const mill=s.devices.find(d=>d.type==='lvWiremill');
      if(mill) Object.assign(mill,{order:null,queue:[],status:'待机'});
      const bench=s.devices.find(d=>d.deployed && d.type==='bench');
      if(bench) bench.itemBuffer={in:{},out:buffer?{wire:buffer}:{}};
      render();
      selectCatalogItem(root);
    },config);
    await page.locator('#gtidle-craft-launch').click();
    await page.locator('button[data-view=atlas]').click();
    const ms=await page.locator('[data-starmap]').evaluate(b=>{
      const start=performance.now();
      b.click();
      document.querySelector('.cs-world').getBoundingClientRect();
      return performance.now()-start;
    });
    await page.locator('#craft-stars:not(.growing)').waitFor();
    await page.mouse.move(0,0);
    const graph=await page.evaluate(()=>{
      const nodes=[...document.querySelectorAll('[data-star]')].map(b=>({
        id:b.querySelector('[data-recipe-item]').dataset.recipeItem,
        label:b.querySelector('.cs-ratio')?.textContent,parents:[]}));
      for(const ray of document.querySelectorAll('[data-ray]')) nodes[+ray.dataset.ray].parents.push(+ray.dataset.from);
      return nodes;
    });
    const n=graph.reduce((a,s)=>a+s.parents.length,0);
    console.log(config.root,graph.length,'nodes',new Set(graph.map(s=>s.id)).size,'items',n,'edges',ms.toFixed(1),'ms');
    assert.equal(graph.length,count);
    assert.equal(n,edges);
    await checkRoute(page,0,[]);
    const paths=(i,trail=[])=>{
      assert.ok(!trail.includes(i)&&trail.length<=6);
      const parents=graph[i].parents;
      return parents.length?parents.flatMap(j=>paths(j,[i,...trail]).map(path=>[...path,i])):[[]];
    };
    graph.forEach((_,i)=>paths(i));
    return {graph,paths};
  }

  const {graph,paths}=await open(copper,52,77);
  assert.equal(new Set(graph.map(s=>s.id)).size,52);
  assert.equal(graph.find(s=>s.id==='aluminiumSmallGear').label,'0/2');
  for(const id of ['shapeMoldCasing','moldPlate']) assert.equal(await star(id).count(),1);
  // Every consuming input in the displayed actual recipes must have an edge.
  assert.deepEqual(await page.evaluate(nodes=>{
    const missing=[];
    for(const [i,b] of [...document.querySelectorAll('[data-star]')].entries()) {
      b.focus({preventScroll:true});
      const marked=document.querySelector('.cs-ribbon').dataset.bookmarkRecipe;
      if(!marked) continue;
      const first=document.querySelector('.cs-caption .cs-items');
      const inputs=[];
      for(const child of first.childNodes) {
        if(child.nodeType===Node.TEXT_NODE && child.textContent.includes('→')) break;
        if(child instanceof HTMLElement) inputs.push(child);
      }
      for(const el of inputs) {
        const id=el.querySelector('[data-recipe-item]')?.dataset.recipeItem;
        if(!id || (!ITEMS[id]?.tool && !nodes.some(s=>s.id===id && s.parents.includes(i)))) missing.push([marked,id]);
      }
    }
    document.querySelector('[data-star="0"]').focus();
    return missing;
  },graph),[]);
  await shot('assembler');
  for(const [id,parents,total,reading] of [['copper',2,22,undefined],['wire',5,16,'44/44'],['copperCable',6,8,'0/36']]) {
    const i=graph.findIndex(s=>s.id===id);
    assert.equal(graph[i].parents.length,parents);
    assert.equal(graph[i].label,reading);
    const routes=paths(i);
    assert.equal(routes.length,total);
    if (reading) await star(id).locator('.cs-ratio').click();
    else {
      await star(id).click();
      assert.equal(await page.evaluate(()=>Game.count('copper')),2048);
    }
    await act('paths').click();
    assert.equal(await act('paths').getAttribute('aria-expanded'),'true');
    assert.equal(await $('[data-cs^=via-]').count(),total);
    for(const j of routes.keys()) {
      await act('via-'+j).click();
      await checkRoute(page,i,routes[j]);
      assert.equal(await act('via-'+j).getAttribute('aria-pressed'),'true');
    }
    console.log(id,parents,'parents',total,'verified paths');
    if(id==='copper') await shot('copper-routes');
  }
  await star('aluminiumSmallGear').click();
  await act('preview').click();
  await $('.cs-face [data-batch]').fill('2');
  assert.match(await $('.cs-face').innerText(),/2 批/);
  await act('dismiss').click();
  await shot('gear');
  await star('wire').click();
  await act('preview').click();
  assert.ok(await $('.cs-face').isVisible());
  await shot('wire-preview');
  await act('dismiss').click();
  await act('root').click();
  await act('back').click();
  const wireIndex=graph.findIndex(s=>s.id==='wire');
  await checkRoute(page,wireIndex,paths(wireIndex).at(-1));
  await act('preview').click();
  assert.match(await $('.cs-face').innerText(),/定量 1 批/);
  await act('order').evaluate(b=>{b.click();b.click();});
  assert.match(await $('.cs-face').innerText(),/已接单/);
  assert.deepEqual(await page.evaluate(()=>{
    const m=Game.state.devices.find(d=>d.type==='lvWiremill');
    return [m.order.recipe,m.order.batch,m.output,m.queue?.length||0];
  }),['lv_wire_Copper',1,'machine',0]);
  await shot('wire-order');

  const logs=await open(drawer,7,8);
  assert.deepEqual(logs.paths(4),[[2,4],[1,3,4],[2,3,4]]);
  await shot('drawer');
  for(const width of [1440,960,651,390]) {
    await size(width);
    await star('log').tap();
    if(!await act('via-0').count()) await act('paths').tap();
    for(const i of [0,2,1]) {
      const via=act('via-'+i);
      if(width===390) await via.tap();
      else { await via.focus(); await page.keyboard.press('Enter'); assert.ok(await via.evaluate(b=>b===document.activeElement)); }
      await checkRoute(page,4,logs.paths(4)[i]);
    }
    await shot('drawer-'+width);
    await page.keyboard.press('ArrowUp');
    await checkRoute(page,3,[1,3]);
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  await star('plank').click();
  await act('paths').click();
  await act('via-1').click();
  await act('preview').click();
  await $('.cs-face [data-n="1"]').first().click();
  await act('make').click();
  assert.equal(await $('.cs-return').getAttribute('d'),await $('[data-ray="3"][data-from="2"]').getAttribute('d'));
  assert.equal(await page.evaluate(()=>Game.count('plank')),2);
  await page.emulateMedia({reducedMotion:'reduce'});

  await open({root:'oakDrawer',inventory:{log:12}},9,10);
  await star('smoothStone').click();
  assert.match(await caption.innerText(),/配方回环.*回到 圆石/);
  assert.equal(await act('preview').count(),0);
  await shot('loop');
  await act('backlink-0').click();
  assert.equal(await star('stone').count(),1);
  assert.equal(await star('stone').getAttribute('aria-pressed'),'true');
  assert.equal(await act('preview').count(),0);
  await open({root:'wool',target:'wool'},2,1);
  assert.match(await caption.innerText(),/配方回环.*回到 羊毛/);
  assert.equal(await act('preview').count(),0);
  await shot('wool');
  await open({root:'wire',target:'wire',explicit:'lv_wireUnpack_Copper2',
    books:['lv_wirePack_Copper2','lv_wire_Copper']},4,3);
  await star('wire').nth(1).click();
  assert.match(await caption.innerText(),/回到 .*换了配方/);
  assert.equal(await star('copper').count(),1);
  await checkRoute(page,2,[1,2]);
  await shot('wire-revisit');
  const capped=await open({root:'mvAssembler'},213,266);
  assert.equal(new Set(capped.graph.map(s=>s.id)).size,107);
  assert.equal(await star('aluminiumSmallGear').count(),1);
  const cuts=await $('[data-star]').evaluateAll(bs=>bs.map(b=>{
    b.focus({preventScroll:true});
    return document.querySelector('.cs-caption').innerText;
  }).filter(text=>text.includes('未展开')));
  assert.ok(cuts.length && cuts.every(t=>t.includes('六层边界 · 未展开 ')));
  console.log('free assembler cuts only at depth six',cuts.length);
  await shot('free-assembler');
}
