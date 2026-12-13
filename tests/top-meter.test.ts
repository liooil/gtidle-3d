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

function makeBridge(): Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'> {
  const ITEMS: GtIdleLiveBridge['ITEMS'] = {
    assembler: { name: '基础组装机', device: true, voltage: 1, electricMachine: true, capacity: 10000 },
    batteryBuffer4by4LV: { name: 'LV 电池箱', device: true, voltage: 1, energyStorage: true },
    turbine: { name: 'LV 蒸汽涡轮', device: true, voltage: 1, generatorEut: 32, generatorKind: 'steam' },
    transformerMVLV: { name: 'MV/LV 变压器', device: true, voltage: 2, transformer: true },
    portal: { name: '下界传送门', device: true, manual: true },
    chest: { name: '木箱', container: true, slots: 27 },
    oakDrawer: { name: '橡木抽屉', container: true, slots: 64, drawer: true },
    glassTank: { name: '玻璃储罐', container: true, volume: 16000 },
    boiler: { name: '小型燃煤锅炉', device: true, boiler: true },
  };
  return {
    ITEMS,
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
        if (dev.type === 'assembler' || dev.type === 'turbine') return 10000;
        return 0;
      },
      storage: (id: string) => (id === 'c_chest' ? { used: 24, capacity: 27 } : { used: 0, capacity: 27 }),
      containerSlots: (c: unknown) => {
        const cont = c as GtIdleRawContainer;
        if (cont.type === 'oakDrawer') return 128; // 带 2x 升级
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
          return { slots: [{ fluid: 'steam', n: 8000, capacity: 16000 }], legacy: [] };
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
});
