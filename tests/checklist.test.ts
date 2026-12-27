import { describe, expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/userscript/bridge';
import { findDeployedMachinesForRecipe, readDeviceFluids, solveCraftingChecklist, type CraftingPlanSpec } from '../src/craft/checklist-engine';

function makeTestBridge(): Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID' | 'RECIPES' | 'Catalog'> {
  const ITEMS: GtIdleLiveBridge['ITEMS'] = {
    iron: { name: '铁锭' },
    ironPlate: { name: '铁板' },
    copper: { name: '铜锭' },
    wire: { name: '铜导线' },
    motor: { name: 'LV 电动马达' },
    assembler: { name: 'LV 组装机', device: true },
    lvBender: { name: 'LV 卷板机', device: true },
    lvWiremill: { name: 'LV 线材轧机', device: true },
    hammer: { name: '锻造锤', tool: true, durability: 256 },
    oil: { name: '石油', fluid: true },
    ethylene: { name: '乙烯', fluid: true },
    loopA: { name: '循环A' },
    loopB: { name: '循环B' },
  };

  const RECIPES: GtIdleRecipe[] = [
    // 两条铁板配方：手工敲板（2铁->1板） vs 卷板机（1铁->1板）
    { id: 'r_plate_hand', out: 'ironPlate', n: 1, input: { iron: 2 }, tool: 'hammer', wear: 1 },
    { id: 'r_plate_bender', out: 'ironPlate', n: 1, input: { iron: 1 }, machine: 'lvBender', eut: 24, seconds: 3 },
    // 铜导线：线材轧机（1铜->2线）
    { id: 'r_wire_mill', out: 'wire', n: 2, input: { copper: 1 }, machine: 'lvWiremill', eut: 16, seconds: 2 },
    // 马达：手工合成（2铁板 + 4铜导线 -> 1马达）
    { id: 'r_motor', out: 'motor', n: 1, input: { ironPlate: 2, wire: 4 } },
    // 组装机：手工合成（2马达 + 4铁板 -> 1组装机）
    { id: 'r_assembler', out: 'assembler', n: 1, input: { motor: 2, ironPlate: 4 } },
    // 循环测试
    { id: 'r_loopA', out: 'loopA', n: 1, input: { loopB: 1 } },
    { id: 'r_loopB', out: 'loopB', n: 1, input: { loopA: 1 } },
  ];
  const RECIPE_BY_ID = Object.fromEntries(RECIPES.map(r => [r.id, r]));

  const stock: Record<string, number> = {
    iron: 10,
    ironPlate: 2,
    copper: 2,
    wire: 4,
    motor: 1,
    hammer: 100,
  };

  return {
    ITEMS,
    RECIPES,
    RECIPE_BY_ID,
    Catalog: {
      recipes: (id: string) => RECIPES.filter(r => r.out === id),
      toolChoices: (k: string) => [k],
      toolLabel: (k: string) => ITEMS[k]?.name || k,
      itemId: (id: string) => id,
      recipeId: (id: string) => id,
    },
    Game: {
      state: {
        devices: [
          { id: 'd_bend_idle', type: 'lvBender', dim: 'overworld', deployed: true, paused: false },
          { id: 'd_bend_busy', type: 'lvBender', dim: 'overworld', deployed: true, paused: false, active: { recipe: 'r_plate_bender' } },
          { id: 'd_mill', type: 'lvWiremill', dim: 'overworld', deployed: true, paused: false },
        ],
        containers: [
          { id: 'c_iron', type: 'chest', dim: 'overworld', deployed: true, inventory: { iron: 10, copper: 2 } },
        ],
        edges: [],
        positions: {},
        bookmarks: { items: [], recipes: ['r_plate_bender', 'r_wire_mill', 'r_motor', 'r_assembler', 'r_loopA', 'r_loopB'] },
      },
      node: () => null,
      connect: () => null,
      disconnect: () => null,
      save: () => null,
      count: (id: string) => stock[id] ?? 0,
      craftQuantityReader: () => ({
        owned: (id: string) => stock[id] ?? 0,
        amount: () => 0,
        wear: (id: string) => stock[id] ?? 0,
      }),
      craftMax: (rid: string) => {
        const r = RECIPE_BY_ID[rid];
        if (!r || r.machine) return 0;
        let m = 999;
        for (const [k, v] of Object.entries(r.input ?? {})) {
          m = Math.min(m, Math.floor((stock[k] ?? 0) / v));
        }
        return m;
      },
      recipeMachineTypes: (r: GtIdleRecipe) => (r.machine ? [r.machine] : []),
      recipeMachineLabel: (r: GtIdleRecipe) => (r.machine ? (ITEMS[r.machine]?.name || r.machine) : '工作台'),
    },
  };
}

function basePlan(overrides?: Partial<CraftingPlanSpec>): CraftingPlanSpec {
  return {
    id: 'p1',
    name: '测试清单',
    targets: [{ itemId: 'assembler', qty: 1 }],
    recipeOverrides: {},
    stopItems: [],
    checkedSteps: [],
    deductStock: true,
    ...overrides,
  };
}

describe('AE2 风格手工合成 Checklist 求解引擎', () => {
  it('优先按原版书签配方展开、正确扣除现有库存并按自底向上拓扑排序', () => {
    const bridge = makeTestBridge();
    // 目标: 1 组装机 (需 2 马达 + 4 铁板)
    // 已有 1 马达 → 只需补 1 马达 (需 2 铁板 + 4 导线)
    // 已有 4 导线 → 导线不需要再轧！
    // 铁板总需 2(马达) + 4(组装机) = 6，已有 2 → 需卷板机轧 4 批 (消耗 4 铁锭，现有 10 铁锭，不缺铁！)
    const solved = solveCraftingChecklist(bridge, basePlan(), 'overworld');
    const stepIds = solved.steps.map(s => s.recipeId);
    expect(stepIds).toEqual(['r_plate_bender', 'r_motor', 'r_assembler']);
    expect(solved.steps[0].batches).toBe(4);
    expect(solved.steps[0].isManual).toBe(false);
    // 同配方正在运行的卷板机 d_bend_busy 应排在第一位
    expect(solved.steps[0].deployedMachineIds[0]).toBe('d_bend_busy');
    // 马达当前已有 2 铁板 + 4 导线，立即可手搓 1 批
    expect(solved.steps[1].status).toBe('ready');
    expect(solved.steps[1].craftableBatches).toBe(1);
    // 原料汇总：铁锭已够（不缺），且能定位到含铁箱子 c_iron
    const ironRow = solved.materials.find(m => m.itemId === 'iron');
    expect(ironRow).toBeDefined();
    expect(ironRow!.missing).toBe(0);
    expect(ironRow!.stockNodeIds).toEqual(['c_iron']);
  });

  it('旧计划即使设置 false 也扣除库存，保留手动选方与停展', () => {
    const bridge = makeTestBridge();
    // 强制铁板改走手工敲板（2铁->1板，需锤子耐久）
    const solved = solveCraftingChecklist(
      bridge,
      basePlan({ targets: [{itemId:'assembler',qty:2}], deductStock: false, recipeOverrides: { ironPlate: 'r_plate_hand' } }),
      'overworld',
    );
    // 2 台组装机扣除 1 个马达、2 块铁板、4 条导线，需再敲 12 块铁板、轧 8 条导线。
    const ironRow = solved.materials.find(m => m.itemId === 'iron')!;
    expect(ironRow.needed).toBe(24);
    expect(ironRow.missing).toBe(14); // 24 - 10
    const copperRow = solved.materials.find(m => m.itemId === 'copper')!;
    expect(copperRow.needed).toBe(4);
    expect(copperRow.missing).toBe(2);
    const toolRow = solved.materials.find(m => m.isTool && m.toolKind === 'hammer')!;
    expect(toolRow.needed).toBe(12);
    expect(toolRow.missing).toBe(0);

    // 将马达设为「视为底层原料」后不再展开马达上游
    const stopped = solveCraftingChecklist(bridge, basePlan({ stopItems: ['motor'] }), 'overworld');
    expect(stopped.steps.some(s => s.recipeId === 'r_motor')).toBe(false);
    const motorMat = stopped.materials.find(m => m.itemId === 'motor')!;
    expect(motorMat.stopped).toBe(true);
    expect(motorMat.missing).toBe(1); // 需 2 已有 1
  });

  it('循环配方安全终止，不死循环', () => {
    const bridge = makeTestBridge();
    const solved = solveCraftingChecklist(
      bridge,
      basePlan({ targets: [{ itemId: 'loopA', qty: 2 }], deductStock: false }),
      'overworld',
    );
    expect(solved.steps.length).toBeGreaterThan(0);
    expect(solved.materials.some(m => m.itemId === 'loopA')).toBe(true);
  });

  it('计入机器内部流体与输出缓存，且多台同类机器按内部流体匹配度置顶排序', () => {
    const bridge = makeTestBridge();
    // 额外添加一个消耗熔融乙烯（流体）的组装机配方和 3 台同类组装机（仅 d_asm_pe 装有乙烯）
    const fluidRec: GtIdleRecipe = {
      id: 'r_circuit_pe',
      out: 'motor',
      n: 1,
      input: { iron: 1, ethylene: 576 },
      machine: 'assembler',
      circuit: 4,
    };
    bridge.RECIPES!.push(fluidRec);
    bridge.RECIPE_BY_ID![fluidRec.id] = fluidRec;
    bridge.Game.state.devices.push(
      { id: 'd_asm_glue', type: 'assembler', dim: 'overworld', deployed: true, paused: false, buffer: { oil: 16000 } },
      { id: 'd_asm_pe', type: 'assembler', dim: 'overworld', deployed: true, paused: false, buffer: { ethylene: 16000 } },
    );
    // 储罐里乙烯为 0，但 d_asm_pe 机器缓存里有 16000 mB 乙烯 → 不应再报缺乙烯！
    const solved = solveCraftingChecklist(
      bridge,
      basePlan({ targets: [{ itemId: 'motor', qty: 2, recipeId: 'r_circuit_pe' }], deductStock: true }),
      'overworld',
    );
    const ethRow = solved.materials.find(m => m.itemId === 'ethylene')!;
    expect(ethRow).toBeDefined();
    expect(ethRow.missing).toBe(0);
    expect(ethRow.machineOwned).toBe(16000);

    // 多台组装机排序：含所需流体 ethylene 的 d_asm_pe 必须排第一
    const ranked = findDeployedMachinesForRecipe(bridge, 'overworld', fluidRec);
    expect(ranked[0]).toBe('d_asm_pe');
    expect(readDeviceFluids(bridge, bridge.Game.state.devices[bridge.Game.state.devices.length - 1])).toEqual([{ fluidId: 'ethylene', n: 16000 }]);
  });
});
