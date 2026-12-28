// Validate all job outputs before creating a single manifest for the release.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [input,output]=process.argv.slice(2);
const date=process.env.NC_VERSION;
assert(/^\d{4}\.\d{2}\.\d{2}$/.test(date));
fs.mkdirSync(output,{recursive:true});
const files=[];
let metadata;
for(const [platform,suffix,role] of [['desktop','Windows-x64.exe','portable-exe'],['android','Android.apk','android-apk'],['web','Web.zip','web-app']]){
  const name='放置格雷：新巨像-v1.0.0-pre2-'+date+'-'+suffix;
  const dir=path.join(input,'newcolossus-'+platform);
  const info=JSON.parse(fs.readFileSync(path.join(dir,'release.json'),'utf8'));
  assert.equal(info.ourVersion,date);
  assert.equal(info.gameTag,'v1.0.0-pre2');
  const bytes=fs.readFileSync(path.join(dir,name));
  const sha256=createHash('sha256').update(bytes).digest('hex').toUpperCase();
  const record={role,name,bytes:bytes.length,sha256};
  assert.deepEqual(info.files,[record]);
  assert.equal(fs.readFileSync(path.join(dir,'SHA256SUMS.txt'),'utf8').trim(),sha256+' *'+name);
  fs.writeFileSync(path.join(output,name),bytes);
  files.push(record);
  metadata??=info;
  assert.equal(info.gameVersion,metadata.gameVersion);
  assert.equal(info.title,metadata.title);
}
fs.writeFileSync(path.join(output,'release.json'),JSON.stringify({...metadata,files,generatedAt:new Date().toISOString()},null,2)+'\n');
fs.writeFileSync(path.join(output,'SHA256SUMS.txt'),files.map(f=>f.sha256+' *'+f.name+'\n').join(''));
console.log('Verified three release artifacts',date);
