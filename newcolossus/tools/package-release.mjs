// Verify the payload before writing any release files. Run from the project root.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import assert from 'node:assert/strict';

process.chdir(path.resolve(import.meta.dirname,'..'));
const {values,positionals}=parseArgs({allowPositionals:true,options:{
  'with-webdav':{type:'boolean'},out:{type:'string'},exe:{type:'string'}
}});
const target=positionals[0]??'both', cloud=!!values['with-webdav'];
assert(positionals.length<=1&&['desktop','android','both'].includes(target),'Expected desktop, android or both');
const date=process.env.NC_VERSION||'2026.12.28';
assert(/^\d{4}\.\d{2}\.\d{2}$/.test(date));
const gameVersion=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json')).version;
const gameTag='v'+gameVersion.replace(/-pre\.(\d+)$/, '-pre$1');
const prefix='放置格雷：新巨像-'+gameTag+'-'+date;
const out=values.out??(cloud?'dist/round12/webdav':'dist/round12');
assert(out.trim());
const sha=data=>createHash('sha256').update(data).digest('hex');
const pin=JSON.parse(fs.readFileSync('manifests/pins.json'));
const script='extensions/inject'+(cloud?'-webdav':'')+'.js';
const js=fs.readFileSync(script);
assert.equal(sha(js),pin[script],script);
assert.equal(js.includes('nc.webdav.v1'),cloud);
const files=[];
const staged=[];
for(const platform of target==='both'?['desktop','android']:[target]){
  const win=platform==='desktop';
  const src=win?(values.exe??'src-tauri/target/release/newcolossus.exe'):
    'android/out/IdleGreg-NewColossus-pre2'+(cloud?'-webdav':'')+'.apk';
  const data=fs.readFileSync(src);
  if(win){
    assert.equal(data.includes('nc.webdav.v1'),cloud,'Wrong Windows WebDAV variant');
    assert.equal(data.includes('--disable-web-security'),cloud,'Wrong WebView2 settings');
    assert(data.includes(js),'Stale Windows injection');
  }else{
    const injected=execFileSync('python',['-X','utf8','-c',
      'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);sys.stdout.buffer.write(z.read("assets/_nc/inject.js"))',src],
      {maxBuffer:8e6});
    const entry=cloud?'file:///android_asset/web/launch.html':'https://appassets.androidplatform.net/index.html';
    const expected=js.toString().replace('location.origin === "http://tauri.localhost"', 'location.href === "'+entry+'"')
      .replace("window.__TAURI_INTERNALS__.invoke('deepseek',","window.ncRequest(");
    assert(injected.equals(Buffer.from(expected)),'Stale or wrong Android injection');
  }
  const name=prefix+(win?'-Windows-x64':'-Android')+(cloud?'-WebDAV':'')+(win?'.exe':'.apk');
  const record={role:win?'portable-exe':'android-apk',name,bytes:data.length,sha256:sha(data).toUpperCase()};
  files.push(record);
  staged.push({data,name});
}
fs.mkdirSync(out,{recursive:true});
for(const {name,data} of staged)fs.writeFileSync(path.join(out,name),data);
fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),files.map(f=>f.sha256+' *'+f.name+'\n').join(''));
const manifest={title:'放置格雷：新巨像',gameVersion,gameTag,ourVersion:date,files,generatedAt:new Date().toISOString()};
fs.writeFileSync(path.join(out,'release.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(manifest,null,2));