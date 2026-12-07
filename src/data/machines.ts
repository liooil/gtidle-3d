import type { MachineDef } from './types';

const M = (m: MachineDef) => m;

/**
 * 机器定义。尺寸与用途按 GTNH 对齐：
 * - 单方块机器 = 1×1×1（GT5U 单方块机器均为 1×1×1）
 * - 砖高炉 Bricked Blast Furnace = 3×3×4（顶部中央为空心烟囱）
 * - 焦炉 Coke Oven = 3×3×3
 */
export const MACHINES: MachineDef[] = [
  M({ id: 'hub', name: '物流中枢', kind: 'hub', w: 1, d: 1, h: 2, tier: 0, power: 'none', speed: 1,
      desc: '本作自有：全局库存的物理锚点，不可拆' }),

  // ── 蒸汽时代（Bronze Tier） ─────────────────────────
  M({ id: 'miner', name: '燃煤采矿机', kind: 'miner', w: 1, d: 1, h: 1, tier: 1, power: 'coal', speed: 1,
      desc: '本作简化：GTNH 的采矿机是 LV 机械，这里前置为燃煤版（烧煤或焦炭）以支撑蒸汽开局' }),
  M({ id: 'water_pump', name: '水泵', kind: 'pump', w: 1, d: 1, h: 1, tier: 1, power: 'none', speed: 1,
      desc: '本作简化：GT 的 Pump 需要 EU，这里免费抽水 200 mB/t 以支撑蒸汽开局' }),
  M({ id: 'rubber_extractor', name: '橡胶提取机', kind: 'rubber', w: 1, d: 1, h: 1, tier: 1, power: 'none', speed: 1,
      desc: '本作自有：绑定橡胶林节点抽取黏性树脂（使用 GT Extractor 外观）' }),
  M({ id: 'stone_furnace', name: '熔炉', kind: 'furnace', w: 1, d: 1, h: 1, tier: 1, power: 'none', speed: 0.4,
      desc: '原版熔炉：GTNH 前期起手设备，慢但无需蒸汽或电力' }),

  M({ id: 'steam_boiler', name: '小型燃煤锅炉', kind: 'boiler', w: 1, d: 1, h: 1, tier: 1, power: 'none', speed: 1,
      desc: 'GT Small Coal Boiler（青铜砖壳）：煤/焦炭 + 水 → 蒸汽 120 mB/t' }),
  M({ id: 'steam_furnace', name: '蒸汽熔炉', kind: 'furnace', w: 1, d: 1, h: 1, tier: 1, power: 'steam', speed: 1,
      desc: 'GT Steam Furnace（青铜机壳）' }),
  M({ id: 'steam_macerator', name: '蒸汽研磨机', kind: 'macerator', w: 1, d: 1, h: 1, tier: 1, power: 'steam', speed: 1,
      desc: 'GT Steam Macerator（青铜机壳）：矿石 → 双倍粉' }),
  M({ id: 'steam_compressor', name: '蒸汽压缩机', kind: 'compressor', w: 1, d: 1, h: 1, tier: 1, power: 'steam', speed: 1,
      desc: 'GT Steam Compressor（青铜机壳）：压橡胶片、耐火砖' }),
  M({ id: 'steam_alloy_furnace', name: '蒸汽合金炉', kind: 'alloy', w: 1, d: 1, h: 1, tier: 1, power: 'steam', speed: 1,
      desc: 'GT Steam Alloy Smelter（青铜机壳）：青铜、红合金' }),

  // ── 多方块 ──────────────────────────────────────────
  M({ id: 'coke_oven', name: '焦炉', kind: 'coke', w: 3, d: 3, h: 3, tier: 1, power: 'none', speed: 1,
      desc: 'GT Coke Oven，3×3×3 多方块：煤炭 → 焦炭（双倍燃烧时长，砖高炉炼钢更快）' }),
  M({ id: 'brick_blast_furnace', name: '砖高炉', kind: 'blast', w: 3, d: 3, h: 4, tier: 2, power: 'none', speed: 1,
      desc: 'GT Bricked Blast Furnace，3×3×4 多方块：铁锭 + 煤/焦炭 → 钢锭' }),

  // ── LV 时代（32V） ──────────────────────────────────
  M({ id: 'steam_turbine', name: 'LV 蒸汽涡轮', kind: 'turbine', w: 1, d: 1, h: 1, tier: 2, power: 'none', speed: 1,
      desc: 'GT Basic Steam Turbine（LV）：64 mB/t 蒸汽 → 32 EU/t（1A @ 32V）' }),
  M({ id: 'battery_buffer', name: 'LV 电池缓冲', kind: 'battery', w: 1, d: 1, h: 1, tier: 2, power: 'none', speed: 1,
      desc: 'GT Battery Buffer 4×LV：4000 EU 缓冲，最大充放 4A @ 32V' }),
  M({ id: 'chest', name: '储物箱', kind: 'chest', w: 1, d: 1, h: 1, tier: 1, power: 'none', speed: 1,
      desc: 'GT Chest Buffer：每格 4000 容量的中转缓冲' }),
  M({ id: 'lv_macerator', name: 'LV 研磨机', kind: 'macerator', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1.5,
      desc: 'GT Basic Macerator（LV 机壳），速度 1.5×' }),
  M({ id: 'lv_alloy_furnace', name: 'LV 合金炉', kind: 'alloy', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1.5,
      desc: 'GT Basic Alloy Smelter（LV 机壳），速度 1.5×' }),
  M({ id: 'lv_bender', name: 'LV 卷板机', kind: 'bender', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1,
      desc: 'GT Basic Bending Machine：1 锭 → 1 板' }),
  M({ id: 'lv_wiremill', name: 'LV 线材轧机', kind: 'wiremill', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1,
      desc: 'GT Basic Wiremill：1 锭 → 2 线' }),
  M({ id: 'lv_assembler', name: 'LV 组装机', kind: 'assembler', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1,
      desc: 'GT Basic Assembling Machine：自动化电阻/真空管/电路板/基础电子电路' }),
  M({ id: 'lv_miner', name: 'LV 采矿机', kind: 'miner', w: 1, d: 1, h: 1, tier: 2, power: 'eu', speed: 1, euIdle: 16,
      desc: 'GT Basic Miner（LV）：16 EU/t，速度 2.5×' }),
];

export const MACHINE_BY_ID: Record<string, MachineDef> = Object.fromEntries(MACHINES.map(m => [m.id, m]));

/** 机器 id → 物品 id（hub 不可制造） */
export const deployableMachines: string[] = MACHINES.filter(m => m.id !== 'hub').map(m => m.id);
