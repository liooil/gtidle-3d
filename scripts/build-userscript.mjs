import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const isLocal = process.argv.includes('--local');
const targets = ['--gtos', '--3d', '--craft'].filter(arg => process.argv.includes(arg));
const enabled = target => !targets.length || targets.includes(target);
if (targets.length > 1) throw Error('Use one target or neither');
const read = file => fs.readFileSync(file, 'utf8');
const localMatches = isLocal ? ['// @match        http://127.0.0.1/*', '// @match        http://localhost/*'] : [];
function header({ title, id, version, description, grants }) {
  return `// ==UserScript==
// @name         放置格雷 GTIdle ${title}${isLocal ? ' [本地测试版]' : ''}
// @namespace    https://github.com/liooil/gtidle-3d${id === 'gtidle-3d' ? '' : '/' + id}
// @version      ${version}${isLocal ? '-local' : ''}
// @description  ${description}
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
${[...localMatches, ...grants].join('\n')}
// @run-at       document-idle
// ==/UserScript==

`;
}

async function bundle(options) {
  const { id, entry, version, prefix = '' } = options;
  if (!version) throw Error('Missing version for ' + id);
  const result = await build({
    configFile: false,
    build: {
      write: false, target: 'es2022', minify: false, sourcemap: false,
      lib: { entry: path.resolve(entry), name: options.name, formats: ['iife'], fileName: () => id + '.js' },
    },
  });
  const chunks = [result].flat().flatMap(r => r.output);
  if (chunks.length !== 1 || chunks[0].type !== 'chunk') throw Error('Expected one standalone script for ' + id);
  const forbidden = {
    'gtos-plus': /\/src\/(userscript|render|agent|craft)\//,
    'gtidle-3d': /\/src\/(gtos|agent|craft)\//,
    'gtidle-craft': /\/src\/(userscript|render|gtos|agent|core|gtidle\/(catalog|importer))\b/,
  }[id];
  if (Object.keys(chunks[0].modules).some(file => forbidden.test(file.replaceAll('\\', '/'))))
    throw Error('Unexpected cross-plugin import in ' + id);
  const file = path.resolve('dist', id + (isLocal ? '.local' : '') + '.user.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, header(options) + prefix + chunks[0].code, 'utf8');
  console.log(`Built ${id} v${version} at ${file} (${fs.statSync(file).size} bytes)`);
}

if (enabled('--3d')) {
  const atlasHash = read('src/userscript/atlas-uv.ts').match(/hash:\s*"([a-f0-9]+)"/)?.[1];
  if (!atlasHash) throw Error('Missing atlas hash');
  await bundle({
    id: 'gtidle-3d', name: 'GTIdle3DUserscript', entry: 'src/userscript/entry.ts',
    title: '3D 工厂视图 & 交互编辑器',
    version: read('src/userscript/changelog.ts').match(/PLUGIN_VERSION\s*=\s*'([^']+)'/)?.[1],
    description: '为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（通过 @resource 离线缓存完整 GT5U+MC 原版三面贴图，未知新机器自动复用页面贴图）',
    grants: [
      '// @resource     atlas https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.' + atlasHash + '.png',
      '// @grant        GM_getResourceURL', '// @grant        unsafeWindow',
    ],
    prefix: isLocal ? `(typeof unsafeWindow !== "undefined" ? unsafeWindow : window).__GTIDLE_3D_ATLAS_URL__ = "data:image/png;base64,${fs.readFileSync('public/assets/gt5u/atlas.png').toString('base64')}";\n` : '',
  });
}
if (enabled('--gtos')) {
  await bundle({
    id: 'gtos-plus', name: 'GtIdleGtosPlus', entry: 'src/gtos/entry.ts',
    title: 'GTOS+ 完整命令行',
    version: read('src/gtos/changelog.ts').match(/VERSION\s*=\s*'([^']+)'/)?.[1],
    description: '为《放置格雷 GTIdle》原版 GTOS 增加进度、采集、制造、工厂、航天、凋灵与时间之瓶命令，独立运行。',
    grants: ['// @grant        none', '// @sandbox      raw'],
  });
}
if (enabled('--craft')) {
  await bundle({
    id: 'gtidle-craft', name: 'GTIdleCraft', entry: 'src/craft/entry.ts',
    title: '合成中心',
    version: read('src/craft/changelog.ts').match(/CRAFT_VERSION\s*=\s*'([^']+)'/)?.[1],
    description: '独立配方图鉴与合成清单，支持原版物品和配方收藏、同步搜索、批量合成与机器下单（Shift+C）。',
    grants: ['// @grant        unsafeWindow'],
  });
}
