import { describe, expect, it } from 'vitest';
import { ITEMS, REGIONS, VEIN_TYPES } from '../src/data/items';
import { MACHINES } from '../src/data/machines';
import { RECIPES } from '../src/data/recipes';
import { createGameState } from '../src/sim/state';

/**
 * 科技树可达性（严格模拟 GTNH 勘探科技锁）：
 * 从初始背包 + 起始储物箱 + 无前置区域（surface）的矿脉出发，
 * 只有在造出对应勘探工具（如青铜地质锤）后才加入该区域的新矿种（如红石/橡胶），
 * 验证所有物品与勘探区均可无死锁到达。
 */
function reachableWithTechLocks(): { items: Set<string>; regions: Set<string> } {
  const start = createGameState();
  const have = new Set<string>(Object.keys(start.inventory));
  for (const m of start.machines) {
    have.add(m.type);
    for (const k of Object.keys(m.outBuf)) have.add(k);
  }
  const unlockedRegions = new Set<string>();

  const machineByKind = new Map<string, string[]>();
  for (const m of MACHINES) {
    const list = machineByKind.get(m.kind) ?? [];
    list.push(m.id);
    machineByKind.set(m.kind, list);
  }

  for (let pass = 0; pass < 50; pass++) {
    const before = have.size + unlockedRegions.size;

    // 勘探区科技锁：持有 requireItem 即可勘探该区矿脉
    REGIONS.forEach((reg, idx) => {
      if (!reg.requireItem || have.has(reg.requireItem)) {
        unlockedRegions.add(reg.id);
        for (const v of VEIN_TYPES) {
          if ((v.weights[idx] ?? 0) > 0) have.add(v.item);
        }
      }
    });

    // 手搓配方
    for (const rec of RECIPES) {
      if (!rec.bench) continue;
      if (!Object.keys(rec.input).every(k => have.has(k))) continue;
      if (rec.tool && !have.has(rec.tool)) continue;
      for (const k of Object.keys(rec.output)) have.add(k);
    }

    // 特殊机器产出
    if (have.has('water_pump')) have.add('water');
    if (have.has('steam_boiler') && have.has('water') && have.has('coal_ore')) have.add('steam');

    // 机器配方
    for (const rec of RECIPES) {
      if (rec.bench) continue;
      const owners = machineByKind.get(rec.machine) ?? [];
      if (!owners.some(id => have.has(id))) continue;
      if (!Object.keys(rec.input).every(k => have.has(k))) continue;
      for (const k of Object.keys(rec.output)) have.add(k);
    }

    if (have.size + unlockedRegions.size === before) break;
  }
  return { items: have, regions: unlockedRegions };
}

describe('科技树与勘探科技锁可解性', () => {
  const { items, regions } = reachableWithTechLocks();

  it('所有非流体物品都能从初始状态按科技锁依次解锁造出', () => {
    const missing = ITEMS
      .filter(i => !i.fluid)
      .filter(i => !items.has(i.id))
      .map(i => i.id);
    expect(missing).toEqual([]);
  });

  it('全部 4 个勘探区都可通过勘探工具解锁', () => {
    expect([...regions].sort()).toEqual(REGIONS.map(r => r.id).sort());
  });

  it('关键节点可达', () => {
    for (const id of [
      'bronze_prospector', 'steel_prospector', 'lv_scanner',
      'steam_boiler', 'steam_turbine', 'coke_oven', 'brick_blast_furnace',
      'lv_bender', 'lv_wiremill', 'lv_assembler', 'basic_circuit', 'steel_ingot',
    ]) {
      expect(items.has(id), id).toBe(true);
    }
  });
});
