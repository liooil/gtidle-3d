import { describe, expect, it } from 'vitest';
import { specForGtIdle } from '../src/gtidle/catalog';
import type { GtIdleNodeMeta, GtIdleRawContainer, GtIdleRawDevice } from '../src/gtidle/importer';
import { computeNodeMeterData, hexToRgb01, resolveTopMeter } from '../src/userscript/top-meter';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';

function makeMeta(id: string, gtType: string, entityKind: 'device' | 'container', extra?: Partial<GtIdleNodeMeta>): GtIdleNodeMeta {
  return {
    id,
    gtType,
    entityKind,
    spec: specForGtIdle(gtType),
    customLabel: '',
    statusText: '',
    lastRecipe: null,
    dim: 'overworld',
    items: {},
    fluids: {},
    energy: 0,
    ...extra,
  };
}

function makeBridge(): Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID'> {
  const ITEMS: GtIdleLiveBridge['ITEMS'] = {
    assembler: { name: '基础组装机', device: true, voltage: 1, electricMachine: true, capacity: 10000 },
    batteryBuffer4by4LV: { name: 'LV 电池箱', device: true, voltage: 1, energyStorage: true },
    turbine: { name: 'LV 蒸汽涡轮', device: true, voltage: 1, generatorEut: 32, generatorKind: 'steam' },
    transformerMVLV: { name: 'MV/LV 变压器', device: true, voltage: 2, transformer: true },
    portal: { name: '下界传送门', device: true, manual: true },
    chest: { name: '木箱', container: true, slots: 27 },
    oakDrawer: { name: '橡木抽屉', container: true, slots: 64, drawer: true },
    oakDrawer2: { container: true, slots: 64, drawer: true, compartments: 2, compartmentSlots: 32 },
    oakCompDrawer: { container: true, slots: 64, drawer: true, compacting: true, compartments: 1, compartmentSlots: 32 },
    oakDrawer4: { container: true, slots: 64, drawer: true, compartments: 4, compartmentSlots: 16 },
    glassTank: { name: '玻璃储罐', container: true, volume: 16000 },
    boiler: { name: '小型燃煤锅炉', device: true, boiler: true },
    lvDistillery: { name: '基础蒸馏室', device: true, voltage: 1, electricMachine: true, capacity: 10000 },
    water: { name: '水', fluid: true },
    ethylene: { name: '乙烯', fluid: true },
    oil: { name: '石油', fluid: true },
  };
  return {
    ITEMS,
    RECIPE_BY_ID: {
      r_distill: { id: 'r_distill', out: 'ethylene', n: 250, input: { oil: 1000 } },
    },
    Game: {
      state: {
        devices: [],
        containers: [],
        edges: [],
        positions: {},
        jobs: [{ machines: ['d_job'], total: 10, remaining: 3 }],
      },
      node: () => null,
      connect: () => null,
      disconnect: () => null,
      save: () => null,
      energyCapacity: (d: unknown) => {
        const dev = d as GtIdleRawDevice;
        if (dev.type === 'batteryBuffer4by4LV') return 400000;
        if (dev.type === 'assembler' || dev.type === 'turbine' || dev.type === 'lvDistillery') return 10000;
        return 0;
      },
      itemSlots: (d: unknown) => {
        const dev = d as GtIdleRawDevice;
        if (dev.type === 'assembler') return { in: 6, out: 1 };
        if (dev.type === 'lvDistillery') return { in: 1, out: 1 };
        if (dev.type === 'boiler') return { in: 1, out: 0 };
        return { in: 0, out: 0 };
      },
      machineItemCells: (d: unknown, side: 'in' | 'out') => {
        const dev = d as GtIdleRawDevice;
        if (dev.type === 'assembler' && side === 'out') return [{ item: 'circuit', n: 56 }];
        if (dev.type === 'boiler' && side === 'in') return [{ item: 'coal', n: 32 }];
        return [];
      },
      storage: (id: string) => (id === 'c_chest' ? { used: 24, capacity: 27 } : { used: 0, capacity: 27 }),
      containerSlots: (c: unknown) => {
        const cont = c as GtIdleRawContainer;
        if (cont.type === 'oakDrawer') return 128; // 带 2x 升级
        if (cont.type === 'oakCompDrawer') return 64;
        return 27;
      },
      fluidStorageInfo: (c: unknown) => {
        const cont = c as GtIdleRawContainer;
        const entries = Object.entries(cont.fluids ?? {}).filter(([, n]) => n > 0) as [string, number][];
        return { capacity: 16000, entries };
      },
      machineFluidSlots: (d: unknown) => {
        const dev = d as GtIdleRawDevice;
        if (dev.type === 'boiler') {
          return { spec: { input: new Set(['water']), output: new Set(['steam']) }, slots: [{ fluid: 'water', n: 16000, capacity: 16000 }, { fluid: 'steam', n: 8000, capacity: 16000 }], legacy: [] };
        }
        if (dev.type === 'lvDistillery') {
          return {
            spec: { input: new Set(['oil']), output: new Set(['ethylene']) },
            slots: [
              { fluid: 'oil', n: 12000, capacity: 16000 },
              { fluid: 'ethylene', n: 4000, capacity: 16000 },
            ],
            legacy: [],
          };
        }
        return null;
      },
    },
  };
}

describe('3D 顶部迷你进度/电量/储量/流体条', () => {
  const bridge = makeBridge();
  const fluidCol = (f?: string): [number, number, number] =>
    f === 'lava' ? [0.95, 0.47, 0.09] : f === 'steam' ? [0.82, 0.86, 0.88] : [0.21, 0.43, 0.82];

  it('电动加工机：常规视图显示加工进度，电力 Overlay 自动切换显示内部电量', () => {
    const nm = makeMeta('d_job', 'assembler', 'device', { energy: 4500 });
    const raw: GtIdleRawDevice = { id: 'd_job', type: 'assembler', dim: 'overworld', energy: 4500 };
    const data = computeNodeMeterData(nm, raw, bridge, 'overworld');
    expect(data.primaryKind).toBe('progress');
    expect(data.primaryRatio).toBeCloseTo(0.7, 5);
    expect(data.hasEnergy).toBe(true);
    expect(data.energyRatio).toBeCloseTo(0.45, 5);

    const normalBar = resolveTopMeter(data, 'running', 'normal', fluidCol);
    expect(normalBar).not.toBeNull();
    expect(normalBar!.ratio).toBeCloseTo(0.7, 5);
    expect(normalBar!.color[1]).toBeGreaterThan(0.8); // 运行绿

    const powerBar = resolveTopMeter(data, 'running', 'power', fluidCol);
    expect(powerBar).not.toBeNull();
    expect(powerBar!.ratio).toBeCloseTo(0.45, 5);
    expect(powerBar!.color[0]).toBeCloseTo(0.85, 2); // 粉紫电量色
  });

  it('电池箱与发电机在常规视图即显示电量，变压器与传送门不画顶条', () => {
    const batNm = makeMeta('d_bat', 'batteryBuffer4by4LV', 'device', { energy: 300000 });
    const batRaw: GtIdleRawDevice = { id: 'd_bat', type: 'batteryBuffer4by4LV', dim: 'overworld', energy: 300000 };
    const batData = computeNodeMeterData(batNm, batRaw, bridge, 'overworld');
    expect(batData.primaryKind).toBe('energy');
    expect(batData.primaryRatio).toBeCloseTo(0.75, 5);

    const tfData = computeNodeMeterData(makeMeta('d_tf', 'transformerMVLV', 'device'), undefined, bridge, 'overworld');
    expect(tfData.primaryKind).toBe('none');
    expect(resolveTopMeter(tfData, 'idle', 'normal', fluidCol)).toBeNull();
    expect(resolveTopMeter(tfData, 'idle', 'power', fluidCol)).toBeNull();

    const portalData = computeNodeMeterData(makeMeta('d_p', 'portal', 'device'), undefined, bridge, 'overworld');
    expect(portalData.primaryKind).toBe('none');
  });

  it('木箱、抽屉、流体储罐与锅炉按各自储量比例与颜色渲染，电力视图下隐藏非电容器', () => {
    const chestNm = makeMeta('c_chest', 'chest', 'container');
    const chestRaw: GtIdleRawContainer = { id: 'c_chest', type: 'chest', dim: 'overworld' };
    const chestData = computeNodeMeterData(chestNm, chestRaw, bridge, 'overworld');
    expect(chestData.primaryKind).toBe('storage');
    expect(chestData.primaryRatio).toBeCloseTo(24 / 27, 4);
    const chestBar = resolveTopMeter(chestData, 'idle', 'normal', fluidCol);
    expect(chestBar!.color[0]).toBeGreaterThan(0.9); // >80% 橙黄预警
    expect(resolveTopMeter(chestData, 'idle', 'power', fluidCol)).toBeNull();

    const drawerNm = makeMeta('c_drw', 'oakDrawer', 'container', { items: { iron: 4096 } });
    const drawerRaw: GtIdleRawContainer = { id: 'c_drw', type: 'oakDrawer', dim: 'overworld', inventory: { iron: 4096 } };
    const drawerData = computeNodeMeterData(drawerNm, drawerRaw, bridge, 'overworld');
    expect(drawerData.primaryKind).toBe('storage');
    expect(drawerData.primaryRatio).toBeCloseTo(4096 / (128 * 64), 4);
    expect(drawerData.itemRatio).toBe(drawerData.primaryRatio);

    const tankNm = makeMeta('c_tank', 'glassTank', 'container', { fluids: { lava: 12000 } });
    const tankRaw: GtIdleRawContainer = { id: 'c_tank', type: 'glassTank', dim: 'overworld', fluids: { lava: 12000 } };
    const tankData = computeNodeMeterData(tankNm, tankRaw, bridge, 'overworld');
    expect(tankData.primaryKind).toBe('fluid');
    expect(tankData.fluidId).toBe('lava');
    const tankBar = resolveTopMeter(tankData, 'idle', 'normal', fluidCol);
    expect(tankBar!.ratio).toBeCloseTo(0.75, 4);
    expect(tankBar!.color).toEqual([0.95, 0.47, 0.09]);

    const boilerNm = makeMeta('d_b', 'boiler', 'device');
    const boilerRaw: GtIdleRawDevice = { id: 'd_b', type: 'boiler', dim: 'overworld' };
    const boilerData = computeNodeMeterData(boilerNm, boilerRaw, bridge, 'overworld');
    expect(boilerData.primaryKind).toBe('fluid');
    expect(boilerData.fluidId).toBe('steam');
    expect(boilerData.primaryRatio).toBeCloseTo(0.5, 4);
    expect(hexToRgb01('#356ed1')?.[2]).toBeCloseTo(0xd1 / 255, 4);
  });

  it.each<[string, Record<string, number>, number, number, number]>([
    ['oakDrawer4', { iron: 1024 }, 4096, 0.25, 1],
    ['oakDrawer4', { iron: 256, coal: 256, tin: 256, gold: 256 }, 4096, 0.25, 0.25],
    ['oakDrawer4', { iron: 256, coal: 768 }, 4096, 0.25, 0.75],
    ['oakDrawer2', { iron: 1536, coal: 512 }, 4096, 0.5, 0.75],
    ['oakDrawer4', { iron: 1024 }, 8192, 0.125, 0.5],
    ['oakDrawer2', { iron: 32 }, 128, 0.25, 0.5],
    ['oakDrawer4', {}, 4096, 0, 0],
    ['oakDrawer4', { iron: 1280 }, 4096, 0.3125, 1],
    ['oakDrawer4', { iron: 64 }, 0, 0, 0],
    ['oakDrawer', { iron: 1024 }, 4096, 0.25, 0.25],
  ])('%s 库存 %j、总容量 %i 时常规显示总量，物流显示最满一格', (type, inventory, cap, total, fullest) => {
    const live = makeBridge();
    live.Game.drawerUnits = () => Object.values(inventory).reduce((sum, n) => sum + n, 0);
    live.Game.drawerCapacity = () => cap;
    const nm = makeMeta('c_drawer', type, 'container', { items: { stale: 4096 } });
    const raw = { id: nm.id, type, dim: nm.dim, inventory };
    const data = computeNodeMeterData(nm, raw, live, nm.dim);
    expect(data).toMatchObject({ primaryKind: 'storage', primaryRatio: total, hasItem: true, itemRatio: fullest });
    expect(resolveTopMeter(data, 'idle', 'normal', fluidCol)?.ratio).toBe(total);
    expect(resolveTopMeter(data, 'idle', 'item', fluidCol)?.ratio).toBe(fullest);
  });

  it('多格抽屉缺少原版 API 时使用实时库存和升级后槽位，缺失时回退到节点数据', () => {
    const legacy = makeBridge();
    legacy.Game.containerSlots = () => 128;
    const nm = makeMeta('c_drawer', 'oakDrawer4', 'container', { items: { iron: 512 } });
    const raw = { id: nm.id, type: nm.gtType, dim: nm.dim, inventory: { coal: 1536, tin: 512, iron: -3 } };
    expect(computeNodeMeterData(nm, raw, legacy, nm.dim)).toMatchObject({ primaryRatio: 0.25, itemRatio: 0.75 });
    expect(computeNodeMeterData(nm, undefined, legacy, nm.dim)).toMatchObject({ primaryRatio: 0.125, itemRatio: 0.5 });
  });

  it('压缩抽屉的常规和物流顶条按实时等价单位计算，容量升级后同步变化', () => {
    const live = makeBridge();
    const inventory = { nugget: 9, ingot: 8, block: 1023 };
    const nm = makeMeta('c_comp', 'oakCompDrawer', 'container', { items: inventory });
    const raw = { id: nm.id, type: nm.gtType, dim: nm.dim, inventory, multiplier: 1 };
    live.Game.drawerUnits = c => {
      expect(c).toBe(raw);
      return 9 + 8 * 9 + 1023 * 81;
    };
    live.Game.drawerCapacity = c => {
      expect(c).toBe(raw);
      return 32 * 64 * 81 * raw.multiplier;
    };

    const data = computeNodeMeterData(nm, raw, live, nm.dim);
    expect(data).toMatchObject({ primaryKind: 'storage', primaryRatio: 0.5, hasItem: true, itemRatio: 0.5 });
    expect(resolveTopMeter(data, 'idle', 'normal', fluidCol)?.ratio).toBe(0.5);
    expect(resolveTopMeter(data, 'idle', 'item', fluidCol)?.ratio).toBe(0.5);

    raw.multiplier = 2;
    expect(computeNodeMeterData(nm, raw, live, nm.dim)).toMatchObject({ primaryRatio: 0.25, itemRatio: 0.25 });
  });

  it.each([
    ['oakCompDrawer', 0, 2048, 0],
    ['oakCompDrawer', 165888, 165888, 1],
    ['oakCompDrawer', 13, 0, 0],
    ['oakDrawer4', 3072, 4096, 0.75],
    ['oakDrawer4', 4097, 4096, 1],
  ] as const)('%s 按原版用量 %i 和容量 %i 限制顶条范围', (type, units, capacity, expected) => {
    const live = makeBridge();
    live.Game.drawerUnits = () => units;
    live.Game.drawerCapacity = () => capacity;
    const nm = makeMeta('c_drawer', type, 'container');
    const raw = { id: nm.id, type, dim: nm.dim };
    const data = computeNodeMeterData(nm, raw, live, nm.dim);
    expect(data).toMatchObject({ primaryRatio: expected, itemRatio: expected });
  });

  it('旧版缺少任一抽屉 API 时按原始件数和槽位回退，不混用两种单位', () => {
    const legacy = makeBridge();
    const nm = makeMeta('c_comp', 'oakCompDrawer', 'container', { items: { block: 1024, ingot: 0, nugget: -1 } });
    const raw = { id: nm.id, type: nm.gtType, dim: nm.dim, inventory: nm.items };
    for (const api of [{}, { drawerCapacity: () => 165888 }, { drawerUnits: () => 82944 }]) {
      const game = { ...legacy.Game, ...api };
      const data = computeNodeMeterData(nm, raw, { ...legacy, Game: game }, nm.dim);
      expect(data).toMatchObject({ primaryRatio: 0.25, itemRatio: 0.25 });
    }
  });

  it('流体 / 物流 Overlay：加工机优先显示流体/物品输出堆积度，无输出槽时回退输入槽', () => {
    const distNm = makeMeta('d_dist', 'lvDistillery', 'device', { lastRecipe: 'r_distill', energy: 8000 });
    const distRaw: GtIdleRawDevice = { id: 'd_dist', type: 'lvDistillery', dim: 'overworld', energy: 8000 };
    const distData = computeNodeMeterData(distNm, distRaw, bridge, 'overworld');
    expect(distData.hasFluid).toBe(true);
    expect(distData.overlayFluidId).toBe('ethylene');
    expect(distData.fluidRatio).toBeCloseTo(4000 / 16000, 4); // 优先取输出流体槽 ethylene，而非更满的输入 oil
    const fluidBar = resolveTopMeter(distData, 'running', 'fluid', fluidCol);
    expect(fluidBar!.ratio).toBeCloseTo(0.25, 4);

    const asmNm = makeMeta('d_job', 'assembler', 'device', { energy: 4500 });
    const asmRaw: GtIdleRawDevice = { id: 'd_job', type: 'assembler', dim: 'overworld', energy: 4500 };
    const asmData = computeNodeMeterData(asmNm, asmRaw, bridge, 'overworld');
    expect(asmData.hasItem).toBe(true);
    expect(asmData.itemRatio).toBeCloseTo(56 / 64, 4); // 1 输出格堆了 56 个 = 87.5%
    const itemBar = resolveTopMeter(asmData, 'running', 'item', fluidCol);
    expect(itemBar!.ratio).toBeCloseTo(56 / 64, 4);
    expect(itemBar!.color[0]).toBeGreaterThan(0.9); // >= 80% 预警黄橙色
    expect(resolveTopMeter(asmData, 'running', 'fluid', fluidCol)).toBeNull(); // 无流体槽的组装机在流体视图不画顶条

    // 锅炉无物品输出槽，在物流 Overlay 下回退展示燃料输入槽（32/64 = 50%）
    const boilerData = computeNodeMeterData(makeMeta('d_b', 'boiler', 'device'), { id: 'd_b', type: 'boiler', dim: 'overworld' }, bridge, 'overworld');
    expect(boilerData.hasItem).toBe(true);
    expect(boilerData.itemRatio).toBeCloseTo(0.5, 4);
  });
});
