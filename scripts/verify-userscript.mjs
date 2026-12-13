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

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

// 1. 导入真实存档并注入油猴脚本
await page.evaluate((raw) => {
  const s = document.createElement('script');
  window.__tmpRaw = raw;
  s.textContent = '(function(){ Game.importSave(window.__tmpRaw); render(); delete window.__tmpRaw; })();';
  document.head.appendChild(s);
  s.remove();
}, saveText);
await page.waitForTimeout(700);

const atlasDataUrl = 'data:image/png;base64,' + fs.readFileSync('public/assets/gt5u/atlas.png').toString('base64');
await page.evaluate((u) => { window.unsafeWindow = window; window.GM_getResourceURL = (n) => n === 'atlas' ? u : ''; }, atlasDataUrl);
await page.addScriptTag({ content: userscriptText });
await page.waitForSelector('#gt3d-fab', { timeout: 10000 });
await page.click('#gt3d-fab');
await page.waitForSelector('#gt3d-shell.open', { timeout: 10000 });
await page.waitForTimeout(800);

// 2. 在主世界聚焦下界传送门 + 花园传送门 + 橡木抽屉区域（验证新非 GT 贴图）
const portalFocus = await page.evaluate(() => {
  const w = window.__GTIDLE_3D_WIDGET__;
  const sc = w.scene;
  const gp = sc.state.nodes.find(m => m.type === 'gardenPortal');
  const np = sc.state.nodes.find(m => m.type === 'portal');
  const drawer = sc.state.nodes.find(m => m.type === 'oakDrawer4' || m.type === 'oakDrawer');
  const anchor = gp || np || drawer;
  if (anchor) {
    w.selectedId = anchor.id;
    w.renderer.center = [anchor.x + 1, anchor.y + 1];
    w.renderer.zoom = 1;
    w.renderer.updateCamera();
    w.refreshInspector(true);
    w.needsRebuild = true;
  }
  return {
    gardenPortal: gp ? [gp.x, gp.y] : null,
    netherPortal: np ? [np.x, np.y] : null,
    drawer: drawer ? [drawer.id, drawer.type, drawer.x, drawer.y] : null,
  };
});
await page.waitForTimeout(700);
await page.screenshot({ path: 'docs/assets/userscript-nongt-textures.png' });

// 3. 测试双击任意机器（比如组装机）打开原版风格详情弹窗（且仍在 3D 壳内）
const dblTarget = await page.evaluate(() => {
  const w = window.__GTIDLE_3D_WIDGET__;
  const asm = w.scene.state.nodes.find(m => m.type === 'assembler');
  if (!asm) return null;
  w.renderer.center = [asm.x + 0.5, asm.y + 0.5];
  w.renderer.zoom = 1;
  w.renderer.updateCamera();
  w.needsRebuild = true;
  const sp = w.renderer.worldToScreen(asm.x + 0.5, asm.y + 0.5, 0.5);
  return { id: asm.id, sx: Math.round(sp.x), sy: Math.round(sp.y) };
});
await page.waitForTimeout(500);
await page.mouse.dblclick(dblTarget.sx, dblTarget.sy);
await page.waitForTimeout(500);

const modalCheck = await page.evaluate(() => {
  const m = document.querySelector('.gt3d-win');
  return {
    opened: !!m,
    title: m?.querySelector('.gt3d-win-title')?.textContent?.trim() ?? null,
    hasInputBtn: !!m?.querySelector('[data-role="takeall"]'),
    hasRecipeBtn: !!m?.querySelector('[data-role="recipe"]'),
    hasCfgBtn: !!m?.querySelector('[data-role="cfg"]'),
    hasBoard2DBtn: !!m?.querySelector('[data-role="board2d"]'),
    portChips: m?.querySelectorAll('.gt3d-port-chip').length ?? 0,
  };
});
await page.screenshot({ path: 'docs/assets/userscript-dblclick-modal.png' });

// 4. 在弹窗内点击「端口与配置」，验证原生 <dialog> 直接浮在 3D 壳上方且无需关闭 3D
await page.click('#gt3d-m-cfg');
await page.waitForTimeout(450);
const nativeOnTop = await page.evaluate(() => {
  const dlg = document.getElementById('dialog');
  return {
    shellStillOpen: document.getElementById('gt3d-shell')?.classList.contains('open'),
    dialogOpen: !!dlg?.open,
    dialogTitle: dlg?.querySelector('h2')?.textContent?.trim() ?? null,
  };
});
// 关闭原生 dialog
await page.evaluate(() => document.getElementById('dialog')?.close());
await page.waitForTimeout(300);

// 5. 测试点击「2D连接画布」，验证真正切换到 工厂 -> 连接 视图并居中选中卡片！
await page.click('#gt3d-m-board2d');
await page.waitForTimeout(700);
const board2DCheck = await page.evaluate(() => {
  const b = window.__GTIDLE_3D_BRIDGE__;
  const board = document.querySelector('.connection-board');
  return {
    shellClosed: !document.getElementById('gt3d-shell')?.classList.contains('open'),
    tab: b.ui.tab,
    factorySub: b.ui.factorySub,
    boardExpanded: b.ui.boardExpanded,
    boardPresent: !!board,
    boardTransform: board ? board.style.transform : null,
  };
});
await page.screenshot({ path: 'docs/assets/userscript-board2d-jump.png' });

const jsErrors = errors.filter(e => !e.includes('404 (Not Found)'));
console.log(JSON.stringify({ portalFocus, modalCheck, nativeOnTop, board2DCheck, jsErrors }, null, 2));
await browser.close();