import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/live-types';

// Type declarations only. Each script captures its own host functions.
export type GtosHost = Pick<GtIdleLiveBridge, 'Game' | 'ui' | 'ITEMS' | 'RECIPES' | 'RECIPE_BY_ID' |
  'STRUCTURES' | 'EDITION' | 'runGTOS' | 'render' | 'notify'>;
export type Result = ReturnType<NonNullable<GtIdleLiveBridge['runGTOS']>> & { close?: boolean };
export type Items = GtIdleLiveBridge['ITEMS'];
export type Counts = Record<string, number>;
export type Quantity = (value: string | number, max?: number, min?: number) => number;
export type Define = (usage: string, description: string) => void;

export interface Entity {
  id: string;
  type: string;
  status?: string;
  order?: { automatic?: boolean; recipe: string; mode: string; remaining: number };
  active?: unknown;
  queue?: unknown[];
  config?: { counts?: Counts; cleanroom?: string; item?: string; fluid?: string };
  itemBuffer?: { in: Counts; out: Counts };
  buffer: Counts;
  casting?: unknown;
  portFilters?: Record<string, unknown>;
}

export interface Pool {
  id: string;
  name: string;
  table: [string, number][];
  defaultItem?: string;
  infinite?: boolean;
}

export interface CommandState {
  [key: string]: unknown;
  mode: string;
  history: Counts;
  nativeStarter?: number;
  timeBottle: { seconds: number; rate: number };
  environment: { elapsed: number; weather: string };
  space?: { phase: string; moonLanded: boolean };
  stats: Counts;
  settings: { gatherTools?: Partial<Record<'pick' | 'axe' | 'shovel' | 'sword' | 'bucket', string>> };
  pools: Record<string, { item: string; n: number; work: number }>;
  inventory: Counts;
  tools: Counts;
  toolCharge?: Counts;
  bookmarks?: { items: string[]; recipes: string[] };
  jobs: { id: string; recipe: string; remaining: number; machines: string[] }[];
  devices: Entity[];
  groups: { members: string[] }[];
  containers: { id: string; type: string; storage?: string; dim?: string; content?: { id: string }; fluids?: Counts }[];
}

interface Milestone {
  id: string; title: string; desc: string; main?: boolean; optional?: boolean; done: boolean; ready: boolean;
  requires: string[];
  goals: { id: string; label: string; done: boolean }[];
}

export interface CraftPlan {
  ready: boolean;
  completed: boolean;
  steps: { recipe: string; n: number }[];
  missing: { id: string; n: number; unit: string; reason: string }[];
  pending: { recipe: string; batches: number; reason: string }[];
  errors: string[];
}

export interface Requirement { id: string; n: number; have: number }
export interface Position { x: number; y: number }
interface Hazard extends Position {
  type: string; w: number; h: number; r: number; until: number;
  startAngle: number; sweep: number; birth: number; length: number; width: number;
}
export interface Arena {
  player: Position & { r: number; invuln: number };
  bounds: Position & { w: number; h: number };
  time: number;
  bullets: (Position & { vx: number; vy: number; r: number })[];
  hazards: Hazard[];
  warnings: Hazard[];
}

// Shared 0.13.11/12 surface. Newer features are detected on the live host.
type SharedMethods = Required<Pick<GtIdleLiveBridge['Game'],
  'save' | 'setDimension' | 'dimensions' | 'count' | 'craft' |
  'recipeMachineTypes' | 'craftError' | 'structureInputs' | 'machineRecipes' | 'storageCells' |
  'machineItemCells' | 'splitStorageCell' | 'putStorageCellInMachine' | 'discard' | 'isBucket' |
  'useBucketOnMachine' | 'useBucketOnContainer' | 'useFluidCellOnContainer' | 'useFluidCellOnMachine' |
  'ports' | 'boardBounds' | 'pack' | 'dismantle'>>;

export interface CommandGame extends SharedMethods {
  state: CommandState;
  inspectSave?(raw: string): unknown;
  autoCraftPlan(id: string, batches: number, dim: string): CraftPlan;
  autoCraft(id: string, batches: number, dim: string): CraftPlan;
  progression(): { nodes: Milestone[]; completed: number; total: number; next: Milestone | null };
  inventory(dim: string): Counts;
  allFluid(dim: string): Counts;
  unlocked(dim: string): boolean;
  pools(dim: string): Pool[];
  pool(dim: string, pid: string): CommandState['pools'][string];
  gather(dim: string, pid: string, tool: string): boolean;
  forestryGatherTool?(item: string): string | null;
  skip(dim: string, pid: string): void;
  defaultResource(dim: string, pid: string): void;
  probe(dim: string, pid: string, item: string | null): void;
  setTimeRate(rate: number): number;
  node(id: string): Entity | null;
  storage(id: string, dim: string): { used: number; slots: number };
  storagePools(dim: string): { id: string }[];
  storedCount(item: string, source: string, dim: string): number;
  transfer(item: string, n: number, from: string, to: string, dim: string, instance?: string): void;
  takeMachineItem(id: string, side: string, item: string, n: number): void;
  automaticOnlyMachine(type: string): boolean;
  cancel(id: string): void;
  cancelJob(id: string): void;
  smelteryInfo(id: string): object;
  installSmeltery(id: string, kind: string, slot?: number): void;
  fillSmelteryLava(id: string, bucket?: string): void;
  putSmelterySlot(id: string, kind: string, slot: number, storage: string, source: number): void;
  takeSmelterySlot(id: string, kind: string, slot: number): void;
  runSmelteryFaucet(id: string, slot: number, auto: boolean): void;
  selectSmelteryMetal(id: string, metal: string): void;
  tinkersTools(): { id: string; type: string; durability: number; maxDurability: number }[];
  repairTinker(id: string, mode?: string): void;
  portLimits(id: string): { key: string; count: number; max: number }[];
  configureNode(id: string, config: Entity['config']): void;
  configureToolPort(id: string, port: string, action: string, value: unknown): { message: string };
  editPortalPort(id: string, port: { kind: string; direction: string; fluid?: string } | null, remove?: string): void;
  growBoard(dim: string, side: string): void;
  boardGrowthInfo(dim: string, side: string): unknown;
  electricDeviceInfo(device: Entity): unknown;
  wirelessInfo?(device: Entity): { target?: Entity; distance: number; loss: number; delivered: number };
  wirelessTargets?(device: Entity): Entity[];
  wirelessChargerInfo?(device: Entity): { mode: string; distance: number; charged: number; status: string };
  setTransformer(id: string, from: number, to: number): void;
  installBattery(id: string, item: string, n: number): void;
  removeBattery(id: string, item: string): void;
  installFuse(id: string, item: string): void;
  removeFuse(id: string): void;
  spaceAssemblyInfo(): { bench: boolean; padCount: number; pad: Requirement[]; rocketCount: number; rocket: Requirement[]; fuel: number };
  spaceState(): { padInstalled: boolean; rocketInstalled: boolean; fuel: number; height: number; moonLanded: boolean; phase: string };
  launchRequirements(): Requirement[];
  assembleSpace(action: string): void;
  launchMoon(): void;
  witherBattleInfo(): { active: boolean; phase: string; round: number; hp: number; playerHp: number; elapsed: number; arena: Arena };
  summonWither(): void;
  witherBattleAction(action: string): void;
  attackWither(tool: string): void;
  stepWitherBattle(dt: number, input?: Position): void;
}

export interface CommandApi {
  game: CommandGame;
  items: Items;
  recipes: GtIdleRecipe[];
  structures: NonNullable<GtIdleLiveBridge['STRUCTURES']>;
  version: string;
  ui: GtIdleLiveBridge['ui'];
  dimension(id: string): void;
  gtos(line: string): Result;
}
