// 下载 GT5-Unofficial 源码包，抽出机器/机壳/矿物贴图，供图集使用。
// 只用 GitHub codeload（api.github.com 与 codeload 均可访问）。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TMP = process.env.TEMP || '/tmp';
const tarPath = path.join(TMP, 'gt5u-master.tar.gz');
const outDir = path.join(TMP, 'gt5u');

if (!fs.existsSync(tarPath)) {
  console.log('downloading GT5U master tarball ...');
  const res = await fetch('https://codeload.github.com/GTNewHorizons/GT5-Unofficial/tar.gz/refs/heads/master');
  if (!res.ok) throw new Error('download failed: ' + res.status);
  fs.writeFileSync(tarPath, Buffer.from(await res.arrayBuffer()));
}
console.log('tarball bytes:', fs.statSync(tarPath).size);

if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync('tar', ['-xzf', tarPath, '-C', outDir], { stdio: 'inherit' });
}
const repos = fs.readdirSync(outDir);
console.log('extracted:', repos.join(', '));

const base = path.join(outDir, repos[0]);
const blocks = path.join(base, 'src/main/resources/assets/gregtech/textures/blocks');
console.log('blocks dir exists:', fs.existsSync(blocks));
if (fs.existsSync(blocks)) {
  for (const d of fs.readdirSync(blocks)) {
    const p = path.join(blocks, d);
    const n = fs.statSync(p).isDirectory() ? fs.readdirSync(p).length : 1;
    console.log(' -', d, n);
  }
}
