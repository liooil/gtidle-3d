import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.evaluate(() => indexedDB.deleteDatabase('gtidle3d'));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

const built = await page.evaluate(() => {
  const app = window.__gtidle;
  const g = app.game;
  const st = g.state;

  const place = (type, x, y) => {
    st.inventory[type] = (st.inventory[type] ?? 0) + 1;
    const r = g.deploy(type, x, y);
    if (!r.ok) throw new Error(type + '@' + x + ',' + y + ': ' + r.msg);
    return st.machines[st.machines.length - 1];
  };
  const link = (a, b, mat) => {
    st.inventory[mat] = (st.inventory[mat] ?? 0) + 1;
    const r = g.connect(a, b, mat);
    if (!r.ok) throw new Error('link: ' + r.msg);
  };
  const vein = (type, item, n) => {
    const id = 'vx' + st.nextId++;
    st.veins.push({ id, type, item, total: n, remaining: n, infinite: false, region: 'surface', discoveredAt: 0 });
    return id;
  };

  // 三个区块
  st.chunks.push('1,0', '1,1');

  const vIron = vein('iron', 'iron_ore', 90000);
  const vCopper = vein('copper', 'copper_ore', 90000);
  const vTin = vein('tin', 'tin_ore', 40000);
  const vCoal = vein('coal', 'coal_ore', 200000);
  const vRed = vein('redstone', 'redstone_ore', 40000);
  const vRubber = vein('rubber', 'resin', 40000);
  const vStone = st.veins.find(v => v.infinite).id;

  let x = 1;
  for (const v of [vIron, vCopper, vTin, vCoal, vRed, vStone]) {
    const m = place('miner', x, 1);
    g.bindVein(m.id, v);
    link(m.id, 'm0', 'item_pipe');
    x++;
  }
  const rubber = place('rubber_extractor', x, 1);
  g.bindVein(rubber.id, vRubber);
  link(rubber.id, 'm0', 'item_pipe');

  const pump = place('water_pump', 1, 3);
  const boilers = [place('steam_boiler', 3, 3), place('steam_boiler', 5, 3), place('steam_boiler', 7, 3)];
  for (const b of boilers) { link(pump.id, b.id, 'steam_pipe'); link(b.id, 'm0', 'item_pipe'); }
  const t1 = place('steam_turbine', 11, 3);
  const t2 = place('steam_turbine', 13, 3);
  link(boilers[0].id, t1.id, 'steam_pipe');
  link(boilers[1].id, t2.id, 'steam_pipe');
  link(boilers[0].id, t2.id, 'steam_pipe');

  const steam = [];
  for (const [k, recipe] of [['steam_furnace', 'furnace.iron_ore'], ['steam_furnace', 'furnace.copper_ore'], ['steam_furnace', 'furnace.tin_ore']]) {
    const m = place(k, steam.length + 1, 5);
    g.setRecipe(m.id, recipe);
    steam.push(m);
  }
  const mac = place('steam_macerator', 5, 5);
  g.setRecipe(mac.id, 'macerator.redstone');
  const sc = place('steam_compressor', 7, 5);
  g.setRecipe(sc.id, 'compressor.rubber');
  const sa = place('steam_alloy_furnace', 9, 5);
  g.setRecipe(sa.id, 'alloy.bronze');
  steam.push(mac, sc, sa);
  for (const m of steam) { link(boilers[0].id, m.id, 'steam_pipe'); link(m.id, 'm0', 'item_pipe'); }

  const blast = place('brick_blast_furnace', 1, 7);
  link(blast.id, 'm0', 'item_pipe');

  const bender = place('lv_bender', 5, 11);
  const wiremill = place('lv_wiremill', 7, 11);
  const asm = place('lv_assembler', 9, 11);
  const asm2 = place('lv_assembler', 11, 11);
  const bat = place('battery_buffer', 13, 11);
  for (const m of [bender, wiremill, asm, asm2, bat]) link(t1.id, m.id, 'tin_cable_4x');
  link(t2.id, asm2.id, 'tin_cable_4x');
  link(t2.id, bat.id, 'tin_cable_4x');
  for (const m of [bender, wiremill, asm, asm2]) link(m.id, 'm0', 'item_pipe');
  g.setRecipe(bender.id, 'bender.steel');
  g.setRecipe(asm.id, 'assembler.insulated_wire');
  g.setRecipe(asm2.id, 'assembler.basic_circuit');

  // 夹层示例：锅炉 → 三台炉子走地下
  st.inventory['steam_pipe'] = 40;
  for (const m of steam.slice(0, 3)) g.connect(boilers[2].id, m.id, 'steam_pipe', -1);
  g.invalidate();

  // 跑 40 分钟游戏时间
  for (let i = 0; i < 20 * 60 * 40; i++) g.tick(1);

  app.renderer.center = [8, 7];
  app.renderer.zoom = 0.5;
  app.renderer.updateCamera();
  app.needsRebuild = true;
  return {
    machines: st.machines.length,
    wires: st.wires.length,
    produced: st.stats.produced,
    power: { gen: Math.round(g.power.generated), dem: Math.round(g.power.demand), loss: Math.round(g.power.loss) },
    questsDone: Object.entries(st.quests).filter(([, v]) => v > 0).length,
  };
});
console.log('BUILT', JSON.stringify(built, null, 1));

await page.waitForTimeout(1500);
await page.screenshot({ path: 'show-overview.png' });

// 选中组装机看检查器
await page.evaluate(() => {
  const app = window.__gtidle;
  const asm = app.game.state.machines.find(m => m.type === 'lv_assembler');
  app.selected = asm.id;
  app.refreshUI(true);
  app.renderer.center = [asm.x + 0.5, asm.y + 0.5];
  app.renderer.zoom = 1;
  app.renderer.updateCamera();
  app.needsRebuild = true;
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'show-inspector.png' });

// 夹层视图
await page.evaluate(() => {
  const app = window.__gtidle;
  app.mezzanine = true;
  app.renderer.mezzanine = true;
  app.renderer.zoom = 0.5;
  app.renderer.center = [8, 7];
  app.renderer.updateCamera();
  app.needsRebuild = true;
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'show-mezzanine.png' });

await page.evaluate(() => { const app = window.__gtidle; app.mezzanine = false; app.renderer.mezzanine = false; app.needsRebuild = true; });

// FPS 采样
const fps = await page.evaluate(async () => {
  let frames = 0;
  const t0 = performance.now();
  await new Promise(res => {
    const tick = () => { frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(); };
    requestAnimationFrame(tick);
  });
  return Math.round((frames * 1000) / (performance.now() - t0));
});

// 各弹窗
await page.click('[data-open="recipes"]');
await page.waitForTimeout(600);
await page.screenshot({ path: 'show-recipes.png' });
await page.click('.modal-close');

await page.click('[data-open="quests"]');
await page.waitForTimeout(600);
await page.screenshot({ path: 'show-quests.png' });
await page.click('.modal-close');

await page.click('[data-open="prospect"]');
await page.waitForTimeout(600);
await page.screenshot({ path: 'show-prospect.png' });
await page.click('.modal-close');

console.log('FPS', fps);
console.log('ERRORS', JSON.stringify(errors));
await browser.close();