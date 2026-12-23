import { describe, expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/userscript/bridge';
import { engineeringTools, runEngineering } from '../src/agent/engineering';

function fixture(recipes: GtIdleRecipe[]) {
  return {
    ITEMS: { water: { fluid: true }, gen: { generatorEut: 32, voltage: 'LV' }, mill: { voltage: 'LV' } },
    RECIPES: recipes, ui: { dim: 'base' },
    Game: { state: { inventory: { ore: 1 }, devices: [], edges: [], containers: [
      { dim: 'base', deployed: true, inv: { ore: 1 } },
      { dim: 'other', deployed: true, inv: { ore: 99 } },
    ] } },
  } as unknown as GtIdleLiveBridge;
}

const make = 'game_plan_materials';
const line = 'game_analyze_line';
const power = 'save_analyze_power';
const wash = { id: 'wash', out: 'dust', n: 2, outputs: { dust: 2, water: 50 },
  input: { ore: 3, water: 100 }, catalysts: { mold: 1 }, seconds: 2, eut: 8 };
const press = { id: 'press', out: 'plate', n: 1, input: { dust: 2 }, seconds: 1, eu: 400 };

describe('read-only engineering tools', () => {
  it('registers only the intended functions', () => {
    expect(engineeringTools.map(t => t.function.name).sort()).toEqual([make, line, power].sort());
    expect(runEngineering('unknown', {}, fixture([]))).toBeUndefined();
  });

  it('rounds batches, reuses returned liquid and reserves stock only once', () => {
    const b = fixture([wash, press, { id: 'kit', out: 'kit', n: 1, input: { plate: 2, dust: 1, ore: 1 } }]);
    const before = JSON.stringify(b);
    expect(runEngineering(make, { itemId: 'kit' }, b)).toMatchObject({
      inventoryUsed: { ore: 2 }, missing: { ore: 8, water: 200 }, surplus: { dust: 1, water: 50 },
      steps: [{ batches: 2, inputs: { water: 150 }, catalysts: { mold: 1 } }, { batches: 2 }, { batches: 1 }, { batches: 1 }],
    });
    expect(JSON.stringify(b)).toBe(before);
  });

  it('uses runtime aggregates without double-counting and excludes chance outputs', () => {
    const b = fixture([{ ...wash, chanceOutputs: { gem: 1 } }]);
    Object.assign(b.Game, { inventory: () => ({ ore: 1 }), allFluid: () => ({ water: 100 }) });
    expect(runEngineering(make, { itemId: 'dust' }, b)).toMatchObject({ missing: { ore: 2 } });
    expect(runEngineering(make, { itemId: 'gem' }, b)).toHaveProperty('error');
    expect(runEngineering(make, { itemId: 'dust', quantity: 0 }, b)).toHaveProperty('error');
  });

  it('stops at ambiguities, cycles and depth limits; supports explicit choices', () => {
    const b = fixture([wash, press, { id: 'scrap', out: 'dust', n: 1, input: { plate: 1 } }]);
    const args = { itemId: 'plate' };
    expect(runEngineering(make, args, b)).toMatchObject({ unresolved: [{ reason: 'ambiguous', total: 2 }] });
    expect(runEngineering(make, { ...args, maxDepth: 1 }, b)).toMatchObject({ unresolved: [{ reason: 'depth' }] });
    expect(runEngineering(make, { ...args, recipeChoices: { dust: 'scrap' } }, b)).toMatchObject({
      unresolved: [{ reason: 'cycle', path: ['plate', 'dust', 'plate'] }],
    });
    expect(runEngineering(make, { ...args, recipeChoices: { dust: 'wash' }, useInventory: false }, b))
      .toMatchObject({ unresolved: [], missing: { ore: 3, water: 100 } });
  });

  it('reuses existing seed without treating it as a fresh dependency', () => {
    const b = fixture([{ id: 'grow', out: 'ore', n: 3, input: { ore: 1 } }]);
    expect(runEngineering(make, { itemId: 'ore', quantity: 5 }, b)).toMatchObject({
      unresolved: [], steps: [{ batches: 2 }], surplus: { ore: 1 }, inventoryUsed: { ore: 2 },
    });
    expect(runEngineering(make, { itemId: 'ore', quantity: 5, useInventory: false }, b)).toMatchObject({
      unresolved: [{ reason: 'seed', quantity: 1 }], steps: [{ batches: 2 }],
    });
  });

  it('applies machine output limits and distinguishes EU/t from EU/s', () => {
    const b = fixture([wash, press]);
    b.Game.machineRecipes = type => type === 'mill' ? [wash] : [];
    b.Game.recipeForMachine = r => ({ ...r, outputs: { dust: 2 } });
    expect(runEngineering(line, { steps: [{ recipeId: 'wash', machineType: 'mill', count: 2 }, { recipeId: 'press', count: 2 }] }, b))
      .toMatchObject({ totalEut: 56, euPerSecond: 1120, bottlenecks: [{ id: 'dust', net: -2 }],
        balance: expect.arrayContaining([expect.objectContaining({ id: 'water', net: -100, unit: 'mB/s' })]) });
    expect(runEngineering(line, { steps: [{ recipeId: 'wash', machineType: 'wrong' }] }, b)).toHaveProperty('error');
  });

  it('sums only electrical readings, not steam output or transiting wire flow', () => {
    const b = fixture([]);
    const base = { deployed: true, dim: 'base' };
    Object.assign(b.Game.state, { devices: [
      { ...base, id: 'd1', type: 'gen', generatedRate: 640, energy: 50 },
      { ...base, id: 'd2', type: 'mill', consumedRate: 600, status: '缺电' },
      { ...base, id: 'd3', type: 'boiler', generatedRate: 9999 },
      { ...base, id: 'd4', type: 'mill', consumedRate: 100 },
    ], edges: [{ id: 'w', kind: 'wire', from: 'd1', to: 'd2', flow: 620, loss: 20 }] });
    expect(runEngineering(power, { nodeId: 'd2' }, b)).toMatchObject({ alertsCount: 1, storedEU: 50,
      measuredEut: { generation: 32, consumption: 30, wireLoss: 1, net: 1 } });
    expect(runEngineering(power, {}, b)).toMatchObject({ measuredEut: { net: -4 } });
  });
});
