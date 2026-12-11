import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const HEADER = `// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/liooil/gtidle-3d
// @version      0.3.2
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（通过 @resource 离线缓存完整 GT5U+MC 原版三面贴图，未知新机器自动复用页面贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @resource     atlas https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.png
// @grant        GM_getResourceURL
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

`;

const outDir = path.resolve('dist/userscript');
await build({
  configFile: false,
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    // Greasy Fork 严禁混淆或压缩代码，保持可读的未压缩输出
    minify: false,
    sourcemap: false,
    lib: {
      entry: path.resolve('src/userscript/entry.ts'),
      name: 'GTIdle3DUserscript',
      formats: ['iife'],
      fileName: () => 'gtidle-3d.raw.js',
    },
  },
});

const rawPath = path.join(outDir, 'gtidle-3d.raw.js');
const finalPath = path.resolve('dist/gtidle-3d.user.js');
const body = fs.readFileSync(rawPath, 'utf8');
fs.writeFileSync(finalPath, HEADER + body, 'utf8');
fs.rmSync(outDir, { recursive: true, force: true });

const kb = (fs.statSync(finalPath).size / 1024).toFixed(1);
console.log(`Built Greasy-Fork-compliant @resource userscript: ${finalPath} (${kb} KB, unminified, 0 embedded images)`);
