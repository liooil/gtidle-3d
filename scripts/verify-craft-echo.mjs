import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

export function seedEcho() {
  localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({
    activeId:'trip', plans:[{ id:'trip',name:'出发前', deductStock:true, checkedSteps:[],
      targets:[{itemId:'chest',qty:1,recipeId:'chest'},{itemId:'stick',qty:2,recipeId:'sticks'}],
      stopItems:['log','flint'], recipeOverrides:{plank:'plank'} }]
  }));
}

export async function checkEcho(page) {
  const dir = process.env.STAR_DIR;
  if (dir) mkdirSync(dir,{recursive:true});
  const shot = async name => {
    if (dir) await page.screenshot({path:dir+'/'+name+'.png'});
  };
  const $ = selector => page.locator(selector);
  const key = k => page.keyboard.press(k);
  const act = name => $('#craft-stars [data-cs="'+name+'"]:visible');
  const target = $('[data-sky=target][data-item=chest]');
  const star = id => $('[data-star]:has([data-recipe-item="'+id+'"])').first();
  const face = $('.cs-face');
  await $('#gtidle-craft-launch').waitFor();
  assert.deepEqual(await page.evaluate(() => {
    Game.sandbox({powerGrid:false});
    const s=Game.state;
    s.mode='normal';
    s.inventory={log:7,flint:1};
    s.containers=[];
    s.devices=s.devices.filter(d=>d.type==='bench');
    s.edges=[];
    s.groups=[];
    s.bookmarks={items:[],recipes:[]};
    render();
    return [Game.count('log'),Game.craftError(RECIPE_BY_ID.plank,1,ui.dim)];
  }),[7,null]);
  await $('#gtidle-craft-launch').click();
  await $('button[data-view=plan]').click();
  await target.waitFor();
  await shot('01-plan');
  await target.click();
  await act('skip').click();
  assert.match(await $('.cs-context').innerText(),/出发前/);
  await shot('02-map');
  const make = async (first=false) => {
    await star('plank').click();
    if(await act('fold').isVisible())await act('fold').click();
    await act('preview').click();
    assert.match(await face.innerText(),/原木/);
    await face.locator('[data-n="1"]').first().click();
    if (first) {
      assert.match(await face.innerText(),/整单 3 批/);
      await star('log').hover();
      assert.equal(await $('#craft-stars.preview').count(),0);
      assert.ok(await act('make').isVisible());
      await shot('03-preview');
    }
    if (first) await act('make').evaluate(b => { b.click(); b.click(); });
    else {
      await face.locator('.ca-presets button').last().focus();
      await key('Tab');
      assert.ok(await act('make').evaluate(b=>b===document.activeElement));
      await key('Enter');
      assert.match(await act('make').innerText(),/确认/);
      await key('Enter');
    }
    assert.deepEqual(await page.evaluate(()=>['.cs-return','[data-ray].lit'].map(s=>getComputedStyle(document.querySelector(s)).stroke)),
      ['rgb(237, 255, 255)','rgb(83, 239, 255)']);
    assert.equal(await $('.cs-return').count(),1);
    assert.equal(await $('.cs-return.reaches').count(),first?0:1);
    assert.equal(await $('[data-star="0"].cs-glow').count(),first?0:1);
  };
  await make(true);
  assert.match(await face.innerText(),/木杆现在/);
  assert.equal(await star('plank').locator('.cs-ratio').innerText(),'2/6');
  assert.equal(await star('log').locator('.cs-ratio').innerText(),'6/6');
  await page.waitForTimeout(175);
  await shot('04-echo');
  await act('jump').click();
  assert.match(await $('.cs-caption strong').innerText(),/木杆/);
  await act('back').click();
  assert.equal(await page.evaluate(()=>craftView.selected),'chest');
  await star('plank').click();
  assert.match(await $('.cs-caption').innerText(),/木板/);
  await make();
  assert.match(await face.innerText(),/木箱现在/);
  await page.waitForTimeout(520);
  await shot('05-ready');
  await act('close').click();
  assert.ok(await target.evaluate(e=>document.activeElement===e));
  assert.equal(await target.evaluate(b=>b.classList.contains('ca-echo')),true);
  await shot('06-return');
  assert.deepEqual(await page.evaluate(()=>[Game.count('log'),Game.count('plank')]),[5,4]);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage['gtidle3d.checklists.v1']).plans[0].checkedSteps),[]);
  await target.click();
  await key('Space');
  await act('preview').click();
  await act('make').click();
  await act('close').click();
  assert.equal(await $('.gt3d-chk-step').count(),2);
  assert.equal(await page.evaluate(()=>Game.count('plank')),0);
  assert.equal(await $('[data-item=stick].ca-echo').count(),0);
  console.log('OK manual');
  const fit = async selector => {
    const errors = await $(selector).evaluateAll(els=>els.filter(b=>{
      const r=b.getBoundingClientRect();
      return r.width && (r.x<0 || r.y<0 || r.right>innerWidth+1 || r.bottom>innerHeight+1 ||
        b.scrollWidth>b.clientWidth+1 || !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));
    }).map(b=>[b.outerHTML.slice(0,120),b.getBoundingClientRect().toJSON()]));
    assert.deepEqual(errors,[]);
  };
  const panel=$('#gt3d-checklist');
  const openPreview=async()=>{
    await target.click();
    await star('plank').click();
    if(await act('fold').isVisible())await act('fold').click();
    await act('preview').click();
  };
  await page.emulateMedia({reducedMotion:'reduce'});
  for (const theme of ['classic','ae','endfield']) {
    await page.evaluate(t=>{Game.state.settings.uiTheme=t;applyUITheme();},theme);
    for (const [width,height] of [[390,844],[651,844],[960,670],[1440,900],[844,390],[667,375]]) {
      await page.setViewportSize({width,height});
      await target.scrollIntoViewIfNeeded();
      await fit('[data-sky=target][data-item=chest]');
      if(width===390) await shot(theme+'-390-plan');
      await openPreview();
      await fit('.cs-face button');
      if(theme==='classic'||width===390) await shot(theme+'-'+width+'-face');
      await key('Escape');
      await fit('.cs-note button');
      if(await act('fold').isVisible())await key('Escape');
      await key('Escape');
      assert.ok(await target.evaluate(b=>b===document.activeElement));
    }
  }
  await page.setViewportSize({width:390,height:844});
  await $('#gt3d-chk-mini').click();
  await panel.locator('[data-section=targets]').click();
  await fit('[data-sky=target]');
  await shot('mini-390');
  await target.click();
  await key('Enter');
  await act('fold').click();
  await act('preview').click();
  assert.ok(await act('make').isDisabled());
  await act('close').click();
  await $('#gt3d-chk-mini').click();
  await page.setViewportSize({width:1440,height:900});
  await $('[data-toggle-feed=plank]').click();
  const stepEntry=$('[data-sky=step][data-rid=plank]');
  await page.setViewportSize({width:844,height:390});
  await stepEntry.scrollIntoViewIfNeeded();
  const offset=()=>$('.gt3d-chk-body').evaluate(b=>b.scrollTop);
  const top=await offset();
  assert.ok(top>0);
  await stepEntry.click();
  assert.equal(await $('.cs-ribbon[data-bookmark-recipe]').getAttribute('data-bookmark-recipe'),'plank');
  await key('Escape');
  assert.ok(await stepEntry.evaluate(el=>document.activeElement===el));
  assert.ok(Math.abs((await offset())-top)<=1);
  await page.setViewportSize({width:1440,height:900});
  await $('[data-stock]').click();
  await $('[data-sky=material]').first().click();
  assert.match(await $('.cs-caption').innerText(),/清单到此为止|底层原料|清单未选方/);
  await key('Escape');
  await openPreview();
  await page.evaluate(()=>{Game.state.inventory.log=0;});
  await act('make').evaluate(b=>b.click());
  assert.equal(await page.evaluate(()=>Game.count('plank')),0);
  assert.equal(await $('.cs-glow').count(),0);
  await act('close').click();
  await page.evaluate(()=>{Game.state.inventory.log=1;});
  await openPreview();
  await page.evaluate(()=>{window.__GTIDLE_MP_ADAPTER__={getVisitingBanner:()=>true};});
  await act('make').evaluate(b=>b.click());
  assert.equal(await page.evaluate(()=>Game.count('log')),1);
  await act('close').click();
  await page.evaluate(()=>{delete window.__GTIDLE_MP_ADAPTER__; selectCatalogItem('plank');});
  await $('button[data-view=atlas]').click();
  await $('[data-starmap]').click();
  await key('Space');
  await act('relation').click();
  assert.match(await face.innerText(),/出发前/);
  await shot('free-relation');
  await act('jump').click();
  assert.equal(await panel.getAttribute('data-view'),'plan');
  console.log('OK matrix, stale, read-only, free relation');

  await $('button[data-view=atlas]').click();
  const machineId=await page.evaluate(()=>{
    Game.sandbox({powerGrid:false});
    const s=Game.state;
    s.bookmarks={items:[],recipes:['iron']};
    selectCatalogItem('iron');
    return s.devices.find(d=>d.type==='furnace').id;
  });
  await $('.ca-detail [data-rid=iron]').first().waitFor();
  const orders=()=>page.evaluate(id=>{
    const d=Game.node(id);
    return [d.order?.recipe,d.order?.mode,d.order?.batch,d.output,d.queue?.length||0,d.paused];
  },machineId);
  const openOrder=async()=>{
    await $('[data-starmap]').click();
    await key('Space');
    if(await act('fold').isVisible())await act('fold').click();
    await act('preview').click();
  };
  await openOrder();
  assert.match(await face.innerText(),/定量 1 批/);
  await shot('07-machine');
  for (const [width,height] of [[390,844],[667,375],[844,390],[960,670]]) {
    await page.setViewportSize({width,height});
    await shot('machine-'+width);
    await fit('.cs-face button');
  }
  await page.setViewportSize({width:1440,height:900});
  await act('next-machine').click();
  assert.equal(await act('order').count(),0);
  await act('prev-machine').click();
  await act('order').evaluate(b=>{ b.click();b.click(); });
  assert.match(await face.innerText(),/已接单/);
  await shot('08-accepted');
  assert.deepEqual((await orders()).slice(0,5),['iron','finite',1,'machine',0]);
  await act('close').click();
  await openOrder();
  assert.match(await face.innerText(),/已有同配方/);
  await act('order').click();
  assert.match(await act('order').innerText(),/确认排队/);
  await act('order').click();
  assert.match(await face.innerText(),/已排队/);
  assert.equal((await orders())[4],1);
  await shot('09-queued');
  await act('close').click();
  const persisted=await page.evaluate(id=>JSON.parse(localStorage['idle-greg-save-v081-moon']).devices.find(d=>d.id===id),machineId);
  assert.equal(persisted.queue[0].recipe,'iron');
  await openOrder();
  await page.evaluate(id=>{Game.node(id).paused=true;},machineId);
  await act('order').click();
  assert.match(await face.innerText(),/暂停/);
  assert.deepEqual((await orders()).slice(4),[1,true]);
  await act('close').click();
  await page.evaluate(id=>{Game.node(id).paused=true;
    Game.state.devices.filter(x=>x.type==='autoFurnace').forEach(x=>{x.deployed=false;});},machineId);
  await openOrder();
  assert.match(await face.innerText(),/已暂停/);
  assert.equal(await act('order').count(),0);
  await act('close').click();
  await page.evaluate(id=>{
    Game.node(id).paused=false;
    for(let i=0;i<2;i++) Game.order(id,'iron','finite',1,'machine',false);
  },machineId);
  await openOrder();
  assert.match(await face.innerText(),/已满/);
  await shot('10-full');
  await act('close').click();
  await page.evaluate(id=>{Game.node(id).deployed=false;},machineId);
  await openOrder();
  assert.match(await face.innerText(),/未部署/);
  await act('close').click();
  console.log('OK orders');
}
