import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:4173/';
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
await page.evaluate(async () => {
  localStorage.clear();
  indexedDB.deleteDatabase('gtidle3d');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('#boot.hidden', { timeout: 10000 });
await page.waitForTimeout(800);

const summary = await page.evaluate(() => {
  const app = window.__gtidle;
  const g = app.game;
  const st = g.state;

  const place = (type, x, y, rot = 0) => {
    st.inventory[type] = (st.inventory[type] ?? 0) + 1;
    const r = g.deploy(type, x, y, rot);
    if (!r.ok) throw new Error(type + '@' + x + ',' + y + ': ' + r.msg);
    return st.machines[st.machines.length - 1];
  };
  const link = (a, b, mat, lvl = 0) => {
    st.inventory[mat] = (st.inventory[mat] ?? 0) + 1;
    const r = g.connect(a, b, mat, lvl);
    if (!r.ok) throw new Error('link ' + mat + ': ' + r.msg);
  };
  const vein = (type, item, n) => {
    const id = 'vx' + st.nextId++;
    st.veins.push({ id, type, item, total: n, remaining: n, infinite: false, region: 'surface', discoveredAt: 0 });
    return id;
  };

  st.chunks.push('1,0', '0,1', '1,1');

  const vIron = vein('iron', 'iron_ore', 80000);
  const vCopper = vein('copper', 'copper_ore', 80000);
  const vTin = vein('tin', 'tin_ore', 40000);
  const vCoal = vein('coal', 'coal_ore', 160000);
  const vRed = vein('redstone', 'redstone_ore', 40000);
  const vSand = vein('sand', 'sand', 40000);
  const vRubber = vein('rubber', 'resin', 40000);

  // 采矿与提取
  const veins = [vIron, vCopper, vTin, vCoal, vRed, vSand];
  for (let i = 0; i < veins.length; i++) {
    const m = place('miner', 1 + i, 1, 0);
    g.bindVein(m.id, veins[i]);
    link(m.id, 'm0', 'item_pipe');
  }
  const rubber = place('rubber_extractor', 7, 1, 0);
  g.bindVein(rubber.id, vRubber);
  link(rubber.id, 'm0', 'item_pipe');

  // 水泵 + 燃煤锅炉 + LV 蒸汽涡轮 + 电池缓冲
  const pump = place('water_pump', 1, 3, 0);
  const b1 = place('steam_boiler', 3, 3, 0);
  const b2 = place('steam_boiler', 5, 3, 0);
  const b3 = place('steam_boiler', 7, 3, 0);
  const b4 = place('steam_boiler', 9, 3, 0);
  for (const b of [b1, b2, b3, b4]) {
    link(pump.id, b.id, 'steam_pipe');
    link(b.id, 'm0', 'item_pipe');
  }
  const b5 = place('steam_boiler', 11, 1, 0);
  link(pump.id, b5.id, 'steam_pipe');
  link(b5.id, 'm0', 'item_pipe');
  const t1 = place('steam_turbine', 11, 3, 0);
  const t2 = place('steam_turbine', 12, 3, 0);
  const t3 = place('steam_turbine', 13, 3, 0);
  const t4 = place('steam_turbine', 14, 3, 0);
  const t5 = place('steam_turbine', 11, 5, 0);
  const t6 = place('steam_turbine', 12, 5, 0);
  link(b1.id, t1.id, 'steam_pipe');
  link(b1.id, t2.id, 'steam_pipe');
  link(b2.id, t3.id, 'steam_pipe');
  link(b2.id, t4.id, 'steam_pipe');
  link(b5.id, t5.id, 'steam_pipe');
  link(b5.id, t6.id, 'steam_pipe');
  const bat = place('battery_buffer', 14, 5, 0);
  for (const t of [t1, t2, t3, t4, t5, t6]) link(t.id, bat.id, 'tin_cable_4x');

  // 蒸汽加工
  const steamSpecs = [
    ['steam_furnace', 'furnace.iron_ore'],
    ['steam_furnace', 'furnace.copper_ore'],
    ['steam_furnace', 'furnace.sand'],
    ['steam_macerator', 'macerator.coal'],
    ['steam_macerator', 'macerator.redstone'],
    ['steam_compressor', 'compressor.rubber'],
    ['steam_alloy_furnace', 'alloy.red_alloy'],
  ];
  for (let i = 0; i < steamSpecs.length; i++) {
    const [type, recipe] = steamSpecs[i];
    const m = place(type, 1 + i, 5, 0);
    g.setRecipe(m.id, recipe);
    link(i < 4 ? b3.id : b4.id, m.id, 'steam_pipe');
    link(m.id, 'm0', 'item_pipe');
  }

  // 焦炉 (3x3x3) + 砖高炉 (3x3x4)
  const coke = place('coke_oven', 1, 9, 0);
  link(coke.id, 'm0', 'item_pipe');
  const blast = place('brick_blast_furnace', 5, 9, 0);
  g.setRecipe(blast.id, 'blast.steel_coke');
  link(blast.id, 'm0', 'item_pipe');

  // LV 加工 + 储物箱
  const chest = place('chest', 9, 9, 0);
  link(chest.id, 'm0', 'item_pipe');
  const lvSpecs = [
    ['lv_bender', 'bender.copper'],
    ['lv_wiremill', 'wiremill.copper'],
    ['lv_wiremill', 'wiremill.iron'],
    ['lv_wiremill', 'wiremill.red'],
    ['lv_assembler', 'assembler.resistor'],
    ['lv_assembler', 'assembler.vacuum_tube'],
    ['lv_assembler', 'assembler.circuit_board'],
    ['lv_assembler', 'assembler.basic_circuit'],
  ];
  const lvMachines = [];
  for (let i = 0; i < lvSpecs.length; i++) {
    const [type, recipe] = lvSpecs[i];
    const x = 9 + (i % 4), y = 11 + Math.floor(i / 4) * 2;
    const m = place(type, x, y, i % 2 === 0 ? 0 : 1);
    g.setRecipe(m.id, recipe);
    link(m.id, 'm0', 'item_pipe');
    link([t1, t2, t3, t4, t5, t6][i % 6].id, m.id, 'tin_cable_4x');
    lvMachines.push(m);
  }
  // 夹层管线示例
  link(b3.id, steamSpecs.length ? st.machines.find(m => m.type === 'steam_compressor').id : b4.id, 'steam_pipe', -1);

  // 跑 15 分钟让机器进入稳定 ACTIVE 状态（焦炉、高炉、蒸汽锅炉、LV 组装机都在运行）
  for (let i = 0; i < 20 * 60 * 15; i++) g.tick(1);

  const asm = lvMachines[lvMachines.length - 1];
  app.selected = asm.id;
  app.renderer.center = [7.5, 7.5];
  app.renderer.zoom = 1;
  app.renderer.updateCamera();
  app.refreshUI(true);
  app.needsRebuild = true;

  return {
    machines: st.machines.length,
    wires: st.wires.length,
    running: st.machines.filter(m => m.status === 'running').length,
    produced: {
      coal_coke: st.stats.produced.coal_coke ?? 0,
      steel_ingot: st.stats.produced.steel_ingot ?? 0,
      resistor: st.stats.produced.resistor ?? 0,
      vacuum_tube: st.stats.produced.vacuum_tube ?? 0,
      circuit_board: st.stats.produced.circuit_board ?? 0,
      basic_circuit: st.stats.produced.basic_circuit ?? 0,
    },
    power: { gen: Math.round(g.power.generated), dem: Math.round(g.power.demand), loss: Math.round(g.power.loss) },
  };
});

await page.waitForTimeout(900);
await page.screenshot({ path: 'docs/assets/factory.png' });

// 检查器里悬停连线 + 验证下拉框不被 110ms 刷新关掉
const wireRows = await page.locator('.wire-row').count();
const hasDelBtn = await page.locator('.wire-row [data-del]').count();
await page.locator('#recipe-select').focus();
await page.waitForTimeout(400);
const stillFocused = await page.evaluate(() => document.activeElement?.id === 'recipe-select');

// 0.5x 全景
await page.evaluate(() => {
  const app = window.__gtidle;
  app.renderer.center = [9, 8];
  app.renderer.zoom = 0.5;
  app.renderer.updateCamera();
  app.needsRebuild = true;
});
await page.waitForTimeout(600);
await page.screenshot({ path: 'docs/assets/overview.png' });

// 配方图鉴截图（检查多方块图标和 GT 形状图标）
await page.click('[data-open="recipes"]');
await page.waitForTimeout(500);
await page.screenshot({ path: 'docs/assets/recipes.png' });
await page.click('.modal-close');

console.log(JSON.stringify({ errors, summary, wireRows, hasDelBtn, stillFocused }, null, 2));
await browser.close();