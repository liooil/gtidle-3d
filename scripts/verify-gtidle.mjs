import fs from 'node:fs';
import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:4173/';
const SAVE_PATH = process.argv[3] ?? 'C:\\Users\\LiuXi\\Downloads\\放置格雷-2026-12-07.json';

const rawJson = JSON.parse(fs.readFileSync(SAVE_PATH, 'utf8'));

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
await page.waitForSelector('#boot.hidden', { timeout: 10000 });
await page.waitForTimeout(400);

async function measureFps() {
  return page.evaluate(async () => {
    let frames = 0;
    const t0 = performance.now();
    await new Promise(res => {
      const step = () => { frames++; if (performance.now() - t0 < 1500) requestAnimationFrame(step); else res(); };
      requestAnimationFrame(step);
    });
    return Math.round((frames * 1000) / (performance.now() - t0));
  });
}

async function inspectScene(dim, layout) {
  const info = await page.evaluate(({ raw, dim, layout }) => {
    const app = window.__gtidle;
    const t0 = performance.now();
    app.loadGtIdleSave(raw, dim, layout);
    const totalMs = +(performance.now() - t0).toFixed(1);
    const sc = app.gtScene;
    // 验证无重叠
    const occ = new Set();
    let overlaps = 0;
    for (const m of sc.state.machines) {
      const sp = sc.meta.get(m.id).spec;
      for (let dx = 0; dx < sp.w; dx++) for (let dy = 0; dy < sp.d; dy++) {
        const k = (m.x + dx) + ',' + (m.y + dy);
        if (occ.has(k)) overlaps++;
        occ.add(k);
      }
    }
    return {
      dim: sc.dim,
      layout: sc.layout,
      stats: sc.stats,
      route3d: app.lastRouteMetrics,
      overlaps,
      loadAndRouteMs: totalMs,
      quads: app.renderer.quadCount,
    };
  }, { raw: rawJson, dim, layout });
  await page.waitForTimeout(600);
  const fps = await measureFps();
  return { ...info, fps };
}

const report = {};

// 1. 主世界 - 保形布局
report.overworld_preserve = await inspectScene('overworld', 'preserve');
await page.evaluate(() => {
  const app = window.__gtidle;
  app.renderer.zoom = 0.5;
  app.renderer.updateCamera();
  app.needsRebuild = true;
});
await page.waitForTimeout(400);
await page.screenshot({ path: 'docs/assets/gtidle-overworld-preserve.png' });

// 2. 主世界 - 拓扑重排
report.overworld_topology = await inspectScene('overworld', 'topology');
await page.waitForTimeout(400);
await page.screenshot({ path: 'docs/assets/gtidle-overworld-topology.png' });

// 3. 花园 1 - 拓扑重排（含 EBF、5×5×4 洁净室、高压大型蒸汽研磨机、39 边变压器）
report.garden1_topology = await inspectScene('garden1', 'topology');
// 选中电力高炉聚焦特写
await page.evaluate(() => {
  const app = window.__gtidle;
  const ebf = app.gtScene.state.machines.find(m => m.type === 'mvKanthalBlastFurnace');
  if (ebf) {
    app.selected = ebf.id;
    app.renderer.center = [ebf.x + 1.5, ebf.y + 1.5];
    app.renderer.zoom = 0.5;
    app.renderer.updateCamera();
    app.refreshUI(true);
    app.needsRebuild = true;
  }
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'docs/assets/gtidle-garden1-topology.png' });

// 4. 花园 1 - 保形布局基准对比
report.garden1_preserve = await inspectScene('garden1', 'preserve');

// 5. 测试移动编辑 + 实时重路由
const moveCheck = await page.evaluate(() => {
  const app = window.__gtidle;
  const sc = app.gtScene;
  const target = sc.state.machines.find(m => m.type === 'mvKanthalBlastFurnace');
  const before = { x: target.x, y: target.y, totalWireLen: sc.stats.totalWireLen };
  const t0 = performance.now();
  // 找到旁边空位移动
  let moved = null;
  for (let dx = 4; dx <= 16 && !moved; dx += 2) {
    const nx = target.x + dx, ny = target.y + 4;
    if (app.canMovePreview(target.id, nx, ny, 3, 3)) {
      app.movingId = target.id;
      const pos = app.renderer.worldToScreen(nx + 1.5, ny + 1.5, 0);
      moved = { nx, ny, sx: pos.x, sy: pos.y };
    }
  }
  return { before, moved, prepMs: +(performance.now() - t0).toFixed(2) };
});

if (moveCheck.moved) {
  await page.mouse.click(Math.round(moveCheck.moved.sx), Math.round(moveCheck.moved.sy));
  await page.waitForTimeout(400);
}
const afterMove = await page.evaluate(() => {
  const app = window.__gtidle;
  const target = app.gtScene.state.machines.find(m => m.type === 'mvKanthalBlastFurnace');
  return { x: target.x, y: target.y, totalWireLen: app.gtScene.stats.totalWireLen, movingId: app.movingId };
});

// 6. 洁净室 + EBF 近景特写（1x）
await page.evaluate(() => {
  const app = window.__gtidle;
  app.loadGtIdleSave(app.gtScene.raw, 'garden1', 'topology');
  const cleanroom = app.gtScene.state.machines.find(m => m.type === 'cleanroom');
  const ebf = app.gtScene.state.machines.find(m => m.type === 'mvKanthalBlastFurnace');
  const anchor = ebf || cleanroom;
  if (anchor) {
    app.selected = anchor.id;
    app.renderer.center = [anchor.x + 2, anchor.y + 2];
    app.renderer.zoom = 1;
    app.renderer.updateCamera();
    app.refreshUI(true);
    app.needsRebuild = true;
  }
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'docs/assets/gtidle-garden1-closeup.png' });

console.log(JSON.stringify({ errors, report, moveCheck: { before: moveCheck.before, target: moveCheck.moved ? { nx: moveCheck.moved.nx, ny: moveCheck.moved.ny } : null, after: afterMove } }, null, 2));
await browser.close();
