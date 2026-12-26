import type { GtIdleLiveBridge } from './bridge';
import { variantText, type Structure } from './structure-family';

export interface MachineEntry {
  id: string;
  name: string;
  group: string;
  search: string;
  members: string[];
}

const excluded = new Set([
  'bucket', 'clayBucket', 'cellUniversalFluid', 'smallBackpack', 'mediumBackpack', 'seedBag', 'rocket', 'endPortal',
]);
type Item = GtIdleLiveBridge['ITEMS'][string];

function equipment(id: string, item: Item | undefined) {
  return !excluded.has(id) && (item?.device || item?.container || item?.connector);
}

// Portrait order and group are fixed, independent of the host catalog and footprint.
const multi = [
  'portal', 'steamPurifier', 'steamPresser', 'distillationTower', 'rcBoilerLPSolid36', 'rcTank_aluminium_9x7',
  'gardenPortal', 'forestry_farm_large', 'steamSeparator', 'largeChemicalReactor', 'mvKanthalBlastFurnace',
  'cleanroom', 'steamBlender', 'largeSteamTurbine', 'steamPump', 'brickBlast', 'steamGrinder', 'vacuumFreezer',
  'hpSteamFuser', 'smeltery', 'oilCracker', 'implosionCompressor', 'hpSteamSquasher', 'cokeOven', 'collector',
  'steamOven',
];
const single = [
  'lvArcFurnace', 'lvRockBreaker', 'lvElectrolyzer', 'lvFermenter', 'lvChemicalBath', 'lvPolarizer',
  'lvFormingPress', 'lvLaserEngraver', 'lvCombustionGenerator', 'lvCutter', 'lvSifter', 'lvThermalCentrifuge',
  'lvWiremill', 'lvFluidSolidifier', 'lvOven', 'lvRecycler', 'lvBrewery', 'lvScanner', 'transformerMVLV',
  'batteryBuffer4by4LV', 'forestry_fermenter', 'lvLathe', 'fuseBox', 'assembler', 'lvFluidHeater', 'lvBender',
  'lvGasTurbine', 'lvElectromagneticSeparator', 'lvFluidCanner', 'lvFluidExtractor', 'lvCanner', 'lvExtruder',
  'lvMatterAmplifier', 'lvUnpackager', 'automationChestBufferLV', 'automationItemDistributorLV', 'toolStation',
  'partBuilder', 'stencilTable', 'forestry_beehouse', 'forestry_carpenter', 'forestry_fabricator', 'solarBoiler',
  'cauldron', 'bench', 'furnace', 'extractor', 'lvMiner', 'lvPrinter', 'trashItem', 'automationFilterLV', 'chest',
  'oakDrawer4', 'bronzeDrum',
  'wirelessChargerLV', 'wirelessChargerMV', 'wirelessChargerHV', 'wirelessChargerEV', 'wirelessChargerIV',
  'wirelessChargerLuV', 'wirelessChargerZPM', 'wirelessChargerUV', 'wirelessChargerUHV', 'hvMicrowaveTransmitter',
  'largeChest', 'patternChest', 'glassTank', 'copperChest', 'ironChest', 'steelChest',
  'goldChest', 'diamondChest', 'crystalChest', 'obsidianChest', 'darkSteelChest', 'dirtChest',
];

// Match model series, not recipe machineType (e.g. Oven shares ElectricFurnace).
const variants: Record<string, string[]> = {
  steamPurifier: ['hpSteamPurifier'], steamPresser: ['hpSteamPresser'],
  steamSeparator: ['hpSteamSeparator'], steamBlender: ['hpSteamBlender'],
  steamPump: ['hpSteamPump'], steamGrinder: ['hpSteamGrinder'],
  hpSteamFuser: ['steamFuser'], hpSteamSquasher: ['steamSquasher'],
  forestry_farm_large: ['forestry_farm_small', 'forestry_farm_medium'],
  mvKanthalBlastFurnace: ['electricBlastFurnace', 'mvBlastFurnace', 'hvBlastFurnace', 'hvKanthalBlastFurnace'],
  // The large turbine is only a portrait in this host, not a buildable structure.
  largeSteamTurbine: ['turbine', 'mvSteamTurbine', 'hvSteamTurbine'],
  transformerMVLV: ['transformerLVULV'],
  assembler: ['mvAssembler', 'hvAssembler'],
  forestry_beehouse: ['forestry_apiary'], solarBoiler: ['hpSolarBoiler'],
  furnace: ['autoFurnace'], extractor: ['hpExtractor'],
  oakDrawer4: ['oakDrawer', 'oakDrawer2'], bronzeDrum: ['steelDrum'],
};

function alternatives(id: string, catalog: string[]) {
  if (id.startsWith('lv')) return ['mv', 'hv'].map(tier => tier + id.slice(2));
  if (id.startsWith('automation')) return ['ULV', 'MV', 'HV'].map(tier => id.slice(0, -2) + tier);
  if (id === 'rcBoilerLPSolid36') return catalog.filter(k => /^rcBoiler(LP|HP)(Solid|Liquid)\d+$/.test(k));
  if (id === 'rcTank_aluminium_9x7') return catalog.filter(k => /^rcTank_[a-z]+_\d+x\d+$/.test(k));
  if (id === 'batteryBuffer4by4LV') return catalog.filter(k => /^batteryBuffer\d+by\d+(ULV|LV|MV|HV)$/.test(k));
  return variants[id] ?? [];
}

export function machineRoster(bridge: GtIdleLiveBridge): MachineEntry[] {
  const items = bridge.ITEMS ?? {};
  const structures = new Map<string, Structure>();
  for (const row of bridge.STRUCTURES ?? []) if (row.out) structures.set(row.out, row);
  const catalog = [...new Set([...Object.keys(items), ...structures.keys()])];
  function entry(id: string, group: string): MachineEntry {
    const name = items[id]?.name || structures.get(id)?.name || id;
    const members = [...new Set([id, ...alternatives(id, catalog)])]
      .filter(key => equipment(key, items[key]) || structures.has(key));
    const terms = [...new Set([id, ...members])].map(key => {
      const item = items[key], row = structures.get(key);
      return [key, item?.name, item?.searchAliases, item?.group, item?.machineType, item?.voltage, item?.tier,
        item?.container && '容器', item?.connector && '连接器', row && variantText(row)].filter(Boolean).join(' ');
    }).join(' ');
    return { id, name, group, members, search: group + ' ' + terms };
  }
  return [...multi.map(id => entry(id, '多方块')), ...single.map(id => entry(id, '单方块'))];
}

export function ownedMachineIds(bridge: GtIdleLiveBridge): Set<string> {
  const owned = new Set<string>();
  const state = bridge.Game?.state;
  if (!state) return owned;
  const structures = new Set(bridge.STRUCTURES?.map(row => row.out));
  const add = (id: string) => {
    if (id && (equipment(id, bridge.ITEMS?.[id]) || structures.has(id))) owned.add(id);
  };
  const collect = (inventory: unknown) => {
    if (!inventory || typeof inventory !== 'object') return;
    for (const [id, n] of Object.entries(inventory)) {
      if (Number.isSafeInteger(n) && n > 0) add(id);
    }
  };
  // Stored machines are entities too. Read raw stock across all dimensions once;
  // count() can expose virtual stock and storageCells() can rewrite the save.
  collect(state.inventory);
  for (const device of state.devices ?? []) add(device.type);
  for (const container of state.containers ?? []) {
    add(container.type);
    collect(container.inventory);
  }
  return owned;
}
