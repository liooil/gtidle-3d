import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = 'https://www.bilibili.com/toy/GTIdle/';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = new Map();
const folded = new Set();
for (const line of fs.readFileSync(path.join(root,'manifests/web.sha256'),'utf8').trim().split(/\r?\n/)) {
  const [,digest,name] = /^([a-f0-9]{64})  ([\w./-]+)$/.exec(line) || [];
  if (!name || name.split('/').some(s=>!s || s==='.' || s==='..') || folded.has(name.toLowerCase()))
    throw Error('Invalid or ambiguous manifest path: '+name);
  folded.add(name.toLowerCase());
  manifest.set(name,digest);
}
if (manifest.size !== 7172 || !manifest.has('index.html')) throw Error('Incomplete pre2 manifest');

function check(name, bytes) {
  if (sha(bytes)!==manifest.get(name))
    throw Error('SHA-256 mismatch: '+name+'. Review the toy revision and update web.sha256 and pins explicitly.');
}
export function verify(dir) {
  const seen = new Set();
  function walk(folder,prefix='') {
    for (const d of fs.readdirSync(folder,{withFileTypes:true})) {
      const key=prefix+d.name, file=path.join(folder,d.name);
      if (d.isDirectory()) walk(file,key+'/');
      else if (!d.isFile()) throw Error('Unexpected link or special file: '+key);
      else seen.add(key);
    }
  }
  walk(dir);
  const missing=[...manifest.keys()].filter(k=>!seen.has(k)), extra=[...seen].filter(k=>!manifest.has(k));
  if (missing.length || extra.length)
    throw Error(JSON.stringify({missing:missing.slice(0,20),extra:extra.slice(0,20),missingCount:missing.length,extraCount:extra.length}));
  for (const name of seen) check(name,fs.readFileSync(path.join(dir,name)));
  return seen.size;
}
function sources(html, tag) {
  const tags=html.replace(/<!--[\s\S]*?-->/g,'').match(new RegExp('<'+tag+'\\b[^>]*>','gi')) || [];
  return tags.flatMap(t=>{
    const m=/\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(t);
    return m?[(m[1]||m[2]||m[3]).replaceAll('&amp;','&')]:[];
  });
}
export function classify(html,base) {
  const title=html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '';
  const version=title.match(/\bv?\d+\.\d+\.\d+(?:[-.][a-z0-9.]+)?/i)?.[0] || 'unknown';
  const scripts=new Set(sources(html,'script').map(s=>new URL(s,base)).filter(u=>u.href.startsWith(base)).map(u=>u.pathname.slice(new URL(base).pathname.length)));
  const ready=['content.js','engine.js','app.js'].every(s=>scripts.has(s)) && [...scripts].some(s=>s.startsWith('ui/'));
  if (!ready && (!scripts.has('script.js') || scripts.has('content.js') || /pre[.-]?2/i.test(title)))
    throw Error('Unexpected toy layout ('+version+'). Inspect the upstream scripts before updating the pre2 manifest.');
  return {ready,version,toyBase:base};
}
async function get(url,limit=32*1024*1024) {
  for (let i=0;;i++) {
    try {
      const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000),headers:{'User-Agent':'Mozilla/5.0 (compatible; GTIdle-build/1.0)'}});
      if (!r.ok) {
        await r.body?.cancel();
        throw Object.assign(Error('HTTP '+r.status),{permanent:r.status<500&&![408,429].includes(r.status)});
      }
      const chunks=[];let size=0;
      for await (const chunk of r.body) {
        if ((size+=chunk.length)>limit) throw Object.assign(Error('Oversize response'),{permanent:true});
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch(e) {
      if (e.permanent || i===3) throw Error(url+': '+e.message+' (check missing resources or toy revision)');
      await delay(800*2**i);
    }
  }
}
export async function detect(wrapper=site) {
  const url=new URL(wrapper);
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol==='https:' || loopback&&url.protocol==='http:')) throw Error('Use HTTPS or local fixtures');
  const frames=sources((await get(url,2e6)).toString(),'iframe').map(s=>new URL(s,url));
  const index=frames.find(u=>!u.username&&!u.password&&(
    (u.origin==='https://www.bilibilitoy.com'&&/^\/toy\/GTIdle\/43167311453184-[\w.-]+\/index\.html$/.test(u.pathname)) ||
    (url.origin!=='https://www.bilibili.com' && u.origin===url.origin && u.pathname.endsWith('/index.html'))));
  if (!index) throw Error('GTIdle iframe missing or unexpected origin. Check wrapper URL, revision format or upstream access.');
  const base=new URL('./',index).href;
  const bytes=await get(index,2e6);
  const result=classify(bytes.toString(),base);
  if(result.ready) check('index.html',bytes);
  return result;
}
async function download(base,out) {
  if(fs.existsSync(out)) return verify(out);
  fs.mkdirSync(path.dirname(out),{recursive:true});
  const dir=fs.mkdtempSync(out+'.part-');
  const todo=manifest.keys();
  let failure,done=0;
  async function worker(){
    for(const name of todo){
      if(failure)return;
      try{
        const url=new URL(name.split('/').map(encodeURIComponent).join('/'),base);
        const bytes=await get(url);
        check(name,bytes);
        const file=path.join(dir,name);
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,bytes,{flag:'wx'});
        if(++done%500===0)console.error('Verified '+done+'/'+manifest.size);
      }catch(e){failure??=e;}
    }
  }
  try{
    await Promise.all(Array.from({length:6},worker));
    if(failure)throw failure;
    const count=verify(dir);
    if(fs.existsSync(out))throw Error('Destination appeared during download');
    fs.renameSync(dir,out);
    return count;
  }catch(e){fs.rmSync(dir,{recursive:true,force:true});throw e;}
}
async function main(){
  const {values:v}=parseArgs({options:{
    'toy-url':{type:'string',default:site},'detect-only':{type:'boolean'},fot:{type:'boolean'},
    archive:{type:'string'},sha256:{type:'string'},out:{type:'string',default:path.join(root,'web')},'verify-only':{type:'boolean'},'expect-base':{type:'string'}
  }});
  const out=path.resolve(v.out);
  if(v['verify-only'])return console.log(JSON.stringify({verified:verify(out)}));
  if(v.archive){
    if(!/^[0-9a-f]{64}$/i.test(v.sha256||'')) throw Error('Archive requires --sha256 HEX');
    const bytes=/^https:\/\//i.test(v.archive)?await get(v.archive,128*1024*1024):fs.readFileSync(v.archive);
    if(sha(bytes)!==v.sha256.toLowerCase())throw Error('Archive SHA-256 mismatch');
    fs.mkdirSync(path.dirname(out),{recursive:true});
    const tmp=fs.mkdtempSync(out+'.part-');
    try {
      const zip=path.join(tmp,'source.zip'),dir=path.join(tmp,'web');
      fs.writeFileSync(zip,bytes);
      const p=spawnSync(process.env.PYTHON||'python',['-X','utf8',path.join(root,'tools/unzip.py'),zip,dir],{encoding:'utf8'});
      if(p.status!==0)throw Error(p.error?.message||p.stderr);
      const verified=verify(dir);
      if(!v['detect-only']&&!v.fot){
        if(fs.existsSync(out))verify(out);else fs.renameSync(dir,out);
      }
      return console.log(JSON.stringify({ready:true,version:'v1.0.0-pre2',verified,source:'archive'}));
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  }
  const res=await detect(v['toy-url']);
  if(v['expect-base'] && (!res.ready || res.toyBase!==v['expect-base']))throw Error('Toy changed between jobs. Rerun the workflow.');
  if(!res.ready)console.error('等待 toy 更新：bilibili toy currently serves '+res.version+' (not pre2); skipping build');
  else if(!v['detect-only']&&!v.fot)res.verified=await download(res.toyBase,out);
  console.log(JSON.stringify(res));
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main().catch(e=>{console.error(e.message);process.exitCode=1});
