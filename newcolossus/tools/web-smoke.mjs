import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {connectPage,delay} from './cdp.mjs';
import {webDav} from './web-dav-smoke.mjs';

process.chdir(path.resolve(import.meta.dirname,'..'));
const [mode,folder,label]=process.argv.slice(2);
assert(['direct','full','mini','race','font'].includes(mode)&&/^[a-z][a-z0-9-]*$/i.test(label||''));
const full=mode==='full';
assert(path.isAbsolute(folder)&&/ /.test(folder)&&/\p{Script=Han}/u.test(folder));
const dir=fs.realpathSync(folder),work=fs.realpathSync('.work');
assert(dir.startsWith(work+path.sep));
const index=path.join(dir,'index.html'),url=pathToFileURL(index);
assert(fs.statSync(index).isFile());
const dav=fs.existsSync(path.join(dir,'启动网页版.cmd'));
assert.equal(fs.existsSync(path.join(dir,'start-web.ps1')),dav);
assert(!full||dav);
if(!dav)for(const f of ['_nc/inject.js','使用说明.txt']){
 assert.doesNotMatch(fs.readFileSync(path.join(dir,f),'utf8'),/WebDAV|nc-cloud|nc-dav|nc-web-full|云存档|允许 CORS/i);
}
if(full)url.search='?nc-web-full=1';
const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA]
 .filter(Boolean).map(d=>path.join(d,'Microsoft/Edge/Application/msedge.exe')).find(f=>fs.existsSync(f));
assert(edge,'Edge required');
const profile=full?path.join(dir,'.web-profile'):path.join(work,'edge-'+label);
assert(!fs.existsSync(profile),'Use a fresh test profile');
fs.mkdirSync('evidence/round12/web',{recursive:true});
const base='round12/web/'+label,file='evidence/'+base+'.jsonl';
fs.writeFileSync(file,'',{flag:'wx'});
const log=(...args)=>{fs.appendFileSync(file,JSON.stringify(args)+'\n');console.log(...args)};
if(!full)fs.mkdirSync(profile);
let c,proc,owned=false,balance='not requested',port;
const js=s=>c.js(s),wait=(...args)=>c.wait(...args),shot=s=>c.shot(base+'-'+s);
async function click(selector){
 const q='document.querySelector('+JSON.stringify(selector)+')';
 await wait('!!'+q+' && !'+q+'.disabled');
 await js(q+'.click()');await delay(220);
}
async function list(){
 try{return await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(600)})).json()}
 catch{return []}
}
async function open(){
 const tmp=createServer();
 await new Promise((ok,fail)=>tmp.once('error',fail).listen(0,'127.0.0.1',ok));
 port=tmp.address().port;
 await new Promise(ok=>tmp.close(ok));
 const marker='--nc-smoke='+randomUUID();
 const flags=['--headless=new','--remote-debugging-port='+port,'--enable-automation',marker,
  '--window-size=1440,960',...(process.env.CI?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]),'--disable-background-networking'];
 const options={cwd:dir,windowsHide:true,stdio:['ignore','ignore','inherit']};
 proc=full?spawn(process.env.ComSpec,['/d','/c','启动网页版.cmd',...flags],
   {...options,env:{...process.env,NC_WEB_BROWSER:''}}):
   spawn(edge,[...flags,'--no-first-run','--no-default-browser-check','--disable-sync','--disable-extensions','--user-data-dir='+profile,url.href],options);
 let failed,page;
 proc.once('error',e=>failed=e);
 for(let i=0;i<200&&!page;i++){
   if(failed)throw failed;
   if(proc.exitCode!==null&&proc.exitCode!==0)throw Error('Launcher exit '+proc.exitCode);
   page=(await list()).find(p=>p.type==='page'&&p.url.startsWith('file:')&&path.resolve(fileURLToPath(p.url))===index);
   if(!page)await delay(150);
 }
 assert(page,'No matching isolated file target');
 assert.equal(new URL(page.webSocketDebuggerUrl).host,'127.0.0.1:'+port);
 c=await connectPage(page);
 const args=(await c.call('Browser.getBrowserCommandLine')).arguments;
 assert(args.includes(marker),'Refusing to control unowned browser');
 owned=true;
 assert(args.includes('--headless=new'));
 const actual=args.find(a=>a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length).replaceAll('"','');
 assert.equal(fs.realpathSync(actual),fs.realpathSync(profile));
 for(const flag of ['--disable-web-security','--allow-file-access-from-files'])
   assert.equal(args.some(a=>a.split('=')[0]===flag),full,flag);
 assert.equal(new URL(page.url).search,url.search);
 log('browser',mode,proc.pid,port,page.url,actual,args.filter(a=>/^--(?:headless|disable-web-security|allow-file-access-from-files|use-angle|enable-automation|remote-debugging-port)/.test(a)));
 await wait("document.readyState==='complete' && !!document.querySelector('.gtos-launch')");
 await wait("!!window.__GTIDLE_3D_WIDGET__ && !!window.__GTIDLE_GTOS_PLUS__ && ['#gt3d-fab','#gtidle-craft-launch','.gtos-launch','.gtag-launch-btn'].every(s=>document.querySelector(s))");
 const state=await js("[document.title,Game.runStatus().type,Game.state.stats.clicks,typeof window.GregHost,SaveVault.hasSnapshot(),['#gt3d-fab','#gtidle-craft-launch','.gtos-launch','.gtag-launch-btn'].map(s=>document.querySelector(s).innerText)]");
 log('plugins',state);
 assert.equal(state[1],'normal');assert.deepEqual(state.slice(3,5),['undefined',false]);
 await delay(450);
 const saved=await js('[saveManagerPanel().includes("nc-cloud"),saveManagerPanel().includes("磁盘快照"),localStorage.getItem("nc.webdav.v1")===null,Object.keys(__NC_WEB_SOURCES__).length]');
 log('cloud, disk, clean config, sources',saved);
 assert.deepEqual(saved,[dav,false,true,122]);
}
async function close(){
 if(!c)return;
 const current=c;c=null;
 if(!owned){current.close();return}
 owned=false;
 try{await current.call('Browser.close')}catch(error){
   // Edge may close the CDP transport before acknowledging the shutdown.
   if(error.message!=='Browser.close timeout')throw error;
   log('close acknowledgement missing after exit',proc.pid);
 }finally{current.close()}
 let gone=0;
 for(let i=0;i<240&&gone<3;i++){
   await delay(180);
   gone=proc.exitCode===null||(await list()).length?0:gone+1;
 }
 assert.equal(gone,3);
 assert.equal(proc.exitCode,0);
 assert.equal((await list()).length,0);
 log('closed',proc.pid,proc.exitCode);
 const unexpected=current.messages.filter(x=>typeof x!=='string'||!(/^Failed to load resource: (?:the server responded with a status of (?:401|403|404|409|411|412|507)|net::ERR_(?:EMPTY_RESPONSE|FAILED))/.test(x)||
   /127\.0\.0\.1:\d+\/IdleGreg\/.*CORS policy/.test(x)||
   (balance==='network unavailable'&&(/api\.deepseek\.com.*CORS policy/.test(x)||/^Failed to load resource: net::ERR_/.test(x)))));
 log('diagnostics',current.messages.length,unexpected.map(msg=>typeof msg==='string'?msg.replace(/file:.*?\/assets\//g,'assets/'):msg));
 assert.deepEqual(unexpected,[]);
}
async function stay(){
 await js("document.querySelector('[data-run=stay]')?.click()");
 await wait("!document.querySelector('#run-welcome')");
 await delay(400);
}
async function persistence(){
 assert.equal(await js('Game.state.stats.clicks'),0);
 for(let i=0;i<55&&!await js('Game.state.stats.gathered');i++)await click('[data-id=forest][data-action=gather]:enabled');
 const progress=await js("(async()=>{Game.save();const raw=Game.exportSave(),s=Game.inspectSave(raw).state,row=await SaveVault.putLocal(raw,'round12');return [s.stats.clicks,s.stats.gathered,row.id,JSON.parse(localStorage.getItem('idle-greg-independent-v1')).stats.clicks,await SaveVault.writeSnapshot().catch(e=>e.message)]})()");
 log('save',progress);assert(progress[0]>0&&progress[1]>0);assert.equal(progress[0],progress[3]);assert.match(progress[4],/不支持磁盘快照/);
 await shot('game');await close();await delay(1800);await open();await stay();
 const restored=await js("(async()=>{const s=Game.inspectSave((await SaveVault.getLocal("+JSON.stringify(progress[2])+")).raw).state;return [Game.state.stats.clicks,Game.state.stats.gathered,s.stats.clicks,s.stats.gathered]})()");
 log('restored',restored);assert.deepEqual(restored,[...progress.slice(0,2),...progress.slice(0,2)]);
 await shot('restart');
 await click('[data-id=forest][data-action=gather]:enabled');
 const imported=await js("(async()=>{const before=Game.state.stats.clicks;Game.importSave((await SaveVault.getLocal("+JSON.stringify(progress[2])+")).raw);await Game.runSettled();return [before,Game.state.stats.clicks,Game.state.stats.gathered]})()");
 log('import',imported);assert(imported[0]>progress[0]);assert.deepEqual(imported.slice(1),progress.slice(0,2));
}
async function plugins(){
 await click('.gtos-launch');await wait('!!document.querySelector("#quick-command-form")?.dataset.gtosPlus');
 await js('document.querySelector("#quick-command-input").value="fees"');await click('#gtos-execute');
 const result=await js('document.querySelector("#quick-command-result").innerText');
 assert.match(result,/开局额度/);log('GTOS+',result.slice(-320));await shot('gtos');await click('#dialog-cancel');
 await click('#gtidle-craft-launch');
 await js("(()=>{const q=document.querySelector('#gt3d-checklist input');q.value='ME 控制器';q.dispatchEvent(new Event('input',{bubbles:true}))})()");
 await click('#gt3d-checklist button[data-gt3d-item=meController]');
 await wait('!!document.querySelector("#gt3d-checklist [data-rid=ae_meController_hand]")');
 log('craft','ME 控制器','ae_meController_hand');await shot('craft');await click('#gt3d-chk-close');
 await click('#gt3d-fab');await wait('!!__GTIDLE_3D_WIDGET__.renderer');await delay(950);
 await click('#gt3d-btn-guide');await wait('__GTIDLE_3D_WIDGET__.album.isOpen && __GTIDLE_3D_WIDGET__.album.views.length===184');
 await delay(950);
 const album=await js("(()=>{const a=__GTIDLE_3D_WIDGET__.album;return [a.rows.length,a.views.length,a.root.querySelectorAll('.ma-owned').length,a.root.querySelectorAll('button,[data-nc]').length,a.ncCount.textContent,a.canvas.width]})()");
 log('album',album);assert.deepEqual(album.slice(0,4),[184,184,1,0]);assert(album[5]>0);await shot('album');
 for(const type of ['keyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape'});
 await wait('!__GTIDLE_3D_WIDGET__.album.isOpen');await click('#gt3d-btn-close');
}
async function ai(){
 await click('.gtag-launch-btn');
 if(!await js('!!document.querySelector("[data-role=settings-overlay].open")'))await click('.gtag-head-actions [data-act=settings]');
 await wait('!!document.querySelector("[data-role=api-key]")?.offsetWidth');
 if(!full && process.env.NC_BALANCE_PROBE==='1'){
   await js("document.querySelector('[data-role=api-key]').value='invalid-test-only'");
   await click('[data-act=test-key]');
   const status="document.querySelector('[data-role=test-result]').textContent";
   await wait(status+" && "+status+"!=='检测中…'",160);
   const result=await js(status);
   balance=/\b401\b/.test(result)?401:/网络|超时|无法连接/.test(result)?'network unavailable':'unexpected response';
   log('DeepSeek invalid token',balance,result.match(/\b[1-5]\d\d\b/)?.[0]);
   await shot('balance');
 }
 await click('[data-act=save-settings]');
 const embedded=await js("Object.values(window.__NC_WEB_SOURCES__).filter(s=>s.includes('craftQuantityReader')).length");
 assert(embedded>0);
 await js("document.querySelector('[data-role=textarea]').value='craftQuantityReader'");
 await click('[data-act=lookup]');
 await wait("[...document.querySelectorAll('.gtag-notice .gtag-tool-pre')].some(p=>p.textContent.includes('craftQuantityReader'))");
 const hit=await js("[...document.querySelectorAll('.gtag-notice .gtag-tool-pre')].find(p=>p.textContent.includes('craftQuantityReader')).textContent");
 log('embedded source',embedded,hit.slice(Math.max(0,hit.indexOf('craftQuantityReader')-60),hit.indexOf('craftQuantityReader')+90));
 await js("document.querySelector('.gtag-notice details')?.setAttribute('open','')");
 await shot('lookup');await click('.gtag-head-actions [data-act=close]');
}
async function race(){
 async function showSettings(){
   for(const sel of ['[data-action="tab"][data-id="settings"]:not([data-run])','[data-action="settings-sub"][data-id="画面"]']){
     await wait('document.querySelector('+JSON.stringify(sel)+')?.offsetWidth');
     const point=await js('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');e.scrollIntoView({block:"center",behavior:"instant"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
     for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
     await delay(600);
   }
   log('settings view',await js("[ui.tab,ui.settingsSub,settingsPage().includes('nc-font-row'),getComputedStyle(document.body).fontFamily]"));
   await wait("document.querySelector('#nc-font-select')?.offsetWidth");
 }
 for(const enter of [true,false]){
   if(enter){
     await stay();
     await showSettings();
     await js("(()=>{const el=document.querySelector('#nc-font-select');el.value='song';el.dispatchEvent(new Event('change',{bubbles:true}));RaceRun.create(true)})()");
   }
   else await js('RaceRun.create();void 0');
   await wait('!!document.querySelector("#run-start")');
   const point=await js('(()=>{const e=document.querySelector("#run-start");e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
   for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
   await wait('document.readyState==="complete" && window.RaceRun?.active()==='+enter+' && !!window.__GTIDLE_3D_WIDGET__==='+!enter,300);
   await delay(2000);
   const result=await js('[RaceRun.status().type,!!window.__GTIDLE_GTOS_PLUS__,!!document.querySelector("#gtidle-craft-launch"),!!document.querySelector("#gt3d-fab"),!!document.querySelector(".gtag-launch-btn"),saveManagerPanel().includes("nc-cloud")]');
   log('switch',result);assert.deepEqual(result,[enter?'race':'normal',!enter,!enter,!enter,!enter,!enter&&dav]);
   await showSettings();
   const pref=await js("[document.querySelector('#nc-font-select').value,getComputedStyle(document.body).fontFamily]");
   log('font after reset',pref);assert.equal(pref[0],enter?'song':'kai');assert(pref[1].includes(enter?'SimSun':'KaiTi'));
   if(enter)await js("(()=>{const el=document.querySelector('#nc-font-select');el.value='kai';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
   await shot(enter?'race':'normal');
 }
}
try{
 await open();await shot('welcome');
 if(mode==='font')await (await import('./font-smoke.mjs')).fontSmoke({js,wait,shot,log,restart:async()=>{await close();await delay(1800);await open()}});
 else if(mode==='race')await race();
 else if(mode!=='mini'){
   await stay();
   if(!full)await persistence();
   await plugins();
   await ai();
   if(dav&&!full)await webDav({js,wait,shot,log},false,true);
   if(dav)await webDav({js,wait,shot,log},!full);
   else assert(await js('!document.querySelector("#nc-cloud,#nc-dav") && localStorage.getItem("nc.webdav.v1")===null'));
 }
 await close();
 assert.notEqual(balance,'unexpected response');
 log('PASS',mode,{balance});
}catch(e){
 log('failure',e.message);
 if(c&&owned)await shot('failure').catch(()=>{});
 throw e;
}finally{await close()}
