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
  if (!r.ok) throw new Error(`link ${a}->${b}: ${r.msg}`);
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

/** 搭一条对齐 GTNH 真实电路链（电阻 + 真空管 + 电路板 + 红合金线 → 基础电子电路）的完整产线 */
function buildLine(g: Game): void {
  // 扩到 2×2 区块，避免单块拥挤并验证跨区连线
  g.state.chunks.push('1,0', '0,1', '1,1');

  const vIron = addVein(g, 'iron', 'iron_ore', 80000);
  const vCopper = addVein(g, 'copper', 'copper_ore', 80000);
  const vTin = addVein(g, 'tin', 'tin_ore', 40000);
  const vCoal = addVein(g, 'coal', 'coal_ore', 160000);
  const vRed = addVein(g, 'redstone', 'redstone_ore', 40000);
  const vSand = addVein(g, 'sand', 'sand', 40000);
  const vRubber = addVein(g, 'rubber', 'resin', 40000);

  // ── 采矿 ──
  const veins = [vIron, vCopper, vTin, vCoal, vCoal, vRed, vSand];
  for (let i = 0; i < veins.length; i++) {
    const m = place(g, 'miner', 1 + i, 1);
    g.bindVein(m.id, veins[i]);
    link(g, m.id, 'm0', 'item_pipe');
  }
  const rubber = place(g, 'rubber_extractor', 9, 1);
  g.bindVein(rubber.id, vRubber);
  link(g, rubber.id, 'm0', 'item_pipe');

  // ── 蒸汽与发电：6 台锅炉给 8 台 LV 蒸汽涡轮（256 EU/t），另 3 台锅炉给蒸汽加工线 ──
  const pump = place(g, 'water_pump', 1, 3);
  const pump2 = place(g, 'water_pump', 2, 3);
  const genBoilers: Machine[] = [];
  for (let i = 0; i < 6; i++) {
    const b = place(g, 'steam_boiler', 4 + i, 3);
    link(g, pump.id, b.id, 'steam_pipe');
    link(g, b.id, 'm0', 'item_pipe');
    genBoilers.push(b);
  }
  const procBoilers: Machine[] = [];
  for (let i = 0; i < 3; i++) {
    const b = place(g, 'steam_boiler', 11 + i, 3);
    link(g, pump2.id, b.id, 'steam_pipe');
    link(g, b.id, 'm0', 'item_pipe');
    procBoilers.push(b);
  }
  const turbines: Machine[] = [];
  for (let i = 0; i < 8; i++) {
    const t = place(g, 'steam_turbine', 17 + i, 3);
    link(g, genBoilers[i % genBoilers.length].id, t.id, 'steam_pipe');
    turbines.push(t);
  }
  // 涡轮并联成主母线 + 电池缓冲
  const battery = place(g, 'battery_buffer', 17, 5);
  for (const t of turbines) link(g, t.id, battery.id, 'tin_cable_4x');

  // ── 蒸汽加工（4 台铜炉满足青铜/红合金/铜板/铜线四路需求）──
  const steamSpecs: [string, string][] = [
    ['steam_furnace', 'furnace.iron_ore'],
    ['steam_furnace', 'furnace.iron_ore'],
    ['steam_furnace', 'furnace.copper_ore'],
    ['steam_furnace', 'furnace.copper_ore'],
    ['steam_furnace', 'furnace.copper_ore'],
    ['steam_furnace', 'furnace.copper_ore'],
    ['steam_furnace', 'furnace.tin_ore'],
    ['steam_furnace', 'furnace.sand'],
    ['steam_macerator', 'macerator.coal'],
    ['steam_macerator', 'macerator.redstone'],
    ['steam_compressor', 'compressor.rubber'],
    ['steam_alloy_furnace', 'alloy.bronze'],
    ['steam_alloy_furnace', 'alloy.red_alloy'],
  ];
  for (let i = 0; i < steamSpecs.length; i++) {
    const [type, recipe] = steamSpecs[i];
    const m = place(g, type, 1 + i, 5);
    g.setRecipe(m.id, recipe);
    link(g, procBoilers[i % procBoilers.length].id, m.id, 'steam_pipe');
    link(g, m.id, 'm0', 'item_pipe');
  }

  // ── 焦炉 + 砖高炉 ──
  const coke = place(g, 'coke_oven', 1, 9);
  link(g, coke.id, 'm0', 'item_pipe');
  const blast = place(g, 'brick_blast_furnace', 5, 9);
  g.setRecipe(blast.id, 'blast.steel_coke');
  link(g, blast.id, 'm0', 'item_pipe');

  // ── LV 加工线：卷板机 + 线材轧机×3 + 组装机×4 ──
  const lvSpecs: [string, string][] = [
    ['lv_bender', 'bender.copper'],
    ['lv_bender', 'bender.steel'],
    ['lv_wiremill', 'wiremill.copper'],
    ['lv_wiremill', 'wiremill.iron'],
    ['lv_wiremill', 'wiremill.red'],
    ['lv_assembler', 'assembler.resistor'],
    ['lv_assembler', 'assembler.vacuum_tube'],
    ['lv_assembler', 'assembler.circuit_board'],
    ['lv_assembler', 'assembler.basic_circuit'],
  ];
  for (let i = 0; i < lvSpecs.length; i++) {
    const [type, recipe] = lvSpecs[i];
    const m = place(g, type, 17 + i, 7);
    g.setRecipe(m.id, recipe);
    link(g, m.id, 'm0', 'item_pipe');
    // 分配到不同涡轮上，每根 4x 电缆负载远低于 4A (128 EU/t)
    link(g, turbines[i % turbines.length].id, m.id, 'tin_cable_4x');
  }
}

describe('完整产线：从矿石到基础电子电路（GTNH 配方链）', () => {
  it('28 分钟内自动产出焦炭、钢、电阻/真空管/电路板与基础电子电路', () => {
    const g = new Game();
    buildLine(g);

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

    const perMin = (produced['basic_circuit'] ?? 0) / 28;
    expect(perMin).toBeGreaterThan(1);
  }, 300000);

  it('电力稳定：不跳闸、发电覆盖需求与损耗', () => {
    const g = new Game();
    buildLine(g);
    run(g, 20 * 60 * 10);
    const tripped = g.state.wires.filter(w => w.tripped);
    expect(tripped.length).toBe(0);
    expect(g.power.generated).toBeGreaterThan(g.power.demand);
  }, 300000);

  it('存档往返后仍能继续生产', () => {
    const g = new Game();
    buildLine(g);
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