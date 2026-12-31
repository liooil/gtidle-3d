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
  const cleanNote = async () => {
    assert.doesNotMatch(await caption.textContent(),/来路/);
    assert.equal(await $('.cs-paths,[data-cs="paths"],[data-cs^="via-"]').count(),0);
    assert.doesNotMatch(await page.locator('#craft-stars').getAttribute('aria-description'),/来路/);
  };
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
    if(config===copper) {
      for(const [id,label] of [['aluminiumSmallGear','0/2'],['wire','44/44'],['copperCable','0/36']])
        assert.equal(await star(id).locator('.cs-ratio').textContent(),label);
      assert.equal(await star('copper').count(),0);
    }
    if(config.root==='wire') assert.deepEqual(await $('.cs-ratio').allTextContents(),['0/1','0/1']);
    if(await $('.cs-switch').isVisible()) await $('button[data-display=all]').click();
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
    // Enumerate actual SVG paths only in this test. Each star should light its
    // shortest one, breaking ties by the first parent reached in breadth order.
    graph.forEach((_,i)=>{
      const routes=paths(i);
      assert.equal(routes[0].length,Math.min(...routes.map(r=>r.length)));
    });
    await cleanNote();
    return {graph,paths};
  }

  const {graph,paths}=await open(copper,52,77);
  assert.equal(new Set(graph.map(s=>s.id)).size,52);
  assert.equal(graph.find(s=>s.id==='aluminiumSmallGear').label,undefined);
  for(const id of ['shapeMoldCasing','moldPlate']) assert.equal(await star(id).count(),1);
  // Every consuming input in the displayed actual recipes must have an edge.
  assert.deepEqual(await page.evaluate(nodes=>{
    const missing=[];
    for(const [i,b] of [...document.querySelectorAll('[data-star]')].entries()) {
      b.focus({preventScroll:true});
      const lit=[...document.querySelectorAll('[data-ray].lit')];
      let cursor=i;
      for(let depth=0;cursor && depth<6;depth++) {
        const parent=nodes[cursor].parents[0];
        const index=lit.findIndex(ray=>+ray.dataset.ray===cursor && +ray.dataset.from===parent);
        if(index<0) break;
        lit.splice(index,1);
        cursor=parent;
      }
      if(cursor || lit.length) missing.push(['wrong chain',i]);
      if(/来路/.test(document.querySelector('.cs-caption').textContent) ||
        document.querySelector('#craft-stars :is(.cs-paths,[data-cs="paths"],[data-cs^="via-"])')) missing.push(['route UI',i]);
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
  for(const [id,parents,total,reading] of [['copper',2,22,'2048'],['wire',5,16,undefined],['copperCable',6,8,undefined]]) {
    const i=graph.findIndex(s=>s.id===id);
    assert.equal(graph[i].parents.length,parents);
    assert.equal(graph[i].label,reading);
    const routes=paths(i);
    assert.equal(routes.length,total);
    if (reading) await star(id).locator('.cs-ratio').click();
    else await star(id).click();
    if(id==='wire') {
      assert.match(await caption.innerText(),/机器内 44/);
      assert.match(await caption.innerText(),/持有\s*0/);
    }
    await cleanNote();
    await checkRoute(page,i,routes[0]);
    console.log(id,parents,'parents',total,'paths, default',routes[0]);
    if(id==='copper') await shot('copper');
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
  await checkRoute(page,0,[]);
  await star('wire').click();
  const wireIndex=graph.findIndex(s=>s.id==='wire');
  await checkRoute(page,wireIndex,paths(wireIndex)[0]);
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
    await cleanNote();
    await checkRoute(page,4,[2,4]);
    await shot('drawer-'+width);
    await page.keyboard.press('ArrowUp');
    await checkRoute(page,2,[2]);
    await page.keyboard.press('ArrowDown');
    await checkRoute(page,4,[2,4]);
    // Taking the longer plank -> log edge must not reassign log's parent.
    await star('plank').tap();
    await checkRoute(page,3,[1,3]);
    await page.keyboard.press('ArrowDown');
    await checkRoute(page,4,[2,4]);
    await page.keyboard.press('ArrowUp');
    await checkRoute(page,2,[2]);
  }
  await size(1440);
  await star('woodSlab').click();
  await page.evaluate(()=>{
    window.commonChanges=0;
    const observer=new MutationObserver(ms=>window.commonChanges+=ms.length);
    for(const n of document.querySelectorAll('[data-ray="1"],[data-star="1"]'))
      observer.observe(n,{attributeFilter:['class']});
  });
  await star('plank').hover();
  await checkRoute(page,1,[1,3]);
  await cleanNote();
  await page.mouse.move(0,0);
  await checkRoute(page,1,[1]);
  assert.equal(await page.evaluate(()=>window.commonChanges),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await star('plank').click();
  await checkRoute(page,3,[1,3]);
  await act('preview').click();
  await act('make').click();
  assert.equal(await $('.cs-return').getAttribute('d'),await $('[data-ray="3"][data-from="1"]').getAttribute('d'));
  assert.equal(await page.evaluate(()=>Game.count('plank')),2);
  assert.equal(await star('plank').locator('.cs-ratio').innerText(),'2');
  await page.emulateMedia({reducedMotion:'reduce'});

  const empty=await open({root:'oakDrawer',inventory:{log:12}},8,9);
  assert.deepEqual(empty.graph.map(s=>[s.id,s.parents,s.label]),[
    ['oakDrawer',[],undefined],['woodSlab',[0],undefined],['chest',[0],undefined],
    ['plank',[1,2],undefined],['log',[2,3],'12'],['flint',[2],undefined],
    ['gravel',[5],undefined],['stone',[6],undefined]]);
  await star('stone').click();
  await checkRoute(page,7,[2,5,6,7]);
  assert.equal(await $('.cs-ribbon').getAttribute('data-bookmark-recipe'),'lv_rock_stone');
  assert.doesNotMatch(await caption.innerText(),/配方回环|换了配方/);
  assert.equal(await act('preview').count(),1);
  await shot('drawer-stone');

  // All recipes for fire charge and gunpowder require each other.
  await open({root:'fireCharge'},6,5);
  await star('gunpowder').click();
  assert.match(await caption.innerText(),/配方回环.*回到 火焰弹/);
  assert.equal(await act('preview').count(),0);
  await shot('unavoidable');
  await act('backlink-0').click();
  assert.equal(await star('fireCharge').getAttribute('aria-pressed'),'true');
  assert.equal(await act('preview').count(),0);

  const wool=await open({root:'wool',target:'wool'},2,1);
  assert.deepEqual(wool.graph.map(s=>s.id),['wool','string']);
  assert.doesNotMatch(await caption.innerText(),/配方回环|换了配方/);
  await shot('wool');
  const wire=await open({root:'wire',target:'wire',explicit:'lv_wireUnpack_Copper2',
    books:['lv_wirePack_Copper2','lv_wire_Copper']},2,1);
  assert.deepEqual(wire.graph.map(s=>[s.id,s.parents,s.label]),[['wire',[],undefined],['copper',[0],undefined]]);
  assert.equal(await $('.cs-ribbon').getAttribute('data-bookmark-recipe'),'lv_wire_Copper');
  assert.doesNotMatch(await caption.innerText(),/配方回环|换了配方/);
  assert.match(await caption.innerText(),/仅试算/);
  assert.equal(await act('preview').count(),0);
  assert.equal(await $('.cs-items').count(),1);
  await shot('wire-direct');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage['gtidle3d.checklists.v1']).plans[0].targets[0].recipeId),
    'lv_wireUnpack_Copper2');
  await star('copper').click();
  await checkRoute(page,1,[1]);
  console.log('OK direct mill, isolated trial, rock breaker, wool, unavoidable fire charge loop');
  const capped=await open({root:'mvAssembler'},216,265);
  assert.equal(new Set(capped.graph.map(s=>s.id)).size,119);
  assert.equal(await star('aluminiumSmallGear').count(),1);
  const cuts=await $('[data-star]').evaluateAll(bs=>bs.map(b=>{
    b.focus({preventScroll:true});
    return document.querySelector('.cs-caption').innerText;
  }).filter(text=>text.includes('未展开')));
  assert.equal(cuts.length,61);
  assert.equal(cuts.filter(t=>t.includes('六层边界 · 未展开 ')).length,45);
  assert.equal(cuts.filter(t=>t.includes('星图容量边界 · 未展开 ')).length,16);
  console.log('free assembler depth cuts 45, capacity cuts 16');
  await shot('free-assembler');
}
