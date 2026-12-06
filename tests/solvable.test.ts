import { describe, expect, it } from 'vitest';
import { ITEMS, VEIN_TYPES } from '../src/data/items';
import { MACHINES } from '../src/data/machines';
import { RECIPES } from '../src/data/recipes';
import { createGameState } from '../src/sim/state';

/**
 * 科技树可达性：从矿脉产物 + 初始库存出发，
 * 反复应用"手搓配方"与"已有机器的配方"，检查所有物品是否最终可达。
 * 这条测试能抓出循环依赖（比如"合金炉需要青铜，青铜需要合金炉"）。
 */
function reachable(): Set<string> {
  const have = new Set<string>();
  for (const v of VEIN_TYPES) have.add(v.item);
  for (const k of Object.keys(createGameState().inventory)) have.add(k);

  const machineByKind = new Map<string, string[]>();
  for (const m of MACHINES) {
    const list = machineByKind.get(m.kind) ?? [];
    list.push(m.id);
    machineByKind.set(m.kind, list);
  }

  for (let pass = 0; pass < 40; pass++) {
    const before = have.size;

    // 手搓配方：不需要机器
    for (const rec of RECIPES) {
      if (!rec.bench) continue;
      if (!Object.keys(rec.input).every(k => have.has(k))) continue;
      if (rec.tool && !have.has(rec.tool)) continue;
      for (const k of Object.keys(rec.output)) have.add(k);
    }

    // 特殊机器产出
    if (have.has('water_pump')) have.add('water');
    if (have.has('steam_turbine')) have.add('steam');

    // 机器配方：需要该 kind 的某台机器已被造出来
    for (const rec of RECIPES) {
      if (rec.bench) continue;
      const owners = machineByKind.get(rec.machine) ?? [];
      if (!owners.some(id => have.has(id))) continue;
      if (!Object.keys(rec.input).every(k => have.has(k))) continue;
      for (const k of Object.keys(rec.output)) have.add(k);
    }

    if (have.size === before) break;
  }
  return have;
}

describe('科技树可解性', () => {
  const have = reachable();

  it('所有非流体物品都能造出来', () => {
    const missing = ITEMS
      .filter(i => !i.fluid)
      .filter(i => !have.has(i.id))
      .map(i => i.id);
    expect(missing).toEqual([]);
  });

  it('关键节点可达', () => {
    for (const id of [
      'steam_boiler', 'steam_turbine', 'brick_blast_furnace',
      'lv_bender', 'lv_wiremill', 'lv_assembler', 'basic_circuit', 'steel_ingot',
    ]) {
      expect(have.has(id), id).toBe(true);
    }
  });
});
