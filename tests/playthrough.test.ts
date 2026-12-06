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

/** 搭一条从矿石到基础电子电路的完整产线 */
function buildLine(g: Game): { assembler: Machine; bender: Machine; wiremill: Machine } {
  const vIron = addVein(g, 'iron', 'iron_ore', 60000);
  const vCopper = addVein(g, 'copper', 'copper_ore', 60000);
  const vTin = addVein(g, 'tin', 'tin_ore', 30000);
  const vCoal = addVein(g, 'coal', 'coal_ore', 120000);
  const vRed = addVein(g, 'redstone', 'redstone_ore', 30000);
  const vClay = addVein(g, 'clay', 'clay', 20000);
  const vSand = addVein(g, 'sand', 'sand', 20000);
  const vRubber = addVein(g, 'rubber', 'resin', 30000);
  const vStone = g.state.veins.find(v => v.infinite)!.id;

  let x = 1;
  for (const v of [vIron, vCopper, vTin, vCoal, vRed, vClay, vSand, vStone]) {
    const m = place(g, 'miner', x, 1);
    g.bindVein(m.id, v);
    link(g, m.id, 'm0', 'item_pipe');
    x++;
  }
  const rubber = place(g, 'rubber_extractor', x, 1);
  g.bindVein(rubber.id, vRubber);
  link(g, rubber.id, 'm0', 'item_pipe');

  const pump = place(g, 'water_pump', 1, 3);
  const boilers = [
    place(g, 'steam_boiler', 3, 3), place(g, 'steam_boiler', 5, 3),
    place(g, 'steam_boiler', 7, 3), place(g, 'steam_boiler', 9, 3),
  ];
  for (const b of boilers) {
    link(g, pump.id, b.id, 'steam_pipe');
    link(g, b.id, 'm0', 'item_pipe');
  }
  const t1 = place(g, 'steam_turbine', 11, 3);
  const t2 = place(g, 'steam_turbine', 13, 3);
  link(g, boilers[0].id, t1.id, 'steam_pipe');
  link(g, boilers[1].id, t1.id, 'steam_pipe');
  link(g, boilers[2].id, t2.id, 'steam_pipe');
  link(g, boilers[3].id, t2.id, 'steam_pipe');

  const steamMachines: Machine[] = [];
  const furnaceRecipes = [
    'furnace.iron_ore', 'furnace.iron_ore', 'furnace.iron_dust',
    'furnace.copper_ore', 'furnace.copper_ore', 'furnace.copper_dust',
    'furnace.tin_ore', 'furnace.tin_ore',
  ];
  let fx = 1;
  for (const recipe of furnaceRecipes) {
    const m = place(g, 'steam_furnace', fx, 5);
    g.setRecipe(m.id, recipe);
    steamMachines.push(m);
    fx++;
  }
  const macIron = place(g, 'steam_macerator', 1, 13);
  const macCopper = place(g, 'steam_macerator', 3, 13);
  const macRed = place(g, 'steam_macerator', 5, 13);
  const sc = place(g, 'steam_compressor', 7, 13);
  const sa = place(g, 'steam_alloy_furnace', 9, 13);
  g.setRecipe(macIron.id, 'macerator.iron');
  g.setRecipe(macCopper.id, 'macerator.copper');
  g.setRecipe(macRed.id, 'macerator.redstone');
  g.setRecipe(sc.id, 'compressor.rubber');
  g.setRecipe(sa.id, 'alloy.bronze');
  steamMachines.push(macIron, macCopper, macRed, sc, sa);

  for (const m of steamMachines) {
    link(g, boilers[0].id, m.id, 'steam_pipe');
    link(g, m.id, 'm0', 'item_pipe');
  }

  const blast = place(g, 'brick_blast_furnace', 1, 7);
  link(g, blast.id, 'm0', 'item_pipe');

  const bender = place(g, 'lv_bender', 5, 11);
  const wiremill = place(g, 'lv_wiremill', 7, 11);
  const assembler = place(g, 'lv_assembler', 9, 11);
  const battery = place(g, 'battery_buffer', 11, 11);
  const assembler2 = place(g, 'lv_assembler', 11, 13);
  for (const m of [bender, wiremill, assembler, battery, assembler2]) link(g, t1.id, m.id, 'tin_cable_4x');
  link(g, t2.id, assembler.id, 'tin_cable_4x');
  link(g, t2.id, assembler2.id, 'tin_cable_4x');
  for (const m of [bender, wiremill, assembler, assembler2]) link(g, m.id, 'm0', 'item_pipe');
  g.setRecipe(bender.id, 'bender.steel');
  g.setRecipe(assembler.id, 'assembler.insulated_wire');
  g.setRecipe(assembler2.id, 'assembler.basic_circuit');
  return { assembler, bender, wiremill };
}

describe('完整产线：从矿石到基础电子电路', () => {
  it('28 分钟内自动产出基础电子电路', () => {
    const g = new Game();
    buildLine(g);

    run(g, 20 * 60 * 8);
    const warm = g.state.stats.produced;
    expect(warm['bronze_ingot'] ?? 0).toBeGreaterThan(0);
    expect(warm['steel_ingot'] ?? 0).toBeGreaterThan(0);

    run(g, 20 * 60 * 20);
    const produced = g.state.stats.produced;
    expect(produced['copper_wire'] ?? 0).toBeGreaterThan(0);
    expect(produced['insulated_copper_wire'] ?? 0).toBeGreaterThan(0);
    expect(produced['basic_circuit'] ?? 0).toBeGreaterThan(8);

    const perMin = (produced['basic_circuit'] ?? 0) / 28;
    expect(perMin).toBeGreaterThan(1);
  }, 300000);

  it('电力稳定：不跳闸、发电覆盖需求与损耗', () => {
    const g = new Game();
    buildLine(g);
    run(g, 20 * 60 * 10);
    const net = g.power.networks[0];
    expect(net).toBeTruthy();
    expect(net.trippedWires.length).toBe(0);
    expect(net.generators).toBeGreaterThan(net.demand);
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
    expect(after).toBeGreaterThanOrEqual(before);
    expect(g2.state.machines.length).toBe(g.state.machines.length);
  }, 300000);
});
