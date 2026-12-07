import type { RecipeDef, RecipeMachine } from './types';

type Opt = Partial<Pick<RecipeDef, 'steam' | 'eu' | 'tool' | 'bench'>>;

const R = (
  id: string,
  machine: RecipeMachine,
  tier: number,
  input: Record<string, number>,
  output: Record<string, number>,
  seconds: number,
  opt: Opt = {},
): RecipeDef => ({ id, machine, tier, input, output, seconds, ...opt });

const B = (id: string, input: Record<string, number>, output: Record<string, number>, seconds: number, opt: Opt = {}): RecipeDef =>
  R(id, 'bench', 0, input, output, seconds, { bench: true, ...opt });

/** 全部配方。 */
export const RECIPES: RecipeDef[] = [
  // ══════════════ 手搓：工具 ══════════════
  B('bench.hammer',   { iron_ingot: 3 },                      { hammer: 1 }, 5),
  B('bench.wrench',   { iron_ingot: 4 },                      { wrench: 1 }, 5),
  B('bench.mortar',   { flint: 2, cobblestone: 4 },           { mortar: 1 }, 5),
  B('bench.file',     { iron_ingot: 2 },                      { file: 1 }, 5),
  B('bench.bronze_prospector', { bronze_plate: 4, iron_rod: 2 }, { bronze_prospector: 1 }, 12, { tool: 'hammer' }),
  B('bench.steel_prospector',  { steel_plate: 4, iron_rod: 2, redstone_dust: 4 }, { steel_prospector: 1 }, 18, { tool: 'hammer' }),
  B('bench.lv_scanner',        { lv_casing: 1, basic_circuit: 1, copper_wire: 4, glass: 1 }, { lv_scanner: 1 }, 25, { tool: 'wrench' }),

  // ══════════════ 手搓：打火石（燧石打制）══════════════
  B('bench.flint',    { cobblestone: 3 },                     { flint: 1 }, 5, { tool: 'hammer' }),

  // ══════════════ 手搓：铜锡混合粉（青铜的破局路径）══════════════
  // 蒸汽合金炉本身就要青铜，所以必须留一条手工混合 → 熔炼的绕行路线
  B('bench.bronze_dust', { copper_ingot: 3, tin_ingot: 1 },   { bronze_dust: 4 }, 12, { tool: 'mortar' }),

  // ══════════════ 手搓：方块 ══════════════
  B('bench.stone_furnace', { cobblestone: 8 },                { stone_furnace: 1 }, 5),
  B('bench.chest',         { cobblestone: 8 },                { chest: 1 }, 4),
  B('bench.platform',      { cobblestone: 64 },               { platform_tile: 1 }, 20),

  // ══════════════ 手搓：板（锤子，3 锭 → 2 板）══════════════
  B('bench.iron_plate',    { iron_ingot: 3 },      { iron_plate: 2 }, 8,  { tool: 'hammer' }),
  B('bench.copper_plate',  { copper_ingot: 3 },    { copper_plate: 2 }, 8,  { tool: 'hammer' }),
  B('bench.tin_plate',     { tin_ingot: 3 },       { tin_plate: 2 }, 8,  { tool: 'hammer' }),
  B('bench.bronze_plate',  { bronze_ingot: 3 },    { bronze_plate: 2 }, 8,  { tool: 'hammer' }),
  B('bench.steel_plate',   { steel_ingot: 3 },     { steel_plate: 2 }, 10, { tool: 'hammer' }),
  B('bench.red_plate',     { red_alloy_ingot: 3 }, { red_alloy_plate: 2 }, 8, { tool: 'hammer' }),

  // ══════════════ 手搓：齿轮 ══════════════
  B('bench.iron_gear',    { iron_plate: 4 },   { iron_gear: 1 }, 8,  { tool: 'hammer' }),
  B('bench.bronze_gear',  { bronze_plate: 4 }, { bronze_gear: 1 }, 8,  { tool: 'hammer' }),
  B('bench.steel_gear',   { steel_plate: 4 },  { steel_gear: 1 }, 10, { tool: 'hammer' }),

  // ══════════════ 手搓：线（锉刀）══════════════
  B('bench.copper_wire',  { copper_ingot: 1 },    { copper_wire: 1 }, 6, { tool: 'file' }),
  B('bench.tin_wire',     { tin_ingot: 1 },       { tin_wire: 1 }, 6, { tool: 'file' }),
  B('bench.red_wire',     { red_alloy_ingot: 1 }, { red_alloy_wire: 1 }, 6, { tool: 'file' }),
  B('bench.iron_rod',     { iron_ingot: 1 },      { iron_rod: 1 }, 6, { tool: 'file' }),
  B('bench.copper_rod',   { copper_ingot: 1 },    { copper_rod: 1 }, 6, { tool: 'file' }),

  // ══════════════ 手搓：粉（研钵）══════════════
  B('bench.redstone_dust', { redstone_ore: 1 }, { redstone_dust: 4 }, 10, { tool: 'mortar' }),
  B('bench.coal_dust',     { coal_ore: 1 },     { coal_dust: 2 }, 8, { tool: 'mortar' }),
  B('bench.brick_block',   { brick: 4 },        { brick_block: 1 }, 6, { tool: 'hammer' }),

  // ══════════════ 手搓：管道 ══════════════
  B('bench.item_pipe',  { tin_plate: 1 },    { item_pipe: 4 }, 6, { tool: 'hammer' }),
  B('bench.steam_pipe', { bronze_plate: 1 }, { steam_pipe: 2 }, 6, { tool: 'hammer' }),

  // ══════════════ 手搓：电缆（需橡胶）══════════════
  B('bench.cable_1x', { tin_wire: 2, rubber_sheet: 1 }, { tin_cable_1x: 2 }, 8),
  B('bench.cable_2x', { tin_wire: 4, rubber_sheet: 1 }, { tin_cable_2x: 2 }, 10),
  B('bench.cable_4x', { tin_wire: 8, rubber_sheet: 2 }, { tin_cable_4x: 2 }, 14),

  // ══════════════ 手搓：绝缘 / 元件（对齐 GTNH 基础电路链）══════════════
  B('bench.insulated_wire', { copper_wire: 1, rubber_sheet: 1 }, { insulated_copper_wire: 1 }, 8),
  B('bench.resistor',       { copper_wire: 1, coal_dust: 1 },    { resistor: 2 }, 8),
  B('bench.capacitor',      { tin_plate: 1, redstone_dust: 1, rubber_sheet: 1 }, { capacitor: 1 }, 10),
  B('bench.vacuum_tube',    { glass: 1, copper_wire: 2, iron_rod: 1 }, { vacuum_tube: 2 }, 12),
  B('bench.circuit_board',  { copper_plate: 1, rubber_sheet: 1 }, { circuit_board: 1 }, 10),
  B('bench.basic_circuit',  { circuit_board: 1, resistor: 2, vacuum_tube: 2, red_alloy_wire: 2 }, { basic_circuit: 1 }, 25),
  B('bench.motor',          { iron_rod: 2, insulated_copper_wire: 2, iron_ingot: 1 }, { motor: 1 }, 15),

  // ══════════════ 手搓：机壳 ══════════════
  B('bench.bronze_casing', { bronze_plate: 8 }, { bronze_casing: 1 }, 10, { tool: 'hammer' }),
  B('bench.steel_casing',  { steel_plate: 8 },  { steel_casing: 1 }, 12, { tool: 'hammer' }),
  B('bench.lv_casing',     { steel_plate: 8, basic_circuit: 1 }, { lv_casing: 1 }, 20, { tool: 'hammer' }),
  B('bench.firebrick',     { clay: 2, brick: 1 }, { firebrick: 2 }, 8, { tool: 'mortar' }),
  B('bench.firebrick_block', { firebrick: 4 },  { firebrick_block: 1 }, 6, { tool: 'hammer' }),

  // ══════════════ 手搓：机器 ══════════════
  B('bench.miner',        { iron_plate: 4, iron_gear: 1 }, { miner: 1 }, 15, { tool: 'hammer' }),
  B('bench.water_pump',   { bronze_casing: 1, bronze_gear: 1, steam_pipe: 2 }, { water_pump: 1 }, 20, { tool: 'wrench' }),
  B('bench.rubber_extractor', { bronze_casing: 1, bronze_gear: 1, mortar: 1 }, { rubber_extractor: 1 }, 20, { tool: 'wrench' }),
  B('bench.steam_boiler', { bronze_plate: 6, bronze_gear: 1, firebrick: 2 }, { steam_boiler: 1 }, 20, { tool: 'hammer' }),
  B('bench.steam_furnace',{ bronze_casing: 1, bronze_gear: 1, steam_pipe: 2, firebrick: 2 }, { steam_furnace: 1 }, 20, { tool: 'wrench' }),
  B('bench.steam_macerator', { bronze_casing: 1, bronze_gear: 1, flint: 2, steam_pipe: 2 }, { steam_macerator: 1 }, 20, { tool: 'wrench' }),
  B('bench.steam_compressor', { bronze_casing: 1, bronze_gear: 1, iron_plate: 2, steam_pipe: 2 }, { steam_compressor: 1 }, 20, { tool: 'wrench' }),
  B('bench.steam_alloy', { bronze_casing: 1, bronze_gear: 1, firebrick: 4, steam_pipe: 2 }, { steam_alloy_furnace: 1 }, 20, { tool: 'wrench' }),
  B('bench.steam_turbine', { bronze_casing: 1, bronze_gear: 1, tin_cable_1x: 2, steam_pipe: 2 }, { steam_turbine: 1 }, 20, { tool: 'wrench' }),
  B('bench.battery',      { lv_casing: 1, capacitor: 2, tin_cable_1x: 2 }, { battery_buffer: 1 }, 20, { tool: 'wrench' }),
  B('bench.coke_oven', { firebrick_block: 4, firebrick: 8, brick_block: 4 }, { coke_oven: 1 }, 30, { tool: 'hammer' }),
  B('bench.blast_furnace',{ firebrick_block: 8, firebrick: 8, iron_plate: 4, brick_block: 4 }, { brick_blast_furnace: 1 }, 30, { tool: 'hammer' }),

  // ══════════════ 手搓：LV 机器 ══════════════
  B('bench.lv_bender',    { lv_casing: 1, motor: 1, basic_circuit: 1, iron_plate: 2 }, { lv_bender: 1 }, 30, { tool: 'wrench' }),
  B('bench.lv_wiremill',  { lv_casing: 1, motor: 1, basic_circuit: 1, copper_wire: 2 }, { lv_wiremill: 1 }, 30, { tool: 'wrench' }),
  B('bench.lv_alloy',     { lv_casing: 1, motor: 1, basic_circuit: 1, firebrick: 2 }, { lv_alloy_furnace: 1 }, 30, { tool: 'wrench' }),
  B('bench.lv_assembler', { lv_casing: 1, motor: 2, basic_circuit: 2 }, { lv_assembler: 1 }, 30, { tool: 'wrench' }),
  B('bench.lv_macerator', { lv_casing: 1, motor: 1, basic_circuit: 1, flint: 2 }, { lv_macerator: 1 }, 30, { tool: 'wrench' }),
  B('bench.lv_miner',     { lv_casing: 1, motor: 1, basic_circuit: 1, iron_plate: 4 }, { lv_miner: 1 }, 30, { tool: 'wrench' }),

  // ══════════════ 石炉 / 蒸汽熔炉 ══════════════
  R('furnace.iron_ore',   'furnace', 1, { iron_ore: 1 },   { iron_ingot: 1 }, 10, { steam: 15, eu: 16 }),
  R('furnace.copper_ore', 'furnace', 1, { copper_ore: 1 }, { copper_ingot: 1 }, 10, { steam: 15, eu: 16 }),
  R('furnace.tin_ore',    'furnace', 1, { tin_ore: 1 },    { tin_ingot: 1 }, 10, { steam: 15, eu: 16 }),
  R('furnace.iron_dust',  'furnace', 1, { iron_dust: 1 },  { iron_ingot: 1 }, 8,  { steam: 15, eu: 16 }),
  R('furnace.copper_dust','furnace', 1, { copper_dust: 1 }, { copper_ingot: 1 }, 8, { steam: 15, eu: 16 }),
  R('furnace.tin_dust',   'furnace', 1, { tin_dust: 1 },   { tin_ingot: 1 }, 8,   { steam: 15, eu: 16 }),
  R('furnace.bronze_dust','furnace', 1, { bronze_dust: 1 }, { bronze_ingot: 1 }, 8, { steam: 15, eu: 16 }),
  R('furnace.steel_dust', 'furnace', 1, { steel_dust: 1 }, { steel_ingot: 1 }, 10, { steam: 15, eu: 16 }),
  R('furnace.clay',       'furnace', 1, { clay: 1 },       { brick: 1 }, 8,      { steam: 10, eu: 10 }),
  R('furnace.cobble',     'furnace', 1, { cobblestone: 1 }, { stone: 1 }, 6,     { steam: 10, eu: 10 }),
  R('furnace.sand',       'furnace', 1, { sand: 1 },       { glass: 1 }, 8,      { steam: 10, eu: 10 }),
  R('furnace.rubber',     'furnace', 1, { resin: 2 },      { rubber_sheet: 1 }, 8, { steam: 10, eu: 10 }),

  // ══════════════ 研磨机 ══════════════
  R('macerator.iron',   'macerator', 1, { iron_ore: 1 },   { iron_dust: 2 }, 10, { steam: 20, eu: 16 }),
  R('macerator.copper', 'macerator', 1, { copper_ore: 1 }, { copper_dust: 2 }, 10, { steam: 20, eu: 16 }),
  R('macerator.tin',    'macerator', 1, { tin_ore: 1 },    { tin_dust: 2 }, 10, { steam: 20, eu: 16 }),
  R('macerator.coal',   'macerator', 1, { coal_ore: 1 },   { coal_dust: 2 }, 8,  { steam: 20, eu: 16 }),
  R('macerator.redstone','macerator', 1, { redstone_ore: 1 }, { redstone_dust: 6 }, 10, { steam: 20, eu: 16 }),
  R('macerator.bronze', 'macerator', 1, { bronze_ingot: 1 }, { bronze_dust: 1 }, 8, { steam: 20, eu: 16 }),
  R('macerator.steel',  'macerator', 1, { steel_ingot: 1 }, { steel_dust: 1 }, 10, { steam: 20, eu: 16 }),
  R('macerator.cobble', 'macerator', 1, { cobblestone: 1 }, { sand: 1 }, 6,      { steam: 20, eu: 16 }),
  R('macerator.stone',  'macerator', 1, { stone: 1 },       { gravel: 1 }, 6,    { steam: 20, eu: 16 }),

  // ══════════════ 压缩机 ══════════════
  R('compressor.rubber',    'compressor', 1, { resin: 2 }, { rubber_sheet: 3 }, 6, { steam: 25, eu: 20 }),
  R('compressor.firebrick', 'compressor', 1, { clay: 2, brick: 1 }, { firebrick: 3 }, 8, { steam: 25, eu: 20 }),

  // ══════════════ 合金炉 ══════════════
  R('alloy.bronze',    'alloy', 1, { copper_ingot: 3, tin_ingot: 1 }, { bronze_ingot: 4 }, 12, { steam: 25, eu: 20 }),
  R('alloy.red_alloy', 'alloy', 1, { copper_ingot: 4, redstone_dust: 1 }, { red_alloy_ingot: 2 }, 12, { steam: 25, eu: 20 }),

  // ══════════════ 焦炉（GT Coke Oven）══════════════
  R('coke.coal', 'coke', 1, { coal_ore: 1 }, { coal_coke: 1 }, 60),

  // ══════════════ 砖高炉（无可替代）══════════════
  R('blast.steel',      'blast', 2, { iron_ingot: 2, coal_ore: 1 }, { steel_ingot: 1 }, 60),
  R('blast.steel_coke', 'blast', 2, { iron_ingot: 2, coal_coke: 1 }, { steel_ingot: 1 }, 40),
  R('blast.steel_dust', 'blast', 2, { steel_dust: 1, coal_ore: 1 }, { steel_ingot: 1 }, 20),

  // ══════════════ LV 卷板机 ══════════════
  R('bender.iron',   'bender', 2, { iron_ingot: 1 },   { iron_plate: 1 }, 8, { eu: 16 }),
  R('bender.copper', 'bender', 2, { copper_ingot: 1 }, { copper_plate: 1 }, 8, { eu: 16 }),
  R('bender.tin',    'bender', 2, { tin_ingot: 1 },    { tin_plate: 1 }, 8, { eu: 16 }),
  R('bender.bronze', 'bender', 2, { bronze_ingot: 1 }, { bronze_plate: 1 }, 8, { eu: 16 }),
  R('bender.steel',  'bender', 2, { steel_ingot: 1 },  { steel_plate: 1 }, 10, { eu: 20 }),
  R('bender.red',    'bender', 2, { red_alloy_ingot: 1 }, { red_alloy_plate: 1 }, 8, { eu: 16 }),

  // ══════════════ LV 线材轧机 ══════════════
  R('wiremill.copper', 'wiremill', 2, { copper_ingot: 1 },    { copper_wire: 2 }, 8, { eu: 16 }),
  R('wiremill.tin',    'wiremill', 2, { tin_ingot: 1 },       { tin_wire: 2 }, 8, { eu: 16 }),
  R('wiremill.red',    'wiremill', 2, { red_alloy_ingot: 1 }, { red_alloy_wire: 2 }, 8, { eu: 16 }),
  R('wiremill.iron',   'wiremill', 2, { iron_ingot: 1 },      { iron_rod: 2 }, 8, { eu: 16 }),

  // ══════════════ LV 组装机 ══════════════
  R('assembler.insulated_wire', 'assembler', 2, { copper_wire: 1, rubber_sheet: 1 }, { insulated_copper_wire: 2 }, 6, { eu: 16 }),
  R('assembler.resistor',       'assembler', 2, { copper_wire: 1, coal_dust: 1 }, { resistor: 4 }, 6, { eu: 16 }),
  R('assembler.vacuum_tube',    'assembler', 2, { glass: 1, copper_wire: 2, iron_rod: 1 }, { vacuum_tube: 2 }, 8, { eu: 16 }),
  R('assembler.circuit_board',  'assembler', 2, { copper_plate: 1, rubber_sheet: 1 }, { circuit_board: 2 }, 8, { eu: 16 }),
  R('assembler.basic_circuit',  'assembler', 2, { circuit_board: 1, resistor: 2, vacuum_tube: 2, red_alloy_wire: 2 }, { basic_circuit: 1 }, 10, { eu: 24 }),
  R('assembler.motor',          'assembler', 2, { iron_rod: 2, insulated_copper_wire: 2, iron_ingot: 1 }, { motor: 1 }, 12, { eu: 24 }),
  R('assembler.lv_casing',      'assembler', 2, { steel_plate: 8, basic_circuit: 1 }, { lv_casing: 1 }, 20, { eu: 24 }),
  R('assembler.tin_cable_1x',   'assembler', 2, { tin_wire: 2, rubber_sheet: 1 }, { tin_cable_1x: 4 }, 8, { eu: 16 }),
  R('assembler.item_pipe',      'assembler', 2, { tin_plate: 1 }, { item_pipe: 8 }, 6, { eu: 16 }),
];

export const RECIPE_BY_ID: Record<string, RecipeDef> = Object.fromEntries(RECIPES.map(r => [r.id, r]));

/** 按机器 kind 索引 */
export const RECIPES_BY_MACHINE: Record<string, RecipeDef[]> = (() => {
  const out: Record<string, RecipeDef[]> = {};
  for (const r of RECIPES) {
    (out[r.machine] ??= []).push(r);
  }
  return out;
})();

/** 产出某物品的所有配方 */
export const RECIPES_FOR_OUTPUT: Record<string, RecipeDef[]> = (() => {
  const out: Record<string, RecipeDef[]> = {};
  for (const r of RECIPES) {
    for (const id of Object.keys(r.output)) {
      (out[id] ??= []).push(r);
    }
  }
  return out;
})();