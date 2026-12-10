import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const HEADER = `// ==UserScript==
// @name         GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/gtidle-3d
// @version      0.1.0
// @description  为《放置格雷 GTIdle》增加实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布与连线编辑（零外链、内联 GT5U+MC 贴图）
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @match        http://127.0.0.1:*/*
// @match        http://localhost:*/*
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
    minify: 'esbuild',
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
console.log(`Built single-file userscript: ${finalPath} (${kb} KB)`);
