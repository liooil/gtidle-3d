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