import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
export {delay};
const port=Number(process.env.NC_PORT||19382);
export function start(exe,args=[],env) {
 if(!env?.APPDATA||!env?.LOCALAPPDATA)throw Error("isolated profile required");
 const childEnv={...process.env,...env,NC_ISOLATED_SMOKE:"1",WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--enable-automation --remote-debugging-port='+port};
 for(const k of Object.keys(childEnv))if(k.toUpperCase()==='WEBVIEW2_USER_DATA_FOLDER')delete childEnv[k];
 return spawn(exe,args,{windowsHide:false,stdio:['ignore','ignore','inherit'],env:childEnv});
}
export async function verifyDesktopMode(c,pid,cloud,log){
 let flags;
 try{
   const args=(await c.call('Browser.getBrowserCommandLine')).arguments;
   assert(args.includes('--remote-debugging-port='+port));
   flags=args.filter(a=>a==='--disable-web-security'||a.startsWith('--remote-debugging-port='));
 }catch{
   assert(Number.isSafeInteger(pid));
   const script="Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe' AND ParentProcessId="+pid+"\" | ForEach-Object {[regex]::Matches($_.CommandLine,'--disable-web-security|--remote-debugging-port=\\d+').Value}";
   flags=execFileSync('powershell.exe',['-NoProfile','-Command',script],{encoding:'utf8'}).trim().split(/\s+/);
 }
 const hasUI=await c.js('saveManagerPanel().includes("nc-cloud")');
 const configured=await c.js('localStorage.getItem("nc.webdav.v1")!==null');
 log('desktop mode',{pid,flags,hasUI,configured});
 assert(flags.includes('--remote-debugging-port='+port));
 assert.equal(flags.includes('--disable-web-security'),cloud);
 assert.equal(hasUI,cloud);
 if(!cloud)assert.equal(configured,false);
}
export async function attach(){
 let page;
 for(let i=0;i<160;i++){
   try{page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page' && x.url.startsWith('http://tauri.localhost/'));}catch{}
   if(page) break;
   await delay(200);
 }
 if(!page) throw Error('Local webview not found');
 const c=await connectPage(page);
 await c.wait("document.readyState==='complete' && !!document.querySelector('.gtos-launch')");
 return c;
}
export async function connectPage(page,onEvent){
 const socket=new WebSocket(page.webSocketDebuggerUrl);
 const messages=[],pending=new Map();
 let id=0;
 socket.onmessage=({data})=>{
   const m=JSON.parse(data);
   if(m.id) return pending.get(m.id)?.(m);
   onEvent?.(m.method,m.params);
   if(m.method==='Runtime.exceptionThrown')messages.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
   if(m.method==='Runtime.consoleAPICalled' && ['error','warning'].includes(m.params.type))
      messages.push([m.params.type,...m.params.args.map(x=>String(x.value||x.description).slice(0,250))]);
   if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')messages.push(m.params.entry.text);
 };
 await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail});
 async function call(method,params={}){
   const n=++id;
   const msg=await new Promise((ok,fail)=>{
     const timeout=setTimeout(()=>fail(Error(method+' timeout')),30000);
     pending.set(n,m=>{clearTimeout(timeout);pending.delete(n);ok(m)});
     socket.send(JSON.stringify({method,params,id:n}));
   });
   if(msg.error)throw Error(msg.error.message);
   return msg.result;
 }
 for(const method of ['Runtime.enable','Log.enable','Page.enable'])await call(method);
 async function js(expression){
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
 }
 async function shot(name){fs.writeFileSync('evidence/'+name+'.png',Buffer.from((await call('Page.captureScreenshot')).data,'base64'))}
 async function wait(expression,attempts=100){
   for(let i=0;i<attempts;i++){try{if(await js(expression))return}catch{}await delay(150)}
   throw Error('Timeout '+expression);
 }
 return {js,call,shot,wait,messages,close:()=>socket.close()};
}
if(process.argv[1]?.endsWith('cdp.mjs')){
 const c=await attach();
 try{console.log(await c.js(process.argv[2]||'document.title'));await delay(300);if(process.argv[3])await c.shot(process.argv[3]);console.log(c.messages.slice(0,6))}finally{c.close()}
}
