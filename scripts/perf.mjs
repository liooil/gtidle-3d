import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.evaluate(async () => { localStorage.clear(); indexedDB.deleteDatabase('gtidle3d'); });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);

const setup = await page.evaluate(() => {
  const app = window.__gtidle;
  const g = app.game;
  const st = g.state;
  st.chunks.push('1,0', '0,1', '1,1');
  for (const id of ['stone_furnace', 'steam_furnace', 'steam_macerator', 'steam_compressor', 'steam_alloy_furnace', 'lv_bender', 'lv_wiremill', 'lv_assembler', 'chest', 'battery_buffer', 'steam_boiler', 'steam_turbine', 'water_pump']) {
    st.inventory[id] = 40;
  }
  st.inventory['item_pipe'] = 400;
  st.inventory['steam_pipe'] = 400;
  st.inventory['tin_cable_4x'] = 400;
  const types = ['stone_furnace', 'steam_furnace', 'steam_macerator', 'steam_compressor', 'steam_alloy_furnace', 'lv_bender', 'lv_wiremill', 'lv_assembler', 'chest', 'battery_buffer', 'steam_boiler', 'steam_turbine', 'water_pump'];
  let placed = 0;
  for (let y = 0; y < 32 && placed < 200; y++) {
    for (let x = 0; x < 32 && placed < 200; x++) {
      if (x === 7 && y === 7) continue;
      const t = types[placed % types.length];
      if (g.deploy(t, x, y).ok) placed++;
    }
  }
  // 每台机器连一根线到中枢，模拟真实工厂的连线量
  let wired = 0;
  for (const m of st.machines) {
    if (m.type === 'hub') continue;
    if (wired >= 180) break;
    if (g.connect(m.id, 'm0', 'item_pipe').ok) wired++;
  }
  for (let i = 0; i < 200; i++) g.tick(1);
  app.renderer.center = [16, 16];
  app.renderer.zoom = 0.5;
  app.renderer.updateCamera();
  app.needsRebuild = true;
  return { machines: st.machines.length, wires: st.wires.length, quads: app.renderer.quadCount };
});
console.log('SETUP', JSON.stringify(setup));
await page.waitForTimeout(1200);

const perf = await page.evaluate(async () => {
  const app = window.__gtidle;
  let frames = 0;
  const t0 = performance.now();
  await new Promise(res => {
    const tick = () => { frames++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else res(); };
    requestAnimationFrame(tick);
  });
  const fps = Math.round((frames * 1000) / (performance.now() - t0));
  // 网格重建耗时
  const b0 = performance.now();
  for (let i = 0; i < 10; i++) app.renderer.build(app.game, new Set());
  const buildMs = (performance.now() - b0) / 10;
  // 模拟 tick 耗时
  const s0 = performance.now();
  for (let i = 0; i < 200; i++) app.game.tick(1);
  const tickMs = (performance.now() - s0) / 200;
  return { fps, buildMs: +buildMs.toFixed(2), tickMs: +tickMs.toFixed(3), quads: app.renderer.quadCount };
});
console.log('PERF', JSON.stringify(perf));
await page.screenshot({ path: 'perf.png' });
await browser.close();
