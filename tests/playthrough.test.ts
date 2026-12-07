import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import type { Machine } from '../src/sim/state';

function place(g: Game, type: string, x: number, y: number): Machine {
  g.state.inventory[type] = (g.state.inventory[type] ?? 0) + 1;
  const r = g.deploy(type, x, y);
  if (!r.ok) throw new Error(`place ${type} @${x},${y}: ${r.msg}`);
  return g.state.machines[g.state.machines.length - 1];
}

function link(g: Game, a: string, b: string, mat: string): void {
  g.state.inventory[mat] = (g.state.inventory[mat] ?? 0) + 1;
  const r = g.connect(a, b, mat);
  if (!r.ok) throw new Error(`link ${a}->${b} (${mat}): ${r.msg}`);
}

function addVein(g: Game, type: string, item: string, reserve: number): string {
  const id = `vx${g.state.nextId++}`;
  g.state.veins.push({
    id, type: type as never, item, total: reserve, remaining: reserve,
    infinite: false, region: 'surface', discoveredAt: 0,
  });
  return id;
}

function run(g: Game, ticks: number): void {
  for (let i = 0; i < ticks; i++) g.tick(1);
}

/**
 * 无中心 Hub 的真实多箱产线：
 * 煤矿箱(煤/焦炭) + 原料箱(矿/砂/树脂) → 蒸汽熔炼/研磨/压缩 → 金属与元件箱 → LV 卷板/线材/组装 → 成品电路箱
 */
function buildChestLine(g: Game): { outChest: Machine } {
  g.state.chunks.push('1,0', '0,1', '1,1');

  const vIron = addVein(g, 'iron', 'iron_ore', 80000);
  const vCopper = addVein(g, 'copper', 'copper_ore', 80000);
  const vTin = addVein(g, 'tin', 'tin_ore', 40000);
  const vCoal = addVein(g, 'coal', 'coal_ore', 160000);
  const vRed = addVein(g, 'redstone', 'redstone_ore', 40000);
  const vSand = addVein(g, 'sand', 'sand', 40000);
  const vRubber = addVein(g, 'rubber', 'resin', 40000);

  // ── 4 个玩家自建的储物箱中枢：燃料箱(m0)、原料箱、金属中间箱、成品电路箱 ──
  const fuelChest = g.machine('m0')!; // (7,7) 自带初始箱，含 16 煤启动
  const rawChest = place(g, 'chest', 10, 7);
  const ingotChest = place(g, 'chest', 14, 7);
  const partChest = place(g, 'chest', 18, 9);
  const outChest = place(g, 'chest', 26, 9);

  // ── 采矿：燃料箱统一供煤，煤矿机回燃料箱，其余回原料箱 ──
  const coalMiners = [place(g, 'miner', 1, 1), place(g, 'miner', 2, 1)];
  for (const cm of coalMiners) {
    g.bindVein(cm.id, vCoal);
    link(g, fuelChest.id, cm.id, 'item_pipe');
    link(g, cm.id, fuelChest.id, 'item_pipe');
  }
  const oreVeins = [vIron, vCopper, vTin, vRed, vSand];
  for (let i = 0; i < oreVeins.length; i++) {
    const m = place(g, 'miner', 3 + i, 1);
    g.bindVein(m.id, oreVeins[i]);
    link(g, fuelChest.id, m.id, 'item_pipe');
    link(g, m.id, rawChest.id, 'item_pipe');
  }
  const rubber = place(g, 'rubber_extractor', 9, 1);
  g.bindVein(rubber.id, vRubber);
  link(g, rubber.id, rawChest.id, 'item_pipe');

  // ── 蒸汽与 LV 发电 ──
  const pump1 = place(g, 'water_pump', 1, 3);
  const pump2 = place(g, 'water_pump', 2, 3);
  const genBoilers: Machine[] = [];
  for (let i = 0; i < 6; i++) {
    const b = place(g, 'steam_boiler', 4 + i, 3);
    link(g, pump1.id, b.id, 'steam_pipe');
    link(g, fuelChest.id, b.id, 'item_pipe');
    genBoilers.push(b);
  }
  const procBoilers: Machine[] = [];
  for (let i = 0; i < 3; i++) {
    const b = place(g, 'steam_boiler', 11 + i, 3);
    link(g, pump2.id, b.id, 'steam_pipe');
    link(g, fuelChest.id, b.id, 'item_pipe');
    procBoilers.push(b);
  }
  const turbines: Machine[] = [];
  for (let i = 0; i < 8; i++) {
    const t = place(g, 'steam_turbine', 17 + i, 3);
    link(g, genBoilers[i % genBoilers.length].id, t.id, 'steam_pipe');
    turbines.push(t);
  }
  const battery = place(g, 'battery_buffer', 17, 5);
  for (const t of turbines) link(g, t.id, battery.id, 'tin_cable_4x');

  // ── 蒸汽加工：原料箱 → 熔炼/研磨/压缩 → 金属中间箱 ──
  const stage1: [string, string, Machine][] = [
    ['steam_furnace', 'furnace.iron_ore', rawChest],
    ['steam_furnace', 'furnace.iron_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.copper_ore', rawChest],
    ['steam_furnace', 'furnace.tin_ore', rawChest],
    ['steam_furnace', 'furnace.sand', rawChest],
    ['steam_macerator', 'macerator.coal', fuelChest],
    ['steam_macerator', 'macerator.redstone', rawChest],
    ['steam_compressor', 'compressor.rubber', rawChest],
  ];
  for (let i = 0; i < stage1.length; i++) {
    const [type, recipe, srcBox] = stage1[i];
    const m = place(g, type, 1 + i, 5);
    g.setRecipe(m.id, recipe);
    link(g, procBoilers[i % procBoilers.length].id, m.id, 'steam_pipe');
    link(g, srcBox.id, m.id, 'item_pipe');
    link(g, m.id, ingotChest.id, 'item_pipe');
  }
  // 合金炉吃金属中间箱（铜+锡 / 铜+红石粉），产青铜与红合金回金属中间箱
  const alloyBronze = place(g, 'steam_alloy_furnace', 13, 5);
  const alloyRed = place(g, 'steam_alloy_furnace', 14, 5);
  g.setRecipe(alloyBronze.id, 'alloy.bronze');
  g.setRecipe(alloyRed.id, 'alloy.red_alloy');
  for (const m of [alloyBronze, alloyRed]) {
    link(g, procBoilers[0].id, m.id, 'steam_pipe');
    link(g, ingotChest.id, m.id, 'item_pipe');
    link(g, m.id, ingotChest.id, 'item_pipe');
  }

  // ── 焦炉 + 砖高炉：煤箱 → 焦炉 → 燃料箱；金属箱+燃料箱 → 砖高炉 → 金属箱 ──
  const coke = place(g, 'coke_oven', 1, 9);
  link(g, fuelChest.id, coke.id, 'item_pipe');
  link(g, coke.id, fuelChest.id, 'item_pipe');

  const blast = place(g, 'brick_blast_furnace', 5, 9);
  g.setRecipe(blast.id, 'blast.steel_coke');
  link(g, ingotChest.id, blast.id, 'item_pipe');
  link(g, fuelChest.id, blast.id, 'item_pipe');
  link(g, blast.id, ingotChest.id, 'item_pipe');

  // ── LV 一级加工（金属箱 → 卷板/线材 → 元件箱）──
  const lvPartSpecs: [string, string][] = [
    ['lv_bender', 'bender.copper'],
    ['lv_bender', 'bender.steel'],
    ['lv_wiremill', 'wiremill.copper'],
    ['lv_wiremill', 'wiremill.iron'],
    ['lv_wiremill', 'wiremill.red'],
  ];
  for (let i = 0; i < lvPartSpecs.length; i++) {
    const [type, recipe] = lvPartSpecs[i];
    const m = place(g, type, 17 + i, 7);
    g.setRecipe(m.id, recipe);
    link(g, ingotChest.id, m.id, 'item_pipe');
    link(g, m.id, partChest.id, 'item_pipe');
    link(g, turbines[i % turbines.length].id, m.id, 'tin_cable_4x');
  }

  // ── LV 二级组装（金属箱+元件箱 → 电阻/真空管/电路板 → 元件箱 → 基础电子电路 → 成品箱）──
  const lvSubAsm: [string, string][] = [
    ['lv_assembler', 'assembler.resistor'],
    ['lv_assembler', 'assembler.vacuum_tube'],
    ['lv_assembler', 'assembler.circuit_board'],
  ];
  for (let i = 0; i < lvSubAsm.length; i++) {
    const [type, recipe] = lvSubAsm[i];
    const m = place(g, type, 22 + i, 7);
    g.setRecipe(m.id, recipe);
    link(g, ingotChest.id, m.id, 'item_pipe');
    link(g, partChest.id, m.id, 'item_pipe');
    link(g, m.id, partChest.id, 'item_pipe');
    link(g, turbines[(5 + i) % turbines.length].id, m.id, 'tin_cable_4x');
  }

  const finalAsm = place(g, 'lv_assembler', 25, 7);
  g.setRecipe(finalAsm.id, 'assembler.basic_circuit');
  link(g, partChest.id, finalAsm.id, 'item_pipe');
  link(g, finalAsm.id, outChest.id, 'item_pipe');
  link(g, turbines[7].id, finalAsm.id, 'tin_cable_4x');

  return { outChest };
}

describe('完整产线：无 Hub 多箱中枢 + GTNH 基础电路链', () => {
  it('28 分钟内自动产出焦炭、钢、元件并流入成品电路箱', () => {
    const g = new Game();
    const { outChest } = buildChestLine(g);

    run(g, 20 * 60 * 8);
    const warm = g.state.stats.produced;
    expect(warm['coal_coke'] ?? 0).toBeGreaterThan(0);
    expect(warm['bronze_ingot'] ?? 0).toBeGreaterThan(0);
    expect(warm['steel_ingot'] ?? 0).toBeGreaterThan(0);

    run(g, 20 * 60 * 20);
    const produced = g.state.stats.produced;
    expect(produced['resistor'] ?? 0).toBeGreaterThan(0);
    expect(produced['vacuum_tube'] ?? 0).toBeGreaterThan(0);
    expect(produced['circuit_board'] ?? 0).toBeGreaterThan(0);
    expect(produced['red_alloy_wire'] ?? 0).toBeGreaterThan(0);
    expect(produced['basic_circuit'] ?? 0).toBeGreaterThan(8);
    expect(outChest.outBuf['basic_circuit'] ?? 0).toBeGreaterThan(8);
    // 方案 A：全局计数能读到成品箱里的电路
    expect(g.count('basic_circuit')).toBeGreaterThan(8);

    const perMin = (produced['basic_circuit'] ?? 0) / 28;
    expect(perMin).toBeGreaterThan(1);
  }, 300000);

  it('电力稳定：不跳闸、发电覆盖需求与损耗', () => {
    const g = new Game();
    buildChestLine(g);
    run(g, 20 * 60 * 10);
    const tripped = g.state.wires.filter(w => w.tripped);
    expect(tripped.length).toBe(0);
    expect(g.power.generated).toBeGreaterThan(g.power.demand);
  }, 300000);

  it('存档往返后仍能继续生产', () => {
    const g = new Game();
    buildChestLine(g);
    run(g, 20 * 60 * 5);
    const json = g.serialize();
    const g2 = Game.deserialize(json);
    const before = g2.state.stats.produced['basic_circuit'] ?? 0;
    run(g2, 20 * 60 * 5);
    const after = g2.state.stats.produced['basic_circuit'] ?? 0;
    expect(after).toBeGreaterThan(before);
    expect(g2.state.machines.length).toBe(g.state.machines.length);
  }, 300000);
});
