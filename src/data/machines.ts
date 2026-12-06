import type { MachineDef } from './types';

const M = (m: MachineDef) => m;

/** 所有机器定义。id 与物品 id 一致（hub 除外）。 */
export const MACHINES: MachineDef[] = [
  M({ id: 'hub',               name: '物流中枢', kind: 'hub',       w: 1, d: 1, h: 2, tier: 0, power: 'none',  speed: 1, desc: '全局库存的物理锚点，不可拆' }),

  M({ id: 'miner',             name: '燃煤采矿机', kind: 'miner',   w: 1, d: 1, h: 2, tier: 1, power: 'coal',  speed: 1, desc: '烧煤挖矿；绑定一条已探明矿脉' }),
  M({ id: 'lv_miner',          name: 'LV 电动采矿机', kind: 'miner', w: 1, d: 1, h: 2, tier: 2, power: 'eu',   speed: 1, euIdle: 16, desc: '吃电，速度 2.5 倍' }),
  M({ id: 'water_pump',        name: '水泵', kind: 'pump',          w: 1, d: 1, h: 2, tier: 1, power: 'none',  speed: 1, desc: '从水层抽水，200 mB/t' }),
  M({ id: 'rubber_extractor',  name: '橡胶采集器', kind: 'rubber',  w: 1, d: 1, h: 2, tier: 1, power: 'none',  speed: 1, desc: '绑定橡胶矿脉抽取树脂' }),

  M({ id: 'stone_furnace',     name: '石炉', kind: 'furnace',       w: 1, d: 1, h: 1, tier: 1, power: 'none',  speed: 0.4, desc: '手烧，慢，但不需要任何能源' }),
  M({ id: 'steam_boiler',      name: '蒸汽锅炉', kind: 'boiler',    w: 1, d: 1, h: 2, tier: 1, power: 'none',  speed: 1, desc: '煤 + 水 → 蒸汽 120 mB/t' }),
  M({ id: 'steam_furnace',     name: '蒸汽熔炉', kind: 'furnace',   w: 1, d: 1, h: 2, tier: 1, power: 'steam', speed: 1, desc: '烧蒸汽的熔炉' }),
  M({ id: 'steam_macerator',   name: '蒸汽研磨机', kind: 'macerator', w: 1, d: 1, h: 2, tier: 1, power: 'steam', speed: 1, desc: '矿石 → 双倍粉' }),
  M({ id: 'steam_compressor',  name: '蒸汽压缩机', kind: 'compressor', w: 1, d: 1, h: 2, tier: 1, power: 'steam', speed: 1, desc: '压橡胶、耐火砖' }),
  M({ id: 'steam_alloy_furnace', name: '蒸汽合金炉', kind: 'alloy', w: 1, d: 1, h: 2, tier: 1, power: 'steam', speed: 1, desc: '青铜、红合金' }),
  M({ id: 'steam_turbine',     name: '蒸汽涡轮', kind: 'turbine',   w: 1, d: 1, h: 2, tier: 1, power: 'none',  speed: 1, desc: '100 mB/t 蒸汽 → 64 EU/t' }),

  M({ id: 'battery_buffer',    name: '电池缓冲', kind: 'battery',   w: 1, d: 1, h: 1, tier: 1, power: 'none',  speed: 1, desc: '2000 EU 缓冲，最大充放 2A' }),
  M({ id: 'chest',             name: '储物箱',   kind: 'chest',     w: 1, d: 1, h: 1, tier: 1, power: 'none',  speed: 1, desc: '每格 4000 的额外缓冲' }),
  M({ id: 'brick_blast_furnace', name: '砖高炉', kind: 'blast',     w: 3, d: 3, h: 4, tier: 2, power: 'coal',  speed: 1, desc: '3×3×4 多方块；唯一钢源' }),

  M({ id: 'lv_bender',         name: 'LV 卷板机', kind: 'bender',    w: 1, d: 1, h: 2, tier: 2, power: 'eu', speed: 1, desc: '1 锭 → 1 板' }),
  M({ id: 'lv_wiremill',       name: 'LV 线材轧机', kind: 'wiremill', w: 1, d: 1, h: 2, tier: 2, power: 'eu', speed: 1, desc: '1 锭 → 2 线' }),
  M({ id: 'lv_alloy_furnace',  name: 'LV 合金炉', kind: 'alloy',    w: 1, d: 1, h: 2, tier: 2, power: 'eu',   speed: 1, desc: '比蒸汽版快 1.5 倍' }),
  M({ id: 'lv_assembler',      name: 'LV 组装机', kind: 'assembler', w: 1, d: 1, h: 2, tier: 2, power: 'eu',  speed: 1, desc: '电路产线核心' }),
  M({ id: 'lv_macerator',      name: 'LV 研磨机', kind: 'macerator', w: 1, d: 1, h: 2, tier: 2, power: 'eu',  speed: 1, desc: '比蒸汽版快 1.5 倍' }),
];

export const MACHINE_BY_ID: Record<string, MachineDef> = Object.fromEntries(MACHINES.map(m => [m.id, m]));

/** 机器 id → 物品 id（hub 不可制造） */
export const deployableMachines: string[] = MACHINES.filter(m => m.id !== 'hub').map(m => m.id);
