import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { createGameState } from '../src/sim/state';
import { TPS } from '../src/sim/tick';

function run(g: Game, ticks: number): void {
  for (let i = 0; i < ticks; i++) g.tick(1);
}

describe('基础', () => {
  it('初始状态干净', () => {
    const g = new Game();
    expect(g.state.chunks).toContain('0,0');
    expect(g.machine('m0')?.type).toBe('hub');
  });

  it('空跑 200 tick 不崩', () => {
    const g = new Game();
    run(g, 200);
    expect(g.state.tick).toBe(200);
  });
});

describe('采矿与物流', () => {
  it('采矿机绑定矿脉后产出矿石，并流入中枢', () => {
    const g = new Game();
    const res = g.deploy('miner', 3, 3);
    expect(res.ok).toBe(true);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    expect(miner.vein).toBeTruthy();
    // 连到中枢
    const wire = g.connect(miner.id, 'm0', 'item_pipe');
    expect(wire.ok).toBe(true);
    run(g, 40);
    const item = g.state.veins.find(v => v.id === miner.vein)!.item;
    expect((g.state.inventory[item] ?? 0) > 0).toBe(true);
  });

  it('矿脉耗尽后采矿机进入 depleted', () => {
    const g = new Game();
    g.deploy('miner', 3, 3);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    g.connect(miner.id, 'm0', 'item_pipe');
    const vein = g.state.veins.find(v => v.id === miner.vein)!;
    vein.remaining = 5;
    run(g, 200);
    expect(vein.remaining).toBe(0);
    expect(miner.status).toBe('depleted');
  });
});

describe('加工链', () => {
  it('石炉把铁矿石熔成铁锭', () => {
    const g = new Game();
    g.deploy('miner', 3, 3);
    g.deploy('stone_furnace', 5, 3);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    const furnace = g.state.machines.find(m => m.type === 'stone_furnace')!;
    g.connect(miner.id, 'm0', 'item_pipe');
    g.connect(furnace.id, 'm0', 'item_pipe');
    g.setRecipe(furnace.id, 'furnace.iron_ore');
    run(g, 900);
    expect((g.state.stats.produced['iron_ingot'] ?? 0) > 0).toBe(true);
  });

  it('蒸汽链：水泵 → 锅炉 → 蒸汽熔炉', () => {
    const g = new Game();
    g.state.inventory['steam_boiler'] = 1;
    g.state.inventory['water_pump'] = 1;
    g.state.inventory['steam_furnace'] = 1;
    g.state.inventory['steam_pipe'] = 20;
    g.state.inventory['item_pipe'] = 20;
    g.state.inventory['iron_ore'] = 64;
    g.deploy('water_pump', 3, 3);
    g.deploy('steam_boiler', 5, 3);
    g.deploy('steam_furnace', 7, 3);
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    const furnace = g.state.machines.find(m => m.type === 'steam_furnace')!;
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(boiler.id, furnace.id, 'steam_pipe');
    g.connect(boiler.id, 'm0', 'item_pipe');
    g.connect(furnace.id, 'm0', 'item_pipe');
    run(g, 800);
    expect(g.state.stats.maxSteam).toBeGreaterThan(0);
    expect((g.state.stats.produced['iron_ingot'] ?? 0) > 0).toBe(true);
  });
});

describe('电力', () => {
  it('涡轮发电驱动 LV 机器；1x 电缆过流跳闸', () => {
    const g = new Game();
    for (const id of ['steam_boiler', 'water_pump', 'steam_turbine', 'lv_macerator']) {
      g.state.inventory[id] = 1;
    }
    g.state.inventory['steam_pipe'] = 40;
    g.state.inventory['item_pipe'] = 40;
    g.state.inventory['tin_cable_1x'] = 10;
    g.state.inventory['tin_cable_2x'] = 10;
    g.state.inventory['iron_ore'] = 64;
    g.deploy('water_pump', 2, 2);
    g.deploy('steam_boiler', 4, 2);
    g.deploy('steam_turbine', 6, 2);
    g.deploy('lv_macerator', 8, 2);
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    const turbine = g.state.machines.find(m => m.type === 'steam_turbine')!;
    const macerator = g.state.machines.find(m => m.type === 'lv_macerator')!;
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(boiler.id, turbine.id, 'steam_pipe');
    g.connect(turbine.id, macerator.id, 'tin_cable_1x');
    g.connect(boiler.id, 'm0', 'item_pipe');
    g.connect(macerator.id, 'm0', 'item_pipe');
    run(g, 900);
    expect(g.state.stats.powerGenerated).toBeGreaterThan(0);
    expect((g.state.stats.produced['iron_dust'] ?? 0) > 0).toBe(true);
  });
});

describe('存档', () => {
  it('序列化往返', () => {
    const g = new Game();
    g.deploy('miner', 3, 3);
    const json = g.serialize();
    const g2 = Game.deserialize(json);
    expect(g2.state.machines.length).toBe(g.state.machines.length);
    expect(g2.state.veins.length).toBe(g.state.veins.length);
  });
});

describe('勘探', () => {
  it('表层勘探产出矿脉并进入冷却', () => {
    const g = new Game();
    const before = g.state.veins.length;
    const r = g.prospect('surface');
    expect(r.ok).toBe(true);
    expect(g.state.veins.length).toBe(before + 1);
    expect(g.canProspect('surface')).toBe(false);
  });
});

describe('tick 速度', () => {
  it('200 台机器 1 tick < 5ms', () => {
    const g = new Game();
    g.state.inventory['stone_furnace'] = 200;
    g.state.inventory['iron_ore'] = 100000;
    for (let i = 0; i < 200; i++) {
      const x = 1 + (i % 14), y = 1 + Math.floor(i / 14);
      g.deploy('stone_furnace', x, y);
    }
    const t0 = performance.now();
    run(g, 20);
    const dt = performance.now() - t0;
    expect(dt / 20).toBeLessThan(5);
    void TPS;
    void createGameState;
  });
});
describe('新增回归测试：储物箱 / 多介质连线 / 焦炭 / 跳闸复位 / 拆除', () => {
  it('储物箱可作为中转缓冲（进货且可出货）', () => {
    const g = new Game();
    g.state.inventory['chest'] = 1;
    g.state.inventory['item_pipe'] = 10;
    g.deploy('miner', 2, 2);
    g.deploy('chest', 4, 2);
    g.deploy('stone_furnace', 6, 2);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    const chest = g.state.machines.find(m => m.type === 'chest')!;
    const furnace = g.state.machines.find(m => m.type === 'stone_furnace')!;
    const ironVein = g.state.veins.find(v => v.type === 'iron')!;
    g.bindVein(miner.id, ironVein.id);
    g.setRecipe(furnace.id, 'furnace.iron_ore');
    g.connect(miner.id, chest.id, 'item_pipe');
    g.connect(chest.id, furnace.id, 'item_pipe');
    run(g, 900);
    expect((g.state.stats.produced['iron_ingot'] ?? 0) > 0).toBe(true);
  });

  it('两台机器之间可同时连物品管与蒸汽管，且断线退还材料', () => {
    const g = new Game();
    g.state.inventory['steam_boiler'] = 1;
    g.state.inventory['steam_furnace'] = 1;
    g.state.inventory['item_pipe'] = 5;
    g.state.inventory['steam_pipe'] = 5;
    g.deploy('steam_boiler', 2, 2);
    g.deploy('steam_furnace', 4, 2);
    const b = g.state.machines.find(m => m.type === 'steam_boiler')!;
    const f = g.state.machines.find(m => m.type === 'steam_furnace')!;
    expect(g.connect(b.id, f.id, 'steam_pipe').ok).toBe(true);
    expect(g.connect(b.id, f.id, 'item_pipe').ok).toBe(true);
    expect(g.connect(b.id, f.id, 'steam_pipe').ok).toBe(false);
    const wId = g.state.wires[0].id;
    const before = g.state.inventory['steam_pipe'] ?? 0;
    expect(g.disconnect(wId).ok).toBe(true);
    expect(g.state.inventory['steam_pipe']).toBe(before + 1);
  });

  it('焦炉产出焦炭，且锅炉可直接烧焦炭', () => {
    const g = new Game();
    g.state.inventory['coke_oven'] = 1;
    g.state.inventory['water_pump'] = 1;
    g.state.inventory['steam_boiler'] = 1;
    g.state.inventory['item_pipe'] = 10;
    g.state.inventory['steam_pipe'] = 10;
    g.state.inventory['coal_ore'] = 20;
    g.deploy('coke_oven', 1, 1);
    g.deploy('water_pump', 5, 1);
    g.deploy('steam_boiler', 7, 1);
    const coke = g.state.machines.find(m => m.type === 'coke_oven')!;
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    g.connect(coke.id, 'm0', 'item_pipe');
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(coke.id, boiler.id, 'item_pipe');
    run(g, 1500);
    expect((g.state.stats.produced['coal_coke'] ?? 0) > 0).toBe(true);
    expect(g.state.stats.maxSteam).toBeGreaterThan(0);
    // 多方块可正常拆除并返还物品
    expect(g.removeMachine(coke.id).ok).toBe(true);
    expect(g.state.inventory['coke_oven']).toBe(1);
  });

  it('1x 电缆过流触发跳闸，可手动复位', () => {
    const g = new Game();
    g.state.inventory['water_pump'] = 1;
    g.state.inventory['steam_boiler'] = 2;
    g.state.inventory['steam_turbine'] = 2;
    g.state.inventory['lv_assembler'] = 2;
    g.state.inventory['steam_pipe'] = 20;
    g.state.inventory['item_pipe'] = 20;
    g.state.inventory['tin_cable_1x'] = 10;
    g.state.inventory['coal_ore'] = 64;
    g.deploy('water_pump', 1, 1);
    g.deploy('steam_boiler', 3, 1);
    g.deploy('steam_turbine', 5, 1);
    g.deploy('lv_assembler', 7, 1);
    g.deploy('lv_assembler', 9, 1);
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    const turbine = g.state.machines.find(m => m.type === 'steam_turbine')!;
    const [a1, a2] = g.state.machines.filter(m => m.type === 'lv_assembler');
    g.setRecipe(a1.id, 'assembler.basic_circuit'); // 24 EU/t
    g.setRecipe(a2.id, 'assembler.basic_circuit'); // 24 EU/t => 总 48 EU/t = 2A > 1A
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(boiler.id, turbine.id, 'steam_pipe');
    g.connect(boiler.id, 'm0', 'item_pipe');
    g.connect(turbine.id, a1.id, 'tin_cable_1x');
    g.connect(a1.id, a2.id, 'tin_cable_1x');
    run(g, 30);
    const tripped = g.state.wires.find(w => w.tripped);
    expect(tripped).toBeTruthy();
    g.resetTrip(tripped!.id);
    expect(tripped!.tripped).toBe(false);
  });
});
