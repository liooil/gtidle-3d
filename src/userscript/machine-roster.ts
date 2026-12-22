import type { GtIdleLiveBridge } from './bridge';
import { variantText, type Structure } from './structure-family';

export interface MachineEntry {
  id: string;
  name: string;
  group: string;
  search: string;
}

const excluded = new Set([
  'bucket', 'clayBucket', 'cellUniversalFluid', 'smallBackpack', 'mediumBackpack', 'seedBag', 'rocket', 'endPortal',
]);
const portals = new Set(['portal', 'gardenPortal']);
const passive = new Set(['itemJunction', 'junction', 'fluidJunction', 'pipeWater', 'pipeSteam']);
type Item = GtIdleLiveBridge['ITEMS'][string];

function equipment(id: string, item: Item | undefined) {
  return !excluded.has(id) && (item?.device || item?.container || item?.connector);
}

function singleBlock(game: GtIdleLiveBridge['Game'], id: string, item: Item) {
  if (game && 'isSingleBlockMachine' in game && typeof game.isSingleBlockMachine === 'function') {
    return game.isSingleBlockMachine({ type: id });
  }
  // Older bridges may omit the host's footprint classifier.
  return item.device && !item.container && !item.connector && !passive.has(id);
}

export function machineRoster(bridge: GtIdleLiveBridge): MachineEntry[] {
  const structures = new Map<string, Structure>();
  for (const row of bridge.STRUCTURES ?? []) if (row.out) structures.set(row.out, row);
  const groups: Record<'多方块' | '单方块' | '配套', MachineEntry[]> = { 多方块: [], 单方块: [], 配套: [] };
  for (const [id, item] of Object.entries(bridge.ITEMS ?? {})) {
    const row = structures.get(id);
    if (!row && !equipment(id, item)) continue;
    const group = row || portals.has(id) || item.multiblock || item.cleanroom ? '多方块'
      : singleBlock(bridge.Game, id, item) ? '单方块' : '配套';
    const name = item.name || row?.name || id;
    const search = [id, name, group, item.searchAliases, item.group, item.machineType, item.voltage, item.tier,
      item.container && '容器', item.connector && '连接器', row && variantText(row)].filter(Boolean).join(' ');
    groups[group].push({ id, name, group, search });
  }
  return [...groups.多方块, ...groups.单方块, ...groups.配套];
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
