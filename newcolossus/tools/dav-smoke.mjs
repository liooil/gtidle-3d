import {mock} from './mock-dav.mjs';
import {start,attach,delay,verifyDesktopMode} from './cdp.mjs';
import {adb,connect,shot as screen} from '../android/probe.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [platform,label]=process.argv.slice(2);
assert(/^[a-z0-9-]+$/.test(label)&&['android','windows'].includes(platform));
const mobile=platform==='android',port=mobile?19731:19732;
if(mobile){
 assert(process.argv.includes('--with-webdav'),'Use the WebDAV APK and --with-webdav');
 assert.equal(adb('emu','avd','name').toString().split(/\s/)[0],'NC6');
 fs.mkdirSync('evidence/round11/android/webdav',{recursive:true});
}
fs.mkdirSync('evidence/round11/windows',{recursive:true});
fs.mkdirSync('.work',{recursive:true});
const root='evidence/round11/windows/'+label;
const log=(...args)=>{console.log(...args);fs.appendFileSync(root+'.jsonl',JSON.stringify(args)+'\n')};
assert(!fs.existsSync(root+'.jsonl'));
const app=mobile?'android/out/IdleGreg-NewColossus-pre2-webdav.apk':(process.argv[4]||'src-tauri/target/release/newcolossus.exe');
log(platform,createHash('sha256').update(fs.readFileSync(app)).digest('hex'));
const m=await mock(port);
let child,c;
try{
 if(!mobile){
   const dir=path.resolve('.work',label);
   fs.mkdirSync(dir);
   const bin=path.join(dir,'newcolossus.exe');
   fs.copyFileSync(app,bin);
   const env={APPDATA:path.join(dir,'roam'),LOCALAPPDATA:path.join(dir,'local')};
   for(const d of Object.values(env))fs.mkdirSync(d);
   child=start(bin,[],env);
 }
 c=await (mobile?connect():attach());
 if(!mobile)await verifyDesktopMode(c,child.pid,true,log);
 const {js,wait}=c;
 const shot=s=>mobile?screen(label+'-'+s):c.shot('round11/windows/'+label+'-'+s);
 await js('document.querySelector("#nc-dav")?.close();document.querySelector("[data-run=stay]")?.click()');await delay(500);
 await js("ui.tab='settings';ui.settingsSub='存档';render();void 0");
 await wait('document.querySelector("#nc-cloud")');
 const open=async()=>{
   await js('document.querySelector("#nc-cloud").click()');
   await wait('document.querySelector("#nc-dav[open]")');
 };
 await open();
 await js('document.querySelector("#nc-dav #clear").click()');
 const url='http://127.0.0.1:'+port;
 log('context',await js('[location.href,isSecureContext,typeof crypto.subtle,typeof crypto.randomUUID,Game.runStatus().type]'));
 for(const method of ['OPTIONS','PROPFIND','MKCOL']){
   const result=await js("fetch('"+url+"/IdleGreg/',{method:'"+method+"',redirect:'error',headers:{Authorization:'Basic '+btoa(String.fromCharCode(...new TextEncoder().encode('测试:假:凭据')))}}).then(r=>r.status)");
   assert.equal(result,method==='PROPFIND'?207:204);
 }
 const act=async(id,pattern)=>{
   await js('document.querySelector("#nc-dav #'+id+'").click()');
   await wait('!document.querySelector("#nc-dav #test").disabled');
   const t=await js('document.querySelector("#nc-dav [role=status]").textContent');
   log(id,t);assert.match(t,pattern);
 };
 await js("(()=>{const q=id=>document.querySelector('#nc-dav #'+id);q('url').value='"+url+"';q('user').value='测试';q('pass').value='假:凭据'})()");
 await act('save',/仅允许 HTTPS/);
 await js('document.querySelector("#nc-dav #loop").click()');
 await act('save',/已配置/);
 await js('document.querySelector("#nc-dav #exit").click()');await wait('!document.querySelector("#nc-dav")');await open();
 await act('test',/目录可访问/);await act('refresh',/已刷新/);
 await act('put0',/回读一致/);
 const first=m.files.get('/IdleGreg/nc-pre2-slot-01.json');
 assert(!first.bytes.toString().includes('假:凭据'));
 const state='(async()=>[Game.state.stats.clicks,(await SaveVault.listLocal()).length])()';
 const [clicks,count]=await js(state);
 await act('get0',/已加入/);assert.deepEqual(await js(state),[clicks,count+1]);
 await shot('slots');
 const choose=async n=>{
   await js("(async()=>{const s=Game.exportSave(),raw=s.padEnd(s.length+"+n+"-new TextEncoder().encode(s).length,' ');const row=await SaveVault.putLocal(raw,'size');const el=document.querySelector('#nc-dav #local');el.add(new Option('size',row.id));el.value=row.id})()");
 };
 await js(`(async()=>{const row=await SaveVault.putLocal(Game.exportSave(),'boundary');const el=document.querySelector('#nc-dav #local');el.add(new Option('boundary',row.id));el.value=row.id;window.testVaultGet=SaveVault.getLocal;SaveVault.getLocal=async()=>({raw:'界'.repeat(2666667)})})()`);
 await act('put1',/8,000,000/);assert.equal(m.files.size,1);
 await js('SaveVault.getLocal=window.testVaultGet;delete window.testVaultGet');
 await choose(8000000);
 await act('put1',/回读一致/);
 assert.equal(m.files.get('/IdleGreg/nc-pre2-slot-02.json').bytes.length,8000000);
 await js('document.querySelector("#nc-dav #local").value=""');
 await act('put0',/确认/);await act('confirm',/回读一致/);
 await act('del1',/确认/);await act('cancel',/取消/);assert.equal(m.files.size,2);
 await act('del1',/确认/);await act('confirm',/确认不存在/);
 m.files.set('/IdleGreg/nc-pre2-slot-03.json',first);
 await act('put2',/412/);
 m.files.delete('/IdleGreg/nc-pre2-slot-03.json');
 await act('refresh',/已刷新/);
 m.fault='drop';const attempts=()=>m.events.filter(e=>e[0]==='PUT').length;
 const before=attempts();await act('put2',/回执异常.*回读一致/);assert.equal(attempts(),before+1);
 const stable=await js(state);
 for(const [fault,msg] of [['html',/HTML/],['invalid',/inspectSave/],['oversize',/8,000,000/],['digest',/摘要/]]){
   m.fault=fault;await act('get0',msg);assert.deepEqual(await js(state),stable);
 }
 m.fault='weak';await act('refresh',/已刷新/);await act('del0',/只读/);
 m.fault='ignore';await act('refresh',/已刷新/);await act('put0',/确认/);await act('confirm',/未验证条件/);
 for(const code of [401,403,404,409,411,412,507]){m.fault=code;await act('test',new RegExp(code))}
 m.fault='redirect';const seen=m.events.length;await act('test',/重定向/);assert.equal(m.events.length,seen+1);
 m.fault=null;
 await act('refresh',/已刷新/);
 await act('del0',/确认/);await act('confirm',/确认不存在/);
 await act('clear',/保存配置/);
 assert(await js('!localStorage.getItem("nc.webdav.v1")'));
 assert(m.events.every(e=>e[3]||e[1]==='lost'));
 log('mock',m.events);
 const entries=c.errors||c.messages;
 const unexpected=entries.filter(x=>!/^Failed to load resource: (?:the server responded with a status of (?:401|403|404|409|411|412|507)|net::ERR_(?:EMPTY_RESPONSE|FAILED))/.test(String(x)));
 log('diagnostics',entries.length,unexpected.slice(0,5));assert.deepEqual(unexpected,[]);
 log('PASS',platform);
}finally{
 log('trace',m.events.slice(-10));
 c?.close();m.close();
 if(child?.exitCode===null){
  execFileSync('powershell.exe',['-NoProfile','-Command','(Get-Process -Id '+child.pid+').CloseMainWindow()']);
  for(let i=0;i<80&&child.exitCode===null;i++)await delay(150);
  assert.equal(child.exitCode,0);log('exit',0);
 }
}
