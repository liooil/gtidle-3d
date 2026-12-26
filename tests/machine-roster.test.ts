import { describe, expect, it, vi } from 'vitest';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';
import { machineRoster, ownedMachineIds } from '../src/userscript/machine-roster';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';
import { albumPlayback } from '../src/userscript/album-stage';
import { ATLAS_UV } from '../src/userscript/atlas-uv';
import { positions } from '../src/userscript/portrait-positions';

function host(ITEMS: GtIdleLiveBridge['ITEMS'], state: object = {}, api: object = {}) {
  return { ITEMS, Game: { state, ...api } } as unknown as GtIdleLiveBridge;
}

const wireless = [
  'wirelessChargerLV', 'wirelessChargerMV', 'wirelessChargerHV', 'wirelessChargerEV', 'wirelessChargerIV',
  'wirelessChargerLuV', 'wirelessChargerZPM', 'wirelessChargerUV', 'wirelessChargerUHV', 'hvMicrowaveTransmitter',
];

const storage = [
  'largeChest', 'patternChest', 'glassTank', 'copperChest', 'ironChest', 'steelChest',
  'goldChest', 'diamondChest', 'crystalChest', 'obsidianChest', 'darkSteelChest', 'dirtChest',
];

describe('machineRoster', () => {
  it.each(['chest', ...storage])('keeps %s independent even in a stored container', id => {
    const items = Object.fromEntries(['chest', ...storage].map(k => [k, { container: true, name: '箱-' + k }]));
    const bridge = host(items, { containers: [{ type: 'other', inventory: { [id]: 1 } }] });
    const owned = ownedMachineIds(bridge);
    const lit = machineRoster(bridge).filter(row => row.members.some(m => owned.has(m)));
    expect(lit.map(row => row.members)).toEqual([[id]]);
    expect(lit[0].search).toContain('箱-' + id);
    expect(lit[0].name).toBe('箱-' + id);
    expect(GTIDLE_SPECS[id].category).toBe('container');
  });

  it('fixes all 102 portraits in order regardless of host inventory and classification', () => {
    const expected = [
      'portal steamPurifier steamPresser distillationTower rcBoilerLPSolid36 rcTank_aluminium_9x7 gardenPortal',
      'forestry_farm_large steamSeparator largeChemicalReactor mvKanthalBlastFurnace cleanroom steamBlender largeSteamTurbine steamPump',
      'brickBlast steamGrinder vacuumFreezer hpSteamFuser smeltery oilCracker implosionCompressor hpSteamSquasher cokeOven collector steamOven',
      'lvArcFurnace lvRockBreaker lvElectrolyzer lvFermenter lvChemicalBath lvPolarizer lvFormingPress lvLaserEngraver lvCombustionGenerator lvCutter lvSifter lvThermalCentrifuge lvWiremill lvFluidSolidifier lvOven lvRecycler lvBrewery lvScanner',
      'transformerMVLV batteryBuffer4by4LV forestry_fermenter lvLathe fuseBox assembler lvFluidHeater lvBender lvGasTurbine lvElectromagneticSeparator lvFluidCanner lvFluidExtractor lvCanner lvExtruder lvMatterAmplifier lvUnpackager automationChestBufferLV automationItemDistributorLV',
      'toolStation partBuilder stencilTable forestry_beehouse forestry_carpenter forestry_fabricator solarBoiler cauldron bench furnace extractor lvMiner lvPrinter trashItem automationFilterLV chest oakDrawer4 bronzeDrum',
    ].join(' ').split(' ');
    const rows = machineRoster(host({ chest: { container: true }, pipe: { connector: true } }));
    expect(rows).toHaveLength(102);
    expect(rows.map(r => r.id)).toEqual([...expected, ...wireless, ...storage]);
    // The retired static sheet covers only the original entries.
    expect(Object.keys(positions).sort()).toEqual([...expected].sort());
    for (const [x, y, w, h, sx, sy] of Object.values(positions)) {
      expect(Math.min(x, y, sx, sy)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x + w, sx + w)).toBeLessThanOrEqual(2560);
      expect(y + h).toBeLessThanOrEqual(1440);
      expect(sy + h).toBeLessThanOrEqual(2400);
    }
    expect(rows.slice(0, 26).every(r => r.group === '多方块')).toBe(true);
    expect(rows.slice(26).every(r => r.group === '单方块')).toBe(true);
  });

  it.each(wireless)('lights only the collected %s and maps its original work material', id => {
    const bridge = host(Object.fromEntries(wireless.map(k => [k, { device: true }])), { inventory: { [id]: 1 } });
    const owned = ownedMachineIds(bridge);
    const rows = machineRoster(bridge).filter(r => r.members.some(m => owned.has(m)));
    expect(rows.map(r => r.members)).toEqual([[id]]);
    const charger = id.startsWith('wirelessCharger');
    const spec = GTIDLE_SPECS[id];
    expect(spec).toMatchObject({ w: 1, d: 1, h: 1, category: 'machine', tier: charger ? wireless.indexOf(id) + 2 : 4,
      tileKey: charger ? 'gt_wireless_charger' : 'gt_microtransmitter_hv' });
    expect(albumPlayback(id, spec.tileKey, false)).toBe('idle');
    expect(albumPlayback(id, spec.tileKey, true)).toBe('loop');
    for (const face of ['front', 'top', 'side']) {
      const key = 'm:' + spec.tileKey + ':' + face;
      expect(ATLAS_UV.uv[key]).toBeDefined();
      if (!charger || face === 'front') {
        expect(ATLAS_UV.animations[key + ':active']).toMatchObject(charger
          ? { count: 16, ticks: 2 } : { count: 4, ticks: 4 });
      }
    }
  });

  it('lights one portrait per family without replacing the raw owned IDs', () => {
    const pairs = [
      ['steamPurifier', 'hpSteamPurifier'], ['hpSteamSquasher', 'steamSquasher'],
      ['rcBoilerLPSolid36', 'rcBoilerHPLiquid18'], ['rcTank_aluminium_9x7', 'rcTank_iron_3x4'],
      ['forestry_farm_large', 'forestry_farm_small'], ['mvKanthalBlastFurnace', 'electricBlastFurnace'],
      ['lvArcFurnace', 'hvArcFurnace'], ['lvScanner', 'mvScanner'], ['assembler', 'hvAssembler'],
      ['transformerMVLV', 'transformerLVULV'], ['batteryBuffer4by4LV', 'batteryBuffer1by1HV'],
      ['automationFilterLV', 'automationFilterULV'], ['forestry_beehouse', 'forestry_apiary'],
      ['solarBoiler', 'hpSolarBoiler'], ['extractor', 'hpExtractor'], ['furnace', 'autoFurnace'],
      ['oakDrawer4', 'oakDrawer2'], ['bronzeDrum', 'steelDrum'],
    ];
    const ids = [...pairs.map(([, id]) => id), 'mvArcFurnace'];
    const bridge = host(Object.fromEntries(ids.map(id => [id, { device: true }])),
      { inventory: Object.fromEntries(ids.map(id => [id, 1])) });
    const owned = ownedMachineIds(bridge);
    expect(owned).toEqual(new Set(ids));
    const lit = machineRoster(bridge).filter(r => r.members.some(id => owned.has(id)));
    expect(lit).toHaveLength(pairs.length);
    for (const [slot, id] of pairs) expect(lit.find(r => r.id === slot)?.members).toContain(id);
  });

  it('uses real steam generators for the large turbine and indexes variant names, aliases and structures', () => {
    const bridge = host({
      largeSteamTurbine: { name: '大型蒸汽涡轮' }, turbine: { device: true }, mvSteamTurbine: { device: true },
      hvSteamTurbine: { name: 'HV 蒸汽涡轮', device: true, searchAliases: '蒸汽轮机' },
      hvGasTurbine: { device: true }, mvKanthalBlastFurnace: { name: '工业高炉', device: true },
    }, { devices: [{ type: 'hvSteamTurbine' }] });
    bridge.STRUCTURES = [{ id: 'build_lv', out: 'electricBlastFurnace', name: '两个能源仓' }];
    const rows = machineRoster(bridge);
    const turbine = rows.find(r => r.id === 'largeSteamTurbine')!;
    expect(turbine.members).toEqual(['turbine', 'mvSteamTurbine', 'hvSteamTurbine']);
    expect(turbine.name).toBe('大型蒸汽涡轮');
    for (const term of ['大型蒸汽涡轮', 'hvSteamTurbine', 'HV 蒸汽涡轮', '蒸汽轮机']) expect(turbine.search).toContain(term);
    const owned = ownedMachineIds(bridge);
    expect(rows.filter(r => r.members.some(id => owned.has(id)))).toEqual([turbine]);
    const blast = rows.find(r => r.id === 'mvKanthalBlastFurnace')!;
    for (const term of ['build_lv', '两个能源仓', '白铜']) expect(blast.search).toContain(term);
  });

  it('keeps unrelated functions separate even when the host shares a machineType', () => {
    const ids = ['mvCanner', 'hvFluidCanner', 'hvFluidExtractor', 'forestry_fermenter', 'mvFermenter',
      'hvGasTurbine', 'automationTypeFilterLV', 'batteryCharger4by4LV', 'trashGas', 'patternChest',
      'oakCompDrawer', 'macerator', 'itemJunction', 'lvPlasmaArcFurnace'];
    const rows = machineRoster(host({
      ...Object.fromEntries(ids.map(id => [id, { device: true }])),
      lvOven: { device: true, machineType: 'lvElectricFurnace' },
      lvElectricFurnace: { device: true, machineType: 'lvElectricFurnace' },
      automationFilterHV: { name: '高压物品过滤器' },
    }));
    expect(Object.fromEntries(rows.filter(r => r.members.length).map(r => [r.id, r.members]))).toEqual({
      lvCanner: ['mvCanner'], lvFluidCanner: ['hvFluidCanner'], lvFluidExtractor: ['hvFluidExtractor'],
      forestry_fermenter: ['forestry_fermenter'], lvFermenter: ['mvFermenter'],
      lvGasTurbine: ['hvGasTurbine'], lvOven: ['lvOven'], patternChest: ['patternChest'],
    });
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
