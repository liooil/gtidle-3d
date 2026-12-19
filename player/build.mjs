import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
const db = JSON.parse(readFileSync('catalog.json','utf8'));
if (db.version !== '0.13.11') throw Error('Review the native schema before changing game versions');
for (const def of Object.values(db.recipes)) def.rows=JSON.stringify(def.rows);
const items=Object.keys(db.items);
const root='target';
mkdirSync(root,{recursive:true});
const compressed = deflateSync(JSON.stringify(db),{level:9});
writeFileSync(`${root}/t2-catalog.z`,compressed);
console.log('GTIdle',db.version,items.length,'items;',compressed.length,'catalog bytes');

const cargo = ['--manifest-path','Cargo.toml','--locked','--features','player'];
const info = JSON.parse(execFileSync('cargo',['metadata','--format-version','1',...cargo],{encoding:'utf8'}));
const notices = ['GTIdle Test T2 — Third-party notices'];
for (const pkg of info.packages.filter(p=>p.source)) {
  const dir = dirname(pkg.manifest_path);
  const mit = ['LICENSE-MIT','LICENSE-MIT.md'].map(n=>join(dir,n)).find(existsSync);
  if (!mit || !pkg.license.includes('MIT')) throw Error('License review required for '+pkg.name);
  notices.push(pkg.name+' '+pkg.version,readFileSync(mit,'utf8'));
  if (pkg.license.includes('Unicode-3.0')) notices.push(readFileSync(join(dir,'LICENSE-UNICODE'),'utf8'));
}
writeFileSync(`${root}/t2-licenses.txt`, notices.join('\n\n'));
if (!process.argv.includes('--data-only')) {
  const windows = process.platform==='win32';
  const env = {...process.env};
  if (windows) env.RUSTFLAGS = `${env.RUSTFLAGS || ''} -C target-feature=+crt-static -C strip=symbols`.trim();
  execFileSync('cargo',['build','--release','--bin','gtidle-test',...cargo],{stdio:'inherit',env});
  const file = `${root}/GTIdle-v${db.version}-Test-T2.3-${windows?'Windows':process.platform}-${process.arch}${windows?'.exe':''}`;
  copyFileSync(`${root}/release/gtidle-test${windows?'.exe':''}`,file);
  const bytes=readFileSync(file);
  console.log(file, bytes.length, 'bytes, sha256:',createHash('sha256').update(bytes).digest('hex'));
}
