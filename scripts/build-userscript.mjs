import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const isLocal = process.argv.includes('--local');
const uvSrc = fs.readFileSync(path.resolve('src/userscript/atlas-uv.ts'), 'utf8');
const atlasHash = uvSrc.match(/hash:\s*"([a-f0-9]+)"/)?.[1] ?? 'dev';
const clSrc = fs.readFileSync(path.resolve('src/userscript/changelog.ts'), 'utf8');
const pluginVersion = clSrc.match(/PLUGIN_VERSION\s*=\s*'([^']+)'/)?.[1] ?? '0.0.0';

const HEADER = `// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器${isLocal ? ' [本地测试版]' : ''}
// @namespace    https://github.com/liooil/gtidle-3d
// @version      ${pluginVersion}${isLocal ? '-local' : ''}
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（通过 @resource 离线缓存完整 GT5U+MC 原版三面贴图，未知新机器自动复用页面贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
${isLocal ? ['// @match        http://127.0.0.1:*/*', '// @match        http://localhost:*/*', ''].join('\n') : ''}// @resource     atlas https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.${atlasHash}.png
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
const finalPath = path.resolve(isLocal ? 'dist/gtidle-3d.local.user.js' : 'dist/gtidle-3d.user.js');
const body = fs.readFileSync(rawPath, 'utf8');

let localAtlasInject = '';
if (isLocal) {
  const pngB64 = fs.readFileSync(path.resolve('public/assets/gt5u/atlas.png')).toString('base64');
  localAtlasInject = `(typeof unsafeWindow !== "undefined" ? unsafeWindow : window).__GTIDLE_3D_ATLAS_URL__ = "data:image/png;base64,${pngB64}";
`;
}

fs.writeFileSync(finalPath, HEADER + localAtlasInject + body, 'utf8');
fs.rmSync(outDir, { recursive: true, force: true });

const kb = (fs.statSync(finalPath).size / 1024).toFixed(1);
console.log(`Built ${isLocal ? 'LOCAL TEST' : 'Greasy-Fork'} userscript: ${finalPath} (${kb} KB)`);
