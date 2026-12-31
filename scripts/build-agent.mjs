import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const isLocal = process.argv.includes('--local');
const configSrc = fs.readFileSync(path.resolve('src/agent/config.ts'), 'utf8');
const agentVersion = configSrc.match(/AGENT_VERSION\s*=\s*'([^']+)'/)?.[1] ?? '0.1.0';

const HEADER = `// ==UserScript==
// @name         放置格雷 GTIdle AI 助手 (DeepSeek)${isLocal ? ' [本地测试版]' : ''}
// @namespace    https://github.com/liooil/gtidle-3d
// @version      ${agentVersion}${isLocal ? '-local' : ''}
// @description  为《放置格雷 GTIdle》提供内置 DeepSeek (deepseek-flash) 工程助手：支持读取同源逻辑源码、分析实时存档与拓扑、按权限执行 GTOS 命令与写入前快照回滚、图像输入与 IndexedDB 持久会话导出（BYOK）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
${isLocal ? ['// @match        http://127.0.0.1:*/*', '// @match        http://localhost:*/*', ''].join('\n') : ''}// @connect      api.deepseek.com
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

`;

async function bundle(mp) {
const result = await build({
  configFile: false,
  build: {
    write: false,
    target: 'es2022',
    minify: false,
    sourcemap: false,
    lib: {
      entry: path.resolve(mp ? 'src/agent/mp-entry.ts' : 'src/agent/entry.ts'),
      name: 'GTIdleAgentUserscript',
      formats: ['iife'],
      fileName: () => 'gtidle-agent.raw.js',
    },
  },
});

const chunks = (Array.isArray(result) ? result : [result]).flatMap(r => r.output);
if (chunks.length !== 1 || chunks[0].type !== 'chunk') throw Error('Expected one standalone agent script');
const finalPath = path.resolve('dist', mp ? 'gtidle-agent.mp.js' : isLocal ? 'gtidle-agent.local.user.js' : 'gtidle-agent.user.js');
fs.mkdirSync(path.dirname(finalPath), { recursive: true });
fs.writeFileSync(finalPath, (mp ? `// GTIdle MP Agent v${agentVersion}\n` : HEADER) + chunks[0].code, 'utf8');

const kb = (fs.statSync(finalPath).size / 1024).toFixed(1);
console.log(`Built agent v${agentVersion}: ${finalPath} (${kb} KB)`);
}
if (!process.argv.includes('--mp-only')) await bundle(false);
if (!isLocal) await bundle(true);
