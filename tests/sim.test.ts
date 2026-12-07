import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { createGameState } from '../src/sim/state';
import { TPS } from '../src/sim/tick';

function run(g: Game, ticks: number): void {
  for (let i = 0; i < ticks; i++) g.tick(1);
}

describe('基础', () => {
  it('初始状态无 hub，自带可拆初始储物箱', () => {
    const g = new Game();
    expect(g.state.chunks).toContain('0,0');
    expect(g.machine('m0')?.type).toBe('chest');
    expect(g.removeMachine('m0').ok).toBe(true);
  });

  it('空跑 200 tick 不崩', () => {
    const g = new Game();
    run(g, 200);
    expect(g.state.tick).toBe(200);
  });
});

describe('采矿、箱子中枢与方案 A 汇总库存', () => {
  it('采矿机 → 储物箱有向出货，箱内物品自动计入全局库存与手搓', () => {
    const g = new Game();
    expect(g.deploy('miner', 3, 3).ok).toBe(true);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    const chest = g.machine('m0')!;
    expect(miner.vein).toBeTruthy();
    // 双向建两根有向管：箱子给采矿机送煤，采矿机往箱子送矿石
    expect(g.connect(chest.id, miner.id, 'item_pipe').ok).toBe(true);
    expect(g.connect(miner.id, chest.id, 'item_pipe').ok).toBe(true);
    run(g, 40);
    const item = g.state.veins.find(v => v.id === miner.vein)!.item;
    expect((chest.outBuf[item] ?? 0) > 0).toBe(true);
    expect(g.count(item)).toBeGreaterThan(0);

    // 方案 A：箱子里的铁锭也能直接用于手搓，且自动扣箱内库存
    delete g.state.inventory['iron_ingot'];
    chest.outBuf['iron_ingot'] = 6;
    expect(g.canCraft('bench.iron_plate')).toBe(true);
    expect(g.craft('bench.iron_plate').ok).toBe(true);
    expect(chest.outBuf['iron_ingot']).toBe(3);
    expect(g.count('iron_plate')).toBe(2);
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

describe('有向管道与箱子级联', () => {
  it('矿机 → 上游箱 → 下游箱 → 熔炉 严格按方向流转，且支持反转方向', () => {
    const g = new Game();
    g.state.inventory['chest'] = 2;
    g.state.inventory['item_pipe'] = 10;
    g.deploy('miner', 2, 2);
    g.deploy('chest', 4, 2);
    g.deploy('chest', 6, 2);
    g.deploy('stone_furnace', 8, 2);
    const miner = g.state.machines.find(m => m.type === 'miner')!;
    const [, c1, c2] = g.state.machines.filter(m => m.type === 'chest');
    const furnace = g.state.machines.find(m => m.type === 'stone_furnace')!;
    const ironVein = g.state.veins.find(v => v.type === 'iron')!;
    g.bindVein(miner.id, ironVein.id);
    g.setRecipe(furnace.id, 'furnace.iron_ore');
    g.connect('m0', miner.id, 'item_pipe'); // 送煤
    g.connect(miner.id, c1.id, 'item_pipe');
    g.connect(c1.id, c2.id, 'item_pipe');
    g.connect(c2.id, furnace.id, 'item_pipe');
    run(g, 900);
    expect((g.state.stats.produced['iron_ingot'] ?? 0) > 0).toBe(true);

    // 反转 c1 -> c2 为 c2 -> c1
    const w = g.state.wires.find(x => x.a === c1.id && x.b === c2.id)!;
    expect(g.reverseWire(w.id).ok).toBe(true);
    expect(w.a).toBe(c2.id);
    expect(w.b).toBe(c1.id);
  });

  it('同对机器可共存不同介质管道，断线退还材料', () => {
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
    const before = g.count('steam_pipe');
    expect(g.disconnect(wId).ok).toBe(true);
    expect(g.count('steam_pipe')).toBe(before + 1);
  });
});

describe('加工与电力', () => {
  it('蒸汽链：水泵 → 锅炉 → 蒸汽熔炉（箱子供煤与铁矿）', () => {
    const g = new Game();
    g.state.inventory['steam_boiler'] = 1;
    g.state.inventory['water_pump'] = 1;
    g.state.inventory['steam_furnace'] = 1;
    g.state.inventory['steam_pipe'] = 20;
    g.state.inventory['item_pipe'] = 20;
    const chest = g.machine('m0')!;
    chest.outBuf['iron_ore'] = 64;
    chest.outBuf['coal_ore'] = 32;
    g.deploy('water_pump', 3, 3);
    g.deploy('steam_boiler', 5, 3);
    g.deploy('steam_furnace', 7, 3);
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    const furnace = g.state.machines.find(m => m.type === 'steam_furnace')!;
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(boiler.id, furnace.id, 'steam_pipe');
    g.connect(chest.id, boiler.id, 'item_pipe');
    g.connect(chest.id, furnace.id, 'item_pipe');
    run(g, 800);
    expect(g.state.stats.maxSteam).toBeGreaterThan(0);
    expect((g.state.stats.produced['iron_ingot'] ?? 0) > 0).toBe(true);
  });

  it('焦炉产出焦炭，锅炉可直接烧焦炭且焦炉可拆', () => {
    const g = new Game();
    g.state.inventory['coke_oven'] = 1;
    g.state.inventory['water_pump'] = 1;
    g.state.inventory['steam_boiler'] = 1;
    g.state.inventory['item_pipe'] = 10;
    g.state.inventory['steam_pipe'] = 10;
    const chest = g.machine('m0')!;
    chest.outBuf['coal_ore'] = 20;
    g.deploy('coke_oven', 1, 1);
    g.deploy('water_pump', 5, 1);
    g.deploy('steam_boiler', 7, 1);
    const coke = g.state.machines.find(m => m.type === 'coke_oven')!;
    const pump = g.state.machines.find(m => m.type === 'water_pump')!;
    const boiler = g.state.machines.find(m => m.type === 'steam_boiler')!;
    g.connect(chest.id, coke.id, 'item_pipe');
    g.connect(pump.id, boiler.id, 'steam_pipe');
    g.connect(coke.id, boiler.id, 'item_pipe');
    run(g, 1500);
    expect((g.state.stats.produced['coal_coke'] ?? 0) > 0).toBe(true);
    expect(g.state.stats.maxSteam).toBeGreaterThan(0);
    expect(g.removeMachine(coke.id).ok).toBe(true);
    expect(g.count('coke_oven')).toBe(1);
  });

  it('LV 蒸汽涡轮驱动 LV 研磨机，且 1x 电缆过流跳闸可复位', () => {
    const g = new Game();
    for (const id of ['steam_boiler', 'water_pump', 'steam_turbine', 'lv_macerator', 'lv_assembler']) {
      g.state.inventory[id] = 2;
    }
    g.state.inventory['steam_pipe'] = 40;
    g.state.inventory['item_pipe'] = 40;
    g.state.inventory['tin_cable_1x'] = 10;
    const chest = g.machine('m0')!;
    chest.outBuf['iron_ore'] = 64;
    chest.outBuf['coal_ore'] = 64;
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
    g.connect(chest.id, boiler.id, 'item_pipe');
    g.connect(chest.id, macerator.id, 'item_pipe');
    g.connect(turbine.id, macerator.id, 'tin_cable_1x');
    run(g, 600);
    expect(g.state.stats.powerGenerated).toBeGreaterThan(0);
    expect((g.state.stats.produced['iron_dust'] ?? 0) > 0).toBe(true);

    // 再挂两台组装机串联在同一根 1x 电缆上触发过流跳闸
    g.deploy('lv_assembler', 10, 2);
    const asm = g.state.machines.find(m => m.type === 'lv_assembler')!;
    g.setRecipe(asm.id, 'assembler.basic_circuit'); // 24 EU/t + 16 EU/t = 40 EU/t = 2A > 1A
    g.connect(macerator.id, asm.id, 'tin_cable_1x');
    run(g, 10);
    const tripped = g.state.wires.find(w => w.tripped);
    expect(tripped).toBeTruthy();
    g.resetTrip(tripped!.id);
    expect(tripped!.tripped).toBe(false);
  });
});

describe('GTNH 勘探科技锁（不靠任务解锁）', () => {
  it('未持有工具时浅层/湿地/深层锁定，持有对应工具立刻可勘探', () => {
    const g = new Game();
    expect(g.isRegionUnlocked('surface')).toBe(true);
    expect(g.isRegionUnlocked('shallow')).toBe(false);
    expect(g.isRegionUnlocked('wetland')).toBe(false);
    expect(g.isRegionUnlocked('deep')).toBe(false);
    expect(g.prospect('shallow').ok).toBe(false);

    // 即使完成所有任务也不会解锁浅层矿脉
    g.state.quests['q.boiler'] = 99;
    g.state.quests['q.bronze'] = 99;
    g.state.quests['q.power'] = 99;
    expect(g.isRegionUnlocked('shallow')).toBe(false);

    // 放入青铜地质锤（即使放在储物箱里，按方案 A 也生效）
    g.machine('m0')!.outBuf['bronze_prospector'] = 1;
    expect(g.isRegionUnlocked('shallow')).toBe(true);
    expect(g.prospect('shallow').ok).toBe(true);
    expect(g.canProspect('shallow')).toBe(false); // 冷却中

    // 钢制勘探锤解锁湿地，LV 扫描仪解锁深层
    g.addItem('steel_prospector', 1);
    expect(g.isRegionUnlocked('wetland')).toBe(true);
    g.addItem('lv_scanner', 1);
    expect(g.isRegionUnlocked('deep')).toBe(true);
  });
});

describe('存档与旧档迁移', () => {
  it('序列化往返 & v1 旧档中的 hub 自动迁移为储物箱', () => {
    const g = new Game();
    g.deploy('miner', 3, 3);
    const json = g.serialize();
    const g2 = Game.deserialize(json);
    expect(g2.state.machines.length).toBe(g.state.machines.length);

    // 模拟 v1 旧存档含 hub
    const legacy = JSON.parse(json);
    legacy.version = 1;
    legacy.machines[0].type = 'hub';
    const migrated = Game.deserialize(JSON.stringify(legacy));
    expect(migrated.state.machines[0].type).toBe('chest');
  });
});

describe('tick 速度', () => {
  it('200 台机器 1 tick < 5ms', () => {
    const g = new Game();
    g.state.inventory['stone_furnace'] = 200;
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
