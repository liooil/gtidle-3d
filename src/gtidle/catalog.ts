import { boilerSizes, boilerShape } from '../core/industrial';
import { patterns } from '../core/structures';

export interface GtIdleVisualSpec {
  name: string;
  w: number;
  d: number;
  h: number;
  /** 视觉层级：0 石器/工具, 1 蒸汽/青铜, 2 LV, 3 MV, 4 HV … 10 UHV */
  tier: number;
  /** 对应的图集机器键（m:<key>:*）或多方块键（mb:<key>:*） */
  tileKey: string;
  modelKey?: string;
  gauges?: number;
  multiblock?: boolean;
  /** EBF 中间层线圈贴图键 */
  coilKey?: string;
  /** 类别标签 */
  category: 'machine' | 'generator' | 'container' | 'multiblock' | 'misc';
}

const S = (
  name: string,
  tileKey: string,
  tier: number,
  category: GtIdleVisualSpec['category'],
  w = 1,
  d = 1,
  h = 1,
  extra?: { multiblock?: boolean; coilKey?: string; modelKey?: string },
): GtIdleVisualSpec => ({ name, tileKey, tier, category, w, d, h, ...extra });

/**
 * GTIdle 设备与容器类型 → 3D 尺寸、材质、中文名映射表（对齐 GTNH 真实方块体积）。
 */
export const GTIDLE_SPECS: Record<string, GtIdleVisualSpec> = {
  // ── 石器 / 匠魂 / 基础（使用 MC 原版 & 非 GT 模组材质）──
  bench: S('工作台', 'mc_bench', 0, 'misc'),
  furnace: S('熔炉', 'stone_furnace', 0, 'machine'),
  stencilTable: S('模具桌', 'mc_stencil_table', 0, 'misc'),
  partBuilder: S('部件加工台', 'mc_part_builder', 0, 'misc'),
  toolStation: S('工具装配台', 'mc_tool_station', 0, 'misc'),
  cauldron: S('炼药锅', 'mc_cauldron', 0, 'misc'),
  smeltery: S('匠魂冶炼炉', 'mc_smeltery', 1, 'multiblock', 3, 3, 3, { multiblock: true }),
  portal: S('下界传送门', 'mc_nether_portal', 1, 'misc', 4, 1, 5, {modelKey:'portal'}),
  gardenPortal: S('花园传送门', 'mc_garden_portal', 2, 'misc', 4, 1, 5, {modelKey:'gardenPortal'}),
  trashItem: S('物品垃圾桶', 'mc_trash_item', 1, 'container'),
  trashFluid: S('流体垃圾桶', 'mc_trash_fluid', 1, 'container'),
  trashGas: S('气体排放口', 'mc_trash_fluid', 2, 'container'),
  forestry_beehouse: S('蜂箱', 'mc_beehouse', 1, 'misc'),
  forestry_carpenter: S('木工机', 'mc_carpenter', 2, 'machine'),

  // ── 蒸汽时代 ──
  boiler: S('小型燃煤锅炉', 'steam_boiler', 1, 'generator'),
  hpSolarBoiler: S('高压太阳能锅炉', 'gt_hp_solar', 1, 'generator'),
  smelter: S('蒸汽合金炉', 'steam_alloy_furnace', 1, 'machine'),
  macerator: S('蒸汽研磨机', 'steam_macerator', 1, 'machine'),
  compressor: S('蒸汽压缩机', 'steam_compressor', 1, 'machine'),
  extractor: S('蒸汽提取机', 'rubber_extractor', 1, 'machine'),
  collector: S('RC 集水器', 'mc_rc_water_tank', 1, 'multiblock', 3, 3, 3, { multiblock: true }),
  cokeOven: S('焦炉', 'coke_oven', 1, 'multiblock', 3, 3, 3, { multiblock: true }),
  brickBlast: S('砖高炉', 'brick_blast_furnace', 1, 'multiblock', 3, 3, 4, { multiblock: true }),
  hpSteamGrinder: S('高压大型蒸汽研磨机', 'gt_steam_grinder', 2, 'multiblock', 3, 3, 3, { multiblock: true }),

  // ── LV（32V）──
  turbine: S('LV 蒸汽涡轮', 'steam_turbine', 2, 'generator'),
  lvCombustionGenerator: S('LV 内燃发电机', 'gt_diesel_lv', 2, 'generator'),
  batteryBuffer4by4LV: S('LV 电池箱 (4×4)', 'battery_buffer', 2, 'generator'),
  lvWiremill: S('LV 线材轧机', 'lv_wiremill', 2, 'machine'),
  lvBender: S('LV 卷板机', 'lv_bender', 2, 'machine'),
  assembler: S('LV 组装机', 'lv_assembler', 2, 'machine'),
  lvAlloySmelter: S('LV 合金炉', 'lv_alloy_furnace', 2, 'machine'),
  lvMacerator: S('LV 研磨机', 'lv_macerator', 2, 'machine'),
  lvMiner: S('LV 采矿机', 'lv_miner', 2, 'machine'),
  lvCentrifuge: S('LV 离心机', 'gt_centrifuge_lv', 2, 'machine'),
  lvElectrolyzer: S('LV 电解机', 'gt_electrolyzer_lv', 2, 'machine'),
  lvChemicalReactor: S('LV 化学反应器', 'gt_chemical_reactor_lv', 2, 'machine'),
  lvFluidExtractor: S('LV 流体提取机', 'gt_fluid_extractor_lv', 2, 'machine'),
  lvBrewery: S('LV 酿造机', 'gt_brewery_lv', 2, 'machine'),
  lvElectricFurnace: S('LV 电炉', 'gt_electric_furnace_lv', 2, 'machine'),
  lvDistillery: S('LV 蒸馏室', 'gt_distillery_lv', 2, 'machine'),
  lvFluidCanner: S('LV 流体装罐机', 'gt_fluid_canner_lv', 2, 'machine'),
  lvCanner: S('LV 装罐机', 'gt_canner_lv', 2, 'machine'),
  pumpLV: S('LV 电动泵', 'gt_pump_lv', 2, 'machine'),
  lvCircuitAssembler: S('LV 电路组装机', 'gt_circuit_assembler_lv', 2, 'machine'),
  lvPolarizer: S('LV 磁化机', 'gt_polarizer_lv', 2, 'machine'),
  lvLathe: S('LV 车床', 'gt_lathe_lv', 2, 'machine'),
  lvOreWasher: S('LV 洗矿机', 'gt_ore_washer_lv', 2, 'machine'),
  lvForgeHammer: S('LV 锻造锤', 'gt_forge_hammer_lv', 2, 'machine'),
  lvMixer: S('LV 搅拌机', 'gt_mixer_lv', 2, 'machine'),
  lvSifter: S('LV 筛矿机', 'gt_sifter_lv', 2, 'machine'),
  lvCutter: S('LV 切割机', 'gt_cutter_lv', 2, 'machine'),
  lvLaserEngraver: S('LV 激光蚀刻机', 'gt_laser_engraver_lv', 2, 'machine'),
  lvCompressor: S('LV 压缩机', 'gt_compressor_lv', 2, 'machine'),
  lvFluidSolidifier: S('LV 流体固化机', 'gt_fluid_solidifier_lv', 2, 'machine'),
  lvFormingPress: S('LV 冲压机床', 'gt_forming_press_lv', 2, 'machine'),
  lvArcFurnace: S('LV 电弧炉', 'gt_arc_furnace_lv', 2, 'machine'),
  lvChemicalBath: S('LV 化学浸洗机', 'gt_chemical_bath_lv', 2, 'machine'),
  lvElectromagneticSeparator: S('LV 电磁分离机', 'gt_electromagnetic_separator_lv', 2, 'machine'),
  lvExtruder: S('LV 压模机', 'gt_extruder_lv', 2, 'machine'),
  lvThermalCentrifuge: S('LV 热能离心机', 'gt_thermal_centrifuge_lv', 2, 'machine'),
  lvOven: S('LV 电烤箱', 'gt_electric_oven_lv', 2, 'machine'),
  lvFluidHeater: S('LV 流体加热器', 'gt_fluid_heater_lv', 2, 'machine'),
  lvRecycler: S('LV 回收机', 'gt_recycler_lv', 2, 'machine'),
  lvPrinter: S('LV 打印机', 'gt_printer_lv', 2, 'machine'),
  lvMatterAmplifier: S('LV 物质增幅器', 'gt_amplifab_lv', 2, 'machine'),
  lvUnpackager: S('LV 拆包机', 'gt_unboxinator_lv', 2, 'machine'),
  lvFermenter: S('LV 发酵机', 'gt_fermenter_lv', 2, 'machine'),
  lvGasTurbine: S('LV 燃气轮机', 'gt_gas_turbine_lv', 2, 'generator'),
  lvRockBreaker: S('LV 碎岩机', 'gt_rock_breaker_lv', 2, 'machine'),
  lvScanner: S('LV 扫描仪', 'gt_scanner_lv', 2, 'machine'),

  // ── MV（128V）──
  mvSteamTurbine: S('MV 蒸汽涡轮', 'gt_steam_turbine_mv', 3, 'generator'),
  mvCombustionGenerator: S('MV 内燃发电机', 'gt_diesel_mv', 3, 'generator'),
  mvGasTurbine: S('MV 燃气轮机', 'gt_gas_turbine_mv', 3, 'generator'),
  wirelessChargerLV: S('无线充电器 MK I', 'gt_wireless_charger', 2, 'machine'),
  wirelessChargerMV: S('无线充电器 MK II', 'gt_wireless_charger', 3, 'machine'),
  wirelessChargerHV: S('无线充电器 MK III', 'gt_wireless_charger', 4, 'machine'),
  wirelessChargerEV: S('无线充电器 MK IV', 'gt_wireless_charger', 5, 'machine'),
  wirelessChargerIV: S('无线充电器 MK V', 'gt_wireless_charger', 6, 'machine'),
  wirelessChargerLuV: S('无线充电器 MK VI', 'gt_wireless_charger', 7, 'machine'),
  wirelessChargerZPM: S('无线充电器 MK VII', 'gt_wireless_charger', 8, 'machine'),
  wirelessChargerUV: S('无线充电器 MK VIII', 'gt_wireless_charger', 9, 'machine'),
  wirelessChargerUHV: S('无线充电器 MK IX', 'gt_wireless_charger', 10, 'machine'),
  hvMicrowaveTransmitter: S('HV微波能量发射机', 'gt_microtransmitter_hv', 4, 'machine'),
  transformerMVLV: S('MV/LV 变压器', 'gt_transformer_mvlv', 3, 'generator'),
  batteryBuffer4by4MV: S('MV 电池箱 (4×4)', 'gt_battery_mv', 3, 'generator'),
  mvExtruder: S('MV 压模机', 'gt_extruder_mv', 3, 'machine'),
  mvCentrifuge: S('MV 离心机', 'gt_centrifuge_mv', 3, 'machine'),
  mvElectrolyzer: S('MV 电解机', 'gt_electrolyzer_mv', 3, 'machine'),
  mvAssembler: S('MV 组装机', 'gt_assembler_mv', 3, 'machine'),
  mvChemicalReactor: S('MV 化学反应器', 'gt_chemical_reactor_mv', 3, 'machine'),
  mvCutter: S('MV 切割机', 'gt_cutter_mv', 3, 'machine'),
  mvMixer: S('MV 搅拌机', 'gt_mixer_mv', 3, 'machine'),
  mvChemicalBath: S('MV 化学浸洗机', 'gt_chemical_bath_mv', 3, 'machine'),
  mvLaserEngraver: S('MV 激光蚀刻机', 'gt_laser_engraver_mv', 3, 'machine'),
  mvKanthalBlastFurnace: S('电力高炉 (EBF·坎塔尔)', 'gt_ebf', 3, 'multiblock', 3, 3, 4, { multiblock: true, coilKey: 'mb:gt_ebf:coil' }),

  // ── HV（512V）──
  hvCombustionGenerator: S('HV 内燃发电机', 'gt_diesel_hv', 4, 'generator'),
  hvAssembler: S('HV 组装机', 'gt_assembler_hv', 4, 'machine'),
  cleanroom: S('洁净室', 'gt_cleanroom', 4, 'multiblock', 5, 5, 4, { multiblock: true }),

  // ── 容器（原版箱子 / 橡木抽屉 / 玻璃与金储罐）──
  chest: S('木箱', 'chest', 1, 'container'),
  patternChest: S('匠魂模具箱', 'mc_pattern_chest', 1, 'container'),
  largeChest: S('大箱子', 'largeChest', 2, 'container', 2, 1, 1),
  copperChest: S('铜箱子', 'copperChest', 1, 'container'),
  ironChest: S('铁箱子', 'ironChest', 1, 'container'),
  steelChest: S('钢箱子', 'steelChest', 1, 'container'),
  goldChest: S('金箱子', 'goldChest', 1, 'container'),
  diamondChest: S('钻石箱子', 'diamondChest', 1, 'container'),
  crystalChest: S('水晶箱子', 'crystalChest', 1, 'container'),
  obsidianChest: S('黑曜石箱子', 'obsidianChest', 1, 'container'),
  darkSteelChest: S('玄钢箱子', 'darkSteelChest', 1, 'container'),
  dirtChest: S('泥箱子 9000!', 'dirtChest', 1, 'container'),
  oakDrawer: S('橡木抽屉 (1×1)', 'mc_drawer_1', 1, 'container'),
  oakDrawer2: S('橡木抽屉 (1×2)', 'mc_drawer_2', 1, 'container'),
  oakDrawer4: S('橡木抽屉 (2×2)', 'mc_drawer_4', 1, 'container'),
  oakCompDrawer: S('橡木压缩抽屉', 'mc_drawer_2', 2, 'container'),
  glassTank: S('玻璃储罐', 'mc_glass_tank', 1, 'container'),
  mod_IronTanks_goldTank_0: S('金质储罐', 'mc_gold_tank', 2, 'container'),
  // Optional machine IDs: these visual specs do not add recipes or unlock devices.
  largeSteamTurbine: S('大型蒸汽涡轮', 'gt_steam_grinder', 4, 'multiblock', 3, 3, 3, { multiblock: true, modelKey: 'power_turbine' }),
  hvSteamTurbine: S('HV 蒸汽轮机', 'gt_steam_turbine_mv', 4, 'generator'),
  largeChemicalReactor: S('大型化学反应釜', 'gt_cleanroom', 4, 'multiblock', 3, 3, 3, { multiblock: true, modelKey: 'power_reactor' }),
  industrialCokeOven: S('工业焦炉', 'coke_oven', 2, 'multiblock', 3, 3, 3, { multiblock: true }),
  machineMultiLargeBoilerBronze: S('大型青铜锅炉', 'gt_rc_tank', 2, 'multiblock', 3, 3, 5, { multiblock: true, modelKey: 'power_boiler_36' }),
  machineMultiLargeBoilerSteel: S('大型钢锅炉', 'gt_rc_tank', 3, 'multiblock', 3, 3, 5, { multiblock: true, modelKey: 'power_boiler_36' }),
};

for (const size of boilerSizes) {
  const { width, height } = boilerShape(size);
  for (const pressure of ['LP', 'HP']) for (const fuel of ['Solid', 'Liquid']) {
    const name = `RC ${pressure === 'HP' ? '高压' : '低压'}${fuel === 'Solid' ? '固体' : '液体'}锅炉 · ${size}块`;
    GTIDLE_SPECS[`rcBoiler${pressure}${fuel}${size}`] = S(name, 'gt_rc_tank', pressure === 'HP' ? 3 : 2,
      'multiblock', width, width, height, { multiblock: true, modelKey: `power_boiler_${size}` });
  }
}

const tankNames = { iron:'铁质', steel:'钢制', aluminium:'铝制', stainless:'不锈钢' };
for (const [material, name] of Object.entries(tankNames)) {
  for (const w of [3,5,7,9]) for (const h of [4,5,6,7,8]) {
    const key = `rcTank_${material}_${w}x${h}`;
    GTIDLE_SPECS[key] = S(`${name}蓄水器 ${w}×${w}×${h}`, 'gt_rc_tank', 2, 'multiblock', w,w,h, {multiblock:true, modelKey:key});
  }
}

for (const key of ['electricBlastFurnace','mvBlastFurnace','hvBlastFurnace','hvKanthalBlastFurnace']) {
  GTIDLE_SPECS[key] = { ...GTIDLE_SPECS.mvKanthalBlastFurnace, name:'工业高炉', tier:key.startsWith('hv') ? 4 : key.startsWith('mv') ? 3 : 2 };
}

// Preserve existing textures, but resolve geometry by structure type instead of sharing a texture's model.
for (const [type, rows] of Object.entries(patterns)) {
  const types = type.startsWith('steam') ? [type, 'hpS'+type.slice(1)] : [type];
  for (const id of types) {
    const old = GTIDLE_SPECS[id];
    GTIDLE_SPECS[id] = S(old?.name ?? id, old?.tileKey ?? (type.startsWith('steam') ? 'gt_steam_grinder' : 'gt_cleanroom'),
      old?.tier ?? (id.startsWith('hpSteam') ? 2 : type.startsWith('steam') ? 1 : 3), 'multiblock', rows[0][0].length, rows[0].length, rows.length,
      {multiblock:true, modelKey:`shape:${type}`});
  }
}

export function registerStructures(rows: ReadonlyArray<{out?:string; name?:string}>) {
  for (const {out, name} of rows) {
    if (!out || Object.prototype.hasOwnProperty.call(GTIDLE_SPECS,out) && GTIDLE_SPECS[out].multiblock) continue;
    const existing = GTIDLE_SPECS[out];
    GTIDLE_SPECS[out] = S(name || out, 'gt_cleanroom', existing?.tier ?? 1, 'multiblock',
      existing?.w ?? 3, existing?.d ?? 3, existing?.h ?? 3, {multiblock:true,modelKey:'schematic'});
  }
}

export function specForGtIdle(type: string, origin?: string): GtIdleVisualSpec {
  const hit = GTIDLE_SPECS[type];
  if (hit) return hit;
  // 未知类型的兜底推断
  const low = type.toLowerCase();
  const tier = low.startsWith('hv') ? 4 : low.startsWith('mv') ? 3 : low.startsWith('lv') ? 2 : 1;
  const tileKey = tier >= 4 ? 'gt_assembler_hv' : tier === 3 ? 'gt_assembler_mv' : tier === 2 ? 'lv_assembler' : 'steam_furnace';
  return {
    name: origin?.replace(/^制造 · |^工厂建造 · /, '') || type,
    w: 1,
    d: 1,
    h: 1,
    tier,
    tileKey,
    category: 'machine',
  };
}
