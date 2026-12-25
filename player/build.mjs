import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
const readCatalog = name => JSON.parse(inflateSync(readFileSync('data/' + name)).toString('utf8'));
const db = readCatalog('t2-catalog.z');
const gtos = readCatalog('gtos.z');
if (db.version !== '0.13.12' || gtos.version !== db.version) throw Error('Review the native schema before changing game versions');
const items = Object.keys(db.items);
console.log('GTIdle', db.version, items.length, 'items;', Object.keys(db.recipes).length, 'T2 recipes;', Object.keys(gtos.recipes).length, 'GTOS recipes');

const cargo = ['--manifest-path','Cargo.toml','--locked','--features','player'];
const info = JSON.parse(execFileSync('cargo',['metadata','--format-version','1',...cargo],{encoding:'utf8'}));
const notices = ['GTIdle CLI T3.0 — Third-party notices'];
for (const pkg of info.packages.filter(p=>p.source)) {
  const dir = dirname(pkg.manifest_path);
  const mit = ['LICENSE-MIT','LICENSE-MIT.md'].map(n=>join(dir,n)).find(existsSync);
  if (!mit || !pkg.license.includes('MIT')) throw Error('License review required for '+pkg.name);
  notices.push(pkg.name+' '+pkg.version, readFileSync(mit,'utf8'));
  if (pkg.license.includes('Unicode-3.0')) notices.push(readFileSync(join(dir,'LICENSE-UNICODE'),'utf8'));
}
writeFileSync('data/t2-licenses.txt', notices.join('\n\n'));

if (!process.argv.includes('--data-only')) {
  const root='target'; mkdirSync(root,{recursive:true});
  const windows = process.platform==='win32';
  const env = {...process.env};
  if (env.GITHUB_ACTIONS === 'true' && env.GTIDLE_BUILD_SHA !== env.GITHUB_SHA) {
    throw Error('The build must identify the exact workflow commit');
  }
  if (env.GTIDLE_BUILD_SHA && !/^[0-9a-f]{40}$/.test(env.GTIDLE_BUILD_SHA)) {
    throw Error('GTIDLE_BUILD_SHA must be a full commit SHA');
  }
  if (windows) env.RUSTFLAGS = `${env.RUSTFLAGS || ''} -C target-feature=+crt-static -C strip=symbols`.trim();
  execFileSync('cargo',['build','--release','--bin','gtidle-test',...cargo],{stdio:'inherit',env});
  const file = `${root}/GTIdle-v${db.version}-Test-T3.0-${windows?'Windows':process.platform}-${process.arch}${windows?'.exe':''}`;
  copyFileSync(`${root}/release/gtidle-test${windows?'.exe':''}`,file);
  const bytes = readFileSync(file);
  console.log(file, bytes.length, 'bytes, sha256:', createHash('sha256').update(bytes).digest('hex'));
}
