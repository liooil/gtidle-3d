import fs from 'node:fs';
import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:8739/classic.html';
const SAVE_PATH = process.argv[3] ?? 'C:\\Users\\LiuXi\\Downloads\\放置格雷-2026-12-07.json';
const USERSCRIPT_PATH = process.argv[4] ?? 'dist/gtidle-3d.user.js';

const saveText = fs.readFileSync(SAVE_PATH, 'utf8');
const userscriptText = fs.readFileSync(USERSCRIPT_PATH, 'utf8');

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

// 1. 打开真正的 GTIdle classic.html（与 B 站线上版逐字等价）
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// 2. 通过 GTIdle 原生 Game.importSave 导入真实存档
const importInfo = await page.evaluate((raw) => {
  const s = document.createElement('script');
  window.__tmpRaw = raw;
  s.textContent = '(function(){ Game.importSave(window.__tmpRaw); render(); window.__tmpRes = { devices: Game.state.devices.length, containers: Game.state.containers.length, edges: Game.state.edges.length, dim: ui.dim }; delete window.__tmpRaw; })();';
  document.head.appendChild(s);
  s.remove();
  return window.__tmpRes;
}, saveText);

await page.waitForTimeout(800);

// 3. 像 Tampermonkey 一样注入单文件 dist/gtidle-3d.user.js
await page.addScriptTag({ content: userscriptText });
await page.waitForSelector('#gt3d-fab', { timeout: 10000 });
await page.waitForTimeout(300);

// 截一张注入后的原版 GTIdle 页面 + 右下角 3D 悬浮按钮
await page.screenshot({ path: 'docs/assets/userscript-entry.png' });

// 4. 点击打开 3D 工厂视图（主世界）
await page.click('#gt3d-fab');
await page.waitForSelector('#gt3d-shell.open', { timeout: 10000 });
await page.waitForTimeout(900);

const bridgeStatus = await page.evaluate(() => {
  const b = window.__GTIDLE_3D_BRIDGE__;
  const w = window.__GTIDLE_3D_WIDGET__;
  return {
    hasBridge: !!b,
    hasConfigDialog: typeof b?.configDialog === 'function',
    hasFocusEntity: typeof b?.focusEntity === 'function',
    itemsCount: Object.keys(b?.ITEMS ?? {}).length,
    open: w?.open,
    dim: w?.currentDim,
    statPower: document.getElementById('gt3d-stat-power')?.textContent,
    statMeta: document.getElementById('gt3d-stat-meta')?.textContent,
  };
});

// 5. 切到花园 1 + 拓扑重排，选中 EBF 看实时右侧面板
await page.click('[data-dim="garden1"]');
await page.waitForTimeout(700);
await page.click('[data-gt3d-layout="topology"]');
await page.waitForTimeout(900);

const ebfCheck = await page.evaluate(() => {
  const w = window.__GTIDLE_3D_WIDGET__;
  const sc = w.scene;
  const ebf = sc.state.machines.find(m => m.type === 'mvKanthalBlastFurnace');
  if (ebf) {
    w.selectedId = ebf.id;
    w.renderer.center = [ebf.x + 1.5, ebf.y + 1.5];
    w.renderer.zoom = 1;
    w.renderer.updateCamera();
    w.refreshInspector(true);
    w.needsRebuild = true;
  }
  return ebf ? { id: ebf.id, x: ebf.x, y: ebf.y } : null;
});
await page.waitForTimeout(700);
await page.screenshot({ path: 'docs/assets/userscript-3d-live.png' });

// 6. 测试活体联动：在 3D 检查器里点击「暂停」，验证活体 GTIdle Game.state.devices 同步变更！
const beforePaused = await page.evaluate((id) => {
  return !!window.__GTIDLE_3D_BRIDGE__.Game.state.devices.find(d => d.id === id)?.paused;
}, ebfCheck.id);
await page.click('#gt3d-act-pause');
await page.waitForTimeout(300);
const afterPaused = await page.evaluate((id) => {
  return !!window.__GTIDLE_3D_BRIDGE__.Game.state.devices.find(d => d.id === id)?.paused;
}, ebfCheck.id);
// 恢复原状态
await page.click('#gt3d-act-pause');
await page.waitForTimeout(200);

// 7. 测试点击「原版配置」按钮 → 自动收起 3D 并打开 GTIdle 原生 <dialog> 配置弹窗
await page.click('#gt3d-act-cfg');
await page.waitForTimeout(500);
const dialogCheck = await page.evaluate(() => {
  const dlg = document.getElementById('dialog');
  return {
    shellOpen: document.getElementById('gt3d-shell')?.classList.contains('open'),
    dialogOpen: !!dlg?.open,
    dialogTitle: dlg?.querySelector('h2')?.textContent?.trim() ?? null,
  };
});

// 过滤掉原版 GTIdle 本身已知的 292 张缺失贴图 404（仅检查 JS/插件错误）
const jsErrors = errors.filter(e => !e.includes('404 (Not Found)'));

console.log(JSON.stringify({
  importInfo,
  bridgeStatus,
  ebfCheck,
  pauseToggleWorked: beforePaused !== afterPaused,
  dialogCheck,
  jsErrors,
}, null, 2));

await browser.close();
