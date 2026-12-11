import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const HEADER = `// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/liooil/gtidle-3d
// @version      0.2.1
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（零内联图片，直接复用页面同源贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @run-at       document-idle
// @grant        none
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
console.log(`Built Greasy-Fork-compliant userscript: ${finalPath} (${kb} KB, unminified, 0 embedded images)`);
