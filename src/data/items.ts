import type { ItemDef, VeinTypeDef } from './types';

const D = (id: string, name: string, kind: ItemDef['kind'], desc?: string, extra?: Partial<ItemDef>): ItemDef =>
  ({ id, name, kind, desc, ...extra });

/** 全部物品。id 即纹理键。 */
export const ITEMS: ItemDef[] = [
  // ── 天然原料 ──────────────────────────────────────────
  D('cobblestone', '圆石', 'raw', '最基础的石料，平台与石炉的原料'),
  D('gravel', '沙砾', 'raw', '粉碎后的石料'),
  D('sand', '沙子', 'raw', '烧制玻璃'),
  D('clay', '黏土', 'raw', '耐火砖与砖块的原料'),
  D('flint', '燧石', 'raw', '研磨机的研磨介质'),
  D('stone', '石头', 'raw', '圆石烧制'),
  D('glass', '玻璃', 'raw', '真空管外壳'),
  D('brick', '砖', 'raw', '黏土烧制'),
  D('brick_block', '砖块', 'raw'),

  D('iron_ore', '铁矿石', 'raw', '采矿机从铁矿脉抽取'),
  D('copper_ore', '铜矿石', 'raw'),
  D('tin_ore', '锡矿石', 'raw'),
  D('coal_ore', '煤炭', 'raw', '燃料，也是碳粉来源'),
  D('coal_coke', '焦炭', 'raw', '焦炉产物，比煤更耐烧'),
  D('redstone_ore', '红石矿', 'raw', '红石粉的矿石形态'),
  D('resin', '黏性树脂', 'raw', '橡胶采集器从橡胶矿脉抽取'),

  // 流体
  D('water', '水', 'fluid', '水泵抽取', { fluid: true }),
  D('steam', '蒸汽', 'fluid', '锅炉产出', { fluid: true }),

  // ── 粉 ────────────────────────────────────────────────
  D('iron_dust', '铁粉', 'dust'),
  D('copper_dust', '铜粉', 'dust'),
  D('tin_dust', '锡粉', 'dust'),
  D('coal_dust', '煤粉', 'dust'),
  D('redstone_dust', '红石粉', 'dust'),
  D('bronze_dust', '青铜粉', 'dust'),
  D('steel_dust', '钢粉', 'dust'),

  // ── 锭 ────────────────────────────────────────────────
  D('iron_ingot', '铁锭', 'ingot'),
  D('copper_ingot', '铜锭', 'ingot'),
  D('tin_ingot', '锡锭', 'ingot'),
  D('bronze_ingot', '青铜锭', 'ingot', '蒸汽时代的骨架'),
  D('steel_ingot', '钢锭', 'ingot', '只有砖高炉能炼'),
  D('red_alloy_ingot', '红合金锭', 'ingot'),

  // ── 板 ────────────────────────────────────────────────
  D('iron_plate', '铁板', 'plate'),
  D('copper_plate', '铜板', 'plate'),
  D('tin_plate', '锡板', 'plate'),
  D('bronze_plate', '青铜板', 'plate'),
  D('steel_plate', '钢板', 'plate'),
  D('red_alloy_plate', '红合金板', 'plate'),

  // ── 线 / 棒 / 橡胶 ────────────────────────────────────
  D('copper_wire', '铜线', 'wire'),
  D('tin_wire', '锡线', 'wire'),
  D('red_alloy_wire', '红合金线', 'wire'),
  D('iron_rod', '铁棒', 'wire'),
  D('copper_rod', '铜棒', 'wire'),
  D('insulated_copper_wire', '绝缘铜线', 'wire', '电路的基础'),
  D('rubber_sheet', '橡胶片', 'wire', '绝缘材料'),

  // ── 元件 ──────────────────────────────────────────────
  D('resistor', '电阻', 'component'),
  D('capacitor', '电容', 'component'),
  D('vacuum_tube', '真空管', 'component'),
  D('circuit_board', '电路板', 'component'),
  D('basic_circuit', '基础电子电路', 'component', 'LV 机器的核心元件'),
  D('motor', '电动机', 'component'),
  D('iron_gear', '铁齿轮', 'component'),
  D('bronze_gear', '青铜齿轮', 'component'),
  D('steel_gear', '钢齿轮', 'component'),

  // ── 机壳 / 耐火 ───────────────────────────────────────
  D('bronze_casing', '青铜机壳', 'casing'),
  D('steel_casing', '钢机壳', 'casing'),
  D('lv_casing', 'LV 机壳', 'casing', '钢 + 电路，LV 机器外壳'),
  D('firebrick', '耐火砖', 'casing'),
  D('firebrick_block', '耐火砖块', 'casing'),

  // ── 管道 / 电缆 ───────────────────────────────────────
  D('item_pipe', '物品管道', 'cable'),
  D('steam_pipe', '蒸汽管道', 'cable'),
  D('tin_cable_1x', '锡电缆·1x', 'cable', '1A / 32V'),
  D('tin_cable_2x', '锡电缆·2x', 'cable', '2A / 32V'),
  D('tin_cable_4x', '锡电缆·4x', 'cable', '4A / 32V'),

  // ── 工具 ──────────────────────────────────────────────
  D('hammer', '锤子', 'tool', '把锭敲成板'),
  D('wrench', '扳手', 'tool', '拆装与调整'),
  D('mortar', '研钵', 'tool', '手磨矿石'),
  D('file', '锉刀', 'tool', '手工拉线'),
  D('bronze_prospector', '青铜地质锤', 'tool', '持有即可勘探浅层矿脉（锡/红石/橡胶）'),
  D('steel_prospector', '钢制勘探锤', 'tool', '持有即可勘探湿地林区（高产橡胶与黏土）'),
  D('lv_scanner', 'LV 矿脉扫描仪', 'tool', '持有即可勘探深层岩层（高储量矿脉）'),

  // ── 机器（可部署物） ──────────────────────────────────
  D('miner', '燃煤采矿机', 'machine', '烧煤挖矿，绑定已探明矿脉'),
  D('lv_miner', 'LV 采矿机', 'machine', '吃电，更快'),
  D('water_pump', '水泵', 'machine', '从水层抽水'),
  D('rubber_extractor', '橡胶提取机', 'machine', '从橡胶矿脉抽树脂'),
  D('stone_furnace', '熔炉', 'machine', '最原始的手烧炉'),
  D('steam_boiler', '小型燃煤锅炉', 'machine', '煤 + 水 → 蒸汽'),
  D('steam_furnace', '蒸汽熔炉', 'machine'),
  D('steam_macerator', '蒸汽研磨机', 'machine'),
  D('steam_compressor', '蒸汽压缩机', 'machine'),
  D('steam_alloy_furnace', '蒸汽合金炉', 'machine'),
  D('steam_turbine', 'LV 蒸汽涡轮', 'machine', '蒸汽 → LV 电力'),
  D('battery_buffer', 'LV 电池缓冲', 'machine', '削峰填谷'),
  D('chest', '储物箱', 'machine', '额外缓冲'),
  D('brick_blast_furnace', '砖高炉', 'machine', '3×3×4 多方块，唯一钢源'),
  D('coke_oven', '焦炉', 'machine', '3×3×3 多方块，煤 → 焦炭'),
  D('lv_bender', 'LV 卷板机', 'machine', '1 锭 → 1 板'),
  D('lv_wiremill', 'LV 线材轧机', 'machine', '1 锭 → 2 线'),
  D('lv_alloy_furnace', 'LV 合金炉', 'machine'),
  D('lv_assembler', 'LV 组装机', 'machine', '电路产线的最后一环'),
  D('lv_macerator', 'LV 研磨机', 'machine'),

  D('platform_tile', '平台板块', 'special', '认领一个 16×16 区块'),
];

export const ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(ITEMS.map(i => [i.id, i]));

export function itemName(id: string): string {
  return ITEM_BY_ID[id]?.name ?? id;
}
export function isFluid(id: string): boolean {
  return !!ITEM_BY_ID[id]?.fluid;
}

/** 矿脉类型表 */
export const VEIN_TYPES: VeinTypeDef[] = [
  { id: 'stone',    name: '石料矿脉', item: 'cobblestone', infinite: true, reserve: 0,    weights: [6, 3, 2, 1], color: [0.55, 0.55, 0.58] },
  { id: 'iron',     name: '铁矿脉',   item: 'iron_ore',                     reserve: 6000, weights: [5, 5, 4, 3], color: [0.80, 0.72, 0.66] },
  { id: 'copper',   name: '铜矿脉',   item: 'copper_ore',                   reserve: 6000, weights: [5, 5, 4, 3], color: [0.85, 0.48, 0.28] },
  { id: 'tin',      name: '锡矿脉',   item: 'tin_ore',                      reserve: 4500, weights: [4, 4, 3, 3], color: [0.82, 0.84, 0.88] },
  { id: 'coal',     name: '煤矿脉',   item: 'coal_ore',                     reserve: 9000, weights: [5, 4, 3, 2], color: [0.22, 0.22, 0.24] },
  { id: 'redstone', name: '红石矿脉', item: 'redstone_ore',                 reserve: 3000, weights: [0, 2, 3, 4], color: [0.80, 0.15, 0.15] },
  { id: 'rubber',   name: '橡胶矿脉', item: 'resin',                        reserve: 4000, weights: [0, 2, 3, 3], color: [0.42, 0.30, 0.16] },
  { id: 'clay',     name: '黏土矿脉', item: 'clay',                         reserve: 2500, weights: [3, 3, 2, 2], color: [0.62, 0.55, 0.60] },
  { id: 'sand',     name: '沙矿脉',   item: 'sand',                         reserve: 2500, weights: [3, 3, 2, 2], color: [0.86, 0.80, 0.60] },
];

export const VEIN_BY_ID: Record<string, VeinTypeDef> = Object.fromEntries(VEIN_TYPES.map(v => [v.id, v]));

/** 勘探区（遵循 GTNH 科技锁：持有对应勘探工具即可探索，不靠任务解锁） */
export interface RegionDef {
  id: string;
  name: string;
  desc: string;
  /** 需要持有的勘探工具（背包或任意箱子内） */
  requireItem?: string;
  cooldown: number;
}
export const REGIONS: RegionDef[] = [
  { id: 'surface', name: '表层丘陵', desc: '石、铁、铜、锡、煤为主（初始可探）', cooldown: 20 },
  { id: 'shallow', name: '浅层矿脉', desc: '红石与橡胶开始出现', requireItem: 'bronze_prospector', cooldown: 35 },
  { id: 'wetland', name: '湿地林区', desc: '橡胶与黏土的高产区', requireItem: 'steel_prospector', cooldown: 50 },
  { id: 'deep',     name: '深层岩层', desc: '高储量稀有矿脉', requireItem: 'lv_scanner', cooldown: 70 },
];