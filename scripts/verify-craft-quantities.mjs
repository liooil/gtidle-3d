import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

export async function checkQuantities(page) {
  const dir = process.env.STAR_DIR;
  if (dir) mkdirSync(dir,{recursive:true});
  const $ = s=>page.locator(s);
  const act = key=>$('[data-cs="'+key+'"]');
  const star = id=>$('[data-star]:has([data-recipe-item="'+id+'"])').first();
  const read = id=>star(id).locator('.cs-ratio');
  const caption = $('.cs-caption');
  const solves = ()=>page.evaluate(()=>window.quantitySolves);
  const shot = async name=>{
    await page.mouse.move(0,0);
    await page.waitForTimeout(160);
    if (dir) await page.screenshot({path:dir+'/'+name+'.png'});
  };
  const size = async width=>{
    await page.setViewportSize({width,height:width===1440?900:width===960?670:844});
    await page.waitForTimeout(100);
  };
  await page.addInitScript(()=>localStorage.removeItem('idle-greg-save-v081-moon'));
  await page.emulateMedia({reducedMotion:'reduce'});
  await $('#gtidle-craft-launch').waitFor();
  async function prepare(kind) {
    await size(1440);
    await page.evaluate(kind=>{
      const space=['rocket','simple','stop','dense'].includes(kind),free=kind==='free';
      const overrides={};
      function expand(id,d){
        if(d>4||overrides[id]) return;
        const r=Catalog.recipes(id,'makes')[0];
        if(!r)return;
        overrides[id]=r.id;
        for(const k of Object.keys(r.input||{}))expand(k,d+1);
      }
      if(space){
        if(kind==='rocket'||kind==='dense') expand('rocket',0);
        if(kind==='rocket') delete overrides.ingotHeavy1;
      }
      else overrides.plank='plank';
      const id=space?'rocket':free?'plank':'chest';
      const plan={id:'a',name:space?'火箭计划':'林间小屋',deductStock:kind!=='theory',checkedSteps:[],
        stopItems:kind==='rocket'?['ingotHeavy1']:kind==='stop'?['mod_IndustrialCraft2_blockRubber_0']:space?[]:['log','flint'],recipeOverrides:overrides,
        targets:[{itemId:id,qty:space?1:free?12:3,recipeId:space?Catalog.recipes(id,'makes')[0].id:id}]};
      if(kind==='dense') plan.targets=['siliconSGHotIngot','rocket','rocketControlComputerT1','display',
        'heavyDutyPlateT1','chest','stick','steelPlate','stainlessSteelScrew'].map(itemId=>({
          itemId,qty:itemId==='siliconSGHotIngot'?4:itemId==='stick'?2:1,
          recipeId:itemId==='stick'?'sticks':Catalog.recipes(itemId,'makes')[0]?.id}));
      if(kind==='multi') plan.targets.push({itemId:'stick',qty:2,recipeId:'sticks'});
      localStorage.setItem('gtidle3d.checklists.v1',JSON.stringify({activeId:'a',plans:[plan]}));
    },kind);
    await page.reload();
    await $('#gtidle-craft-launch').waitFor();
    await page.evaluate(kind=>{
      Game.sandbox({powerGrid:false});
      Object.assign(Game.state,{mode:'normal',inventory:kind==='rocket'?
        {rocketFin:4,rocketNoseCone:1,rocketEngine:1,heavyDutyPlateT1:3,smallFuelCanisterModule:1,log:100}:
        ['simple','stop','dense'].includes(kind)?{log:100}:{log:12,plank:6,flint:4},containers:[],devices:Game.state.devices.filter(d=>d.type==='bench'),
        edges:[],groups:[],bookmarks:{items:[],recipes:[]}});
      render();
      selectCatalogItem(kind==='rocket'?'rocket':'chest');
    },kind);
    await $('#gtidle-craft-launch').click();
    if (kind==='free') {
      await $('button[data-view=atlas]').click();
      await $('[data-starmap]').click();
    } else {
      await $('button[data-view=plan]').click();
      await $('[data-sky=target][data-item='+(['simple','dense','stop','rocket'].includes(kind)?'rocket':'chest')+']').click();
    }
    await $('#craft-stars:not(.growing)').waitFor();
    assert.equal(await $('#cs-title').innerText(),'✧ 合成星图');
    assert.equal(await $('.cs-name,.cs-branches,.cs-legend,[data-fact],[data-star][data-craft-tip]').count(),0);
    assert.doesNotMatch(await $('#craft-stars').innerText(),/拥有数量|可自动合成|看工序/);
  }
  const inspect=async (kind,full=false)=>{
    const result=await page.evaluate(full=>{
      const stars=[...document.querySelectorAll('[data-star]')];
      const ratios=stars.map(b=>b.querySelector('.cs-ratio'));
      const failures=[];
      const rects=ratios.map(e=>e.getBoundingClientRect());
      const boxes=stars.map(e=>e.getBoundingClientRect());
      for(const [i,b] of stars.entries()) {
        const r=rects[i];
        if(!/^([0-9.]+|—)\/([0-9.]+|—)$/.test(b.innerText)||r.height<16||r.x<boxes[i].x+boxes[i].width/2||
          r.y<boxes[i].y+boxes[i].height/2) failures.push(['label',i,b.innerText]);
        for(const [j,t] of [...rects,...boxes].entries()) {
          if(i!==j%stars.length && r.x<t.right&&r.right>t.x&&r.top<t.bottom&&r.bottom>t.top) failures.push(['overlap',i,j]);
        }
        if(!full) for(const t of [r,boxes[i]]) if(!b.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2))||
          t.left<0||t.right>innerWidth||t.top<0||t.bottom>innerHeight) failures.push(['hit',i,t.x,t.y]);
      }
      return {n:stars.length,width:innerWidth,disc:document.querySelector('.cs-world').offsetWidth,
        errors:failures.slice(0,5),known:ratios.filter(e=>!e.textContent.endsWith('—')).length};
    },full);
    console.log(kind,JSON.stringify(result));
    await shot(kind+'-'+result.width);
    assert.deepEqual(result.errors,[]);
  };
  for(const kind of ['free','wood']) {
    await prepare(kind);
    for(const width of [1440,390]) {
      await size(width);
      await inspect(kind);
      for(const [id,expected] of Object.entries({chest:'0/3',plank:'6/12',log:'12/15',flint:'4/3'}))
        assert.equal(await read(id).innerText(),kind==='free'?expected.split('/')[0]+'/—':expected);
    }
    if(kind==='free'){
      await read('plank').click();
      await act('relation').click();
      assert.match(await $('.cs-face').innerText(),/林间小屋/);
      assert.match(await $('.cs-face').innerText(),/需求 12/);
      await shot('free-relation-390');
      await act('dismiss').click();
      await act('root').click();
      assert.equal(await read('plank').innerText(),'6/—');
      await act('catalog-uses').click();
      assert.equal(await $('.ca-pages [data-mode=uses]').getAttribute('aria-pressed'),'true');
      await $('button[data-view=plan]').click();
      await $('[data-sky=target][data-item=plank]').click();
      assert.equal(await read('plank').innerText(),'6/12');
      await shot('only-plank-plan-390');
    }
  }
  await size(1440);
  await read('plank').hover();
  assert.match(await caption.innerText(),/木板/);
  await page.mouse.move(0,0);
  assert.match(await caption.innerText(),/木箱/);
  await read('plank').click();
  await shot('plank');
  assert.equal(await star('plank').getAttribute('aria-pressed'),'true');
  assert.match(await caption.innerText(),/直接可做 12 批 · 产出 24/);
  const node=await star('plank').elementHandle();
  const before=await solves();
  await act('plus').click();
  await act('max').click();
  assert.match(await $('.cs-trial').innerText(),/12 批/);
  await act('uses').click();
  assert.match(await caption.innerText(),/木箱用 12/);
  await page.waitForTimeout(3100);
  assert.equal(await solves(),before);
  assert.equal(await read('plank').innerText(),'6/12');
  assert.equal(await page.evaluate(()=>Game.count('log')),12);
  await page.evaluate(()=>{Game.state.inventory.plank=30;});
  await page.waitForFunction(()=>document.querySelector('.cs-ratio') && document.querySelector('.cs-world').innerText.includes('30/12'));
  assert.equal(await solves(),before+1);
  assert.ok(await node.evaluate(b=>b.isConnected&&b.getAttribute('aria-pressed')==='true'));
  await star('chest').click();
  await inspect('stock');
  await size(390);
  await inspect('stock');
  await star('log').click();
  await page.evaluate(()=>{const d=Game.state.devices.find(d=>d.deployed);d.itemBuffer??={in:{},out:{}};d.itemBuffer.out.log=3;});
  await page.waitForFunction(()=>document.querySelector('.cs-caption').innerText.includes('机器内 3'));
  assert.equal(await read('log').innerText(),'12/12');
  await page.evaluate(()=>{Game.state.devices.find(d=>d.deployed).itemBuffer.out.log=0;Game.state.inventory.log=15;});
  await page.waitForFunction(()=>document.querySelector('.cs-world').innerText.includes('15/12'));
  assert.doesNotMatch(await caption.innerText(),/机器内/);
  await page.evaluate(()=>{Game.state.inventory.chest=3;});
  await page.waitForFunction(()=>document.querySelector('.cs-world').innerText.includes('3/3'));
  assert.equal(await read('flint').innerText(),'4/—');
  await star('plank').click();
  await act('root').click();
  assert.equal(await read('plank').innerText(),'30/—');
  await page.evaluate(()=>{Game.state.inventory.plank=12345678;});
  await page.waitForFunction(()=>document.querySelector('.cs-world').innerText.includes('12345678/—'));
  await shot('long-390');
  await prepare('multi');
  assert.equal(await read('plank').innerText(),'6/14');
  await act('expand').click();
  assert.deepEqual(await $('[data-star]:has([data-recipe-item=log]) .cs-ratio').allInnerTexts(),['12/16','12/16']);
  await prepare('theory');
  assert.equal(await read('log').innerText(),'12/18');
  assert.match(await caption.innerText(),/理论用量/);
  await prepare('rocket');
  assert.equal(await read('heavyDutyPlateT1').innerText(),'3/13');
  for(const width of [1440,960,651,390]){
    await size(width);
    await inspect('rocket');
    if(width===390) {
      await read('heavyDutyPlateT1').click();
      await act('uses').click();
      assert.match(await caption.innerText(),/用 8/);
      assert.match(await caption.innerText(),/用 4/);
      assert.match(await caption.innerText(),/用 1/);
      await shot('plate-390');
      await star('rocket').click();
    }
  }
  const expandMs=await act('expand').evaluate(b=>{
    const t=performance.now(); b.click(); return performance.now()-t;
  });
  console.log('209 expand sync ms',expandMs);
  assert.equal(await $('[data-star]').count(),209);
  const count=await solves();
  for(const width of [1440,960,651,390]){
    await size(width);
    await inspect('full',true);
    const report=await page.evaluate(()=>{
      const next=document.querySelector('[data-cs=next]'),errors=[];
      const start=performance.now();
      for(let i=1;i<=209;i++){
        next.click();
        const b=document.querySelector('[data-star][aria-pressed=true]');
        const r=b.querySelector('.cs-ratio').getBoundingClientRect();
        if(Number(b.dataset.star)!==i%209||!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
          errors.push(i);
      }
      return {errors,ms:Math.round(performance.now()-start)};
    });
    console.log('cycle',width,report);
    assert.deepEqual(report.errors,[]);
    await act('prev').click();
    await shot('outer-'+width);
    await $('[data-star="208"] .cs-ratio').click();
    assert.equal(await $('[data-star="208"]').getAttribute('aria-pressed'),'true');
    await act('next').click();
  }
  assert.equal(await solves(),count);
  const plate=await star('heavyDutyPlateT1').elementHandle();
  await page.waitForTimeout(3000);
  assert.equal(await solves(),count);
  await page.evaluate(()=>{
    window.ratioWrites=0;
    window.observer=new MutationObserver(changes=>{window.ratioWrites+=changes.filter(m=>m.target.matches('.cs-ratio')).length;});
    observer.observe(document.querySelector('.cs-world'),{subtree:true,childList:true});
    Game.state.inventory.heavyDutyPlateT1=4;
  });
  await page.waitForFunction(()=>document.querySelector('.cs-world').innerText.includes('4/13'));
  const writes=await page.evaluate(()=>{observer.disconnect();return window.ratioWrites;});
  assert.ok(writes>0 && writes<209);
  assert.equal(await solves(),count+1);
  assert.ok(await plate.evaluate(b=>b.isConnected));
  console.log('dense idle 3s +0 solves; change +1 solve, writes',writes);
  for(const [kind,n] of [['simple',23],['stop',22],['dense',197]]) {
    await prepare(kind);
    await act('expand').click();
    assert.equal(await $('[data-star]').count(),n);
    for(const theme of kind==='dense'?['classic','ae','endfield']:['classic']) {
      await page.evaluate(t=>{Game.state.settings.uiTheme=t; applyUITheme();},theme);
      for(const width of kind==='dense'?[1440,960,651,390]:[1440,390]) {
        await size(width);
        await inspect(kind+'-'+theme,true);
      }
    }
    if(kind==='simple') {
      const start=await solves();
      await page.evaluate(()=>{Game.state.bookmarks.recipes=['plank'];});
      await page.waitForFunction(n=>window.quantitySolves>n,start);
      assert.equal(await read('rocket').innerText(),'0/1');
      await page.evaluate(()=>{Game.state.bookmarks.recipes=[Catalog.recipes('heavyDutyPlateT1','makes')[0].id];});
      await page.waitForFunction(()=>document.querySelector('.cs-context').textContent.includes('请重开'));
      assert.ok((await $('.cs-ratio').allTextContents()).every(r=>r.endsWith('/—')));
      await shot('changed-route');
    }
    await act('close').click();
  }
  console.log('OK off-list, trial, idle, transfer, multi, theory, dense');
}
