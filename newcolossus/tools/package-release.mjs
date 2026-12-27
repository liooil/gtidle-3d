// Package the built desktop artifacts into dist/ using the official-style filename:
//   放置格雷：新巨像-<game version>-<our date version>-Windows-x64.exe
// Our version is a date-based release tag; the game version comes from the Tauri config.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUR_VERSION = process.env.NC_VERSION || '2026.12.28';
if(!/^\d{4}\.\d{2}\.\d{2}$/.test(OUR_VERSION)) throw Error('Expected YYYY.MM.DD');
const conf=JSON.parse(fs.readFileSync(path.join(ROOT,'src-tauri/tauri.conf.json'),'utf8'));
const gameTag='v'+conf.version.replace(/-pre\.(\d+)$/, '-pre$1');
const prefix='放置格雷：新巨像-'+gameTag+'-'+OUR_VERSION;
const target=process.argv[2] || 'both';
const input={
  desktop:['src-tauri/target/release/newcolossus.exe','-Windows-x64.exe','portable-exe'],
  android:['android/out/IdleGreg-NewColossus-pre2.apk','-Android.apk','android-apk']
};
const dist=path.join(ROOT,'dist');
fs.mkdirSync(dist,{recursive:true});
const files=(target==='both'?Object.keys(input):[target]).map(platform=>{
  if(!Object.hasOwn(input,platform))throw Error('Expected desktop, android or both');
  const [source,suffix,role]=input[platform],name=prefix+suffix;
  const data=fs.readFileSync(path.join(ROOT,source));
  const sha256=crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
  fs.writeFileSync(path.join(dist,name),data);
  console.log(sha256,name,data.length);
  return {role,name,bytes:data.length,sha256};
});
fs.writeFileSync(path.join(dist,'SHA256SUMS.txt'),files.map(f=>f.sha256+' *'+f.name+'\n').join(''));
fs.writeFileSync(path.join(dist,'release.json'),JSON.stringify({
  title:'放置格雷：新巨像',gameVersion:conf.version,gameTag,ourVersion:OUR_VERSION,files,
  generatedAt:new Date().toISOString()
},null,2)+'\n');
