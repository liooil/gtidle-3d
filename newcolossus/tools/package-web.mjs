// Run after prepare.mjs. Derive only the browser-specific changes from the pinned app.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {webInject,webSources} from './web-inject.mjs';

process.chdir(path.resolve(import.meta.dirname,'..'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const date=process.env.NC_VERSION||'2026.12.28';
assert(/^\d{4}\.\d{2}\.\d{2}$/.test(date));
const gameVersion=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json')).version;
const gameTag='v'+gameVersion.replace(/-pre\.(\d+)$/,'-pre$1');
const name='放置格雷：新巨像-'+gameTag+'-'+date+'-Web';
const pins=JSON.parse(fs.readFileSync('manifests/pins.json'));
for(const [file,expected] of Object.entries(pins))assert.equal(hash(fs.readFileSync(file)),expected,file);
const app=fs.readFileSync('extensions/inject.js');
const html=fs.readFileSync('web/index.html','utf8');
const tags='<script src="_nc/sources.js"></script><script src="_nc/inject.js"></script>';
assert(!html.includes('_nc/') && html.split('</body>').length===2);
const generated={
  'index.html':html.replace('</body>',tags+'</body>'),
  '_nc/inject.js':webInject(),
  '_nc/sources.js':webSources(html)
};
for(const file of ['使用说明.txt','启动网页版.cmd','start-web.ps1']){
  const text=fs.readFileSync('web-kit/'+file,'utf8');
  if(!file.endsWith('.txt'))assert(/^[\x00-\x7f]+$/.test(text));
  generated[file]=text.replace(/\r?\n/g,'\r\n');
}
fs.mkdirSync('.work',{recursive:true});
const staging=fs.mkdtempSync('.work/web-stage-'),folder=path.join(staging,name);
fs.mkdirSync(path.join(folder,'_nc'),{recursive:true});
for(const [file,data] of Object.entries(generated))fs.writeFileSync(path.join(folder,file),data);
const manifest=fs.existsSync('manifests/web.sha256')?'manifests/web.sha256':'evidence/web.sha256';
const result=JSON.parse(execFileSync('python',['-X','utf8','tools/web-archive.py',folder,manifest],{encoding:'utf8'}));
assert.deepEqual(fs.readFileSync('extensions/inject.js'),app);
const zip=name+'.zip', bytes=fs.readFileSync(folder+'.zip');
const record={role:'web-app',name:zip,bytes:bytes.length,sha256:hash(bytes).toUpperCase()};
const out='dist/web';
fs.mkdirSync(out,{recursive:true});
const dest=path.join(out,name);
if(fs.existsSync(dest)){
  // Never delete an extracted copy, a player profile, or unrelated content.
  if(fs.lstatSync(dest).isSymbolicLink()||fs.existsSync(path.join(dest,'.web-profile')))
    throw Error('Move the existing playable folder to safety before packaging');
  fs.renameSync(dest,path.join(staging,'previous'));
}
fs.renameSync(folder,dest);
fs.renameSync(folder+'.zip',dest+'.zip');
const info={title:'放置格雷：新巨像',gameVersion,gameTag,ourVersion:date,files:[record],
  folder:{name,...result},generatedAt:new Date().toISOString()};
fs.writeFileSync(out+'/release.json',JSON.stringify(info,null,2)+'\n');
fs.writeFileSync(out+'/SHA256SUMS.txt',record.sha256+' *'+zip+'\n');
console.log(JSON.stringify(info,null,2));
