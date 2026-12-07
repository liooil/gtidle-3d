import type { ItemDef } from './types';

/** GT 材质配色（近似 GT5U 的 Material 颜色） */
export const MATERIAL_COLOR: Record<string, string> = {
  iron: '#d8d8d8',
  copper: '#e0732b',
  tin: '#dfe6ee',
  bronze: '#c87b37',
  steel: '#8a97a5',
  red_alloy: '#bf3b34',
  redstone: '#cc2222',
  coal: '#37373a',
  rubber: '#3b3b3b',
  clay: '#9c8e94',
  sand: '#dcc893',
  stone: '#7e7e82',
  glass: '#b0d6e0',
  flint: '#6a6a6e',
  resin: '#c48c36',
  water: '#3a74be',
  steam: '#ced6de',
};

const PREFIXES = ['red_alloy', 'redstone', 'rubber', 'bronze', 'steel', 'copper', 'iron', 'tin', 'coal', 'clay', 'sand', 'stone', 'glass', 'flint', 'resin'];

function materialOf(id: string): string {
  for (const p of PREFIXES) if (id.startsWith(p)) return MATERIAL_COLOR[p];
  return '#b9c3d1';
}

/** 物品 → GT 材质形状 + 颜色。返回 null 表示用程序化贴图兜底。 */
export function gtIcon(item: ItemDef): { shape: string; color: string } | null {
  const id = item.id;
  if (item.kind === 'machine') return null; // 机器用合成面
  if (item.kind === 'tool') return null;
  if (id.endsWith('_ingot')) return { shape: 'ingot', color: materialOf(id) };
  if (id.endsWith('_dust')) return { shape: 'dust', color: materialOf(id) };
  if (id.endsWith('_plate')) return { shape: 'plate', color: materialOf(id) };
  if (id.endsWith('_gear')) return { shape: 'gear', color: materialOf(id) };
  if (id.endsWith('_wire')) return { shape: 'stick', color: materialOf(id) };
  if (id.endsWith('_rod')) return { shape: 'stick', color: materialOf(id) };
  if (id.endsWith('_ore')) return { shape: 'oreRaw', color: materialOf(id) };
  switch (id) {
    case 'copper_wire': case 'tin_wire': case 'red_alloy_wire': case 'iron_rod':
      return { shape: 'stick', color: materialOf(id) };
    case 'insulated_copper_wire': return { shape: 'stick', color: '#c85a2a' };
    case 'cobblestone': return { shape: 'oreRaw', color: '#6c6c72' };
    case 'stone': return { shape: 'oreRaw', color: '#84848a' };
    case 'gravel': return { shape: 'dust', color: '#7e7a76' };
    case 'sand': return { shape: 'dust', color: '#dcc893' };
    case 'clay': return { shape: 'dust', color: '#9c8e94' };
    case 'flint': return { shape: 'gem', color: '#6a6a6e' };
    case 'glass': return { shape: 'gem', color: '#b0d6e0' };
    case 'resin': return { shape: 'nugget', color: '#c48c36' };
    case 'rubber_sheet': return { shape: 'plate', color: '#4a4a4a' };
    case 'firebrick': return { shape: 'plate', color: '#a05a44' };
    case 'firebrick_block': return { shape: 'plate', color: '#8f4f3c' };
    case 'brick': return { shape: 'ingot', color: '#a6543e' };
    case 'brick_block': return { shape: 'plate', color: '#9c4e3a' };
    case 'bronze_casing': case 'steel_casing': case 'lv_casing':
      return { shape: 'plate', color: materialOf(id) };
    default:
      return null;
  }
}

/** 机壳贴图用哪个 GT 机壳 */
export const CASING_TILE: Record<string, string> = {
  bronze_casing: 'casing:bronze:side',
  steel_casing: 'casing:steel:side',
  lv_casing: 'casing:lv:side',
};
