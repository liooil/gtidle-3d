import { ITEMS } from '../data/items';
import { MACHINE_BY_ID } from '../data/machines';
import type { VeinType } from '../data/types';

export const SAVE_VERSION = 2;

export type Medium = 'item' | 'fluid' | 'power';

export type MachineStatus =
  | 'idle' | 'running' | 'stalled' | 'no-power' | 'no-input'
  | 'output-full' | 'depleted' | 'no-vein' | 'no-recipe' | 'off';

export interface Machine {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: 0 | 1 | 2 | 3;
  recipe: string | null;
  auto: boolean;
  progress: number;
  inBuf: Record<string, number>;
  outBuf: Record<string, number>;
  vein: string | null;
  tripped: boolean;
  tripReason: string | null;
  status: MachineStatus;
  /** 锅炉燃烧剩余 tick */
  burn: number;
  /** 通用计数器（采矿机计件等） */
  counter: number;
  /** 上 tick 实际处理速度（用于 UI 显示） */
  throughput: number;
}

export interface Wire {
  id: string;
  /** 物品/流体管道为有向边 a → b；电力电缆为无向电网连接 */
  a: string;
  b: string;
  medium: Medium;
  /** power: 电缆物品 id；item/fluid: 管道物品 id */
  material: string;
  tripped?: boolean;
  tripReason?: string | null;
  /** 走夹层（z = -1） */
  level?: number;
  /** 流体/物品传输预算（不存档） */
  acc?: number;
}

export interface Vein {
  id: string;
  type: VeinType;
  item: string;
  total: number;
  remaining: number;
  infinite: boolean;
  region: string;
  discoveredAt: number;
}

export interface RegionState {
  id: string;
  cooldownUntil: number;
  prospects: number;
}

export interface GameState {
  version: number;
  tick: number;
  chunks: string[];
  machines: Machine[];
  wires: Wire[];
  /** 玩家随身背包（手搓/建造同时自动汇总所有储物箱库存） */
  inventory: Record<string, number>;
  veins: Vein[];
  regions: RegionState[];
  quests: Record<string, number>;
  stats: {
    everOwned: Record<string, number>;
    produced: Record<string, number>;
    powerGenerated: number;
    prospects: number;
    wired: number;
    maxSteam: number;
  };
  nextId: number;
}

export const ITEM_CAP = 64;
export const FLUID_CAP = 8000;
export const CHEST_CAP = 4000;

export function isFluidItem(id: string): boolean {
  return ITEMS.some(i => i.id === id && !!i.fluid);
}

export function capFor(type: string, item: string): number {
  const def = MACHINE_BY_ID[type];
  if (def?.kind === 'chest') return CHEST_CAP;
  return isFluidItem(item) ? FLUID_CAP : ITEM_CAP;
}

export function newMachine(id: string, type: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): Machine {
  return {
    id, type, x, y, rot,
    recipe: null, auto: true, progress: 0,
    inBuf: {}, outBuf: {}, vein: null, tripped: false, tripReason: null,
    status: 'idle', burn: 0, counter: 0, throughput: 0,
  };
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function createGameState(): GameState {
  // 开局放置一个普通可拆的储物箱在 (7, 7)，玩家可自由用作初始缓冲或拆掉重排
  const startChest = newMachine('m0', 'chest', 7, 7);
  startChest.outBuf['coal_ore'] = 16;
  const machines: Machine[] = [startChest];
  const veins: Vein[] = [
    { id: 'v1', type: 'stone', item: 'cobblestone', total: 0, remaining: 0, infinite: true, region: 'surface', discoveredAt: 0 },
    { id: 'v2', type: 'iron', item: 'iron_ore', total: 6000, remaining: 6000, infinite: false, region: 'surface', discoveredAt: 0 },
    { id: 'v3', type: 'copper', item: 'copper_ore', total: 6000, remaining: 6000, infinite: false, region: 'surface', discoveredAt: 0 },
    { id: 'v4', type: 'coal', item: 'coal_ore', total: 9000, remaining: 9000, infinite: false, region: 'surface', discoveredAt: 0 },
  ];
  return {
    version: SAVE_VERSION,
    tick: 0,
    chunks: ['0,0'],
    machines,
    wires: [],
    inventory: {
      hammer: 1, wrench: 1, mortar: 1, file: 1,
      cobblestone: 32, iron_ingot: 4, item_pipe: 12,
      miner: 1, stone_furnace: 1, chest: 1,
    },
    veins,
    regions: [
      { id: 'surface', cooldownUntil: 0, prospects: 0 },
      { id: 'shallow', cooldownUntil: 0, prospects: 0 },
      { id: 'wetland', cooldownUntil: 0, prospects: 0 },
      { id: 'deep', cooldownUntil: 0, prospects: 0 },
    ],
    quests: {},
    stats: { everOwned: {}, produced: {}, powerGenerated: 0, prospects: 0, wired: 0, maxSteam: 0 },
    nextId: 1,
  };
}

/** 深拷贝（存档/测试用） */
export function cloneState(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s));
}
