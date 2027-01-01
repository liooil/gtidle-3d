import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
export {delay};
export const dav=process.argv.includes('--with-webdav');
export const path='evidence/round12/android/'+(dav?'webdav':'default')+'/';
export const entry=dav?'file:///android_asset/web/launch.html':'https://appassets.androidplatform.net/index.html';
export const apk='android/out/IdleGreg-NewColossus-pre2'+(dav?'-webdav':'')+'.apk';
export const pkg='io.idlegreg.newcolossus';
export function adb(...args){return execFileSync('adb',['-P','5058','-s','emulator-5590',...args],{maxBuffer:64e6})}
export const shell=(...args)=>adb('shell',...args).toString().trim();
export async function shot(file){await delay(700);fs.writeFileSync(path+file+'.png',adb('exec-out','screencap','-p'))}
export async function connect(){
  const pid=shell('pidof',pkg);
  if(!pid)throw Error('App missing');
  adb('forward','tcp:19966','localabstract:webview_devtools_remote_'+pid);
  let page;
  for(let n=0;n<50&&!page;n++){
    try{page=(await (await fetch('http://127.0.0.1:19966/json/list')).json()).find(p=>p.url===entry)}catch{}
    if(!page)await delay(300);
  }
  if(!page)throw Error('Missing Android WebView');
  const ws=new WebSocket(page.webSocketDebuggerUrl),pending=new Map(),errors=[];
  await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail});
  let id=0;
  ws.onmessage=({data})=>{
    const m=JSON.parse(data);
    if(m.id)return pending.get(m.id)?.(m);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    if(m.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(m.params.type))errors.push(m.params.type+': '+m.params.args[0]?.value);
    if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')errors.push(m.params.entry.text);
  };
  const call=(method,params={})=>new Promise((ok,fail)=>{
    const n=++id,t=setTimeout(()=>fail(Error(method)),30000);
    pending.set(n,m=>{clearTimeout(t);pending.delete(n);m.error?fail(Error(m.error.message)):ok(m.result)});
    ws.send(JSON.stringify({id:n,method,params}));
  });
  for(const m of ['Runtime.enable','Log.enable','Page.enable'])await call(m);
  const js=async expression=>{
    const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value
  };
  const wait=async exp=>{for(let i=0;i<100;i++){if(await js(exp))return;await delay(200)}throw Error('Timeout '+exp)};
  async function tap(selector){
    const s=JSON.stringify(selector);
    await wait('document.querySelector('+s+')?.offsetWidth');
    await js("document.querySelector("+s+").scrollIntoView({block:'center',inline:'center',behavior:'instant'})");
    await delay(300);
    const xy=await js('(()=>{const el=document.querySelector('+s+'),b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;if(!el.contains(document.elementFromPoint(x,y)))return [document.elementFromPoint(x,y)?.outerHTML.slice(0,90)];return [x,y].map(n=>Math.round(n*devicePixelRatio))})()');
    if(xy.length!==2)throw Error('Covered '+selector+': '+xy);
    shell('input','tap',...xy.map(String));await delay(450)
  }
  return {call,js,tap,errors,wait,close:()=>ws.close()};
}
if(process.argv[1]?.endsWith('probe.mjs')){
 const c=await connect();
 try{if(process.argv[2]?.startsWith('tap:'))await c.tap(process.argv[2].slice(4));else console.log(await c.js(process.argv[2]||'document.body.innerText.slice(0,240)'));
 if(process.argv[3])await shot(process.argv[3]);console.log(c.errors.slice(0,5))}finally{c.close()}
}
