// Run with a local GTIdle web root. All network and plugin copies are disposable.
import assert from 'node:assert/strict';
import { checkAgentModes } from './verify-agent-modes.mjs';
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const assets = process.argv[2];
const shots = process.env.SETTINGS_SHOTS;
const html = readFileSync(join(assets,'index.html'),'utf8');
const pre2 = html.includes('_nc/inject.js');
const mode = pre2 ? 'pre2' : 'standalone';
const browser = await chromium.launch({
  executablePath:process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']
});
const pref = 'gtidle3d.locate.prefer.v1';
const config = 'gtidle_agent_settings_v1';
const script = id => readFileSync('dist/' + id + '.user.js', 'utf8');

async function verify(width) {
  const phone = width === 390;
  const context = await browser.newContext({ viewport:{width,height:844},isMobile:phone,hasTouch:phone,serviceWorkers:'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  const shot = name => shots && page.screenshot({path:join(shots,'settings-'+mode+'-'+width+'-'+name+'.png')});
  await page.route('**/*', route => {
    const {hostname, pathname} = new URL(route.request().url());
    if (hostname !== 'localhost') return route.abort();
    if (pathname === '/') return route.fulfill({contentType:'text/html', body:pre2 ? html :
      html.replace(/<script src="(gtidle-[\w-]+|gtos-plus)\.js"><\/script>/g,'')});
    const match = /^\/plugins\/(gtos-plus|gtidle-agent|gtidle-3d|gtidle-craft)\.js$/.exec(pathname);
    if (match) {
      const id = match[1];
      return route.fulfill({contentType:'application/javascript',body:
        'window.__ncRegister("'+id+'",({install,unsafeWindow,ncMatches,GM_getValue,GM_setValue})=>install("'+id+'",()=>{\n'+script(id)+'\n}));'});
    }
    const path = pathname === '/atlas.png' ? 'public/assets/gt5u/atlas.png' : join(assets,pathname);
    return existsSync(path) ? route.fulfill({path}) : route.abort();
  });
  await page.addInitScript(({phone,pre2,pref,config}) => {
    window.__GTIDLE_3D_ATLAS_URL__='/atlas.png';
    const seed = {thinkingMode:'off',panelWidth:480};
    if (!sessionStorage.initialized) {
      sessionStorage.initialized = '1';
      if (phone) localStorage.setItem(pref,'0');
      if (pre2) {
        localStorage.setItem(config,JSON.stringify(seed));
        if (phone) localStorage.setItem('gm:'+config,JSON.stringify(JSON.stringify({apiKey:'mock-legacy'})));
      } else sessionStorage.gm = JSON.stringify(seed);
    }
    if (!pre2) {
      window.GM_getValue = () => sessionStorage.gm;
      window.GM_setValue = (_,v) => {sessionStorage.gm=v;};
    }
    window.GM_xmlhttpRequest = o => {
      if (!o.url.endsWith('/user/balance')) throw Error('Unexpected API call');
      o.onload({status:o.headers.Authorization.endsWith('mock-credential-0001')?200:401,responseText:'{}'});
    };
    for (const name of ['mount','leave','refresh','available','open']) {
      document.addEventListener('gtidle:settings-'+name+':v1',e=>{
        if (!Object.keys(JSON.parse(e.detail)).every(k=>['id','v'].includes(k))) throw Error('Invalid settings event');
      });
    }
  }, {phone,pre2,pref,config});
  const click = s => page.locator(s).click();
  const sub = name => click('[data-action=settings-sub][data-id="'+name+'"]');
  const enter = () => click('[data-action=tab][data-id=settings]');
  const role = id => page.locator('#gt-settings-agent [data-role='+id+']');
  const act = id => click('#gt-settings-agent [data-act='+id+']');
  const view = id => page.locator('[data-view='+id+']');
  const install = id => page.addScriptTag({content:'((unsafeWindow)=>{\n'+script('gtidle-'+id)+'\n})(window);'});
  try {
    await page.goto('http://localhost/');
    if (!pre2) await install(phone?'3d':'agent');
    await enter();
    if (pre2) {
      await page.waitForSelector('#pwa-settings');
      assert.equal(await page.locator('#pwa-settings').count(),1);
    }
    await sub('画面');
    if (pre2) assert.equal(await page.locator('#nc-font-row').count(),1);
    await page.focus('#gt-plugin-tab');
    await page.keyboard.press('Enter');
    if (!pre2) {
      assert.equal(await page.locator('#gt-plugin-settings .card').count(),1);
      await install(phone?'agent':'3d');
      await install('agent');
    }
    await page.waitForSelector('#gt-settings-3d');
    await role('notes').waitFor();
    assert.equal(await page.locator('#gt-plugin-settings .card').count(),2);
    assert.equal(await page.locator('#gt-plugin-tab').count(),1);
    assert.equal(await page.locator('#gt3d-options,#gt3d-prefer,#gt3d-btn-names,#gt3d-btn-theme,.gtag-panel [data-role=api-key],.gtag-settings-overlay').count(),0);
    assert.equal(await view('prefer').isChecked(),!phone);
    await view('prefer').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),phone?'1':'0');
    await page.evaluate(()=>render());
    await page.waitForSelector('[data-view=prefer]:focus');
    assert.equal(await view('prefer').isChecked(),phone);
    for (const id of ['showNames','showIds','showGroups','showGlassRoof','overheadTranslucent','minimapCollapsed']) {
      const next = !await view(id).isChecked();
      await view(id).setChecked(next);
      assert.equal(await page.evaluate(id=>__GTIDLE_3D_WIDGET__[id],id),next);
    }
    assert.equal(await role('thinking-select').inputValue(),'low');
    assert.equal(await role('permission-select').inputValue(),'workspace');
    assert.equal(await role('width').inputValue(),'480');
    if (phone && pre2) {
      assert.match(await role('key-mask').innerText(),/••••/);
      await act('clear-key');
    }
    for (const theme of ['classic','ae','endfield']) {
      await page.evaluate(t=>{Game.state.settings.uiTheme=t;render();},theme);
      await page.waitForSelector('#gt-plugin-settings');
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.uiTheme),theme);
      assert.ok(await page.evaluate(()=>Array.from(document.querySelectorAll('#gt-plugin-settings .card')).every(el=>
        el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1)));
      await page.locator('#gt-settings-3d h2').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot(theme);
    }
    await role('api-key').fill('unsaved');
    await sub('存档');
    if (pre2) await page.waitForSelector('#pwa-settings');
    assert.equal(await page.locator('#gt-settings-agent').count(),0);
    await click('.gtag-launch-btn');
    await page.waitForSelector('.gtag-key-guide:visible');
    await page.fill('.gtag-panel [data-role=textarea]','保留草稿');
    await click('.gtag-panel [data-act=sessions]');
    await page.waitForSelector('.gtag-session-manager [data-act=cleanup]');
    await click('[data-act=close-sessions]');
    await shot('guide');
    await click('.gtag-key-guide');
    await page.waitForSelector('#gt-settings-agent h2:focus');
    assert.ok((await role('api-key').inputValue()).length===0);
    await checkAgentModes(page, role);
    await role('permission-select').selectOption('readonly');
    await role('docked').uncheck();
    await role('width').fill('515');
    await role('width').blur();
    await role('api-key').fill('mock-credential-0001');
    await act('test-key');
    assert.match(await role('test-result').innerText(),/连接成功/);
    await act('save-key');
    assert.equal(await role('api-key').inputValue(),'');
    assert.match(await role('key-mask').innerText(),/••••/);
    await act('test-key');
    assert.match(await role('test-result').innerText(),/^连接成功/);
    await role('notes').fill('*保留流水线');
    await role('recall').check();
    await act('save-notes');
    await role('notes-state').filter({hasText:'已保存'}).waitFor();
    await page.locator('#gt-settings-agent h2').evaluate(el=>el.scrollIntoView());
    await shot('ai');
    await page.keyboard.press('F8');
    await page.waitForSelector('.gtag-panel.open.floating');
    assert.equal(await page.inputValue('.gtag-panel [data-role=textarea]'),'保留草稿');
    assert.equal(await page.isVisible('.gtag-key-guide'),false);
    await click('.gtag-panel [data-act=close]');
    await page.reload();
    if (!pre2) { await install('3d'); await install('agent'); }
    await enter();
    await click('#gt-plugin-tab');
    await role('notes').filter({visible:true}).waitFor();
    await page.waitForSelector('[data-role=notes]:enabled');
    assert.equal(await role('notes').inputValue(),'*保留流水线');
    assert.ok(await role('recall').isChecked());
    assert.equal(await role('thinking-select').inputValue(),'max');
    assert.equal(await role('permission-select').inputValue(),'readonly');
    assert.equal(await role('width').inputValue(),'515');
    assert.match(await role('key-mask').innerText(),/••••/);
    if (!pre2) assert.equal(await page.evaluate(k=>localStorage.getItem(k)===null,config),true);
    await act('clear-key');
    assert.equal(await role('key-mask').innerText(),'未配置');
    assert.ok(await page.evaluate(({config,pre2})=>{
      const value=JSON.parse(pre2?localStorage.getItem(config):sessionStorage.gm);
      return value.apiKey === '';
    },{config,pre2}));
    const tab=await context.newPage();
    await tab.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<title>storage</title>'}));
    await tab.goto('http://localhost/storage');
    await page.bringToFront();
    if (pre2) {
      await tab.evaluate(key=>{
        const settings=JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key,JSON.stringify({...settings,apiKey:'temporary'}));
      },config);
      await role('key-mask').filter({hasText:'••••'}).waitFor();
      await tab.evaluate(key=>{
        const settings=JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key,JSON.stringify({...settings,apiKey:''}));
      },config);
      await role('key-mask').filter({hasText:'未配置'}).waitFor();
      await role('permission-select').selectOption('workspace');
      assert.ok(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).apiKey==='',config));
      await page.evaluate(k=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value) {
          if (key===k) throw new DOMException('fixture','QuotaExceededError');
          return write.call(this,key,value);
        };
        window.restoreWrite=()=>{Storage.prototype.setItem=write;};
      },config);
      await role('api-key').fill('temporary');
      await act('save-key');
      assert.match(await role('error').innerText(),/未能完整保存/);
      assert.match(await role('key-mask').innerText(),/••••/);
      await act('clear-key');
      assert.equal(await role('key-mask').innerText(),'未配置');
      assert.match(await role('test-result').innerText(),/可能仍有记录/);
      await page.evaluate(()=>window.restoreWrite());
      await role('permission-select').selectOption('readonly');
      assert.ok(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).apiKey==='',config));
    }
    for(const value of ['0','invalid',null]) {
      await tab.evaluate(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v),[pref,value]);
      await page.waitForSelector('[data-view=prefer]'+(value==='0'?':not(:checked)':':checked'));
    }
    await click('#gt3d-fab');
    await page.waitForFunction(()=>!!__GTIDLE_3D_WIDGET__.scene);
    await tab.evaluate(()=>localStorage.setItem('gtidle3d.showGlassRoof.v1','0'));
    await page.waitForFunction(()=>!__GTIDLE_3D_WIDGET__.renderer.showGlassRoof);
    const before=await page.evaluate(()=>__GTIDLE_3D_WIDGET__.minimapCollapsed);
    await click('#gt3d-map-toggle');
    assert.equal(await view('minimapCollapsed').isChecked(),!before);
    await click('#gt3d-more');
    assert.equal(await page.locator('#gt3d-options,#gt3d-prefer,#gt3d-popover [role=switch]').count(),0);
    const craft = page.locator('.gt3d-plugins [data-gt-launch=craft]').first();
    if (!phone && await craft.isVisible().catch(() => false)) {
      // Desktop keeps the craft center and the 3D backpack open together, in both directions.
      await craft.click();
      await page.waitForSelector('#gt3d-checklist.open');
      await page.keyboard.press('b');
      await page.waitForSelector('#gt3d-bag.open');
      assert.equal(await page.locator('#gt3d-checklist.open').count(),1);
      await page.keyboard.press('b');
      await page.waitForSelector('#gt3d-bag:not(.open)',{state:'hidden'});
      await click('#gt3d-btn-bag');
      await page.waitForSelector('#gt3d-bag.open');
      assert.equal(await page.locator('#gt3d-checklist.open').count(),1);
      await page.keyboard.press('b');
      await page.waitForSelector('#gt3d-bag:not(.open)',{state:'hidden'});
      await click('#gt3d-chk-close');
      await page.waitForSelector('#gt3d-checklist:not(.open)',{state:'hidden'});
      await page.keyboard.press('b');
      await page.waitForSelector('#gt3d-bag.open');
      await craft.click();
      await page.waitForSelector('#gt3d-checklist.open');
      assert.equal(await page.locator('#gt3d-bag.open').count(),1);
      await click('#gt3d-chk-close');
      await page.waitForSelector('#gt3d-checklist:not(.open)',{state:'hidden'});
      assert.equal(await page.locator('#gt3d-bag.open').count(),1);
      await click('#gt3d-bag-close');
      await page.waitForSelector('#gt3d-bag:not(.open)',{state:'hidden'});
    }
    await shot('tools');
    await page.keyboard.press('Escape');
    await page.keyboard.press('F8');
    await click('.gtag-head [data-act=open-settings]');
    await page.waitForSelector('#gt-settings-agent h2:focus');
    assert.equal(await page.locator('.gt3d-shell.open').count(),0);
    // Probe the gate synchronously. A fabricated race record is invalidated on host render.
    assert.ok(await page.evaluate(()=>{
      const run=Game.state.run;
      Game.state.run={kind:'race'};
      document.dispatchEvent(new CustomEvent('gtidle:settings-refresh:v1',{detail:'{"v":1}'}));
      Game.state.run=run;
      return !document.querySelector('#gt-plugin-tab,#gt-plugin-settings');
    }));
    assert.deepEqual(errors,[]);
    console.log('PASS',mode,width,browser.version(),'page errors',errors.length);
  } catch (e) {
    console.error(mode,width,'page errors',errors,await page.evaluate(()=>[ui.tab,ui.settingsSub,document.activeElement?.tagName,document.querySelector('#gt-plugin-tab')?.outerHTML]));
    throw e;
  } finally { await context.close(); }
}
// Real isolated DOM world, mocked userscript grants and a minimal pre-hydrated bridge.
// The 3D script runs against the actual game in the main world.
async function isolated() {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e=>errors.push(e.name));
  try {
    await page.route('**/*', route=>{
      const u=new URL(route.request().url());
      if (u.hostname!=='localhost') return route.abort();
      if (u.pathname==='/') return route.fulfill({contentType:'text/html',body:html.replace(/<script src="(gtidle-[\w-]+|gtos-plus)\.js"><\/script>/g,'')});
      const path=join(assets,u.pathname);
      return existsSync(path)?route.fulfill({path}):route.abort();
    });
    await page.goto('http://localhost/');
    await page.addScriptTag({path:'dist/gtidle-3d.user.js'});
    await page.click('[data-action=tab][data-id=settings]');
    await page.click('#gt-plugin-tab');
    const client=await page.context().newCDPSession(page);
    const {frameTree}=await client.send('Page.getFrameTree');
    const {executionContextId}=await client.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'gm-settings'});
    const init=await client.send('Runtime.evaluate',{contextId:executionContextId,expression:`
      (()=>{
        let privateValue;
        const GM_info={},GM_getValue=()=>privateValue,GM_setValue=(_,v)=>{privateValue=v};
        const unsafeWindow={__GTIDLE_3D_BRIDGE__:{__agentPatched:true,Game:{state:{devices:[],containers:[],edges:[]}},ITEMS:{},ui:{dim:'overworld'}}};
        ${script('gtidle-agent')}
      })()`});
    assert.equal(!!init.exceptionDetails,false);
    await page.fill('#gt-settings-agent [data-role=api-key]','ephemeral');
    await page.click('#gt-settings-agent [data-act=save-key]');
    await page.evaluate(()=>render());
    await page.locator('#gt-settings-agent [data-role=key-mask]').filter({hasText:'••••'}).waitFor();
    assert.equal(await page.locator('#gt-plugin-settings .card').count(),2);
    assert.ok(await page.evaluate(k=>!window.__GTIDLE_AGENT_WIDGET__ && localStorage.getItem(k)===null,config));
    assert.deepEqual(errors,[]);
    console.log('PASS Edge isolated AI + main world 3D');
  } finally { await page.close(); }
}
try {
  if(!pre2) await isolated();
  for (const width of [1360,390]) await verify(width);
}
finally { await browser.close(); }
