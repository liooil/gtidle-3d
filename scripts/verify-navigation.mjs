// Disposable local game fixture. Browser network traffic is intercepted in full.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const assets=process.argv[2], shots=process.env.LOCATE_SHOTS;
const html=readFileSync(join(assets,'index.html'),'utf8').replace(/<script src="(gtidle-[\w-]+|gtos-plus)\.js"><\/script>/g,'<script src="$1.user.js"></script>');
const pre2=html.includes('_nc/inject.js');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const rid='lv_core_AssemblerRecipes_4281';
async function verify(width) {
  const phone=width===390;
  const page=await browser.newPage({viewport:{width,height:844},isMobile:phone,hasTouch:phone});
  const errors=[];
  const shot=async name=>{if(shots) await page.screenshot({path:join(shots,(pre2?'locate-pre2-':'locate-')+width+'-'+name+'.png')});};
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  page.on('console',m=>{if(m.text().includes('GTIdle') || m.text().includes('RESULT')) console.log(m.text().slice(0,180));});
  page.setDefaultTimeout(11000);
  await page.route('**/*',route=>{
    const {hostname,pathname}=new URL(route.request().url());
    if(hostname!=='localhost')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:html.replace('<script defer src="/pwa/app.js"></script>','')});
    if(pre2) {
      const match=/^\/plugins\/(gtos-plus|gtidle-agent|gtidle-3d|gtidle-craft)\.js$/.exec(pathname);
      if(match) {
        const id=match[1], body=readFileSync('dist/'+id+'.user.js','utf8');
        return route.fulfill({contentType:'application/javascript',
          body:'window.__ncRegister("'+id+'",({install,unsafeWindow})=>install("'+id+'",()=>{\n'+body+'\n}));'});
      }
      if(pathname!=='/atlas.png'){
        const path=join(assets,pathname);
        return existsSync(path)?route.fulfill({path}):route.abort();
      }
    }
    if(!/^\/(images\/)?[\w.-]+$/.test(pathname))return route.abort();
    const path=pathname==='/atlas.png'?'public/assets/gt5u/atlas.png':join(pathname.endsWith('.user.js')?'dist':assets,pathname);
    return existsSync(path)?route.fulfill({path}):route.abort();
  });
  await page.addInitScript(rid=>{
    window.GM_getValue=()=>JSON.stringify({apiKey:'fixture-only'});
    window.__GTIDLE_3D_ATLAS_URL__='/atlas.png';
    window.results=[];
    document.addEventListener('gtidle:locate-result:v1',e=>{results.push(JSON.parse(e.detail));console.log('RESULT',e.detail);});
    localStorage.setItem('gtidle3d.checklists.v1',JSON.stringify({activeId:'one',plans:[{id:'one',name:'测试计划',checkedSteps:[],
      recipeOverrides:{},deductStock:true,stopItems:['copperFineWire','galliumArsenideSmallDust','moltenPlastic'],
      targets:[{itemId:'diode',qty:146,recipeId:rid}]}]}));
  },rid);
  const click=s=>page.locator(s).click();
  const panel='.gtag-panel.open',craft='.gt3d-chk.open';
  async function launch(id) {
    if(phone){ await click('#gt3d-plugins');if(id==='gtos')await shot('menu'); }
    await click((phone?'#gt3d-popover':'.gt3d-plugins')+' [data-gt-launch='+id+']');
  }
  const result=async n=>{await page.waitForFunction(n=>results.length>=n,n);return page.evaluate(n=>results[n-1],n);};
  try {
    await page.goto('http://localhost/');
    await page.waitForSelector('.gtag-launch-btn');
    await page.waitForSelector('#gt3d-fab');
    const id=await page.evaluate(rid=>{
      Game.sandbox({powerGrid:false});
      const s=Game.state;
      const types=Game.recipeMachineTypes(RECIPE_BY_ID[rid]);
      const device=s.devices.find(d=>types.includes(d.type)&&Game.machineRecipes(d.type).some(r=>r.id===rid));
      Object.assign(device,{deployed:true,dim:'overworld',paused:false,order:null,queue:[],active:null,status:'待机',itemBuffer:{in:{},out:{}}});
      Object.assign(s,{mode:'normal',inventory:{diode:2},containers:[],devices:[device],groups:[],edges:[],bookmarks:{items:[],recipes:[rid]}});
      Game.setDimension(ui.dim='overworld');
      render();
      return device.id;
    },rid);
    await click('.gtag-launch-btn');
    await page.waitForSelector(panel);
    await page.waitForTimeout(400);
    await page.fill('[data-role=textarea]','草稿');
    // A deterministic assistant chip exercises the real delegated handler without an LLM.
    await page.evaluate(id=>{
      const chip=document.createElement('button');
      chip.dataset.gtagNode=id;
      chip.className='gtag-chip';
      chip.textContent=id;
      document.querySelector('.gtag-transcript').prepend(chip);
    },id);
    await click('[data-gtag-node]');
    assert.equal((await result(1)).view,'3d');
    await page.waitForTimeout(300);
    assert.equal(await page.locator(panel).count(),phone?0:1);
    assert.equal(await page.evaluate(()=>__GTIDLE_3D_WIDGET__.selectedId),id);
    await shot('ai-focus');
    if(phone){
      await launch('agent');
      console.log('mobile panel',await page.evaluate(()=>[document.querySelector('.gtag-panel').className,document.querySelector('#gt3d-popover').hidden]));
      await page.waitForSelector(panel);
    }
    assert.equal(await page.inputValue('[data-role=textarea]'),'草稿');
    await click('.gtag-panel [data-act=close]');
    await shot('bar');
    for (const theme of ['ae','endfield','classic']) {
      await page.evaluate(t=>{Game.state.settings.uiTheme=t;document.documentElement.dataset.uiTheme=t;},theme);
      const bounds=await page.evaluate(()=>Array.from(document.querySelectorAll('.gt3d-top button')).filter(b=>b.offsetWidth).map(b=>{
        const r=b.getBoundingClientRect();return [r.left,r.right,r.height];
      }));
      assert.ok(bounds.every(([l,r,h])=>l>=0 && r<=width+1 && (!phone || h>=44)),JSON.stringify(bounds));
    }
    assert.ok(await page.evaluate(()=>document.querySelector('#gt3d-btn-close').getBoundingClientRect().right<=innerWidth+1));
    await launch('gtos');
    await page.waitForSelector('#dialog[open] #quick-command-input');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#dialog[open]',{state:'detached'});
    await launch('craft');
    await click(craft+' [data-view=plan]');
    await click('[data-sky=target][data-item=diode]');
    if (phone) await click('[data-cs=fold]');
    await click('[data-cs=preview]');
    const batch='.cs-face [data-batch]';
    await page.fill(batch,'7');
    if(!await page.locator('.cs-face [data-cs=locate]').count())await click('.cs-face [data-machine=locate]');
    const selected=await page.getAttribute(batch,'data-batch');
    await click('.cs-face [data-cs=locate]');
    assert.equal((await result(2)).view,'3d');
    assert.equal(await page.locator('dialog[open]').count(),0);
    await launch('craft');
    assert.equal(await page.inputValue(batch),'7');
    assert.equal(await page.getAttribute(batch,'data-batch'),selected);
    await shot('star-resume');
    await click('.cs-face [data-cs=lookup]');
    const card='.ca-detail [data-rid='+rid+']';
    await click(card+' [data-machine=locate]');
    await click(card+' [data-cs=locate]');
    assert.equal((await result(3)).view,'3d');
    await launch('craft');
    await click(craft+' [data-view=plan]');
    const row='[data-step-rid='+rid+']';
    await click(row+' [data-order-rec]');
    await click(row+' [data-cs=locate]');
    assert.equal((await result(4)).view,'3d');
    await launch('craft');
    assert.equal(await page.evaluate(id=>Game.node(id).order,id),null);
    await click('#gt3d-chk-close');
    await click('#gt3d-more');
    assert.equal(await page.locator('#gt3d-prefer,#gt3d-options').count(),0);
    await page.keyboard.press('Escape');
    await click('#gt3d-btn-close');
    await click('[data-action=tab][data-id=settings]');
    await click('#gt-plugin-tab');
    await page.uncheck('[data-view=prefer]');
    await click('#gt3d-fab');
    await page.waitForSelector('.gt3d-shell.open');
    await launch('agent');
    await click('[data-gtag-node]');
    assert.equal((await result(5)).view,'3d');
    if(!phone)await click('.gtag-panel [data-act=close]');
    assert.equal((await page.evaluate(id=>__GTIDLE_3D_WIDGET__.focusNode(id),id)).view,'3d');
    assert.equal((await page.evaluate(()=>__GTIDLE_3D_WIDGET__.focusNode('d999999'))).status,'blocked');
    await click('#gt3d-btn-close');
    await click('.gtag-launch-btn');
    await click('[data-gtag-node]');
    assert.equal((await result(6)).view,'board2d');
    assert.equal(await page.locator('.gt3d-shell.open').count(),0);
    if(!phone) await click('.gtag-panel [data-act=close]');
    await page.getByRole('button',{name:/还原连接面板/}).click();
    await click('[data-action=tab][data-id=settings]');
    await click('#gt-plugin-tab');
    await page.check('[data-view=prefer]');
    await page.evaluate(()=>window.__GTIDLE_MP_ADAPTER__={canOpen3D:()=>({ok:false,reason:'测试门控'}),isRemoteNode:()=>false,getTopologySig:()=>'',augmentScene:()=>{}});
    await click('.gtag-launch-btn');
    await click('[data-gtag-node]');
    assert.equal((await result(7)).status,'fallback');
    assert.equal((await result(7)).view,'board2d');
    assert.equal(await page.locator('.gt3d-shell.open').count(),0);
    await page.evaluate(()=>delete window.__GTIDLE_MP_ADAPTER__);
    if(!phone) await click('.gtag-panel [data-act=close]');
    await page.getByRole('button',{name:/还原连接面板/}).click();
    await click('#gt3d-fab');
    await page.waitForSelector('.gt3d-shell.open');
    await page.evaluate(()=>window.__GTIDLE_MP_ADAPTER__={canOpen3D:()=>({ok:false,reason:'测试门控'}),isRemoteNode:()=>false,getTopologySig:()=>'',augmentScene:()=>{}});
    assert.equal((await page.evaluate(id=>__GTIDLE_3D_WIDGET__.focusNode(id),id)).offer,'board2d');
    assert.equal(await page.locator('.gt3d-shell.open').count(),1);
    await page.evaluate(()=>delete window.__GTIDLE_MP_ADAPTER__);
    await click('#gt-navigation-message button');
    await page.waitForSelector('.gt3d-shell.open',{state:'detached'});
    if(!phone){
      await page.getByRole('button',{name:/还原连接面板/}).click();
      await click('#gt3d-fab');
      await page.waitForSelector('.gt3d-shell.open');
      await launch('gtos');
      await page.fill('#quick-command-input','locate '+id);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.gt3d-shell.open',{state:'detached'});
      await page.waitForSelector('.board-scroll');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width, browser.version(),id,'page errors',errors.length);
  } catch(e) {
    await shot('failure');
    console.log(await page.evaluate(()=>[document.querySelector('#gt-navigation-message')?.textContent,document.querySelector('dialog[open]')?.id,
      document.querySelector('.cs-face')?.innerText,document.querySelector('.gt3d-shell')?.className]));
    throw e;
  } finally {await page.close();}
}
async function mixed() {
  const context=await browser.newContext({viewport:{width:1360,height:844}});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const base=html.replace(/<script src="[^"]+\.user\.js"><\/script>/g,'');
  await page.route('**/*',route=>{
    const {hostname,pathname}=new URL(route.request().url());
    if(hostname!=='localhost')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:base});
    if(!/^\/(images\/)?[\w.-]+$/.test(pathname))return route.abort();
    const path=pathname==='/atlas.png'?'public/assets/gt5u/atlas.png':join(assets,pathname);
    return existsSync(path)?route.fulfill({path}):route.abort();
  });
  await page.goto('http://localhost/');
  const id=await page.evaluate(()=>{
    window.GM_getValue=()=>JSON.stringify({apiKey:'fixture-only'});
    window.__GTIDLE_3D_ATLAS_URL__='/atlas.png';
    Game.sandbox({powerGrid:false});
    const s=Game.state;
    const d=s.devices.find(d=>d.type==='assembler');
    Object.assign(d,{deployed:true,dim:'overworld'});s.mode='normal';
    s.devices=[d];s.containers=[];s.edges=[];s.groups=[];
    render();
    return d.id;
  });
  const install=name=>page.addScriptTag({path:'dist/gtidle-'+name+'.user.js'});
  await install('agent');
  page.on('pageerror',console.error);
  await page.click('.gtag-launch-btn');
  await page.waitForTimeout(300);
  await page.evaluate(id=>{
    const b=document.createElement('button');
    b.dataset.gtagNode=id;b.textContent=id;
    document.querySelector('.gtag-transcript').prepend(b);
    const shell=document.createElement('div');shell.className='gt3d-shell open';document.body.append(shell);
  },id);
  await page.click('[data-gtag-node]');
  assert.match(await page.innerText('#gt-navigation-message'),/升级/);
  await page.evaluate(()=>document.querySelector('.gt3d-shell').remove());
  await page.click('[data-gtag-node]');
  console.log('absent 3D',await page.evaluate(()=>[document.querySelector('#gt-navigation-message')?.textContent,ui.tab]));
  await page.waitForSelector('.board-scroll');
  assert.match(await page.innerText('#gt-navigation-message'),/2D/);
  await page.click('.gtag-panel [data-act=close]');
  await page.getByRole('button',{name:/还原连接面板/}).click();
  await install('3d');
  await page.waitForFunction(()=>!!window.__GTIDLE_3D_WIDGET__);
  const tab=await page.context().newPage();
  await tab.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<title>preferences</title>'}));
  await tab.goto('http://localhost/pref');
  await tab.evaluate(()=>localStorage.setItem('gtidle3d.locate.prefer.v1','0'));
  await page.bringToFront();
  await page.click('[data-action=tab][data-id=settings]');
  await page.click('#gt-plugin-tab');
  await page.waitForSelector('[data-view=prefer]:not(:checked)');
  await tab.evaluate(()=>localStorage.removeItem('gtidle3d.locate.prefer.v1'));
  await page.waitForSelector('[data-view=prefer]:checked');
  await page.keyboard.press('Escape');
  await tab.close();
  const cancel=await page.evaluate(async id=>{
    const w=window.__GTIDLE_3D_WIDGET__;
    const p=new Promise(resolve=>document.addEventListener('gtidle:locate-result:v1',e=>resolve(JSON.parse(e.detail)),{once:true}));
    document.dispatchEvent(new CustomEvent('gtidle:locate:v1',{cancelable:true,detail:JSON.stringify({v:1,requestId:'cold',nodeId:id,source:'agent',intent:'auto'})}));
    if(!w.open)throw Error('did not start cold');
    await w.toggle();
    return await p;
  },id);
  assert.equal(cancel.status,'cancelled');
  assert.equal(await page.locator('.gt3d-shell.open').count(),0);
  await page.click('#gt3d-fab');
  await page.waitForSelector('.gt3d-shell.open');
  await page.waitForFunction(()=>!!__GTIDLE_3D_WIDGET__.scene);
  const launcher='.gt3d-plugins [data-gt-launch=craft]';
  assert.equal(await page.isVisible(launcher),false);
  await page.evaluate(()=>{
    const b=document.createElement('button');b.id='gtidle-craft-launch';
    window.clicks=0;b.onclick=()=>clicks++;
    document.body.append(b);
  });
  await page.click(launcher);
  assert.equal(await page.evaluate(()=>clicks),1);
  await page.evaluate(()=>document.getElementById('gtidle-craft-launch').remove());
  await install('craft');
  await page.click(launcher);
  await page.waitForSelector('.gt3d-chk.open');
  await page.click('#gt3d-chk-close');
  await page.evaluate(()=>render());
  assert.equal(await page.locator(launcher).count(),1);
  const results=await page.evaluate(async id=>{
    const w=window.__GTIDLE_3D_WIDGET__;
    const first=w.focusNode(id),last=w.focusNode(id);
    return (await Promise.all([first,last])).map(r=>r.status);
  },id);
  assert.deepEqual(results,['cancelled','focused']);
  await page.click('#gt3d-act-board2d');
  await page.waitForSelector('.board-scroll');
  assert.equal(await page.locator('.gt3d-shell.open').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS legacy 3D, absent 3D, cold cancel, late registration, old proxy, latest wins, explicit 2D, page errors 0');
  await page.close();
}
try {if(!pre2)await mixed(); if(!process.env.MIXED_ONLY)for(const width of [390,1360])await verify(width);} finally {await browser.close();}
