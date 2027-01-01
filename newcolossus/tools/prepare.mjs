import fs from 'node:fs';
import vm from 'node:vm';

import {adapt3d} from './adapt-3d.mjs';
const read=f=>fs.readFileSync(f,'utf8');
const atlas=fs.readFileSync('baseline/public/atlas.png').toString('base64');
const pieces=['window.__GTIDLE_3D_ATLAS_URL__="data:image/png;base64,'+atlas+'";'];
pieces.push(read('extensions/catalog-index.js'));
for(const name of ['gtos-plus','gtidle-3d','gtidle-craft','gtidle-agent']){
  let source=read('baseline/public/'+name+'.js').replaceAll('\r\n','\n');
  function patch(from,to) {
    const changed=source.replace(from,()=>to);
    if(changed===source)throw Error('Patch failed: '+name+' '+from);
    source=changed;
  }
  if(name==='gtos-plus'){
    patch('查询  status progress','查询  machines device status progress');
    patch('function execute(api, line, { cmd, args }) {',`help.set('machines','machines [关键词]  查询设备与配方');
    help.set('device','device <ID或名称>  查询结构、配方与实例');
    function execute(api, line, { cmd, args }) {
      if(cmd==='machines'||cmd==='device')return read(ncInspect(api.game,cmd,args.join(' ')));`);
    // pre2 engine.js:8664,10382: flint is a random gravel drop, not a pool.
    // Seek gravel, but measure the requested flint count and charge every hit.
    patch('if (!def.table.some(([id]) => id === arg))', `const resource = dim === "overworld" && pid === "river" && arg === "flint" ? "gravel" : arg;
      if (!def.table.some(([id]) => id === resource))`);
    patch('if (pool().item !== arg) seek(arg);','if (pool().item !== resource) seek(resource);');
    patch('开局可试 collect forest log 2。','开局可试 collect forest log 2。collect river flint 2 会持续采集砂砾直到掉落足量燧石，按实际点击扣费。');
    patch('function bind(panel) {','function bind(panel) { if (racing()) return;');
    patch('return function run(line) {','return function run(line) { if (racing()) throw Error("竞速档请使用原生 GTOS");');
    patch('const initialize = () => initializeStarter','const initialize = () => !racing() && initializeStarter');
    patch('ui: bridge.ui,','get ui() { return ui; },');
  } else {
    patch("ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },","get ui() { return ui; },");
    // Object.assign copies getters as values. Keep a live UI reference on the shared bridge.
    patch('return pw.__GTIDLE_3D_BRIDGE__?.Game?.state ?',`if (pw.__GTIDLE_3D_BRIDGE__) Object.defineProperty(pw.__GTIDLE_3D_BRIDGE__,"ui",{configurable:true,get:()=>ui});
    return pw.__GTIDLE_3D_BRIDGE__?.Game?.state ?`);
  }
  if(name==='gtidle-3d'){
    adapt3d(patch);
    patch(/^  const ATLAS_CDN_URL = .*;$/m,'');
    patch('candidates.push({ url: ATLAS_CDN_URL, tag: "cdn" });','// Local atlas only.');
    if(/ATLAS_CDN_URL|cdn\.jsdelivr\.net/.test(source))throw Error('Unexpected CDN dependency');
  }
  if(name==='gtidle-agent'){
    patch('const labels = Object.entries(this.bridge.ITEMS).filter',`const direct=ncMatches(query);
      const labels = direct.length ? direct.slice(0,8).map(r=>[r.id,this.bridge.ITEMS[r.id]]) : Object.entries(this.bridge.ITEMS).filter`);
    patch(/  let current;\n  let widget;\n  async function reconcile\(\)[\s\S]*?void reconcile\(\);\n\}\)\(\);\s*$/,`  void waitForGtIdleBridge(2e4).then(bridge=>{
      if(bridge && !racing()) new GtIdleAgentWidget(bridge);
    });
})();`);
    patch('Key 保存到油猴隔离存储。','Key 明文保存到此应用的本地存储，勿在共享设备上使用。');
    patch('油猴隔离存储不可用，请检查 GM_setValue 权限','应用本地存储不可用');
    patch('return !this.lifetime.signal.aborted &&','return !racing() && !this.lifetime.signal.aborted &&');
    patch(/const scriptUrl = detectGameScriptUrl\(\);\n[^\n]+/,'const scriptUrl = new URL("engine.js#pre2-catalog-v3",location.href).href;');
    patch('const { ranked, weights } = rank(index, q);',`const matches=ncMatches(q);
    if(matches.length)return matches.slice(0,Math.min(limit,50)).map(r=>({module:'pre2-machines.js',line:r.index+1,text:r.line}));
    const { ranked, weights } = rank(index, q);`);
    patch(/const resp = await fetch\(scriptUrl,[\s\S]*?const bundle = parseGtIdleBundleSource\(text, cacheKey, scriptUrl\);/,'const bundle = await loadDesktopSource(cacheKey,scriptUrl,signal);');
    source=read('extensions/source.js')+'\n'+source;
  }
  pieces.push('install("'+name+'",()=>{\n'+source+'\n});');
}
const {createHash}=await import('node:crypto');
const pins=JSON.parse(read('manifests/pins.json'));
const outputs=['extensions/inject.js','extensions/inject-webdav.js'];
for(const [file,expected] of Object.entries(pins)){
  if(!outputs.includes(file) && createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)
    throw Error('Pin mismatch: '+file);
}
const cloud="install('WebDAV',()=>{\n"+read('extensions/webdav.js')+"\n});";
const variants=outputs.map((file,i)=>{
  const scripts=i?[...pieces,cloud]:pieces;
  const text=read('extensions/prelude.js').replace('/*SCRIPTS*/',()=>scripts.join('\n'))+'\n'+read('extensions/font-family.js');
  new vm.Script(text);
  const hash=createHash('sha256').update(text).digest('hex');
  if(hash!==pins[file])throw Error('Pin mismatch: '+file);
  console.log(file,Buffer.byteLength(text),hash);
  return {file,text};
});
for(const {file,text} of variants)fs.writeFileSync(file,text);
