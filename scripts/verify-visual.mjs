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
await page.waitForTimeout(600);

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

  // 玩家自建多箱中枢：燃料箱(m0)、原料箱、金属箱、元件箱、成品电路箱
  const fuelChest = g.machine('m0');
  const rawChest = place('chest', 9, 7, 0);
  const ingotChest = place('chest', 11, 7, 0);
  const partChest = place('chest', 13, 9, 0);
  const outChest = place('chest', 15, 13, 0);

  // 给玩家一把青铜地质锤（验证勘探面板科技锁已解锁浅层）
  g.addItem('bronze_prospector', 1);

  // 采矿（2 台煤矿机保证 6 台锅炉+焦炉+全矿机燃料充裕）
  for (let k = 0; k < 2; k++) {
    const cm = place('miner', 1 + k, 1, 0);
    g.bindVein(cm.id, vCoal);
    link(fuelChest.id, cm.id, 'item_pipe');
    link(cm.id, fuelChest.id, 'item_pipe');
  }

  const oreVeins = [vIron, vCopper, vTin, vRed, vSand];
  for (let i = 0; i < oreVeins.length; i++) {
    const m = place('miner', 3 + i, 1, 0);
    g.bindVein(m.id, oreVeins[i]);
    link(fuelChest.id, m.id, 'item_pipe');
    link(m.id, rawChest.id, 'item_pipe');
  }
  const rubber = place('rubber_extractor', 8, 1, 0);
  g.bindVein(rubber.id, vRubber);
  link(rubber.id, rawChest.id, 'item_pipe');

  // 水泵×2 + 锅炉×6 + LV 蒸汽涡轮×6（192 EU/t）+ 电池缓冲
  const pump1 = place('water_pump', 1, 3, 0);
  const pump2 = place('water_pump', 2, 3, 0);
  const boilers = [];
  for (let i = 0; i < 6; i++) {
    const b = place('steam_boiler', 3 + i, 3, 0);
    link(i < 3 ? pump1.id : pump2.id, b.id, 'steam_pipe');
    link(fuelChest.id, b.id, 'item_pipe');
    boilers.push(b);
  }
  const turbines = [];
  for (let i = 0; i < 6; i++) {
    const t = place('steam_turbine', 10 + i, 3, 0);
    link(boilers[i % 4].id, t.id, 'steam_pipe');
    turbines.push(t);
  }
  const bat = place('battery_buffer', 15, 5, 0);
  for (const t of turbines) link(t.id, bat.id, 'tin_cable_4x');

  // 蒸汽加工
  const steamSpecs = [
    ['steam_furnace', 'furnace.iron_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.sand', rawChest],
    ['steam_macerator', 'macerator.coal', fuelChest],
    ['steam_macerator', 'macerator.redstone', rawChest],
    ['steam_compressor', 'compressor.rubber', rawChest],
  ];
  for (let i = 0; i < steamSpecs.length; i++) {
    const [type, recipe, srcBox] = steamSpecs[i];
    const m = place(type, 1 + i, 5, 0);
    g.setRecipe(m.id, recipe);
    link(boilers[4 + (i % 2)].id, m.id, 'steam_pipe');
    link(srcBox.id, m.id, 'item_pipe');
    link(m.id, ingotChest.id, 'item_pipe');
  }
  const alloyRed = place('steam_alloy_furnace', 8, 5, 0);
  g.setRecipe(alloyRed.id, 'alloy.red_alloy');
  link(boilers[5].id, alloyRed.id, 'steam_pipe');
  link(ingotChest.id, alloyRed.id, 'item_pipe');
  link(alloyRed.id, ingotChest.id, 'item_pipe');

  // 焦炉 + 砖高炉
  const coke = place('coke_oven', 1, 9, 0);
  link(fuelChest.id, coke.id, 'item_pipe');
  link(coke.id, fuelChest.id, 'item_pipe');
  const blast = place('brick_blast_furnace', 5, 9, 0);
  g.setRecipe(blast.id, 'blast.steel_coke');
  link(ingotChest.id, blast.id, 'item_pipe');
  link(fuelChest.id, blast.id, 'item_pipe');
  link(blast.id, ingotChest.id, 'item_pipe');

  // LV 加工线
  const lvParts = [
    ['lv_bender', 'bender.copper'],
    ['lv_wiremill', 'wiremill.copper'],
    ['lv_wiremill', 'wiremill.iron'],
    ['lv_wiremill', 'wiremill.red'],
  ];
  for (let i = 0; i < lvParts.length; i++) {
    const [type, recipe] = lvParts[i];
    const m = place(type, 10 + i, 11, 0);
    g.setRecipe(m.id, recipe);
    link(ingotChest.id, m.id, 'item_pipe');
    link(m.id, partChest.id, 'item_pipe');
    link(turbines[i].id, m.id, 'tin_cable_4x');
  }
  const lvAsm = [
    ['lv_assembler', 'assembler.resistor'],
    ['lv_assembler', 'assembler.vacuum_tube'],
    ['lv_assembler', 'assembler.circuit_board'],
  ];
  for (let i = 0; i < lvAsm.length; i++) {
    const [type, recipe] = lvAsm[i];
    const m = place(type, 10 + i, 13, 0);
    g.setRecipe(m.id, recipe);
    link(ingotChest.id, m.id, 'item_pipe');
    link(partChest.id, m.id, 'item_pipe');
    link(m.id, partChest.id, 'item_pipe');
    link(turbines[3 + i].id, m.id, 'tin_cable_4x');
  }
  const finalAsm = place('lv_assembler', 13, 13, 0);
  g.setRecipe(finalAsm.id, 'assembler.basic_circuit');
  link(partChest.id, finalAsm.id, 'item_pipe');
  link(finalAsm.id, outChest.id, 'item_pipe');
  link(turbines[5].id, finalAsm.id, 'tin_cable_4x');

  // 跑 12 分钟游戏时间（240mB/t 锅炉足额供应涡轮，电路持续流入成品箱）
  for (let i = 0; i < 20 * 60 * 12; i++) g.tick(1);

  app.selected = outChest.id;
  app.renderer.center = [8, 7.5];
  app.renderer.zoom = 1;
  app.renderer.updateCamera();
  app.refreshUI(true);
  app.needsRebuild = true;

  return {
    machines: st.machines.length,
    chests: st.machines.filter(m => m.type === 'chest').length,
    wires: st.wires.length,
    running: st.machines.filter(m => m.status === 'running').length,
    circuitsInOutChest: outChest.outBuf['basic_circuit'] ?? 0,
    totalCircuits: g.count('basic_circuit'),
    shallowUnlocked: g.isRegionUnlocked('shallow'),
    wetlandUnlocked: g.isRegionUnlocked('wetland'),
    power: { gen: Math.round(g.power.generated), dem: Math.round(g.power.demand), loss: Math.round(g.power.loss) },
  };
});

await page.waitForTimeout(800);
await page.screenshot({ path: 'docs/assets/factory.png' });

// 电力 Overlay 截图
await page.click('[data-ov="power"]');
await page.waitForTimeout(450);
await page.screenshot({ path: 'docs/assets/overlay-power.png' });
await page.click('[data-ov="normal"]');

// 选中组装机检查反转方向按钮
await page.evaluate(() => {
  const app = window.__gtidle;
  const asm = app.game.state.machines.find(m => m.recipe === 'assembler.basic_circuit');
  app.selected = asm.id;
  app.refreshUI(true);
});
await page.waitForTimeout(300);
const revBtns = await page.locator('.wire-row [data-rev]').count();

// 库存总览弹窗截图
await page.click('[data-open="stock"]');
await page.waitForTimeout(450);
await page.screenshot({ path: 'docs/assets/stock.png' });
await page.click('.modal-close');

// 勘探弹窗截图（验证科技锁 UI）
await page.click('[data-open="prospect"]');
await page.waitForTimeout(450);
await page.screenshot({ path: 'docs/assets/prospect.png' });
await page.click('.modal-close');

// 配方弹窗截图
await page.click('[data-open="recipes"]');
await page.waitForTimeout(450);
await page.screenshot({ path: 'docs/assets/recipes.png' });
await page.click('.modal-close');

console.log(JSON.stringify({ errors, summary, revBtns }, null, 2));
await browser.close();