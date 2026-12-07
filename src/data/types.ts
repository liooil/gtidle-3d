// 共享数据类型：物品、配方、机器、矿脉

export type ItemKind =
  | 'raw' | 'dust' | 'ingot' | 'plate' | 'wire'
  | 'component' | 'casing' | 'cable' | 'tool'
  | 'machine' | 'fluid' | 'special';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  desc?: string;
  /** 图集纹理键，默认 = id */
  tex?: string;
  /** 是否可作为流体参与物流（水/蒸汽） */
  fluid?: boolean;
}

export type MachineKind =
  | 'hub' | 'miner' | 'pump' | 'rubber' | 'furnace'
  | 'macerator' | 'compressor' | 'alloy' | 'bender'
  | 'wiremill' | 'assembler' | 'blast' | 'coke'
  | 'boiler' | 'turbine' | 'battery' | 'chest';

export type PowerType = 'none' | 'coal' | 'steam' | 'eu';

export interface MachineDef {
  id: string;
  name: string;
  kind: MachineKind;
  /** footprint 尺寸（格） */
  w: number;
  d: number;
  /** 视觉高度（格） */
  h: number;
  /** 1 = 蒸汽时代，2 = LV */
  tier: number;
  power: PowerType;
  /** 处理速度倍率：秒数 = recipe.seconds / speed */
  speed: number;
  /** 机器自身固定消耗（与配方无关） */
  steamIdle?: number;
  euIdle?: number;
  desc: string;
}

export type RecipeMachine = MachineKind | 'bench';

export interface RecipeDef {
  id: string;
  /** 在哪种机器上跑 */
  machine: RecipeMachine;
  /** 需要的机器 tier（1 蒸汽，2 LV） */
  tier: number;
  input: Record<string, number>;
  output: Record<string, number>;
  /** 基础秒数（speed = 1.0 时） */
  seconds: number;
  /** 蒸汽配方：mB/t */
  steam?: number;
  /** EU 配方：EU/t */
  eu?: number;
  /** 需要的工具（库存里有即可，不消耗） */
  tool?: string;
  /** 手搓（bench）配方 */
  bench?: boolean;
}

export type VeinType =
  | 'iron' | 'copper' | 'tin' | 'coal' | 'redstone'
  | 'rubber' | 'clay' | 'sand' | 'stone';

export interface VeinTypeDef {
  id: VeinType;
  name: string;
  /** 产出的物品 */
  item: string;
  /** 无限矿脉（石料） */
  infinite?: boolean;
  /** 建议储量 */
  reserve: number;
  /** 每个勘探区出现的权重 */
  weights: [number, number, number, number];
  color: [number, number, number];
}

export interface WireMedium { kind: 'item' | 'fluid' | 'power'; }