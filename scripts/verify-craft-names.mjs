import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

// Local game data and actual recipes; only inventory and plan selection are seeded.
export async function checkNames(page) {
  // Discard the preceding fixture's autosave in this isolated localhost context.
  await page.addInitScript(()=>localStorage.removeItem('idle-greg-save-v081-moon'));
  const dir = process.env.STAR_DIR;
  if (dir) mkdirSync(dir,{recursive:true});
  const $ = s => page.locator(s);
  const shot = async name => {
    await page.mouse.move(0,0);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    if (dir) await page.screenshot({path:dir+'/'+name+'.png'});
  };
  const prepare = async kind => {
    await page.evaluate(kind => {
      const ids = kind==='wood' ? ['chest','stick'] : kind==='dense' ?
        ['siliconSGHotIngot','rocket','rocketControlComputerT1','display','heavyDutyPlateT1','chest','stick','steelPlate','stainlessSteelScrew'] : ['rocket'];
      const overrides={};
      function visit(id,d) {
        if(d>4||overrides[id]) return;
        const r=Catalog.recipes(id,'makes')[0];
        if (!r) return;
        overrides[id]=r.id;
        for(const k of Object.keys(r.input||{})) visit(k,d+1);
      }
      if(kind==='dense') visit('rocket',0);
      if(kind==='wood') overrides.plank='plank';
      const plan={id:'a',name:kind==='wood'?'出发前':'火箭计划',deductStock:kind!=='theory',
        checkedSteps:[],stopItems:kind==='wood'?['log','flint']:kind==='stop'?['mod_IndustrialCraft2_blockRubber_0']:[],recipeOverrides:overrides,
        targets:ids.map(itemId=>({itemId,qty:itemId==='siliconSGHotIngot'?4:itemId==='stick'?2:1,
          recipeId:itemId==='stick'?'sticks':Catalog.recipes(itemId,'makes')[0]?.id}))};
      localStorage.setItem('gtidle3d.checklists.v1',JSON.stringify({activeId:'a',plans:[plan]}));
    },kind);
    await page.reload();
    await $('#gtidle-craft-launch').waitFor();
    await page.evaluate(kind=>{
      Game.sandbox({powerGrid:false});
      Object.assign(Game.state,{mode:'normal',inventory:kind==='wood'?{log:1,flint:1}:{log:100},
        containers:[],devices:Game.state.devices.filter(d=>d.type==='bench'),edges:[],groups:[],bookmarks:{items:[],recipes:[]}});
      render();
      selectCatalogItem('rocket');
    },kind);
    await $('#gtidle-craft-launch').click();
    await $('button[data-view=plan]').click();
    await $('[data-sky=target][data-item='+(kind==='wood'?'chest':'rocket')+']').click();
    await $('#craft-stars:not(.growing)').waitFor();
    await $('.cs-name:visible').first().waitFor();
  };
  const control = key => $('[data-cs="'+key+'"]');
  const selected = $('[data-star][aria-pressed=true]');
  const names = $('.cs-name:visible');
  const setStock = async log => page.evaluate(log=>{Game.state.inventory.log=log;},log);
  const solves = () => page.evaluate(()=>window.nameSolves);
  const inspect = async (w,h,key) => {
    await page.setViewportSize({width:w,height:h});
    await shot(key);
    const report=await page.evaluate(()=>{
      const bs=[...document.querySelectorAll('.cs-name,.cs-legend button')].filter(b=>b.offsetWidth);
      return bs.map(b=>{
        const r=b.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return [b.innerText,b.contains(hit)&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<innerHeight];
      });
    });
    console.log(key,JSON.stringify(report));
    assert.ok(report.every(([,hit])=>hit),JSON.stringify(report));
    assert.ok(await names.count()>=1 && await names.count()<=4);
  };
  await $('#gtidle-craft-launch').waitFor();
  await prepare('dense');
  assert.equal(await selected.getAttribute('data-star'),'0');
  assert.equal(await $('[data-star]').count(),197);
  assert.ok(await $('[data-fact=need]').count()>60);
  assert.ok(await $('[data-fact=step]').count()>100);
  console.log('dense, before selection',await page.evaluate(()=>Object.fromEntries(
    ['need','step','ready'].map(kind=>[kind,document.querySelectorAll('[data-fact='+kind+']').length]))));
  assert.match(await control('materials').innerText(),/77 种/);
  const idle = await solves();
  assert.ok(idle>0);
  await page.waitForTimeout(3300);
  assert.equal(await solves(),idle);
  console.log('OK idle solves 0 in 3300 ms');
  for(const theme of ['classic','ae','endfield']) {
    await page.evaluate(t=>{Game.state.settings.uiTheme=t; applyUITheme();},theme);
    for(const [w,h] of [[1440,900],[960,670],[651,844],[390,844]]) await inspect(w,h,theme+'-'+w+'-dense');
  }
  const choose = async kind => {
    const b=$('.cs-name.'+kind+':visible').first();
    const i=await b.getAttribute('data-name-star');
    const short=await b.locator('small').innerText();
    await b.click();
    assert.equal(await selected.getAttribute('data-star'),i);
    const fact=await $('.cs-fact').innerText();
    assert.ok(fact.includes(short.replace(/^共?缺 /,'')),[short,fact]);
    return fact;
  };
  assert.match(await choose('need'),/整单还缺/);
  await shot('390-selected');
  await control('lens').click();
  await $('.cs-name.step:visible').first().waitFor();
  await inspect(390,844,'390-steps');
  await inspect(1440,900,'1440-steps');
  assert.match(await choose('step'),/计划 .* 批/);
  await shot('1440-step-selected');
  const changed = await page.evaluate(async()=>{
    const stars=[...document.querySelectorAll('[data-star]')];
    const touched=new Set();
    const watcher=new MutationObserver(rows=>rows.forEach(r=>touched.add(r.target)));
    watcher.observe(stars[0].parentElement,{subtree:true,attributeFilter:['aria-label']});
    const start=window.nameSolves;
    Game.state.inventory.steel=1;
    for(let i=0;i<50 && window.nameSolves===start;i++) await new Promise(r=>setTimeout(r,100));
    watcher.disconnect();
    return {unchangedTree:stars.every(s=>s.isConnected),solves:window.nameSolves-start,
      changed:touched.size,shared:stars.filter(s=>s.ariaLabel.includes('整单还缺 333')).length};
  });
  console.log('dense +1 steel',changed);
  assert.equal(changed.solves,1);
  assert.ok(changed.unchangedTree && changed.shared>1 && changed.shared<=changed.changed && changed.changed<197);
  await control('materials').click();
  assert.ok(await $('[data-section=materials]').evaluate(b=>document.activeElement===b));
  await page.emulateMedia({reducedMotion:'reduce'});
  await prepare('simple');
  assert.equal(await $('[data-star]').count(),23);
  await inspect(1440,900,'1440-simple');
  await inspect(390,844,'390-simple');
  const bookmarkStart=await solves();
  await page.evaluate(()=>{Game.state.bookmarks.recipes=['plank'];});
  await page.waitForFunction(n=>window.nameSolves>n,bookmarkStart);
  assert.ok(await names.count()>0);
  await page.evaluate(()=>{Game.state.bookmarks.recipes=[Catalog.recipes('heavyDutyPlateT1','makes')[0].id];});
  await page.waitForFunction(()=>document.querySelector('[data-cs=materials]').textContent.includes('请重开'));
  assert.equal(await names.count(),0);
  await control('close').click();
  await prepare('stop');
  assert.equal(await $('[data-star]').count(),22);
  await inspect(390,844,'390-stop');
  await inspect(1440,900,'1440-stop');
  await control('close').click();
  await page.setViewportSize({width:390,height:844});
  await prepare('theory');
  assert.match(await control('materials').innerText(),/理论差/);
  assert.match(await $('.cs-name.need small').first().innerText(),/差 /);
  await control('close').click();
  await prepare('wood');
  const logs=$('[data-star][data-fact=need]');
  assert.equal(await logs.count(),2);
  assert.equal(await $('.cs-name.need').count(),1);
  assert.match(await $('.cs-name.need small').innerText(),/共缺 6/);
  assert.match(await $('.cs-name.ready').innerText(),/木板/);
  await shot('390-shared');
  await inspect(1440,900,'1440-shared');
  assert.match(await choose('need'),/整单还缺 6 · 同料合计一次/);
  const node=await selected.elementHandle(), start=await solves();
  await setStock(2);
  await page.waitForFunction(()=>document.querySelector('.cs-fact').textContent.includes('还缺 5'));
  assert.equal(await solves(),start+1);
  assert.ok(await node.evaluate(b=>b.isConnected && b.getAttribute('aria-pressed')==='true'));
  console.log('OK log 6 -> 5, one solve, same pressed node');
  // Simulate an actual output slot, then transfer the same stock into the bag.
  await page.evaluate(()=>{
    const bench=Game.state.devices.find(d=>d.type==='bench' && d.deployed);
    bench.itemBuffer ??= {in:{},out:{}};
    bench.itemBuffer.out.log=5;
  });
  await page.waitForFunction(()=>!document.querySelector('[data-fact=need]'));
  const received=await solves();
  await page.evaluate(()=>{
    Game.state.devices.find(d=>d.type==='bench' && d.deployed).itemBuffer.out.log=0;
    Game.state.inventory.log=7;
  });
  await page.waitForFunction(n=>window.nameSolves>n,received);
  console.log('OK machine output, then equal transfer to bag refreshed');
  await page.waitForFunction(()=>!document.querySelector('[data-fact=need]'));
  assert.match(await control('materials').innerText(),/齐备/);
  await $('#craft-stars [data-star="0"]').click();
  await shot('1440-stocked');
  await inspect(390,844,'390-stocked');
  await page.evaluate(()=>Object.assign(Game.state.inventory,{chest:1,log:0}));
  await page.waitForFunction(()=>!document.querySelector('[data-fact]') &&
    document.querySelector('[data-cs=materials]').textContent.includes('整单缺'));
  assert.equal(await names.count(),0);
  await shot('390-other-target');
  await page.evaluate(()=>{Game.state.inventory.stick=2;});
  await page.waitForFunction(()=>document.querySelector('[data-cs=materials]').hidden);
  assert.equal(await names.count(),0);
  await shot('390-complete');
  await page.evaluate(()=>Object.assign(Game.state.inventory,{chest:0,stick:0,log:7}));
  await $('.cs-name.ready').waitFor();
  await page.setViewportSize({width:1440,height:900});
  await choose('ready');
  await control('preview').click();
  await control('make').click();
  await control('dismiss').click();
  assert.match(await $('.cs-fact').innerText(),/计划 2 批/);
  await setStock(1);
  await logs.first().waitFor();
  await choose('need');
  await control('relation').click();
  assert.match(await $('.cs-face').innerText(),/清单缺 5/);
  await control('jump').click();
  assert.ok(await $('[data-sky=material][data-item=log]').evaluate(b=>document.activeElement===b));
  await $('button[data-view=atlas]').click();
  await $('[data-starmap]').click();
  assert.equal(await $('[data-fact],.cs-name').count(),0);
  assert.ok(await control('materials').isHidden());
  await shot('1440-free');
  await page.setViewportSize({width:390,height:844});
  await shot('390-free');
  console.log('OK shared stock, craft, plan material focus, theory and free boundaries');
}
