import { describe, expect, it, vi } from 'vitest';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';
import { machineRoster, ownedMachineIds } from '../src/userscript/machine-roster';

function host(ITEMS: GtIdleLiveBridge['ITEMS'], state: object = {}, api: object = {}) {
  return { ITEMS, Game: { state, ...api } } as unknown as GtIdleLiveBridge;
}

describe('machineRoster', () => {
  it('uses structure outputs, both portals and the host classifier, never merging model variants', () => {
    const shared = { name: '工业高炉', device: true, machineType: 'electricBlastFurnace' };
    const isSingleBlockMachine = vi.fn(({ type }: { type: string }) => type === 'furnace');
    const bridge = host({
      furnace: { device: true, name: '熔炉', searchAliases: '烧制', tier: 'LV' },
      helper: { device: true }, chest: { container: true }, pipe: { connector: true },
      electricBlastFurnace: shared, mvBlastFurnace: shared, portal: { device: true }, gardenPortal: { device: true },
    }, {}, { isSingleBlockMachine });
    bridge.STRUCTURES = [
      { id: 'build_lv', out: 'electricBlastFurnace', name: '两个能源仓' },
      { id: 'build_mv', out: 'mvBlastFurnace', blocked: true },
    ];
    const rows = machineRoster(bridge);
    expect(rows.map(r => [r.id, r.group])).toEqual([
      ['electricBlastFurnace', '多方块'], ['mvBlastFurnace', '多方块'], ['portal', '多方块'], ['gardenPortal', '多方块'],
      ['furnace', '单方块'], ['helper', '配套'], ['chest', '配套'], ['pipe', '配套'],
    ]);
    expect(isSingleBlockMachine).toHaveBeenCalledWith({ type: 'furnace' });
    expect(rows[0].search).toContain('build_lv');
    expect(rows[0].search).toContain('两个能源仓');
    for (const field of ['furnace', '熔炉', '单方块', '烧制', 'LV']) expect(rows[4].search).toContain(field);
  });

  it('falls back to item flags without optional APIs and excludes non-machine items', () => {
    const excluded = ['bucket', 'clayBucket', 'cellUniversalFluid', 'smallBackpack', 'mediumBackpack',
      'seedBag', 'rocket', 'endPortal'];
    const bridge = host({
      ...Object.fromEntries(excluded.map(id => [id, { device: true, container: true }])),
      iron: { name: '铁' }, cleanroom: { device: true, cleanroom: true }, tank: { container: true, multiblock: true },
      crusher: { device: true }, pipeSteam: { device: true }, itemJunction: { device: true },
    });
    expect(machineRoster(bridge).map(r => [r.id, r.group])).toEqual([
      ['cleanroom', '多方块'], ['tank', '多方块'], ['crusher', '单方块'], ['pipeSteam', '配套'], ['itemJunction', '配套'],
    ]);
    expect(ownedMachineIds(bridge)).toEqual(new Set());
  });
});

describe('ownedMachineIds', () => {
  it('reads current entities and inventory across dimensions once, without virtual stock or save changes', () => {
    const count = vi.fn(() => Infinity), storageCells = vi.fn();
    const scan = vi.fn(() => 2);
    const inventory = Object.freeze({ get pipe() { return scan(); }, iron: 8, empty: 0, fake: Infinity });
    const state = Object.freeze({
      mode: 'sandbox', inventory, history: { old: 1 }, unlocked: ['old'],
      devices: [
        { type: 'furnace', deployed: false, storage: 'inventory' },
        { type: 'crusher', deployed: false, storage: 'c1', dim: 'nether' },
        { type: 'portal', deployed: true, dim: 'overworld' }, { type: 'portal', deployed: true, dim: 'nether' },
        { type: 'gardenPortal', deployed: true },
      ],
      containers: [
        { id: 'c1', type: 'chest', deployed: true, dim: 'nether', inventory: { pump: 1, old: -1 } },
        { type: 'tank', deployed: false, storage: 'inventory' },
        { type: 'smallBackpack', inventory: { mixer: 1 } },
      ],
    });
    const devices = ['furnace', 'crusher', 'portal', 'gardenPortal', 'pump', 'mixer', 'empty', 'fake', 'old'];
    const bridge = host({
      ...Object.fromEntries(devices.map(id => [id, { device: true }])),
      chest: { container: true }, tank: { container: true }, smallBackpack: { container: true },
      pipe: { connector: true }, iron: {},
    }, state, { count, storageCells });
    expect(ownedMachineIds(bridge)).toEqual(new Set([
      'pipe', 'furnace', 'crusher', 'portal', 'gardenPortal', 'chest', 'pump', 'tank', 'mixer',
    ]));
    expect(scan).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
    expect(storageCells).not.toHaveBeenCalled();
  });

  it('removes a machine after the last copy disappears, even if its history remains', () => {
    const state = { devices: [{ type: 'furnace', deployed: true }], history: { furnace: 1 } };
    const bridge = host({ furnace: { device: true } }, state);
    expect(ownedMachineIds(bridge).has('furnace')).toBe(true);
    state.devices.pop();
    expect(ownedMachineIds(bridge).has('furnace')).toBe(false);
  });
});
