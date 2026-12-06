import { describe, expect, it } from 'vitest';
import { ITEMS, VEIN_TYPES } from '../src/data/items';
import { MACHINES } from '../src/data/machines';
import { QUESTS } from '../src/data/quests';
import { RECIPES } from '../src/data/recipes';
import { createGameState } from '../src/sim/state';

const itemIds = new Set(ITEMS.map(i => i.id));

describe('数据完整性', () => {
  it('所有配方引用的物品都存在', () => {
    const bad: string[] = [];
    for (const r of RECIPES) {
      for (const k of Object.keys(r.input)) if (!itemIds.has(k)) bad.push(`${r.id}.input.${k}`);
      for (const k of Object.keys(r.output)) if (!itemIds.has(k)) bad.push(`${r.id}.output.${k}`);
      if (r.tool && !itemIds.has(r.tool)) bad.push(`${r.id}.tool.${r.tool}`);
    }
    expect(bad).toEqual([]);
  });

  it('所有机器 id 都是物品，且能造出来', () => {
    const machineIds = MACHINES.filter(m => m.id !== 'hub').map(m => m.id);
    const crafted = new Set(RECIPES.flatMap(r => Object.keys(r.output)));
    const missing = machineIds.filter(id => !itemIds.has(id) || !crafted.has(id));
    expect(missing).toEqual([]);
  });

  it('每种物品都有来源（矿脉 / 配方 / 初始库存）', () => {
    const producible = new Set<string>(VEIN_TYPES.map(v => v.item));
    for (const r of RECIPES) for (const k of Object.keys(r.output)) producible.add(k);
    const start = new Set(Object.keys(createGameState().inventory));
    const orphans = ITEMS
      .filter(i => !i.fluid && i.kind !== 'tool' && i.kind !== 'special')
      .filter(i => !producible.has(i.id) && !start.has(i.id))
      .map(i => i.id);
    expect(orphans).toEqual([]);
  });

  it('每个机器 kind 至少有一个配方（采矿/水泵等特殊机器除外）', () => {
    const special = new Set(['hub', 'miner', 'pump', 'rubber', 'boiler', 'turbine', 'battery', 'chest']);
    const kinds = new Set(MACHINES.map(m => m.kind));
    const withRecipes = new Set(RECIPES.map(r => r.machine));
    const missing = [...kinds].filter(k => !special.has(k) && !withRecipes.has(k));
    expect(missing).toEqual([]);
  });

  it('任务引用的物品都存在', () => {
    const bad = QUESTS
      .filter(q => (q.goal.type === 'own' || q.goal.type === 'produce') && q.goal.target)
      .filter(q => !itemIds.has(q.goal.target!))
      .map(q => q.id);
    expect(bad).toEqual([]);
  });
});
