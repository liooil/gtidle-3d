// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/liooil/gtidle-3d
// @version      0.20.16
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（通过 @resource 离线缓存完整 GT5U+MC 原版三面贴图，未知新机器自动复用页面贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @resource     atlas https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.136e728283.png
// @grant        GM_getResourceURL
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function() {
  "use strict";
  function machineStatus(raw) {
    const s = raw.status?.trim() ?? "";
    if (raw.paused || /暂停|停机/.test(s)) return "off";
    if (/缺电|无电|缺少电力|电压不足|电压或线圈|跳闸|过载/.test(s)) return "no-power";
    if (/堵|已满|输出满|缓存满|无空间/.test(s)) return "output-full";
    if (/等待|缺料|缺少|缺水|不足|未部署/.test(s)) return "no-input";
    if (/空转|待机|就绪|冷却中|未运行|缓存供电/.test(s)) return "idle";
    if (/^(无线送电中|无线充电)/.test(s)) return "running";
    if (raw.active || /运行|工作中|发电|产汽|产出|采矿|冶炼|加工|抽水|预热|燃烧|烧制|焦化/.test(s)) return "running";
    return "idle";
  }
  function boilerShape(cells) {
    const width = cells === 1 ? 1 : cells <= 16 ? 2 : 3;
    return { width, height: 1 + cells / (width * width) };
  }
  const boilerSizes = [1, 8, 12, 16, 18, 27, 36];
  const steamRotors = /* @__PURE__ */ new Set(["steam_turbine", "gt_steam_turbine_mv", "gt_steam_turbine_hv", "power_turbine"]);
  const CHUNK_SIZE = 16;
  function chunkOf(v) {
    return Math.floor(v / CHUNK_SIZE);
  }
  function chunkKey(cx, cy) {
    return `${cx},${cy}`;
  }
  function createNode(id, type, x, y, rot = 0) {
    return { id, type, x, y, rot, status: "idle", progress: 0 };
  }
  const patterns = {
    steamGrinder: [["ccc", "ccc", "ccc"], ["iso", "c.H", "ccc"], ["ccc", "ccc", "ccc"]],
    steamSquasher: [["ccc", "ccc", "ccc", "ccc"], ["iso", "c.H", "c.c", "ccc"], ["ccc", "ccc", "ccc", "ccc"]],
    steamSeparator: [
      [".ccc.", "ccccc", "ccccc", "ccccc", ".ccc."],
      [".....", ".ckc.", ".kbk.", ".ckc.", "....."],
      ["..c..", ".cPc.", "cPbPc", ".cPc.", "..c.."],
      [".iso.", "cckcc", "ckbkc", "cckcc", ".ccc."],
      [".cHc.", "ccccg", "ccccc", "ccccc", ".ccc."]
    ],
    steamPurifier: [
      [".........", ".........", ".PPPPPP..", ".........", "........."],
      [".........", ".........", ".P....P..", ".........", "........."],
      [".....ccc.", "....c...c", ".P..c.P.c", "....c...c", ".....ccc."],
      ["....clllc", "ccc.l...l", "ccc.l.P.l", "ccc.l...l", "....clllc"],
      ["....clllc", "iso.l...l", "ccc.l.P.l", "ccc.l...l", "....clllc"],
      ["....ccccc", "cHc.ckkkc", "ccf.ckckc", "ccc.ckkkc", "....ccccc"]
    ],
    steamPresser: [
      [".....", ".....", "..P..", ".....", "....."],
      [".....", "..c..", "ccPcc", "..c..", "....."],
      ...Array.from({ length: 2 }, () => [".....", ".....", "c.I.c", ".....", "....."]),
      [".....", ".....", "c...c", ".....", "....."],
      [".....", ".iso.", "cc.cc", ".ccc.", "....."],
      [".cHc.", "ccccc", "ccccc", "ccccc", ".ccc."]
    ],
    steamFuser: [["ccc", "ccc", "ccc", "ccc"], ["iso", "lPl", "lPl", "cHc"], ["ccc", "ccc", "ccc", "ccc"]],
    steamPump: [[".A.", ".A.", "AAA", ".A."], [".A.", "...", "A.A", ".A."], ["Hsg", "ccc", "ccc", "ccc"]],
    steamBlender: [
      [".......", "...c...", "...c...", ".ccccc.", "...c...", "...c...", "......."],
      ["...c...", "...c...", ".......", "cc.k.cc", ".......", "...c...", "...c..."],
      ["...c...", ".......", ".......", "c..P..c", ".......", ".......", "...c..."],
      [".ccccc.", "c.....c", "c.....c", "c..P..c", "c.....c", "c.....c", ".ccccc."],
      [".cisoc.", "cI...Ic", "c.I.I.c", "c..k..c", "c.I.I.c", "cI...Ic", ".ccccc."],
      [".fHcgc.", "ccccccc", "ccccccc", "ccccccc", "ccccccc", "ccccccc", ".ccccc."]
    ],
    vacuumFreezer: [["ccc", "ccc", "ccc"], ["iso", "c.e", "ccc"], ["ccc", "ccr", "ccc"]],
    implosionCompressor: [["ccc", "cmc", "ccc"], ["iso", "c.e", "ccc"], ["ccc", "ccr", "ccc"]],
    oilCracker: [["chfhc", "chchc", "chchc"], ["fhshg", "c...c", "chihc"], ["ehchr", "chchc", "chchc"]],
    distillationTower: [["cgc", "ccc", "ccc"], ...Array.from({ length: 10 }, () => ["cgc", "c.c", "ccc"]), ["fsi", "cce", "ocr"]],
    // GTIdle's open Tinkers preset: nine floor blocks, twelve walls, no corners.
    smeltery: [[".dsu.", "c...c", "c...c", "c...c", ".ccc."], [".....", ".ccc.", ".ccc.", ".ccc.", "....."]],
    cleanroom: [
      ["ccccc", "cVVVc", "cVsVc", "cVVVc", "ccccc"],
      ["ccDcc", "c...c", "c...c", "c...c", "ccccc"],
      ["ceDrc", "c...c", "c...c", "c...c", "ccccc"],
      Array(5).fill("ccccc")
    ],
    collector: [["cc", "cc"], ["sc", "cc"]],
    autoFurnace: [["s"]]
  };
  patterns.steamOven = patterns.collector;
  for (const size of [3, 4, 5]) {
    const floor = () => Array.from({ length: size }, () => "c".repeat(size));
    const shape = Array.from({ length: 4 }, floor);
    shape[2][0] = "ksi" + "c".repeat(size - 3);
    shape[2][1] = "c".repeat(size - 1) + "q";
    patterns[["forestry_farm_small", "forestry_farm_medium", "forestry_farm_large"][size - 3]] = shape;
  }
  const S = (name, tileKey, tier, category, w = 1, d = 1, h = 1, extra) => ({ name, tileKey, tier, category, w, d, h, ...extra });
  const GTIDLE_SPECS = {
    // ── 石器 / 匠魂 / 基础（使用 MC 原版 & 非 GT 模组材质）──
    bench: S("工作台", "mc_bench", 0, "misc"),
    furnace: S("熔炉", "stone_furnace", 0, "machine"),
    stencilTable: S("模具桌", "mc_stencil_table", 0, "misc"),
    partBuilder: S("部件加工台", "mc_part_builder", 0, "misc"),
    toolStation: S("工具装配台", "mc_tool_station", 0, "misc"),
    cauldron: S("炼药锅", "mc_cauldron", 0, "misc"),
    smeltery: S("匠魂冶炼炉", "mc_smeltery", 1, "multiblock", 3, 3, 3, { multiblock: true }),
    portal: S("下界传送门", "mc_nether_portal", 1, "misc", 4, 1, 5, { modelKey: "portal" }),
    gardenPortal: S("花园传送门", "mc_garden_portal", 2, "misc", 4, 1, 5, { modelKey: "gardenPortal" }),
    trashItem: S("物品垃圾桶", "mc_trash_item", 1, "container"),
    trashFluid: S("流体垃圾桶", "mc_trash_fluid", 1, "container"),
    trashGas: S("气体排放口", "mc_trash_fluid", 2, "container"),
    forestry_beehouse: S("蜂箱", "mc_beehouse", 1, "misc"),
    forestry_carpenter: S("木工机", "mc_carpenter", 2, "machine"),
    // ── 蒸汽时代 ──
    boiler: S("小型燃煤锅炉", "steam_boiler", 1, "generator"),
    hpSolarBoiler: S("高压太阳能锅炉", "gt_hp_solar", 1, "generator"),
    smelter: S("蒸汽合金炉", "steam_alloy_furnace", 1, "machine"),
    macerator: S("蒸汽研磨机", "steam_macerator", 1, "machine"),
    compressor: S("蒸汽压缩机", "steam_compressor", 1, "machine"),
    extractor: S("蒸汽提取机", "rubber_extractor", 1, "machine"),
    collector: S("RC 集水器", "mc_rc_water_tank", 1, "multiblock", 3, 3, 3, { multiblock: true }),
    cokeOven: S("焦炉", "coke_oven", 1, "multiblock", 3, 3, 3, { multiblock: true }),
    brickBlast: S("砖高炉", "brick_blast_furnace", 1, "multiblock", 3, 3, 4, { multiblock: true }),
    hpSteamGrinder: S("高压大型蒸汽研磨机", "gt_steam_grinder", 2, "multiblock", 3, 3, 3, { multiblock: true }),
    // ── LV（32V）──
    turbine: S("LV 蒸汽涡轮", "steam_turbine", 2, "generator"),
    lvCombustionGenerator: S("LV 内燃发电机", "gt_diesel_lv", 2, "generator"),
    batteryBuffer4by4LV: S("LV 电池箱 (4×4)", "battery_buffer", 2, "generator"),
    lvWiremill: S("LV 线材轧机", "lv_wiremill", 2, "machine"),
    lvBender: S("LV 卷板机", "lv_bender", 2, "machine"),
    assembler: S("LV 组装机", "lv_assembler", 2, "machine"),
    lvAlloySmelter: S("LV 合金炉", "lv_alloy_furnace", 2, "machine"),
    lvMacerator: S("LV 研磨机", "lv_macerator", 2, "machine"),
    lvMiner: S("LV 采矿机", "lv_miner", 2, "machine"),
    lvCentrifuge: S("LV 离心机", "gt_centrifuge_lv", 2, "machine"),
    lvElectrolyzer: S("LV 电解机", "gt_electrolyzer_lv", 2, "machine"),
    lvChemicalReactor: S("LV 化学反应器", "gt_chemical_reactor_lv", 2, "machine"),
    lvFluidExtractor: S("LV 流体提取机", "gt_fluid_extractor_lv", 2, "machine"),
    lvBrewery: S("LV 酿造机", "gt_brewery_lv", 2, "machine"),
    lvElectricFurnace: S("LV 电炉", "gt_electric_furnace_lv", 2, "machine"),
    lvDistillery: S("LV 蒸馏室", "gt_distillery_lv", 2, "machine"),
    lvFluidCanner: S("LV 流体装罐机", "gt_fluid_canner_lv", 2, "machine"),
    lvCanner: S("LV 装罐机", "gt_canner_lv", 2, "machine"),
    pumpLV: S("LV 电动泵", "gt_pump_lv", 2, "machine"),
    lvCircuitAssembler: S("LV 电路组装机", "gt_circuit_assembler_lv", 2, "machine"),
    lvPolarizer: S("LV 磁化机", "gt_polarizer_lv", 2, "machine"),
    lvLathe: S("LV 车床", "gt_lathe_lv", 2, "machine"),
    lvOreWasher: S("LV 洗矿机", "gt_ore_washer_lv", 2, "machine"),
    lvForgeHammer: S("LV 锻造锤", "gt_forge_hammer_lv", 2, "machine"),
    lvMixer: S("LV 搅拌机", "gt_mixer_lv", 2, "machine"),
    lvSifter: S("LV 筛矿机", "gt_sifter_lv", 2, "machine"),
    lvCutter: S("LV 切割机", "gt_cutter_lv", 2, "machine"),
    lvLaserEngraver: S("LV 激光蚀刻机", "gt_laser_engraver_lv", 2, "machine"),
    lvCompressor: S("LV 压缩机", "gt_compressor_lv", 2, "machine"),
    lvFluidSolidifier: S("LV 流体固化机", "gt_fluid_solidifier_lv", 2, "machine"),
    lvFormingPress: S("LV 冲压机床", "gt_forming_press_lv", 2, "machine"),
    lvArcFurnace: S("LV 电弧炉", "gt_arc_furnace_lv", 2, "machine"),
    lvChemicalBath: S("LV 化学浸洗机", "gt_chemical_bath_lv", 2, "machine"),
    lvElectromagneticSeparator: S("LV 电磁分离机", "gt_electromagnetic_separator_lv", 2, "machine"),
    lvExtruder: S("LV 压模机", "gt_extruder_lv", 2, "machine"),
    lvThermalCentrifuge: S("LV 热能离心机", "gt_thermal_centrifuge_lv", 2, "machine"),
    lvOven: S("LV 电烤箱", "gt_electric_oven_lv", 2, "machine"),
    lvFluidHeater: S("LV 流体加热器", "gt_fluid_heater_lv", 2, "machine"),
    lvRecycler: S("LV 回收机", "gt_recycler_lv", 2, "machine"),
    lvPrinter: S("LV 打印机", "gt_printer_lv", 2, "machine"),
    lvMatterAmplifier: S("LV 物质增幅器", "gt_amplifab_lv", 2, "machine"),
    lvUnpackager: S("LV 拆包机", "gt_unboxinator_lv", 2, "machine"),
    lvFermenter: S("LV 发酵机", "gt_fermenter_lv", 2, "machine"),
    lvGasTurbine: S("LV 燃气轮机", "gt_gas_turbine_lv", 2, "generator"),
    lvRockBreaker: S("LV 碎岩机", "gt_rock_breaker_lv", 2, "machine"),
    lvScanner: S("LV 扫描仪", "gt_scanner_lv", 2, "machine"),
    // ── MV（128V）──
    mvSteamTurbine: S("MV 蒸汽涡轮", "gt_steam_turbine_mv", 3, "generator"),
    mvCombustionGenerator: S("MV 内燃发电机", "gt_diesel_mv", 3, "generator"),
    mvGasTurbine: S("MV 燃气轮机", "gt_gas_turbine_mv", 3, "generator"),
    wirelessChargerLV: S("无线充电器 MK I", "gt_wireless_charger", 2, "machine"),
    wirelessChargerMV: S("无线充电器 MK II", "gt_wireless_charger", 3, "machine"),
    wirelessChargerHV: S("无线充电器 MK III", "gt_wireless_charger", 4, "machine"),
    wirelessChargerEV: S("无线充电器 MK IV", "gt_wireless_charger", 5, "machine"),
    wirelessChargerIV: S("无线充电器 MK V", "gt_wireless_charger", 6, "machine"),
    wirelessChargerLuV: S("无线充电器 MK VI", "gt_wireless_charger", 7, "machine"),
    wirelessChargerZPM: S("无线充电器 MK VII", "gt_wireless_charger", 8, "machine"),
    wirelessChargerUV: S("无线充电器 MK VIII", "gt_wireless_charger", 9, "machine"),
    wirelessChargerUHV: S("无线充电器 MK IX", "gt_wireless_charger", 10, "machine"),
    hvMicrowaveTransmitter: S("HV微波能量发射机", "gt_microtransmitter_hv", 4, "machine"),
    transformerMVLV: S("MV/LV 变压器", "gt_transformer_mvlv", 3, "generator"),
    batteryBuffer4by4MV: S("MV 电池箱 (4×4)", "gt_battery_mv", 3, "generator"),
    mvExtruder: S("MV 压模机", "gt_extruder_mv", 3, "machine"),
    mvCentrifuge: S("MV 离心机", "gt_centrifuge_mv", 3, "machine"),
    mvElectrolyzer: S("MV 电解机", "gt_electrolyzer_mv", 3, "machine"),
    mvAssembler: S("MV 组装机", "gt_assembler_mv", 3, "machine"),
    mvChemicalReactor: S("MV 化学反应器", "gt_chemical_reactor_mv", 3, "machine"),
    mvCutter: S("MV 切割机", "gt_cutter_mv", 3, "machine"),
    mvMixer: S("MV 搅拌机", "gt_mixer_mv", 3, "machine"),
    mvChemicalBath: S("MV 化学浸洗机", "gt_chemical_bath_mv", 3, "machine"),
    mvLaserEngraver: S("MV 激光蚀刻机", "gt_laser_engraver_mv", 3, "machine"),
    mvKanthalBlastFurnace: S("电力高炉 (EBF·坎塔尔)", "gt_ebf", 3, "multiblock", 3, 3, 4, { multiblock: true, coilKey: "mb:gt_ebf:coil" }),
    // ── HV（512V）──
    hvCombustionGenerator: S("HV 内燃发电机", "gt_diesel_hv", 4, "generator"),
    hvAssembler: S("HV 组装机", "gt_assembler_hv", 4, "machine"),
    cleanroom: S("洁净室", "gt_cleanroom", 4, "multiblock", 5, 5, 4, { multiblock: true }),
    // ── 容器（原版箱子 / 橡木抽屉 / 玻璃与金储罐）──
    chest: S("木箱", "chest", 1, "container"),
    patternChest: S("匠魂模具箱", "mc_pattern_chest", 1, "container"),
    largeChest: S("大箱子", "largeChest", 2, "container", 2, 1, 1),
    copperChest: S("铜箱子", "copperChest", 1, "container"),
    ironChest: S("铁箱子", "ironChest", 1, "container"),
    steelChest: S("钢箱子", "steelChest", 1, "container"),
    goldChest: S("金箱子", "goldChest", 1, "container"),
    diamondChest: S("钻石箱子", "diamondChest", 1, "container"),
    crystalChest: S("水晶箱子", "crystalChest", 1, "container"),
    obsidianChest: S("黑曜石箱子", "obsidianChest", 1, "container"),
    darkSteelChest: S("玄钢箱子", "darkSteelChest", 1, "container"),
    dirtChest: S("泥箱子 9000!", "dirtChest", 1, "container"),
    oakDrawer: S("橡木抽屉 (1×1)", "mc_drawer_1", 1, "container"),
    oakDrawer2: S("橡木抽屉 (1×2)", "mc_drawer_2", 1, "container"),
    oakDrawer4: S("橡木抽屉 (2×2)", "mc_drawer_4", 1, "container"),
    oakCompDrawer: S("橡木压缩抽屉", "mc_drawer_2", 2, "container"),
    glassTank: S("玻璃储罐", "mc_glass_tank", 1, "container"),
    mod_IronTanks_goldTank_0: S("金质储罐", "mc_gold_tank", 2, "container"),
    // Optional machine IDs: these visual specs do not add recipes or unlock devices.
    largeSteamTurbine: S("大型蒸汽涡轮", "gt_steam_grinder", 4, "multiblock", 3, 3, 3, { multiblock: true, modelKey: "power_turbine" }),
    hvSteamTurbine: S("HV 蒸汽轮机", "gt_steam_turbine_mv", 4, "generator"),
    largeChemicalReactor: S("大型化学反应釜", "gt_cleanroom", 4, "multiblock", 3, 3, 3, { multiblock: true, modelKey: "power_reactor" }),
    industrialCokeOven: S("工业焦炉", "coke_oven", 2, "multiblock", 3, 3, 3, { multiblock: true }),
    machineMultiLargeBoilerBronze: S("大型青铜锅炉", "gt_rc_tank", 2, "multiblock", 3, 3, 5, { multiblock: true, modelKey: "power_boiler_36" }),
    machineMultiLargeBoilerSteel: S("大型钢锅炉", "gt_rc_tank", 3, "multiblock", 3, 3, 5, { multiblock: true, modelKey: "power_boiler_36" })
  };
  for (const size of boilerSizes) {
    const { width, height } = boilerShape(size);
    for (const pressure of ["LP", "HP"]) for (const fuel of ["Solid", "Liquid"]) {
      const name = `RC ${pressure === "HP" ? "高压" : "低压"}${fuel === "Solid" ? "固体" : "液体"}锅炉 · ${size}块`;
      GTIDLE_SPECS[`rcBoiler${pressure}${fuel}${size}`] = S(
        name,
        "gt_rc_tank",
        pressure === "HP" ? 3 : 2,
        "multiblock",
        width,
        width,
        height,
        { multiblock: true, modelKey: `power_boiler_${size}` }
      );
    }
  }
  const tankNames = { iron: "铁质", steel: "钢制", aluminium: "铝制", stainless: "不锈钢" };
  for (const [material, name] of Object.entries(tankNames)) {
    for (const w of [3, 5, 7, 9]) for (const h of [4, 5, 6, 7, 8]) {
      const key = `rcTank_${material}_${w}x${h}`;
      GTIDLE_SPECS[key] = S(`${name}蓄水器 ${w}×${w}×${h}`, "gt_rc_tank", 2, "multiblock", w, w, h, { multiblock: true, modelKey: key });
    }
  }
  for (const key of ["electricBlastFurnace", "mvBlastFurnace", "hvBlastFurnace", "hvKanthalBlastFurnace"]) {
    GTIDLE_SPECS[key] = { ...GTIDLE_SPECS.mvKanthalBlastFurnace, name: "工业高炉", tier: key.startsWith("hv") ? 4 : key.startsWith("mv") ? 3 : 2 };
  }
  for (const [type, rows2] of Object.entries(patterns)) {
    const types = type.startsWith("steam") ? [type, "hpS" + type.slice(1)] : [type];
    for (const id of types) {
      const old = GTIDLE_SPECS[id];
      GTIDLE_SPECS[id] = S(
        old?.name ?? id,
        old?.tileKey ?? (type.startsWith("steam") ? "gt_steam_grinder" : "gt_cleanroom"),
        old?.tier ?? (id.startsWith("hpSteam") ? 2 : type.startsWith("steam") ? 1 : 3),
        "multiblock",
        rows2[0][0].length,
        rows2[0].length,
        rows2.length,
        { multiblock: true, modelKey: `shape:${type}` }
      );
    }
  }
  function registerStructures(rows2) {
    for (const { out, name } of rows2) {
      if (!out || Object.prototype.hasOwnProperty.call(GTIDLE_SPECS, out) && GTIDLE_SPECS[out].multiblock) continue;
      const existing = GTIDLE_SPECS[out];
      GTIDLE_SPECS[out] = S(
        name || out,
        "gt_cleanroom",
        existing?.tier ?? 1,
        "multiblock",
        existing?.w ?? 3,
        existing?.d ?? 3,
        existing?.h ?? 3,
        { multiblock: true, modelKey: "schematic" }
      );
    }
  }
  function specForGtIdle(type, origin) {
    const hit = GTIDLE_SPECS[type];
    if (hit) return hit;
    const low = type.toLowerCase();
    const tier = low.startsWith("hv") ? 4 : low.startsWith("mv") ? 3 : low.startsWith("lv") ? 2 : 1;
    const tileKey = tier >= 4 ? "gt_assembler_hv" : tier === 3 ? "gt_assembler_mv" : tier === 2 ? "lv_assembler" : "steam_furnace";
    return {
      name: origin?.replace(/^制造 · |^工厂建造 · /, "") || type,
      w: 1,
      d: 1,
      h: 1,
      tier,
      tileKey,
      category: "machine"
    };
  }
  const CELL_PX_X = 160;
  const CELL_PX_Y = 320;
  function pxToCell(px, py) {
    return {
      x: Math.round(px / CELL_PX_X),
      y: Math.round(py / CELL_PX_Y)
    };
  }
  function cellToPx(gx, gy) {
    return {
      x: Math.round(gx) * CELL_PX_X,
      y: Math.round(gy) * CELL_PX_Y
    };
  }
  const DIM_LABELS = {
    overworld: "主世界",
    garden1: "花园 1",
    nether: "下界",
    end: "末地",
    moon: "月球"
  };
  function mapMedium(kind) {
    if (kind === "wire") return "power";
    if (kind === "pipe") return "fluid";
    return "item";
  }
  function nonZero(rec) {
    const out = {};
    if (!rec) return out;
    for (const [k, v] of Object.entries(rec)) {
      if (typeof v === "number" && v > 0) out[k] = v;
    }
    return out;
  }
  function gtIdleDimRank(id) {
    if (id === "overworld") return 0;
    if (id === "nether") return 1;
    if (id === "garden") return 100;
    const gm = /^garden(\d+)$/.exec(id);
    if (gm) return 100 + Number(gm[1]);
    if (id === "end") return 1e3;
    if (id === "moon") return 1001;
    return 2e3;
  }
  function listGtIdleDims(raw) {
    const nodeDim = /* @__PURE__ */ new Map();
    const counts = /* @__PURE__ */ new Map();
    for (const d of raw.devices) {
      if (!d.deployed) continue;
      nodeDim.set(d.id, d.dim);
      counts.set(d.dim, (counts.get(d.dim) ?? 0) + 1);
    }
    for (const c of raw.containers) {
      if (!c.deployed) continue;
      nodeDim.set(c.id, c.dim);
      counts.set(c.dim, (counts.get(c.dim) ?? 0) + 1);
    }
    const edgeCounts = /* @__PURE__ */ new Map();
    for (const e of raw.edges) {
      const da = nodeDim.get(e.from), db = nodeDim.get(e.to);
      if (da && da === db) edgeCounts.set(da, (edgeCounts.get(da) ?? 0) + 1);
    }
    const gardenNames = /* @__PURE__ */ new Map();
    const realms = raw.gardens?.realms;
    if (Array.isArray(realms)) {
      for (const r of realms) if (r?.id && r.name) gardenNames.set(r.id, r.name);
    }
    return [...counts.entries()].sort((a, b) => gtIdleDimRank(a[0]) - gtIdleDimRank(b[0]) || a[0].localeCompare(b[0])).map(([id, count]) => ({
      id,
      label: gardenNames.get(id) ?? DIM_LABELS[id] ?? id,
      count,
      edges: edgeCounts.get(id) ?? 0
    }));
  }
  function resolveGridOverlap(nodes) {
    const occupied = /* @__PURE__ */ new Set();
    const order = [...nodes].sort((a, b) => {
      const areaA = a.meta.spec.w * a.meta.spec.d;
      const areaB = b.meta.spec.w * b.meta.spec.d;
      if (areaA !== areaB) return areaB - areaA;
      return a.id.localeCompare(b.id);
    });
    const fits = (x, y, w, d) => {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          if (occupied.has(`${x + dx},${y + dy}`)) return false;
        }
      }
      return true;
    };
    const mark = (x, y, w, d) => {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) occupied.add(`${x + dx},${y + dy}`);
      }
    };
    for (const n of order) {
      const { w, d } = n.meta.spec;
      const bx = Math.round(n.tx);
      const by = Math.round(n.ty);
      let placed = false;
      outer:
        for (let r = 0; r <= 48; r++) {
          for (let dx = -r; dx <= r; dx++) {
            for (let dy = -r; dy <= r; dy++) {
              if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
              const cx = bx + dx;
              const cy = by + dy;
              if (fits(cx, cy, w, d)) {
                n.x = cx;
                n.y = cy;
                mark(cx, cy, w, d);
                placed = true;
                break outer;
              }
            }
          }
        }
      if (!placed) {
        n.x = bx;
        n.y = by;
        mark(bx, by, w, d);
      }
    }
  }
  function computeSceneStats(state, meta) {
    const byId = new Map(state.nodes.map((m) => [m.id, m]));
    let totalWireLen = 0;
    for (const w of state.wires) {
      const a = byId.get(w.a), b = byId.get(w.b);
      if (!a || !b) continue;
      totalWireLen += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
    let multiblocks = 0;
    for (const nm of meta.values()) if (nm.spec.multiblock) multiblocks++;
    return {
      nodes: state.nodes.length,
      wires: state.wires.length,
      chunks: state.chunks.length,
      totalWireLen,
      avgWireLen: state.wires.length ? +(totalWireLen / state.wires.length).toFixed(1) : 0,
      multiblocks
    };
  }
  function buildGtIdleScene(raw, dimId) {
    const dims = listGtIdleDims(raw);
    const allowExternalDim = dimId === "nether" || dimId === "end" || dimId === "moon" || dimId === "overworld";
    const dim = dimId && (dims.some((d) => d.id === dimId) || allowExternalDim) ? dimId : dims[0]?.id ?? "overworld";
    const meta = /* @__PURE__ */ new Map();
    const placed = [];
    const positions = raw.positions ?? {};
    const rawDevMap = /* @__PURE__ */ new Map();
    const rawContMap = /* @__PURE__ */ new Map();
    const registerEntity = (id, gtType, entityKind, rawEntity) => {
      const baseSpec = specForGtIdle(gtType);
      const spec = "rcGaugeCount" in rawEntity ? { ...baseSpec, gauges: rawEntity.rcGaugeCount } : baseSpec;
      const pos = positions[`connection:${dim}:${id}`];
      const items = {};
      const fluids = {};
      if (entityKind === "device") {
        const d = rawEntity;
        Object.assign(items, nonZero(d.itemBuffer?.in));
        for (const [k, v] of Object.entries(nonZero(d.itemBuffer?.out))) items[k] = (items[k] ?? 0) + v;
        Object.assign(fluids, nonZero(d.buffer), nonZero(d.fluids));
      } else {
        const c = rawEntity;
        Object.assign(items, nonZero(c.inventory));
        Object.assign(fluids, nonZero(c.fluids));
      }
      const nm = {
        id,
        gtType,
        entityKind,
        spec,
        customLabel: typeof rawEntity.label === "string" ? rawEntity.label.trim() : "",
        statusText: "paused" in rawEntity && rawEntity.paused ? "已暂停" : rawEntity.status || (entityKind === "container" ? "储物" : "运行/待机"),
        lastRecipe: "active" in rawEntity && rawEntity.active?.recipe || ("lastRecipe" in rawEntity ? rawEntity.lastRecipe ?? null : null),
        dim,
        origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : void 0,
        items,
        fluids,
        energy: "energy" in rawEntity && typeof rawEntity.energy === "number" ? rawEntity.energy : 0
      };
      meta.set(id, nm);
      placed.push({ id, meta: nm, tx: 0, ty: 0, x: 0, y: 0 });
    };
    for (const d of raw.devices) {
      if (!d.deployed || d.dim !== dim) continue;
      rawDevMap.set(d.id, d);
      registerEntity(d.id, d.type, "device", d);
    }
    for (const c of raw.containers) {
      if (!c.deployed || c.dim !== dim) continue;
      rawContMap.set(c.id, c);
      registerEntity(c.id, c.type, "container", c);
    }
    let fallbackCol = 0;
    let maxGridY = 0;
    for (const p of placed) {
      if (p.meta.origPos) {
        const c = pxToCell(p.meta.origPos.x, p.meta.origPos.y);
        p.tx = c.x;
        p.ty = c.y;
        if (c.y > maxGridY) maxGridY = c.y;
      }
    }
    for (const p of placed) {
      if (!p.meta.origPos) {
        p.tx = fallbackCol % 12 * 2;
        p.ty = maxGridY + 4 + Math.floor(fallbackCol / 12) * 2;
        fallbackCol++;
      }
    }
    resolveGridOverlap(placed);
    const nodes = placed.map((p) => {
      const rawEntity = rawDevMap.get(p.id) ?? rawContMap.get(p.id);
      const m = createNode(p.id, p.meta.gtType, p.x, p.y, 0);
      m.status = machineStatus(rawEntity);
      m.progress = "progress" in rawEntity && typeof rawEntity.progress === "number" ? rawEntity.progress : 0;
      return m;
    });
    const nodeIds = new Set(nodes.map((m) => m.id));
    const wires = [];
    for (const e of raw.edges) {
      if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
      wires.push({
        id: e.id,
        a: e.from,
        b: e.to,
        medium: mapMedium(e.kind),
        material: e.material || e.kind,
        fluid: e.kind === "pipe" && e.fluid ? e.fluid : void 0,
        tripped: false,
        tripReason: null,
        level: 0,
        flow: typeof e.flow === "number" && Number.isFinite(e.flow) ? e.flow : 0,
        reverse: !!e.reverse || typeof e.signedCurrent === "number" && e.signedCurrent < 0
      });
    }
    const chunkSet = /* @__PURE__ */ new Set();
    const addChunk = (gx, gy) => chunkSet.add(chunkKey(chunkOf(gx), chunkOf(gy)));
    for (const m of nodes) {
      const sp = meta.get(m.id).spec;
      addChunk(m.x, m.y);
      addChunk(m.x + sp.w - 1, m.y);
      addChunk(m.x, m.y + sp.d - 1);
      addChunk(m.x + sp.w - 1, m.y + sp.d - 1);
    }
    const b = raw.boardBounds?.[dim];
    if (b) {
      const cMin = pxToCell(b.left, b.top);
      const cMax = pxToCell(b.right, b.bottom);
      for (let cx = chunkOf(cMin.x); cx <= chunkOf(cMax.x); cx++) {
        for (let cy = chunkOf(cMin.y); cy <= chunkOf(cMax.y); cy++) {
          chunkSet.add(chunkKey(cx, cy));
        }
      }
    }
    if (!chunkSet.size) chunkSet.add("0,0");
    const chunks = [...chunkSet].sort();
    const state = { chunks, nodes, wires };
    const stats = computeSceneStats(state, meta);
    return { raw, dim, dims, state, meta, stats };
  }
  function getPageWindow() {
    return typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
  }
  function probeGtIdleBridge() {
    const pw = getPageWindow();
    if (pw.__GTIDLE_3D_BRIDGE__?.Game?.state && pw.__GTIDLE_3D_BRIDGE__.craftView && pw.__GTIDLE_3D_BRIDGE__.__agentPatched) {
      return pw.__GTIDLE_3D_BRIDGE__;
    }
    try {
      const s = document.createElement("script");
      s.textContent = `(function(){
      try {
        var prev = window.__GTIDLE_3D_BRIDGE__ || {};
        var view = typeof craftView !== 'undefined' ? craftView : undefined;
        if (prev.Game?.state && prev.__agentPatched) {
          if (view) prev.craftView = view;
          return;
        }
        if (typeof Game !== 'undefined' && Game && Game.state && typeof ITEMS !== 'undefined') {
          window.__GTIDLE_3D_BRIDGE__ = Object.assign(prev, {
            Game: Game,
            craftView: view ?? prev.craftView,
            ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },
            ITEMS: ITEMS,
            RECIPE_BY_ID: typeof RECIPE_BY_ID !== 'undefined' ? RECIPE_BY_ID : undefined,
            RECIPES: typeof RECIPES !== 'undefined' ? RECIPES : undefined,
            STRUCTURES: typeof STRUCTURES !== 'undefined' ? STRUCTURES : undefined,
            EDITION: typeof EDITION !== 'undefined' ? EDITION : undefined,
            GAME_CHANGELOG: typeof GAME_CHANGELOG !== 'undefined' ? GAME_CHANGELOG : undefined,
            runGTOS: typeof runGTOS === 'function' ? runGTOS : undefined,
            GTOS_GUIDE: typeof GTOS_GUIDE !== 'undefined' ? GTOS_GUIDE : undefined,
            FLUID_TEXTURES: typeof FLUID_TEXTURES !== 'undefined' ? FLUID_TEXTURES : undefined,
            BUCKET_FLUID_COLORS: typeof BUCKET_FLUID_COLORS !== 'undefined' ? BUCKET_FLUID_COLORS : undefined,
            selectCatalogItem: typeof selectCatalogItem === 'function' ? selectCatalogItem : undefined,
            render: typeof render === 'function' ? render : function(){},
            attempt: typeof attempt === 'function' ? attempt : function(fn){ var r = fn(); if (Game.save) Game.save(); if (typeof render === 'function') render(); return r; },
            notify: typeof notify === 'function' ? notify : undefined,
            configDialog: typeof configDialog === 'function' ? configDialog : undefined,
            focusEntity: typeof focusEntity === 'function' ? focusEntity : undefined,
            camera: typeof camera === 'function' ? camera : undefined,
            applyCamera: typeof applyCamera === 'function' ? applyCamera : undefined,
            BoardTools: typeof BoardTools !== 'undefined' ? BoardTools : undefined,
            recipeDialog: typeof recipeDialog === 'function' ? recipeDialog : undefined,
            factoryRecipePicker: typeof factoryRecipePicker === 'function' ? factoryRecipePicker : undefined,
            machineInputDialog: typeof machineInputDialog === 'function' ? machineInputDialog : undefined,
            filterDialog: typeof filterDialog === 'function' ? filterDialog : undefined,
            drawerUpgradeDialog: typeof drawerUpgradeDialog === 'function' ? drawerUpgradeDialog : undefined,
            fluidDiscardDialog: typeof fluidDiscardDialog === 'function' ? fluidDiscardDialog : undefined,
            discardDialog: typeof discardDialog === 'function' ? discardDialog : undefined,
            itemImage: typeof itemImage === 'function' ? itemImage : undefined,
            customTitles: typeof customTitles === 'function' ? customTitles : undefined,
            tabItemIcon: typeof tabItemIcon === 'function' ? tabItemIcon : undefined,
            dimensionBlockIcon: typeof dimensionBlockIcon === 'function' ? dimensionBlockIcon : undefined,
            assetURL: typeof assetURL === 'function' ? assetURL : (typeof nativeAssetURL === 'function' ? nativeAssetURL : undefined),
            storageDisplayCells: typeof storageDisplayCells === 'function' ? storageDisplayCells : undefined,
            storageItemName: typeof storageItemName === 'function' ? storageItemName : undefined,
            bucketImage: typeof bucketImage === 'function' ? bucketImage : undefined,
            bucketContentLabel: typeof bucketContentLabel === 'function' ? bucketContentLabel : undefined,
            fluidSurfaceTexture: typeof fluidSurfaceTexture === 'function' ? fluidSurfaceTexture : undefined,
            Search: typeof Search !== 'undefined' ? Search : undefined,
            Catalog: typeof Catalog !== 'undefined' ? Catalog : undefined,
            openCatalogOrder: typeof openCatalogOrder === 'function' ? openCatalogOrder : undefined,
            __agentPatched: true,
          });
        }
      } catch (e) {}
    })();`;
      (document.head || document.documentElement).appendChild(s);
      s.remove();
    } catch {
    }
    return pw.__GTIDLE_3D_BRIDGE__?.Game?.state ? pw.__GTIDLE_3D_BRIDGE__ : null;
  }
  function waitForGtIdleBridge(timeoutMs = 2e4) {
    return new Promise((resolve) => {
      const hit = probeGtIdleBridge();
      if (hit) {
        resolve(hit);
        return;
      }
      const start = Date.now();
      const timer = window.setInterval(() => {
        const b = probeGtIdleBridge();
        if (b) {
          clearInterval(timer);
          resolve(b);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 300);
    });
  }
  function focusBoard2D(bridge, nodeId) {
    const node = bridge.Game.node(nodeId);
    if (!node) return false;
    bridge.ui.dim = node.dim;
    bridge.ui.tab = "factory";
    bridge.ui.factorySub = "连接";
    bridge.ui.boardExpanded = true;
    bridge.ui.selectedPort = null;
    bridge.Game.setDimension?.(node.dim);
    bridge.render();
    const p = bridge.Game.state.positions?.[`connection:${node.dim}:${node.id}`];
    const frame = document.querySelector(".board-scroll");
    if (p && frame && bridge.camera && bridge.applyCamera) {
      const cam = bridge.camera();
      const z = Math.max(0.55, Math.min(1, (frame.clientWidth - 40) / (p.w || 300)));
      cam.z = z;
      cam.x = (frame.clientWidth - (p.w || 300) * z) / 2 - p.x * z;
      cam.y = Math.max(80, (frame.clientHeight - (p.h || 480) * z) / 2) - p.y * z;
      bridge.applyCamera();
    }
    bridge.BoardTools?.select?.([node.id]);
    return true;
  }
  function runAction(bridge, dim, action, preview = false) {
    try {
      bridge.Game.setDimension?.(dim);
      bridge.ui.dim = dim;
      if (preview) return { ok: true, value: action() };
      let result = { ok: false, msg: "操作未执行" };
      const status = bridge.attempt(() => {
        try {
          result = { ok: true, value: action() };
        } catch (e) {
          result = { ok: false, msg: e instanceof Error ? e.message : String(e) };
          throw e;
        }
      });
      if (status === false && result.ok) return { ok: false, msg: "操作失败，请检查存档状态" };
      return result;
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveConnect(bridge, fromId, toId, kind) {
    try {
      const { Game, attempt } = bridge;
      let fromPort;
      let toPort;
      if (Game.ports) {
        const aPorts = Game.ports(fromId).filter((p) => p.kind === kind && p.direction === "out");
        const bPorts = Game.ports(toId).filter((p) => p.kind === kind && p.direction === "in");
        if (kind === "pipe") {
          const match = aPorts.find((ap) => bPorts.some((bp) => !ap.fluid || !bp.fluid || ap.fluid === bp.fluid));
          if (match) {
            fromPort = match.key;
            toPort = bPorts.find((bp) => !match.fluid || !bp.fluid || match.fluid === bp.fluid)?.key;
          }
        }
        fromPort ??= aPorts[0]?.key;
        toPort ??= bPorts[0]?.key;
      }
      let ok = true;
      let errMsg;
      const res = attempt(() => {
        try {
          return Game.connect(kind, fromId, toId, null, fromPort, toPort);
        } catch (e) {
          ok = false;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (!ok || res === false) return { ok: false, msg: errMsg ?? "GTIdle 拒绝了此连接（请检查端口、材料或工具）" };
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveDisconnect(bridge, edgeId) {
    try {
      let errMsg;
      let failed = false;
      const res = bridge.attempt(() => {
        try {
          return bridge.Game.disconnect(edgeId);
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false) return { ok: false, msg: errMsg ?? "断开失败（检查扳手/剪线钳或背包空间）" };
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function canMoveLiveNode(bridge, dim, nodeId, gx, gy, newType) {
    const { x: tx, y: ty } = cellToPx(gx, gy);
    const positions = bridge.Game.state.positions || {};
    const key = `connection:${dim}:${nodeId}`;
    const cur = positions[key];
    const size = newType && bridge.Game.cardSize?.({ type: newType, dim, id: nodeId });
    const w = size && size.width || cur?.w || 240;
    const h = size && size.height || cur?.h || 520;
    const bounds = bridge.Game.boardBounds?.(dim) ?? bridge.Game.state.boardBounds?.[dim];
    if (bounds && (tx < bounds.left || ty < bounds.top || tx + w > bounds.right || ty + h > bounds.bottom)) {
      return { ok: false, reason: "超出 2D 网格边界，请先在 2D 画布扩张边缘", px: tx, py: ty };
    }
    const prefix = `connection:${dim}:`;
    for (const [k, p] of Object.entries(positions)) {
      if (k === key || !k.startsWith(prefix) || !p) continue;
      const ow = p.w || 240;
      const oh = p.h || 520;
      if (tx < p.x + ow && tx + w > p.x && ty < p.y + oh && ty + h > p.y) {
        return { ok: false, reason: "在 2D 画布上会与相邻卡片重叠（需至少留出 2D 卡片间距）", px: tx, py: ty };
      }
    }
    return { ok: true, px: tx, py: ty };
  }
  function liveMoveNode(bridge, dim, nodeId, gx, gy) {
    const { Game, attempt } = bridge;
    if (typeof Game.moveNode !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.moveNode 接口" };
    }
    const key = `connection:${dim}:${nodeId}`;
    if (!Game.state.positions?.[key]) {
      const baseInit = cellToPx(gx, gy);
      Game.state.positions ??= {};
      Game.state.positions[key] = { x: baseInit.x, y: baseInit.y, w: 240, h: 360 };
      Game.save?.();
      bridge.render?.();
      return { ok: true, px: baseInit.x, py: baseInit.y };
    }
    if (bridge.ui.dim !== dim) {
      bridge.ui.dim = dim;
    }
    Game.setDimension?.(dim);
    const base = cellToPx(gx, gy);
    const offsets = [[0, 0]];
    for (let r = 20; r <= 100; r += 20) {
      offsets.push([r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]);
    }
    let lastErr = "";
    for (const [dx, dy] of offsets) {
      const tx = base.x + dx;
      const ty = base.y + dy;
      let ok = true;
      try {
        const res = attempt(() => {
          try {
            return Game.moveNode(nodeId, tx, ty);
          } catch (e) {
            ok = false;
            lastErr = e instanceof Error ? e.message : String(e);
            throw e;
          }
        });
        if (ok && res !== false) {
          return { ok: true, px: tx, py: ty };
        }
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }
    return { ok: false, msg: lastErr || "该位置在 2D 画布上被其他卡片占用或超出边界" };
  }
  function liveRenameNode(bridge, nodeId, rawLabel) {
    const clean = String(rawLabel ?? "").trim();
    if (clean.length > 24 || /[\x00-\x1f\x7f]/.test(clean)) {
      return { ok: false, label: clean, msg: "名称须为 1–24 个可见字符（留空恢复默认）" };
    }
    const node = bridge.Game.node(nodeId);
    if (!node) return { ok: false, label: clean, msg: "未找到该节点" };
    const def = bridge.ITEMS[node.type];
    const isContainerOwner = !!(def?.container || def?.volume);
    try {
      let errMsg = "";
      let failed = false;
      const res = bridge.attempt(() => {
        try {
          if (isContainerOwner && typeof bridge.Game.configureContainer === "function") {
            bridge.Game.configureContainer(nodeId, clean);
          } else {
            if (clean) node.label = clean;
            else delete node.label;
          }
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false) {
        return { ok: false, label: clean, msg: errMsg || "重命名失败" };
      }
      return { ok: true, label: clean };
    } catch (e) {
      return { ok: false, label: clean, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveTogglePause(bridge, deviceId) {
    const dev = bridge.Game.state.devices.find((d) => d.id === deviceId);
    if (!dev) return false;
    bridge.attempt(() => {
      dev.paused = !dev.paused;
    });
    return !!dev.paused;
  }
  function liveSetBatchPaused(bridge, ids, paused) {
    const idSet = new Set(ids);
    const devs = bridge.Game.state.devices.filter((d) => idSet.has(d.id));
    if (!devs.length) return { ok: false, changed: 0, totalDevices: 0 };
    let changed = 0;
    bridge.attempt(() => {
      for (const d of devs) {
        if (!!d.paused !== paused) {
          d.paused = paused;
          changed++;
        }
      }
    });
    return { ok: true, changed, totalDevices: devs.length };
  }
  function getLiveBoardGroups(bridge, dim) {
    return (bridge.Game.state.boardGroups ?? []).filter((g) => g && g.dim === dim && Array.isArray(g.members) && g.members.length > 0);
  }
  function findLiveBoardGroupOf(bridge, dim, nodeId) {
    return getLiveBoardGroups(bridge, dim).find((g) => g.members.includes(nodeId)) ?? null;
  }
  function liveCreateBoardGroup(bridge, dim, ids, name, color = "#65c7b6") {
    if (typeof bridge.Game.createBoardGroup !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.createBoardGroup 接口" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    let errMsg = "";
    let failed = false;
    let created;
    try {
      const res = bridge.attempt(() => {
        try {
          created = bridge.Game.createBoardGroup(ids, name, color);
          return created;
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false || !created) return { ok: false, msg: errMsg || "创建编组失败" };
      return { ok: true, group: created };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveEditBoardGroup(bridge, dim, groupId, name, color) {
    if (typeof bridge.Game.editBoardGroup !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.editBoardGroup 接口" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    let errMsg = "";
    let failed = false;
    try {
      const res = bridge.attempt(() => {
        try {
          bridge.Game.editBoardGroup(groupId, name, color);
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false) return { ok: false, msg: errMsg || "修改编组失败" };
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveRemoveBoardGroup(bridge, dim, groupId) {
    if (typeof bridge.Game.removeBoardGroup !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.removeBoardGroup 接口" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    try {
      bridge.attempt(() => {
        bridge.Game.removeBoardGroup(groupId);
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveUpdateBoardGroupMembers(bridge, dim, groupId, nextMembers) {
    const cur = getLiveBoardGroups(bridge, dim).find((g) => g.id === groupId);
    if (!cur) return { ok: false, msg: "编组不存在" };
    const unique = [...new Set(nextMembers)];
    if (unique.length < 2) {
      const r = liveRemoveBoardGroup(bridge, dim, groupId);
      return r.ok ? { ok: true, dissolved: true } : r;
    }
    if (typeof bridge.Game.removeBoardGroup !== "function" || typeof bridge.Game.createBoardGroup !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本不支持修改编组成员" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    const backup = { name: cur.name, color: cur.color, members: [...cur.members] };
    let created;
    let errMsg = "";
    let failed = false;
    try {
      const res = bridge.attempt(() => {
        try {
          bridge.Game.removeBoardGroup(groupId);
          created = bridge.Game.createBoardGroup(unique, backup.name, backup.color);
          return created;
        } catch (e) {
          try {
            bridge.Game.createBoardGroup(backup.members, backup.name, backup.color);
          } catch {
          }
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false || !created) return { ok: false, msg: errMsg || "更新编组成员失败" };
      return { ok: true, group: created };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function canMoveLiveNodes(bridge, dim, ids, dgx, dgy) {
    if (!ids.length) return { ok: false, reason: "未选中任何节点" };
    if (dgx === 0 && dgy === 0) return { ok: true };
    const dx = Math.round(dgx) * CELL_PX_X;
    const dy = Math.round(dgy) * CELL_PX_Y;
    if (typeof bridge.Game.createNodeMovePreview === "function") {
      if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
      bridge.Game.setDimension?.(dim);
      try {
        const preview = bridge.Game.createNodeMovePreview(ids);
        preview(dx, dy);
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: e instanceof Error ? e.message : String(e) };
      }
    }
    const positions = bridge.Game.state.positions || {};
    const prefix = `connection:${dim}:`;
    const idSet = new Set(ids);
    const bounds = bridge.Game.boardBounds?.(dim) ?? bridge.Game.state.boardBounds?.[dim];
    for (const id of ids) {
      const cur = positions[prefix + id];
      if (!cur) return { ok: false, reason: "存在未挂载在 2D 连接画布的容器" };
      const tx = cur.x + dx, ty = cur.y + dy, w = cur.w || 240, h = cur.h || 520;
      if (bounds && (tx < bounds.left || ty < bounds.top || tx + w > bounds.right || ty + h > bounds.bottom)) {
        return { ok: false, reason: "超出 2D 网格边界，请先在 2D 画布扩张边缘" };
      }
      for (const [k, p] of Object.entries(positions)) {
        if (!k.startsWith(prefix) || !p) continue;
        const oid = k.slice(prefix.length);
        if (idSet.has(oid)) continue;
        const ow = p.w || 240, oh = p.h || 520;
        if (tx < p.x + ow && tx + w > p.x && ty < p.y + oh && ty + h > p.y) {
          return { ok: false, reason: "在 2D 画布上会与组外卡片重叠" };
        }
      }
    }
    return { ok: true };
  }
  function liveMoveNodes(bridge, dim, ids, dgx, dgy) {
    if (ids.length === 0) return { ok: false, msg: "未选中任何节点" };
    if (dgx === 0 && dgy === 0) return { ok: true };
    if (typeof bridge.Game.moveNodes !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.moveNodes 接口" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    const dx = Math.round(dgx) * CELL_PX_X;
    const dy = Math.round(dgy) * CELL_PX_Y;
    let errMsg = "";
    let failed = false;
    try {
      const res = bridge.attempt(() => {
        try {
          return bridge.Game.moveNodes(ids, dx, dy);
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false) return { ok: false, msg: errMsg || "整组移动失败（与组外卡片重叠或超出边界）" };
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function liveDeployEntity(bridge, dim, id, gx, gy) {
    const game = bridge.Game;
    const result = runAction(bridge, dim, () => {
      const entity = game.deployables?.(dim).find((e) => e.id === id);
      if (!entity || !game.placeFactoryEntity) throw Error("设备不在可部署库存中");
      if (gx === void 0 || gy === void 0) return game.placeFactoryEntity("deploy", id).id;
      const pos = cellToPx(gx, gy);
      if (!game.deployStorageMachine || entity.type === "portal") throw Error("请通过建造面板摆放该设备");
      try {
        return game.deployStorageMachine(id, pos.x, pos.y);
      } catch (e) {
        if (!String(e).includes("不能部署为连接卡片") || !bridge.ITEMS[entity.type]?.device) throw e;
        const dest = canMoveLiveNode(bridge, dim, id, gx, gy);
        if (!dest.ok) throw Error(dest.reason);
        const placed = game.placeFactoryEntity("deploy", id);
        game.state.positions[`connection:${dim}:${placed.id}`] = { ...pos, w: 240, h: 320 };
        return placed.id;
      }
    });
    return result.ok ? { ok: true, id: result.value } : result;
  }
  function liveBuildStructure(bridge, dim, id, target, options) {
    let relocated = true;
    const result = runAction(bridge, dim, () => {
      if (!bridge.Game.placeFactoryEntity) throw Error("当前版本不支持多方块建造");
      if (!target) return bridge.Game.placeFactoryEntity("build", id, void 0, options).id;
      if (!bridge.Game.moveNode) throw Error("当前版本不支持指定建造位置");
      const dest = canMoveLiveNode(bridge, dim, "@new", target.x, target.y, target.type);
      if (!dest.ok) throw Error(dest.reason);
      const built = bridge.Game.placeFactoryEntity("build", id, void 0, options);
      try {
        bridge.Game.moveNode(built.id, dest.px, dest.py);
      } catch {
        relocated = false;
      }
      return built.id;
    });
    return result.ok ? { ok: true, id: result.value, relocated } : result;
  }
  function livePackEntity(bridge, dim, id) {
    return runAction(bridge, dim, () => {
      if (!bridge.Game.pack) throw Error("当前版本不支持回收");
      bridge.Game.pack(id);
    });
  }
  function liveDismantleEntities(bridge, dim, ids, options) {
    const result = runAction(bridge, dim, () => {
      if (!bridge.Game.dismantle) throw Error("当前版本不支持拆除");
      return bridge.Game.dismantle(ids, options);
    }, options?.preview);
    return result.ok ? { ok: true, result: result.value } : result;
  }
  const parts = {
    c: "机壳",
    s: "主控",
    h: "加热线圈",
    m: "消声仓",
    e: "能源仓",
    P: "管束",
    v: "观察窗",
    t: "转子",
    a: "锅筒",
    b: "燃烧室",
    k: "齿轮箱",
    I: "金属块",
    H: "蒸汽仓",
    A: "框架",
    V: "过滤器",
    D: "门体",
    d: "排液口",
    u: "焦黑储罐",
    w: "罐壁",
    j: "仪表玻璃",
    q: "阀门",
    F: "门框",
    N: "下界传送面",
    G: "花园传送面",
    l: "玻璃",
    i: "输入总线",
    o: "输出总线",
    f: "流体输入",
    g: "流体输出",
    r: "维护仓"
  };
  const rimWidth = 0.17;
  function collectorRim(x, y) {
    const t = rimWidth;
    return [
      [0, y ? 1 - t : 0, 1, y ? 1 : t],
      [x ? 1 - t : 0, y ? 0 : t, x ? 1 : t, y ? 1 - t : 1]
    ];
  }
  function collectorSurface(level) {
    return 0.04 + 0.88 * Math.max(0, Math.min(1, level));
  }
  function blueprint(rows2, captions, note) {
    const h = rows2.length, d = rows2[0]?.length, w = rows2[0]?.[0]?.length;
    if (!w || !d || captions.length !== h) throw Error("无效的蓝图尺寸");
    const blocks = [];
    rows2.forEach((floor, i) => {
      if (floor.length !== d) throw Error("蓝图层深度不一致");
      floor.forEach((row, j) => {
        if (row.length !== w) throw Error("蓝图行宽不一致");
        [...row].forEach((part, x) => {
          if (part === ".") return;
          if (!(part in parts)) throw Error("未知蓝图部件：" + part);
          blocks.push({ x, y: d - 1 - j, z: h - 1 - i, part });
        });
      });
    });
    if (blocks.filter((b) => b.part === "s").length !== 1) throw Error("需要一个主控");
    return { w, d, h, blocks, layers: captions.slice().reverse(), note };
  }
  const registry = /* @__PURE__ */ new Map([
    ["gt_ebf", blueprint([
      ["cgc", "cmc", "ccc"],
      ["hhh", "h.h", "hhh"],
      ["hhh", "h.h", "hhh"],
      ["iso", "fce", "rec"]
    ], ["消声仓与排气口", "上层线圈 ×8", "下层线圈 ×8", "主控与总线"], "16 块线圈 · 仓位为示意，不改变接线")],
    ["brick_blast_furnace", blueprint([
      ["ccc", "c.c", "ccc"],
      ["ccc", "c.c", "ccc"],
      ["csc", "c.c", "ccc"],
      ["ccc", "ccc", "ccc"]
    ], ["烟道开口", "上层炉膛", "主控与炉膛", "耐火砖底座"], "中空炉膛 · 顶部排烟")],
    ["coke_oven", blueprint([
      ["ccc", "ccc", "ccc"],
      ["csc", "c.c", "ccc"],
      ["ccc", "ccc", "ccc"]
    ], ["炉顶", "炉门与炭化室", "炉底"], "空心炭化室 · 结构示意")],
    ["power_reactor", blueprint([
      ["cgc", "chc", "ccc"],
      ["csc", "vPv", "crc"],
      ["ioc", "fec", "ccc"]
    ], ["加热线圈与输出", "中央管道与观察窗", "能源与物料总线"], "中央 PTFE 管道与相邻线圈；观察窗为 2 块机壳上的液位示意，不另耗玻璃")],
    ["power_turbine", blueprint([
      ["ccc", "cmc", "ccc"],
      ["ctc", "ctv", "ctc"],
      ["fsg", "cec", "crc"]
    ], ["排汽口", "转子与轴承", "主控与蒸汽仓"], "大型蒸汽涡轮 · 示意结构")]
  ]);
  for (const size of boilerSizes) {
    const { width: w, height } = boilerShape(size);
    const floors = Array.from({ length: height }, (_, z) => Array.from({ length: w }, (_2, y) => Array.from({ length: w }, (_3, x) => {
      const center = Math.floor(w / 2);
      if (z === 0) return y === 0 && x === center ? "s" : "b";
      if (z === height - 1 && x === center && y === center) return "m";
      return x === center && y === center ? "P" : "a";
    }).join("")));
    const names = floors.map((_, z) => z === 0 ? "燃烧室" : z === height - 1 ? "蒸汽出口" : "锅筒与管束");
    registry.set(`power_boiler_${size}`, blueprint(floors.reverse(), names.reverse(), `${size} 块锅筒 · RC 锅炉示意`));
  }
  for (const [type, rows2] of Object.entries(patterns)) {
    const approximate = /^(smeltery|cleanroom|forestry|collector|steamOven|autoFurnace)/.test(type);
    const captions = rows2.map((floor, i) => floor.some((row) => row.includes("s")) ? "主控层" : i === 0 ? "顶层" : i === rows2.length - 1 ? "底座" : "中间层");
    const plan = blueprint(rows2, captions, approximate ? "结构示意 · 非逐块施工图" : "按结构层形展示 · 仓位示意");
    plan.schematic = approximate;
    if (type === "cleanroom") {
      plan.layers = ["地板", "门下半与能源、维护仓", "门上半", "顶置主控和 8 块过滤器"];
      plan.note = "内部 3×3×2 · 一扇门占两格，实际仅消耗一扇；仓位示意";
    }
    if (type === "smeltery") {
      plan.renderBlocks = plan.blocks.slice();
      for (const [i, floor] of rows2.entries()) for (const [j, row] of floor.entries()) {
        for (let x = 0; x < plan.w; x++) {
          const edge = x === 0 || x === plan.w - 1 || j === 0 || j === plan.d - 1;
          if (edge && row[x] === ".") plan.renderBlocks.push({ x, y: plan.d - 1 - j, z: plan.h - 1 - i, part: "c" });
        }
      }
      plan.layers = ["5×5 底座（内底 3×3）", "连续炉沿、主控、排液口和储罐"];
      plan.note = "中央 3×3 敞口；底座外圈和炉墙四角仅作装饰，不额外消耗材料";
    }
    if (type === "collector") {
      plan.openBasin = true;
      plan.layers = ["集水器底座", "敞口槽沿"];
      plan.note = "顶部敞口 · 图鉴水位为示意，场景随储水量变化";
    }
    registry.set(`shape:${type}`, plan);
  }
  function tankPlan$1(w, h, gauges) {
    const blocks = [], panels = [];
    for (let z = 0; z < h; z++) for (let y = w - 1; y >= 0; y--) for (let x = 0; x < w; x++) {
      const edges = Number(!x || x === w - 1) + Number(!y || y === w - 1) + Number(!z || z === h - 1);
      if (!edges) continue;
      const valve = !z && x === Math.floor(w / 2) && y === x;
      const p = { x, y, z, part: valve ? "q" : "w" };
      blocks.push(p);
      if (edges === 1 && !valve) panels.push(p);
    }
    const priority = (b) => (b.y === w - 1 ? 0 : b.x === w - 1 ? 1 : b.z === h - 1 ? 2 : 3) * 100 + Math.abs((b.y === w - 1 ? b.x : b.y) - Math.floor(w / 2)) * 10 + b.z;
    panels.sort((a, b) => priority(a) - priority(b));
    const count = Math.min(panels.length, Math.max(0, Math.trunc(gauges)));
    for (let i = 0; i < count; i++) panels[i].part = "j";
    return { w, d: w, h, blocks, layers: Array.from({ length: h }, (_, i) => i === 0 ? "底部阀门" : i === h - 1 ? "罐顶" : "罐壁"), note: `罐壁 ${blocks.length - count - 1} · 仪表玻璃 ${count} · 底阀 1（位置示意）` };
  }
  function gatePlan(garden) {
    const blocks = [];
    for (let z = 0; z < 5; z++) for (let x = 0; x < 4; x++) blocks.push({ x, y: 0, z, part: !x || x === 3 || !z || z === 4 ? "F" : garden ? "G" : "N" });
    return { w: 4, d: 1, h: 5, blocks, layers: ["门槛", "传送面", "传送面", "传送面", "门楣"], note: "门框与连续传送面 · 等比示意", schematic: true };
  }
  registry.set("portal", gatePlan(false));
  registry.set("gardenPortal", gatePlan(true));
  function modelFor(spec) {
    const { w, d, h } = spec;
    let key = spec.modelKey ?? spec.tileKey;
    if (key.startsWith("rcTank_")) {
      const count = spec.gauges ?? 0;
      key = `tank:${w}:${h}:${count}`;
      if (!registry.has(key)) registry.set(key, tankPlan$1(w, h, count));
    } else if (key === "schematic") {
      key = `fallback:${w}:${d}:${h}`;
      if (!registry.has(key)) {
        const rows2 = Array.from({ length: h }, () => Array.from({ length: d }, () => "c".repeat(w)));
        rows2[h - 1][0] = "s" + "c".repeat(w - 1);
        registry.set(key, { ...blueprint(rows2, rows2.map(() => "示意层"), "通用示意模型 · 不代表实际配方"), schematic: true });
      }
    }
    const b = registry.get(key);
    return b && b.w === w && b.d === d && b.h === h ? b : void 0;
  }
  const layerPitch = 1.95;
  const cache$1 = /* @__PURE__ */ new WeakMap();
  function visibleBlocks(b, rot, mode = "full", layer = 0) {
    const facing = rot === 1 && b.w === b.d ? 1 : 0;
    const key = `${mode}:${mode === "layer" ? layer : 0}:${facing}`;
    let views = cache$1.get(b);
    if (!views) cache$1.set(b, views = /* @__PURE__ */ new Map());
    const known = views.get(key);
    if (known) return known;
    const blocks = (b.renderBlocks ?? b.blocks).filter((p) => mode !== "layer" || p.z === layer).map((p) => facing ? { ...p, x: p.y, y: b.w - 1 - p.x } : p).filter((p) => mode !== "section" || b.d === 1 || p.z === 0 || p.x < b.w - 1 && p.y < b.d - 1);
    const cells = new Set(blocks.map((p) => `${p.x},${p.y},${p.z}`));
    const result = [];
    for (const { x, y, z, part } of blocks) {
      const top = mode === "explode" || !cells.has(`${x},${y},${z + 1}`);
      const right = !cells.has(`${x + 1},${y},${z}`);
      const front = !cells.has(`${x},${y + 1},${z}`);
      if (top || right || front) result.push({ x, y, z: mode === "explode" ? z * layerPitch : z, part, top, right, front });
    }
    views.set(key, result);
    return result;
  }
  const hologramColors = {
    ok: [0.2, 1, 0.59],
    missing: [1, 0.72, 0.12],
    conflict: [1, 0.23, 0.24]
  };
  function shortages(costs, owned) {
    return Object.entries(costs).map(([id, need]) => ({ id, missing: need - owned(id) })).filter((row) => row.missing > 0);
  }
  function placementState(blocked, ready) {
    return blocked ? "conflict" : ready ? "ok" : "missing";
  }
  function assembledLayers(elapsed, height) {
    return Math.min(height, 1 + Math.floor(Math.max(0, elapsed) / 220));
  }
  function formatCount(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
    return String(Math.round(n));
  }
  function getDisplayCells(bridge, storageId, dim) {
    if (bridge.storageDisplayCells) {
      try {
        return bridge.storageDisplayCells(storageId, dim) ?? [];
      } catch {
      }
    }
    const cells = bridge.Game.storageCells?.(storageId, dim) ?? [];
    return cells.map((cell, index) => ({ cell, index, total: cell?.n ?? 0 }));
  }
  function cellLabel(bridge, cell, total) {
    const ent = cell.entity ? bridge.Game.storageEntity?.(cell.entity) : null;
    const base = bridge.storageItemName ? bridge.storageItemName(cell, ent) : bridge.ITEMS[cell.item]?.name || cell.item;
    const extra = ent && bridge.Game.isBucket?.(ent.type) && bridge.bucketContentLabel ? ` · ${bridge.bucketContentLabel(ent)}` : "";
    return `${base} × ${total ?? cell.n}${extra}`;
  }
  function cellIconHtml(bridge, cell) {
    const ent = cell.entity ? bridge.Game.storageEntity?.(cell.entity) : null;
    if (ent && bridge.Game.isBucket?.(ent.type) && bridge.bucketImage) {
      return bridge.bucketImage(ent);
    }
    return bridge.itemImage ? bridge.itemImage(cell.item) : "";
  }
  function runTx(bridge, dim, fn) {
    try {
      if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
      bridge.Game.setDimension?.(dim);
      let errMsg = "";
      let failed = false;
      const res = bridge.attempt(() => {
        try {
          fn();
        } catch (e) {
          failed = true;
          errMsg = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (failed || res === false) return { ok: false, msg: errMsg || "搬运失败" };
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e instanceof Error ? e.message : String(e) };
    }
  }
  function pickMachineInputSlot(bridge, deviceId, item) {
    const d = bridge.Game.node(deviceId);
    if (!d || !bridge.Game.itemSlots || !bridge.Game.machineItemCells) return 0;
    const cap = bridge.Game.itemSlots(d).in;
    if (cap <= 0) return -1;
    const cells = bridge.Game.machineItemCells(d, "in");
    for (let i = 0; i < cap; i++) {
      const c = cells[i];
      if (c && c.item === item && c.n < 64) return i;
    }
    for (let i = 0; i < cap; i++) {
      if (!cells[i]) return i;
    }
    return 0;
  }
  function withPartialStorageCell(bridge, dim, src, count, moveIndex) {
    const want = count !== void 0 ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
    if (want >= src.n || src.n <= 1) {
      moveIndex(src.index);
      return;
    }
    if (!bridge.Game.splitStorageCell) {
      throw new Error("当前 GTIdle 版本不支持分堆（缺少 splitStorageCell）");
    }
    const splitIdx = bridge.Game.splitStorageCell(src.ownerId, src.index, want, dim);
    try {
      moveIndex(splitIdx);
    } catch (err) {
      try {
        bridge.Game.moveStorageCell?.(src.ownerId, splitIdx, src.ownerId, src.index, dim);
      } catch {
      }
      throw err;
    }
  }
  function transferToStorage(bridge, dim, src, targetStorageId, targetIndex, count) {
    const want = count !== void 0 ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
    if (src.kind === "storage") {
      if (src.ownerId === targetStorageId && (targetIndex === null || targetIndex === src.index)) {
        if (want < src.n && targetIndex === null && bridge.Game.splitStorageCell) {
          return runTx(bridge, dim, () => {
            bridge.Game.splitStorageCell(src.ownerId, src.index, want, dim);
          });
        }
        return { ok: true };
      }
      if (!bridge.Game.moveStorageCell) return { ok: false, msg: "未找到 moveStorageCell 接口" };
      return runTx(bridge, dim, () => {
        withPartialStorageCell(bridge, dim, src, want, (idx) => {
          bridge.Game.moveStorageCell(src.ownerId, idx, targetStorageId, targetIndex, dim);
        });
      });
    }
    if (!bridge.Game.takeMachineItemToStorage) return { ok: false, msg: "未找到 takeMachineItemToStorage 接口" };
    return runTx(bridge, dim, () => {
      bridge.Game.takeMachineItemToStorage(
        src.ownerId,
        src.side ?? "out",
        src.item,
        want,
        targetStorageId,
        targetIndex,
        dim,
        src.index
      );
    });
  }
  function transferToMachineSlot(bridge, dim, src, targetDeviceId, targetSide, targetIndex, count) {
    if (targetSide !== "in") return { ok: false, msg: "只能向机器的输入格投放物品" };
    const slot = targetIndex ?? pickMachineInputSlot(bridge, targetDeviceId, src.item);
    if (slot < 0) return { ok: false, msg: "该机器没有可用的物品输入格" };
    const want = count !== void 0 ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
    if (src.kind === "storage") {
      if (!bridge.Game.putStorageCellInMachine) return { ok: false, msg: "未找到 putStorageCellInMachine 接口" };
      return runTx(bridge, dim, () => {
        withPartialStorageCell(bridge, dim, src, want, (idx) => {
          bridge.Game.putStorageCellInMachine(src.ownerId, idx, targetDeviceId, "in", slot, dim);
        });
      });
    }
    if (src.ownerId === targetDeviceId && src.side === "in" && src.index === slot) return { ok: true };
    if (!bridge.Game.moveMachineCell) return { ok: false, msg: "未找到 moveMachineCell 接口" };
    return runTx(bridge, dim, () => {
      bridge.Game.moveMachineCell(src.ownerId, src.side ?? "out", src.index, targetDeviceId, "in", slot, dim);
    });
  }
  function transferFluidCarrier(bridge, dim, src, targetNodeId, targetFluid, slotIndex = null, forcePour = false) {
    if (src.kind !== "storage") return { ok: false, msg: "请从背包或容器拖动桶/流体单元" };
    const targetNode = bridge.Game.node(targetNodeId);
    if (!targetNode) return { ok: false, msg: "目标不存在" };
    const targetDef = bridge.ITEMS[targetNode.type] ?? {};
    const isContainerTank = !!targetDef.container && !!targetDef.volume;
    const ent = src.entity ? bridge.Game.storageEntity?.(src.entity) : null;
    const bucketId = ent && bridge.Game.isBucket?.(ent.type) ? src.entity : null;
    const isCell = !!bridge.Game.isFluidCell?.(src.item);
    if (!bucketId && !isCell) return { ok: false, msg: "仅支持桶或流体单元操作流体槽" };
    const direction = forcePour ? "pour" : isCell ? src.item === "emptyCell" ? "take" : "pour" : bridge.Game.bucketDragDirection?.(bucketId, targetNodeId, targetFluid, slotIndex) ?? "pour";
    if (isContainerTank) {
      return runTx(bridge, dim, () => {
        if (isCell) bridge.Game.useFluidCellOnContainer?.(src.ownerId, src.index, targetNodeId, dim, { direction });
        else bridge.Game.useBucketOnContainer?.(bucketId, targetNodeId, dim, { direction });
      });
    }
    let fluid = targetFluid || "";
    if (!fluid) {
      if (ent?.content?.id) fluid = ent.content.id;
      else if (bridge.Game.machineFluidSlots) {
        const fs = bridge.Game.machineFluidSlots(targetNode);
        fluid = fs?.slots.find((s) => s.fluid)?.fluid ?? "";
      }
    }
    return runTx(bridge, dim, () => {
      if (isCell) bridge.Game.useFluidCellOnMachine?.(src.ownerId, src.index, targetNodeId, fluid, dim, slotIndex, { direction });
      else bridge.Game.useBucketOnMachine?.(bucketId, targetNodeId, fluid, dim, slotIndex, { direction });
    });
  }
  function transferTo3DNode(bridge, dim, src, targetNodeId, forcePour = false, count) {
    const targetNode = bridge.Game.node(targetNodeId);
    if (!targetNode) return { ok: false, msg: "目标机器不存在" };
    const def = bridge.ITEMS[targetNode.type] ?? {};
    const ent = src.entity ? bridge.Game.storageEntity?.(src.entity) : null;
    const isFluidCarrier = src.kind === "storage" && (ent && bridge.Game.isBucket?.(ent.type) || bridge.Game.isFluidCell?.(src.item));
    if (def.container && def.volume) {
      if (!isFluidCarrier) return { ok: false, msg: "储罐只能使用桶或流体单元装卸液体" };
      return transferFluidCarrier(bridge, dim, src, targetNodeId, void 0, null, forcePour);
    }
    if (def.container && def.slots) {
      return transferToStorage(bridge, dim, src, targetNodeId, null, count);
    }
    if (def.device) {
      if (isFluidCarrier && (bridge.Game.machineFluidSlots?.(targetNode)?.slots.length || targetNode.buffer)) {
        const fRes = transferFluidCarrier(bridge, dim, src, targetNodeId, void 0, null, forcePour);
        if (fRes.ok) return fRes;
      }
      return transferToMachineSlot(bridge, dim, src, targetNodeId, "in", null, count);
    }
    return { ok: false, msg: "该建筑不支持手动投放物品" };
  }
  function takeAllMachineOutputs(bridge, dim, deviceId) {
    const d = bridge.Game.node(deviceId);
    if (!d || !bridge.Game.machineItemCells || !bridge.Game.takeMachineItemToStorage) {
      return { ok: false, msg: "无法读取机器输出格" };
    }
    const cells = bridge.Game.machineItemCells(d, "out");
    const filled = cells.map((c, idx) => c ? { c, idx } : null).filter((x) => !!x);
    if (!filled.length) return { ok: false, msg: "输出格为空" };
    let taken = 0;
    let lastErr = "";
    for (let i = filled.length - 1; i >= 0; i--) {
      const { c, idx } = filled[i];
      const r = runTx(bridge, dim, () => {
        bridge.Game.takeMachineItemToStorage(deviceId, "out", c.item, c.n, "inventory", null, dim, idx);
      });
      if (r.ok) taken++;
      else lastErr = r.msg || "背包空间不足";
    }
    if (!taken) return { ok: false, msg: lastErr || "取出失败" };
    return { ok: true, msg: `已取出 ${taken} 格产物到背包` };
  }
  function organizeLiveStorage(bridge, dim, storageId) {
    if (!bridge.Game.organizeStorage) return { ok: false, msg: "当前版本不支持整理" };
    return runTx(bridge, dim, () => {
      bridge.Game.organizeStorage(storageId, "name", dim);
    });
  }
  function rankQuickStackTargets(item, containers) {
    const list = [];
    for (const c of containers) {
      const cnt = c.inventory?.[item] ?? 0;
      if (cnt > 0) list.push({ id: c.id, count: cnt });
    }
    list.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
    return list;
  }
  function quickStackBackpackToWorld(bridge, dim) {
    const { Game, ITEMS } = bridge;
    if (!Game.storageCells || !Game.moveStorageCell) {
      return { ok: false, movedStacks: 0, movedItems: 0, skippedFull: 0, details: [], msg: "当前 GTIdle 版本未暴露存储格子搬运接口" };
    }
    const validContainers = Game.state.containers.filter((c) => {
      if (!c.deployed || c.dim !== dim) return false;
      const def = ITEMS[c.type];
      if (!def || !def.container || !def.slots || def.global) return false;
      if (def.trashKind) return false;
      return true;
    });
    if (!validContainers.length) {
      return { ok: true, movedStacks: 0, movedItems: 0, skippedFull: 0, details: [], msg: "当前维度暂无已部署的储物容器" };
    }
    const containerStocks = validContainers.map((c) => {
      const inv = {};
      if (c.inventory) {
        for (const [k, v] of Object.entries(c.inventory)) {
          if (typeof v === "number" && v > 0) inv[k] = v;
        }
      }
      if (!Object.keys(inv).length) {
        for (const cell of Game.storageCells(c.id, dim)) {
          if (cell && !cell.entity && cell.n > 0) {
            inv[cell.item] = (inv[cell.item] ?? 0) + cell.n;
          }
        }
      }
      return { id: c.id, type: c.type, label: c.label, inventory: inv };
    });
    const labelOf = (c) => {
      const base = ITEMS[c.type]?.name || c.type;
      return c.label?.trim() ? `${c.label.trim()} (${base})` : `${base} #${c.id.slice(1)}`;
    };
    const metaById = new Map(containerStocks.map((c) => [c.id, c]));
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    Game.setDimension?.(dim);
    const bagCells = Game.storageCells("inventory", dim);
    const details = [];
    let movedStacks = 0;
    let movedItems = 0;
    let skippedFull = 0;
    for (let i = bagCells.length - 1; i >= 0; i--) {
      const cell = Game.storageCells("inventory", dim)[i];
      if (!cell || cell.n <= 0) continue;
      if (cell.entity) continue;
      const itemDef = ITEMS[cell.item];
      if (itemDef?.tool || itemDef?.equipBackpack) continue;
      const candidates = rankQuickStackTargets(cell.item, containerStocks);
      if (!candidates.length) continue;
      let placed = false;
      for (const cand of candidates) {
        try {
          Game.moveStorageCell("inventory", i, cand.id, null, dim);
          const targetMeta = metaById.get(cand.id);
          targetMeta.inventory[cell.item] = (targetMeta.inventory[cell.item] ?? 0) + cell.n;
          movedStacks++;
          movedItems += cell.n;
          details.push({
            item: cell.item,
            itemName: ITEMS[cell.item]?.name || cell.item,
            count: cell.n,
            targetId: cand.id,
            targetName: labelOf(targetMeta)
          });
          placed = true;
          break;
        } catch {
        }
      }
      if (!placed) skippedFull++;
    }
    if (movedStacks > 0) {
      try {
        Game.save();
        bridge.render();
      } catch {
      }
    }
    if (movedStacks === 0) {
      const msg = skippedFull > 0 ? `未归仓：${skippedFull} 组匹配物品对应的目标箱子已满` : "背包中没有与当前维度箱子匹配的物品";
      return { ok: true, movedStacks: 0, movedItems: 0, skippedFull, details, msg };
    }
    const targetCount = new Set(details.map((d) => d.targetId)).size;
    const fullNote = skippedFull > 0 ? `（另有 ${skippedFull} 组因箱满跳过）` : "";
    return {
      ok: true,
      movedStacks,
      movedItems,
      skippedFull,
      details,
      msg: `快速归仓完成：${movedStacks} 组（共 ${movedItems} 个）已放入 ${targetCount} 个箱子${fullNote}`
    };
  }
  function describeQuickStackTarget(bridge, dim, item) {
    const { Game, ITEMS } = bridge;
    const candidates = [];
    for (const c of Game.state.containers) {
      if (!c.deployed || c.dim !== dim) continue;
      const def = ITEMS[c.type];
      if (!def?.container || !def.slots || def.global || def.trashKind) continue;
      if ((c.inventory?.[item] ?? 0) > 0) candidates.push(c);
    }
    const ranked = rankQuickStackTargets(item, candidates);
    if (!ranked.length) return null;
    const best = candidates.find((c) => c.id === ranked[0].id);
    const base = ITEMS[best.type]?.name || best.type;
    const targetName = best.label?.trim() ? best.label.trim() : `${base} #${best.id.slice(1)}`;
    return { targetName, count: ranked[0].count };
  }
  function matchesItemQuery(bridge, itemId, query) {
    const q = query.trim();
    if (!q) return true;
    const score = bridge.Search?.score;
    const doc = bridge.Catalog?.itemDocument?.(itemId);
    if (score && doc) {
      try {
        return score(q, doc, itemId) >= 0;
      } catch {
      }
    }
    const low = q.toLowerCase();
    const name = (bridge.ITEMS[itemId]?.name || "").toLowerCase();
    return name.includes(low) || itemId.toLowerCase().includes(low);
  }
  function matchesNodeQuery(bridge, info, query) {
    const q = query.trim();
    if (!q) return true;
    const score = bridge.Search?.score;
    const doc = bridge.Catalog?.itemDocument?.(info.gtType);
    if (score) {
      try {
        return score(q, doc ?? info.gtType, info.id, info.customLabel ?? "", info.statusText ?? "", info.lastRecipe ?? "") >= 0;
      } catch {
      }
    }
    const low = q.toLowerCase();
    const base = (bridge.ITEMS[info.gtType]?.name || info.gtType).toLowerCase();
    return base.includes(low) || info.id.toLowerCase().includes(low) || info.gtType.toLowerCase().includes(low) || (info.customLabel || "").toLowerCase().includes(low);
  }
  function discardTransferSource(bridge, dim, src, count) {
    const { Game } = bridge;
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    Game.setDimension?.(dim);
    if (src.kind === "storage") {
      const req = count !== void 0 ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
      if (typeof Game.discardStorageCell !== "function") {
        return { ok: false, msg: "当前 GTIdle 版本未暴露 discardStorageCell 接口" };
      }
      if (req >= src.n || src.entity) {
        return runTx(bridge, dim, () => {
          Game.discardStorageCell(src.ownerId, src.index, dim);
        });
      }
      if (typeof Game.splitStorageCell === "function") {
        return runTx(bridge, dim, () => {
          let splitIdx = -1;
          try {
            splitIdx = Game.splitStorageCell(src.ownerId, src.index, req, dim);
          } catch {
            splitIdx = -1;
          }
          if (splitIdx >= 0) {
            Game.discardStorageCell(src.ownerId, splitIdx, dim);
          } else if (typeof Game.discard === "function") {
            Game.discard(src.item, req, dim, null, src.ownerId);
          } else {
            throw new Error("容器暂无空格用于分堆丢弃，请直接丢弃整格");
          }
        });
      }
      if (typeof Game.discard === "function") {
        return runTx(bridge, dim, () => {
          Game.discard(src.item, req, dim, null, src.ownerId);
        });
      }
      return { ok: false, msg: "当前 GTIdle 版本不支持部分丢弃" };
    }
    if (src.kind === "machine") {
      const req = count !== void 0 ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
      const node = Game.node(src.ownerId);
      const side = src.side ?? "out";
      const buf = node?.itemBuffer?.[side];
      if (!buf || (buf[src.item] ?? 0) < req) {
        return { ok: false, msg: "机器槽位中该物品数量不足" };
      }
      return runTx(bridge, dim, () => {
        buf[src.item] = Math.max(0, (buf[src.item] ?? 0) - req);
        if (buf[src.item] === 0) delete buf[src.item];
      });
    }
    return { ok: false, msg: "无法丢弃该来源物品" };
  }
  function discardContainerFluid(bridge, dim, containerId, fluidId, amount) {
    const { Game } = bridge;
    if (typeof Game.discard !== "function") {
      return { ok: false, msg: "当前 GTIdle 版本未暴露 Game.discard 接口" };
    }
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    Game.setDimension?.(dim);
    const c = Game.storageEntity?.(containerId);
    const avail = c?.fluids?.[fluidId] ?? (c?.content?.id === fluidId ? c.content.n : 0);
    if (!(avail > 0)) return { ok: false, msg: "该储罐中没有对应流体" };
    const n = amount === "all" ? avail : Math.min(avail, Math.floor(amount));
    if (!(n > 0)) return { ok: false, msg: "请输入大于 0 的丢弃数量" };
    return runTx(bridge, dim, () => {
      Game.discard(fluidId, n, dim, containerId);
    });
  }
  function text(el, value) {
    if (!el || el.textContent === value) return;
    if (el.firstChild instanceof Text && !el.firstChild.nextSibling) el.firstChild.data = value;
    else el.textContent = value;
  }
  function rows(parent, items, key, create, update) {
    const keys = new Set(items.map(key));
    const old = /* @__PURE__ */ new Map();
    for (const node of Array.from(parent.children)) {
      const id = node.dataset.rowKey;
      if (id === void 0 || !keys.has(id)) node.remove();
      else old.set(id, node);
    }
    let cursor = parent.firstElementChild;
    for (const item of items) {
      const id = key(item);
      const node = old.get(id) ?? create(item);
      if (!old.has(id)) node.dataset.rowKey = id;
      update(node, item);
      if (node === cursor) cursor = cursor.nextElementSibling;
      else parent.insertBefore(node, cursor);
    }
  }
  function machineRows(bridge, raw, side) {
    const cap = raw && bridge.Game.machineItemCells ? bridge.Game.itemSlots?.(raw)[side] : 0;
    if (!cap) return [];
    const cells = bridge.Game.machineItemCells(raw, side);
    return Array.from({ length: cap }, (_, index) => ({ index, cell: cells[index] ?? null, total: cells[index]?.n ?? 0 }));
  }
  function syncGrid(grid, bridge, owner, cells, query, side) {
    if (!grid) return;
    if (!cells.length && !side) {
      if (!grid.firstElementChild?.classList.contains("gt3d-hint")) {
        const hint = document.createElement("div");
        hint.className = "gt3d-hint";
        hint.textContent = "暂无格子";
        hint.style.margin = "0";
        grid.replaceChildren(hint);
      }
      return;
    }
    rows(grid, cells, (r) => String(r.index), ({ index }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gt3d-cell";
      btn.dataset.gt3dCellKind = side ? "machine" : "storage";
      btn.dataset.gt3dOwner = owner;
      btn.dataset.gt3dIdx = String(index);
      if (side) btn.dataset.gt3dSide = side;
      return btn;
    }, (btn, { cell, total }) => {
      const data = btn.dataset;
      if (!cell && !data.gt3dItem) return;
      btn.classList.toggle("filled", !!cell);
      const match = !!cell && !!query && matchesItemQuery(bridge, cell.item, query);
      btn.classList.toggle("search-hit", match);
      btn.classList.toggle("search-dim", !!cell && !!query && !match);
      if (!cell) {
        btn.replaceChildren();
        delete data.gt3dItem;
        delete data.gt3dEnt;
        delete data.gt3dTip;
        delete data.gt3dN;
        return;
      }
      const tip = side ? `${bridge.ITEMS[cell.item]?.name || cell.item} × ${cell.n}` : cellLabel(bridge, cell, total);
      if (data.gt3dItem !== cell.item || data.gt3dEnt !== cell.entity || cell.entity && data.gt3dTip !== tip) {
        data.gt3dItem = cell.item;
        if (cell.entity) data.gt3dEnt = cell.entity;
        else delete data.gt3dEnt;
        const count = document.createElement("span");
        count.className = "cq";
        btn.replaceChildren(count);
        btn.insertAdjacentHTML("afterbegin", cellIconHtml(bridge, cell));
      }
      if (data.gt3dN !== String(cell.n)) data.gt3dN = String(cell.n);
      if (data.gt3dTip !== tip) data.gt3dTip = tip;
      text(btn.lastElementChild, formatCount(total));
    });
  }
  function syncFluids(parent, bridge, id, fluids, compact, tank) {
    rows(parent, fluids, (f) => f.slot !== void 0 ? `slot:${f.slot}` : tank ? "tank" + (fluids.length > 1 ? f.fluid : "") : String(f.fluid), () => {
      const row = document.createElement("div");
      row.className = compact ? "gt3d-fluid-row compact" : "gt3d-fluid-row";
      row.dataset.gt3dDropFluid = id;
      row.append(document.createElement("span"), document.createElement("span"));
      if (!tank) return row;
      const wrap = document.createElement("div");
      wrap.className = "gt3d-fluid-wrap";
      wrap.append(row);
      return wrap;
    }, (el, { fluid, n, capacity, slot }) => {
      const row = tank ? el.firstElementChild : el;
      const fid = fluid || "";
      const label = fid ? bridge.ITEMS[fid]?.name || fid : tank && !compact ? "空储罐（拖入桶/单元倒入）" : "空流体槽";
      const pct = capacity > 0 ? Math.max(0, Math.min(100, n / capacity * 100)) : n > 0 ? 100 : 0;
      if (slot !== void 0 && row.dataset.gt3dFluidSlot !== String(slot)) row.dataset.gt3dFluidSlot = String(slot);
      let fill = row.querySelector(".gt3d-fluid-fill");
      if (row.dataset.gt3dFluidId !== fid) {
        row.dataset.gt3dFluidId = fid;
        fill?.remove();
        fill = null;
      }
      if (fid && pct > 0) {
        if (!fill) {
          fill = document.createElement("i");
          fill.className = "gt3d-fluid-fill";
          const tex = bridge.fluidSurfaceTexture?.(fid, `gt3d-${compact ? "i" : "w"}-${id}-${slot ?? fid}`);
          if (tex) {
            fill.style.background = "transparent";
            fill.insertAdjacentHTML("afterbegin", tex);
          }
          row.prepend(fill);
        }
        fill.style.width = `${pct.toFixed(1)}%`;
      } else fill?.remove();
      text(row.lastElementChild.previousElementSibling, label);
      text(row.lastElementChild, `${Math.round(n)}${capacity > 0 ? ` / ${Math.round(capacity)}` : ""} mB`);
      if (!tank) return;
      let btn = el.querySelector("button");
      if (!fid || n <= 0) {
        btn?.remove();
        return;
      }
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gt3d-btn danger gt3d-fluid-discard-btn";
        btn.dataset.gt3dDiscardCid = id;
        el.append(btn);
      }
      if (btn.dataset.gt3dDiscardFluid !== fid) btn.dataset.gt3dDiscardFluid = fid;
      text(btn, `丢弃${label}`);
    });
  }
  const backgroundUrl = "data:image/webp;base64,UklGRuDQAgBXRUJQVlA4WAoAAAAgAAAA/wkAnwUASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDgg8s4CANAJDJ0BKgAKoAU+KRKIQyGhIRD43TAYAoSzt25+dI/daIuOpCk5Lnds1y7Dx8f/uOyd9/sH6fa8H0nyE5geVvVcNnEP+9zptDfvr51/XrxduQHo0+pdoXe/emL6T7f3cZ/7X6++3T/79X+f1cr+f/ff53/Jf8L/Cf//0qZR+N/v/8v/oP9r/jv2++hfkHw59s/gv8l/wf8d+5X4efzv/J/oPy59iPnf99/4f2M/a73+eVP9V/eP8j/7P8/////j9rP+Z/qv9b/l/95/Z////+PxV+mf+d/p/3v+gX+cf0j/P/3D/Kf+H/G////+fiL/k/7v/Tfvt9D/7n/y/9b/ev8T///+B9Df6B/X/+b/hP8//7f3////5Bf6f/gf539+PnD/Xv81/5v89/n///9AP87/sf/e/Pz/mfWV/uf/F7ov+P/8//89wv+h/4j/3f63/k////9fTx/vf+v/qP9T/+/9/9pX9N/2H/r/1/+s//3/o+xH+l/27/y/5f/V////k/QB/8P/////in/gH/o///ujfwD/p////t/B/4//dv7t/ZP8n/o/3W+lnzz+k/vf+P/yv+Y/tn/j/0n/g+q/yT7f+9/3D/Ff5/++/+n/afhD+W/s/4m/0n9uPl38x/i/+T8ovdz+U/XT8l/mP8r/mf7x+4X///N3+P/gfyN/rf/k/0n//+Sfol/pfs17gv5D/Ff7b/Xf8d/tv8b+5X2XfXf4f+u/sh/e//3/1/UP3D96/9V7BHt58+/0v+V/wf+//x/7i/cH9N/l/5//6v9J/TP/18sfzv7d+4B/av6H/iP7V/kv93/iv/7/3/sH/hf47+5f67/u/v//7Pf0+8f+z2Af4l/Pf9b/lP8z/5P8h////D+On9H/tv8p/kP+T/fP///3/jd+xf7j/2f7n/cf+j/cf/r8DP6P/PP9l/cP9D/5f8x///+/92v/d/4n+/////4+1X7ff+r9vf/t/7ftR/YL/m/tb/7SENFm5SLb7xPVZTvCP0Q1FboTH/4B0/BLnL63sdGdxbdWQygM+V/QvKbM+GzPhsz4XGmIeHNfrq/+ou9708E6lLCOxOkG9kw8SZrbG5QzrCkg1C795sekpmjp6+nNXakZzSISRzyopBqmUQD5kTvy5znqO1vov0EfRzrHG2V6W+RvP/AUYetGNCNBvnOcQCf3Baljcn4D5CMZp9A0N7hKK3Rit0YrdGK3Qo5cEIaE7Cjl5JfbtDXnQVtdH4l9gEkZLGgpJbHE/b6qSXakl2pJdqGt0CJ3ZI5iFsXmdBXh8HVujETLAVUVcpbDIZMT4TE9zmnhMSEQD7DzcdZUkxbjxczHZk2wlFWhjVpMVuhMaAqExPhMToYeZ9aleyiIdBSHOJtIP/G3BTU7xAVW8WLggJ0/TkxlxyRqGdaR249E10FODRb6EXyHJA0ycuvjNgeySc+t5hUssbNaJaxp0c8hlcqlAV8HGNbH0c3opBiQpqXwWFGMeUSoeajEZnw2Z8LCKTIqMMtbBe9B7o+LN8fIRvF8NjYi4TaV8JnuwZ8NmeC6rIIjEupUbtC6Z8IsYhFl/ejsi92DPhsz4Xf+BaMQ/e5aEordGK2gUMVNT0xm8Fyam+h81+vOgrzoK811XDP9KzQLujFa5qjfE09gvmMSILSvR9lHOJ50FedBXm9J6LDkZRr7Es0/PyqZ2CHXrJvJeqm55Imk4Z9YDn4CRdWRmZ4Ll47Ac24NippLqjrjYVZhWz2GF0yC+V5YHio7s0tb68wNOhqhbkHzfzHr1J9nKdCNjFMPBzeZ1ij/jA8keLdroLtkx4Laei8dUCx+xPhL6FRBQ04UenJcbL7UAmfWfDZnw2Z7sGfDUXwsJ2nnPm/20yhqy0pr/jc6d+J/2576N72awXxuV3Z95jsecv/SV3aamMKvBRwLKYnwRCOcohD0xhuocHt1g1OQhzZq6Q4PbsuJYMYxzt9/vC+Gu7TrZEo39kYVlZzu0r8MKvBIV+meH18AUcCukCRswg4NWoOsxjWomyJIvotIWRT187uiybZ1HDuFeE5CU0uig7BKlXGAAT6lmEhHAOWjxq8bTtFWdfqZVoX1G8rGnoBnNIn4QR6XrMUJmKK34FxoocQQCwW+c33xzQE/dUQO42N198e3HnMmljVuAterCjvhiHMcAQ8H93LiWDM9bRAiDvVm+tetd7qY1MYVA8nqQlXiWptMamMKtAa73UxqZHO9m1ZhM9a9b79vS09Iv181E36oZm+Wlvlpb5aW84cuN9fZ/wtCIh8CIaKTKHAvjKKXPCX0rKHPEu7m7Phsz4bIsUzvIxH2Rnast6srgPVsIfcnBnIZ1EnkWlcc4CNX2dxB41IGtzKqjP9i/H3QZ80wo1UtBUEJ0fG0IDPl8RAeRJp5Ubl+CJwxXVu23Ljpb+t0AoKtYeQaQQhsyiHq/krI7ZfXjO/wbqx9w4yFy4pBBarq5d13VNXhUlrsQTIctXBcZ7j+4tqL//t//+y8Cs8duYWYoYOWJOS6TkrxrQrk71cq6AP64gujwBRUKxWhtCtLfK1o27MzGLKKMnozhGQME7wz9elFboxW6MVujFbW7PkQhCEIQSkbacVQR0FeN7NOgaBgQpc+mIOY1zfs9jyPUO4rjthgSFLn0xB51eApbh/UJQhS6BoGBCme7uol6W9jUSJwSt7aChFdYiJXsvrEoV3ghDKVEgprG9/QyJ+euh/CqJLvK9BUfyASU88zi7uVBUBRzyRieH4ojgW4RlEPWjy8ebMP1/V1Owk5ei7gE1DIj3ZQlNXpIu3IqCb6M+PT2s9IMDX48m+ZjeCDnw9Iv1r1rxOMtNx2EEnJdJyXScl0lVV15TTzEGwDfLS2jzJImS+3pSl1HtKi055tXsV4gkO+9MoYEKXQNAwIUucogZ/AE8jOGaPAijMLAAgN61+0LFp+vy1eWIYg10gWr18LCERz2Etgcjek/4j/qpzHLPnEtUV15urYAAAvW0IU9K1bFHfxoSXekGx0st8tLfLStg5od59Z8NmfCHdHiYYWRsrcxW6MVujFbKpyrRG+ZAe+0+Txs8eMkPKHjoLa3ZGy7zrt4jHbRJyfMbe97JSE5qDhc+lsX9c2FF48It4leV4iZCMwZOeVliM2mVEQ0xhh7UH3CkkacQB6+K3vxOEq6HpXaZeC8G2XREi63f0kHgGeREGekWmEWH1/rV6pdifCYngH81kb2Ptlb3CHZlL1boxM451MI5vRiH74NqtpQx7GSuI1yShJtRit0Yh4fyZ3NfZx/5hSr5vsvqubhB+e+mLt79gDUWmXsp2gGYh5aH6deK8FI8EOp8j6ShHRdQnBn0wm1bu776EWApWMZI15iw6Zzj+4TwYGh2NETGiJjVAAdMaImNETGiJ9g1Dm+WlvasGsEV0Yr6/6uS4VtsHzwERhOfugvdTzhcAg6dGZJan3zAUFsg2UnVMl14TFfo3MGmKPiFfrPhkuWWCYsoBaMNqUohmFuXwZaN/OJbQzCaXrGMyEr5YEIQMCh2xTLAQ8/mJpJrEtc48dLiS2H61OHRUlf5IfjSaS/zWo3/ejjR2bE/eKbJjGMY3+Wxv/dfXmv0g2gNVlvlpb1S2awZ0bPSdzARBX01Dm+VwFELmIclKXxEuWg6/kYxnZZoEq9Ir1hLiI7rVSrg+gYBOZ+zgCNGiQ5/rM3pPFhN2PFHPEOK0VDn5YnoVMhZ24c1qfBRDJpYO+GgYz4qtsfMcluiMhxs071G8nlrAdZJsN9m/Wr+PnYTSOzFHzQ/LjKfG/dGK3RieNcLnJK5XpRnCUTE6J+Qfr0uF39oRzrZNTTHSwcsOr5wV6/nsne1zdplo6SELMqSsqUzkOka9OEFD6R4SoWNUuKa0WoeJdZI1tdmJZxq4DZ+nYvzBTOwwoE4dEhGNdp0HfeTqAvKhHDGN2KWi4DDnzVuooKb3Y1cstIeTfJQT4lyUGRRkQfg8UT43iM/VWq6gPMVdBC6fBtGc7fXG1tS8kyo6HF2dfYRxStSZkpIwMkrVxnC+hsIGnDfoLtSS7Ok+1JC7qLV7Ofh8LVYSNGWxLE0YqRdImwKUmK0+kI0Qr07Af+9vuUx2Srf+r2vz+w5lg9fxHqMh3faWn5+Y1SUs3znNrZ6z6bE9kOwNecQj+xM9Qaj2suUcb9emyVEqejKo9IvrOMDStnSDKoQHn7GV2dFSjUuhNy1OUZTuAA4wlPp4Ts96Nsih4qcrAersVt0BqGGHmUQl7u5f/F0+YTbT1pByMa27iAadDGiU51GKvY5yQJUHc6PkDDjEhx1iqYC63w1qtO2ruha1NpjTVDByU7MaTg3I2e6IBn1fBvsCwwZeN5JfP+ebhKH26HagzXhAfaJ1KXIE0VHxU2JBh80QCSvvhoKtZOMWGDMd/hcazdH5AmBU647zvlXySGfmwWHi1JUxUzxFpePybVD3WHYSODbzZUBRt+TnHPndIR+XWK9IzhejYQezHO3NLJw1H24E/tQGDt0G790te8Z2/1UNY4QxlEjI0S6OYYjJTdvIlkmnIBAhdPVoWFIubMs3NBhmu5qA8RAfXainthTnhV/0rUKxN+jPJ05dmNYJKXL6LTkVR2vaRrFL70di+R2DtLJhW7QzxwRrOOcCK34qGaPxkYKDT7fdGgTwJvCv5/SlYQPDZlrP7VRLx3KoIbvu4zUdr7E8Vg980/fV6EM/1GBH3IIXj0SNNWrWap1sLERqWmE6hXMjgoLhfL+/jubX72lNLoUq5wzth+nEknnv1zUYuBMaHkcAihrxMa+UeSkqU9VkRNSn+5QYbsIGfy2KjDhHjHOy/zLSmyKrPyFoLgB8Vl7n2Ka/DtV2TWQ/bWBapIXvkwPyJGLvgEj7qoWza8VLK/UqptYIM/vpRdrscmRdHSCBh9at03A0QWGD9cIpIYYms1i6QrWqX/8HF6vUJlSDsAalW4u04FaQLJtUIcuitL7sj/lhrMzNLU6WgvUNk5DEovwVSKS6H/+s6G0ZPbY8UE5vMLuhAV9IY83va5gUNflVNx7U1AF+eo2KrtO/1pIpESU3cDmefTf6dltfKNw26CGpsg/435ZHGrYmmYkHWgbcozEeJEKdqyk71V6/CLqfEpVuSWTenROF3ETHkxkl2uWmkCXZF02t1JBbvs8j682ZxPadAyR5XMjPhuXBfGh9MgWI0gsc3Dv4dj4FCBiuXyLjpOUddzbBg46575Gh6QHf1TnqTM2ScWfeyKZC5gocqtfVYDrMx1iHrSOAFrJstfEY50lIGaB/SC8D7/sCMdmQH4ljqeYGhqy/fDf/OwSAgEfA2o+ZMF0mWQI5kaMLA7Pxq6+e6CAIrEGq3+da1zsc9QrvhGRAuCTvPAAUyfH7Aw4wg7CkhKQa7ysqEO44/4Q0Slee1p0Q7YiWTSnFy22Ko2zRMwiN6BkqwLLJcvyw4mguPk8zZ+7ejQHpPbIzatbT8Dxh/XQH+i+L9JvMrDe9aFewpG7h5xJHvBgxjpwsWbu5zJ7f+WLyO+ciEjv6tozA/WYUreR7yL4Qixq5wSfwksj30um2WgtiE82SH75SMYFSeSPxaIqibf98cUv5LpAe8CEGSD8RmYQS4C3zWy/ap7C0TlnnIszCviLvTMUsmWn7mjg6nNtAwz94sd3J3Lt3HAHKgH9Xs0X/+mgV9oi6BgMDclhXOc5znAXFfRFdII00XBuJ3qPPSgPebYWko9PFCat9KBxzsFmEf5wMk1uXfATrD6k9aMdCWIN6o29FovxdNpSGIWJG81DBAvdQtiAomixjAtfgvalN+dyuoX7X65XBaqwLu5dM1frmgM5/U+1DU0ArATgfzwh6QO9rOgKse5idsv/N7AdEMgEeTt4McZ3PaxrRf+gwt4BifroptFhdmBl7IqqpTITohSW55eSpfLMBz4fEOdBRZ2wci+iMEXDutFt9LNyHDQ5xYFlPCitNnVXboEiFxsll6MGuJSiL7gVAVEwfPD/e9l0um8+sBP27UwA2xjLZbGnEUQVTtdorFVusZWM+2iDj6L9oX1il4iTY3PjvxL4wZZ3vEAKk198DTKN/JnOvjER8H2kZ8iG9eGlFy+q8P1UqwYjMhpAd5a8AaxXlqZvOc5zmqxTsqalWqsSV6G0ef8em0Z5J5dqaiU6T3EJo9pLaA0j7scOOj49AhX5n752iIt/YsA4htlET3tTIy8v9F0xB3hhuJrizTOeBBIZw2OSkn7iQijn8/8HqyoDXhacKds2tZkBvtQWZEXv4jDitARxsE56rBSeWlIb4btrGnxxYwcrIJYYHP6nGlFp9Udr6hrUR3GEN2txvZk42H5+GLSzhLTBw0Lw2Z06ItyEGD0RfLSCCYol6VnyQld08D8nkvo5FsC7mVl4H99VgF0hYzRut8px+fhRlurWaVvJir5T1tKuVyQ4XSdr52KH4E7DHU25yrUMWYMdqHwP3FrBRriFpum73BZRsUFlvPYqyP6F3DE+ZefZDPAJAW+EyX6E030VKzz8EAMtYQCFaOJaPjDlTNbhugEiZLHvT3D2c90F5wBOn9wd7Ud8tEPdX7sHc77ZaSHoXDr7scP+eMZne/3DqZLgtNo/Dl+oFQzHEufZs2ispyBibQiCJH1cW41d+H93vM4Z8Q9bnOepNBsgQhCD3RYfptap98nZen3uUKWYzFR/C3l2UPDY8mgMngNhEVqPK0H/8EUNwxOYnfWqe3RqND6/XczKkOtmX2zelb8RGfiYh/BF9NzuLZQheA9ux3i4Ds6+v0zbDV/AzFq9Q/E8SXCMXXEBIEh9gXFzfSlrnoXblc+a7vjdHqR/A1UqARuO8RIvBWjITnKyyL0hJ6QFsIETXOhsz4TVN/5vLgnzBZd2jcMe0UbWcNVK5uFxY6vvgq0eb0Yj3k5brWJqy3ogk72in6+6oovBdVODV4k6dy6nJHK95fMeHQpSxpwfQLceopAibWOrRU26J7BXtynFILJhwhuHYgnWmjkyleBPZGjZEDnkJkPtk1bts8LdKlhTbPTFsa1zEoT4yzb6odvhigiUXQAUax2InFpuw1zQ68g4JbUEkH7gMoCBRIAul8OztuAo4JV2fKUpSk+F2VdkMQKMYjz8P1oufl2b43bkEdSUyVKlhy9cTHO5BXTUnx0T+HVJ0vq2Jpx0n8KeFnd1JkAXnyO2wFbH/f/DZnwieS9EysY2IXSbBynI4hL4+als7ziwVed7GExcdNxRjGPBLpUKsz4bHI7qnc6Lj0s0IIE1yeLwbVPLyGvXUN9XJEhk+/3AQMukAjpePjyV5mExzf5hE6DOOJmsRR7f0q5JX4CFiIDUskd0dQqvw4qBDVUSeAHoQNj9S0zJdYfIqZ9eAAZOnWCGLsyqce7/2YIG24zOoss8o8LEUdcnjUzu6Jz1R0jto+xfHvq2jpg4ctM7ElBWN4epyCoMLg2YE5xk6rhRyDwk9qD8tu7TRmgD7tgCqIlRD/OPmvYU1h3WJNTPXdpe2X1caD3ea+62PTIgFBHrXqdib++wV6njLmr1sTmKzFcSVmd8f/9+oYHWe0Vz5WTqKW84UNQNqFr4//Cou3ADNhCJJqF15vvHydKH3X/OsdLbD/qFvkA8rSury9jadVnLZP6wcJuGxXm0yLEefDvq37NUqQz7Fj98BP9wHonrLWn4cmp+3/BqlvNE3MFOL8BqlVmk3t0S7WjsvDEfg0UK2vAmtdEftpwa8jYESyaxFbBYgm8FXbH4bQQ0YQnIm2C0EbhbuHlEKOmbDkQfHpwYHqbph4r4TEVHwfSvNYFSXtjNmcHySqc5uLgZLtO5hzX+4UorcOxz1JsByA60525GYHQJMLAiH61fCqvLZsm+Q3k0B/XisxxowNvidwoLMTvMJ/knOxP03iLYjFzIUtROoZdi224/MUefzc9u6+TfDZnw2LXTV4BqqFWdR7/e8+C90sXWOthU8l/3SA+/QW4/v2+nmUs9uY9mevZwG+Q/WmLqKTe0oyBZRHGMZ1/A0eSMmbUv4mvH7ZDWVbW+/F150/7l1s1xrSD/2Ip+s/GV/sRXLIXB9FP0vNNG2rtg+3FovCtN2R5jIG2713a0D96+KAHjAz1YetjwYz8u9vQa+GO4iz4S5c2HI4c9vwQH2iz143xrzP232ze5/7mGDg/gP78YqdUWOfu//65x61FKKLSXPgLiz19tS5eS1s1u8jT//5LkKASVtT5VVVVVFsk2IB9Mc2DKgXYqyFWd9kNF+LS981TQGvFnRe8UcoUq1iZkHHL922CVSK4+JD9FbD6O+Ttkv9BUpTC69/PdDkY6TowFAMf6rmwkeJTi1QgUZOn8hTl6mUBl7/uyKSuTtoHIT4bGz9ttzAC/qd1m+a5BLJebd97SgvKy9y2k82tFao8rh4iMz9rHOxap599lgdQRtb7QQOlR3dYWz7DO2V7y9mImELr8ODOqYexp/jM4wghwQAzCa2l8uu+v6QJUIJ9/+dfPNgI8FgfwiD/++uDemmxwKEYpiXwh0wt7XiEMhF5Rze9DtnmU75z2fs4IqAhByG0GcMgSrRxxx17GqozSaKBHGkYODVw62+8gsn1MFbQcfIaR4UufCfB1QDZcC56TqfyQAxrGAykFSfD4TeOsOKdb1CtCQEkY42pM8I8DjBdSVC0ENk1jWatXvEeGOtzLktgChEPS3y0pq8qW9TUzKPBz7zpdbUG82HSclxXrf7VXvRlSQLiHHNAJB0vV2qLg3qbegxJp4TE9ycaHfdZoyrgSf/8/eV64XBvQr0+H6RbPItIk0yJzbWXq3YlwUX9UNtjuv+iPHfXm4O4lflTcR7TIHQnXTmtMw+GGPTyoV8zgkINsD3YUrypuDxk10rcue/Jzc+mOic2fF17XHAXrgxfvkbwYNApDywCJDMUlDRTbeMCtTGdNJBKWWAYCJYqUwM9TpBVCLhLAAUcRmQbo49J8INtDGozE9leb9x7tsWHFW9Led0H6TsM+tkb5OnIVxBxMlFibcnQ6+QGAxrj7Z0qRJa/ItTLA9zKZbaAZGeK3C8KQdiPsk7FbbJIwgTeod+blzgqoWUW5ESpL9i24Y2IFOHxD+/OKvFADmOt3oKztrs3hMT4HbBLmleJtbkjE8P/zOAHlks5LkM7p8/cOQgso1SqlAcC/3Fyvkv8MTV7WPQpl7bct11BwItLKUpq8wnXjMwSjQd50FbGQvQt05HyVWgNta4Cp9i1BwKDcwy0y2eoO4Wz3bEIn5WzH/Ulz9WkTEpYpo2POkzF3DBgR8BQqcWVvi8YNmPbWFFCPKn4A9WLtRveNHDyvlwvS/w2NH12VnOKQCrsRiU+I+FoU+ZSPtpsP60cCxwaYz/YLEPbE9bKFJMlJwD5nMroHnVjLF5KH3T4fedx5S6s13z4x3/VPm3i4/QxbWepbhOiEjjhdTPhFq4/Zz3lU7fRBXrn1WorKzz4l/nyUWwEnJNHe1ZxrOjNtcdR2sq5wwX0bre/Gubf33KHyg071lf65cSgHbBocG66l9zyEMJ/NBxxHQnI0uvH49gtL02Dm+AOcP4VaqdlADS+TzPqLsGQNl8XgrK6S6LsXUeipP3KU9EoisT7Br9rGyu23cLvMeOC5bRrBMwoE6b/TTRTpmsERrXT/6X2H9bJN05ZzVxgByyqoVgVljLKsSxcALF0y7IXtEoTFBniWxfXzJ/onF4gZQGImNUhElGecpb/f3N0bBMpuRgvU2mMvl4i/ZCDbb/wxjPq94YqqN1H3Q+HduxBfaewxu4HcwLt/K1eKdWysmqfrW46+m+l6OndL+ieKnr99rC/hphNqL3suhCTL+Zc4cMTFX+WAqJSKqOiXe9ZRufou7iXS30ZApU/f+tqdLan0H4nIKYpGSUzoN0zHEmP/bxyKtEfgpx7pYnUyyoNLEjBbgClFOHEtFt3/1QHvFg6P19ULFGLKWgiCJDRTPPY5OnPzaA19kC3R7UvufZxTj+9lRVnJG27RVbCfoyrGnm8N5GM1rVD7GLeX1J6MGgPoVYX+ywzGNAGwXkmo1vv6hx/D/X2dC6XsLhHJvwMzsd0nJdJyV4PsK96ECuP4CrTdsnML8lG974a0QeivOgLsh/1dcmXDnxQu6JP8nMftvQuqIs8V5QePByPXyhgxLg/XYInG10jIfPD2+jKc2zWNJ4znwxWVXmN0jA0+Ebe4gxD7Iq/oMfacSha42j1uFREoge9Znu/XEkJwuzfUNXAe+q3TrEgAMvhr0kYBwrKxj36te/F4IUb0eIhIvyNkMmtx/S2zCVU2wbaNogKXIW6cRl+063A1EQp2s1zc/vcldH0zD7SYtj4lRt6mB7ZxqS4aeZ8sCSC+qAGTP08vpy3ZOaE/7hh+2PiZBfMTm3/y8zhzvVOzvh0FXsm87kE1v4ZSxHBfAtLezMXuNl9ojhveBsNkZ6FMDCzNvQxFuTzIqscchOJ0lUDZGOReE+qEo/ZbvxonkuSTXFRpgsY2mYt+TgArEJoZJFhtlEC3OZebk6XDISUPxCA+ypDluTH2uacaXU/vRuK/2R5O4RWXk4g0L73NBmZ7WSZkNeb2QpQcm1SzDMDfT3NmyKvum51pqG2qoG3ApKHsxlAFxCND2a3u712BX2HGM7TZATdfif1eTQb7emg30vqIVaFyIXyfGs0W6OlQlInYb863juxjtlY/T2SgEKw3EbombdcWhCIL6oejfvgGhU591f6bN/mX684VYmR5xCrOUn5xmCkP3dIZlHrt4w/FdDs/2b7KFxg0kQQrh9EIB205/ylr9NXaMrzk2/J5T52jagzNgePccCB1SV0pTW3xQ1WQ62YTDqbxa0EXVP3hQ/XV8elu3A6X6u1sIu6HA79sSXCSXwxHZKJQYb/KqPxozsMGBSMWuYqMYMD8Kk/2V8+CFgK9P+YW6TLtxb3ZnhJQ1LYtVb9+y/qPxnsOsHEF51LGtEPJAHuw0JTVSgiaFMQeoAVe2lYktY6quJPp1MyHYD9Ah42RoQmdcl0LE+O2pqMwvkD2+7ZIDrkvCDqu95Gpp4aUCOOC48hA7ljr3OWkqJsHsVJ7Rprs8e888PaQj2aTjCeKVTmo2Wv29q+lt9vvPl2QBXGUWFw+tN1yPDOYBiNNDNI2E/8qF4Yo7EKn0TvP3PepReaJ0Or4KEA6fw6rFkQis+66XMA0Khw+UwaKJv2vE4Zh7DoFZAjkf4SqsTzOu7YniCneRwxlbLokkhVpAL1ziMdfR16EXTUZTaxV0OMWmySCt1dxpQUpe4Bd4jZAtOvn6Hd/T8XtY7QATO7WrKgutupgpwpC+TESE3uuMCd6prLnUTN0frUJlfPyfRWHBBdrDuphMsCtCvzaxjYXvdISN4GKJkyUP0udmyteO7cbBr+INDzXDQMTYBRRAKFS3jfK06L6BuO4SMdA+QBCFuEi3JB1Nk0kpqojvG6Si1UHG9/frY6R8ODrthPvFe1+rPepmbBX8sLcGu6VhnEeeYXrcjyDQpjfbMZ/GEQvxgqaFW7jBV32CEELu/MOkD15zlI5MFKdvgTnqqneEUX9w4qOwzSg+9ltbE9EOF0fD1UnD5pcku9U15tV6+EWCHgrpiSEqr4IN6vo4tcjXOFrjIihAWWZT/RhmMTtkPt/gOqUYM4pQQhZ7gL2H161NA93y/zI6up79O4QdZZ1wKMP/zart1YcyxEE39GS6SFdhwU75KtInOsXpQ8DqGi2zI/XTcaEycMelUL5+cG12OCW+Q/7LktwfxUMQhsgx6gYzTsgXeEX14pY6DMOtJP9qE2Fj+zN7Id7P2gAzSMb4RNhSl2rsZBHgctqFvKgLupCNvSu3VkgsICFd+vFpKF/VHd6LR/VLbnhTb/lXmcqEc1Xl6kKtExLzgEc2mpii+//dg8ZwNt6n9SNflj9GbsvCmnWyS7FQmsRSwELL0etiEBiLcXghMqgxPoywZ2Ut7/5aoJd367hiNe73jcxcYzvHiINTs6Y7GB8qCU8hRKrS31UMj5TKE8F8m8hi5UQVWDwiVPMf7cKUhlHB2L9ERZBu1tEgIlbhaww+hHuDvk458AT2xVjRPoMjjn8WSgn8u21FBj4AUdFTTYJv2wBIUnnCUHtzldZOVIGQXIbFnsDycrrx58Q38DzDVin/U1Hr9qyYW+G7wqJ3Xc/VUpNDbUa9DL/avOc66Ye+YeRP6fPD7B6pUW94tJEo/8Xgp8lfbceKS0KYHkqdEoSeJ+s7w+c/OPZVY3tIr1RlbJDME+HFOJK9DbKIB7pKCbCH5DSffRrv077XtvnQlZ2YIvXRWwBHXEMLRaI7mx9Az7nNxIcqUazzzSmllQx6wdmP4OLmOCDvp81nWROgTmufL2uar/ttnF1gHrRzNhM/gvXURrvwoUmfBjaHdM35+OgWWDsXIs10dIuuZqliFmZAUE1Bx53+63olL63qwzi2hxuONm6axT5BQolGtAlQz9tD8zn7U+mbUI5nDOI4RmL4Q3UT/mNpeKYnhmETLlqn2Q0tf8heZYLfWW1tMknuVXzNMLQZGPMpKy9E/QOg1gcsCHY8AbRxyLLeizJoP/dA5H/cy4HJHv3/vI7bBhrrDvu4llQOzePhIhyqJDy5HK/L7QoBfJXkgw+TFXz1Yco71gABzX3eYSxfw2kI4OZF0jN4zXQ58QZPEmVqg83jExD2wEJLBmAu06StEh+SXv+qtJjztSeGHTGkkY2UMD2Ugb0XlB3ju0y0p02CSlgdaDSMa6MdmAFJsaa7AOmciE3inv2RmAAX6XGl5lggpjUapP2WiqVKb8SCBrG6JxFvyCt9JMnW/1hdcg0rsqVwz+lfcVzgJ1upTCjgS0liNLKP3oranPVxpz9EpL+qnm6Ats0fY0ZalLSdaL71JOWRD6d0TLUb6TxtdBu1nb+wrcb7WWiQD6qinNysWcI1OFSh98bTXgMFiuvVhM34QkM54MA0YAKUEZHIyrrgirZdrQor9v/AMndRcvuz3Tj+zLMHHoHu8FuYCojsw/DUaW/tk9LILBpuLnsf08JMwrzaGpsyV7rhct7eT6FJ1IDAQJ+ioqyx2LiET9E9nWsuZoUgvxlaQDkjzo8rAG+Eu/4Pf+EDwV8mYgi5UuJnj1fBN2SJFYcjAn0sKGbUAp99mYGGP9wOCLZqxTTh2jjOkhT6Z6fFiEB8GqxUn5R5jyTCFHyRXwSGeckCnnxZQNtza+Swa06Vr4OIS5imHBMIXJNPw1rp/66dK5T4kh7z3qPvtJTzpXtHu+SwbHU+oq/yV8UA5EPkHitBkV5cK0NScuzbpu4h51p3+eTvuCjR9sNAsQ/4y3y9r0QUpCH3mwMvKF980IxCoOeTgTzH48M1ith0hxXwi8Ix6dBG5XlAm1A5VppFjWvUBk/3dBb2dNxk+aRkW7m1dYc9RmKo897/MewUiK+wNjKjHrHgILuyNQpLorRV3htjgIB8+YYa/GetfI3Lro0Hf+arDHQPP8H9LI8tSj1BGsSCiR0jxzDVtiOka1f8wS3CwPDlFd3g8ePLBo96RwUBnH/v3eP2lX49g5o8ZM1/v0r+y2QUO1ZKgxZa4WmaIJklHRaqoHyI1XWcqiRoas3pnidFYxyiMZBSnHevBYCy/SSe9faf+7XBQkbEuD4AbVM/fZT7CHsB8PMCIkt7mJ0TfzUutTgWoy5TD04edKczRpju6goTqawyqW3MPWiM12i7zpGygoU3FHjuR26g3N9pmmYJNrJgruxVIvwtOHiRncKiGKo9M4npNzaQCrts1v8bovfKo0TUraw6VmHPzSPhT+nyBs1yRCB6WrMuqpB/j/coPjcBQAIWMheHUL5hBudVaJRFeytbE26kBxtZvUY6FpYiawSp0eeROL7Tgu68r/pCTef//M49q7wxy1nhlJAGrZ/r1AExgnXgmsWfcVxzzNyTlmpidCg7P69cFYgspWyV4O67EYNTQjC3qo9m2n7kvHGgPEmnQ6ALhYypanCDknEMdAd+M+Q+bsreRfwUxcVmEiw3GTzfG+B5VLqkkwc3hiAxi/k1b96knZEChsVMCHdlqSOY9+3BKCRdIrhWnbmkefgfdBpy3p6O7pTsxIDB5NA1b8I+IAH1RgygcR5rYepZ3CqM58i1P/5/L/9L8kiVwmUAJ8C68yEDRo9V2gvmySJsPLPVaJDLvxaJoKvaNcWbcU/mo4KSokEDrJnBNVjLDMI3t/XqI7UpiCrPk7t632PXCpsR+X6coI5EA+5nmb1oP8d8pJeRU7u3+YDZb6UO7W0GzfYxmVIsKE9wjAJm585qmut/fFN6WKF9a5VbQloBls/2rCXvMC4AQ3K1//YppOEvE/Bh1ihlxTglebf75Jy5wSwWEnqmuWyVVBl/i+QPnpnJHj/dj3K3wfGbRDoK86Ap/63yAZlfaodqPBEVnn0edgLL/Pc5oMSaeDvKN7U3D1IfexeZnajxnPb8x/s7vkyRwUFVWAiIZb0bfwAg+a+U/8hU4ExaAoBubzh9imE1LYL0Vof8dqDCrbFmyz6YKAuSI2+YHcab/qtp289BZZ48HivgcBXK9BbBAjch5rzH/qtZ9ZaIlWiLlpbVDXWsZXopjGf5xm3W9VgVxOtjObIHCXiUDpBUhO+XfGDGYs+EyIG+Ra67silQzgpSicU3E84KiCFQMQ/NvvOxerHa9BpU53Dli/Aj5Tcy/teImWzjhrOej4XW+hi8WijKvU/lNnrWhZL9sJ1o73DxAaB+FhzaTK9hvOJoEj16PLLed9TWvudLoHQnXTn9/7602tP1eB3IcvLBPBYFi6teEkH+EXaB0gofQ0bVUOi6lW0/TAaGmWo1ZC05ZTMzMzMtNYvyUHGo/J4p8kC3VViCEmXvO8S/EcrxnKav5AI3cGYtVM0oPOrsyEugcJ+SetkI1LWaHixrap4qzT5BHxp6V6tlgWxnSNtuuC+50SM51pFfe9OKzlyRadwwEuJWJruWdxG+5eIx2HMZUXvvvDEI61Ecgk7DKfyV2BUCpefsOXYc8P0i/wm50KD2C+35kZ6w/wMGjCh5TL9cXIHg+09DHroHQnXTn+PcyyW74c+nrOVG74WrCrrh0D8zhNKPn8KMprnVF/3VU7GGuHQPyqqqJh8eaIogLqdLoCOgQIL3UaW7RkubgmW4OZ0zd6OMJu4W5AWWuuHQKfoIfQuESBQVTouPDaNNM6b36H/1nL8stOPeFPldWWwoaLX7vDXEV/pB6VA9j8QgEHJNphrolXg/bG4SVezhcgQ+eVTCRayfBZ5XEEpYpEIKB6gm80rN3UksQ/Q+xweT0RdoHPWezNRaMO1+lp7qiz8gaeCYqPMmEvyqWv4/tedftd8+u/8Kv78SFGbU24BrVSoGDFc9pt1ooonsVf/1VQhbh49Z3oyNgeKdII2voLD4yphvCkm1AptpETNzzk+UIv71Z2bOLsYRok+r3/INq90tfx/EPs3jfIPRS6SkuXZtfl37ZIq2ABf6hKFhaa+ZrXxKsgeE8l9o4x1ogDl08hNbYxaVHgg+jhGolyLezNVE8zrD4C0kVCpFKkB6JgoWQEf6jB3pWPXoXGMd2sV4MwLs3CN9a/kmDzaeXsF9qBwG/tVVmber/gZ4uugcMB8STx+17zB/MunOax8+Q+vpWAhvd2tQNr+Q530qgjiVAqbUtW7DqdM1Jduzn/VNht2hvyWvv+X/OgktcBsgw5AJAr4Rdrpz/ISOiFrjdgxfyEmomXzRUfZCxfwmb8hVcWh7k7yD0Q3Uw/KpWlydjMUmsF9a/kmH+ubGfCuj0c2FGf4cyjvAmr9ipJzRuIQsBnJAbRnoaWUs3smmKr7B21IjeXJtf2/jWIZA9ZyjrVe2FprG1KzOLFFD5T7iijnKhdv92vFb65TZJ66Bz1XDnVwg4uOe7w34Tn43J2+PiLOeo2v5J6rWMgXxqVOv9NVoNDyB+Ew+MrA7Y7TFw6A+XqzQrO+dA83P6xlSi5Kx29Yt21QrqtjI8a/AfmKgehrPSf/3tig7hfed7mZgcouXJ6AkP2b426oFc5l9rw3+Y/Fx7CSXtoD8qlhpHjHnQUJEh2BRj1AdImjuhOX9+xW1OvizNR1tgFpwqz9OMNZqGjx+6BEyCAEGfxObP5xU9gRzMj1mtfX03PYSWMtSTUrsP577Z/1zsIIuCjTSkuBlWvoMr2sU77avuJP48K0B3aXQM3MxspmZlOCSwFmjEVYQY2VqfsymStJzcdbRWqsgckq7aIeoJOY1AeWPsE4qdPT7rcYfHml34wGTrpz86kkHLd7rU8blE+w5v/13XudsOgVN49GUgNX7EU0Ibctl00aJaivHaEOlMJ5wJ7EAC1ElpYCFmPLLrYaUByE64mAOAGHP8gOJ6x6cJI1AvOkHLJcV38oHxyoi4m7OWoPsb0d4RgEIB3Tq1BD9B2vAdMpV1Uk8FHWstu3z9VBSmqXeTadE2fVwwYuuZtKSfb7ktATHxpWClAScKdVSN6l9x000NsssMt1/nqTZ6PSBed1l3uG4koR0TmYdUUUpVCM+GgiYCZja7TfeQdOyL5F090TOdVSeDbMLs+tG+sSYPkPKl2ibwb2ZSUhTXWkhim7QnI1gOKaUk8l7S06tbO6ACazVXIZRdVyGMxMlzGR6ECOGzCEyZsl38sNUx+5HnnxHuYPWd+LzRujDkcCk3uC2SUlPFzJIT7ZoqdZUzoDVoOrkMouq5DGYmS5m9S+46aaG2WWGqY/cjz3nfrYJnG0A5tyM5K6q1jHmZ6cB39rxP1it0xu6ACazVXHCxnhkwn4eapWboRwg2WHK0Xx60pdy0WISxHyO0cIs8awpCS833vde/wajEzBqqvv1zOYv49dJwx33uEm997g+K8ATEpPhQ1VKzzciZzqql2ibsa6b1er101wXCnEfVcMmbdf/SmGu2NbTxSVVGqZYR1gLdTO4sTJtRGUpRKKXWNG8bSZ8QtaDY1N0D04sSDQVpASukEiP9Dh1MTyhTCeeysmUl4lt8dDwPBKuoc+Qf11AkfEDpjpgI/IRq6gd9z6OYXpvX9dMQBPLP25BFiOXrJYAyqJP6CfWA8DZda6QSI/0OHTwGn+Qaow08D5UfOHRy9ZNg/p0BC1FZGoLRo0L8zwHhOz+1B+ym2JTtATHQiQaC0agS/NLIqnmf7bQDdczUA7x8Xp9z6RAWez+vnlFiOXrJbtYba8pi2U2xKdoEAQGL0+59Idp13c9Abp0CAZjo5F23OICf2c7TaLJR853ICM32w30n52o5b9G6dAtrgimZmWpM3RUfdFpXTsvIUtGXyT10DoDp+T1st5PcDrFw3nlRtfyT10DoTrpzwh5C1/JPXQOhOunP8hNWSyuV6X5VVVK2TdfyT10C/zH5PXQOhOunP8hS0MgJ3VFl/wRLbEPJvokJEqnWVl8BjKDGmxi0lZiBHXDoH5VVVVVVVUy8Afwlt35LKWmoU6g9nDiJ2n9YHYjrh0D8qqqlr+Qplxfz9VVS1/IUzMzMzMzMtbCddOf5UjLx41A2v5J66Bz/H8nroHQnXTnQbr6ESSa1l07gMX8e1VQch0uHN79+GhH+Orh0D8qqp0AkSvzChp+e2FknodzpAR1w6B+VVVVVVVVLX8hTMzNXGAyPU5OlwMfrVVVSa3yT10DoTrQIa6B0J105/kKZmZl0Wr4Asmuw9yv1U5ZPXQOhOunNvTFmDOOP90Tk8vLLJf/+5txUEpI/tWasdSx5+suguqhGLhzvhbUo8tX+yymZmZmZmZmZmZmZmZmZfCqn4HQnLwGciX5VLU28agVAX8k9dA4YFknroHP6dRH5JsGi5ZzOwnXTnT2FtfyNcqnQPyqqqqlq25mDzVZSPE5tfzmZs66IO8bXyboYdAw9dA6E66ba0Zx6ddOf4SMJ105/kKZdpEHQnXTn+QFDTHF/8hTMzMzMzMzMzVxa2E66c/yE47tihqBLMJBcjCsipz4pVG1/JPXQOfj5J66B0JwzqJ2Uxi3OuNwx3oO6YHqddOcwXm4b5hjn5A9t3KFkYmoG1/BdQ1A2v5J66B0J105/kKZao/2Pguoaf8JpUNQJfcodqeBhUbX8k9dA6E4MbeLkx4yBWxwUydvlTa/fZ5dA40E9dOf5CmZmZmZl+O2plpqSWSetkpA2rDFPsNVYlVSvmwDY2wa1gL3TCgtR6tm0dfIJjWZmcTnV5kmrA1+gAxFQPymSzQ/62QnScmEUJy6B0J105zVaJyqqqqqqsnVVVVVVVVVVVMlnj8D+mBNO807NeLm4m5iOuHQPxV6H2SMz06t/h1zjpIcyNo1eGuy/knroHQnKPCZgIHQnXTS6S8ObPI1qWFIecrHu42GS+jrcZLUyrAoJczaBndxkDhR1cZaf4wu/j+HZYJ+/hClMy6N4VVwPFeeCo2voyZzKOdUFi6HA4k+je4qwGr/q4ss8y6B0J10N19tRC3wIuL7huZKk3DBRtfyT10Dn4+Eu5NsnV8rxdvDk9bhVNeoC3atMC5d2ehuUtfJvmGc5LlUUGfyFM1viJwWCdy3OIpMIRi4dA/ClNtv9bGiJ97pKwqNr+QyWr/Zhqr8dA2XeB3pKVrZJ+wYTrpqN0DgS1af/9HCEACZBDdLf09/BcsuLaE66c/MuMrTV9ZqzxodxfhIXK3oP0HJ1xsplOZr8xJTw1Zu/yT1nxt7x8fqnn9ZEeTQ2NhGBYH6GoG1qo9Ki3XMDU6dOpiVq5yNs5X5J65p71DUo8XFOUzMqQDM831P4Yx16V/pZ1U//l7AFIJdA48vyT0b7gHwVHhzNK6bq0gtwNlY/+AW08+zUWi8NjoZ5ZTKZnvgO/Tq2F071xXTm6jqzi/GuCU66Jsh6qMtjj/GdKT1tgRt5AfZJM1/MnC6c/yFMzKbek0rJKZhi+Dbr4SR+OC3dqBtfyHfIK02Aw2B6xbOcpd0hLNMn6BwunPy5iOTwkbmBQtr0DcrY23ZkG5oG4maC2zVkc/7ZwrxV6H/7K02G+T10DoThkJU/9ataRm+zl243+F3YU0x0mYUNQNr+SY2NznYm23lFDBF2BEO5LYDKqqO1V1c0qVs8PHlRSzYaT0NjDn+QpmZlZokJTFj278/ek06g7RstyE0y81gcQwiqb9BVcPLiLu1fY8eugdCdZ0Ij3HNhTfZEfJXMvZBqBcMG64c7j48/xhEPzy+MeSmPJPXQOhEFZeneUCQF+a2kmepHqdKqqqKSdue8815QJsz+AXabin+DBsk9dA6E66CSTwSBouqA3xxbOLZY9UqqqqqqqqmSzT+zauEjVHfxn03uiP5CmZlYMn+yth5MY5JRyh3K9Q6c/yFMy0Q/l3FtZyl1XWsAeHATuqM0WyEdCGg94UdpEz2J57w7xCXm2nVFGXL4Nksk89zX5mCe7eMvcEGHEl1egfJeHxLblVVVS1T7T1t73lWbt5Bt5//SDKD8qqqqVeh/69KUrDOVFHT4MQ/KqqqlYUWzOCYUKWcPICJQ/+NvhDz5VVVVSq/Hq1+M9XlrwLdnmXjLzubX8k9bEuVTmGoNlDYYE1CCb06ptv5CmZaIY0qVXazUIUgR9qX/s08FRtfyGTJlQ5uunOL2NlpQWCmNIrqklofaU46HcsDxiU7jDJay73M9hpvblQfCIPkbtNdqbBvOVVVWMnCapHdU0tvqTl10Ai0vNqba2HQraVWuOK7qeCHHK3Xhp4jay7Zo0GoUYdebawVJNezMVGFMo6sdjiP2TdtDNAVl5+dRnK8oyNdALU0fwMIZ/aesWzVd0VAIlFG1zdA91fj1bw29fyT/+vlLbx6ydyIN+dZ0V//MVZT94iaNaFiwUdIU8hqDIiTBD8JCkzPTrG4a5nXdOqehl+nvNaAyjWy4cIckbLxmyAh/a+1bRVgXNPLHuKoEY0Mb3JNyD9JscsTcgCSHO1i2OnkNfUWP7N5KNynwp/JP3whV2Y8zMDWsNGNr2W4LegA+qlLf91tcPPCk66c/RJKqoAy6zEtOkdmsFlFfsnXTn6KmnLBOQkg8XxwQVzvp1jAJDdkHQnRd+RBow19hmo/yzZ9FdWvAs4PojauA2v5EHH0erWDWZJzI92MdbXDLttQNr+C2rzcingPGomgKeEJeh9B8M5S1CdXKGnPJCqQcqaOUzZe9wmKvV0sCCAZkQkBemwjV1A77oISAvTexq6ggGZEJAXpsIzNw/5PlvYdlj1NcmlhV1BAMyISAu7OxmaE7uPDx9UKBmbslrCiAZkQkBem9jV1BAEjUh2HaYpQSj5T0SokUlhV1BAMyISAvTexqb7Q0DToH1ejkgd5WhWeSAvTeeRpQJjvTexq6ggGZEI5m/MCy4d1PFbbugRZiwswYoGAz65NLCrqCAZkQjlvw2lWORLDutBCQF6b2NXUEAzIhIC9Ng/rqCAZkQZhem9jVyKlZKYxauND9Lz16qY7fEgUHwiyGjzd60zuhkP9lQuQgQzznRJQIMfc7rMQyW3cV1T6JnmHegyA0CMmsEUT0xkBxgwsqP8AmS1sI7/BU5h2A6K7ZQEjYI39tZrrwCRGudzP8+9eKn+Gti9PJ8vtfxH8WaQbYPInpFjrXQLCS8yPXcGp29YSZCBQD25r0vCEDnsowcIRrG9Hf2BMiMTKMFZ6VtN4Q9PcWOt9dheVWoCOG4/UOgeTovMm9OeZA56CFNcwZKDnCI8ec2uhJVprBAthEOOM/wW5BEX9hjoBRjYhNLfI/cN86a38prYDdn+E7VBtp70E242ZDavkEmQgUA8f63Xbt6BcVcvistgUyhApJ43+C3IJSPearabwh6e4sdmy0nAiaa1adU4SD+s70yVMTp7+V0GZmjAaBFZaTmurmB0a5aTO6GQ/2VC5CBDPOdElAf30MhH8XB/Q8KNPdGGLxZpBtg8imRPMvZ0Z2bw2sFgTy0mC6/TfaTTGhZl5bM5j7M9seLKoagbX8k8+H+nYw10B5lFeAk2oG1/JNb7EmeugdCddOdGVp/KqqqqqqqqqqqqqqqqqqqqqqqqqqpYVailxeMDa/knrnkJkAYksk9dA5YyUavD/ITQyHP8hTMzMzMzMzMwIT360JNvxytm6ugQ52b/xtkDoTrpz/IUzLWwnXTn+QIQNc2QgdcDYSdA6E5R5J66B0J105/kKZmF7yEAMmfyFMzMRsdDZo/6qqpIrBGPXDoH5VVVVS1/IUzMzMzMzMzLtJv/88NdA5+PknroGXnyg6fPW4rOctbMwNdOK28qqqqqqqqqqqqqqqlfrXO9nIl/VQ6B+VVVVNgHL6q+VCqN7qlTE+FWXTn+QpmZmZmZl4Q1EaS6B0J105/jy7gv5J66B0J1056pyJHCMWX8STNpEGoGCc2w6B+LX4DqPM2XSCWTUDYzV7uIKTagbX8jTNCja/knrnOLKjXrYTrpz/IUzMzMzMy6oIsnD6If//FuLMf0DiewSLFwPrkIHW3agbX8k3DrOoH5VTKHg6E5Q4l4a6BSDU9pzmyBREdBFqBtfyT10DoSCpMwoaYpn9n/1aTHYTK/9Z0D8ZLVhzac/yFMzMzL+N4IPyqqqqqqqqqqmem2Uy1XB/0pVxBJdrb+rYiV7RoNsUi0T4qtXC7tkhTMzMuGxiP6PXj0gVt11/Gnxr+SeugdCddBdUzU3X8k9dA6Ek2+c5xa/knrnvzjS9DXQOgQJYuSa6orghFFIJaWE2N4doxM303BhObX5fMwISqgLnaT6FgdazYLObBpzK9ir1sk5n+9f1TSNQNrWYYlbjv5Trxb8Uk9dA4RJv/55bvhwvxXJzm8N+OcVA/CBfJRaPd2vyT10DrTttC0vN2PGoH4Rr0VgJphmxZvNsJdQWxjfyFMtaVHJTrpz/pkphJOWI/Op3qS5wiXTfzhxUmAWYrTK/F8kbvw3mZmZmZcDFn7UB6BFQmiigdCVUjBKMPUXwYFjN5f/3cL6xKdx7JqLzEyNmJmoUFnOqnVr4xuV1uj1Rg/rQeOvj8pV6H/r2Hr21+6+CqGM1c05VSVA1pw//wvf/qt9CIyyy6fv7ltR0uvQ//Zgu14JH4a6B0J103g7Y0qKtS87JhHIuhS8dmdK5VVVE3hGdJSImLioTl0Dc+ezdntTKfK8461ihim566AUUTg7T/jC46i4SlXBimtciaRcylj1nvd7/38F7N0NYU0iK1XUXen0jus6gW1m1+U48ZDTaZ6k9iTnMw35DrI+InO7R3Pub/yMleUCN5qjaaW4noReGUkhTbWjtLFfwu36qsgdCdYLZHceV4eBPuMC8vYBVq9CdYAu5LmTpAG6RE953Zsv/rONk0R6KG+//W9zDdf098qdm9Qj+QplSuvl6adIXRFeISXYOaX7fyFMzMzMymR3q7Lyv9ao2uJ4kgdCddOa6YalChwe9i4NsYYw3X/9rh/+Wf7Ig0lzqOSnRWE++u//F2uuBaY4yc9nZ2TkAJywIJa6UXHuvTJ/6Ubmz8k8sh1amazujheqswXCjCGWdJu41tn1A2o7N6Y7L4P8prJpvCRlw0nPy68Z+mSrKAStyOjZNzmW/e+ouDzN8Hdo12eq02KCYK45KgbWLa69CzpK0z0R85kWp2wXA+ucB4fH0CXMmyqRPGmo1DoTrpp7C38pEBPh2z0S6esKGoG1FJt1rQhaf0hOpO4BPddOf5CTMslu/ibZbAjgLa0jRTw+6o2v5J5Yf1LqyMcM4XamB6SEugdCKpWmJsgdadXbxlE+WoRxagbXQHPu/bhmA6voQ+PzdNJiFANr+SYnMPXcooYcffArv4Xwg9dA4x88Qzf5wghO39k7HIX8k9DTtknO6WY1BM0EDE5DGbrvavMKdFI+FuNpWdnfUQ66fQFZwi3dsq15GU2SOKvkz5VqHIZbAbakBL9nzbmS0mLhIOZDX2GpzqhmG1bV5mNgSvvdyr13AUprEkwvddNN1279j1L9b4Z9ngeGJZ3LwelL7oUBT49c1BdWlXjTnr4a6AnVZvv/L3eW7U2oDW0U7zIF9eyDPtI0gEM078k8rP3KzcedTh3UizCDeph+gtx7ZuSjK6g8vWwOmADU1AonW91zkpxiY/U3mlCieB0iY2CjdVCHwPwSMfqwlo86XnuakT/kPx7qraBxLZUtIlEaTlTO9jphL6tzhzxYSS2BN5NhO6vhZrxkvylavUu6TNmM5onplNv54Y37ruCC64dAh+dmyqq+IknAOrY23hS2CHhR+VVGwG6Bym8ZgxcL+dseuQ+ErvjOb87n8xUPbnvPq/Wfz7p8JpK6hhqqqqqqLPyD6ljrhklT11DnfSpxwkw5/kJZrgoe6dEmBJpd5ns8FEmzMzKhqeZ/GWch6L9D7yUZXWWFZyB0I+FrlFStAZ3H/7zlAQem4ERwpmXbeGHfAptvvK+2lZWymZlOIS1iJ3WlKPD/9KhztzuQ7CJUxbqxqm8eW8f6FDP2wNKBKtSddZeBcaLW6687ajMT6DMT8Cl5EJEoEq1IaW5CDbRIXkOfuW6/xPIhIlAmOsa4Qqj+B+nUyzKk66y7TV7DSgSrUhpbkIPhhJhQ/Ko0MCja7si1IaW5CD4YSYT+6jAhsk6jUk6jUk6jSUpI+9uVl0lgALaNeRMI2FWW6/xPIhIlAlWpDS3IQfDCTCh+nEALWTyx5hNJO/gUOBQFmtAiW11JLoXkTCNheS2uo6mdAZ/Aaj1MggJwvULqSXQvImEbCrLdf5X30Wt115GuNbFK7yHXUkuheRMI2FWW6/xPIhIlAlWpDS3hButlbCNhVluv8TyISKSdRqSdRqSc9YQDwsS/P3Ldf4nkQkSgSrUhpbkIPhubP3Ldf4nkQkSgSrY5P6pnbs9Kq7aBsAFGmX+YZbP2pl2+sgfZtTuCQPn8LzYjfGf/yW5yinLM5at0zZVJcnVqpmgjD5KzpUt2I3Wn3yj/+xQkKsnagegm7pvjYpFQb1zZJk9upoeZ2FgmGVQ3UMpRLmD9MCXUWF9wGH4h39TlZyWW+FSmdInq7WPyN/x8frfRWdNEpukkrBeoI5I46H2EvVbfdJ/VczGzeJe/aExWoqEo3z1nzt9ZA+z+dCiQ7+hPyu02fv/onXVQWvntf0al2zRum5K/H4H6Yf3f9f7G1BQR1prZNPTWdUDPh8yJcvqBj5yqDxmwwN1IbLQzfLj3kn/TPapeT/kJZ0NxP2t5do2/pgS1hn0pUnf1a5H/aB6+b1oO3+CNorYyd6lAeBMvo0hfwKtronQJwrupWXriFqjkhijgCXSgrth933Bk9dvwwskLNh/bRXQNGFzaU6fg/Mz1NyyGEUsWN+77xxAn2O5t3rHNKItE9bvXjWp6kq5mNm8S5cNikP9mzxcXi6teUACXSgrgD4nqa41iyT83AlH9IL5ULAES81I0TvRs86qgoIw+TluDDlsZpB+C9cx60rSfl2XBH3fhluOi60uzVxZXz1XB8sXHwePs8TaYIzP7PhwXYxui7BDfKugPDJylWuuHO+FuP5qSWSetuEpbvchTMzMzMy1sJ1wBOLX8hNNE66tGBYqIdTC1/JPXOYEnRbKWthILjw60pOE1OVVUr8KZlrYTrpz9ky6Ztk66c/yFMzMvhi1qHzSYozXEyWTsJ102zTUDa/knroHQnXRsSoaBy8wrpz/Dv9C1j9gHLKGoGu6onNYgQ10DoCt60qUA6E66c/woBx/ZkD8qnft6qqqqqqqWs2QOhOUeSetl+xNTrpt1n9qBYFo5/AExslknXvDEYtXg/FrKilmwxm/fPqG4XA9bn9AnjvHU5eV9wwdLmn1cOgXTEkCs/kJrYSC5J65zi1/JPXQOhOuRJyqpoYkgflVVVVVVVVPKlBgbX8k9bMwNr+FT68vVw5wkcbVewnFrTWJ0A62ezvkqBrbC3/+/8x73ZnDium+EyQKu2oozRzNrOj5jokiN5tLhZ41vlddXD6ZgU3aaAeVaKNunVfKeT97/BB9yXMnSCig0JMfKkYDjXvFZOgoXKF/b8vSnEyeG/ODS7d+x6uWBN6iqTWMDmtOH26UH47EyXimjBy5biqrqE5lxdGx+A/zvyz61UbfTx0NAeE0aqw5KojWek7B1WqaEN5OhThDM+J/9OuJ5ohZDeO5tXNzldTa4LfxPiI1pZmGTKkdGf/+df30UYlMJhE/QfM9cb33tUPTxwXhApohtUOcjkwBpCbTvzramzhf43drZ8YKr4FRE6RM04fUXd1dXjNnsTq4IpScZrr+pc1JWU9ySkb2VAhCGIqJp/9e9//p5lkXz4+OEYbQ5ClWfIKUGyK9Kv/et+aTy+NueMY6KwXndx9WOy4/3zM9G86smrJ5qjgx5gLIdLEXzakuDnQPKykkCe3jTsqufv7Lu1c6MwmbYPn43m4rWnh8vAfJAbeGVbUQ370GH/CIP//iC9o89qbuRyx/eVYTcK96XY9mCMM3t/u3qR+cVhcjRq1MLVSJCbRvqNUdmtq2ZJSjNoFVIBNN0jvp103l4D3nTg6YEDUiFw3ZK6teBbNjERNncBYEF9pWsU/l+P/87QOUr00dXH/ADOCazP41xZgGqJqnfUrnOUbPivH6c9NFIfQIQ1t3ZN6EWnaZ0KPHV6FpGzgWBFSueh3I57fsQJXu1ozwLk3utE1WEtHqRxJEuZicYjsgNIu+Anbc6hMQ0nmlvKTb2wBsZmy6nWs3UlzGnZMDUSySSIgvYH4E/1gdvhJdjdQBzNVCBSFeL+C36+jyJjadq06cpGmJW2N0lOHb0xX4UkQ6uF4b1wB10+yW759f7A1QnvpYVwdKWoL1s8z+ubOGgVccPGyu4Av1yz1Yy7R+f9aemAUaGlOrKDzvMR2ciDnWMREbdCLxJmvz0PXokO3zl5TrBBzbWJ+eNEgHg0mRpNpknCJH7UJPTrjxMueOVKh+TiKI78ZAZY657QJOD732IW+938yIU//yzmHSr34I2eWHDY4AwXr22lCSuoqiHFIURqVj3T4z5dl9FKW9DNTtY/Iu74OmZTp32Ywyr0Ei5LVxyf2kOEr14ks2Ftu6lGbPLwVPl5Ek456rfcuwgPlRvDd+8bW9Bk8Jhz/HwIa4GFZZYXjZGzkjdhNBmLYfk9c7T//5J6OTVZ61A3mPFYYuVVFJTodfy2XX8k//ok0AWT4rg5MXKos/6R2Zit3J8c18N5kx4afiKBq+fPtkr8IZnRmgm0i8RtLBo8HbQix3vOFOFXEltk0FLnZqRcKlqO7RJNiUlTAZzM8AGzVDeh+1mnfuplkMubrvKHJ6f1UFSn565VGCM6ChFPN1PCot4B+GCM8yfOWTzZIndAPlTWzvLRps7hpKDjVtcJUD8LDVwtAhroHQnXTmsms1RsKQnDlN4C7ZM2xt3mHaBOWFeOPSDKfUkHRE8kjgffoKdl9g38Thbw8aqWdvtu0Qxnkkv8cQx/9wdEfNu0ZL3VLDf4OhP7WNYwUcA81hnz9eejQqsC6ZzjPj9jquqx+/0Tu+G+FQk3QVTMjr/KQJZ6rq1FpT0BRlvLlXVgrEKYoo4Ex12LfJCV6BavuQXofiypHG81/Do0W0/eSjS9Tc72GgKH4AmClMQj17r3kxDJts+dcfV0nggkU7swx8t2KWUtDceOHXU0s33mD0dC3G3b3B84HCotAG2rrKcdNZYLvzySXene2+m6Y8zsKWeT9LU/6w6wnt9c3N9rahY18gM3OPXOwUcBd1fmz59GvAlPeb2hA8WITkFV2/S6/S4QlL99XTVLnB0zRDGeSS/xxDH/q73hem+YBqx8Cw0pimynw/saz0hO1l3AyoL4s3rySr9suwS+h1kXXcplzftoEy8wIEp9eLJh9R9YGp+c7+ejwggAQFACOBQQ0QBCrAMJeSjbtJ8B9hP5LprIuqpueN+ye1cpyPcuQACgBMFKYhHfYjLQNBPYBHuXcDcw/f6J3fPzGxt04776WVFXtTc1FnkEW85xSfO89SvKVmSeDhXzVzNyyBmAu8OsdrdyoH5742V4sCDe9O8rFeHIRk2k/Xno0KrAumc4z4/Y6rqsfv9E7odnFRVz81DEIJlWRd+Seo9m8UWE66c/yFMzMzMy0ko7d63C378qqqqkD1JPyT1sT0TYauHO+FuQplzGGN3mE1A5RBou1A2vormBUZbgL9wxEgDg4vKNpz/IThBNCS/kKZmZmZmZloLXB0J105/kKZdQ6EPkhyqpZdMSlZPGmxguYfi7uWdbnnXTn7rELgfXTn+QpmZmZmXHQ5cj0soBp7j92XnVsOBH217wtsnWgJSLHZM8P40Wl1omc1A96/j+0wal05/kKZmZmZa2E66bzV09bMwNr+SeugdCddNuphl9k4mrKe05/kAX8/VWTqpkiao11xHJDJUB2cwzknlZ7hExmS1zglTQZ8/qrlphg1iLd8rmBqEkN+63478unYqBvZhGFmFDQKOpPXOY6RgdBW6zcBwdCddNtTUy2E6z8D+OsetCx6ln0UNSU9pz/EOjBJMwoagbX8k9D7la3eB2sHwjMLhzuNt7MPihp6MuY5XYY95sdtnQjzC93PnsdrcGBunQazmE65x5VSSkGd5OqMyZmBYu/tQsZ3avG4QOtklE9LSu88dToyQVaaMG5JUjrfK6m1HB9j7ZZa30Va+P+OjD481339dXPzyimH6662p+Fse/V7rTcC9UDQTsJX5Cy/Aby0J7Idtp/UCYKm8aX+Uq9B8zyK0QIxOwvRMb6C5yuuXY+zXe+8TVORD2a2KieVH1TpMtBalvRgfD/GiC4nlPA6C7NF/bk8lQGtvMh6+5DivknKmYAdV//AlT5rTC/tygTIdWnDyuuSK5Nvi1bcwA/Kh14ZuH/3wvFsAaL6pUrEZySos0Ob/9pgfZUtwwe5F7U1+evCSj9rwLDLHVZvwLJdir0HzPd//sg3JjL8dhx81Sqbko//xTT4NaPRlBNg+PuEdMPjKwO11ig28Mr7ltE41rm4A4jA6bspYuBKRhbh90vLhldLkRU5ix3y9dzbayU7Y55yoWldUJPytqUQLYmZJodUNcls8KSkd1Do9/bA/cQHuvjLyEcTmtdVNjIlBCSVDN6RjP4XD9F/v4S/ulapvSyc5RNHfuih2DIcNhcMu2zORDNRi2LdelB8zxzSXvO57vt6h5rk7jrvthQ//ryj1BIiHepNpz2T74bid5kRngBhwNPotyMf+lkP8x+M1PvJ7Z/kAydWr/8WHs/ep+48fTmeFxEH8bvTr99mpOtWDl+GoYnsesyYzQOK94NF9WIrd7lXbTShcNKcUeQTaRin1gUC3fIwloErZN5z89yzZjPVeVFP5VVGz4sz28T4PP/qinZIO1lyha7qcV1of3Z9qoT2oPoH5a+ZZ2qebTbIVQzEUAdleIs+NvSLgix/wF/peWHBBKUDO8Bzr/mGljRD5BvCV2jscARWmjoaryXI8APLcMvX2xui+7cUyZx4bX/192Q5D9eZTXXYLytK3+mtQHzklmdNvAtmxpEcS1+34moTpns6MPjKwOtl8Ces4EqyiKCWB9E8ujH74QqDh23KRp7AiOCFGNcNyj/UdaL8qOgeIQ/uPc+M3l4fVM2huhhRnYUAtmh+TebhkYylsmiFmAyzigBYzd1mtnMePdjsCaazRMZSlm5Dv/0s3wZ2eHf4prYvqYMSRyi808/3ZdKyh0wGdM3ejeAIj1bQHKejq1IuqeHji0cqB1UP6bWR4XnEBWC1jGJfseXZrr+p7yc4TsGaChg6m39RvozFyd/l0nUM9vpS7oF1q+SaW97hmG//U/ml2eP7CZYN3GMDs43QMf3xz+9SwLWJ3gPIl1lrxHvrbnMMte8pCNsGbU9pz/IUynM2JuXr+Pi8Rdprs/yWcOLYyT43xlK8zKcy9YQAh+4c2mreGtHiROUZY+z4sZkyuBa+HUThIjeWuio0aofknkNw16hWeUrKV29Rv934VS/doknDphq4uHvc6TB1UmNcbyOcPbI/0ybey9cF93YuAy2LTqpzO3rq5XLYRe6NVuspSeZ1GjVD8kynZ+Ldgw7zPTxz+yTG3+gNB356h/hxm171Vw+isrW/U7rv2jjbI066mOgWA0pz+/HDX2oG1/JPVgsPehH0wR/3YnH8g1Nhj78VO9jV1y3iQUMM39g178PvPp2etQSKSK8ATfe79f3oG1NzNmjz4+BwrhLeHjO/H385HhOLCrJzurHB+f7ydbQTfvNHka4a71KusrgqpWOmDomnc6t53u5m+n79w6rbsvHDAhNePQSF8NcfNokK0f+2a0ZWE/4u4a8PGqlhs0XBZV9gyVsW+SFweCDxMT1X+tT9JNTcm9jDI1npCGVQFKiyvQuNZs+8km/OMQRaqV6rl2YORncC1/8USqNtu+o+sDU/LhXWXIgKSgnNqwUUXwdEIt3KYoo4DxMyCbPbhEbgMIChDUnsvt+80eWJHD+vaxrGCjgWPTTy7uY/esffqpXquDomnc6sx/xU1+l+W8Gd3xkfaxK3iEDAirAMJeM7dymKKOA8TMgmz263smpuTexhkGN3KRjpfI4p5IbTizPL9iy3paPViLuMQUfJ+sYKOAnHe5QLMsg5i9zzeI6gaPx9K0+tvNGnkzRDGeSQzy1PHFrfpJqbmAMJeSjbtCSqApL/HEAYWT4ItVKx0wdE07nVvO93M30/fuC6TqEvCH1UwQmpePPrqO/J4tKL/eNzbrg8JXoDi66yZB6OZP+qbmAMJeSjbtEMZ5JL/HEAYWT37OnTcOQl5frrntVnklRZXoXGs0eWJHEkYDfeiwZZhF2qSTUDa/knroHQnXTnNe6R7ohq4dA/FWuuB7Vjn+vonuqpQx0KHQPyqWgCs8f8k9dA6E66c/yFMWnaN4hJZF6ElknrtsRMnWgQ1zqfSvolYUtbAG15BEJJKeaGcspmZmZmZmZlrYd9s8kbdjtYv6fI9hxL6NwtfyT10DoNMRmExHXCFVBPy6c/yFH2AJCddOf5CmZmWthOunP8hTMzMuhfGqTgHQnXTn+QpmWmVxLw1zs4adXTn+QpmZegrknzZA6E65czpQAPhQz4AXE+aXBfHqd7OtVVVSvsiFSQXPKllQMFLJyd0mtoR99kZKmuE6cNgz1V4jvEOfwI5PXO1vMlunsg5dA5Mq6OdpahK8/knrbrGq3dpwlMJmpt132325A/KhtMLWRr5ZQBlUN1ehrnWMekg14UFQ1Al+PLIyqqoCM2fSOs9FcrUG35n3E2hZium65zDn0tiiTxc81U2of1tI0gpnMX4q/I78MyeX3eiNufF9/XW4RV79fKueF12EhnEcqu6DV6xSaFhJYR6lntF/vAt48vHq5R7Qft7Va/GePxGcAJ4W2S6y09bNQbYAnm99mdG8oAe3zJ6extyC8/6qLJAd1mvVB9vTK7ohJUBORNHIbOU1Of7/Tt49/YieH+6ySlBnD8HSjQ/IlDqcxxeeIZaancdKrDn+/0rw+12YOeO5vhAyVubkZ8furXs/P0nc5XyK+RfRiLTQbG28O4M2AtU2nHCepGPCIN7//0p4/tNi0oGiA63bC0lRTXxm5+qII7YUqUmBk+/OhLXMlyCPQfd7fe39cun07Pm5eFgk+bH7q17Pgi7raZdXxpPl/wYvET/+aE5vsgyy1f3ikSzBKZ37O//32Xgz4ieAmV6TnV928B3Lcrq/ZI6d0KcF8AUXVOA1WB3ag7dsvy8M2VvIc0eVZxqcOx3t4SLHjMgjQmzL+5C7kwNsLux/CbtuhMqt/zYDA+CQh9n4Qc3x/HcTbMPQ0wZelQ3HgSiZDvn7roiz+bZHoayJS88CuyFqGhfYQrGletdDUhqfq0qGhqIIwqnMX9LnWg/8yD6y1nyFWIwDmE1BwhaD0rCpBlN7D7sR4agTBhetwj3wsX8eZ+/95PX7CGNvLz5s4bwW8LURmVpmQ8b8uP6WPXMnC3ch3zSnNre8rd8aN8+bN//aOCbaDeHVcbeRRSTVlDodO9/lnx0m+ma6C6EisOW5XV+ySoX6DNucf9CwX5j9cWt4Ww0/7AmrmM8rE5qphbjzD1nPMehEDEgjUCtBZvnTzaZT0+vpOO3T8o6am064XhTqaXUnT813JJRFv4SvrWreK80JXkqpHICj7RhI/xN+3zVFb12YofD0xrpXY0edvvd1aIPMT2YHRt/7dwiMx64sUYnz/Wof8ZfxzmvOkryzK2oPUyhXJUPs1ksNaWvc/EVyu9Mg6f/2EZ5Yl3snS7t/eQwoC49B/+MFdJcEAHZSWav0NG0DKs1tCYD47AMR2Lnc0BBApvWD3jSRkUJfTiF+/g8inofL7rVu3SxwXyJBOFEL3cFgPGZj9omPVuvamCcKZxEjPCIjvq7qeKf/RxseL4v0ctLNwpks2vyr6BF8UZZoxzP+KT3qrDXL3ereJTP34MY/AnHI7HWnZP5o+U+zTRMaX3VOil3+fxES0TdvGfcamAU0ATHzTkNIcgmZ8qP7r22mpBKN8GZ/Z0P6U18Zufq2dLntoyxeTN8Lykv07Z/Twc9FIZG1xxZEA8+jnFHszigz78sXdmuefOFRaqlfL3n+CglGiIU4adk/BUK1xqDl/TllMzNXGZmXmTGrKc/xPrtRl8JDVVVQlW0uP0pqdLoFobnw6mPGwJj9Qz9lCdERiKLaWGWrQgiqIDERoOVhnypsSV6GWSUVcFdg/4qIl8nvKL4qFPwXqtJPDlzqVCeJroVvtTnnk+cDuGVysztmuETYh/y3wX0vCauGuFXJBjaDp6yauOn/+V1n+HhZlYRtrSJw5x9rxGbX7cGls28T1fPjKKXNhkCcZaUfGiiJvl5NN8OgRpL/k78ooL/eupA+OU/4sRhjMSR6nKHWt/DYza/knroGHxTCQOso2jmgeRuHik6JblIK1QxXnXA3nQepGndIGEF45e01/U4dGR4QoZCRFsyUAXLPU6OYByhEXMs9cbS27cZAcywr86gWHFPXw/QtBCeK51UUkoUbd6JSrHIu42/beORpKKRLWBy2SgTFDeICtSTTjiOD0CliLwIJk0EKh9h53xbEJEqOl51yNSz3guiKySpTlXY7w9VY1DwkmHL2mwBEhXRAWQIdlvD8J0kVILDIjZhdEpR0SegW8Qxzu90qSHkwqSN1V0JY6QJdk75gTxvqNYz2WlnlYZI0ZMAZuAiemZTg4MN+G2nrZ/EHz+RnpiH4fhOgTfBY1BWz924Sqefl+eOW7fA8TjV56nRzAOUIi5lhag1vP4Hx6RBIFuZIqJ0k6jwkK5+XERF3veSs4b0zV19DfMABvjALPQ9TngvWFbOrsEiD9mFFRSUZr9CoPcJVHGW0eXA3y1wItAuVuiUyFeey0s8rDJGjJgDNwET0zK5ex3iArUkSzOYHUhRSJawOScd6JZiSEC7DG28K6PYwLeIY53e6VJDyYVJG6q6EsdIEuzu+Dd7HAg6m+3BZ3UT3Sk9bP4g9VmVy9jvEBWpIlmcwOpCikS1gck470SzEkIF2F3IdWFKF7yI6tH+iitRmBLH8o/M5XT0FXIDbEq+V8ycttgGuippl+3C7grfOfHwXUC6lhMAwBjhdEkWhxz2nP8hTMzMzMzMzMzMzMzMzMzMzMzMzMyg4+aru0QwOJcXNax/nS+ZexNkz+E6yWGtW6o6hnMfhu6a+vShclwv7R3QEPCiGEstUHq04eQmmxMTtyuo6TABVSnarzHQyqFc1USeaKI3lolYoJug1GKb+GzwMJKO+kLsp+2EhfkYgG1/JPXQOhOunP8hTMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzKnoVQXKnAhBwQCLHjvz2ChAVZ5YxVrox+HofdPbQY2yljEseHaez0VqlHCMWv5J66B0J105/kKZmZmZmZmZmZmZmZmZlWlg8PDP2Dv0crFBV7Nrkv9NuSVcriR+hmW7woOUN6PqcRSmK5qn2BFmPcdoGnGBkgbv/lJjkemWbf4DFkUmbaeCa/7tWryUHcBfK3tMxTMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMygAAD+/0JSq8Iz5sOD7G2CD8KlZq9vvhrPo7pUq2liYjowGb8t/EjK3uXQ4k8sBJsRUDFGc1LaJISRhDc960JPyncrw25xXtAZhHgl+ZXsJpuBbFFq7QBSqCrgnwgNwE5Wo5TU3MRWcgQh9z1oJJYtcXEOLox0YlNLWzvx7owqRhAujz/qU/iljTqtFTMgfNb86UYK5pIUB5YOYfRPwhZWsHUbs4Q/cm3pXsHvcn8GgBh2OeR6yRQ95vyh/xCooPykqc7jGugCF+9uLsBPg4Ar+jsBIFsjq+5Q3rq1VnAnO+nqbadLQy0MtDLQy0MtDLQy0MwGRBaUPjFaKw04CtkbQxR3brn2qqNlwDzCH/2h1gb6o9sWV9Vte5QNmdA+Wa0a2glKMqFB5jVqHdTz8dviIawN3Vcji9xvcHMdsVJwcOid2sjJUP8xp6oiMktfbJ+TvfFdtOe1fKDHjlU/Tw0H9Sy1o42n55MLhLXI5P/VM7f4lWhDr5h49bHvhRsDaydW2lt12lP1Pc3fyad72oBvR16VVfa2YepOOCNAQQkljTYn5pXf3aOVnpMMNi3blfSfFERCQcsSURVvIW7LkQFAJPj1TancPyTLhtO+/JC9TVBk0aGJNZ2yv6MQqb+yU4AYR049dtI8TKZTLt2+6jFQy9MNX8KORBaR5hsznVXMdocXUdViU5+MchHdpQrTPldQ9VBRElrDmD/mvq9ocTeHFft49RV9Y6skEhAPuqsnbLMExhfIVBxh+pPYbA+WFr6Vg2uwKSPHbQa2N4eKzqjuuZegCjdaodp2JU6JnOyLeD/xT1w8jVklNLCed4TUbB4PmOgjlTru6rjhqqzHVkqIZeOoBqFt4dNA+ahjnjCFF9Pbep4lHHbKDdEcuyZaOUpINJO3n9puFerVs7r5pAI4UF9dK0MFd7sSXC5Df+w1/8Ni3QF7NI6oPBENt2VaMLonY+HMwlCcjvRwjLv0NwkEYDx4q9+RGqyTwRb8Zit7fXEdyhX7L+n9NkGVsIwfwsGZEVDxCvRHBR7UuMU9CwIpl9xjiOZaYYF1LkwbnSwoGSeD6ZC9FWMXeOg08C/T053Vyv8NFDPY0dBDAh7vDdhtlSoQwtPoR3J3XrH/Ief5akWttu1KPVxZEqST4CuFJNfRwI8MxhYxN4LjWwy+J9IZ/Qfdp01zMKa9QSXdIc9BzPxy1l4oR5GWPRBKoGpN6Bp6WUG1yZf5V3+27729m+Mu43M6gbmIHETgOtbGhA72bJeHbToqZBNfs3d6JctWedg9CGDx0DDC49mfgXGU344XMB8TL62cus17NKjnBQY8gaPLDZqzFoqMGnPEG2Mls3iGc/blL+b6a9CRR0P27EiwzP/rU+oG/C2WK8X1BAsgjQI5/WhJ+U7lk/KdyyflO5ZPyncsn5TuWT8p3LJ+L5UJVaBsvdoibpCOgtPolSjaByglq16fm/wfLvCOqdaAvUfdX+f1OSLf/qBGuJ5sTnUkNQVHAeLAJfHYxmAlRqpzw+pBcf6INO57jK7ubs+W1M/9ePTKVDHu1dzo/+4ibYVHo0sTCyPhnAnyHQ4riCdepIgsGJbXN0r5knf4xRa+ewtPO91rcl3QWsr+cYqrzL3L2L4VJ9EwW+sXKWdFOvexgafuYJyFlF4SxisI/j62cbp/uf/cYX7E6b0MC7tZJQGr1zwuURuSqQ59cz7CxyVDPTvqQ34XYb8LsN+F2G/C7Dff9Ky+s+fDNZfvl8Aiymko7tnILlseO/HgA3FmxgLy8S/rIm4E2NJcP0gr8MGa7pB6u9sPDLpxs8dvc5TMLj3HKIU70qpVypww87xCV++cNa6DceN/jP3kRTmu0zBqw67ImlEjWhcQMyyGLW9d5o0d9hcBphGNMjATuzSSl9UBK4pLyM9s5sT6ScPWWyhyWdkvVgC2iHQQacXNFQQsMFj6UshlNy8fhtMucfsQw44OZfKxpxZjg5l5xjvEdFi9Aq0/ZZLVH2HB9fzZDxHyyfctVSrWdauhCsGgcH0QTAKdFTaHAAci1fvSlnpZSiHWuGDqO61JeoJtoAouuUEnnfQ5KZqKI5G5+Fw6U0vMJWsYZ74oq7L6an5UYTWmxTueB7l8Q75vlSDaPhErDh9ZJ91xFMVFYWuAlyZEbdVgmmEZKxps+uVW8JOy/7r+ds8KA+urFNXNLoLa4okZ3O+A5QMDV8iHpEvqE0hDn3PBH0wHSPT26wxHQSPMbPtOAtIJYAPTTYTj1VzS1Xzr7oXEQnyyWqq7RwfeG0RtvEAd/EMIfhwX5EQhc16FWxOV2Wf/+xbF3GpW5XOHWkFGBQJIYJGvlPCHSn4o0zN7VXYq1aQFFkfVnUEvgClnb+8dHfETO61UdXZ72JnBrN5SURAjvPk5aKxdNy390pIJNAtQ0YpSPTctnogqLpLsQnPHIM3gtGbC3LSvxZqwqwYu/fx4zghOn+gEMv/jmERrPJ2FFixAc5SYFsZhmQWxTJVD1yjsTw9Q7dyjE6H3SSi5roCcouYZpzRV+OGMhb6LDsaIEIFvGQyFhOxzO5wu2ZTgysVCTDdVLD4aoaEuvD5D08OE9ddtAu3w+wWs5a0SrPTj+MJgcYYNevlG/MlgzUw4x8+5x0haQih3ElCUnyCOgyxIWz+wtpq0FIF+29F6PjW0o/N9+QBbi2MA6qAU5F/5AciSw2K/us+7fTi0dD5bAXszOr8qmPG02f5e7UT9cVwMaBdp86vB9lLhTXg4EplB90F/Sup1wgq8cvuzYRiSXQGH3XEZASqct/up26FYfLz/wpCGN5w6L156iQFU58qWC341MfyaWFssNWu88sPtED7GK6jddJoEbVpNvja0S2tH34jLLz0DwicTBaVzL1hPfK/pdKHd3GSyvZyGt72awvc5+Fdi5Nw2p2zYSyvd4bUIfc5i4RxjCCyLJeu2hjaeIijISOb3A6OxxjCCyLJfnfrRMk1j7HsfATdWxSMopiImzJyEkQJyRsw+V6i3VbNh38p2aLIRk5Q3npdOu/c+4HP0dvlK6zDlol47d7KxlfXu6YDZVKhJNNu3uSvJoE4K+3pJ9ml3ksm9nbLk8PaH7JgaEFRQhifXFg7xms/cXCOecHOeIL7LBBW/uzmHokduWidoe41cD7N2wL2EiDd+BMyEtTFJ/oD6xLCEy3WcqtYH7tOEZV9QuvV7vxDmjpazPKpTtoVccoKhb/E2R5UJY/KqE+yPQdnEpTFbUIex6uZk4PMqdnX3N8zPRo8/p4zdUR+havQhvH0ufPEXoQt65jLXIUGz1QZ1ngVDzYUXW7rKnkl30MhhFS1AJ9FrQuZLIUCKekPKQ14Y54xLwW/OVRAxgYnZrewgq4K5k0CkN6G5Jkc6wQPK2p4XN0CgN2mH1OrX0vKywTysy+lCX7oUzxnf0n56f/gbRS3dHfb/5a8Kd/nAjK+ryzwWvnZDQrRd2xcCKgzf2sWxUq3ep4d359WJxklLGUEYgxb/tA1yMxslUyaI8XxrC+8GXvQkoEWT7GFM2AVQsbX1S63cvDKb3y35G4j7XcZ58MPG3/tyUnO/z1V/o/a2KmI5FKCgEh5CkO4FboTw4PahaLBEAnKxPdZMBN6+bX5cqK0CPukTI3zTiu0afSyHQZ4Ain2m+Xt0rDDOzcidmaJS7AOTCiRXn0OLYpb5A8zUFhxq+FxVHnfTu/df905/85SjvfBF9vaQVDln+1t3003rV3skFprvmQ3GLcjCrjvRKweDGr3g1VhJW1UopLRg/XKWZC5SKWAwG2mzrtxTxDm6VwBKoqvzCVqf9k1Wsgc7PaZLvTXyKajXaUQFxmU8Ii04pVCgViXVvEYhuIiKYEo1SOd01Fvm5CV81nqYquHR7PJZwSnmOLQCp7WF+aU4UDP44Bg3/6Ax4dKNrM9qXcuENb04yTY+Ef2OKJOPwnVGAGpfuyRXVPMqNDDuQVzvWqWpaErawwK1Ms2gd5DQWEFC74/fc5TbMx2w3ET3RETwg8nQymrcIjDsx7hFhDN7v1ryWZ17ZkXr0KytNEahe7PEHzvS5btwgdErb35dT7ibxPA5PRLchdOUSG3gdOcznKxIt9vcajWzbIhUfOUXrt+vZuOqaypG/48/nBp87di9/t1F3fdm0ll/QUxA3mEoKx/xZCLlHkfRG5nSX9DRquD0XDd/8gtSDAwcup4A5a0p5byBRf6kYuktmqXmPTsxoemh4MIRw0OAcVWlTlCusZ5ENnLPZP/zmi6ZZRMj4xpX+BUlsxeKkykGLrr0wJTeiBniB5Gb5AMEkE7Rhm46hl6HM1eqUIF9BaK7WTmicmCUf8m08+adwBjx7gMkxmYQu8XFrPDl3u5J54agAKO05z83g6coUZLgJP3w/ZL5G+cMnxHHe3oif0n8+q1+UcQLZbsnSJHMkJ60ZSFuBaMDBMnkKcGIbLWSKWgof0UvQyqA29NCGURYVck29Hr5/11308c/3flK869ypChIjeSiVQHq4JRdUaE0sbig75JGAN02Iolt3M4//ezUl6AwS1JifY13aB8oZHYJkJ+Y/iXZJqkvKA7kNxdXdKwATQGb91wAqB4CECLMliVFtx60PSGzpblGs847Qo1HSYNPLMTbb4SSxZp3t+5qX8oO1mXqZAAAAAAETLWqvbpWdjo7xtYSHho/tDTIbyU8j0hzPkcbozbWphxbc8Lr0pegKZBuY20AbPAe5KzMtzPBlnP4h50nxvzOD0P1fcp3MSaztlfzKO5p1ctESH0oGVBqkxcOVxl70/1u54g0Hb5OMSqkum2Hn9BKE+MAcN9uQKCOIPxDKb12fGStsRRmKJLEecUasJOWQL/wZBQ2Z9u0mMc+jqSfZpd5LJvZn6yzG+xhPklPd0FGdD+VGyx6pVNmVkZft9ZQmJUkK87fjabY5rvJcFIePPLkg6bnVWh6V6aOwcxiwCDcSMYckdEUE7SdT3ZYH7HUJG+EXbJqwzpW+kKBkeGIXWn4lraRVkfb4bLEvkX6wixp43+iKA5BJJ7QxgjjQAZWob7F6cNi93QUjnpDWUMO47hX7nL50fKcCYLGlVv/7lA+7iN0r7UqiacXPIAVIjskmyEXwuLrtYVaHeTJrquvY4d63I9+Z7zGElQw/JsgsrLxnBcu0eMtTUXTqIn20fEpiepozd2TeHOwHW++0zjZHUY0tCwAgDVbA/jX0F3/YNymXveW1DGKQMMxNl3Bs0av/9cbKGR2OYKLc85aTx1gqVQv5BKD91jDK3pEdfXmyvfJDi6XosfFGL+DQ+cgjQeor4naOkXAQar9Q0mxYpeLV8mGIw3goTKRtA7fkiGJsIuNXmfj3DJPN/xiuYDWVfQkeRRRsJgWpKZO3IgXs/H9FMeEt4JEBHDYFqIn8SyBBqvUqeNYyM5dbGhArZTJ3RCm/wVV75C14dnsaj9hNEsgQPvuFS306OWA8UL1OOeRFaW4YFF1UUAIaxKQ/0kj7pXZLlfVKaAtKujSnhh+nNa1zUhqaW0MM4LNQ9M3k5kNtDew6oL3aOfZormESTB2QxMdvCnSLOeD60KyKm6rvw0TOBZmMkcUjAdGGMHHD1oD6xxzrwQUUCHViTKGKpl4TUjBlaW6gn/BgCF8Ya4ivJSWR5Hs1x3XXabImKRpY/XN16wwH0iLTngwVh2Q6d6KkQUmis3hhWwG5yFiIbho+uAbA3Fgza9O51qJpsEs9e9LZZkf4MYj3WAlx4ou1vxV8G0v/jqZ6O6/xPJMdsu1bc1ETKg5qCJPwseG5OIT8QmwpfJ2AbzEPtwRArKHMUCeNWI34hXSuX3SdQLh//CZM22k7/4vl7SdvFINzuaS4Q4+xPcSep9L2dKfo75q29TimsQEhC7rxHGRV49hJhNobqeFA1J6eA8bOVLzDLksxxUHwfkbacIH+HCND/FGk5B8EOBnKYOj0wcR60f/t+DC4yGB3pfL+CkhdgNqaphXt1IvpynHHuuuUAsABvv6Jf/wHL3F+Ess3z7MlxustXc034zMt1l6V3OxXCwSHam5ChWeimBBbmidf18WN7n1OUW66D4Rdc5xeb12y0pdbNR8ljRIIIOniRCN1/NHR1n+TuXuaXaeBULD7Wl8BDXARbbUO9smGSRBhguoTd37wamDs7OUfypqXvHiaODDl3dIRFi7YhKQyZsaWX8xsSWxVmwaO0u4X+pJ9JH8O9Bx3c1Vk1gyRyxlbmNPcI9/5o8+GvbxbgfgzwZy07Xy+wKWL3XclZtbcyzasyu0EQon0+JrVG5b51/Yykbzmub9kmrSFjCPQuWP6Pfvjud7kNR6NzKaAUWxffGOIYkitEv3jFhB3KnLsRSBM5/3E0VHgmxhkyyEqA+z02FrXyMVDYyOAWzwQamounURP4lkCJ30ifkkxjWFn7r2u57/MRj54lQXyQ65oYDvZYCbsuRARRSy9n/P6KDzmpHrIT1SMy0pvJ5tCPrNpPoez4LCLs8sLFjkvuSPBkg+uSdjsuzImAmnm5JcY8SA/iVZ0TzOwEO6ZSqiAPgyCkgTZgK3/Zb6PPTU4xKN/PmuXSgGNYtS7SBmTNoBLERiTJpBSdln57RiFnlhXIOoGhecq7izV2/JuiAIPZoVfV6o9BOh6XStD0u4nySCo17x7b+NCA05aSzvJGt5lWoAu41cvoGiIj5vYn+s/pB99MHHZ/++Fc4F17HObkqyunDzh/0ftbAI3xchchRXESb9NZPrp5w0CVYJIcylgb17/GBDWT4s5rMUmzxabZkRxhUoIy5Mf0A9fnpdFqn9O+ww9t//iChrJ0BeMVmXgfZLkOoOg3nKIimuRY1HAyQjeisAE2fpZt3Mo7lKIf92nuqjDA795h+wlcOAW8DNr8QKPQdoAtLcl7InL3NtnJlE2EWgECeiAiW+DwQAL64QpPErjgyHOceKZVMDKxzxezC90uyNgTJOQwXL2cQIc1Bxtq2/re0c4FggSUVoV49Cjii0nVnSgXr2i9aBHXXguC7xmva1d0mo6iD4VA+X/X3HmG+x7hNzZY54G+oS00DM6O+FVGoI+Fk387URmMJ41GCMihhCk4g3VHtWaz9b3ZkeHX1MMhgOH4FqsACyFN0gkcaX9aA6n5YArIA1ZEAxAKWcw9/moHTn+xq/XxqSGvlSd9o2mKinXSI1cyJzz+6RU6gIoaT1gPhMG21XpITdW7suy12463yVCPsrfqFDi5lg7CF9hMDfJ9WV7NO0m45+0Nz2coFNNq1KwcbSckC9b8L4LB+4fUnaEnl5SWitybWSZNAhydNStPUtDWUKXqMe+33P+ATJGnSL3+aOyNHZwGD1BRvG0gMpqrDd7UJAWFreTlSCaw1HoHLk+jIR7AWSthcREZwryNJN/nEShpFJN/w2r6nSZhNK3yxutmPXjocuTiiJMlrQa+nrhV3zwInX/pbREWb8fA1N6l+AQl41LnbNE0PN7J83YVeg94RsEwaW44i0Ha1TAGoCLaLQnhhfl9ylAPQepPes8Iyoac7QuGhvavbuHTRublNKwMTj2hftA5RCNNJWQveTESmK3ZX62h4ebgrptTvi1ifbcg5c4eysppW5LMXPU/Rf75Kjli+MCfQOSvoY8mh838LdjQTKhCqJO7O1nuPBIlWjoIbXRmypOzr9zvIj0Ov3R65MO5oSZ4oS/xP0O+0uBaAa3OfHx9ZCjeCIzwWi9qj4LMHNvj+Iyjxe1wmqQLdZM/kRPe6mBAlCIeTfNNEZ8ZhVKRNg45X+wrsaU3YXXjz4BTergIV3IlwSQeaDbHIM9ejTuldYz7m7JrN9pFXDHyiN/gT6oDShq0P3BIFl61wxmCAkZ0QpLgjnnudYvpK041wNoRugb5djTwBEsx1DfnKIuBS9FcpEWRM1su0mG8sUVWFjkcHQxYWsBT1xBGxn3LwjulzH1IgIdM04GQvti73892WEEksFe1PoQ3mOr5ee29yKYOXNfOIhrqFIWZh/dh29e9lGNDV+9cLd7T3Vq2e35fPgtATGO/EOhTmfpn+hL6WJYBPuv/j+Z7OutlBBJ27qTnfk1RpTq9T98P++oshdu5IRMisVCA4TdWawz0H8y0+vlc40175y/wKDEHkKX0e0tFPCkCYkHWR5V3v6ND3C+g1RBgLVaKN+AhO2Wa4xGCNmoLoBNw67HSRdlr5AkwJKAoccWN+r7kebPUoo8ZOsvovitiKah1/KNgpFvNjiuaRNFuq17G4a9qQrbTD6ZCs9JRqETBZyf1RWBeMMssev4H92yacBOZ2ZzSHtXF0BheEtL1HOE893+WDDu1dphaiNsUQl0R4yromA6Otgy6LAxhKquBULTiXlz0Bd5RbnyhsvAAtCeHDIkPKlbm8aN6n3NQd+atx/3Oh3cWcu+sHMd0cRHfAqjalo82z2loo47KLPtmgL1nfSnpP0Q0cYWceyC2Euy0+sCxG024DxXYruuoNsr0nuVdSvbDEXGyTIaG2RH8PJKqXK0YDAdHL0MnnniTcyAulGriqO5CsOUR+fPuWz6esCoZqQrZTc2nN1Np6XB6HP5KKWIM/lloRp8q7n4O00oVU6TrpKea6o3agt8vbXaPCc7zCudSBQKrW/DOTQDElGObTfN2cfP4bVyw1HEMd2YboLXAZbTbVTctKe6uGlvysXmANu/5X0j6a7hov0ZBl1kyn3Wxs7/i3e0nX7OQcbe/BmwAvrd5TN1y2YH9Iz7lG0n17holLHaSxeHW/k8hrS7yTzAnOOb3nFZr6BocliEflVVC8w2h3srWYUbD8MjjICLRtSldOo1XrHULiV5mcUy+lAfbsXJklRXcWzkBhQdQr9/AF9ZALMSjfuAknNE7Fntnwci5H0wNVheKHaShO5vRHG0d4MOTjgAdGrsCRE5JZi2ThBWZonFCuiFqFI0N2pdELUKTCBAQyOD/wBKhFOOOYwRwoCXRC1ZBOnLSjTeir9rES6yyuO2XgIAAAAAAAAABOLQukpgIdffW1NR8dhNHjmFDJYbphpRUqW6u35y+Q+ZHOYd+TAm5SGuAF4PvgZavVYTRYoQirDmVBELlRsRUqXmGTvqYRT3esoW6IDfjaP+Zruw4TVcuGknpDMmxbpxVpIlcIEX1DW5dBI2BxTUuQSPf95QJFo5bojRZMy2r13FLS+O0wu8awtCX6JHz6RxSua3ghKkN9TrkG7sa75aS/HwtJShl8AbLb4vOfFsxuH+K8JEeM46cgjUt0It3YDP6WusG9I6kxe+erHawXx0CX/uSls1KH/1wVx8i46SjWmBMSEj+qIHq+OfET8rzNUDA6Ho6ICnZneW0OtQ/56b9TOzRLtyQ+BMmpxF1u3Tx1yyerqgcnk/rIP1L+ZF611lxAcz72k4rmctv2R51bg0VXkCbCq7DVXK2n6QEvbxnv12x3Ule8z4I5N0EGaEUceqRbrTGjWgRVQVnQjJGD32R/TJyV7JVCBzVE/l80M+mB7prGp+OxBnoboB6jDelq4SJIYZysNLaYh0/XNMu62QkuyY31qmdm0eza4yLr9ehooz2SgnrHQGFAlieBhnxPE4DfnsVtSXV4ACaxdE/pYl/JNXtu622QalwecE3sOGV1aFPMqwp1CXRuI49s2tkI/HlCE9JC20I7LpBCVBPZ+Z6SdUpW3F56fymKrH7VWJ9XexJ8fSJd57ROTfpnP+OudeopH43N7pHzkzoBlbYMCOmMMJ2pnc/fh/lT52USMQjaA2Kz1lWtR6HoeiLfY8kFDw494enZMSgipzYE4zn5BjTY8AzEocQA7eJZ/10fR4nL/pNNBlbkwmGrp7OMyzaguksFNidxfpqa8x8GhJqobo1Suuv2ZiWh40PpFXFSLYagkOqInKRMX4IxSAPtUAAFKCZO46ZB0XpABMrQh6sSUYZeEXYiIuCyGZRETWgJs0CLrfzMH0wrl2/RNpd4atty0F67KaNljGn8QiPT5ngktFHRiwP81fLyxoYKuUudhto9Dn+lygHgAbf/Gjwo/53SQRTjZIRSAAAGwKOnOlo5GbEcy3Zbl8Bn8cCTdn8h1C/ilcvgMfbncGi+hi3L4C4QRqUlZARuxl8R2cu6/SIFwaVneHl1Mi+6WAbnH/PjLM/ovxN39j1nErEkca+FxMceh1wGQY2Uh9rNE+X7TvS1ztHwpCJdhEfBflOkjUXM+cq8U3EXgNJjc/3NFnnDbDp84azxYZbUfIjBLYx4QRjhrxtRIpmNLs/1O6qNaACtYslM1G8uVDgAWA3ZOCO/WwJSEGQ3iybPMy0fEbTqLmvJoecvKbtS24bL40BqllTFUWm2Uw/lFl14oL7d6n8wekiRwggAGvqnap+NdInQbnK9K7F4Izw8Yqeuy52bfEoTX54clv6yHbZqBs2Op39HscmwH09PwYF8hLZMqTpJXpQxqUF35xNJIMpIgtLSDm51OLJYW5UW7Ua/GivEQj3o+w99qy4wd5k82C9VfaYDNklp2+LwWzfaLHbpuCvbIqlLOeVnBD3JBgzLuHrnye7OQaU60+kI/JONzi4PDi0XNntcgMybu33hG1kWX1uU3O3+WRW1rE1EZ+1QU5tb5ICOO+ra8zVdsUSkHnuZWihIXxDPA4gr8PSSR4+vtPVeQ/XXUU5G+AQSKJ1hcRweE3AmzYafjermWri8yDSATYAHIm6WIodxfV5lOZzJjSoisbpBQHeCdgEpKfVVb6z3w1Ayjz2qjRG+sXgKakHdhG0fMGOuInfzm7+/nUBtd0mJ1pIWAE1x/eQNnmuwhVFvB2XEL2XEL2XEL2XEL2XEL2UlQsKVnhVKlJo2daUNNib7WSonPJ7pty+RkTgvgIvgKpA2d/Rf5lbv/nUVkcn+pNIZeXZNDJBsCDlJRXabKG44YUk37/1n72z2W8vUJN8mRxDVqOuzWINqLJz3WbqBjzh7wuH2zxR2y1cJH9S2dgQbcO8b9b8b9VHHipgmHi9LqLmufvglla+nOofZsHm32R67xcHhmTGUrdkPe56Q2foIPNbY2QDvgZ7sKC8A9Sq78BYas0k1yktDgE76r4fMtFwc8BdmaCtYcI6X/bCeUGQkOjs7asnUG0kijoLF7DbGFMwjtkSWRJetscgkXRHoaq1wRmnuMyh9u6g0CjYsCTLx6WdECyDEyRbj920RqFZG8C8fJkexMhoVRN4Zt2cTAZlO1I/FTKwzfSWdVAioTsnUEh8rcgbszCGac4+eGz2EQV9QlIFomMlMShXYY8x4bc0Gp7gNCr7YLoGbbrXNl2Tw/9uU0az2HyT+1ykwyhOBglU/GNDK2ZFlKeJgk86D8XhuPwreY58mgvuW/gZAWBZGXaawUCckYH7lDM/t4i4JbJb+hXzd8poBdtCcsx0Ls243j9e+2adCJZMxirvQK5rhPfIvu9x1JD+8zC5nUb2uDIlrPOogm1MPX0TCm0GKs+6XLw150hqILbd5Ikw7Jl9lKve950ySre8u1p9bxcKyBxI65WyxERLSzEyYjydiQ72JuPOVLZGrx3sWKIKylRC+Dob32zHXOzpsE/BGrmo6khWPlsShVBBIcYZgyjnwTSs72UX6smXhFlPrliOO2hGT6s9LyybsII4YwJBJZ6EThkrzmpHrINU2y4lkxkkVB3KwVCSwQ3gH3S2D5d7wF311o5rSEwqw4NAOFmsMqbFfouPL+P995OCWoAUslavpVKAiNGf9uKylryDVVwq+0jUgoDvBjh98DLV6rCVw6IsR/M8w+UV9AHx0Zuz+eXzYs6IZRw9p1LssOspY/gLp+mdqMH4ykBGZyN7qmyYvYY/BqUoyw/cGz86SHN6qemFRJUp+EC31FpcqWu29bmZB0jLfi9mPS9vtAVMkN4HDcEF6qbWubvpLPeriMfT5ADpDH6PvxEXu8Jq7YgiENdCkaEbXdncxJX2WVoHDlfgoH0+QA6Qx+j78ROkW9udYUIDmuhmf9erJBIggzjkCKggr5g6AoOglE42wB6MNOkQ5ThISwbd5Dk9vyjfXUDfWnD9cL1SsCvK9W1OaKDdRYh2jvpqlUUBPMhEcLxT34dyQM3YOiWfMaeuZ0zNThoc+2qv4OMiwP8g8+R1IWvFGHmka7q5YbLQQ+ilRNZ7xv0pDunO9D0eo568T/3D9iIExIOxW4OgGTfqwX1pOUcgH0IBMJSWjtiTuBJtvdGrN04DsT5lW9fUglxNdjLQNnFM+mR7l8mQepv7o0Qm5bSksK0myn3pI7CgoEXsuxc/qzbzLgVQKhTE7WIsh0ZY7NBRIjkI8RyEeI5C71t7IN2A9GcDEB7BXtzZCse73ec50beTXVlX5+SU7wgq35EQ9ow9A4hg6urZb7HqgBdDSKZRDU8zIMfB/ep/f9u6SXlpC4AdZCSDYBo+vPf2iC8ioywk+XAc6/mODU86QfRdHItXETJbdj3utGcod4mbhV/ogMy3+qzoK01ufJgRDbPFA4blVleSgiWg7hp7iJw7qQpE2XmK3KEXNVXqq7GmXLAn4cNA/2e2ma4k/nnNcyBdFllNGVIBH0O2Dyr+M4fJtu0Dh9fRXUJkKj0Luh51cWa0EYB04vQVGQWIIjp0krbIu2kcYVjZfurcbHrLYN44QLOQxEZ8xa7eRVbQu136qFChWxB0GDnWqxh2TMtsVHTHZAQaHS4cQIT1x5gXD7UomYQXnd2rXn56mUyjF1fZI2l9D2DnnfsE5fppjUW8DABjr221fcWtbu443dS2o4sHPPHT7LV2SIwo7Qo0v7mXpcCoQ3QQtzmd77BLXXWORGgwN5ZLCMpjvFYue2+FPSM8+AQ+bTwAAAAA1b0EKoVa/omrCu42sKCaDBDx8n77VH2dvIMM7ooVkJmrkQkSfFwA0wmBq3pTysBukVuZdhC4+C282QYt4xtiaYG2oXYCg0yVXvhG+Db7+0zn5ImAC+2ef5cwZqm2v9MvNrx7bfaq0QCDYKWHKluGs+Gs1XWxB7qXy/o3pSoRQoHa2BKRbUiM/GTwjbJP6ZuXIJLTDk298CNkH9NjV/5oyqH2AQMQUZ4mTkBCHGWkrnIVsOIFRtiGrBMb//p8LtJ/q+NeRgun9+ceIgRXzM/3eG/MB6I+357262VNTreOaOfmICSSUuClQPmRV/EM42DX+8FONykCyxNMDvcKN5pZclN3NTjUr12DlWVI8uWWMDFVgK51+pwM/Q0iRH6eJKhaRJWkx73j8MLi6/zXlYT52V69XwPvX1hw+b0d95I1+66n9lwhWrLWEvnF9UWqkcaYyArriM/q+OWNhpVMKKcXj/YKvJO0CYzqr/r0f25z+B90hLaCJwyLG4X7EPWjqEpvCwRr+c7/cCj0EZS30X+i/ktVbZk9PFzx04y7VfyXsFip4hoXXdKqmyya2OAorhSB6sAtc/o7cde6nyH+FN7wPG6U5vM8I8uXgSO8poB7eTpkjlBkUP+eQJSVOTRYRrdpHWjW51zbwobbVOpc9NkzxvFePuvazgrc5ZoJPgMrZk1Jm1fz5PlkQdFjXQLUagAksJiM24PieN/HzmWXEm4yY5ldQ1hmXYPjSa/mwXQu9KW88a678sXRsM1J6idAKxaWhTd3toH1x4aU7OetF90mT5B3rO66qu/Jq5/x4Qgh646oU7gMOPM4dLFpS2BoeJt3lYDk+F0BWiprivgIwZCgokcz0B+qYc80IzTI9gBUVfjNYsQvT+b8m7VVooWWLclvJaMedLJAStSbU+e72vL/yH2NtMG2cJfEoEI6aSKoqRSHiHVhIqgs44vl/LdqqN9Se/rkAIqRVlzU3MNn2ncVmmC31OeaHjPMmTqBI+mO5OhDodi5xbDNDbi80zVfnae1NFqGXQxm2tstSEka6+AlA+t6JJrEg3zdZL8EAZagLPNDOCk4T4UWa9ZpwnSMM2FoaU1FA+fJJAU4DN27nF/jt3UU0qUbRgsZI8h35wdCxE6W+LYcRrc37SglXtYJ3yw/HWx2ha6ANYc9Yc4Lbxi9o5gDK1OvWTFAu9j4oj8fQRTBCiKhQ+4mz24ukairLQA1Z5Vns46LcoZWpxcEkCLdcJCS1d9w0YKuxc1tu4auWsR8hwMfSrPjzwPD46Zd4JHAqg0enyAHSGP0ffiKwebBGFCQeEuGr0WPG7CfZy+/Ttf6yDsbOij2aHoSEfdbAhjVeIAFkH/NLqY9cykuGeT8zsDPkpD1uZV8zIhRCHz+1eIbLhQhcrOjId4/ds6xPScMVb6F+jp933iUk/CHOvqDDctRpYCyN0LuEy5+l3pfqyRSqFzr8XGpJ+3d6TUsGqiFB/6USjWibeiIE+CRfPTPFHRa3bG/zDkJTKKTeZHXiIpeIA1dTcLUIQUnIHJuAv0YAkKZj9XSUB0TYJOeDgolVDKgxryrRoBpztRMmiJ1MRa0OVfmdPtGrJw13cWMT+r0wkqJA9tUwtX38pc6wq4zQ5chMlzDw1NF49HTXqqRpGd8xpO1jQEJQulHbAClJcepjjpZ+PZ0H3K2XAMBzpTi+9wFy1VpP+kjsyn8LZb0eIpPl17Xc9/mPhslmcbSc5RghGBZKC0Bsq4hYFqSQL0WbhuXYvfmnGZ20Gws0un10sH57EmmFrPIHp/LxWnoB7Wf5r1R8yPisXjfAcAFqgSaR2txMyWHVDlD6GnscwZg96VdR+6DISl0hb0FzuE9DzNndfDNrRVS8UaFIeq7/bH7w+8EfC7E6IExTLYMtpQ1un0f3zMmmi6a2crCebpo7+vZz+ZJjAg9clWN/PuWAU4iFnLpYSNpwWxlrYOGoULdQNKjmzSmtwr4n8RsfrUttq8f9m7a+YaBezI19YrK7lG0yaoHN10XGfTk8rL4DrJ4BWTyX5LCJnUGwhqUlXJcF0GEGUnsP3Kb8WNG8FuR+m3G6Y2URGHpT25kSx7CY6FFDv5pq16fHovOFkNRlXfiFj/rmw3mqdrQqPA+39lhOelF4OtVd7kB0DrWtOiRZtWVaH3BFQ1bdPk+4pqsVjvWa85YRLqprGQ1c2tEgpFVQuH6MeyajQD+niqQUwHPbpJUf0Fo8UIgoXK+T6WDxqFkbI8eEfEVAnVbIqN/NUvWrEwF2oJg3THqYvOG0kR4/vLXjxnR33nkQgB+XuywP2PAMwkmdvmgpIukDlj/Nin0r9/+xwTz+8VYNam9UBmJUdYKHx4F1ugpvEUuEYWWaYf8sRqMGom4p5CTYTQfgxnO/PLlw3YpSjbaNSZTQng2l/xYJWPz8FiYkrdKZA+iu3A5mFFxDzao6fz0wHlbG7cT7HqImpNwzt6yWpepvmUzQSaRtwTeO3xc79xJAbYO3JFzHow180Px6Te6psQ5xeOSD+S9KKUgo+qaTPFHTBbystHdSbkRwLe6nJFjtROPMttptHBf8t/w0tjmGSbW7k7+Za0TH2FN6y7pFGg9WKlLUs8ujQOV7g424wmfbup5frjWP6fgOMkI5ElljZMy3E4dn4DqSEfRrmZ4i8GeD+fiPMFEjvEmG6Cb5WBpyDkasJhCLTrNlOQIIZlBJeV0v6zk728WIU2H3ASl8dOJSbeZ3fT0VdjlK/Of4DbDLrMEob25tZQoP2ZyW9DsJt1/mLc37TO/yIbmfAajkNEwvoZ62OeCxv7mufRPCWP2RNico/PMeFHnvF8Yp0e2Ip+kkFhy1YknMprvAvfGMw1yupLSalq2L3pBNxhn2NN1AlwS+yCVi64sZrLiXlLiIV9TCYkfXtHs1eAqTxSUTPZdWV8b2FKfeL/JMSs7se1t9lQyiz/fz/VGXGNrgg+LunxRUXxZpxCMCeuLNFYM0gMQu+kZvNviaFnZYsOvWAliTdx7LfSiW4N3YEpTd8sISJdlsCDipsLTyhpbDaSx9MDko5mbuqWaXdrfcFFtWd7FN+jU8/C9N8GGO5NvLbZ4He+i4rT/VQKpnGum7eAiTBoG3xn2tN9978rAYDloMw78sp2patoQ3bblc/j4yJzmf5pzfRrQohug8inbIHUfbvhvmkWph+tBeHzrwOhn+0xc+rxBM7264/UvmKjw8AiJbI1VGnH2riqYDX687JU7U6aqG6zL28iQ1B2aSytG1kBeI3MCMxGcvd6QySwubo7jJTcu8hDDUZ5mIjm1tMaL+/1g/uwzQcRaB2H2ylvCB2whYtaeLlqDiikfYtJB/Qaq8s8NthQMbavDiT5T/PYXwL9zWYi8izDMjMBFzrlYG+JJPYqVbODzmMP8QZxJZ05ScZR+/KAM6V930epzDr0NLIjCy/10hPRfytlYAqMQJ+gxcxGgljSKKDcUHRLmgZ8yjZ1YlhQ10JmJjqD1756mbUQcCrwdy1rX/1g/uwrRLhzNnN1htdoQEJHKqG7BmsguovFWOjAXi8TQ8f0fdpbc7HXf35V2oAy0yb4fxO6ztvxJ3v2xNfONrF4vchT7ZPf0iNRWcRrv2aZ36UQ8HNx5bOEuN1ZhVATS9OM/Fmim1Gi7OI79mROWj9q6GmkE2OaCUqJTVIhWDP5s/+E6pIk9naIjRhCleiSC8/1nnQJUiX20wf7obs+Ze1bPIcAhsDfm//TIlRgx+cXHDmGjPweVHOVPcAaT+x0O6mxpH2JF00Dw7A6DyR5VUpjljZSFkEoAsWOK7D49MQT9RKCTqUuqhn9l6pO6AwuIgKSc/we1fNnJ1p7lOaS1+eSKVaeqd/ltPFmGSbW7j0oDo+Ruu+UvKa4bDD83ikbWijL90Qax6uDeS460W+jSeF4e2+T95BY2tmr6g32CkpWSDRdZEjum6awRwQRBiSfLpXqecK+ouaAPIR97NbPXYq8ZlOKxLcjn3PKMqjoSTtBh7YQ218W9BCekF3g6nHchEwpZHIMJSiCJ0utY7NgZgPz6Y8kFTbNvXnSeSoFTpHbCemgXygdymQz0wtvRLPI+bPl7H3x05QxBh/q4ugMLiLF9UI0xBHHDdGsucs4nG+qiVqr7DBZtbuPHxbwIhSUlFgvVCh/uzX/uS+H91j3rI9b52YYkaLPnSWl7ChSLXnIJ0DTpgxEamg6eYIX0NMC6oVYYY8eGQx6KWEDlC7MzZrUzpPWGNWoOt8WHzfcr9mI5Z1R6Nn5JsXsn/8niKzBSTKldLVtUASN5g5/ucjxEwFm4CITKayO3lWRe+dn+Ui39WQCel6G9ROf1z9of+6mAGmbFkRmK5+SiJoRs0k68Xzikq67nwOc3SYMiVcN9Mt0hIb1pjcWN7QwzSJ3509pw4b2kJeYIsrXeTGePsZ9AYBfTxg8AFoLXhnMwAvJTW2TmYwmOGdxl4Avo5HtLUWcrK0Cnyl/yRYiOmU5URP+6AsxXA+X14gjdW95Ro8EVL4uMhItv71HuZUPbjcHO/88Q1qN9/NGIZjwZcZ6R0/IfmKMaBsQIaBLnM5vgSF+J/b3KXut9HV0lWCRsyYCq5LrbesB4H+HyX6d7zWMW+hax1RxxPIY6b5z/8TBmrA5VFBRRS8rEiq22oYwxT/vDkvHKo6moUbmm2DcHTUXyPASGyTYuA6/wDkHAJRjzRBbmYNExCIkFwd/5GbhoRPMZ37V6/b1/HsUUhqNGR/B+pMo/6CS6zFAzc3z6qq6ud9g35AD8EhEJMJ6CRzWQiMjwSDbMaybpvUC9ST6+5oW4uU4YA5gYMochu4EhmfKQdfKKwDfE2/aall5i4nWF0N5LfSU4WYzON8zhES9LBa7FTaRmqnDlSy1Hyt5NYU1vvrgoNFO74QfQXXRcFWDIt9E3pQpMAWWYZqPzCe/XoN25u5toCNnRlxP3tElxg1RiHr0gax2KofAAVfk/O4qwU9tPwLeaA0FrexnhzQyAqMdYotB0UGxK0+C9ohu8oxSLXYuOsUMt0iSX4W+Uok+0Q68SjKPfbuhnWEsCIDdG1bjnHIuu12hBVXB85NuJs17TyN1JUW6ocnOM6jNL3khKvLV0Ujk8knmOfW72IJFL7vehMvZB/8AfieReU58Eik8a3G7Ppr9UHwscOKdHjW4k1ucyDcdOqzaF0YxI0ZjTMu8f+OwmbAIRVus73C4SRZj1utJWvn89jKex/G20WXRH9l92k0zCbs7ny/UNt2BowWLnFlRHs71ZuFsYgLiawPDqmpMDzSie/+BA7J6Jw1APTzhyDbf/h3Of/fCPc9qy/kSH5Zmplqu41vdLGcRFaUpKrl/HolwdgnyWigwytY1y4Z5Lmm3euQviLON7a3lKxz4yWkK6RMrpzzHKvrBqku1/ntCkQDjmIPDPie8gaWYEGpOOo7ObQpLImWsgAHN/Hfc1BMYjINNXRyrXM11rVHzY6kDf2NloHWvCB4WMCQgDfuoe6HZQDglSv2jo7T3UOCsvRK2X2WT5OBD0OptoUMW077wrlchwG57ZaaDaqEEGpoXqrx8flxFMp7jjLtVqUqlj2oAb5d0k+w9eyBhpMgcpcdF2xkx/wyNvqQvgwlVqbbpEFL7Nv6wh3ablGHbiKWtXUdURLf3Wp4d8BhpUsSXRmRcWSFeGrhIWT3b9C+kBt6OWhm0yh+VBGvs7deAGheMTrC622KMF4VrOj20ISkhDShw5ZA/miFWrR6duYJ1hjxhRrqOSJN+wgbk1HirKXp0aT7tkY5C9Pe5Y+h6q+4YhPsc9x5t85pE+OvSPIAsvQLn+OutXo8/QwtmIkNqc34iboA+yHG5YQMXrj6r2giI2H7Kq2vCEcMBr3VrewMQRNqq8zixBJGgGirxZ9e17DIBbcEkR1VGWM+gVsBD7mkVdj+hMJns1NO5eaoE+zEuzcnBMgUHCrDCBkuzYzndPXiiuL0LmRrDHZn6Blh/Wv9CxhWEfe6WL6GeMCAqnNtHwcisnNw3KNhtM7OU8Vx3GuKrEl16NpQciL4SyYFyQoHNhIYP0xuX6VfsVAh95oQXQYPnRKQt8g5toJjEWvo5qYH2q7sTbTET6g2ztXUGh7SAO4Fvfh2hKlewVFz1QQVdVOdxhEWNJmGGBtsOQy4jSVcGK6hkTOrfDF0b8E9QHNMOqP1EgmOFQVcCJri8WNa4OgQEq2U7vjp24xolRXBr5rh4q0O8Biczymz7uYIw2yQ9aseGtsCzOdplnabZKYQjzcV/KonB3BoNxAPkXL1YGD3jme0QJEkT7Mpyo7yphj9P3ybxjCHb5w3ld42jfpWB0HLksH59Vz21vGsp7E608qMbirGMB7eckrRAlxoJFdlm3BXVTV9kDNzppgBJS8kw5FXET4jG8yIlqSCc0TZFFRTiiGKJN/SgZWffjdU8tHGlMsgMinPOGbLsWlDnu9iqKg+NLfBER8sgh+Jmu5HPcMnxKGlJy0dD60CnvFQ1AgKo3MCgrO/mK0RuawaDsQJU1okVWA7/d7nFdzaqQM6fhVqSZyb64iRvr19dFzY5y6zrVNykDclBydEcFP/UrpXPFoZ+TS8tbq1cx0Lf1b+sO8dGalaBwh1OXSUfUhKb12MJUp/4qiJ3onEpugs4XdQkqGOP8n0TSVwH/62fk4BHWvU/WOzbKObDG2/xHj5Od1jOyLKVI9vR0MSaX6f9W6UEtnk1b6544aD7oG/MXkfOzzKtDXKB67put6KyNWG7zhG2f3I5LnL6kTaIV0DxQIbDCieRuYlS0hNRgUQ4wsbqS0mHu8QjMPvsTZhuSpQSRiNlUH9fKqcUFvsV5YzuV5DIjKzFjeACBfgrlwkVPUy/sHuNt1fjeJRPZwtOArr/HmkEY99QWRjVrC0nPUxESckBND6gLpvqJL1LfGJ69oMoAkV10ufjOx0tRBWTecWoM3MAPYQVm0Sh2zxPXcvLXfFi+QZGVfTBic7IOh24L0+uFdfBwaowgiBUDevWj541yIgsXHApOnpRVwnddi54SitLd4d0AC8C4MJMa2Furn/D2bvy1ZwABIdi8KRKxLSLJelzuXGDSox9zMcVELvUsAs+0vxaKi2BEJhd+jOYt05wIqDVcCAqLOlcem8VkZAsuSQqwD3TWc65p/Zcy1w2vq+GwwoXh/wLdqj2POBJOiv2QgwsVqK5fEzu2Rj52HEhLR5vqdEyTx4eRsr8oEgsqL1OCk3IbQ6cGaEjkkKQ6zUNaP4hASzHRYHF0huslJLY7/8G4ifqMC40m8tkVoc8Hj9CNVIF3sP2RZsPRe8bjx7oaMnMcPerledzBE0U6U6kK2z2+ddHUaA404gMTQ+laG+Wz4CG4U6wBNronaYx+8uhez0F3bUq7oK+2RBRUVt+Pg+sFFfq0KDmm45Jx7X951RRX5EelCdlITvnCYR+2yItY3b6Qi41HPfHmaz76ZbKayny6NGRIALdNfSKmNUSApO/UreNHsFM/JASuC37c20EpOS2QAkhRu78Z8/JM7v0H4g5rjjNo4+3dzMSWlNMTjTVodAg2k7nLMhO/u4IdR5jzGJnaYbEJf9XTh/gr2arrmPZ+Nj6E83s8F8wLbzyn/0IDb+DoFdD1emIp8yi0bhgPpS+8wrvT7j8COlOmn6zwULIzX9cNv/2nLH2qnZUZGNl7g8UxgreJfBjLP03S/uq+bt6OYP0QbiJlmvRSSOg7iKqtH37FRm13zZOWjvhhAtXntmhuibKOK9go+Lr43bxGvJIs+Lw10VQKNgRJ5bfDWQUGg9B6+cJEsFKgWo/WxpNe6qxROU0xOG/acfSjSxIcnrLBqx0E6GpRwt9ykgNqrocQfOtOMsDYyU4vjTuSlSCsKw3sldWKdmXwyLeFHnTaufTCMRkWSjjnoyIU7URzOiKz6iTfxlulXVYyId74d8nzO9ksnRzYOJgwAwUlpktnVcPhIfqcGOvy3IVztCvgqsXnfnvEe0tjd3JoMplZOEyctbwvTxgyniraiNYQyeJ8zzZPMcSvGqlczCw6D3huOsyyk7SyFmZOD+cF1iV9Sv1Q5wGeY43ThMOkUWrWwzfZpngEWbZqrtY8pDM+k7whQyuOIsBOqYbotkT1tEmC1gYZWzPyw57OAP1UVMFUHRx3aEBpYZo1DKVcGjLtEprOLifwzD9zb/anHGJQ67lk8vvIOktvBXmiBbH9AntfEt1FVKi7p6FEiuMTRsZ2XVXKUxkx6l100YJ8wODSMD6TPlmqf+GxMWxdas810l9IV9KcNceDCK9YRK9VQW0dar4xYTyQMV6TAXtDXo9qvrRsFfpY9UZ1OUwXYQLaMXxu06QGTdCN9WudHSB4EnuD1YdvtVpTOlyxDLwZZYw01pjUxu/ftwMUVRUrs0XLap8Kn0bRXvfAbPJg3yclAHNI4a1OfgZhTxShw1LZ3Oa6MXqCpHjRwQi8VQRSndmvFy6PKPiDNrF0gPVOd//Zc8w0jEWHxd3W4EcWePn4SQHahBVm7fv94ZorKXXAmrrBUFL3fdgWqbZmB837uvKES7LMas9EaVu9l0DChyBsdy78nSPXMPR0rX30wd+7ATJQktXQTVMqHaoDqN3IML+v+cCanR0DYYya/HgvaJ+qLqSwC8ej5BajHfca6UT/v2TQANLUbB/Gm969yfLzrLYmgQhXcmkHrodDdrtsEDerPiqDKJsIZa1X+CM1qUdiY+k2+/UVRAfO1TgN6Vvd6O2n0xFxV/7gFengEz8L2ZFCa/Go0PKqu2IWJRfNWp+Phe7IkdUUSwLfp9mZcVbitYO4Rfn9qA2yC1OClehpTPqs5QR8jvMpaeopfxvYQOpZwyJ/3H7pNmB8kZ/69xKeKFMwa9KV9CiK80XOLHZwu+DFLOsCAvCeacpMMqoxLaeGWgcs5uacvxfMUHXU5A5putt35OYofjuc8t0ycJSzYpB1UEhpfx0mRlTTcYf7S2Wvdr7WcHaDwj4d3S1X/mFaR2r0khuDD1sdWtU+tHwzD0GzA8aUjZc0u+kvwLMcAQEY/uAmgDEOHGFudeDyUAaIs7i+/LRTqB3glSZz9X+mzcWXZ+LhGvW995mT0BNVyeLuiop1jGQ5jAwK/3H7pNmB8k7QNQp1KiPqIQ0pTakvCCyDbT2NGOALVDfEadAoPqp/wlc5DpJIDcLMOBruOn+PLCCMi+dlna8/Q1kmHO17BI3xeU19LPTGTAqVJcM62iaGGr88Y5SlfhfeucupJKkOR/0tWRoKic1M58HhmoEwGdFjxniCgm5rJ220P79ouAy/mfMXuQNqrwYixLRrfPDFk+oc+mDCmINOFMkiW/EjyRqtulRlJAvLsTdSD/2rEf3mlJoNZRe9Djg1gRJHaOvYuyY407oeiPIqubZGr9vy1EkvExr+Tqxcxm5x2wdmTqMix/I9VXZD8tU9PImPNxmCYtLgHpPlXnTwye3Uq4IIGTdY+nC9KuVEjqcrizEt3DmneotiRZ9XTBfghauA/AryRzyAQ8IFdqGifZ1jGkXoaA3bINUvsxEgVIhSAuYlU7s3yLr+G4jZfjs78RU0MqgiblSAmCG0PFamzZhXzOyHEj61dHp6yc0X0AVvhqzqA5pt3i55ppa3dMOpm+aFpdlXDA6lCaVaFMvX04aszV8p0ROkgeWm1HPkqkmAcBpAJvUEiLdpdqjVANDvB+xRysyKF3ZAj9dXBAkTALVKHvamzl9HC0v8Majr/ZudZcudRQsiB5p5DQIYJBg5SHdYB9c5K9ZZX5UCS9jzBMA707Xkh3T95qgPiN3CEhl/aphWOu7g06+jHJxBHg/gIpLjpoywcXgYWeStQURZSTJFkIETEzG5WiKGdD31DCY7lUBBQhO5dRcI/CJAmtCiV/c2U0tCgXDj86VQ1wi0VsKyHZZIR1SgIii0K5v4AtTUeHHWnH+hetdF4xIvJAsXP/gJh+17mYhdslXeFqHDGFadWB3QTmWjgF/S7PXbb9xLSup1+yFlOJXMrhTqFC56y0W7kYBA1yBVvTSI8Bz41Or0xCY8HGWwmWNud8aQbw5VdrSR91vw5+BauYRlHKETDx0CuSl+sysz2EtAZtNfOU2cVud9TQGOVXoynotr/R5nkAWwGD6p5DPGUL/zubCkdhUMJgxdTSzZEE+FhwWuoKCCZnKqVn1M3HW6J/ZkxI4siO3EKTSiHohzqCoc3/5XeA63AKPkpmFhdryQO0phke3ZiaJk91rxXntV0ACsRg8sA5AwxUDL2HQvQy2UXUY+EGb/RkVQok8nqJp1rPCgfJmdnLzcyh01eie04VCtnqNM6930AzRzsXSbBQoZZS+qGZqr7P2RWig2DUk6tyAgJrbezbGRKHoYDMiIPXgFqPOkRd0GLOVYD0TQHznDt1wkzKdLWXfQIluYYsi+owzs3s7LZs0DFSrjh3sEiP6fv54Rz7kjdOj+pXQhI86ZnVCKya3z2X52A68rS7KXKUqv83pZr7cU5gBX3XxbvoofERuPGDTz4ynyB5kVqjMzRnXzzCGNdeaX2mjO2GOc9MOh85woXTa0GOkW1T+XA21moQccn5TpnA8wBzMfE+L4gsGlDS+RXqUjHZCL632typ0c2/Bjswyya0YpRy79FIZViTNxX2cZx1+jD1jFwz+/TmxOJ0XFB7axXIa+Bu+a05+f4cA4/JfKgKWFFDxvBNsAQQPQCnUbSwxEDhfa97COfPdFVg74Tc7OA3bLVaxl9fFQRRGZML5GyjkMl/22fPb7xk9dG0Ewo4zMhGtjKpSpcIkN9TeaRMDlE2+UTo6XScVjzBLQhM+W8L4eR9QlWusNUub073obMMKs4GK9BVLcKgxFqG/1XzWi/+RZq/o/Ny0/BguhraFAgJ1XkkLQeG0Pl14xBH6bW5LrkARcODWF5r2J+kW8YoxcqbRkQhk1JIel53IkxD+DW4az4ZhMraKqHfGCUPKRPauDf/ytd2ybhZJ0p1oJPZdxU6Xk7QGYmXmaaLiMB/xI6Oe9TKk6AXSGwsli5+f/aRuDHfQXtAX/cHySGi/i3HSSQ8+nZU6KL3s3xuZRcr4O8ASNHAfIek/LdX5DFMOlk/VuqHzIbD0q1HYvSiv2lvnH8+BXUOYyCZJShXKfkj7zOXNyobXJFC+FolI32JqSFSm8OuuN6V5RoJBKQU5bnbFQQh3vjI6Cs833Fq5NeyxIGiaI0GEkP+0Vvw2URwMAnKGIJAzLagmZknx1CvYWye6CwnmXcPlEUMKVo+QIMPdhWvxyjdZXyD/omyKPnQ7seDAbkAWF5v+RGuglwMceUNz+ExYF/B+FD2XajvqzkzmDKWAjler4VCrqvq6U80fTvdqMiniaqzaKFOnUbJ2spwmHqr6Lulwv+luio8v+1+9PhFu/Q3yxnUUiA8FK4Yf2a3UPOeAGqAB85W4kuGek1i79SezHa3el/2eWwrL8WAfzEkjR694tPj7VO8SUcTkcn/bVrk70lhtat969EiWv5r13/zWooIkX1ttuZvhWq+T5KHVSPErpjOZWGkNhhXcsOMunOZDSPyXCb3lC1cVo2Qt77HlGeXJALjF61q5iZ2G2a6GtoucEWOeRCUAj+N+VSLubSR/XW7sN0pvEyAgDaNcRhpus+8F9D+MaKZePZWm8B98zBiwCZrQU+Gdoli0RBTnkrFdIf134KM7RUlbUkdydb1rULLhmjOASknOZDgvQVmEdXv+7ER5JrwBJugKFnFTYDEIJ8MNrkX2WAzx4syraO+X2fDs3hMI5nm8blMFD+uIMMP0AlNVkbU+jX7hgDlQ73fQDNIoAcvZfRCNYJ13iJenSWbznn7JdsCVZOvby8RtpzLUDIOnknKcK9MbcXOFgirbp8QS6984HxKduMkvIYdUeNB+02ydgPYL56aWuQlbb8UaJknW6TAfJUqTKVtoCIoayjZsuZURw6DjonWVMtxTVOP74JQ4gpbUdVoJIdgsjKAWiVxZvRrGOGrf7NbIARdg0B3nVduCbUQhXnsCvlCRWK/tbX6eAv9OagCUuDArlH5nBH6bP8nr3RCUwVSWmwHEqIGQE1VfD2RvRXdcZiLgf8orztMr+gGhhdStfFJiNMin1hQlyhbMfbuu/0dLyTvRt8u38C5zxKhEbuVrv9G3Gsrjn6PR7yySG0V0wnMpQ/+9sfs8qnCsPJrohQkBWd4kL81AlxEDV1ZCx6ytY6HM8Fo+2db/LOQ28FgGb3odIOXP2kUnau4QhVO20gqtm4O2f7LcTaLF1QJftMn3IMQs4y/NmoIKhDrDximtrArKGVkOZ9hu7gD4TIZ6UBj+ojXiGUPNW1AmMdzm6VKQl/zdg1fI+AYD0rmgJGBsXIjKRheD+Zy3l5A8jPI8w6vdu/JeZlU6eniNJiJ7X/bfbhCyXZQeFWQZEotsWhyd6/5wQAfk1805RidFqTJ9H4DqCAZ8yCoqdUpdzBWFlWQjTtFAb8y1MMW+z2A6q3iVxdRm8dTzurjPPa8LAxgzA97Koyzn/ErXfYt00BGz7YW0hmKeLknUN2pLCiLw96mGT+sy0SArbzznzwDEySHpnTJXyMsHCnEv6xfmJnQ/nZTgYd/TefPOdL4Mh017jM3Vhap9Q3sgn8yWpu0jjxatog1vy5AjxhawfY0+fVIoig8sXAs9yCCp/L8HBRtTtsFTdcuLVpyQC/xfO4NLqtRFyH9eN50zK9FXqqnMINWl1uLzZqLQZc4DFbz715EQn4/UwdNghFvde1XcSg2aPKTB31nym1KF4T/Vu7fl317eH0O+/N57HslU8eMn5w8hmRz6UpyIP1L2o8ZBUrTlzINISJDzP4kjpVrN/2avSHrnin+Y5N1A4HPsqrUerIrxit5eM/ltGbYcEID6wk5KIL56k/IaLBOTe9Qdprh3Gof/cTal4ATUmb1nN8fsCBOSU1lM5ZAtgqHBsTnjSpJyfeaC57vncwuoLXnrizt8WobBKXs4aCbXEpOOa4nmzRi4ts2KaNPf5WnyRxYf01KqLlUO7g2p+qrb8uxpLlCmV0ie2Hv8qr63HThdaQEInqHjn59DInBqMyG0N1Jvi07xxXNkTIbgsHL1csU5yjF6ZqNYyZKw+uamo3Fq05IA0Pn8ldb9lPsFzQVnj3f6faHEc9yWnnwwUHgSyX/lrnmEuQ8xxr998pBEjeyL/xKzqLaohRZHOGV6IfMZTVtsIPYABx/8SqsBY0Ec4cVfEaQPgzzh9MToEO328Xzk40Cdp1kZR1/DhnTscO+R7duuee4y6l6ArEgEn/PEcAu6VaQk+9KYjhtvPj98LD2szSIiGpvEuLAq0i+iXPnG0xFG7NiENJ+JG6MqRvtJ1TgBng8kDUcic78X5CmRez75pmFHGzu0YKy3R8CJamTmGWeDNyc78UCXQoTs3w1weCKOZNg3T5oTqxLmN2TFEQoXoo8Fk2aXlljHDn64Ya+sC8v7zKg/0mxY/waZQzsVhVTHNgmDUknZCe/kGA281hrItXuWALigTOKCQpUg8L7U+zG93i7pepvCqtDX2qkrUBb90PZEBIDTL/uWceY2UXDVbElIS72zUYtyoEnhFYvvDgDFcU7zH/NvbZ4ixS2nk5ieHrHSkBuoVxLX5Ic/uSGy8oPTRXpIqLxAAR9ygSsOWSViP7XaRUiFHb2eS4QEb7nK38tk7WZJgo6ge5zyp+qxli8mBef/3ZCyt4OafLGY4+ZMjr8MVnqsAGw+H6k/xTt9m9UzHtPpJ9XldMs1oyCpCq+EwgdRsd6Wjuh+2I6+TFqJQvHH283GljJ7epp05M5QAmLjAUF4VGPtr+j2LJ5p7F+cHsISuen2PzW2oPe5r4LBIFNVBYg9Af9vVFAmcUEhSpDaLGwaKWQg0uW8bhUKfhfItuNjbKt639kcZnzKPaiWzQdV2EU3X7T7jjzsD6BjEoE4UaZBrNK1/XGipKYMOYPy7vMsfStdoP1E5uSEUA19g7Gw6FHYGCWsDp/eoznG9VMy5AQVmD6SSgk2PqarDkCA5QF7Pkk6/a4qDSJ3yZvN7nKBX7g1iMRwKcylz/wjr97kTRvdccTIDvaZ47GP+Agy4UvoAf4UI4DjPvw2ZhT1WsZgXHnMUO+yw+Hqgd8wDx2Mf8BBloudsIfnqokIFnW9ITJIjYMlMX8RGHJTG7Ry3uTb2YfSfNsa4qmWFEpnDAdJFNCBY9+lrTjj6TtPNB4chm6nq03I5l9aj3WHls9HBQh4hiL0dZAo78TbH1CD5QL3wB8xEHif/Qw3kG33Cf/NKhABayDqHVpC9v1Lz1vDhzWtSIuq/ytnDDOaV6WLklc0+gqQrJi+/Pc1NNG8n6RVaXzqohxXzFt6GdpC1XpMVyP1LBHysAwCdKGc1KWZ1QQWhdwutqD9rINJU1IQoofhg6pP+Kd3ncv37tiYTTrmD9uWFqEqnqGeLvDqRB6s6cnI8otkUDIrhb45Z0Hdka2toU6u2r0le4y3+hCCokQ/BMkVm8R9gETpH5Mnwv5PEAZh8Ul9HoOanhceat1GA+cW6eA/DVvGsEGIMz8XWfZiToUC+MtfvtTMNwGveDM1dDHqymyExpKw+6/Zo+2a9iFakw5mJy4jsWuWebgZFuc35qBjWehY2k7c4tI1m5tFvcXB5+Bz3d7yC9vFAtem0zQ0vxufHjW9AgMsj3zypWuMB0Y5QF4GE7D1h2Vfv1Jeib17mreOHlL9oov60mJAnI8x5oZoYUnBbK1FPfgDzsbnvPfTRRZFBURH1FFoM5y6xk10HKIgvtLAc7fWFJs/4XzqvE0b6IdkWG/ADbMM9SbyBbm6PCx/PxcaneSFdHwcHuW5JCeHDQCvHu3KXV7ZDEliw2QIYWMKwpeKv0HoGL9Sfwn1gwfRWtjBEOjGO1GrdYMflkvQAD4xiVOcPwvlxVfUeVxwQWHyV1bccQ+sNSZVZxkfZZmiRh9AxOPsUe/Aojo5ceXN30qpcbQ7Ug8m9eS7n6Tmzu+Pn6NOr/KgVgLKmXCgHIpq3mDdOBx9hp+i/PCMINE3UDsapoAPYdcrEITXuHppoyG9M6P36EWePJcSHYNpd0JTdYdcF1Buxu4zFWwUM59mMSqXTl+xeIvb1Itnh5nDMWoUHp05QhhfHMixty3am5MgPQlfwpc0Uk11eavgtbcxmqsbMZ0OKXUVL4Wfu2kqAouxrEN7VFU57tFMlbenkGBOIJEO2hnW4Fj1Wiz7vMu6DTLhsrYhUtZemcZEebmsKqvHYFJCtGkMH5vj1DOk9ibEfhLMGz9Te0gFYvcCy36McK9uQDM1U7vioMOX6lpTu6R7AUghOJvc5/1NwLdkbWkzTrt2ZzwfMQ3/rd9XG04xcOdWJK7V0mtbBUTZeYtMR6mzEKNIfAooUh9qOKFFlgbuh9sGRXmp787XH8UbYrFVekFVGBrI8h6lxYP6vtzcjAG6rljEA1qljIAhKLGTPS+WZbAxjpfOqiHFfH0fpL/8euICtZf8j6a2kzVhwrnjILi6Zo+9w+ZcIrWIDBcOaNULfGa3xed8TapSgmsoDbJw6kM9sg31Y9cs7uEo6Hd29QLQZFW0hhQfabST5g61tef+fFseqRun90zkouAyoQnkqv0CsOylz5MRDoaHUg+Bn9WQp37Ku4WI+a3cAbagJdbrb8Qys9aT5TFQku0JKECC+IGX5AsYen1nuz0hDC+PWHSk8JsSFHwiJC6AENGQQTI9a8bMZKNVKzMLjubPxVvo/mS45fvHGvxAh5tGckZpf507Hm1chtT7DCIg4t++HLeZCjGIrswQ91ouRWNO6ZmHU8H5xiDSLoXFQ/w3gHdxV5kEsK/v5KvETB4ERh5a2OpWHIzsoqJCm5E1794leYZptPoHSokSJzrfDO/l97mHquAiqSBfsG8zO/RWNYqffDUvxV7P65VvPIBWMxh0N7INnWlbpwLEV1fXqFOwQ5hS0sPPNggtR/D4a5s1agUF2jcTgkYhZ9hiukaZOZ7XH8SSv2eXZOj4dJhgvuaB7QNSl8agw/GtYhPch+pRUzIEjySdNrcDNt+O05Y68KbNICEYc5wIQ4AV98DAiWA5xNRju7B2tU9dFgMczgKncNHR0tDHv6vvIYMrOXczwviMXJGRR6xAx0+G3vm9gO5TGPJDLdvR6F6hZ3euOG7UPdmydWyVQGpXCL7Unyyu8JxLdmQWTzz4+0OXdv3mo+LG7DbYpfNyD8O8ftUC/aV/vMol3pBTPPQ0uLapm11HGggnNA2cmU+1mh0RwhY9/IDvLF+jLEF1DPF3h4kG8eBl+RBzZBmIoL8qrqP+fuVEHiB4Vlnk+V2bHhTs7H8p2jrMwST1rw7m5tNpDUkuGpYgjx1bvHCmmbGt7CABle0LwzTmO3Ur5LkjbG7yow/RwBwapmPQwOFeFdK8rlFM9Bt3h19QZqTlbpg0fguTwZoMjYLQHHdKX4o0nSXZURb/z3VZ0yMFcyAj4fVaGj0prwlmzFg3mZ36L8MUb2bnC7+DWjnhVaLPu8yAzIVjVXiOMKbgALE91Mk8duTk1rXFgkvaEOJaDLbm+tlv979GJzDTtr97FkCWXLluwTs1YsHViLERXaF4fvqrKvuYLH5duLg4in5aiA7t0J/FVjirfQhj2TjhQ5iTDPWqenj4V9kgmPWe+l9YZWMO76+KvK427WkHAqOtym0Tf+1AoSwi1HiLEBguHNIJ85b+FVCVHUI57IfPyuQ9eoOun8kdqxNZxiBdPPAZGjupfJn9SS8+BKw6oC2Ar0k5LEY/Q8h2IcV8fR+kpBJdfDsoy97umrYQ3mzQr9Y7i5cQlRrZ56IIED1iL93+Jqb2eFRFNt8vCMN8DOI5G3035M7WyPzlXJTxEQP+VF1K8F7IryZappj/il9p5WYxWVNwqjOD3ukgdvG3scsrfg2He1DekjCATCYuZzEg5sXj0nYQo5gjl3W19kjdnMtMHRhQvwNVA4yTjudltMgAqfaYNuYw7OY/lBEdq++C4V2w8VclCVR6I9K9M8zl01bdSOxQNsSTvDn+E88UWGEHNsfnY6aoDdF48AdcONX0/gWvgtK+nO7lmioSvRhpCp/QmXWCaq/EFpMcH+IPoeZqwFXhmLrOa1rxuJQYBMuwGSiw7slRptR34JvNnNmblumAotMRQ87ZHJQIGLDiyFlarjWr28wNvfUDk3rRhRX+xx4JzTvStBsSwggLfgomznXn6pGcBwk7PGlOsesWCn1x7aNdehLZMNif/8g6wAjACXEzRu9tvd5ApjFObLk2aJUwDeAS3GdzRcPjlZplSWAVGWo4Z2V3GBAh1946RucKBdTBvsFJSskIW8fjvzL1Ak8xX8bn5G3zYM0BlMe+/X1lBoBqFYWhHI+8QOuAcm9Mf2AZ8OtccKpb2ya+SE591JUeZpP9QHSyfW3D/O1frbenRwcnU9HziR8sDQ0q30xEWluMdqC0n4IygHTL0TG2EH7mdutsiv5ipAA8H/L6QFqs2votzkUUVQtvzel4RrYJpf62+Y+558YaEMtG2XF4vLjRkhY8YYkScF331tU4+MDppZVdIFbbtBnUYkrmIW8jrwr2Ng096dw0s++VoqCawr45Pj0RmpPWnmo/dObDDWiV3OHbu07LgtXNFrqJS2QG1ArKepEl7Q564Zhb86sqK9DPJ8ux9Je7cie+9nX4JWyFeWWNrJei+KuDEhJ9WBgd0i++ATkMToa55ypNwDIvCO6/A9GO59/pteP4s3L4OHosXEzHfa5ctUvd8boevDXQgc0IwCiwAvJKiT9BY7wr8+Q1eI22Rjf6N4RrMDwEifFtE2DUYDZPubwEh3gAgt14lAIUAp3BRwlN8yWM+h+IbvmOQ/RMNNMSlfltbihtHtEiiQZzLfEbb1gn6+Bj7QOXJsluXqAi9G06CH6OcRJIe/XPCp7YD9XWnO7gAYRl6J/Fm7wvn8O5aRXIB/RvQFk3BG7u4ccKOvv5fWoZcuElKGEFetgybSx8yQHv6lMyl2TAvJdRQgdkD+AjyfORimJ24bBuiKnoPHpEPx2sPVYs7dxqq41UCVioGh1R9uDsaoHP41B89FOoStroHhz+FCDtvRCe2xi7o0A1FkpGJ2UErlZhF2zMdnXI6/ZoR6w6pZRLkjQRGj6C5r3yWh2+WAHQ5ANqnOHh50NqcD5qtk6Gp72l0Z7zCeBaFP2SriWVdqO7xxSIdcMA+/6nCeVCRtUVB710qICj1Y9xMl3cTRttFvrXSH77y0kiySHsNUtwIsmw0RHj8FXLlVpH77h78CH6RPWk2x3If0uTls6ku66RokGmAgQEXXTocOHyTmkLbQumeuK9aOxSJmRLzUL4l8YS1dnUs6rU9v1TJzBAnT6VdPzTqIRL30J5pw3ZElM9X66B1kJiKxCIzWhxlla4MBQ85y453ztdLQlWnMSzYakjSjqDtfElwHH4SWiMAuN6xlvseR/TBH5nZ0jbvNxLMFTUNOsgM/C4AjJVdoB3J2nbvWQX6NiAMHAwWUoisK8UpiXpgf1U9ZnAAQyJG0DTP88cFABCWYjAhx1gRyIil7HzSWYg0dednrxJzQPtF04I4gkVRnKmUXRLTbMsB3GPzo1jAXPiR+16poThfq7z8AXT/PqNkLss3oJEQ7fumI2wTDnd1z+rZqClnmepNbSTJ85QWJ/hIlTsa/4s57jhFTTBBPFlmIL1IHxbHKiK9iq3DtgIM/WQ7GBzghIUXQML9OyauhXVQhCsJnmrqk+Vo8L90UAc48lPjDpr3dzhSUDgU2q0UCN/4JtGWQdCJkbelXepd9wiL3UirfhRx8a62AuTS6aihrqlFvdHETugc+z4UpLBOayWRJVXRlmA+iMpRzD36r3SzbzmCValLB3SYs75r0u4jiMGV5BwKW3WVrREVHQpJpPbmSz5qZvDv8G/aBJ37ZfJDBprJaMv3quacmL6fofcTJktwRaORVOcv9+IRffbTwy+YB0C6Was6n/3NWG5JtZPlJbhZ9XXHj/tDAIQYcGvD+FVwRjC4/BPlyBSmgsvD1gitIFkRbiT5ioNcy4Alzd7z/5lpK6o9/ZdGjjbtcE6+02tpThPfoF/X1bQZBbQlK6fkp4BUlQHd0u3nEDne5mAv63wYNv6guwgcdJCpB2XMNGV3D0hoZlg7DzrVE2RXHQwW7t/v+Qkl338idBh1hBSTAcE31+SamzM+kvl4Fhdi/JKnizcFVgRZBWr9AIk7dqVYPJBm0BeNwisUNnfSoibXWntthnkwffPFbR0Sh7hUGjh2PqaS8NzqaMrybcT8/JRJzqOJiE42tKoHkLHCqRUE+3+SCx46xonjvoiQaMAEe7nspgqaXeIwoP7RHDWFWzwp1zssIhXxuMUiN6ej31v7KDT62Co/2e4Z4E7J0oJmnPM0ZCokuaf8oVZS+V92MclJCC07nkQiz3cdcMlMdx74idSYKEfMOUtrhM+7qiD6bKv/FvsWc1rsa06ObM7T7hsJtsYF16E2vOsFpXmaFTL6UB/Q3qRbor6ICp2N0wdPylLHlzRl0MQNEUnF1hIAtFcR4dScJ5CpRI2uBs+BWE6jRMfwm4A4igYyIqvMAWYg/9+jOu8+TJhU2Il1xdcXS9LnKdmLcG9Z5aQYeCLxH5sMCt4u8iohLQqcYc6D9GnzdyXaxsUwwSEQDIflPj50u07paukt7hOKMDQ9VJHvWBa7AR3o640zb/WB/iNcL/k4nqEUThR3vCGFK6TO8eK7lHzjZUbihpwv00EZlInj+SO4JWPulopkrwY+FrNDxHTXPaq/QkxRPz/kKGnLj7EEkY9ajubjQpoLKSQrWkxwp3/sdWnbA/5ThZEzdnfufnzoRRcNLP6oLQRFO66o5nE3gWz0xjh/YmOMxGFdJMlhYuQOjq//9X9GLRl0S96otsO5kzwWG2Z8kdZFNLBle41YQFCv0l9s7ZAyCRGGxxcbWJE+DuM9f/i5rHIMHQDX6c6+t6qjQMXvJtRC2ALtfxIR0yAjXv4i/KM8FVU8uLXU9chHUubA/uRWqI3dtFkKHTNVnvKTezXZpp/ontinSs0dwC7agk4ij4U+VRgjmzrBRIoOprv/SNdQZyBFQFInuvYYL/sxo4AGq1tyB8SlTQE6HgLMSx/BKgS7qNlZ0XL6AIsca5H1mJ2xNHlIO9+VMHYIdw9kHl01aT3KidF5ZAVTUa8NmJiwZcROxFfFWYhGG9qO/zT0rxQXTFcoBlSM4pP0XhWhvBFHvpfgtmEnHBRUkyZTVwbMueZpSuliNeozoQMvsadil0c99iHe/4KUwgroejWKn99OYoHuraKSeaH8t2VV0ih1q2v27e062n/Y/lBqetniLxB3LY/zgg11fkhXxPCnNoJiXo4CRlgcZ7aNTOJYHZY+mwHng8L9rEm1vFMbVH5IQBoQEl6ckEW3QhkEnPCZBT1dUiGx1USaSbv12r7Ol+FJu9730C5N0FpMKbHmSlqLZrbGRcEMkVQDr1mrhKx3zePqLLkmjcGM0vdHjTk8KWO27FstoPzn4+IXXJ1bomz7KSaCKQ4ZQ3NSinIl7DoAKL82J0O9y3E/jPTqZZ5iJBMJl6zHiT+FmZSUxqMKRyKMw5Buq5AyLW2piQq0ug1vOTRzQtq0LksdRaWA/+pD/e7OUu2gULOKU3vKVJN9jxkKYCO0dRvcjEv9dnqmG1M9DL5TUElLaehXRWazXIgz5+EjnupOkO25PudlzZEGXrS9pd5eblOFkX6VE0tIFON4FgrSGnaZXP+2+Xv42UvplHwd8vLykE3Ug2Hfe2XpfWCKGttQ59yqVMDsiVOLJ19IYZyImYET6Nmllh4bXvjYOZ4QrJxYOS1+apQrqbz1ngb4r+OEOuJl/DUqJ/3ISCbg7GpKTIvDcBDkR7dT0PjMnLpoJqIF9lhHaYY2JRf3dr2n3CjVPowjXLF4PFHWw6a3QOd6uLCPPRhDoxySWztxkQm0tKNCCCWM9k+PwUg0guYQu0BY0R5jndRZ2ILcIA+f0zrOZomWfr8kWcstPDp2eX7xx5Hq9EFZe80fiQdnrBsy0v8ELLk7gyWBBw1v5uYQDXL4gm3zX8sgE67ojpGEKeg4RwToKC/aR6BGu5bXWcmvz+OEpBknP40Nz1ePYtd6p2HTFXgT14DAgZ0Td6tB7eAP0JyPY3sCAv5kuNEwUsEM3g6dWORs16JggJ064xBoHzBbPMOdY7FzZwMW0YIr0T6HPEg5jtUN7onsKY7/4jndYXTzh3X8o8UU8cKqore8EDVGK+5W3lMAVlZWxiNuwX1Y34izWcCrMe5lsKFxRwoG3N8IHV/Y7oQBgTOqWPUDIaED9TwtWafe4WjTuoT6mlfHRzBmMOhvZR432Gk8UNL5hD1QUFZmdoxnTcA5aBUn6L0weMgIaNPSLQOBABa1SMNJxU8shKBcxAPNzyOaEZIDiPFwijXtX62c1/76yg0RDqWhOqJN8cDCMY2eCEH4e8FJEKGc461P/nEQb8JAzqqEUIUS4hqDKogXN4okno7Ihl4Rb+uFdhqk+eNg+lhaUK9FEeCEjXgTewffhq/22+ab5LeoNIoPysbcZJbt6XvUws1QJLtLWY3GsnGPdtFg0TwWjNWhl4rJJ2jHUJj4baG5+ek/vOf+4xI3c/hM5SFKZu2afV2p8P5H8/MjgJGV/yPWbBxbcvq1/fmHdtc3FhaAbtUoeRBMMsULpaBEM3lUc/vaIJGWkgPzshlx/W/wsmJTUxmB+Ht18GZds9B7CCTKMeLPl9oZPDlUYxhYbhDg+Or6sE3tPidkmokzJmYBTHgXx6Dfw9fk4rI1/k2f+dS4ZElAIWOwah2sejziC7wQz37j514YHtTnR51FNvLXr/dfq7XW9JeRbw6lFhdPHa5Vy2dtb5yB3T1t6xJ+7Xj1BZ9eWZQ9R1EWZcyiUPFY9UhPzvqRr9zBLbo7c/LjjYxVOP+DkEP9ldnLVbaVkqIqg+04gWobYrLZl07qZQp51etduWNAteGKB2twIG6o2B6imksS+nn5sx/Taek/NV5j9J1IH7zjtw572ThDYS8tGzy8mniKjGOlFB2zWccfMRJcZ/aXOOQDRGgoLnZfmvZRK21PEPNYG7CMTAua7IAsZZhi22CQpp494bW65wn4SDrXtOrl46uJen0BnXAtZfkQ9uO+80fiQdnrBsy0v7x7umrYQ5H120ke6epbQsTF6XMIBrl8bRSO4qECYPMLPFwL9PUmnbbphK63XbpiX4yO4uaUK5/ddYjeRzhbxahKp6eQiWX0bU4CwiIP+DBmFqRKLfoTkvW2fuMoEV5jkk/xZe5RGWCPT1coqni4YB75vgIOM7T4O/oJHcqbHiyEDUnTcU7uogrMEoi6StbeWK3GH5shtNotNAz4B1i+qavqOdwV8lZboPMGTc40f8jhCD/8kkpMwJ2aD5Xs53DZrid19yU3VpnZ8W9cFaNixHszpyt5ZEZ6P1cb9Wd5sjQtqqtSkRhNTuDo9TJJIbbDzxIOY95AJ3wN46OYMxh0N7Q+bxoIOhK32nMK2sm1vNIRgopahTznGSxjW1Yr7lbedM7pwIALWqMjjSlTHt8yS9t7+rrB2/lNDBFNp5AoRjnDvicKwImpjxTH9KD7Z4mlKnQjptHgpIhQznHWp/sTeXlIJupBsO+9svS+r4PWs5yMfmdtsEpMVnpzsEO7r9X3tsUwyGt++saOOzqUWLaVBTfNK5mE2cljR7blD4UGiRaz1472HpyBps5wuQhEbpoZK5ll+obRKvAId0KcftDGOzoBMz3lZOUO0JS47cqcav6suahJwudow+nQsSid5FzaK2qhsAwKASG2biQJR/loa/4/Hc8RGwwppa10AG4i1REwnDPapWKrhroenTjhp3m1EL8uVP4BjMLlWQiwhA7tjjeX4kKARKkT18hB7eWhcHqF8lVqd28bA6rQvfGtfRoFccIQ9xN7o/Cda4ZFbtZhOA88+TZ2sjmjzgSlujtItD518jSHBCZ2s3G8PL0S2rA8f+bX2xXEL3Ll/oJmO4VT/9CY4r5/xZMoa9a5+bm3Tg961vWNO0MnrBM783oPnNouECTPKpcaglthqu8caHZgjyIGYvJMg8dupkUl2ablYqpDVoEv+GwINw3lBkbd1GiGsLvCE9dYUyvl6kzDdrog2SPCuuTuS6klHPi/T5Kd3mEH4GEDpGLlnmrLayN8Bfotr1tsxbD0X62a8Ad/I1aR0p3gjV+klHbjOma1zs9jBg5U7lq+nAlXXWpv7R3ztItR4FP7BtcpHyLDnMI1ETgIQDBbKMfsvhs8nLyRhiFgGyWBKDcO3YEgMwcG2Zzoofl0Up2FwfCBwdhcYT4HXojF6aOJnXRsISowRdbMPxNRUD52NktMtmwRcpXPE+m7CFZt/8wWl+zfUy9YpoXrybJYwNt9D1nY+gaj2AGjiPZQQiu6Pf9htpLJ+JobzynRNbZ7sahb2/vPYLs0Dn7WG73i05huShaL63VFCMI9Avs+lrd2xbIh+FbYQ7ssdZCPiMUhs8S00rxdWSu2uvXU3t5hTZmO8wy4tFyiaURQZ1HMlqrH2eKoEa6cyUgn38ww0Sgn4OAdOElsqpy+5mbmO2a7vPbqykAJtl9Cxx3NkbJRfD/K73jQyrSFfoqtfZ9b4yu+UwjjTWTovvelNzXw2yTywdkJmwP4wI5DgR39j/t4oHYNAL6sJxioIbS9n7Z6wEW8uCsCTDE7EE0a8o+YvYAXr0OilTcj/JQ7itsTlHp67iYdxz/vCpRgopKoCTzrngOR6a9O8ApwQjoYMPD30yTbK04rKOnhvn7vpBrCVm53fb+gwCjryB1txScS2k1iJJL373xFFsdyL9XPsMrpNtlPVM8G7C9pwfnc4+8Er34xbKHo9itfZpOcBF4ZM/l4IdcznGsl8GzfWTisQfUlpDbKn32nHz0G7xLQo4AvFm4rraCsdjel2kzutygEna2TqRAkjxoXJRdJV6I4f3ft1qoXC82z+Z4oTW7IVPPUBPES4zMWM7MaT+DSrZtCPxH8V0eHXND6774K3XdQMfFBnR9mFfBJBvESjsIdKBpiKwETofDzR2Xjy6mIRvN+sQWN75BOvXeKEHFWFxsKPVQJfGPKpnPeTP086fsbpcWre+JArzn2CO6i1jFnFhGljNyE6YM1Nk+GHkNMTB+DkHCBkInBnqeWyWYUKj9asbDQXD9nB1B3QPFcsFZiQlzFNg1OHRS/Dgz27UQEIsSUqXBvLyVTekX7fmHE5n7Jt55cExigzxHwOrftQ+c3dcr+ZtURr2un65VSJR7fwP9vF2ET4IJSFK0t2U7+oeAoZpMdg2wK0Z6O4O6J/ojfAreqXQ7XA3B9xd8+/XPwv9mPlE/XyP6B27+BvBN2kdCQBPesqQImTVmRsZH/oXYmLxhCsqYQFV7bmpMdE01IMj8oDuLXRhzyuG6udeZv0g0jIw0zkGDy8yB7c3WjsPlNhUACEmTcelgif1SM3PQDEbBwfE3fnD66JkGpKXyCJ3l7IgkRG5U2X7HKT1Op+JGfN6lYFhyo5ukc2Jun0/iCSYHde4YEJkcJHd9WXmMrlONaaLXMb6jC22yS5sIQRawnvBLa/oJWneCW8AC55y6J20UmyGjSmHGC0PzQCocD6/AAsiOSdMKbgFddOQypMk7pJqbuqjTWEagFLJEsugT6LgGWBzv4ve/AZ4jyzKwq+AAamLwi8qVUE3AnapcRy1E0BT/Um4MvE2TNU3vRnLm9ZZQgsKF1MCAfPo/RScDIFz6yfGYv4HzVQ5l4VpPGn5SJw2jUhpTQWrFH/m+liRueBz6TIasgsYsYImpOy9Z8KWzuQGY5zWbJKh8oAzOok7kL/6ySGrUX0mP3/DrZNESlX2pq8hX2ntTLJnoykSdWFAgm0kGpFVG5SmkYOd4W2Pg8+zaEGOnMBiwnM8RFx+yufSGznIywDwuehlNPSbvF+txZe8UHDnfg0dZ6r9h3Tk3NZyEVMgAyFV4hpZAEBiw+fG1ya2Tg+8SrD1mGrk5E28JqeZLOZA4DmP2MYeydpl8pNa0OcmWgimfv4yzN9AYDVllc7Ud8W+K1CyKIzvoQ22cOc95mrlWJ4g46UcqXCiipxVg7PeJ2XQX6W7NDPkx+k2c8ePV9vAC3/UQOGFaSfXJhctFuu/G4fGjiH3/R3a/o++idBIGFlKkapHLM1krxDVxoI5wf8IeLjgKNlQwVVw+SeTecYVvitdC9UEny+wDPCX0T40GUREws2dBMVWWHA4HMtQW6B0vngcTs2Qqo/7hLkB0BRbu4eZD4UWTW9kyVFLho2HlFQ8Ij5o7RzlpU56sTCS8EZU/2j8Kzx4yutTVDVrYadylobGvXogUYEldf5G6ltlWtynuT3rLoXyRzqTMI0Dk2KoHV4RyaYOM3GbHBi/TpLZ2zIDHlXTv+IyNWi0GJ2aQXmIQK6ljGy3CYtULO5Oj9KVPuEEvYPl7B2Pl/B83yvG9Pr4jNMpWhy7RNgYpSS4OD2l1TpdrolemZ8LbHaDeeP0cq+rFWTT8e16PEQ/9Oh4hJq5P2CTbPqQ6vWDmVUc5uWB7JAR/00Bvbjc49NEGTSBCIjofPWy16++/MsqSTQstw5+EUpsN8VdHSm2EZDlYVt29YPLXFert54bT6PpaErJapUV5yKuU3AACzNIuf5URBMNitlLM0I6YtnWzvVHJ5q2mu1PfL65CsYnixep2CsSqtjPiDmhpYE4JhTLnt7nVRrZp4vgvVpPXhViwhaHFrZ9oeHZTOZb8ZnmGSO6VnhyCI63FBuMzO/uKQyDTmkcGce2Uayh3mxw4L6CMSn04l0bcyKazkvtTzKgDMZ98m9KuF+W7bnUmVMa2uDFdPhBT2sRM+DvV9Y4/v84SAKZmewRmew7tH2FoQoyd2jeKSkANNFTMPP001u+hQnKRhOgSKskUef0tbrGu5OMx47iS+BZbyxZJMdT0eOXWD4YsRXv9SE/XI3AAVx3LIjx4AfhvKanHmex2qGgUahNG+gPer/5zxbvNxaC5uUKIagRQRS1qMhsetwAKa73MINELp8wH2vTqT4zCzw+cDBv/URR++LCZIhRz0zFI8QakO9idI7lfxcoh0kaQDH72lDG+P5OCAXl5OV7LZ72s2pdPlqjygvI5rbbsGXEGO4vI3DZnKIz4BFpL5xhDNf21bDk7sRt3LdwAd6gXkClxs83rJuQh1xxjdirs4cmoW1vm/CpL7IvUWHqFLfnGUO58NcE8epbJoGu+sld5EacH1mDGGHOAzqwhMwnk1Ed0ptaMXjYMvi/xTyLptYwsLfHIOe0eS+7wp8ZESXBaWq0dgtB3Lv298x3UtNsIdTNw8AmiUieGa6c4iuG5ZP9+l6Jbz0v4lvVQQPJ3K5sJx/+hIYYQl1VgFiOIXsIgjbXE7t39scIk1LARkPVEpEDaqXi1HeT5GtuK6kNSUnfqCJhdauAIhDusbIpyns1vjF58YD85ISdGc+xGiB7FuWk8stS4FnliE6KRY1xUI/OtXFt+D7l4O46UDPTOO2oyueIYZ9d9zG9bej9EdOgXKGVGeQkXDCHDjGiSNxzaqZoU/M9Qwl3MjAf6kxHSP4fwMZHZUrqyabrUP/a0/TSZKvoINzZ9enaIzD17PsRZJBMgI0Q3T0zwMLpgzYAoDX8k9rJet0O9lJpXaBve++m7w5cukdrpIzLRysl7T+YUNFUwAUI53UuLq4nUwlImZ8YsTt/jFHRkMwrxYMd6iuxzKAIdtjzLZNMb7xzB0L9TE875eNMXTUyQoYKVmDl/Nu7859sMsw+0JlV0A+rvUgjAv/u/rvHm+5TD9rFfZawDIhut8g4efYEkOQ2Ih0X3VEXl3MyxnlOS6a3aMXDInEszR0sM3Rh5cCYeS8rzIBjzmffU6vtTC/AjgFM4koAQiV1YvquFQJyltf6tRE/PX0vHYlcy9ieh48+C2ikFhZ8uaBYq5cdQp76mpBZiU7CNCZXvA5uQGy2mGtl5AvpFK0eB1/YWOAcTeY5ue6lOyadUrrz5IlPfehb7TLLfJWODMgLyvBR1ASZ7FKGo6ipwyZf69sWalfADPgdouXDNBOKizyJNnNjNJNozM4Q4Rz3/AfSvarcapRbOUDgHuF80pP8y9K/GPij5ikCRUHsVJ4JZnf7a0w3Q44e7OmK66YXPFl/XPVPh8qppbD/mdckLWrrSigtt2Z5DPgWGMN5kEIx1TMbm0xeCbT+qSV9NTixuZjIe1+gwbV9oIAtcDI010UZvIIiG9knHWeMOeM4z9yIUmqoGnCjtl54SjCaNr38ndmha/3hXAidot6/EMegSy4iFug9itwIw9ewyKf19BfBy3BYiZdIjjE+TeFEI6zzyCiLKUKNfpfm1mk32BrLHbJRbBl0iNDFGfkl5A8dFFonUDWYh55er5x6MD5siNScVZNecnGd1h69oBnBDwGSZwkFosbloCsRe4QZl9AG4r7syefmZSw2zNdTXqQI9xEa8VYWvar4NcjqBwfWNzKdMVEIuXRyEGpCfreIdQxSDUeF+0uuoXWATlIgEHvKMXEoXqycJow1mrIIsHkv7eBJuPVKq0dZutUiVY7+OhqgDEepgYbl0dv5mxZi3/+8dYYOImbenmSwqR5fi41LQ1v1rTtj7s4M9RI/laVZ+lBUyb1iB5hI097YYWqb3hh1s4IeaCZ1YsEp8lq2KoqrWlrHEBrosTCcT7ixbF2VdCOePVZR2BX+ZmubZE08moAtZ7JZ4I69wxUPlemzoolJzDq/zrRIPIo2ri1Fw5jLolKHf8m522ppfXW55mxTyAvT4v3krxI44n41fWP7tpnkyDxCTQf/+taYcqCZlk6fqvsxLdRHu6tFblEF2l4rYfcqY3SrpD83Myn6RDSDmz6swb9ppFEhsmtdPHdkcexU2WiN4WtSSgSj8HGxMmZRWYi5YlcmU2SWERUVZX8Et+Uld/eU+lebVBW6GPoIcW3SheCveVRsFk//9wNFNO9IxPbFVGGYzOqZTJzXZubGGz+oqt6QPbQuB/0mfytC+PiRgVn46Pz76JEWFAQdXmYNhRqpyMt7FJmYh0Lq7afk6yh3qckYsww6N4UBQnRUbPz5+qpmK6POs3CXd2d6yVm5MwKubCAM8P1+m2F6pDorjk4cSD2wHjAgCsL1unAknObSs92x3dFly0X3BPQJNqpNzrOYUtXdTI0vru9xr3POv77IAAAAAyS+PY/SesKrfYpZF95DFh/wS26zQP5TL21ddJZ65n4SqVI5tqC20RySh+a4+uIxmi7t9vmV8BAqJrneyVCfRICP5PDussMVZajeY1UxR5WlisjQBd+PqTO/3abYDfzConrHlB74tYeU0dQHXToc/D8CUxKExHeWlazOXrXGAiDqJSNOIyudRKySVj9GzuOOuZYt2V8SwuN/4OGN+drSlGduZqSCyJGPtmz/fgsz2xNegCKPe6rA9gDW/E9LANhHsCe35FFLI45xVV5IYQLxX8UBAiY4I43Tb6idba0GmuA0JJC9fZWjgJ39Cm9H9x2qmNkj9kq5/nsfkOyyxgw42chK7/MWc2KESwXoisw/33Tz2hhU5hv0y+eJraRhdxXTnqil1OQODZDOkZ/4hIQXbLoxlaZtX6+ijKoRNeJ155+u86uyaMQLNH6cmh5i27QNvZaeTK3qEwIpZzs+CvBA/Sa0hOOnkyZnIRs7Oc4gAi0MScH8fj2AU+8T35ebDbPo65li3ZXfh6PWnv/F8DBxorYoEcBMoQYmshWvTzNKx5+sDYiZrGxfPCHictSx8bLZInuaqKzo4vmgY3tEZofP0TxWg0I+DiQydhNl6RZmuVNbZtKarR1E4mdcDqTy2ljGvjqfJ1SwwmwJVGW2xeo41XFX7QvsGVA6Dog3dJoepij7+NjxBOycnJ+4MjDK7W+OgOHjb8r66DUFscbPLaO+qxra1SuHyIFJ48HGZIcJGRvq0g3GhUkQKAbwJEniRIk7IxjIBkMegM1H5FLZbB5dGwhKjBF2I7K0U0rXvXLECmMHsTS0tDPtm3F4e6rh+lyHEdFjUmQHnmw22zRuZG4k0W3SpPOUEPR3y6nMp8hbstrLaw1tMDx7buixEJ6Y79tFLnMlR6ZWhizzGo/Oc2jFsjNKIePzbba30XBAZvUpQFCa82dmSez8q7eeicZxdcnTpOO+Nm190xlcxEGw3TAF7+Db2iuIlx56Bg7m77SzIb+xA3eZmRkN2N90NT91J5LPsTqVfWI62/TC4C2OYGV2wCHrh0/Ib3J/bFLnT2oyk4BJIRb+V34SDGBcXYgMHa56364a5a++rW3tbblN4IsTQetA7YuuShYsFXwB8Z17IA4uwJ/3o1RJ5r00FSKOVHYFGc59ZdqwL9TBdYB4qInY+aihkZVK8HfV+x41oQ/K9DkCh05jw5WZZ8Zhjp5PiEQGlASphCl1hK+nnnpmDvv2oD9are847WqAXk7RNsAvKQFu+1qwmAq9hSLpy+715YgnNs6YrvdREh0yTKSGWV+OalRLtrxl/cHURLqLLIlAwAdKSq3/073FB2MmrVL4unpzjwPqi/d9T7kdvUhw6CdL1Lt2SbZ5tEo/p/g7U5g74grxfYbx5Pgt2SSfAd6h92qTb69K+dCsfrNKh4CZ74c0N3QJBoh0HeGnavyDltKHhAADLxcyjJLro+lQAwqY7VyIXVCHkOEmKJU1n5AvzgIDM3IljAOU0wTDDNmYXHmXSrnOFq6K6PCspHshW8DHnPYQSIS9Q6qR5UPVM9MmvRQe9BByMV+7TtiiQmsw83TT+5w9llt63EWTRwZ+2CscWAcZL27txgEEsV4e7lOkZxp1uUQs+TF71sSaFN1j+FkVUNXSIIiWs/NsyF/kaKdUTudy5Sv/fY8ti9Ut5xMqzfXCeAIDon8MEoVbFNATVha3N+8bqN/MvDjJgvslpMP37FPuEEG/3DJCIBboZ/PRjw/PlxExI8IYzmU1RnWH74TrBbxuVZqiMOdy37eQz/pYJ7q5sk6G7JG7uYb1NsCBY7FRzc3Wgltgu/rSvf6ZkYIT6NuyAERdeU9OeOzLV6dvjgAWNVcTWIPcgYPSYGwWo82f4d7alT8cLgdVJ8L+oLEA+YOsiwX+Wvkvdm5KLweTsBxBy/yLKuGhi+2pY2FG6HUG1EBHMieK/zXG7lcUN8QV+R/IA4WcTTxUwLeLcnIj43COUOZi1rsSrfEosHNQudgRdu0N8a29m1Em4S6cmpMi/6Dr05J1wX8ekflOmsIkZnL2auR9s1sn+lBnr3F5pEtuFOLcj3b+KY8SDFUfjqUmgE0PawYIIl+qSg+Ox+yN5xxmseY9mOYyP17fkx7bULlcBFo4l22z7jwZlJS2rDGcEGFsJuj6gSBTMZXJ1Jyi0A7nMSq6MqbCjRRYjc9mUNK3EeH2vPvna0/ncZnlJo3zI6OPZekXsuAUTVVSnbDxubx6xjMXmKsq2CfSUKDKw5wpBgeJHhN3YgAAUAlLTFuYEgv5lA8PyaNFb4VsezFPvzcYcmxPrIa06g+KPu3RQTNCJtO3cU5kw3uZwDLMqRj2avhFtaBMlxlDlpfPcpsIKw/48IS4a+fWt3D+Es7PbySpv9TYMbjp37dQZVPevTAqOddjOQYA2ZzplS4BYL/Cv8vO7BPxEarUeK1ikmZQNJPM4VqWLofDUKsbm63BArEeHZDXapJsbdh85bJn0dlUtY7v9ZFdZ7BUvAklDkqYFJlaijR8kPyykitClg9WPhwcolNfofn/rc1HGKuPhfFtWHWgNDLM6g0eXM8Q07dXw4P4cvHgw5J3EP1iiX+0CH9PD/EQtyVI0bQNWM1EmBFEmUJB5ytOEF/kNEXc8ESqewewxdnPxPIwYB8FoXuKBhpHWI3ea0s1xdE9I56n7GQ5v0XR9uXE8noBwi5UlpV7yOpGGITzENP3uGQPEgtAPA+XKWlPP9DcfqFdBTGcMmemlEF5uvPmGLO+ARCdmfb72ipAkJcX+jSXGKLPdWesU+CLDXMw8fk29YNIMFraeXoWBKELq7UKXu3uPz7eilGo+noBpkXcF5x1zcrk9A/pzKV6ySEEvrZ0C0HwnkdQyqBho8kRuqRuQqvRl25V2qa4Bh33MMarx9YN2OS6umJvm2pXfO6OyioDDt6+6wok2yXuSHW3swLPz1R5XCwQqo+2UsDWIubyyC/KyAyMmlkpcLY80FvDWUosZbsPBOLFdDJ+PqguXuh3uwnTBgx1dCJgIz3E/+Ap1zuQdL2ClCiDHwDx4pQfhyaFkczg+UxioQhJdVohhjJ3WFVhtDK96jRkZiJ9DQu0Ap0pHdbKGLZC82infX+pnQcr0SmpBpzx15O2/qqKB9BKcLNzeLuetKTL+mnUModrz2vm5jpz7vtThy/3onaPN3Nig0JFixnCgqrC1eTs0pCU8h2TI6KK77+qVSgMj0DiO1p9WbumoLNe04sPqUg8ngo0QDy62I3OUTpwexXZ7t7UnaWCEpwMDfm//TcAxCO9U/bzeiwBjXxLHZo7n3Jgkab+IgzKKIBVThEFYI8fnGWYUsvXuzvM0UtaHK/102S71vGkKNgkKEqozDwFAISyYHeNwfPMZWbkkPGQe3dehHgg5f/4SsYIH1DjwcenoZ4tFZIw6gm4YI7VALeYuOrm5AYROENcquBe0UnJlCi9qK/Ij0NXKyiW1ArpI4VZQokFal8/3ErU9nl3ur6QD1G3kAa6CG+LDD2HQ9+nWDRVrbRDzJe3X2TQyPnLenOlALOUqzaBy71aA3T2wZZcGzqh6W1UFIrWDvLqKk1t7BkiRMPBcsFpFFX2iu4g2HpymAnt2t/COICttXP0RtkA+g6MCXzUUPtI+gLHr/cc8pOMJKKNuFEvwJql40sQG4oXBD0miIvbrrxswj95q2BhB3WTOYMRHL0IKsfeJstqeOPKJWpnS2MNgA07v4ojWM78Q0lP4cHK/E45L/DJvkm0svSiRYgIayxsc+NjVZ++LejYW1s6+hclGKBmC6upyEQ9ByCXsEM1Oir/WqhPuKm50HzN5cqK4uLoPTz9QZgviow7Y33IR6g5hJx4OSRO6rqGMJJSkNUomad2ozHh9lFWZXpURa4IK3IBEjxNNfhbXTjISGAGO4AhrhLd7SWTrr6YKQJnGFZZp3b0qO1c+LYRs6SFcI1KpTXiNEP0m255GecKNv3gXEtdt4UhHGenfBCbD2ayw6dCPuX1LF8UQ2KSc+y8ycYzssu0LMZpRyD1vtHknq+Lf0sntxJ7dDNKRkXDvOq0gu0N+V59HnnZAT532TzwNDvMiDSLF63pnBaoYF+ia16U+jIR7AWPwnAcdRFZc2w75+pZdcrFCY48Od+tWotO73NF7ubG6Pi5/yjRn9M7rK19hnKhRH7u12HH5AzQ1uXnAEvP9VOLb6nOQ3VG7tclm/58oS96hww/QIOz4KcRePJfncdukI6ANPyTYADL+g8yQL8BxlGB/1LPSLbfokxpX7XDjd73EZzycQy3o7LuFOVzpG+321eeQ8O1JdvTPIVS8Xc2YRFWwfGro8RiHHe5JhXHaWDhPH2WyZHTLirbe/p+SnJxzIAwlJi4unYp8ppg5WW0gM2LhgwXiUv82czX9JJ/zTRXNrxIKqgue+wY1k13nVakfcUiAQYXqs4v6P2NaI2LZC+03QMggiIrT0jV3r6nU676l8/T0jyDH7nwTM6txiiP1Zijx0v/jnHSEZ4BkLkMEoR0AsO1fNC0Xihbf06wtRnLwi9HqbV+bMWspUA15Ss85mujTg6Ucm/Q7FhvLfRAgB1otxtsWUChDNvQsCG1T7DdSvqSnS5fyFxqgs3Pxy8x8Z7eBulmXlRiJviMZpTORoyqiJp0pHyvKDgXKBoG8p77ovRFX1TzOsJRg0AQkKXCMbYPSqtJd51apZUKeWWwqsh23tb9BeHEGuTW/cKOrkyCgRJL5B+CXsntCY9+VD5KMQyd0d1fBeUdU9uDZu8xmOZDaTjNylX5NoUzIt03JLZta5D2u4X/I4BmWgF4Xt2/kDKIhT8VGPUrE0ygSsJXDwC+raRc5Ek9GbN0FxZqHp0ugWmHatHiWqIf6ZUhfR9wvyPXL1iVYQP8DovRicWmAvEBtNcW1zIchzBXHvkBw2+FMn83tZ6XysOg+g/ZEfD0x5kFHPA2HWeoHpsXwdD53DmU+eisjBoZi8qDxsfwJIOi7E/1+ewNfJux0aHdYl/W3aK5n+qhAF0x9XXG9uGBwktlYHa5DaDwABoad7iwbg3dy1H9zUG6KXT33M9JEo/c5UOpt0kJT365PYZym8xbm+Dli/2xNzq8IxqkYLiVCDbftVdJMdtKNpftfJYGszeL7bpk+a0thfURRsH6YPyRHq12c/OlKvFj7325SJcdWtwlzpoceyTPOMYiMeJ5M4jz9R+r5FnbT5Yz7O1jcboe8oCnCjxGlJlA8C6djRFjixyZQPOPkVs5OC5oA8tKdp2o+DhgMGvktqNrXZ6qMyaBKwlcOxpBcm3JjJFiI6jpVxQHRY3Z8WHgqGOR0LOGWEjA51+GQsHg/CVYdYKsnINrmEMDMS7CLB5gzV3oLhZyGqUoiHg4QSGYg+k7UjrI5Ic6U8OvvPGNGuWDnP6vyz5OFZteeIyuKN/Is2ZKFlC4U8RJKMpNbhFSPbhgcJLD+Cs8y/ZoWl9PolfLBb+sJF26jA8YPgXZpSO8jQMMFWGQMDroHVmWPArbWLnLIS0VRIyX/V+xTupCPa9ri1xIvemEX3hRjL2Aw7LdH9knpsSmxrsAAfGQQ104omhW5GAVlrr6fJ9lYZe1BsdXZKfwTx0eiCEbMYMrxU2FH6DMfrOZe8akWh6dAPajPPnA07Q/spq9BcvVWqJESB1Z6V/7Fs9RLJVNnAGOppTvDJ6iyc2D/MPHv+FZuHhAHUPFFyF7zTCOV1xpwgx1i0hcg60g84bhzbaKT+HtyrurQvh4/VUhLg9mEhfDW6rzUVwQw5bPccjn6so+N6rCHMZafYuweGeQKintqb7aVz1UntnoOMvMlfFqmPAz0fefHJ8otZJGeD22++/m/ollgGdb+1EZ4hLCW/4KaboBW/NJAD/52FNBR7lK1qCji98LA1sk4AzgC5lxoO9mDhL2Zu1bG/mXgPWGUtXKMl4d7oyNl7KRLKFWVJSLsM5oB7OenNYjnXvrbCh4rl03jUNaeJ37gg+TMz+dcuN6+aeeymEGoCv47HNlHXfA0oClRmcXtlBcIQYYWZlBXD8yMERe6m0KJaVa0xqUduqoohkX4sf6YDj5pJyJz2ZN+K7A/4aYaD+7bO3GxOC1UIkhmE4pUzs9rD2E1gUUA7ue3wD1PW02eydMNKAIc/zV5FD6OVINMDFfjLJKAY9D9hHnrIRFugBK4dvGxOH4OJ3zO02bSQ9utx6BEp77dXpna6rpO3/4tLVwlpQqBHsQHf7zeCU/CgG3QlPd0wlFx5A9irHoNIdAW/aujXo5fy6Xadm87RPqltD4jugMwORU6aPSkqPrew9CigX1+UvNj1tD+Kp4b93Zahr7wlluhIF5GOetV5G3Ri6cs+cqPLyaszSoRYLf1hH728Yi+VwtbVQW0Hd1t1P+Zf1LBVmCg58OcBFcyvbxB4dTPcT9mh0EDu3AoYKMSuJ68yzQ+U9Mx1fYBXYiUMismlZvhu61TBLOn3IQgaodL+Hg/LmZ9m9nlynBP56pMhIQ37tCD6FpSZM3ySRm6O0icc/h0zyjuOMMD0sNrq3tEKH5XkWZX37qeW31Hpzza6qfwcYdd3KsAFEzzacwaUB8jELEuWaQS4QZVnRLsWIqS+Ya+Ka85EzfzyhX7vg4TaCGt46rLqvZt1n6XD7Luv+IM6ajr5gKgPWHgnH5+gfxRWCIAysBwYBEqDb/e46C0gkbI5K42jCmijdKgjfpzmbKRRdkHcGUiFQfxF/disaGExndv3m9evNUmzibt6NsYp5QeOD+ovPwyD0Y1LAC1ZW+HdlSzImqcH0V0JB4SVReja6AHjaesuPdArVHAGjYLBqO2KEgGlK1S0NWWLw50oMGo0HgBRPOAMh6d/EZz13WzTDRm2SqLchEtBC2nk7wDiBlqvrKm6dQF3zoSl4Y8E56BBlWbOJPUPsNSf18VDoDNG51Qc4c4rZVQIym0vA+P13yyXBI3UpZwO8Ads5WDbcdgEA1wGVyLSJbpfxGoy5W0zLOyoocF7TsRCmhRQqqNzxIs7ToXWdUKW132qg4eix5uvZKP3srIZ9UO2PisEnSiAwcsa9zvYz401GMRdpskHZH1JK3ZrFsNIhCxS6yPZq+WmxW3KnlM9IVPtHSvy/wlE9I7IgX56QWamTuAd8aUW1/xyL/Xi1QAAAAddQuGwiXMk3csyF/RyGJk91+n768dr/qFaVOlaKriIlOOocka5R1Inmy1TFY+3wad/7VWrEdrRaZylhAelo0fRt0PeBXoggzNlHs/sS0ajJC3O5ObgJHngY5YQIpqQxNTAhLlGyfD127M/mPh5xS0L6W6v/iKloOXUtJG0ftCjrF6xo0hQw7oSmRN6C7hjOnDqiQv/KnlJSYsat0vXmefaTRonU/mvsbZdzDTUtRXlwjPKhcm26xQJEJWq1MyqXOleWmc3MKYtS+jZ99UQW2Wdsio+2e/OrY1kUoJtpjNrLwxrh6zMuUKW0/u3FwMHiA1e0x0CU0VoQejGuesI4+Da+gnNpH4S4i6fRlHgn3k+IIwp7DQj9wto+qMkwIO8vKSKEqKfJnVPencileOqFUWvkpdFYAttQ3MkauYgIGClaMj3DKz4m3vqIsboZFQQ2HpVqOveTN8y4XWepGN04PQp26PJSWX48+y8NZvIrlQ8LSA9V1yL79Tgtkg7rXfNCECg+YvIqo5Jr8dTwyMwRdUzzzc08QFtzQslaA+b4bE31axxR0KcjDQz3M1ukWvfH4tS0nIiqX89r/uRlJ/0zOnx/MC+eKAKjTQ+59Kkrh1/WJLkcIO3WIvcFcm5ASsgHHqGhUddcbCgGSlgdd1S3yNelPwS7rQtHB3x5i9gHFGVCR260Q+LQMM+5xSlVtVeZg7hWzZq6yyw8e4gRrIVAnHxPsCh5Vk/BRVozOl9xYgqsGEe8GCa9ErPfd5+qYK9W9RcT4e8R6ST011ntNknEe+mP7fF3WyTvtGygvXfwMcuMX6T2BF3ifYUeln6VLSf5rmHJmsSa2ihleS8Lzr2cEJ+kuLkalD3c5JnoF90kQjAdYEfMPtuy0DpmfaTMUrMbmcZpr4qetia0bONdXwIWoKWkXuTgClnS1BRSCHdZdcytOYTTXii19kHsRXRTro1OYHmbqybqXJU4ZKtQWw5Zodt83fl4X9pfm62AbwNl+hSSYV145UNj2x/AeKBOzSoEfwy4LnmYmhKTmVWvR5W9ojeU5AZtecasK6x3169dVQjMCLjzE2hM+++pjrI5120zorRWLBRzNGN8Zs66lPdWcgPSc+uRJRUpkGd+RL9MsIvjyt1jiw2mfJx6GOyc9c3eZ5KUKvim3+TMZQ5XUzVTcfL6UgKkAlqXN8xIrdQ5RYbLTxCXQwj0Fbdv7f3Eb+clLHkqTmghnKbci15HLVgV86NRrzkoyoW5eo5x8V8lUS1KPZ4JgiY6+Ebly0XbXUK6lcZ0olLFYYiBwnrfhqXVVvxpFekW2ghfWIDwv/3ehX+jt8KVyViKB2rin65iVlyKCXpLJJJKpqa/sEimEkA63GvE4qi7pUdjcOXmsgxqgbtHbEBLshgVNwryGSXk+4nxX5bW1JvPkWC8dgsY712q/2QKFKPQKwZtfEzuJMoSqfN0ove26+SqTW7t5X0e/6nlj0cLRggYRbbUV3Gzj+faXMhyirUG+lfX+IQNqWEa0CVlH9LnblcTGpCTokYpFQrDTOxvGWaEEHnvQkPFnmOP26NIe6kPg8cbHWO9VqYPYd431ivoMWaim0Lv9mxBnCQNvvoHYdMmIctJWVz2wAZnQOoGwmRW9eN0nzfC19wXdW2T7RR84wSuvDMS0rFO3TLIDKQ33fDQd+0gjftLeQFtmmb0NYvmrHGkvDwgzigkx/EC+GPctdjRU8pxJGFv/tULMOmp7bJfApr26iLFoC5gFY8XobQu7HRzHtLPFU29mznH4vnxBSp6gUoZiJllAJe5HKxLtju6DLZBYs0swFNapndkUr5bT1islW1L3jTME+dzWSIAJ8JmxE23/1fHCzaTjgNeIhCSDjf0OT5Aq4o1uFj0Afz1rhDnTjPaXMhyimk6NVr0TU7baROKgBlmFV1QpHAY5RJ0dLwrRusVMOb2SZzxSGpjJQjEJ4e/qhA6ID7BUn4Mfb5wtmNIuIrZQmGGWHVoB12tb7P6mha9vZd/hzfhziGkHGQJOHgOsVSl1RAnANimnQYpMs1rksx58/h24OWhQD8TNDLoctwFW+poDf/f5w/Y9hA/fqzC7PeHSrHVbn6pgxGQNzdJCgpLweSVYXMVWIHB/fWUFkNrlowhrGJHSmpLkIo+V/0QdPnPXW9ibU7FORg0hDwLJqF5L7p/2pIMLXq03D9M7EVaTyxVwpFE8tWGin96hD2vpXidTx6ziYLcNy+wSpo3f2f5rSbAV/2OAo88UgHW4w8kSfGkV6RbaBz1W8L/900+kdACE/U+C+/5jY6HoVwPXVs+tEJc4XwXqObIsr5HP1WsGduIF7oeRFDyHYmLe2WXqlKJI2ok6vdKL3tuvkqk1u7eQRyhMpCCrU5fgU3SSXfRXuvAUgxn1JZQ/ZrpZ0mYyW7iKAT+Uj5mLbM2D2rx3Yy8Iw8U8//DYPT9tWxj1gLR95rkUAPaeiglpBnguXuZb/CY2+GWHVoB10ICUcwvmpqhIWBsoVtNSG341AKuTgIlbYxbfgvoKSTKIWfgVa1CECqwYR7XtcW3EslXY/RnXyZbbey46sYKn/xeRNknEe+mivQ7De/nfXwilJl/PwVgm9oCcHIYneSGvUaX6p3+RDamWTmLQ1fDfk8TmwVXFxmB6efpxZdZj+UTJ03sNp3ofEjgtIzw8Khi+8d+7GvigZEVGDl3xqWbi9Us3LnpY3a7tNnVXjj1TjRbEq2TJEbNjCN8iFHgx/pIp7ZnJqHfy+R3slkYreqY6u5e9Ju8o+n+3YI3EL/RsJTfuMSKH1u5w9/SLJirYZU90+/Ry5NqCAganFNTgyVtVpwaiccDZPKD421y6Ex1gr05MzWuXTb4uhlRYozid6ZNfGYcSOY41wGJQeh1Ugor9ciMRZA3mPLiWxejCoXymZHmUxDU1+/h5EXFb79pFMiwOjURP352y3vLvo70338iTuV5T//5QK/3L4x4wmXvPDqj8GtnrNB5h/CmANexpMADuMOAX65LxkdBloPIb0csVF/OEPMPXYfI7POYInCCODwvcC9SE/UsvDRilDEgIYq+D2ZqG73bbshlifPeAHx3QHPT/itAhhPJXK77L0iDDm5HX5dc1jPiEaGaEKygC2Z66IkVUBECLzt9giI5nvy8tdk3LUbPBaE/Dv95zrvx/i4eA9D8H/n0HHgd3yItUox/slWfMXlo5QxlhCUHs2lzhUNplldc5ZXWldPuCWe0A47C3N+sBwupxnVRfcineU4vU9NlhPx70MYFZGsJb5HB+PDJA1eWKWTyyPUhs3an38wcAqPa7IeTt08RVRhX6WWzohR6KmNHtbAJccvmMBrl8O4rwSf3LeVfK4svn6KhRtLdwJLFPbYVKdCl+1vAgvEKtQfS64q/M/D+YTlk+ceme+AHRH1+VL2vCt1ZYbY+LmyfetTkafjishVh2F1fk7altPgKejN/Sq9sT1lwQ2f4q9KzGgTG2izxt6B1tq9Caw/zrhOhlQd22Jk5istIyiQWJtX2e6u4vAxer3owDysA0HTVhqdTi+6sZs9ISxBzaA/wwCTQleDH9OMyxohhrajVZMzvPyssp1lvMPo8EXI5XhA9PI68PHtByY/oQNoMR2D/EbfZlc8PXqu0monSKbBYt4GsiPe02z+g3U3a7WloOx6/fuCneJ+QoB/b0cCEsQ677D4FSPub50svd3f7hO34otjnCautx7Vdu4SK2tn2/2yYgstAkdYHaC3eWMOzv5YHdvWehoeM7enEDYiS8ExuvnoWjtdjwTZZRuMEmCKyJbQ0BqJhXsuDAMLE8tUSL7aeEnjcBqbBmyI62qnupJJQy3imTfsR6NGN1FaViF0cQZgQ/8Jov5hdR7t9nzRnHsyY04x+Pu0HdJpfu1fKU81oy3ueWAqj87gW+jTBxSm6NjGAbv7tVXFT9ERHUd7YzPS6agRWdtT4WhLeBKi301AXB295RIRlSOb0WmPbsWCO2Yxeb3rC1vViFQVYnSU6oBX2Fz3VUlPBRwrURaW0pY8rMZhgYwWIawVCTZ2ubeFUNOu7K2AYDuoeMpcJvNwcLuJnaNMNNmWDSaAHOqO8BN+5TBLbU0+uzY4iskaJS8mpjHH9vYV1n0b4+IfVVDAErNHpNFSIYcUn9qa4IpKma+Yu9a+cDbebU7WoAPMPIPDCUDgI2mbBnwgMcDpBlXwRSq4vEVoVnXYnACztzZi/TiK+PZwz4vlCoD3t/qYtx1okiFSQDMG7Y/9MdhJ1ZaqMp6MDvEDJjewXnyI9V1g/TRVSI5WkEJAWFaE+oCa8JOFQ/CUSbWGxQ3cTLxaH/S5X7tVXFGNa4l/jRqDngFsbrolE7eNsT9ihJvcdYGyO/IlNoGtvAVygZa7Kyn4tZ/GgEO5tDzBRH0JTB4+kikhO449CjgJUXjYCLuos7s19PSPDw92HVkLVJFSMoBMoyR/j0tC8302XkDV4LwKv9BkDV7HpLKS8Hw8Pm0L8BJrU0RO5FYc3MBRksv6QhP05p+uTgT2F3lA5LPpdR9/Ck8Ry7UCwqdE1VRs9L1R5UHdI3Ag69zlKqgAHJBkTcANQF/JwCx/eCiLJjA0f+KkkXH6oobd3eidEI3RRan1dF7/5EWRFwmOOkaoEgqsiMbdZnnR/9oR7e2auhogURResfx7pZkXgxbxFBzNf/u/WKNIZmwNW9StSkIC2tcTnyva0NuiHkvlUCHeXhIOutKWCbxlGSNFgEBF+dYQoXGgDG3Lb0/v4TrWwd1f03u+1D6JCAsHSHQ59+I3AIeqot7hpgDeOlC1vViFSaiCkoEVouQ0IbsDkjm64G/ZZuJzKLoGrATcRf7dcFX+YsoANtO1uwtoS2cuxTrLlItsFEIGWN/fiu1I7fI0kQ6x7C7spCxK/tvz5L0IILjowyy/eq+UY29BpP2KyHQTKH2P/T2yo6aJFjGrrL4xvP5rxmdIHi4kwyQ4bgH5stmwHVEguznzVkERk8pHg/kHJ45CoW1vD0Q08UMSjEiTH67uWqFHPKKob2/PdSHChCoFbRxK3OaJdYaKN/BJYMd9+4i6xYpvJpAM5SqvOrdKfk/Bi3YaN4MtA+hcabYiOdF4vR7onRtlPLEyA3cJl8BhI72Z1SrX1fsQw57x19bXf8EEpvE37PjAQtaKTcV9RGKYakJveWkI8WpxRJotldVxJLJ1LD85iwub4DoT+VQmXW5sTDoHq0u7ZGzhpiTSLsEC2w9sbVz7t+UxreuMvCe4n2JcAadc0wsSwXrT0aWOUSFuH8R6JmINPQuTD9VwGomNdATqMbyzrRNoiXvWgTU+aO2w3oyCBgHuIuA8+jfHxD6qtTWTRCqkTJeXE7wN3T9ncW6CvsdZfv2534CHBapg4U3+oYV7hgCQsiLhDm7+lVDM1ztzmiXWGijfwSWDHfgIoqVPP7Iusrt+EO3XD2t38zLEyPWfI9kNTE1VfoYCQ+73SSSQuHQy7z41t71Bu0Qd5wL4B0jR2Xvgvrc3z+rIIeqot7hpgbv3qNYijF75hp13MlDX6ulBJsY7IQFoX5phwzU3qaHv2sO0sOdHS1fccBA4evMGhnBIb6scBqftW6LQJltTGtpUgivV+3Ff0JF5ogJNQuRJZEmWt7BkpJzTl3wQ+FnUyzMdkaKntO2Qhrjg2r7loetCpUHdI3AdnNjw2+Xi+AoQ1R87HPdNPQ6conyx8XH2bW3tjk2cACq39gk6hXx2T2M1n3dgZPNULaUDWscBnbZzIV0Q8PJyLPXb1Xg5vyeh2xlm/dL9GbAw900257iWeg7YRQEIxVA/9nFXaaoA9cOPKW367Dw5q8dS4M4w2w2lYP7CERNjAdoqRFYTaKE4e8NSl1HLvqjY342IK8w/F/2M8XZdUytA0e3RtQmm/zeXnX5uOLji4aJ1SOF2efaeVv66tIlTw9smD0N4gAeZ3t/cZsmUCbISNfw5skG3uVuN94m3ib8S3U1FT2aNYHB5d5qPfeWyPui8n2uA0rA9sUzpSGdEg0BUw1vrOY3Ui8n+9m5IAcV5pzaDLZkOVmT48bUfIzyys6uiPogk3T3aroSNN/TkA9koiXz17wmXLxVhn1jO9cCPM/ZJ2VIlxPsaANQG5qzHTKD+ufxbkdWZw1D/ERo1spnr9jLnUkRg6KJSv5RWELG2oqiuBBfBbQUFXu3LCdk465lj8VZ4CSEKXZSZrq43Y2xTxkqPhyTJwMk5wTVhC+2QPKGWlsoGka6vCdNkom0UsZFN3wSdI8jR5dL7HWPjWTiY1ZTvh+pOAz7xLpQElm6mXbjkjiuoKkjP0MnI5gx69PcBcTGAl5aP+XRsntG4qR58syPj6eotbEeMY6MxQIxXGtG6oGObfaz1km27+/huKC6AAOaeA1fRhaBdoah/BmDQFhiyQXSlwztDvtDpl88J/FTfa15KC/xKD0rIoGHu8mfXlaLLgn4HVe9t+EcqOicCcuvpikWi+hR0gx/SHDLG4q+Dw1+4RvslPFRK1/CnT7yx/0v7iHdFhOseQ88Y1TNlx5dcKDF+6CDvHDiVDKIEUF9+dmZsUpyhRLBdtK3Cu1Sm9Lx0Tch+FCFB+Cp2YsxHm4mCwVtqgLeUKmxU+6VqBCTgLZ/d8B2Hs5y6CsruSQ2CBeG8pOBryETQFY/vkP+AdcbmjqugDiyuJghJTTHZY3gHJQIprGoMMl4XbFStfsGgds78rjABHu4kdTuQ387eZ8Al0IpXsJ687XiGiM2zJhYGD3ikMQofpFqhwqVHeN3IaHApiUQ+zjWYn04zH9ECFVWn0Oe1Kd9xQaKpqLfqZgTQZb8ML02y0gjQMOec2InksqUJAcuhDnozcJhdt8K/ZPGeYzr2c6jSwOfCebh3EFtaU0Jb3VfNUMPBO0fW4WsZUwYVDmCoHG3U11k9qYcZeCQ4RMdZv8y2Z4lc0lL/o61W5P0lgJkm+KavDgiHituZuDg6wboDoFBGtIFADS+QZB/ahRsZU6nnTbWYSCI8+iJCmxz6CCv32WJEOJXkQp4HoRbl7F8Va3UJWnxtVQtDZ8UKGv+pzql3DXzqim8w47tTLEiMcCUI3i5Pox9CSRWT2OELoan8rn6oizJivrDkrLumauCI0e5Xlvzz5wSi1l2L776dS1y6HGcpUZzJU28Clxg1nhdhy7lzPbmF1I4O3GVxAmNd46ulTd9ZTGU07/AfTipHMxS8Rdznvjds2Hb2NpHaYaml4T1U9PkyVi18NgGw45MRaW7HKXPi03Hx001jIpLU9aI6IGbhgC75Ob/lZb5GQMFps+xurbQC/xgESbhvhoPloWS4bY1VHYcgW9LK5+5KVCpkpIdpJvZGq5WVRFTARE9EkTTZ8oP3GlNfZ+H6I2OiUiCIOD2oclNdHmD8cyU1RHqfS/qAaSnLqc6szfZQWaWkfHwnGoAF+CeSSxEZMX21E3+i1oWojCV742acaca9Pie/rNV57NiPErdVF7tYoNZ/AA/sYU7F1CMX0+3Rf950bIZ9BcnQyIG34xK+qoqWomHVQsFp9O+QKeuUuqhgPSEZbFP48oFj2iptV66vwdnlH8bjGZC5EzpwrjXIpLIzmSpt4GZDd0yjxZfrdw+V/t7yhNrgiZtCwdjGZENXv8vonq0kqwJh/hA4wCqcZMlF/NpVPXvSAm+qYGqnp8kq3SKb6190eN4MxMehTAA3mv8DnrTnBWsuM0HzW49S7tr11tNCtdBJ0+wCSQsbBT6a0kwFUTSZeDYTA1lx0vO4171HZO27tiQagmKwKFaLMwHwicFMRxK4lQLx7B34qDqvQfyWkWZxapEG+cY/NurX9kNHLtPPwlleLXVHulmNjE4BCk9WqkR/ExXwtGCvuKqPJXqpIAd42c4b0qk/qLtAd90nShM5OX0Y0aZ8Cw8wFtbL6uBTsw9fM7O4nfi4LUDCKnIsi981Kax86QaRznvjds2FXk02ZVzaQeAkONjA6Yf3D8zgY44QndcFxZM2Lx4bkcfEyFiP83bnHSKKN7LImIa4ekKE9yK8iJcaC/b7LBWzJAqPEF56z57kShRtDJ8fGETDYAD+j7rd9JfOmtLrHGYFXOB5Ed/hgK0q72YVayuu0zkfos5F1nYc2O4TwQfXwOfl3B1+d6UjxKG5YnoMNWR+1ecd6Ckno5nTaQTmIRawaRYxSzF5Zc7hBtIB4g629IWUdhXVCWa9PqD8Sk4929Z+uMvMvP8hR8UUeOYaiIxytZXYiVtIcxDVCTsvLWRfOjUbS+8eUCxK147CVuxAOCqRmn9Pu/4ZV5Z2CBFlEbFjeLUXEeYAFOuFWhV9n6PPqceQqLlc9ix0/RNyyqs1AsPpTbs7FPgpnwlCTp7YVRzcBh2X1IPcz2iszXm9DAPnu+0Qa69Ed1Ioy43eN66jN5xmjkArR6IOV+IMiN28mSZ/CZP01EyS6ttANcY5W0vHTlQqLVmS42K1eK2CvGTKKX8p+ChClH8eGl9klVlvhUf6UP/vT2Jw8fwQgabzJbvkRV1qhi3VaMI9V/ECsK8VtUG/sLm2CBAhONwipNwH5w7ek/hD1TwF96pFAvrLsP150JPcZpuw/OqPbIu4UNx3Y9r5nxlQ0S9z1Ah3p6gGsr0CvCasJ3lRp/XsZccCQrcxYLbIFOrWzZk+u7CVuxAOLntIzejK6v6vzemTiCe54rclWyz/AHX+wIutJPr04HhhPrT5DpmDqVBQv3Y9geqBoC74KOYwDKoPwjWc4svyWTlSv5BR36WfFO3YhxLuRN/mkKl7454kOjkyp2V/jchJZubwqo+0ZPc/w1QTp2431BbzrWTdfm9BxUInQKCsoKa1rnVQCZe4JShS2Uj0wlJbWVyWCoz03xPs+RJOwvPSDAHiNfke24eXoebDAP+q0yIwoH2KdTQm5SiCqSd62ps6DZMIrcaHUGYkOSTz3gePOu2aI7B0K97JNQcuuBrqfj8MVHs8Y5K2UmXWg5z6T/6xjTwRsQ0FsG0Vcwl207ToaxO094W1bkaN0gcOD0Kw5S/wibjvDiqbk6T2aOSuALkSW1nMrjjBxBbLzXoM6GzQXvUSXcLgYTqH9Mw0slecAEpJFLkXg54oUZvC1A1RvsmqwX7Vg1I5b9jyqwt/T5YJxtpdRLBKjLUr2ljiNBkIeLjMZuAjI5p7jlLGrYfzraBG31Thbq8dIHyCaPhf7hQDtFBzjDG3EsMc2Oi4YRmzpifosX3EAOoeBfnyYnQh8oX5qoJH216dJ95qsg/n40AphH1TD3T3H87xWHGshVEzWlWFycp/gctxFvmRuBDqM3+LhTdx/M6+kqJDW3J01Mh4CRWXBDieyRRJEBHbkyXzC5w+vZqELHJhdXVSZUj0dd4Ou33pF+ikiZcjXBeHObhEx8/gE2nompszPpTozaBhlP7Xo3ktnrBPRaglaoG8Jzz9DeFT1Er5px5sRup3CQVN2/C7gMORLoj/eTGP1NV42kEr5pXKJeXggAJ/bSC3JBjJfE6JDHWLFdcfpvjPgHbCJqtvw9zBSTDZIn3xWKtMiKw2+zXS8d56x0+vRaTI588MZ2aeAeuODycemBYrMWknenYVc8/5IuwOJGDfSefE1VOsKb0OCuLpL/6DVOfAp2XeofQVVmEKIohGD9ViWaKv2jbcT+Wr+gxc4Nfg6ZurM+SV/+Y+obixu4xtmZrNm7blJney8iVbPDW4e8iUDEdUm6wd4d9J/0q7YwPXh1f6PuRKyEbap2FX7cZEluYVF8Ucjxq36xBaDRPxKTNRQHEQb8pZCKmhq/X+F3HfBES7Pozxb10bhrwEUEo0MDLC1gJ+XB6UJtEM92AVMBoCX8IrK6rkRRJ/qc3bYfpDm8X2eEYWZF44rrjTykY/UWRYMYhlsB2M2q/Fv/WCE+ALqkMT6haFNiJE2Zxl2tKkbgCix11aOIV23f5DsPBuNZEOvXt++HmliyXyh8nsixG+OJDTQx9uMe4jI/Em36Qe6ZOQb12DkDx/cX7/mw71KEBDUD571QcK1l9/Dk+Q1seIlSfGS8mRTP+VhdRBPGxWKiiEKt00DusNXBCuCom/hOUXL1YzCOsCDxRVoyv5B+cnmFDalmxynWg1RSHCsQm4bEiTaprJ0GNmiQ3XgSj2yr1fLuf2K05Ah0k2ehFXpnUFoIihV1eToQ3jxEVmqWYFncnrwVGXdhjWJfgaOMeEuq7i0IJt0cyjiOR6UitCGYc9FwQ1+tcr8qnunfN24dn4qXzcdk8J2mflagcgSx+HR0rusrf2Hfw3d0SQUWI5EXzi5eoVPV1Z1ppTWPOrEcqxB5aXsyFYEo1MH+1snDlpQuY14SuyJp6r1wcIWdlGTEMDHoICUkSSbucyL7oIi6JnocdEock+dh1m4qyGh5iDb0jv1yuBQysiwgMy9jykbZOSXnOAglEYKd3UpSCMHtipI823u2FJN8VLIsRhFGZWfjjNJPdCq5gAnZGkDjViT1AxdQDyNymEeyw5yBm1a/4HXaw8ZKsq7bqIMAyWQv4XCsDewe7F0iMw75FgdLiZLLq2nJPp6OHbhT03EzDkoj3DF3njtkeqTVC7NOvVOieYfYFa1ru9imNZVeFKQNO4EVjP5XykCirwBE6VjvjyBhM9thLpOl8ea3lVyBKO/U/WlWf+glZ+EL14zXmrLdb03oooX+oFTjCJbHNlrS7c2EhqrfLD3Yx4Mo6u9Wn0aKPmxUSIuD7pxMlr3sK2Eiq+PryJ/JZ6dM0aBs7TcKvj2eS4iZQxT+RwJZ6+LzZJuaQWp0Fpyt78PmR1E9SeDIb3yBxxEKX1eKHBejrZ9W/boyKZ48nXWxim74RVSUrJPRLb46zEnC4pvpz/9TlpiJz5JN/QS/rn7GBimUBGeko2RlDJgf9GBFegrPuz2UpceIWyjViO5fnEdNANLpDRaa9AjTUHXRUBDGU87+7eMWNpF1crt50XriN/DbUmVRr/0mPFv1fzQ1WccGliHh+FLw4Ha3Y8DqjC2pI+eF0Z+hykJjNorhF1MPfwBXBxaoYVfamYamHF9alDfNednVpVs2WaLY/EuvlXaicHpGpwqqJtv+gmXzIOTY9FlYbmy0JcNfPsDW8V6yaoxawklgJwrNWhUaVybCgHp6l65QurE7JjDBhP+AABFXyb4ODuNn9wbfLmVWbLp3oCgCzuJ7kPoCweq3sgUJzEphvPOVsUgwAo6hWN0P8LF2369HAQInIZHlKTTaJ1j9qLvv594WEA6uaI1OHha8fy4tZw834lDJ+4KI3/7uaKf0v5ttmFPYrgwDJzC2c3IV4rAJhnpD2QdbybTM25SftSPISaBaGs/s3nGaKK1zO1ofd1zavu+ARWBrw11gRy3HcAE5GhIwWzVgg7pB/0idXfu0YF1s3qF6TzLib477JuLwX9OII44Vb1Xz9KQQkcBrkx1jz6m2qmjDhK6kkf8F3mfX0Jm6PgOIU3frBOhiWP/Vhwx/MJ+anhVKWcQXbyx2tM0XO3+DNggunMVU3NTnlEw9ywoV6STQYik9lM5Yqd4ebzay5QBScQOazVy4aLAexfAeVKu2Mmd4axS0jZWP8HS6jWEzi/DpYv58M/6BO2lPmb+hJFBTyGKwUrhLB3hb4pWVPwXEOwrY5yv9Y6AXvv43lpuPpMguvA6vwxlGkVf+hiuAdT7DWy2FZBg5ohhoT5cvcmV5Kln38T7h341z80B8lRXvEFmEF6qUWEfq3rMh+9JO5kril+XoNSoTaqSmaUgxbGhLa4wOZDQEBgqp3775PQIQNKd0z+47nSs96LcVht8T6jEOVIjMHnWcILy2DevCrKpL4R06JGy5YAq/rFW5nbeOavm90TvFYiLlgC1JD6YaGd2X/ujrXv38vP9IlndUB0CMuGOhBZw6IC/9bIb6VGeD+vEedxQDqxXN/8eigDHfRxibGd41P07v/kD8nvHfSIymrN45iuxPIMHZUK2Q6NvVXLFI4jbjmemod72p35opzEcAJsbTZYY+SDLEwAnhIiMFwaQsIz+0x3l0EICqpR8lu3IsEnyzYO/JHzoo4PJbkYSCyi0G/h79YijMyi3h5hnpa3hAJBrXx2XIeQt1fMAzGH684kaCASTRmQOGbluoAzoynR335fusTIeW0fVFEF3fhrvt9XFZMCMbwkIsZQiMwCKfcJM8UyeKXgOSr3Ox689kAvo9aA3Pefj/aGReyT/DzXFUGkiLIyy7S2O0YVvZJOPCADi7GMmmz29+E/EEcekE3pR2upd0NgCcPGW7ppBivO6A58jlOsY1YXRNFFkoJKVUqeQtHOe6QMnMNHlKhnizwPGmd/OioE59pfCgbzzpw2xX5y2JgO0KL8LVMzQ05uhdIFnsTnHCVnJx2qRB0vBUdWSiW5aJnV1EiPg78seednhMAV28bPuCUIFXbfnIPW2+aHzWIZH/Ryr3eSEWXHolsXuqppBMUfnB8k6DPh4mWaFsgj7AuWFaTMmUfUtrLJ4gdXQD6mZYIZ0G3r4pH1CyXLjiVBeN26VF5/MwxUHCx03xXvCk6Yu/UCIA8+48TRZz5ChzmAkHTuWM0PO/jBDV0JDe4MzImYNGYJXa7UVYgSWTJhCDha4eXCKPZh8VdM8pZUfdBgMgo+vchaVm90VsMrHVifTBiN6moWqYWXTd7WRz/BDqn9CYsViq5K2Ma94TGDzBhUjrzuL/Vt3OdNHLGJf2UKJimWRDseWVizsBaCsfY9oNOsWEk9i5iVV0mztvnk4yh4CB0jLxXOFxnBJMv3VZZ3vEaEUv9RbA6dM6nbPS7jdXvKDwJEp2l0gGSi6y4NYV2CYJPol4Wv+Uyj7KdgmJ6Sc+fGIJW38fnmtfC7b8rxEsRa7NR2LHl7dhE/gnf4NXdWWn+tgg/8dvw7db1aingcau49kK3CV8Q/ij5MRP1K/efnMvri6SEV269W1a2/KbgYQ+sO09P3ewcAoYTocbLkh9iBBCgLpMR0FdqCkSDfK3Ps38Dgt0Q2gn7DhHa8kZrU4/n5K7v6/pamwM1YHatKoqE+ks9Pg6pbNpIOHvdSSyESkhOl8hqcsZOivkd4qDxmmN+K1i66/XabeXnIZ/ubsRP6hmApxVCa/+rsy4QDU7tstyGYzq8ckRuHYNkjUp8yHfa3S/zo+qjy/dLRzaDATQGWq9ZEOUoD1b+745rfu/gsFtFQRCVtYEvGukq81V4kHKt1lw2OmT6l3UPOwGPADlTK8nGCxkKpPMFP6nRLUAQ20TcK2N2hbRAcAh0kx0Z+6agYT4oMnEx1sqVD1LPLXaVY8zzokpANhH0t9oEP/0Gxn08aSE0egMUm7MkLmkJQa+W87flvw+gSKVJrJQqj0NBlgkuXSddf6mfSGWBCd2JycjV0aTcecwdWz68+4Eol4oxtjsCF63AAm3I0XWuPd6ZH7HQ3bo7YDjLAw9QgjiocXIOvuHuulZE3qeuZ7VHC8GFp92jl/j49bUSd7uAL01gmIIW7W9bTEmpR7y4rq6pNTotYsoPcIbOSX5Gqj2CjcZLrsVSYffBFbFqQmAK8My9COuIu10Sm7C8xgJ0LCO8xOcCd0hBMwXU7YCKHXy8PUWh68KU7oaXqMdNcin8asIBoREYfT6VbyPMD8RW71ufdxrXEjzp9lm1PiTXUZ9yj3Bfl27uD7vF2ZW4VlCn3HhbfpFzQq2iLRkyOffCAEGEruNZoSaozjFhiu5mu7YWSFzkcAhPlNx+mKx6rVvmYbB12q+vN6YyCAA2q2bfIsFUeXbujhVEOC7s2C9obYO2W2CeKJNbOrYmT/UpBHIRGEnnvkRLJJnFWNy9xhVWmGUzG3nACDtuaQ+UL0dIJENJbTZiH0kDXcnNAerIhApqLrM2U+8Vw2v2O8ZTu4cNv0cVG8ll8M7Tsk7SXN0/BDWIFBmQfT7WJHOLQDjRrOJpn+OOICmD1oHZAh92JLykN46HgfU6r/+vWOhUxdDlrfyCfMc+QOjNDOJlQF8M0SHL76reZJm1hgm3KlyvVZCoiM6hqDqG/TY/h8Y7s7X7VzweaCF7Z2UvZbhKnBhDDacm4gm7jBtU69NsQLtzsRJn+WZc8VBciWBT/t6ZD032PXIJbZqHhOKe28nGLyxHPxkjNeZyxLHBejCn2nHvkGTYziGPnxWrb/ViBG+K8mGxeTqz0S/JXmJ4dBi8JLzLi2i6UADPo+ucfkMfhDWDzN2lwwRJoW2CSu6YtXW/kJhnxbejm8PHtxTfGdpXrCD7d49v9xKis4hVl4RNkYPUYen87zB93L8K02cNVMCshwn4BRQDsdSZlDtHloh/KLKARAAuMq7b5xY0atCLgK29L7W/WBgvinBFsOzJwQxxMaQt8brt/P5cUDb+2qIxVDMRWTwudRNkzpGbM+dzMLmRwrzHO15JjfrPc5ZeNMeH19bB0U8U/qBHSMJv+FEwH5kknzaulOWBT8/2rDpCzMzY0zZi5c1CrqsEsTuQvzruNjABt1edZwzv0ppwlrsMc2k7A05oTfOqDuPrl3WHOHw813duqz6/dVZCIjeFspugoUCOQ2D3ps3EbFzVOo3qraqZTf3x47Is6d+77VY7goK0SEbGXtnoKoZRpQgKs2BxoGwSk38gFZ9S2TdxBbyfd0nRLYDveorCo528/KdCVJ20aV9LOInWJY+rPd76JTtnkB0Gr1yJCoAKFQnvxim/vVzMaw4jvA3Ny6HBentqkT1Y53dID/kwzt4TlRLNJePZJLLdgQlwHGwWPKMxiBnVKnUCjFJaVPkECXkKadZqB5cXHxhqC/F7WabE+1uWOpjUME+AUL81a/CmyOx9SgdZz619BzZc3Snf5dmecnt+8RsBNY4FRW21lKB037ZLuGt4Fc940Raff0pqj/94eZkTgswDABx7uxNhj2BxMK9DqVkZGMSRZrKUAkp6WGnKq0zrOTj/PbqNkzmwQQEzXvukHkD3lurF+J1J60SCGrBiqlEDFodmAUKeYmT2P8h+8I6xTE8sUuVRVZlcpgmP4gBaKOYW1sgU92a3DfVFz0vDygGjZ8dqOoobwzEWILAQU5rwsxhKOZueBBQ+7PmLob3C2o54G5FvTtbYqydC1fvRaL9gIxMg1v+ltx2tc43kr7jrWdxG5oWfevgzw4ISAA6eOOh+l738F7mb2cBhhdxPeUbkCfVlSMItIzEwxg9tnH1n0jp2BFK6qZUQTO8Ogjd+UtTVBy9xUrGgq+QZVTZQRu9FTwYXlsZq6pJpW/j+I2aPUovRwGGpj2Xkcs1vwRh0Vv6+kFNrmP5VXV4QFnv+/+cXLF8ZLTpXhWRzvj+ixsg1nes5+Pw1Rl1AaT+1bNY7yecjYXrfNJNiuol/OxOrS09ETIfTuIR+vosAyMmZ+LF8kxdEuV1HEw6L/zwFdh6EGo4JDyIC4tvWGBXtxaaFODO5Rk2L5u3kB8XTtmXtQDMKvbaY484uLOEqAu+l25jMOnTO6cxZtZifYeMRgDhtDQL9iq6l/8KTiVj+D23Y8RtuZpVl7CDAt7vw7tGw9pFXaczvVQq952uYmuj2mg3j14JjQv75Zs6998ewykOAEmUZ1UsTYHDTplUh5ZW+0+vPon7mtuZjM83v8HyBdoodr6NFWY/SSCY7UoPhBnNp4ET4hluE/m24IOiyBuyeeRvIHY8bTypkSZyy2AA9rCHIHtVTyB/RfJGjaiLCSoXExtdPDHd68fN1UrLKUvfqu4DhTx/UoeT2dEBr59hTFH/kqwZ6H8JVfhRf/W/iTkWK8RirxCwrsGrESGZwuIS0qGlKWyVkT3tXwu4N7bC2k22kcUlJxEfA+lLuZQAACopXmMVWDTQ6Fr2Lyv6LFHw2fZ/MGHIqQu5hn8s4tpfTA3jaGZGlsb/0TojkWpAMo9IwzbWNROq7i5KhzBNJBpHjhn2+64OATK9NTMWa4DYhNN8Z9NYjIEsUs9UutgnerUZe9aIOwUjPoflcsdvq3saCoEOFZepkWkasQRiXkjaEo6xZMdOFfWWiTgGYIVT845rto4GFvk1kTG1noFh+wb2RmTriJsPaZoQNb8Xe58XBZBSIhzl9mC+qIoFUnUCgDeMCIbqmVNeUuz2yHsZg5YP7AMVULplA7EK3JpB02gzRH+FWPqgYz+tutjmUHeVsD+jN4O3/fastSsLn1FA959aJ7ljilItD2zno3OTGsm4NNBzlNFaqHeTkK7w4ti6mCq/oEX3LCKGaNSYYo9ehnlXT1nFx66LuklaGftsz0mFrZMeKAFxAbCRQ9/JE72hG9txgr2y7SGnhyS7e7EtE9xCS0AhIQhELuVzSTF4buPeqFkJBdW0o+sGwtCVyaXh+7El96vhcSCh7WwgfiapvdQFV5tvV32Ew1P5mvdaewkaZsqrk1tDrUiAVlf8Un2M0R+gafTCpEiU/FxJCPi22pzomiEJWrLpPa7I3gaQZf/jMOdxpHQ+lN8zMSIb+K1e5Gk1z+P6Y33+FlgOqp5zd2G3dvDuCpUF7YaRgd2IQ5sxegfFepUcpqiu6DtUo1dKKcmAr65F94SdDR71M0tNCnY7oB5hMI25E1w1bmGdWKqPRU1ZDI4Loa2MAXxAjStyzrx/z8+SHv/Z047DcEPTLzxpmqImN6/cfYp0Oa5EPbg6BxMuuCNEcrvFdq98WNdYWYwBhkpNI/IisCcDR3hgeT7Gzbet4MWEytsioiEIxUHhr/9kp4ybcER+XadJ32PAt1qw0/wTWx1b/InyOymf5Eb+xquDqxJen9UUQKNMMj+ujxCn/eDtXWeoscttvm/cyImNjHzMAEDAkxQOyS3RNXPyDCOY6Wus4QDZJZQ2MrAq7oum6GU/lF2oUek3zMhOgj+ne8SS9+fPO9vasDs8cDaT93Lu4vIwXO9ghIK+uNVGIuf90m4vY1mUJRrO8muFMVZi0ZVXkvytBngsYCFLMQqeyUcWd/wCpUQsR2e7X+hyhAgVGncAZXVnzRI1HmtCS0CRsjebLDjjUntPwpW7c8S0ct6eo2+52WU5YpENZOrNuZC6UPESfL09AgWemZ1ZM/hNgptdpl7QN0KEs7bMk0BMW5DBYa+Jfr4Be3HS4qQYm6girxVFb9svJ5NVVgLLiEFwKiX9GD6rZdsD059hQSi6CnAJxyFGcKCZpBCYg+/EXkbbvRXN6kstAtojwOqrHoNvfM02r2fuH0h74TI6VcowvA/ic5H5dBc2CtE00ZslA4seuI+sNTTvMZ8X8qMQWrk4ixi5MpdPxXIiFSr3/Q07pwGJ9Ni9NnzrrW78NThTPdupLU6M2Vl83m+Gr5S2ftLjeUhmy/gJtUEm3r5/avFh0WSKymRotpBv70z47DD8im/ghRFJyBmJo7RBZjw6qmZCGy3CJK1ujg/k4sudk+PG2eq1kSXq4N6gGLLdeqZesnUqcOfnyrn9muUMGdLXewVjgeptxAz58HI/Tcb4r6cnpWRWhJo4GYQ17ZaUWw75HQ7FQ5AnH922+SG6Oqi27H10ihfVIIDkoy8k2k1BAhaFPVaNKHTUkcFzeMRH5CrYLPcYWwg+ZlBy3AtVogyCf1z4AxT5G293nVbeAw4Oy/TBUQWY6ysGxTJqwnSRbLro8Apc7oEtGRVpDqAYzIUH9AFHBfgltPqbhjNZXSaIFWLKa6Xok/b0f6n0BvLniaZWH1jHPGrRvGINGa95Dl9RMmvePSVjqECbAbg4Ja/BOWCj0Z2+ztQ1//vMlubS9+78Fhd2/CXUZKszScVuJFlnmAQUm8dpXmhen1q5eFldb5GNshSkrdKYc06Xu6pkjCwY6dKAO3xqSBLMlGUjZpdKEL21p28TJn8FWNHsP5f3Alb30quJRu1gICHXH69+u95k+FvIGgqTPgeEGD8iRyQYoINBwFtwPTDlHo0LBlcnEw6PibyVPFtOO86tujkUrWMrWRLxhRxpl//b3OjJHZNvfco8FgOb6G6cDHuHhMdrWZqn1PKISNP/LKiSWnCyvM9GgzxjPStcWTrh0KSRIZcQkbR6fnxr6xcvtJXA+NU3adVi8KzmvHHgzo9kTol6pqd6sJFpVOEL5M7fVW0smXdGnlUYIoRdZJGdauPFvFQrM/mPfh6+HtZPmnRm91Gb7myvEto3a7pLSqBDm3Qa4o2ZagZMG/ttw/FkujpGjp7YQmOsaePRjT6g7m77CSgAdSdV5L7UNquU3Okheo6TncfnAdZyPI0Nf0Cjmv8l7HAWP58ELPHvL9sJaDEygjl187IFx6axTnRt1/zeyHbA5QregvBgHWgeSUNNdjt5/rHNZwZb6HeRuIDedmI5n8xrqPEMrUxRbkrOCrP/XH0jCQX0gj0Uv2/yppQPqNgMsJ6Pe1kLpxFuWiCNOqf9fP0+AVMuZloQ0W8YfU1Jy6GzOwlY+iILpS3SHTUpAUGxirvna7+j8aodXuOxtok6VoDZtJbKlj31ER09/CQRzEPykMU2Hc+KXfZIImHT2y/opCE/NkqNLcfdSGqoJVXFIKkxrNnT56bjtjcdmyQG4US/uolvWi+6xTfcH8N4Cx8+7Ht3W1a5NGlbfvnrQQZqmlhqIxJV/RQgc8JAuuqSMRRYHWOZgTmnOkIm217atuDI5j0IwPnhVHD6MGP3zQBcul7CiULRn30NsLJRjuOcOxvAsZMQRlppeYCEfHwuwWDoTIQdzwEr0vjv3ZFrg9zgt7owtNeSaJ0SG4NvYlWm9bvCXPQkoeKIV7Xy7Wfu2QaLSijDvnYMhj4/hz1ntHzlk/l5NEBCUZ8rDd6TC1EpzPLK27YOJPIY28aP0IaBLdKNcYmtCM+ETE+K9nm+Lqn9ilsYKlVWSBU4B6PkhmtCO6niZrafwkxr6Pka9NcARIMxYJwbf384ISHjPMsHnt3VnQmdVJtZgCWGQMuQuS56UrWdkipD4ZYt2WEiyK8sCFx9p/deA30YUtC9lE4gjp4PhJDNR8vhpWUiit/vqL0UNdc3XJ0O72hp28PeXXTAkZ46DaF8M4tK0GCQxDNr27hO6wInSZeNx1kAVV1kVA+ZG0svqVjcdBJ3V1WWJV54oso6uA2EX91NCnb/MNW39WzsXWa7UyFMllzX2BnkX6/bd25HcSNwBRZDAAI4FOQ7ussIuqqOiUREFruszI9aU88LTcHDQUIrL1M1rP4CyHXfJKRZPx0MoNCsdLkuo/JquhuMwiSt5V9YFUwiVpnUpKLZci5hCq/iV5tNRASKhbtF1L2lHxnLPLzfVs3L+ECryok7OAk0A0LLWnbwuKgRVtbz0stx/JZHGuFl6Mm85Kzlq4uDUWyHm4Dh9ypvwhYhDneJ9MBIcC2Idqeo4kikOF9ynxt+oyJLylzRQ3D4y1ys5UJEEXWvBhz5TDGmgoQyLnVpodHGN/Lqt6gFmBnWDcLqTpiRKu9AK/ynifG9vm2aRhI3VLXgfjRbhRyJ2jQ524iqd4PAZAAseKVgW3wVWLMfcLB/rlVHjvI+1/05km97xxcgmkh3mDGAwey7NVKRKT4n6du1X7HeMh8fcXZ7uOAXOH+ehvqYnNMe0JG3VXDlDhsNiIqzr2EhkbV98fqRivfnMw3nonnf0rKqab/nuA1tQmM/+QUnfLWxOzrNSmUKCV2wazZdtRYJVjaF8nFjRzL8I6mL1bq1+TWe8cVN19rCbTGHuKD9yaUxPqsEiA6j1bbGxO9Ld1R82ohzVeQI6RYSzAc2tWAaze7iuTLc6si5Oa/8iF1z0rvueMHU9nfbdy31LFMNFZ1qfNb5iRLD1606vpOyHBegazPp+QaDFTE+blRhvLf7bJ9xqWh1nf7yEyYtrfrtUFxBe/5ovyQk/deNSF/bI73Vr4a5vUmtVmb4aW7/0kAACWx45TBQ6D7Qh9mqlxZQBFidUGagrVoTpaHTJ9x2VR8e0livP8nQB8gKh9tDr/EgPS957SSi33ESLp8K3gYuvdFGyXTUly6MK0mpABy2oqtZbFvFigUOobtBy9ZU5Y60b6U6MF4MEJ4cog0pOh3RZsAlZAMjzlMckrLZVMNcL8ltN2sBY7sizWx1fSxj+FDkWmPEDPff9It7lb9oKVBrnj1IBYUvyC1t/bgWEgblpmfub9YwkHvOubWO4dxQeXLqZTlb1RbBVA5k7DFIdTKja8G9VQSO+gcfASXCa1RQyCmUcbd/ZnkHrXVHKqrKnkxJ7Wnlhc08wtVHnW+4YX1HMnXYVyx+nRWwS12j2kXMytXz8voUvDdw/bnuuaUJdFe3nQO0ieWixauf2+J9KI1/ubZl4ryDI8V9ks7z0b28BwZvQ5c8OkVq9RkQCdIY+GK6iPYOi89kIMtLwbrXefQvL5eYNjzRKT2TvkUTMy9gz8htHnnXNVJImkvLYrcf2RFGUHe5Bwwql01dBWzRmWGstMiGP2cTVkK2iSuMYPN0lyDgoK94OPNbWWwB4tQ8h/fic6nrPiknMjI0ceTkVzT/f0vedAb+bUgffJ0zzok/Ff7q3hy0/gbSOX8uYG3rUvpB69qiavTP5rABe3c8SOf0ihPo8LzBo4XSdrq0QHgDqHQS3hWKJ8+FZksHzbMCMaIFHffy8eD4rDc5wExcRNnpEK/FAM52q3civfWnZs9OdbHm5csyWoTJahIE2b28FpAOaZ2T9bS8Ey/+73e73e7/ZhrbclU/RlVLpresxP3+Un0//uZ74f/0Xcsfgav6BUaQeZG2cKb/7AfoRqTyq4blCn5EKOHCFQ71tfuXWz9P2ZM5/aXSoUVNVsJ7KUnva5p4D0qZdifVubIMMaVpeshYS+g7LwxEFVo87WGdcEb9DTlLStGe4vfwqnymlrVlpYJq0lF9y7qz+wbxxAcPiEWyoC1PeebFpUJyWTuCRF8L4ZxC8WO8xMVW/KGRn1aCE5pwaXOWwy80rBjIwl+TP3xH5nX/8ULQ8Xdm8uso9rmVQ8ttEcZafN2DfCFHHLkt8BOkSMrK3z+FbrW3W7oUZGSjZIPY6iObjqBiABV4yRlt5TcCVvJYyhfRpiD837rawlY2FSCrNGANz6kdXL1gEbNLPhlPeyZtSXe6o4DZKXd82UW4eIpcWn0JoMaN8l9mzRHImtrD3Tlfk2oYxCFUfLJO63JsdM19gpZuR5C2c0EkjQ0P6ZEC6t/K9Qg82a/GXDgDZBjISBFQ5f7dxoyZ00QmPGpK6nibQCCWWcbaqG1yTadDygcLPB1WbgOEyHnaIEch8tppe/VET8jeDjeaxyaDDi37Uq5RBizrH2J3fa57eM9DboJtYlAnlNvGfavZMdKU4R4oNqgbckmEjGpH4o53eoFBdzx/WhM2zqVI9x5KKJ3eTDfmlJOLoLEtJNPy1sRpyJV7+RNNK66l15VKQSJdsQpQdOntCB/XgE7uyMwghXrRAR7YKnthx/LbdxMMly3DWEGrr8fz7hmkgxU+aJwV7aF7ZuO6Cz74bW6RGRq4PLTDSp5tfpOHpnzADbunaff9L3V66/TEhzBmnhavd5jNLnTihuBVyA6Ao9SI/RngSLRxbDSYsf1pdYSb4PAbJe/CujRVoxHbwg+OwrHxZY5cROj+mXuyAGwP575oTERUB89Xf1q2+1WdJnHqNvLIA/P1YAduKg6BT1jcs+T/BcWFIMwBuvTZ4BKi1A1RXW09e6v+jk3Z521eAIIkK4g6zXGckLimaYTz4SApaZPauqNY1GjntKlmphP5ZfRPFWUyk3aX6/uQfBSRcELz7KWF4XxZrEKjxxf3bAhtYzyGxrxCKqQtx7v/WgYcmqFv35NrnbygCbp0aVd2K+bHutACw0LnNDHbcqvX2cnLmWa62WO0SDbJfUUW75INLIwTy9xo7wYXRPt3YPA6eLis8/o7iyR132HH4x8DzVS8t68FoqzP9jXA+9ljoq6Q7tgAB4/cviW+bBRJlnWem5nwK7Ne9BXfiEvDwLbem2CVQ9tWCt7u2RlCAjQI3VyuKEBrDl3GuFFS+Zz2Dr/QNYRfmcmZi86jkE7fDpDZPvPQwC9wX8MPzaxCmrBeKA7hUeaQsCa3NTXUvhmhF7lKAqY+hXluFR5pCwHLli6LYVMW080523kHgB4Ch3+DILeWA0FeThPAlmZdeK6Cfg5xrCjzQVCuzEoVpEAgCoZX09t0iy2dTXUvhmhF7lJgp0YQbtOkzxf4N4xhSVnQquNhwSSRx48kx64FTT1SN0fdYU/NUOj2WcJwVJ5uXY8QIL+9n1kywraJOeQ7Uk0PdvDb7gwP3YQOa7YyZd3m/WIFzPNf3WvCOtB7bERGVSjGcUyCeSqDQvd/fEiesfi1f04coCivo3dxhz+CHHhxYIod03vdJJJBgryRCblzhWDUeCduLHr1sDJVbP9eeGepOip3fBqpUgOGAU1vu0InI9wVO1tBLpJr2MWtvXfUtiiRItso+Mgk7JegmbK1DVbwRTdyFHCqOqp5vr0QclkgflIWgHjLeI1lEDFwZL5elw3SJVCdvZXaFZz9hwzW59LC5Fh4maOHy4lPSf6QKumwGbsmnP9Nrz1qGOhJt0O6gt3c/L7VYTmh/nsEOrtMDuTA0PepyYZYeEtXlb+qwVexMi+Ut1yY1qyeQ9IBg9gGktxcZj6fSyS+WuwXzZOd/Jay8FiJ+cKLubPb9O6amzMnM3YtiQXOgv/+KCz4YnG8SQDxBNYtXXHO45E2dabuvhHAJ/u9SGg9FfF1r+bDMnhml3nf1mj2InLNhpFDSZeu33v8r10jlcIhaKM2FOWoPHwhVtM0Eozh/x0DpTmOYoz54nR7XrW7S9+F7PTloGrKBZ/dzMtjs3THdLFfL4ZKtA1PhmBx8Dvy6RfL70/u74gC6SvTO1bYNr0FdaLZyuU0xtvEUJpCqwMnX7sPhAmfGTSSjMXfInnVB3yNF/YkE7YhVfyvGzwYD/sKuwYO4jXFTZCW7ZkfSqK1adHQDcfNzFctXibThEl7XETHeOJNC8yE9SafCg2QwIbG6O0zl+s8SrmoIZRrVgR3aXNA5NZy2ghvnJhXHmobzGuX291Dm/BLkW9NtssTeSzCpYo5omVGmEom8rpVx5yBcvZ5wyxJcfghNbiE3xmaV+b677KoHB5Wco1N8GVUNgeGqJPpv5FhsqwT7pqevV4Hpu6i3WHkVIeR1POZqHBrnIkbhTESM+kRu622lxBwmDCslaQFUXHaNkrAqWtwg6NtdVAWLbViujXPErKnRQjzgmojbsjjrfjnV8LD/G6HK4ltd21nCDgEeuRW9tGREDKDrxh3vWmr/DhY/BhvVgVxMTfMdhxF+Y0qd8JjaJhHkhrk2VP1bpS2ckqwdQuFuq7XwlF8AsgF6h0K8um0Me1LCyUYhUytDdZPBVmdwYPNGQTN7tYrOdP53HM/ZSfIVaPh0qLENYN2IqbvxPqbVCNBeHOQ7tuxpfAeCOSE+cnmGWOL/urlrHThJHCCesjjlIWNouUDpJjoPSU17Psi+nERXMAF0Ulrv1K7dYuaLxM8PylI6awUYBnVY8Fjlwo8EnC1yS+bsvcVdrIpjIYHiuEy89CTGNqxb6pw4mmXbNInM9Hj2l1JRnRF5qTq5+N54nVzQ3/JvAg7Y2FA9LsSJ2qpmBZSQ3iwcoV89EhXiMyJzyPFHkUfh7GDaaPbTTZVmSnPnCxcc6cnMQxZN3PvBZwULcw2BeTP+ex9DnVjc7S7NzXxLDcSEVmKt7vRao5PKjX1B07HIx96fyWGGFvt868JmBhRYbiis1kZogu3/L8Tnn8TBEGBvzhW1R6FLpERNL1fEqwJ0d1laXd4CkOrl+b1RGt1D9fDfd/UqPcYAMKaUb7IWGtC7KOA65zxWnBuRgPUuynIr0VUcjmpWCR/ckDQlk0hYyun/HAByDOFbfraqtUkjLvB7iwlPKM9IRpzCCFl+2MflmfOEwglTjZqS7Ci42vh4llQSmytLBWSJ9mzVJ/XCSxaek/H0+uHlDT3zqVtm/CvvL8l2YbkCeU/EyjahKxaH5VlDcuh3iI84JJkJKgFK67aEkyFfhiMB8wVoh4L099/ii2m2YGZSYro+D6nfG2Uk8U/hIo5nARwQADGxcn633hjWlX5RPMujJZM8On6dUd55zu7sU7gMTjRL7x2N+PDsygfka5kUd2MAkUsEFTQoH+JsvxckDASFpILhqL4XDFeaDvEmZsavKoFEcGg27G06TZ5RNTnU9/a08jo/2k4k8t564mhQpqFgNVWeVlZ3AXAkNmlfWjil+7AKIA5/BdoquzbqtUImmsatEIdx7imovrHRtHyFEFwYKY/IvFH/N9HWtRaSaBddf/OMZsVWgjNvQexp/52JIzrIhHMJesAntA+FixKE5+uxtlqy9u84mYUq00IL+A2gFAnMFmXG4LspjGTWlID5KaLPz64MxcfRCNbXklkxUymMcdZgWjqh5DZIa3kMttMnIFAuk8xleYtJpsd59AH3UbFw/L3T5r4GkqizD0jS1SMZikfIe3lXptsCsExbU3gVUpSP/q659UUcvGHKEjo0HzxeFZCDCxXLRPgoaHD/FuBVCjP8RtSbutKHoI5pVOqZ+CiL4EU+jq5ID8MdtpYAPIOeN1LvLwF7sGWwjuN+zWFyidnhuwe40yJ1riEhuSPirRgLcrwChhEbd2Cbm0jjDOk4SkYje4GIZo1w5K4t1yQjsv9gzm6YzDMsxCzSke2Zt9zv3PpsP8VCYYxf449n72kxltagmTirzK7qP4Y0wQ2VPGOMyTI1cLuX8SZ+ALcpGVMTAdC/KSf4fPnvA/wUpH8BbOdCvnN9MzYUopuLTPJwcIxRXXJ67JC80VqLmztuLNY7Azze3dCjsKDeD75qafD+FA/UB1tl27oU5+gInLx6YR2o0fm7zGxiKmYvBKqWBccXtLW2cIP1VRoK6KuDc+RKsQIzdp+lHxAFryVNPPedeNdaX8yAG14wAdwEz6LYo/ZS0n6wajRilA5J4Zx+nzW6EfGysanPH6j5/dzJmfb0Eb3fFGxtyXDu0yq7BQYO8ZtKyaxoHqtCxoiZ4ywaYBKSDdsj2hTt54mApHXlMS0dPhX6BYDjBQrnMk9Yg/kNuwELmx4NYuiX55MNzufrXI1w3DVro+K4YaGmvRrymww8M/uMoR0cEeJEEsZLLy0M/gyVVa87Evbjp1JD1wSYvgTN5TYDoQQ3Bdqwqx+fWCSFzIURu54OWkuTj7fl7fcbhDgJsUOQOWyr+ZhgnJg+/9qjoNA9u/iEbvw2vf+G8//0GlfT+Ra7iW749vgU9z3EpxCzn5bLMsCd3wlBIo15NHWz0Lgs4QN4jqCtB51PiVOgY9j19G3OWTlNrhINJMFaOYECbeqb9/OC5AjBeBWUaGMnCdFCR2RuFIQCgdTTtf/cx6holgR2HFR9djoXZ5Et1yuzaUL/nH8tSwbNqqaZ0+k9BcXL8xocYoBu9lTiAdgnK4T3crec9Q7UwcFmg7igq7oa5bUFfpxqn05UagN8qXDE9UhDki8DoT2b4hO6ES1GawuUWQOIRash6bdA4iH/4RnPPkdtI8UGIN5K49bn07rDz1x4bGRUk1z9THKt84awdDEu2GjQn0StxqB4zNd4VwaWxHlTn0njf2WS0Qdrajl+bu9INLUIsr4miviRsOKlHccXycvCZNX0uoIqa4p4KvsQ4/iW8z94IJbI4gKX6ij41qAkl3RetTmGOZW8qqjxXBY6mW7ztzKgj670PbR5kB4382lnS2WL3yitu693PA63wRPtQlmbuTi0d4trds0kdYPhYBOPUKK7NKIPdNHFu015h39K90H8C+roiWZ6Gamb2NJbJUODtd5w6c5xFfrA1qSuOeXGibwXOrZeJnIYOr9+7OexwK+r7p+zp3Ms1DdH65FuNM6gPyDE2uUUKqVP7UBVzMB9Otc7MZNea+kG6nTejppOwtl9kRnqWoWuR1tal+ROjRWwt8V5Yp2NvROIbqhqMmmrAn+KsZYAkfUif6PQ5S52mRK1I/qJSm62VH2nEYbJPQU021UbsfTGQj7IugeITPQiY0mphqxEJR7TyP/Or+01YQ7iST62GlXEr0w6wgYYkl+hQvNw0vKx4S/zVX4iEf7Zq8o8r7yZ3dUPkOicHJ1kFTGutS6snRt+VKv4M64l0mPTu35gXku3udOuyIIN50/70t4jn06YleJ/MOz3Z0iAvD8d2lZL1j3B320rgDogzWd+Ph9e1cgvrQ2xLh6kR7wARtuaLR5oaqXg5oUl9QwFF4pvYBNQ4A4gEZG201SdsSeT+qvLGXhmyzfqqVjGmtlu2Fgl3tS/fsGRxj1CRjSgXZElKybbsn7HICENPXigfrGR6MVQvzOum3NFFQO7GiH36/Bzpe+UYbflTpPk930DEFGeJk5AQh1cpRFgb2aGNh5YaiaCHyPXif2MZ0UvEstZ+9SN73TEmSFiKr3On1TaJijSIOJT5X5yKhVVgWTs4iiqJcZqkXqOgixnESY+YMDPM5W/b0FtgsShDfc8MgJ8fwpCbVgYzgo6EJQajrtd2cbm9ydTwNaaIukp6qQgODDrUJSiNOAUC76Jzu4tGVBG45D/l35FXKBFJjjEeCjh4YpCLdtcMHsVE4aNJ2omOh4xG13O9EZE5fR1R1VQw9zJ2AZXC66WNACxJA5V6T5LUPfrbtn8THLY+PvuuCokjQEP+FFoYII7HNJiRt43wS3pq5yOHlHVy9hYJ2g6f1R8NkMLGXapObQINzhq+z7pZFgp5gTLbYrwiOiR/m58YDXDvzSeIHh+wxRp0WNB7YA34fB69nTJLxPj94CLyipk0zG/YrF6/gpU/98kXHfYxmnOv9YELdmd7GVU6+IeTGg9vK5K+v5WLBKysa5wt91DmVi48K/z8N2FOOIbsjASeOZ5U42nW2ORbvIER3f48VFPxKSH4ZczCU8zgUNrK6NIY2vShNERrq0O0pMm9/4ZtpR+AKgIezV/+WjgzBNCj3LlPnMjNdBrI0mRkZ8Xw4OkZI+BxFu2fVZ68HY7xDqUVIQeh6HUrIyMFMZr+FOHdqtVc3jxdZFmLeAPU6r3cIJlh8MqEs5UegqEa1c6yIVY51oHJqN6f/AP64SiZRPeHxfASRTpSIhtVGH4P1ZrwXhnKWj6uchwSmnV//kdrWnJMeIGHWCJBXGfd0VvDWH/8RV7btyRfW81nHWO3yqO4q0adhT1K58mL8Vf1WkywgZeKhpteDOwTGTuu0AryVuTb308oS3MZfgK5PW+WgqeSzM+/aJF/ulh9j6Bybf7H7VHggNV/YRoYGH02yRpFqcJa1Hi9BluGKTmvWFjVG/fU3JuQyMV4OMnFpUfGq8UlWp2WBnL2cgzdY+bLNbeYwEbrK66ynhQ8ajb4PIJ3zZOsmHWv3DFOe+NTpMaupqV9dict216EU+I8qbT0RTm5+hlxshZFrKHGADnhsrVLPFwVASPVmqPKfyFqa4frYyTAr36V5PSPnIU+7wENKO1NpHWpEQqEKUE8ZmvOsKcLS4TKlwMC6Ywd4aRvNeCdDlGapj9R6GSNWSTcKRcDox4KTuUvzUAW1Jo+xcyTylKTs3mLsKfAcD1n4bg5N3yBquJEFDC3fTQZ8zx06yxomdPi4hxEMIe1kA2MaA/DwgO7c+5V26/Z2ZYDtPglIQslq98MzOlo335vKsRn/LdtCD90P5lxGqzInFvPxtSrEovCv2dVynsS8p3A3ZQcIkGjobZBhqO1IWjrMYPosCE5KnZDS7tnOSDnUkJhy1dGns649GndBJbOeAbLtIxPv9M6UxodaqR1pDdVo6qfFppsp0azz+AioZoA5R1pQ8XOQ/U/d5KrGg3fH5gpIBgK+5CXHWuKZTxlF/v3YRuZbZoC6+01nw4P7WJr3Gm2CI4Iu6CI3wyHO5akLTXK9lRa5ZlJSXUxDJce/4ZhI3za1mxq00oaSHJ32Is4Cwqfb/K7UwwyAdjfVZ+rD0x5ZQAVcFD3isYUzdGpffBTEve3ydveh+oQrrBBanPpFKUa7NiP3xQJmedmXw6eQZJaYMocRSpo/uNLN7HOPR5H5jL6LH41ijaQh2rBVtVCio0nO282A4ArT3YYfWgQWQPeQIHzWjUeS5Ya9ueOVvrZhXmgP2f5dP1tQlRU1gSz+vJA+0sO5jBVgid03HfGeCi3jXuDyFVbwua6HRxrqiyVtyqWqDlfs609I4Iwf979hJK12TI+VWGnBL2rwDh6vflqi1eGFKoRyMpKtNrIf3ej33w1AdWrGqA9zm0hi+YPw46C7ZiIbW4drzxNlHoUnXQdO5LerlhoD7fGOX/UHoao3ZAStBR7DlOUfbFpeF7GGijeFV+MA/0ORQieI4iuUcX4oaAai1bVaXChe+WBhaVwqhdER5/25KaZrSN6pfbdPQ6RLUch29o2s4Hzha9DzdBQdLKtNeoY7dcW4/fzUI2OOSD7zWFJ1hF141YBvCxvaDKj54sHsXdrwZeAOQ6tmZInhaevAu+qp/ME1/K7JyPZKeIl96DpjWEirgvjqNCNLkWgIU67XdcayF3oesfJCu150a9yBuB0IXFQYPa7Mv/u1PTLcPfHp/k1x6NI39LrUM59b1nsSDFDFlkmOB3j+HEytkAXmonTfwEPvv38GadvKd02kFxu9HtLg1U3t1yqofOssun5UUknkk0yFYBQYziRVf3g3lkJZRVa9nD4fRN4Km1/5v9KhZI/Xrh20iKo1wVhDjYOvs2p96xKJgOxsN6xiO43bLhqbSK3ULSKMAi/Sc+YpN0xzwdXXfPneUTvhIVUy22/N/at+fUq9NRFsAjK0ViIempDHiP85XctTdJr3ItMYuJ6kNgHVN2u2sb1iyNBIg+mXKtH+4sH1SPSn7+LwIGzn26yTkz/44CmgOy2ZpT1EGlZrO65dM2rdOdlg1E8ej05rqrWTp5d1v/TCFxooAMwrOP/PveKz55PM4USfVLa260Ub38r6RC/g9gyTYmfUk42vStHcB2OIyXCBXH0qRpHXmtmG4UNi1aGsvuDep9NixmDplS0pYiru3jFCJTT3m4zECbjiZWOWz2H7I67CtZP4B01YQ8LgMnqEsARtIVMEqs8aLi0Bma3MOy4k2PcfgvsTRg41oiYEeUtprl19Sp0JnarfGK/43OQwCNCIl/XCa6hg6tzM63s35mtJ/x0hXioAHqSN+yAzxBzZtHlzMQdT7XgReW1QdfQbjstVptMnYXC14CaEKFhccDHZvZTtDUE+G3n6U0FRPwnPyPKU3SADXdk5FOvv7IZXPepi0H/pEiOPmZ0taW+qbZzkT7XR92OzFOEVrJ3O2tJcn2ER/YjEZLU8c4hYpiMCzq42HBJYJqbqbIn+826Fmx26PAH+rAaonH5pwiv2QFnDebMNuLMNXieR3Ja+2/lLnKvu0043cqLTv3l1pch+SHOndvae7zw7fLdCKxF3eMswkF/iTsQsIfsxaQgqq7ecpxgFukngatl2rUit17MCxXRx18CuAoY/8V8s2myoAoY2qJGhnP46pAIGHEizl24lgb/FKXNW5nc1Tj+MrCghb6hl1c598Hjt8XBv6o5yoS3Oq0Y08hL1+9qCeUfa0O4qaIQ0zFE6QGKRgsCqzR9KhOBYFR8FuVLtYYgevS9Dedn0+NGAfdYWOuEKJZNliC+a/apAT9qFkogBUPYgl9zeUxRAjFCDYGmcEXjrSGMOsHBgQAVLLMyYuVbLN7uHYMARRlPjTnf+4q/vyy86EBCURPZz2L2kMYh9u4Pcjkx7MlyQLaz0oaPSHV2m4fp/Xxzg0WOT3FjWjeCdtrlI9P5Aw8+mMO++fyUp3A/E3ry6Gs8CoFKlkAZW/+KrVLJm9sw3zOXP9jHF5liLBvjd8oaI5SY6gIjv8Sw//QgbIuC5rs5VAvh9HlT6U679K93Ex2ohcMF2uY2Vu4tkSte0lJXfpUmZBR1eaMLioEv4KBg2iGrFNFzIhJfdepOeKrKCY58leZ7SdPFmrrtFPR2PZiggkxZPboaTb+K07aLgmwAH4FyYZ07OI/Gj7iXLtZZz30RDzi1gAvP0vaBrZvGvwvwXmNhk4+X2mfmknbu9nliY5ckqSvMElYgKwxm72r7nVagqofp5g0xF0BVFto4sFCs8D6iH8RJXOuJmHFRdMQbSEorMNvWUg1cx/HKjHNptk8mAradMUjG+rzba7MvhdnFQdn/arIt/Nwj6l/uTdRzX04xnUUAIlV++yGt1CccajsBTM+MpDpqZ3V+6n/el8s6l5dSB5HFt3In0n2R9vUdz9V5PreTaXSZdK4eqn9TAdAiaEmJ7UZ8zH1ro8ju0tM4z1KPMyLwqxpSZ0posJuN8nPqDEAqoSulkYV2kPi3V/kxuWAoNhE3QB9kONywmDyDkTXZpDYPahd4XiOXL2kobSVHonGqmDoEsXOS085xy6fo0KADMegj65uUVo2Zpw/XYGU37dSRckaUI3AYyQAu70fJNtjBvF5P6GzMc5YmKuJC4nA2AWV7VR3ur47QptpX/UbcjO3al0LYDO6JXExbWxaMdsOJff06cqat/M1YCm7kwKtnYbgNRCed4Is8SPucfyGskUMg2VvgC/Z7XadDt9pYLzfZi8qn+4p5QBPXqC1FHiyfpn2Kwe3k4OMm3R78ZO2+r3EspLmhKVd6XqqbONYgKQQKoyZq0Mkss1+3uzEHlM9HAqrv/IQOzoH42ltd0s+c8WSZ1vKcVQkOds2VLEAZ7XOwwfEHdQhjO6wLouaV3Tarm6BUvrh587BviKuDrUZ1vfmJGdw89BdaHjIosvKnrETOsApA029FdbExeIKGrMV/Bepx3n0JhvJ7NcmvklgwZiW8VQLjZYIOU2HjxrxCRq6UkP6umuo0Fb8laAr5WGG3X0GGvlhVYwD13YRLcVN3KFXkilTemPNAszvtQWeRGDm6YQKoXy16Vl2M06sNS2xZWM8m2szD3676JNqfC38GW1IUFsMT0PmDEzCqUa+2OUOxXt8g3DyhDlxIYCJ5ybLPe65Xfn+QHTYRUlmBjm4pGtjPaYWCLJEZVQAMUNt/IAD7Ygtk8AX+EU0STVa8H7mfhf6/qiqsR8KiNH2+6T/m6iFd4cUXEkzyIqO6JL2SJj4YalJY/DkKkYfRz4ELS80ZL5W+XU5hsVcHe92KKuF95nQHuN89LQfXIFRaWLew3mj0F96xKhjur1BKPdXDK6yWGZmqQYZda0PVMvRrsqmUWm3c7gZdFYCqhjwsQfnrjq0LmxQivoZ51L0mZ1juJ4MycZnshxFNbvizdNjmrxo1gDT15hIPB7adYgYJ/uemAPvGwFOIb6Df8lOm3bOXe6Cz+h+22uX5WelWaMx5IfG9Gaw5tmS/XKm90kRPOGhM+QoIQrsrHLRFP6LP360Q1dObz78zsF7cvS7g70QdJgJfp+e2tLyttb+rO7jTsfWOP89ZUVFCApOj45YENZQjrdYyVdUXa3+jUOIxVMisOk+IrIT7BKhCWlNUUGzTX+GnROQxVycghpcK3bhddD1Ixw1ALVHo+8PMz5ZzOcxmtf/MpcoBYlRXFZiCQSlsjllbZNjY7OjUTXbaRfz6/LY0CW2BYePchsIzpCbYwRe4kmHkNz5r/fjE57Gqhv89V+bL3zb4sCVY+XZWCBq7BAvL61BpMMPhhCSa4ldBxT/KAnuY+3pfuOIS2kYyfrWFzWtkhw4PjNNHowQ14o12zOPRCNhuQ1+5GVipqQeuploTVzejHuNgl/eXB+lCReXb5GNNo+kZdFHb+G77LH0cXUyKwIGHTMAGAGgdGBUeeA67p2HAnhzLAUDnQzGHQACjDKn2tSccw/lm/hakI4jYi93UtCjaAw0YFvXcaWaFwqaGC7P7XPKnRicdcyxb4JFm/2Pi67NnxsQZkgA/YQEwkErnzz62zueCsmwJryN1VO1ZWHgTTJ9p+d08J26/d/jw9A6M1hpkvsuZ+7/yZFeRuqp2rKw8CaZPtPgv4UrMdFICCpFZA3Rmqi8IYjDJMhUiV9DPaPZfXKkEHGKJx+In+Vq0LrvmDt1g0YmtrLu+3alZFWulsLEiHPF2PFhdRUXjB79n6ZZun/7HgsizRtfNifHM/BiTDOoSYSbrCo3W0Ca8OFyCt81L02xoaVICga9qVihbMC6PrmY/sRGzMBpfh0hnD3HYBqDNBnKaDK9z9VWs/iq/RNmoeOZuwdZB6nliMTMFRKDoE28PpCkLWCI7LmSiedjKu0GXp/ZT/UJ2LhZ3YRMO9MXfj+Do2Jw7sJ2ANS4gP8HROy+kMEUxvGWchX9Xjzms99Ql9JN+29/ZoMfj9XP2k6XJNf5dVYMhwHXymzc06qY9Q3171r5KB6JDxLRvpH7XVViI0BAvdgm0Fg5TArstVBpHh9vX27mtnUUovYc+G8dRh/yykiIWsHprcy2gTN3sWUKRkLjwd2SwUbU3m8eZyytXbLeGMO5fC0mWPvPlmxWPMrNNe81nNwtXn1kFdv3XM0SHeG8wEo6h4J6ozhgYwnovFkuSUr3ezgzc59OKV2ShvZ3s4Y3Xut2SRitGBeuGS9vnL8zzSulWNmlKxlinnFZwNBA6X8XTiKejkPwTAiLfNQUONOoy1Re5PCcAqOjRCiq2GTS45VZxG3o7WWBOR+SxM7lFo1W7e4wn0e9kBpCUios0adKqca77Igz3sG4q1BZD5QX3JQO7dPR4ZEORXdS4lVQWbBnAPHhfU4WKxGnamD/FLUgSeOvWybp2X7yRva6cTZwYrAGcn8e5F8vzVb3j8Th8dCmc6ufV12HUvZRE0Wi+3NSQsb0w76X+MxdqWl8Vauy+ANPjwIC7QpAON2siEH/VHe6yXBxy2DoaNRomMMRGe2rWepaZmKfvsAnI7ezOwuPIURkqmBgwAAf8+rvCCJ+Xkq0VnPsnmoQu30LuK9HJ07WFWOFdY9IhGYXNUM91z+GG/VhhlHQC3r0Bf+uf7AFW8/ZxsufqYBfC3VP/oMbXZwDx4X1OFisRp2pg/CM4e9Z5Qtcb0t9CCrfdq2CZHjF9ClEl+L++PZeR5E1d1H3sWB3r5iaz1Vo8zvZR4nX9pU+t9hfQYIsafL+FmsfF3Wx7ZLGLVjdeUMNB8WV8lUy3GMvOg3Ji4qGDOcZ2jOdD/aZep4tcuyjwXQs3cIx+pC0LHH/f0Zu8WkpIayjjzqrxXcPjMuv8fSykvSDg6QbLQEFt4GWHmRegsnR6MFUyyttNs6UJYedS5kzpa9uXgiPFuxRh6y07LHqXIaOOQjCoonlK5l2pLBgE/86LjQiezJPORzTO2IJoxWdBHzGfH2siy60o4VObKrAwiuTHae4menY3JrgkNQnrtNkBm/BxcnNXXu+y8UEHiyA7QIE4BiJiz36TZ30Re1Wl6+ul+FJsqoEm+zeqPK6ThCqgQ9H9FB36CvTjalGSoO/lnd+xQoS5hTvOtGpzuUT7FfIq5lcjA6z0R6pbWVduOguyYaWaFXYA7dVHEPuk7s6NTrmGJiIttj+ihkI3Yxw7SJxxDHe+LPdSdWr5PGfEXX8AnQShd/SNbroZY+FGMArKUNrBrdRR8S3BQeQIZV2VfBYzsreeL6LR3eQGSLLTkpn/Ck7T03Y/K917XJe4J5lLqwLJMqWc2C+b1YeHvfsW9YfASWjoVew+WhYD59I7pawi5+bA41gbfs5Qlw2aej5WTM1dLvecPAiqivJJf7mtk2ai/WPXA5p67CBvAWQ0UWadBoSWat2dQtSqHTNjr+IJNHQDsXyL++59GFfSW6N5zsdDM9dnum8EA+uPQ3RzrCp76UGlsx8Ni63miQB0gM6rW4Sn5OWWgEsLhs7Vakc6oYLiJiovFQdDlr2R106LFjKRr65zFRgygtZ0JGxd3aTXTCC6UODWRohZoRD3tow8PGSsF+tHmRq5rLuzA5I4jLlC9DK1tmxPdeJ4M5AyCu2OjK8ZMW9oqufQi1HQb14NDYTIzq3o/rkWM7+0LST1XxjTjP0nMjDUjN9Y0lX2376naxc0aNAAqaH0tKMeCRqESFjO/aLD0cfqufwNgp12HpIT5Gv8wef90om5TkJKQBpWqzkQZ9VObJB9ZWyYLUvMLZdCvMPWdBbd+ZoaQfBDGzZyvFTnTYeaW+hyaOrRLPI2ABLUAZaTWdoyK7oxeCO07a7qTnI3PcfnojOcYDCdaE6hR6oJaByHhKIsDezQxsPOsWeWdv5IJ+LwQJSiLA5e03BW2rH0Q0YEv+xKY/+IsR+cPIVqdgqkB+bOjSouTzxcEsJ7Y3OxGqPkRLpAINNHDRWepn5HLEhnC9uDWJ+GcTDw1hV98AA7bK+3fVtowWA9/ALKtcfIgQnKDGVExKH5ffXiZF/OZF2bCZ++rXp7PIgNMg8eXwr+cw44tT1tnh481iVChzMPx9EDJoI3PcfnojQ+K7//Fk3lsitDng8CyzfdbyoXeWnQwzOlqjedj4ms+Rt4La5ZKmC14d3ipWGBwBJ9s5MuZVimXnApFJa2ehnIlGVInX6rTiYlc+DKZBN+7Fk6LALJlG6OSLiTDp3gpVvVGkCkZAda863BozfT6gXsiOQNsKcCrg+Xgd50WCDM/76b4yQ2SI0Sfo7cFD2iMjeoeDDXJMXTZmRL5esF84Ep2C6rlM+MBG50zG3bdvzDCJUItNoJ0cPThk/4F/L1YSgPqp0oO8v5Duqi2PDbpwjCGoLx0UQ44FMTvKI4Cxf8Hf/pC2xRqKWcPaqLY8NunCMIagvGjrV+xT7HPov252pPLAnI+OOzmaDWvpuxI6n640MROmz84WZeZkjdECB0zMQDe+QwpcQEwXRmtW6nKyULkoQrkpCwZGVMjPRJU+NCoDLzTHTwkZb/imspvawy0NhY0bAQ4fUzQH4d+R+JcKKdOr6Ic4VOdCp8iHOWmSzYxnaC8KWXb2tx6NnExywbasl75f8xpc3pObkyI2fJeUNpvNVKR51Zngw6gtXovTvDtgZps4BfCERN73+AEZR/D0rmK3S3/hIQMTkFy24uRvsWh8371Tj+Mtv0Hdu5UldSdiOO6t99anvHPxnJi9Ba9d1b4kTHRSDm4S5enUoFs7jjrmWLdlj+wlQWSBGZTyCDPs+L24AnkZ9ixJsheiBPRr0h6J1WzSUmIOZKtP5hDhvNXsvL2LSnj8fPy72BbVhi5K/MiN62kIgl1GT77g991ng3Bdg3B4OD7GISJtZBLbSvYL3WqAdJ18ueIsAc+qKh4NvkhBKg4gJ2nLVyPo9l6CHHmfPcAIhrWVYf3L/PBxLdq7vN+HINIJCrW50+8+14esbZgA2Vzv0coqlf7m7j0wHmiB8le9WRuFy+Jy9jgxlHUzrXfY8b8h3NHoebCxu51HJEBB5uPm6P3yS9PFBl36/HR3AEeapBfq/yB/ZX6BdSY1fpOMDRXWajLZs8Mx9a7vz7ePKIo9LiZCxWcXsv/SM5jvQlyhj9wZXKv0cRAPs9vShkhMamrChWUOprrMpER/uM1MPlJvUWVcGhjEnauQRuFusAL/asbyUB0hU3D+JLt1NEP9D5AUjM8zXjNYIT5bGWaflNZKUmguKV1w/lDIDju15hGQOxXBYAE6DKjShUPbvo1yyaftQT9Cy6d+hr7cChyOL7DrsGfv32Amvpg4fKs4d0smEj+579JpTZvhHtcI2GA8652KDRb5BLbdg1hvEAlUqPVhmO5CoRJGLA2hv/e5eBe5Wrosp1++QrMOHnNjUeTrfEi/Y8ZYN/idIwNzH0ZrtNd2LqZJ+dzVIVygGvkNzcGvl61N19Syf9J10N43Pm/WDrLj616M/EK5tevA+yM+vSKZC//tzY2FLA2kB/EqzonmdYCkYu3BisBBXgRQtgMhIwGk4Ij3gODcbfra97K8tRv2Vfe53fROkGRMasmATYs5uNz98urjcoa0H6/ivZ19j0iBVkko88ruyHcTPof4cBEmeEoxya9C8ZaJ1Cn13InCJ95Ek5rr+wcXQWdmIopRAT+6bWiq/ZVWCcsWi8wio/dPDBKAszPQXv6U15P98ssF5PSjvJa4BRu32gfui4vh/Ou2euNsVVHp2G6xRVcpJ2sKQUAA3GyiAyU4mEFwgUH5lLuvfICYYXymre27rzsEhdMVZSYOHFJWklHsJmq0Y77aKdBMhxhdhJ4fvrssMmLsBdpxabkukVHeRWD/rk62Xfc1WYwanQGgahShszs5sR0zpQBMRI+AYySyqWT9tryHq/X94QZ3aEAYcNeeVb58O36XhId3ma/1ua8vrj4IafHwRHebEXiVyFI6xLSfM71ooFgRTosRgpEoDdiTKAucec0PKnWMM1bj8motUHsOqFSGxtAVDej5367zqeXs9FZ74XWVHVtaJb2gqnYFurTWqQi8Wn9AA4RizPc692AdTpA9tC9QwooOS0Pf19DyucwrhvJEcP2dPpS07Bw70UZVt2KaJham/pOrm8jrS8hLarBf5Z2xcUYOmEI6aUwlGOfEITs5N8N3HFF7/nlwwUq5O67AlLMSGLV+zuOXoosSU5OlBgwHnK40MxZIGPuy2Ti9Sclj4xuHeFuKpfEDeCa68aKk2NgzmxLphaodsW8cxRP/c8vXXWKQTyG9ZLH+9Meq6CoRjbBLsck6YaXwybQqau7mpWaeR676S5bhj+8Qm4CKfD2sZHCs20LuEziSabihissJK8WVyjqqWhe6NYHcAojWxgoBAvuDaM6GyIUNmGZqYiRvag5lLbpapgdL3QcbnMN3P6THOzw1K4JTBDXMMyWH3CTH8uOXTUFMIC5dFKuZhUiZWbbHM9+Oqswv0N4JE2Rs4W4ES43lnyKHobIgk7sQgpYA2XdXNHb8UyX2/Whu4Jd5CHaQpz8tu5xtvNuUyc0AicbCUx+ZNRUMJX/+K9b8h6vNSq5ih100en4tcuRs/gR+AiJQXWlBztPD+bCrLY/8SP26QhJ36zejGbjKvpaWlWdJwJi/oYL+UIQfl8ThZaWc4UiH4W4Q9ct83sNLxE4tX6kMXgdZCuKxeXlP+gJRcJSI5Fn8kSxryjlkOlO1S9kRlbrMTSM+s3G8cXhEfJ0XqYUWJQutyvPjQAk6lF3F7HIvGYC3XqcF5dJUe1smoKG8iowY/8UcIDSYq5oF3DRZsYRdWnhNa2CVqm/kWrdYk0J34pM3Q7y7Fe1d9+bFmn24QZy+6Qre/9KZw7wP2ssbra9dH+MtRa615Fz5ul0nR5hHBN93ab/3rkkjczrCDgmDHziDoHH1ClTEwRSWRY8/PR41MvWI8JPBOCXCoZ2io2VqMng0iRBEgiTg/VyEyWW4Fb8C2PLE1JZcq0zPM9DM5HmdsGGQV2Ju9GX3yqEJOCWgYcslmn5Pmmu5vULnmrY/H+QyHcRiq57HzYy58kVkubpYf3/isfC2BbtUwJsKJ3kYAnqozsTQXVTFagXitH6AJzJ42LbE+TuUuVG6C8ql1tCf4f1Q1lfit8poOaRzPQXdPq8uQygIW/UK+CDffy9sLy3Ks78+OF+CcKgYSmm5FJ9LXiXBCDLXf/mJCTrlwymI6maLyBEnpvfzCTmvb3SpTfPJ/F1GryJztX3qL4aqZDcq3Zd2kUBXvK5g25QJMIUWscahBnoJjUi/efCgtv4QmICi6pLFor4mS34Q+pl/voTepMJ3drEQiUj94NekUNjqOAg0oC72APUGCRgQWYe0P31WjwG88EbwXeVZBR4Na8/RdEA97w9o2w+7VpqJzaje3Hg0lIGi51I2OjcZSZETx4Cnw1774jDhIanq1zEakFGaKDf3tXaGFewEocx1FXbFVNHX8AE8lizplMgRvOMiR6ko6wSGuTsBj7U89mDjS4le+7hrkVevy6yNEc8s2fFvhFP1u7+36wHIAYpaHWLcza4/IMOt/RAU3tHJF12abJjQTilJZ7Gbb/EgZXa/gEpJ+ksCb5wBLdnksK9Jvp60quxtkBkVgxR2SwXkyhFwxvpOn0YL8Jts40bquWl7wYTG+CwUBMGMZeb9bxGarA99UroGHzLZ4vCvFoSrzxJNyNUFc7Ydu96jjBUAHk6waT49Szosjp4KtHwXksTxBO4T8xEJuVS8WmDmAEh3DIObAbnH2vKl7PRHf6RGgYEpOyqBPtOoMOzO32YCfoAsqrTU3E9rZNVSb+CGkNt9a9fCpOUmaCQ9YJ7Q8CUJIgb03u8mSp1zgYJqKVc2j+I7hreM+i3WWgR5MhWaLR6sw05WBCnHTSCnJI4eT4DAo4J9ABc4acsYDZQW5EIlNz1qUMulsUkNbrQHTb6q5z7dc+uzT8zuaShoy2zECU6mXzV5V4VeEKeyB+ztCskP42mmhELMO9tik5jkci59i3A+6I+3HNxQal33RefGkAzbtvo2u8MwfPyU0mbPGhAamLQJtORoChYAlIb7A9J9dZ9mZ/gBGUf6My6oqGeGWC8Xxwc1bEeKN8tkFLzS0b1GBKcRjM1vkRCGjN7swi4SJ5aVUDRwceT+Oq/DEVJl2TcUWriHyA6fjDBOvonxuSxolJZx+NSpLzYpHTud7wwJwb/IvHjrtIjdox/Dbvwu5KS2kwH/UNKV76qriO1bP3NQx1c8aZGJqv91phDGueg2GEKFvrc4vVP2+EXEKwtKUZ49VN+gHxE1+JsSgklz7SCej0X80gUsAbL+NyJRf+hleKIqwmyak4JCw/3Y5yZhaZNyHW2PMolO3KUeGDDkO7qmd3I0d3f15GrLjqhTuAw5Du6pndyNHd39fGDa3HSDkB3Xko1EBiH/O6QMt4Chyk82SDPo+uyyZhzrDt/kbdkofCltDqpHk5NfcVnYiHqGKvjFTdvwu4DDj6Q/AduKntKBb2OppxtH0uizsf19mqTWfcfrYSXh7Tkrm/91JzkTEN2p5RZryvx9toWxsHfzA7np6zhg2qOXHGpFFHBlURdk3ZBVAru+FHQo/HxCg5XGDipZN6NxpaH2CQIPzRFBvrNq1lKZ4VpZ2dfvWl6s9TFd7qg8EjFU/YxWP+vUC3Kqa1Rn0x7+AWVTVYxjwaz9GejWl6EkD53blb7YbubHc/6mwMAZxrVz8kMZuxIgfAmMMoXRDaiEbKpkYGRAZgF70sPJDegpOGPXweX7NzZ8i95E57MDPynN0XGmkRZJD82FfC3fEx+WxC6I/pk6msLyvAcKhKRklP1SUumzkVTTYYD86M1xjchR6f8r6D/kBXny8uo+XJDgIanplr0Wma9p+Np5ulQ7QwiCc+FW/KmX9g/k4P/C7hMiqzZBHIwTSnytpYWByyXHxYWa/g216SrMdSsmYts84kpKqoZtwao9EwurWuVqhHeJdFfsLxN2puS3vLmw8uDYM4eEh2qYqDYRXL41tpCrH6qtjEvI4SH32vjK/hBexOKo7sI+jkmaTITvpZ/t3t4ujBrL5wLL+BkIqnIQiSeBhIdbvB2/i+abKi6OV6Bb4FP33eoR3MDokAFMPxJVPd1/WPXexqVMCADQmrzFU5yCd/QpfTs0EGDdjMuEEuKnC3Tc/PfPLydKev+fhC9TKFX2QipzKRH1IEmUkNN2b98Y4xB9Plc/cygeQKdAX5BMnXbKvwR+ehsmAyUlRyxjjCAQuE75l5axm+ir1U4OMdQjYaZuLBn+p96yVC9vRX7mp/qncGACyGww/6IIP0Zb59dU7Un/X/R0s5xwPJg/xpOayN7mn4Df5HAyKjTTJL/uGxZDhY2Q/pg1k+OTitcs9o2a/SVraIkG3CEuV703H6WyyulNWRSBx27/VcgFdtGJyNctC5mEhE340MThFVsg41fXz0qjhsC/HgylhwflFouzcx4Bslq5bOKv4vWjnumorestZMYwJ+WiFnyTlDji8NygUwVnYMUZ9Y1hbODLmuDzmknXT286Pkh8yQ1yZliTWJyRPFYMcjtn4d3XdOtTsKdfHXmuzYKPSvBBynndAVc/EOp0i1ZP1SHCB4utd92IJtK+LHriGBCyw3ta0XNJ0d9c/vnHx7AKLw7OKyeDo6CtXVrXVxBtd2sd3/6JE4djzPLW4LvlC3pkqXThHx//p+p3ywYevWtU9omxaB5qrKtHVTkescq8SU22aUC2KW2LvvY4HjUVpT6AwfE6Y6fyvmEySz2qL9j1UyHoWHXIvwpGM+WVhCxD/71XIjD3V1Pe58NK72l5cJYy5XAymS/B3r09ozXSJqu08mUIty4UE4aiU070QlORVv0yeHSpzzd6x4UUesbddwwfsW1KL2oDL+/mW0sSnipb8tFvdUrDG03JRPt0bvaQ4v+su4XG/FiVFVzDChy1BX99eDVpbom1V1FKCqdqP3uu8hH3xmj+HXAvjEmRT7urcxgL205Ovv0PmUKylX+bAo+X8eo09jyR131jAvcx616cDF9dw22rX58m6aVAANu9icHUsF5FpoxN3osV/6GdrbAXlCHMu+uB7k1W/7zBQDOYGd5+YgJYVOXJLNXMacdr0nvSx/YtIn0ZdhthRBVkG/+nQ7xO7QzWpXIGTaeDIWrbGeckjWlYChLeoC4y8TUOj/l9UzIlDrCKqRXyE8Oc94bBaNVPjf/AuvltBjuBEmPS0Wvd4pTxQcxgEjQeEWXzICByxd4WEBnSSvc1pfHuR4nZoCk2RkQmr82ucNwmZ6xtwsIpsJCtoq1KGtfwBWbxawbZglJ60lRQiQrocbyJpe4DsGfakHdOXmyUXip9JTDavvkFtJytMmEGDJfA8kHF7Qq8XS92qlGKPCkoxPxnl496pnUB6JgRVzwtTiIYiOAv7LPmLgbNsNtxVabIlhnxyGoliGtAwLew13I1xu7dMyiP//KtfIOmw2CHJ4VfjDh0YyyuKx6XjVNtAw0mrHRcy+fstIUhZA9VyT1aDdRqPZpfB/nrzFUS8pS+7/Wg56jmVOl3nAZEmeWAbR3VIQFTRfUYdQzWflVQXwZHK7K6jFyF+KLaMymhpbqo31KJFWsJ6z2BebaAP8yNxgkCf/JqteGPsV29OvsQ/cRxXtRPPZOt9iaOhyEgRBCaKKmAG/GQX+ctcF95vH51+g9R5Q38dc96bisjpprj4aytOFwZqJa3fKnIV4lhUyQ4b2qre/0CaAxjvhsjxKX9122G2/ES30wDESf3VmKpklirajwviJ6iw0qQUc+H+f0BJDHdp/z3+GifMnwALLj203DZVlM7H37JyqppmvnY4bcJcHLlBodXs/RDqBlmPc+wdTtH7ibUBqTJ/sRYWdjQOu+U5CTFOqIuS2FHPtw8+V2z8Cd7PPSzT5tXCFr1wYkpC3siXJX1VHPpMoRMrfO5/tzuKcYqNKFjaO8xyRFFXzD+cgTmO9J1BFevTHU6OBBYALiRDLKBK1nGZe/la3lmDpgYf+en2/mHyI2CZCyJ4Yz5rwnXtv1kQ8CDmi/ND+BvpSfa8ufz/SEJH9rOH+joJQrIdzA2uAm3c8XRZz0I294+5kSRLBYLBWpbIstlXnAAqUKGG2O+XTd5MCGeaowxMelwUMwuJgtMjgXjWsIwsuGrKM76/EOSQG/+7uXSRQUaiJqK+bSQReycQaiJUIcqV6n/T9kB+cPdhUGqoLrlEzmPtVR5mMpm7S7o0iLHOyfgS2VcQkTKKyZN80ZPe4gFyLbUx2KlvPrED2OjlXabjWs4F9gQw3dAOng8Ls8idr+qkSlGebaIgdSinyqeNvNQ1vqiY1RVirDQrpb3fNzN0Yi+IJXrKdMKDCaA9sFkvZ1LYeTy12xZIobHh17ud0YCNBckXQW4kMLfhO3obuuqlzNIIbnI2cDr4xX4GPZy4s0WPX5jdcNkIB9xVRBphIM6rPJ9DGJqL1mqMDtYOQP7v9t07m1U8KYuvlPAh6EnZAyRTuz+AkbukZY6wJlmjrKqvbnw1BGof4op3Z/ASN3SMsdYEyzR1lVXtwj6KxgZduW8JhNjByc+CDQfQzTW+FZgrjxTzGJkqRhytmMO7AwqyK4VyUrdNQkyj3rT2KZ9DTbVmp+cDwkidlJsp58GhlpvtvmwEuIMtpzi7Y/G9UtAU4b0YcG3DHcPdAaZbEoT1Ykoxzab5uzj4eeCw89vt1vfv31cC4CGWrC6Axs681f8vllOvX+gpWwg4i7ERF5N4leuI6CFG3wDCE6yXosCajAoElyFu9B+4QCzMMzLUoFXOczwRsT/Br9Gu3nII4cQ1Kdr3tkm/3jHSLp4tozivzxBmkc0VGPuYwHthm2yU+Fu/iM3yB4wSsyhkL2Iw66RgamHSNVC6ZjsUAGb/3kP1+n/Lo4rlx4c5pTX/CUcsL1AqTSHwdDAz7YeSOv8OQyaPDhP8rzz3tQgyvIJhb5FsyP1z3TCjy1Hcj82p+eKIGvtZGw0siMqM7jEKCjXAeYwwWXK36p5Ggz7bkieMEgVyTOi2aBPtGjzoLpgg88uYHQrKyAF4z61Cn/BC60WXTnHiJeqOB7djqTGyz/eRPtYmwQX8+FFTHQKwedDprT74jqIhN3In/xViBckqNTDr3M4+mY1bYE1B2IP7A3vEKG05st3DpESgf3jAxAkHpaqs9juGnEV61deLceNFUEDw7at8GDblX1ehbDnIkjM0CkMKUEa0RXfkqC6T/dHgTwO4naZEhR6J8/rzZhb4yKBBlBPWKAY9p1FTCM8c97sBfZpNnXLEsd6czF2cbzG5qlZJtMC5J7MidDy82SlR6LWE5GEbeaiCOvL7b7z7Av4Z7xh7YQ6MV8PFYlvMDfB9/avAiO2sKHip+L8s/bRWBdc4Sr3DZF1hJ9jnkQlARawbL2njzGtNeSFWR5VWmVJNxeu7gTRPNO+r6AhbyC2ZD1hSdkNecVADX6YFRLN1jncWUDR2BeDWPt8JC20ord9kmEPczRj69fcrIoSlREHDTGApQEWxpqxGgDyFom/4KiXH1ZxsqRiGLFJu1YFgVXhKTpkYR6J2QoDLLYQYpkWYGp39xZQegS9kDMtfY8SA/iVZ0TzOsGXEW+CxP2zp+0E2JoGuNtGSVsjizTiB7IesG5rrT0Sdbgjxw0V9jyyyqsjDova3a54gFGw32QXUHCiWuyGiYtsDh/3utsFlULdWcJxF1MmJKol9g8aDPj0RU7hU3D9mcTLOvpWaJAHSAzqtbitoHewRX/a5aLoWiPdXgyPKJcJdoU7AWnED2Q9YJ9SQS76ZwGV2WguRgeCvQDKrj0NU6z4qsxHRUpxlnowygPjp63UhVBSaA2/BEpm8WobS+af3jYh4T6YEvdibrOSS1WreXsEcG1XFVMNt344Q0C/No9rsIUBC9wpnAaSTfL+/Ymm4gE7PU3lssByrDTPUdJl6IzQvXxIi+DnQB93C8w+qQOpTi/gf4RHCoyhyzwpSIqIHeK0nswX/HvuNca+zje22UHGJG94chjvmTe8+Zrr3ZIbRiBaLFIplyAc9LBxvgbEywQjwHpAUCegUrMGMqvv6kcC1p8aH/uPKVMOFwQ7pOYhePQ+8DH9tb8M9oTNeA+pPSdXdNvKVgxSFu4JD4G0A8JHgYwbPnlVyDk+8Mwg/fZ2b/JSIe0/0K4q1UIRBgtG7gMWOOefMgIuanlyZOfS/TuNdHAlgaLwNM5X58iBxigqM9X5vUFL5C3J6wMGKdgLTiB7IesHBM/pTXk/3yywXpfyciV5mcUy+k/mxQS+vBVezy4S6jtXTiHSUB+LTfeXlsyLuoYJZZSAFTpBZUn+YkyDaAzOt823Rk/+hhtw2IXRAihSP8lDELzHLbFL+7tDJY1NK61kvdUjsCwW/1YMN36YWudsiAFnJiWsCoTePmIQlSkm340LapeXPjEwA0C2WPTgPGYi7FabAIX/dEUKf1Il3m0VnX9ezcQ8/4PvoQUFku5ORSLhnV2LC0GgND8xS4ru/S0W2uJDq5X4dW9JQYvNey36Fcx8J8K2xg7kMItLpte7k88QIQIQPBApetFCXN005u2RGSA9wb/3R+b8BRvXoEzlSEuFDToLe1NlbwAVejgYey8G2PyW3GFlGFV/Rq3J6+MOiH50CI8pg98wSxQvfXZXU/SifOsGD6tY5b7I1XY3NeuqTDvdAR2EGmODoVS2A6q7EpQ92BOtHU8h5PwEYF/ryuVrtFJnYWXdiWoA0Qs0L8Yp8dxM2ffJEur8wSHP8L5C37W71rH7hI3f5zQqnEu1iokqae/56u0z92OPPSEaja2Crbl67CJsG4aceR3g1Zt3DCdWIQOxcEHdIP+jy2JklC7qdu/Hf98OByl8Om1AJD0Zz4UKK0+DZTlGYoxKcXQbgEYBegTWMcGLWVj5Rix5nktD9niBHNihu+WqpFJtrLm9pnvttR14+OSk6RuImyQcSbornCg2oM7Ju5RxlnuQJVM/Mnc3RjzD3uKvMJWsYZ74ppw3UNdEcIT/Uhc+Gy48pGbllGX+qyiSd4RpR3DElxWUNPpyYaycHwYkaG+zIDBOj1DlFG04tr5Wy9dzDpidFFbWCyU0hbhTHnQaFXLE/barXTyvsTfH1XpZUPH0Nzx0nKRnQnI86IlNAlYRtpHRJUHWqLe2q6yuH7t480S/KI33Hlnbe0SWS5uF0PqJ2mvjnsjGeI0HyIR8pIh7TOxyM6d5n94YCc8w+LwC0J+w2zcVnBwRUBJCMIEH+ipFrank5EWwl8nWwFRz/+RWCnpvPXDOXSGo7n6wWnE83x41FoeXr3XoJLuUfhLMDwMtT8h8Y1YEbzaWll1Ab00G5//lxt+e7IymaWXdzT3JZXY7OpP9JXP/vWLQM1+gKcMWRVt3JsARgc//rZM7pTxMXBCGXE2PLc8QamqR5VlQp6n7uTVx+AKXXcP4O1OcUtHbBKAOD02BXEvwj/0j3Um1Sq94MJfaCoRJf8zyjLQSvn2P9KzNZo0yjX5ASe3rHyggayULMaGpwnnH/DxgNUgz2iRIkP0g83fyew1w/lJh02MRx0mox9xrPIdZr5lWJzqmH/dIU5p/qtIFyIhX7obO3Hl+rClPVVZbaYaZ/33Zm2DjIcpzP7hBTp0UZ7T0KTdwyhv/jpchoBc6eEUS/PQpeaUCpxR7vrfLP5EhQIjClTxF9f4FQc+7MG6BQQ87HaorOV0CkApsvc6FenYHFjqUPqA78F9Qg3ZPJuKdmmrtOMlt7CdLw6/4vBfW9xrKDEGpnwX/plw8XaYRUSO4zgkKqIFAh2srDkt7GJDI3H8L2eL1TkvTgvC/hQ9M5eLSqo79daExx80tmA+ilW1uS1MiKxHc5tbn1zN9QwmjY3bPDv/zhakyrFTEY8Xl69MP3NdPpIGsxMvk3r+9GIEJxodwIINpvpseTMs0js4qC6RXDkLJXJq8YxiNqKuuIXSbQLGzQ839pJCwAAAJshfMcxbOhU8oRRjHiUTylc7r9GsR4AuNgZWF+mP/3sK7/861czP3Kl5QGkqTxyZci83uJwI0IbJdvc58TNNnSLLY/W9Ucv1puQoKHv/fNnDEFGtqnVcGjJnW+3j2U8RjVMmEqvD4LdixGHz4jNaavF2Fu8e/q2wYVbzgr28u3oLrDNnljmrkBJMsV2vD3IqXEgVL8cpU2ZTw/YqG23Z733wLTQHhauSy3oZmPctylwOR/w0DCieT/6e5/l5cOmGWX5dfchWyrx/OK8pzh8ZvWDfC+xecob6xXPH7drmCJJdH44gEcNzpaNLyc0JruB4LlZcJNoGP3g3u7WOJ6RMEywi62Cgk+uahjIJHUpr4okmrr3fWoIwLOPCSgIJexbmTV8NV24jM/18zGhkZvkQaEMzh9uh+a4ZsM+civSKdesNiJUpB7mjJSD8KE8aK1f3JbRTsuC9RjofBzwnHhH7IIZXc+IsB8hm4QQTx9vgPlUrjkmt0+IdeSuQ4ZyKBBDjhUQb3sq+0pQ0vc/+dYpD73iTdfKWwTtpcbzoBXG5RbE1xcovZ7d6UWUICrsX59dzFHc/WC04nqRsOFSKX51tnBmLgZ3YOpLFUAKAyOZ0CysRYEH+SfeNtWKLBhufGETwq/3XxJWpIXWKqSojjbR8vz67mKO5+sFpxNvw0ARxIhHufhiHlOVxs1wM7sHUljb4vJxnwOo+gXPoFg4rAg/yT7xtqLmYwrXjYFIomgMsGVcmImqWTHt1hbXU0uVRqBIcKQzUdi5YxbsD1cqYS4G7wj3e60TRMmJaN9I/a6qqokV3IwiWq0ppRApT7cTIPdJGapahVovNqHTOt7CrzQuAkRV/tnemTaPfyszgOsp56x6rY4uH+0MCuLaBbALFpivYKXoW8PEDjgEmmvaBrAZ1LmGs+tNpfPQ28OZDsAPzopdg7DzPeFGHihm+p8m4PCd5J/CvDxLRQqosXV16l4j1ziyasDSrfNfDf+TFAzTuuQ8I9ff3FN4GuEx0xkgV+f5rbi+KpS73+wDrwmwfe0axAbirXxcfEnUNc+2XBc5eyWrw5Y0RBXSH8DuqWmNis7VahXELXBjUv8GRint3oqIRUwzr1sD48oMFPGuln5YQDsdAsbJCiFFg81aaTiD+q6zeb6TnI9OkiTOmWfGkN5b6gH1MMhglW9wWgSnERn7KfY9LLfJc5Asw0aLhEkyGFG4Gs9aJ5AD5kRQP0OTOSTVKQ2IF934v4go2Sa85Rp1gwmROlWI9DQNWmvGB+09GwbxqXF/m+iRjk8QXt2EXl3hETyftzzVfHKl9GE4z6dyWT1Gl/uT+p9RPOZLX7jUGK53wi8SsB825arB90xiGJRoQzeJsl75zAKjwo1Um3sBnTGeXMrb0Xjvw/Q4l8X2oyWATntaR+Tvbe9Ar+gBU6QWVJ/mJMW7BUE+QxgZZ/JYVNopstF194kMFyXA5KnSUw21hxfkm4LfbpbPuSUznMkcxOrtq/kzY6nBh2GsdXrdT4RAQ9pFD6dHN8ZRPY9LPCoWPytrRRxFdyWsjMpHNHvmFC64rrpPv2TVJFhOgQ9aPx0fXKLL85s5oxvNPe1tp5JCC0CHhLW4SPZ/0ejIKBiYZKa+c8Dy7rxemp5QP77Yw/0CBygQ7UIhoNIgBhkDprXH1Qjb2GWGgCIpJAV/ZjIvH4+IOyg0lG1W95U+Sci+vwel4W9I8MJQ62BqSEMGQC6sk+fvnjHk19sbiEkz0z3CgmfbK9N7ro3jLBnlLDY2GvFeq6YiTUnoXanIb0ZOy8O24hN/rQ5eWAwrHgQJaHdUjsYBKoH0TJ0yckQHCsLU9ZiQpE7IbJTz4JLJlV1Tg+2kEpO58Tix5sMWRnczL2k4AzDfLtGe82Rr4+Bxx42Ye2PRmeQUVReVJWSj8j9YmzldUY5nIBqzfU4Vl9c29NXpZmhG8sTca4o9Dp1hYy0E6/55UDXE2JLGwFYVFmo3an1C9MXOetHkqzpgKdYYrM1n3ojOEgPyOT4gzLE2nTwI/OCixhi6vImVVYFNm6mhV5UgdThqKdJw1ElTbJ6dbv2Ry7xHznQbeMZlP6Q2h94PDAV2EBoygw9KorxtmINBtNIy/jUKNmztkj41icqCQitZdLbxzgPwIKgzqN9IL5E6mWAK/udPsM6QVFoYuL5YeC3kED2BrXC0/T9GiohxkTCKYE9Ycze2QDuZtTnwgtNIF2TlssvNJK9LJJL4c5rcvxptj4U3/NumegBBG1KEiO7cxWKSvraJ6aeUgs+PCyKwvPq4qcODeVRVFY6HfsBLfHyl3lkvzO/p+9WB/fjo7UkASLY/XhGA6gFPngLxXezauzIUl8vODcR9FFLUYvcYZ18gM6a6oFK/7kNH2NTBYx35Ctw8Nw6HLGu+0ePHjDSIMap60i54icSwcdGKq0+ofw9JwxftVWcDjfyEKvFyeSfOSRrSRBWm9OmlyNmZkfYPIKMMV5zn47UxSCQa8A8leJHH+zm1qMQOcSgowQqtu4bIGVZmlJ77E+mZ6ozhnce4dQ2qnwmh2bch6xlVOwgWn0zoKsf2rt5bFHvakICbcHiAbdtLMq7/gOHY+1lC9dtD86xelYlnWvkNf0HHqXXQS5mbc3yI3lYnqhj9YJY/y/WC6uhL1fT63c2XCC7dhwDOgKuyrbRrDyp+9QEBS6cd6CjWRBhCx+qXEX27t8uETww2o0lsFk8qV6nk+Ty82N3ssawaQ19KxEbngB8sAOGA3i85YcTsvgmZfcBPkj1Byy3mW2kQflsAl5LE8QTuE/MRC2kS89hvJo0bLuEYj50Kz3+FvHce6drSiGBh80Shf+wfZzIo/gqAOe7TGYMuaGmDeysBK/uMJGM8eFdjoj7K/vZXnbto1DQfixQbg7N2UM9idNhMQPN97ljkrtWGPKzyiYYm+a/ekXQCUKwfFStmBj5eOTCfsqaZrPNFNQouyap75Rzhp467Xo1v8X2dqddNDorK2eoqe3ec8PDfL4kF/xOXi5IqopPHspjxrljygquAjIjKJ2J1ZKHBiNz0qq6DTjDpFzpUo7uou2fy8InZeebxvyllOwnR0a0eOovWLsGLqcXCvjWRvtesYtmGNkqQWyetHEwOW6E8OjaidZWxRten9s+Sa1YGPBx3S8WTOQjgscXzyb+iFKWNb/czsg2IJARcC7rdnNcrrd5OXcUkjtQ2/5huUsQWtlcnRNTKOln9r4CJJ7ZRYsC8evX0FrUGbZUBTlrL20pxLuduSIBTB8av8M+Q2CtIH0gTu4Kl4gL+iuOVxrAcjHyauPv/ItdxHBeW5hR3JdoyLDnqnfsN31mKN7xo+pbmFHcl7PBspWvLuslluTgjR9BbCAstoaMb+rGzqMWXJwiqa85yD7fLtJd9ANCWvbiJzcHETjGTmNxYgklJD40FLPy/Cwm48gHqz5rWjXvukg9ibjRbncUirjVJX1w10Q8gFQZewt5tnkzK4FO/FLgKjmF5D+WGsnGsQH6CgdPHV7hdIJgZT9telBDFsaxAfoKB08dXg7n5bkvV60zptAEReSaLw8B55tDO1tgLyhDmYiO0LEStzrnUGQqWPfenlco+oTCwB51YuwxgSCS4CQmoUfet1Rbtww6PN48Os56RqVO1b1QPMw16E6rA4htCJzLU1zGgWOrnlu+OyDl84ganivDJJKnCr/23OP57vdxm5YAKQ/yetx3WTdkEg1tlqGL5yO6QyvVu7xLRZJa//AfWC74rFVBEKQ7fBYn7Z0/aDT2ayCzkq1JbFUO+iSUh//JNDTNByZqW1LXY76CSFk4RcBcggumURlABW0W5B2BTRkl9xSEWdGQxQn7ouz7omVXv+e9dzAxC7zghRlX3Jnb9YEyZCoInktPxrQBE8vaH9tyIjByYCsFpcv2DVJkfEAHNm7591IqDI08Lva4N4DRruCUD2nt2pekeQf/awlAYhjRDzs6nA1Zq6ialLJe8pXyK/lfkL6lCf6lBJLbsvpGeHGHjp9ozcD+cQF3T38vkbNpt/nVQwxT0XFmAfVMS1QVFiINBB9vVM4Nm6ukDIyWfnaUj1m0L//yrVtldN9XKA88DUzE1DCaofpalEMs8wqhKHJwNn/XALOdh0G36fJE08elYYA4NxmjG5exya7lIcOZKoOYtUrKsEGYOEaXfyzM4iOsFs3SSp+v703iUiRbgWyn+qNgSONaZuIBR8v6WSn6k2zMm1eFa+egy6xRYP6hvQRC/hONngK+5hQX/gEz9WworbJ+PmQtSc917TLdSWz/ng6/sumw2XVtd0Rfd4DxT4fraflLOADrazbjFP5ieMfXvuZ6ZNXbNn38IS6GOvF+drrNHVpBV7tl6JdytGef7EOvCTl6hhXStb6Ej6zTjKJ3xPxRGLlVQcuWGqJ72YZ5aHZiQFAqh9CulO/h7Qt7Qf7z7Kd7GQLehKazOwkQQk/e6UFJHthSs/bGYHB0X7/2SY1SuufSRET3+2QmzJW8xcxWA1lJyJiW8hpc0yLy4yrQQlIBi8YNogL9CI3/pXInHZN4fhnE9ShHW3Va93yGUePVXzV6aaZKlvVVFBP/kSIzIiKwJ61xjw+g0m3RiXITkm+x5hrsIUSSXnJczX0x3LHkSJwLqMIJs/KEV72PEUfh5TJUAJqb/cb0LropCtR6MKoAsoz2P1lOR1z5V31nwiVmwrw0mG00c6RtfzTilggb6cdkIKUX7/KjYlvMxbu/EzNwG6+LHEoJjVmxDAr0HGEY+z738/4W9XfjcVftuZdaUcKnNjSNCFthhppEUntWPSofo+1WczLmV8rYueOuyDE1uS2sw9CWFKaq5+iA342j/ma7r686TTI5TMfiK5QM6HzGj8zdJ/ZdzKVDYQ6U/FwtEhlfvh5/zXtOY994f+463ct2GIq8jV1Ro7P2U69Fsx+MvGeiLHiZeKoKh83pvtH5mA3c1tm+JjjSLvSmcZJbcxEB8pUx8zSsg0ymDqI6ddaugl2LZ5HFAILzOYnRwU8k7sQflGD+A53mK5m2JeNIYVUWV2TrXpwe+WFCfteOnoqszA6lqPv/NWiz9CL6dDkL/UQtN4hdX6I/O4vttnM6rtyqhml7bcFBy6yzAsm14HkhXyYhhhYGpxL8UpsE+DJ22ESOxX55VWmy9p9j8DNxZS2RkV840EpHCn2BWTcWn9AA4RizPc692AaU0r2+K3RIH8Iw2ra9j/Jm1lo5lMpNgrMQe84jYlhxBnwdLsagj/2+eg9oFRICcvS0wgBgwxgVX6gfSJP2Off1DS+6HUmricfR+pigkCjlefqUuEiBl3LJMa1H4/FpzOfhoXKL2e3elFlCAq7GW665dR5VUZzWZ6RzOD5VKcSudcTMOKi6Ye3mlCI1iTNNdIDivjeJSUjlbaTT6P5712qJzBZH+cuAZLHz0w4+q2D2FDA7VJZM2WZAfnD3YVBqqC787GE7FIqxeA9Bintw9y8Cw9C2eFOpVFQHtDAOBjgv7VJSCDz6XzPBGyg5M8JCM4KvGe14j5JOhcBhwu0vCqeB1ujB+gMN7R+PKDx+3PZfmn1NCjxXAg17WlEWedC5ablncD5tdrGex6AWxFL2OjNZHRQ9qk3SawPhMahpIJYYyBlvwWu5AEqhi1P2nqHNce/eGXSzQLhTQn9IB/goEVfYsCI1+LGFSZyJ3OF/4kB/EqzonmdZXiUIPU9PYWQCe/w4lCNjpLwshTCO01f3v37mcaO0sxvp+jmyMNPN619oXBQAqdILKk/zEmRDHyzUN2sV2dsUvIe5dCaihbSaBhbqFaTjsYUT5cV5STPAW+nAPRppEHvGzhabAzPQ1spIQEQs300bNYom9Vihc9tSlACfzldsC61jj4Q7t4U0VUGBBrvJ3BrkBRx1yhAeeCWHrwbKmG4VrJy96UV61ilji2wU5D8IsgLdHcVK53wi8SsB825a0aB6HmJX8+8J4/4ZK/ICs6KgAMmQ7ltpGLQ80NE7IsDpL752RcaU8V77uUtaL9Y0Jx8m9ZB/wS1BNtcgldcl0DaIugsLYi2vrt0yz8xPaGHoSdkDJFO7P4CL6pAkarN1gzN2fbzEDUPgvfdxLtR9Y7x/aktucxyZFZzjmK6+QyBKFAzk6UL4XopQLbxoSY2iIGUyK9FpC0OXrpkJb2DWz1jhhr3bgMTl2DxGZaG/nirjCpTemeSt1dZbWzD//PHaXZMSsrfa7LjpA2XOr7+kA7SoWxRp7wUmIXVeC5N16fihwUNHEK0zL5PyTtj1CY3twIMpBhF8lm+M9qQrbUlek0PQQAAhFyHnKmxBY5d2PCAlnRDk16GORQrlBCy/cwW4K21WvhCVoSEllMSNRzUfzAjjcsJX6TEzw1r4MHjyZI8qQWtWoefwFgvMRc7Cttn59sstplyfOAwdFE+VTlFZfGqRGGl6kp3FDw/IA3I91/qd48dggJjc8CVeJMGBiIwKzbOyAXta9aFwfx1cn4hrRK3OudQIH/kPUTFQ8/zlaq0n3t0l5QF5vMkEkmZ6GdoiZLL02fJCr8qG0M+cjWEehjz3yWoFIN9d5fzWwEMgOTRXJk1VNCPTF34/g6NicRmUe9aexTPoabatNSPW+CxP2zp+0E3mb56uyGIKT7ScpBU7L2HhaILtbmiCp+a2GCannJk7GoTyF41z2/al/tK8fd1X2fzzfMP5/PQW+uj4/Xbb/REtjmpguQWyfCokGRLScikE8jhlwjM4HXFXR27oTW5TstOOU/1UQF68iuJpXdNqkO0qw9FlF0f7ycBSg0yVSaJHMbhI3sCBXdS/gKhBpePoSUJDrM+jd+PFG9upBrbQo4P29GC2qkUdiRWMMKcMBtvZsCEw8Z4CqfPeq9Y7KsIDAw+WtiWY/6uPqKynLDO4qVrPiM64taE539pNlwD6K1jNvTTUM74fS1xqPioCi0NMbh+W+xvcbXIK6CydTaFHlJv4eyEvW6bDACAYObAfmbpP8hVA5gX5OXZUb15gTeT2oI8/h/dlSaYqU/Jm6bBAIQfCoFiIyJ+PRNj2s/Sw3cUdrCywr3/6kjYVLDV16saxYtb8GSEmXda6q2D3ZhzIXbtuYxk0V4QktcutwwPLAv8JUmbg+ojwvfa65LoG0RdBYWxEjuRBoQzOIFqr7upaMErKoACxehO4iDAgm2z23D0mjsCUuSPwyKPUvbqt+utBovyl9ckqvmotExr6SaLfA6JtrboNpVJJAi0fu9vaMn5XnKXDPTgZUOfdL5VCmf6ZqZu2UrSuBdQ9WT1ACFssppf2y18lL8bjY6VzrBkJOvIIfGr8a/lpxFDBLKe0kajOiBgKjmF4O5xdVugxTx57KWTAIYVZVu+lhjfdlitn0Unv1+rle1fjrzH44FC/89WtlFCAr/BGZYZmfvf2PY0xC0r10RaFcn74EGUf9WqEOkMfo+/EVUmKd4Tt7rl0umbIyFvmdTL/LVpJUlkG0QLlIcVXAEw6AuvltBjuglaVB5/vY1RbwTQuy7KXKeXEVTGQt8zqZf5eCfkJ0K9b76UhoMjT4szgq5toU2IFPFuwNCYc1MKeXSYRt5sF3bXJB4VneWSx2rrX1GSxOMb/Fcj6zVwp8IuyDZjO+XsPJQ+YWA+OZN25R+9lPEmYVb7BWVE5EyG14Jn8+dF39sAabOaBaCJXb6r4tk6ncSM3CFfX30Lq42XB31piwYooSTnQbm7mioN17K/FKnlVpx2CxrNy8PJZO8sxZCcCUvAtaVumX9jrjiwJSTEdXKa/QSakL2VT3KfpK6vGV6YYbeOmzRRYhwfNdWqgtKGVQHmzW+8VCca85UxFoBBJO1ddpgretpbcE1JcU9IPv0bTibomrhnjqGWNj+JjCi/Ycd1r4oI273AvbagxVu1XRoMV0VSIawpmHm77OMb0yHkIHMh7tb01tNtkFuiO0yWWULSQOAusQGHcyhGxGaDhp3Yk4dpH5S825oT0qVdVw5M9I4ez0ux1Oh2SHEu7QfDpcKXJIjabkr8FqONnKAEZMQYReazJ/Qt0jjCk11oS/gSvQZRnRXVuiLEmfADSw7z8cjtBhYWMU4wqnK8mM4ymV4oyEvK7QIEBwtst4s+1e2e9Wm0794avEddxHuDZHS+HG5uuNvd6edTYqYvhuD3mBEo5yWGaR1GjJeBgDFqJtOewKREz2BuqCluNCJU6WRK75K5I3zfmKWafsQJZ3rtbxI8tJl9/0Fg5CzPKQzlo96qHvmE3O5+tcjXHRm+1QDm3qUMUJMbahm/ilUJIWcn4ZBHnJAyZIDMagnECDky+jiE1/sTjHFL0tNcfXNBFsZCh5TVqSPi2NS98kNGFW3J6z4wDIJbaUu41lXBFYVA2wedzXWXtymU8wbTqwU1VIOUyrmOC3amts93cVOSYFUuRKQzFuQ9Zkz7NbllTXdAXZjLB+NZK/wHmDTZnQKqI88kNGWUXeOGtKFJmFqfJ8+lJhXufqq1n8XQstkprvaQMY6AkJtS5As2wGG03PRty/WwGC0HDJ/dv8LOJ8M1QbHkq7C0DpSKpswLo+uZj+xEcDNtMw838uZl0y+KcXgfAYtKpW3/ACMo9I8g71No0wJzcXldDpc2fx62nck/9oz2Lsrubn7+T96Z2zScna9knUoD2qrhxZzXMl00G/sppxdbPjh8M+bi5D8LXCU0WraFlzqifD1jR0xHOwlhZIhi7INMP057lvJQPRIeJaN9I/a6qp5s6gv7QvUMKKDktD39WyKqPJlwYOHgeiuPz6d7h6hBHk0fui2eezk6cKUh6Kkln+rtjMtPjDSO78J28t93pUurY4KhIAW+bE1olnRFUmG63C7baz284yZSos3JHj+bV0J0bfTBiMb08hNlB2MxOBbb9YMZ3udQH81o6k2IRuAofmdtDXK2Q64/ev7YySdASw3oU80hbDVrifuTRqCepuKZJq4vUQzIby8k9Kd3gilDVFyOvHfLXmZ4bW+EXgxLPIbFTxdhMbFabOFlAX5brccGZjZ0TW5Yi42LBHTJcAZMhTL9ayGu/+oIkY3xuWIZDE84MGtmauhZHYzVx2UVzrjlZQfTS4nlJYzvg9VwRSPPdd2iSzurrp9JhSG4wGgHYAPmxOkt/G42IN6Y+Rhgay301fiJriyPozHJBaS54Bbz2jVBAXqbN6jmbEmtSl8I64Y3JtBRGuxFCXHDnSYVEmNp5iWP/1d3g+sF3xWKqCIUh2+CxP2zp+0Gns1kFnJVqS2LNVoRPBXoBlVx6GqrR/nkvt6BzptHxM+vrof0aD3DPl06Qzjc2OGN9TEGXKwf/pPsXOaGfDNkvCwfnZ8e9hzCrQGIW5an5D4xcr1k49U4GuBlELV0+E2+Uduanm5VkpR5beyZRDgbWFvCGfYW+bsRzTq+YnHiF+4li168wWcmz98/WLymFXJCePAoIE/91PDmAYTfuiEWk4ClLgZLRZUQBn0fXclQ2jbz27whGz5SIUcQB+LwSZoZPpwVKTau8PpLFhu4JqinDyebd4G4XnvvRcWv5skkb6R1qzCcLrhXq5bHT6RKDKUgzgEH0AKfYJHrkEZzOq4yvfTeqCTPcFWw1xxRJjhePeDI1bUOJ+eTzdid60lNZbPoecEWVvBQzcq8OIiYb0gZrYauS8jwfSUdPhZAiRj2jB8Bgl0eurGuHd5Z8GeEKG6M/SBv9/IYRk0Yps0ufrmskSgMOMJYFfdIqq41j9SONxGXybBFlfAwljEIb0EmvCl7rZQLhMBSxQ3ZrbYSlKhFFrvDcTrYB14RxwsSDojFSP9roqaedvPx1YCGn/5E7ujmph5KZAf3+9UeqyBmXbmPAjCY4PBIKpudSs0UgugidpkloLskfLz3UP3DpvqgVTumqKvNeVxmtwL4rCIqRbCSXGI18PqbRf3QkEEqEVePRy+3lF8PjrKRPYJpZ9HXSAOeNJKvn+D9pKV0eVNHgdeHiDM3EllwJETx36A8sm97yx7JvQ1zNM2454NjR2ghUkkQzPAAnzajaH5Re7o4O4LMkXEwzZIdaxyHzY+J91/TRBQF58hX6M7ciek2SUefmtt1R0OCMH+K/uO6CsWv0su0mECUVbwsxx4J7wOpqavyZfb0nnk3dmPnT/szdXi7+7N2A70ADwIo4IfY2b6sS0jpihMjW4+4sgTDKRtJ2qN9u7vsrmStlNDafg/+CeOSJb39I5ruHPdTD//VnM5tEiRsJJBX+3zfPLe3gni+MQV/QeRnRQDecS6Y4vJtSY/3/LlCsDxdJYpeCIUzZaMV/u6QmyT0II/iNZ45vC0iT6fm9Cvw96mRSvtSAelORQsSoe6FrhfyAhAS3/x9aEi88U/ziVrsjHlnKLx0rNCKme4esI8gH34ZM6N5YB980tuw9/thi6Nzh+Jak7auzXCAVlb5LbJLFPLZLsTGhmlteRzKEvl+A6C2zGx3b001V6V6AlKON5TJXWiZSVRYjo43fWm6d++JXxVN2hO311aVJ+Pmai1afp8QR1QXsO3jkoaKrZHwQ9rDhI0y0qjqHzYFBaTqpYA3cIlEgjIjELsAAHJrjFwdPMqpfvhKgsEgvjtHARVt3J8jqbHKaDtRudA9pot3mbUJTnfX2YLA8vnBGfvRTtxzvd9jzTlLxzm2Ot0h0nvbJF6z+2hGBBmxRcD8fibDiI9E/AqiZpMXfjATMtEZ4vhqa9e7u31nHjCHKHGQ6VmbL6OkbLAdbnLnN/QMiq6pMKQFu9Bsbk1hpGq6tGL3QUURzrk8NOV/+4SUbW/RUt+vCZh0rxlaJ1+S8E2Mt2B56kpqJX5Al/9HOyqBbz6/chFrUjKbgUmBRLBWRhQ1Oi0+lfC6ycLiRKxUQ4FAzmFE6INbYP36JKlAnvw5Mw95xoG/TbPdlG+bFcTzMPecaDlbPdlG+bM9t4j7xwfLVGqWonLE6cPb9e07W/vVqRodApJuvoG3TRO8o1Mbpbqgjj2t+MUTtIlMfbNds2Y+xGoubn+ibR0baKN8WLFI1CxkffVQXkPPV+IQfJ+z/Xqs3Vgm3Io7P6rRCg96JhOgQjThlQSTLo/WnO49cETl1olSHY/GYChvGnJG2/nynbdSKgVJfw74JyPOzPze8TIy845mA+mXEo9bNM2a1iIRImQ6a7rzZRAuAfI4DwMCjbWVXztOLnCHy6QX5WoVgV5cGJfw6Jn//+DqijPWDzycQFs82vzKMDqyN0JdE2Pg/wOt8gbuxlwYXG/szmxmr/0uIunpmvdww+W5QNZDJv7CMCQghfHbX1TEYyW9EwBp4Ho63d7drDaMU4lf1oMdvFaFQz0EEouy5TJGXBikEOm8DKPMoWsUey6Ow8abpIQSnVpuzBd/jLgD6LezHtDHrHaENbER9lO7CfmpBDIjbSHDoY1OAJA3fnVYfgLVxM/i1gVP6JBf1pZYtxee9nG5TpLMXn10pAWhxoG1AUHPRu/FECOvwhnNWTlvV6JpPr4SAeAKCUG8TaxU7Bjs+CEVmrxFJYhe5kkAw/PFDYM3s/zXUGGFjvgZMsqm8E6v4eKCOQxXmAnakwqbuYyxiA3exucetjphMKMZIqFpzb6TGutBSYzW1Lvl0dh5VNzELeLhvB3IC/yi5qOPhQBDNVAL03jHLOc+2aeLfSK9blFM9asYPP0B515q+UDvkix78awGG0uK1ik1GODDaPeLER1qZqNUQUZBUaveRmFt18gxrwSagi3aFFgO7q052GND9jNs7kO4GcHxUPn/2jSIOOl0Xw+Q/UolKJfyXQTHZSEY+QqnFSF7rF/MaACHrXMEvRh8yB5Ore/UuZ2IrHrqnum6NcHjW0foHUZeDMJt+BGTu6/67z0K5RctWoTlsWIaBL+sWObtujIPp7uK9AnR+gP8t57S4YAj5iLe3QtHheZ0elKs9iT/gAWMG6nBmMCXCi2FbS87S/t8FfgDokZgiO8emEaVGv3Zb8Jhmt+dMNpgOWBTbcXvhK93FBUvqeURh8V+LRGUBqMLwTD81Up/HPD4l1Vz7lNXNKV4mGjrO+SkUvn+ADTjrdO8qfmRY6rVznbEu6yWuOHGPBaOGhXSZO3hz8Hf5pmQt1tfByr22KADhUiv1daQ5tPgr77owf5xiuLuV9Z3z1yGozvDq3ulR9UtVxSh++WdLrK9y1v7TXWM6tw5YXV7C/IVC1EIdZeNhlkPb/ztlsxJ2vJEaT3y6GHzJhSes8JRAjAoCqx8Tb8OVCBq33zPHvflWldoqMzjMYGRrSM6E5Ad15KTiRH0vkVvKFtNFkC3C7Fl2k5Ng0euTGQWfJjoquOSqDw6vCMD4yv734u2Tu9sdWXZaAvyhpwXoQfDyYBpnwashfFg0y/zyFaxeb2F+J10xD/w2bsvt28LnsAs/bEfSeGPViA7t2jkRgunTyZE4VzrjmERcpG89q+QIkgvweW3UyRV+36wDeoQkzcGffomsW2Zxn5MBznF9lgvHo9QFxl4zACU/oku+BHG5YV0b9Nkm3uuXrE4dOB+U18oPJ/WFVGMDoiwWc+bMlbcbAHOrS1cIX7MlCKa7S3EXh/AcoaaWbJ44Q4XnmucdhmNS4Q2iq9ZLAAkiRG1RL7B40GfHoif4GBFcmf8Hl4v3mKjLMKQmDcr0oCpln4iMyZ5OstXdGqMBoZHBtk/0ZTOqD1qjy9x8LS2+7d/lf9EDrM7SJrzkDTfqwm5oxowT3jA7hPSf1xymvn0ML8iXIfu55DDkStFK32PUp/L7IBb1ED+8vOPcErteLYaFgtl7pe6W5N/yRhMR+lSEV2vJj7G3jigW4PzpTYV2OCITgyi1dF7k5tLMugiLt9ytGSVyY7mAmzc42/GQgl4kZt8Cy/e5vLuG6zsmU4O1tPQc2/qeAAA3DgvQg+HkwE4lMf8/72OAf3o/Z+6BXSlNXc9cJZESZCsk3KDZkB9J0v+FAnqA+s8M/+htxjoe3HgHIzG/PrFXiudgnP0d5wVT3tNcDADFDfZdV4q8sRz8ZIzWExGi5JrXA+hIW8fzSuM9ZU2lkzPrExIsgvYXLpdFM+OLmHzmIzxixOCv5YIRGnK0ZtrpOab1by8b7LK2TbjvuYoxJMf9htR7KgGShMAHdNAZWri1Djo/ikBjizCoB3whp2xg1wKBJZZwpuK/eqHTJJ+NXrJPTyxhS0mi9IiWvbC/WTpDJRs5j6oQNDTBDl9j9R2kawexLzHrKwPEAJDe8QobTnMm8uLudtO2xZgTj0LYc5EkZmgV20QExxaAVPau5S6yT08sYUtJovU8k81KgCWe8MEeXuOxVNDCYGIEgrovARAkfK1GdvpcEy8YoBf/DuB6qkAAXt1+LU7Nyeur/qKFE0FxV17I22Ga5nuul7BF0O/Mzjbgu/SbsYkM3seyOvMK7ylUTsLnPZz3h+Z8kvGiOLCJKtPpiqyGCgyYefxKBvj07AmGBJKPjg1k5H9juvvTJIY6jNGzSSW506jl1xi3YHq5UwlwN3hHpPtCVcIRcSvV8Z+9hzLdhZZL0W8voKpIFWy31jHXDHGF2dC07nKqIUE+DVShgDJpLr0e3EKbJ0sLwAZBtpmHm/lzMumXxb1lUmIF7byLkB79RH59J41r6TondQCX43HcqCqQ55QXnPOquxjRXhXHNuaQoGD4CI3vd6wCAGDmsO0L4jvqZv0+oTTeDZebQAwn1L8yIkfoSOLZG72iUIeFba30/o0e6xWEbMSX6xUubxMroHWsgRUGvDpEMmL7qJXTwW6nRmzIDV/jPCNUeRkOi/LPtluNNueiFkdWRZq8AUdU4fZADnJn4TeTxPJ74LEdBKsbIkX0h96EsdBaaouf0LUkp538BOA1FsVqSU87+AnAain0iEsyGRY8ESRtabfomFHiuEN8F5f5lq/iRkHnrihotanBvyyP9mtS2RZbKvOUcx96IFLbHI0q0TmdPpsaSNdjX1UrPACbgvptdDdM+j8E7Gq8Twna0Imy6XYFnHKIiMAKfg9DoGvwHLP9w0NrzZTYakPa+0KHCgkeccx6xEJ8QeOnBvI2i8coMpdeYwPoi9vkVlJvf0iR9Es148LDIwEkGAlVd1dRkde+ANErt9flteCoVs4Z9ivYDqhtDSMOl4oQHqJ01q3AjKMsnR8s+jt0NOqVyyJjPzeIfwGt7auRPR4s14aQaQTESFJnGzKf/pVK8Ygx83EaudsYeSzwxzx9K04RMPBX0y960UVsPAYSBm7JY8zmAdpsFzGZzKLRCqbRJUVl4LPsvWbbu0UZA+KF1I7RZRgQiN1Z+422wgdPu7iMx4a9s7kKx3MzyXKjGjrlahMg7uVybV32cGJ8c/YjgkuQY36CzCz/Zf7TalvAHYX5SniUIzYlGyyLME8raxyQoHSqM4PO1ExjfQXL3qkn8S2eeVtOByrCnXRtkOj5W4DHHhnN+ROTyd/5OVidZ/FPiPZZSjjDLP+aLT/xRthO8uDxq7yXe5ZWiwMLLXgDCYjaovU8xI9NPdhoj4fqKF9VgW214uNaP657N/XEFd2A74XDjU7TJgAmPl7mYwOzlAtyDdmC9/UhUmlBR8W7qTUsaEEfh2j72UBSH3iqnApmXirI40MmooIzUaJhGu03TMIFdZvIxXVYzoD4NzIXV5irfGthLOFQO3YylR/nDLwMQD3XAkwkG75M7gv+rC0iPlj+55l6qtAGrg/QYCAytHCvhgFZp94LCyO9KScO7lz5xoJJpxAdxoXMOriW9pNetFp1hUzn+YbG0MxkIIzUi3d4BFNB5vfpTbqEgnBgO9NowADKX1Wgnj0PPs6fvBqSmKTaoyNQYPDenABtUl09DjXNVkZXyh1R3G6eAXZR+xGteBSJDI5u0i8of1Y3rFNdHoTvxHDKhyq96wRNMKOSkkLkEe17D4oipTmoDrg/M+VPIoPwers04kLd085pA8yxCULBFpYbx4dJpLc662KAcDuQC/tbOPDpNJbnDNODc95KefYnT/Rzk5b0OoUV0Pb3Sy5vVwrmpkj+anuDifPaK0sgDkxkjQhRD+3xWe6aNnCa9ZEDYHS0yR0O4vlGcsJGXBE+ucpipB5/llSOe+WrcXDZR8q6suyZa3U8KxtRGQFic0Quxagd+8Vqa0HqHcjeVzCgAbWLNAW1f6qugH/y0vVig46+w5CoJ2NIV+/POt07NC4vcEJ3apn2xZLHDwgqEWGmLDA5AQACpVgvIEQOBYo7neKEfWQNY5ZEKTYhSNGrKZEXfcAHU1Owazck7RGs0wVk/SyBzS4LQlZOmvaadsYd5MiUl5DFpBNcBYI3khamYJN4LlmNblMJAwugXj8qOllMBxgx97heKuDqeMXVgz7QGp9ZXYHt7blFvOwceIfJG5ZnEb22RxpLVN3vVvecJOESZ/S7d2Y4HKZaDkOX9shFPCFN+x6BKRFDzwSwrgsx/EI2X52C6NCFrdV0cxJMZ4FTGhy2Bw0NYmUzbPbbJwsbeqvovWXfJ9+NrcLmMLPvG3CUYCmCagIxSJLUhl5ANZ6YK7gElbt2mR0Qgbd5Rtsk/4ARlHiLImyP5TKVpdae/x0XBEJvWiO9caX1VHUpPmHstXX5iquLT+pwbURZfOhopBrUTtHARVt3J8jqatmAUmfbq5eQugislrBfum4BAxiD9Qa+5kHjUGV/6QPbvPRoKJpk6JxvMOzL4QiJwOwtJiwwsEom51fkhpLzEjL04dPdiLoRfhAwERymFF2ZhkMG1xEWIWr9MsrOwYq9KVMKtHzy9aopvlsjnEJqVDJLP6yRrNC6GjGAE93ZUCEpRecgJBS+JVbejbrRCpo23W78TRZTDnyk89JvwZ5/GwuLtOc1US+weNBnx6JSWyqLpgF2FxdpzuOUCBFHHE8hoCWQnZvYArxEgfjZORrCjzPik8BBShJwtLdSGSVxuliHHxMqdHNiRCJpRkomxTTm+mLFD+7tWYrgj7L4lVt6MOG53GrttBof5xoygxnnLmFez5gNCM4NnOAxLacJZX8WPF8ChA2ad9fMltTmnfnjsTkkcdbAuQaRyzrVCycyUuphUqYnBEkTedZ1tNRThlHPFUQLKAuAV2BFrXonvHL+dup84ci3Qt+Yrsd46rkdxP67LFliwP9F3skrD0JOyBkindn8BEzCkn56zf77Y0aFKUXH6DztZmGOA9hEzVxhG3YrdSuwZKHCk9bmA1JCr3b2pkM+fuwq+pBM3Bg8YNHjx7kdsQK48wDGzzeHIXj4jwxqT7tI9ITNoa6v+tMzSNbPWXtymU8wbTqwU1VTqVAo7eJMs2dj/fBMm/8lsbofT+q//0ZzFf2Fj2TDJjSSnRXyM9p4nuf/4EENIKOHaSnk5emHdPwQUAJ3nWwo85xghWF+Ao1tZhfTkb4lorEb3Zp5Id8Ue7Atk3QI1aez3/zVOwWMJyMog3IAYvZddQ3dFDz1ebYflsSkMH104blsD4qjrHKI1WjaMvweRrQNhc6PYOwHeFqYcYFcv6DXF3s/Et5Mbbf2c3fVqa7thZF5frRH51vIT2y3gPs+AC9GVL8PnGckipOBz2eNGATjqPx7VTANtW8/iVgVAq1Mi3yRsjs2kgWrQvShwayNELM5m5uMRmZzP536LH7AdeVpdlLlKFK5JzoM6iQGImpbdXZ4rEle1Vf4FVgSQQl+3wS2IGwBFwd7yZyy1VuIwkUVSXE6HIFCgODipchrUI2h5veXILnMto6r1YFwvxkECevL6chycsGwastTFxS2Wle7THo6a9A7rrmNrFPXv57euuebdeV1PCKdq/8KTlYG8q2dm7pj2IaKevW+8DWCCR50NnO5AqmHOSug+f532SO/fErXZGPLOUXjpWaD+K21GRK+sodsNxaIhaoy/LC0tNcGn/WDbuBrBFtD+dDZzuQKph0SWcC9oYW3bQEbhOf532SPE4plfsvmVKxTMhm+0C8GsECq7jZWfr+FwfOtOK4uJNWUfE8NV9591xCSbh12ylT24AjSL+UALKEHqensLIBPhFqwRye3YibDXZ3ULiV5mcUy+k/z+ALXUiXebRWdf+6kfFG5dCaihbSKr/fbDBP38aK8NSArK/Kvp1SgJQGr/RyPSeYIhavfqoB75LM/53RmEWvWbL5bMwqDeYtACAgno/pY5jnFx9ZXmqHbo/bDVL6JabIG/SBJDEy/ljoCNCY7XMnrvlHwdAWhBsMSRUWJrbHruDcDqPruOlMcADaPGckiamJWQJnlp+QmS4FFEmhpIEsmga9Bmt5qn90+UCjvjmuAcpWYheuL1bA8yqggz9iC1ozMUqspQOXrrnNMiwJ0XTV8nxAm3M0E+COysfayr0j1bBLtNwAP9+ydlq4B40FT7bWEzY464reopb1cdYUxEOglCidwLew7IwgLZPv4zFGCIWsez+nnYIyDpKot+fpLyKEn3RNQ0xdGCS6UOaZxKg8aJh1Btw12wop5ehNSV3aTrTfNjaqdCuA/7ZyDq1dTsahVfyD+4P4pPiwGbBo+cYG+9EQhvSyRwLDnAp+HdfZnNR8iMEUHtWOBxHEq558snvBqheGZaoGDX7yKERGHniojTtS2olO7Cfn9QBGTwlpN1oj55ADHuwBI+tYUcWPZhD7/I8zEGL6RhH9YCtUScgn1U5HFM4D4urivq4I7gV1QwCTkax6em1ei4V89AmnvDxnyQJgBLLoBExcvnaQJnmYJCYiLqki5LSVDrHvNgpMrSKezQDqtVaVK4cfLg4W2wPkerYhh4uvaC5s6VQ3uFNmAP2A+4gYNXvIAb4+UGwqXxavtQFU0/lVOfZbpw6T+cqd1prXn489iOiRUJOiwix+1KhknuPEuN56tetH0/9mmP9sAlmu/0QtDUY3+wZY+jiGZs7u+1JS2CjPtvlbCdoXsbjfy9WEoD6qdKDvL+RdvspgIKbhM9k3YiYiwxDn6xa3T300KeOgzinaF/XQotYsTQUpUrVldmfBhsva9ZuDIBPHJk656cMA0IlAZ5f/v8P79kwDAKHEQNl2t4iTgKiACm/yfkSNCT0xQ7iFPb/OHj8ZMbDWoLOubfAcUv5hF5FcxliNxIdfU1ugTsj+b/CkcJP5A13cW/wj3uzTy9sS8aQwqosrsgG6um9aZR+b4zIO0xEMaefWVGg/W1OfryzxdnP0HqPJOT/v5nV2hRzZ1urrfzjChE6C7EPN2DwsVkaGfOoFWetRCl0iKJ1HKmvMySOLZK5C9tgVRdkgI26fqQdDeuN3bpmUR//5Vr5BWvI8xFt+t1DW5dro2fmqbafvQXCamvOOBnNV0XFXMphPSTUZlDvGUSopi98QBwHnztqaILV/hwW0nUX4koNlKnt4hMiYJ6waDwNV737y+7MfYI+W8eFmhdD6WvfYmhdCt+t5QrkOCNytNFClDDCtopLds5ddzi5O4spswTNB2/74KQ7fBYn7Z0/aDK1ASp3547E5Juy5Fr9YdAZlqBxGtgbbDiYv7ZyOTnlfmd1KWhe+VL8r0cB0hMzFZLkVBBrh4piN9zXstLTz3rYEQctHJHmprM5OEfNH/3iQX45/7zJzcKGcd374amsBLAChEA+J4Y2pipIAEbF50GuxoYUMyGzXgkSF9ZqylAz0wGcME1vsZjd4yze0vlFOLRtN76MVgWl0dxRHrln0iq5Izg+a8WTLd0F7uZcjaXeq5GdQy0Ix9v0Gb88kDiCD8U+lhLJc8bPoL4bpelWsgmInfkggJNfoM7PEq6GGuGpeJCZqBl8I/YfXl+U/bDIhXhJCu8LV+tRrvQnQ7anVwLiYEN+cod/YUx2YNGBZUcEE3qb1z91dK72XnHxN8TlGws9RpUFhes36to9qIBPpR8CY6HssF03gxD8Orw3UIQjj2FviWNGTVz8oy5sqF6SkrutR5z0717zVeHgTWy3sCYyvy902A7vOExMKlLeIfYh20najA7i9mGggI2oxhAX3geB5AHCRiDLl0es0j4ZYfr36fNgW90dmrBOy9M04CJ9YNRp1C0vkbGsswf6TKjzzP4lVarSbygV1szfA+uytD3gOlohhHmKSsx7rdPPIvqEUXBqPQVM/FvNKqKuTC20phB+SdtdZr2lGKRwtJMLZ1scAUsNVhMP723QvNhzYNei7tLfNkqbOIlNDW6ujIkBF8A8PPCVLwXIuWYlyRB8UJ0meRgFrRBeZWnpffslQthXax6ltYiS8fICPlYiCVr1Tc5UrVaF9O472KrlIiugXOYuBfI+Ke9kqwxAdjGF8oGPzp99stMOBSxhu6J5nV/H+yvSgKmWfiK8+iOLNOIHsh6wXscqq3LwLD0LaBrBu5g7+kJD0SoPQ/MkBTooGBoZ2tsBeUIczEZeQ0LsuylywGJfo27jLeUYPQIVtLkzxdGwWG4DfhwhdJ+Kel+Iqz3sm7Z5C6uRrZ5dX8iB2A9ng5uaz+g38AZL2SXOSLvQ3ekTMtOkzm3kReT6TObeRF5PnkrDtGjmDB2nKJQmwsKSrtT07kOlstvGmHpZi5FW7VdGFYxoFOcsVGl0c8649WCsUuSOWTFluy7M1x56cXVismUkcPdASNioSzjNVVKxVPP/YLbBFxGhGBjIkfwZzHV8TKPJstXUmKXBqjXWgpMZral3y6Ow8ZBZejOR6yDP9ePTZLwmxlNKbaG8JsVcl3umMsvnWhG1ld/aeaicHMMhfDa01tXk4CB5+rdUUqRTs3cUuDVEq4Qpv2PQJSIoeeCWD6R7QiUA3oqQ5PhFbGMf8wGb3T1LmbiBkP9beDWODVHWWh9TvhBd6YCXBvKkKQkN0UVguXuFM4DSSb6UnIYnl+ofmFNrvUUo4aVSG9niC40QqpcYdDR36sk5ngPlTKn778J4PqsNtj2zpHMCgzQyKC6+yzWLAC8FxbCqjgPFXvSdWtw5dX42qyGJUFwDUwEWY/btUWzENrJd4WNoUkm6VuVzjnbm04/gH9ELI6sizV4ApH7W5XOOdubTj+Af0QsjqyLNXgCkEiPCZ4p9yT5x6OJHQS+KzExtNdfZqDLsksbNeGby9/+2ck21PKsyqQnkzNg1qNRBr6vsiK06TlwyLaOPLhBjP4V47eq3Z5zro2eQfTTwsqoYy7cvE+W9MslyiXXWKE/PCadmQagNAA5iLreFuSnT7G37zMPIAoMruYIAoiIm80O2+oEHOWD90VX7qdgFL3m5JOuDBnIgP029i/ftG3TKo6oSbmtTB3y/ZqiE00mggKc5F+RvvVnduLKZwypFb9ROHXcaZs6dWbDegu918reWr6VuVYRxvQm7Tk07s4eEZa0JsMam27oYvekeUCs0gFB1yZYEnwjLWhNhjU23dDF70jygVmkAoOuTLAtddZn+8m4GbyGUkaD/Yiwa0CfvVuislxpnhOX2AiLYc5L3QcbnPY/DHpICp+YwovwzG2bD7haXp6//qFoPb/9SIj1V8ajbSXUYcJ/IwSTVqZDl197BJ3YhBECXb5G4yptQvLJ5lBSQgIQuFH5EUxdww5O9RFXTU4zk4lXNtsczm1DVZoBHeiXPlb2/axJQqgOz3NaXLnY4xXHSP7mwTMsCgk4RpvKkRUotu/Q0xea0CbJ0D/VjBrsk5SAQl8mcegiYkcS4jTXwxYQjfN1ln+x1NgZ7UwcS/Yk6oTt0YZNE+2RuVubWYAYr5VXUqyuQp6BOIunVsNVWiVpHWzNeUcnwMN4fEJ2lcxLY4EK6P6cQT3oiLuMarp1xnlRHowRC1j2f087BGaGzihRiBUAUZ6+S1ojv4BcKFsHFmPFBdjNkRqznMe0MeUO1Xeft/WMsyvmmMVx5JaULK/D6bz2gCYiR7/VJ1VifSycf8sqQFcx2/Ok8Oi2Y/0dnyPOZkLZ9m4vWQ3ARem6MsdIM3Ar5aR4yDAl8q8cIIERjGvfWqb7+WuyDIxuL3yAR1ceELZ9qH6lIULBXPCKpbAdVdiUNnKYhyjcDFUPArpzYLyH6/CPD/Je922zVtrfHkxVwEbmaVo6ye0EaFgGJDbDhp5v1bu8Szf3MsATkwFyL2oPNPegpV/yzgE3QSE3ot7VqEemaLqrDt6DTEFZXQgnWv1qJJWvdQtWvK8hjeflGPe029gf5RWSPhNG/fHswWzoS28lq8hBsbJkeoxsNeJn8XtgdyaGuZEfy7wluCkrOYvPvB9AyS9rswY4qWHnXDX6WGjOroqICOuiokUGL8I9deY5yqFJK597Y6ytLLsCxkXNmlzc3Nl7Jc/TvSOMGOB1Y7mXrI0Yc3pqGImz0ktJy+tKY5q+QczW5MC+Hx9SaSIexBlV3H3hSKW60qVTH6K8HT2UADL7aByH0fpgcLqhrgh5Zagi1wZEnGPL0gkipqR/EIiRKuB5Yuy2U9YnUAsL6dWs2TC3RahMXxBIPCff9F27X7fKXVtWt/48h6j3EVsmBdlL5C/dnDfAZc7/A2JEr5fYO4wo0uz4Zeg1zKh3wG5GTxjbQHHXo2hnFSxMO2/iInFHlrH1JVAW9xHOPZuGmwOai12dsweYkvJFQ7fOAOfA5VhKcsmSxvEH9xOPgDi1fta+HTStRnhLvRe+4p4QZ82WVRq+AwHhMnoao+2QK43FqnQ7E923WqNOuUXPMP70MSGGCAQRbuo29Ko3oWVouWZ1Bk/2sStQxrXD5q73055GdUs7Qyo4T4sTlyatBprwHyfQTz+227xIawgsbNuPPb1GyyhExvnH3B7v2mnK/t263VB4JJPOlmEv8q9vBRwbEOaDGaWowZAFiNaox6NthuDaIAFZGAj0MciqFDVdyCIq5yrFIvHTvJ69l2JGcl2N/2jMeFZScE+FwQPZu3QzSaL0xyil653KLCmoBAJg4w+b7o4y53GjtlCjodY3zwNXYM8fjqfqN6H99eJkX85iqCaqYQ4t9EMYdOS8qoZEPdA0lx2YjoRMb55H6yklR7j89EZzjAX1TPErQuawfJwtweRRYdvtYddPQ6WIJ8vvrwqTkaHFVCjTgF6ORAkvGbfjO9P6YSrVe1UADgMDGE9FA9AGD666ZQwn1KRmRdfhPttRWwGSdvX8PteogOhY1g5eM2tgyYrr+Bc9WfDUWaAMY/v+ZOyVUZT/TyqZnqOwOxny4vyfJQ4feGQovfjxW4KKFvGUbF4IhTNloxtqiDIlAj+jY1tOVnAE3X1wcAYAX1AbFc2YQlsCJUfmsvMC6vW5dRDns4Y7ocQREKjFdzIdFhLQnq3/7KlPXKqgQlAs7Kab9m2A4fY/cATb4MHhWPmS6ncvzWZydbdVyJoOtbWZhLQzkNI3O5ZxBBTDd684vbxHvX659xq0DKA9RmCR0NzwG5vdVgKiU3S2zdujdWTR5nePk3OJQYKm91LeAak1xajTx6FZjlqJomTEtG+kftdVVkv4kDcg9Pdoap251JRUjC6lJklr5982a8+qJfJO9dYUjtLeBy/XFhoYEgPS311VgiJRi1y6smbdrMy24V4QiJve/wAjKPQOGqTJa9eZFyCL44E6+lAu2Jh0Tvru/j0ewh7KbTN8JCBieX488Ui6Xc2Af4C33XQ0MeQWvwErKoOVd+YbJrphBdKHBrI0QrgGt+/W/sf0YAXy4N9JVs6t1ECOmORbr2ZcSiXyK7wATaOAJuvrg4AwAvqrNvBnHDT6hHDDIVa8TzJMrMD9MzmbkRfWD7iOoP0Mcxe/4ErMAeYGUv4YWYrfSMBToxR6OiwrX0x0yy/MV7QcaUsyOmiYJZMaSJIEKqtPqD/vAmXfHRgkEsIicNgDKRRHng9uTFOBYCbgrIzSVkaqr97DRpJoFRE0dQzXhRuFvHHoBbEUvY6M1zxTq0YWdobhVraLegMl3+1/6JiWZmPwBo15gK4VoAm7APXMYHL2HNF2ApmJWFuHg9CKDcUHRLmgZ8ykMKFA2jLmx2eV8FtVcBsHuUuIVdySFGAcOBLWst56IeO6Q4pKN7u8YNP54X5NELoNZ2g0FcIgNZZJDj9aCPHkPVmLSdXaY2F4twKNkqZZME9TfFHxgVm07KyonH/6eBEmgRJQvhZFzYNmG2I+aSC7pz5DCQT2OUvkP6TxyRVNV5mRClCGuzRgY5DbkXfQiWWiwUPKEjx2l2GSMNlE07rIMwuLEGuqExm9H2Ep9fhp1neCe5IRHRdNkS7ziNTzK42eQGIuXWSSbtb2u5czcal+K/xQ1LzhGsAtPYzZnWMVmB5Rqhf+iz+7UnCZqEQ+vCgy25YTir0q0e+L7sk8shJUgztSDu9fQ66mO9InEUmQ/bZ8UUw5TQQgiIVGLtvwRrBlA1/G6YtsZ33WP7esCWf1y1OOnBpVPx5/HCEY0Rn2HkyyOAtjum7LPGpz3xZYfwUSgrmu06Km6CQVbQu+2idahXaQj+bbDkfmT75JPvAlTkmVoVJ2Gims+6Rwd3OCozfyoif2HjWQQsxIJsQEkVBR/dntQwUdtdKBymlXy3cZllC6piDgdOsbLI44PoljAB5tSf0wfN4B/HptrrEIK35/0k2mnX6eELE+bkarVaqMmqVV7YJKbRdBlhcbEHNSUOybc+dUr9vGvDsaesUNc6p2AEQNp+GwbYVnzvnz5wwbC3HPEdfTxGgVEDn5SCx21RFvrymgn2jIsvFlv7rZI3UOVGOIspBRHlKQea1p7W9zcoUygmFK6NdL3WiBhWHTHVccCPTgbwU4z5gqsLlWthYzfKaZJDpxbxOvFFoWYHlG4SZZG4EQsMTwkuaM4bx1F/NBkSj1DhZTTfJx11naZdpe7LNGhCuxcf3WFrNYW1qLH8BMQf+kWWjvS8tq7CYJVh3DEPjpSDG4C757kRI1QW8/f9Z64NuN4rsMYQ/STJnA7tXgOCp9zsGUckpbYeWSRuBfWfcQTJ2csXfoKhrYXSi3d1xaBa9G+/Uom9D0j674b+96SfP3NLVG/XuCIYHQTynwm/PwsRxxDKeY6Rhw97+Vps7sqEmfznrBK2srGf9rplfkrwGPcdgALqTTLNmNSKDZLmQrfD8/u+LId45psV6S2jwd14Wm31Piy/Kc7CXJDpZcZMX8yIKnlk5cCqD7TiBI4KXkBYnNELsqwAmioSu4TVMhg1CcUZ3qognsQJNaaj3BAtxiREhhhXyC5PR/qfQQBUyiRaCFtPOaGsQlqC1fguy3HE5ktD90qY/7uHs6PWIKgs3DAT6DZE87wYB8gGpZpCb91Qy4eZGNzheM+ci2mV+Ckbtb/WPwnAUJEkuY8KWpexIKyF8dtvnUguLUkb8x38CKJAtbZbjicyWh95sHxkZzDKL7+NV1Wi4LI5REquyoSx19Yi3r8XcZMqHqp4aREqEHwvw7En4K5LasHt3B3wC2Kge74Nj1q0nzzKoZSA4CG4SDIFd19KKJAg2lkOLcOzSPCdvkX4Z/YIGqyIB3oJIUS2MGc1eDOhKE/awtkpU96XgAbae28xv7AMkXEmHYGZlrGGFwMR3elt4gPeHwq1yhtSeuzZK66v2U56x08814O/QjOB3nNT2NNRuOS/bsD31MSN0F4x03dyHErU9nfaoEBBRETKKw9gF6KbzBsEaO/qkSKmCGXziyu7Bq0R58S4i6erpRebuEO6XJDEUWx4bdOEYQ1BeiqDOb1y3bKjUDClkd7u4vhbCPD1z09Ps5tW3UNHbfptxgla1RTfLZHOITUqGScuPBSdsaifWgZAGP/KNjKwMmjHMK0hArZV6GWqIIcfEyp0c2JEKFp5DXOLlGwlxwXcLLKvd3vrwbJA+eZvy8GyQPnmZ0+5TmXQybSZAyqSTdPdi8RK02Y8bDM6gjSCH1TXR2/JK2ulTR036JJPuNWkirrP46BG5GZVPvpDYrJJi6bMyJfL2VB6CyrRJFUKNSfoVAxoEP9Ekn3GqtPdUcUUAOOPXFs/C/vbTPshxkSEdnLDum2j76sWMzi8yLkEXxwKUNruU3mXf9S1ObIp7G5/faVz82orTp5iGh4nQ+kvSadMQLToIfcO6yYoBGdUSbpjzFZqd6lKkyhxJgVY5OcBY9nQEYHNraJoE3fw+htsDK/RVVuo9IZvgoMEO99Xyv/WqSXkYwYeMSSlqBClP14YekpagQpT9eFr9h1Lxz4A6B6R8qb/YFln23XVX42p5hHtBjplPU5USTkRh8PI/GzNAnVeIvcn83UekM3wUF8J2HPxfrSX9uuSSOX1esCxpnqYGopzeKFM9CUZSRmTdTHAYo4ID/QoRU9sqhqbGp6JP4A4Dt1aQ3ugjskZWV2rQCov8toVL6nqnFPX8LeZwQelVCKYBJAxwOok3MnqAO7eFNFVBgQa7mTmb56uyGIKTWsePyUVGZEn8TwW6+rWMhkV2ZkEsIAPUTWC5Jh+60prdDHhcgFj8U3muKsllCkjHWnkMqVK3OSZVAhc57Oe4VStwTBgouJ1Cn92TV8awsjIibjk1rOX6jFKxxlBB5vbYcqXN+HhBKVZT4HLdCeGwDm8RHd/xrGKZYMM0/XG5b/R1wE6TE3hYtpy3+jrgJ0mNaVjKwMmjHMK0hArZV6GWqIIcfEyp0c2JENnBZmp7eHwB0SELqzpnwB0DPfZAGQjv1Qzl5rqr8bU7WVApBL+WuxRKyS2jlCwKtmL25TKeYNp1YKaqiHffQ9wkgiJEQfv9ZT3swmPffQzsOyaVsg2aLW0gt8rZBs04TcYD6VfYg29e2p22qMPRsattJeFkKYR2mr97HwhTfsegSkRQ88EsKdlRkSYEXv++n1NQFsbofT+rG1l7EhAxSa8DQcRu2vsGYBITvMVzNsS8aQwqosrsr3OujZ5B9NPCyqhjLtT9UA2fzjp0gxJC+P9IovWaowQEyLdzKvjhvmbzgV6RROS8uLUBH+/ikl2eAQbjQfty6y75HONZpsK8+s02Fcz3ZuX/SSAYQvsecVv0BfQf2nfl6r1Z8mTq1PBJANQ7c97Xt3eKoDlPD3SN+y6tIb3QR2SMrK7VoBYw9Qf2nfl6r1Z8mTpXObwAah2572vbw/azqrsvGVqHG2y/VJKVEBA8EoUviZDkKq2ptZtGn51gQ3gONJJQmMKtUUJDK4D8AjSfgg8TFBUWoVJHMiV4JsKYFnNZObO0fg/plZSFXJAweHp2V+4HLjDFAnYxDu6E6By3DAEpLVLRj0Mj+P1TE9ikEE0+duyT9M0s3sz2RncoaUTXtizOc7SPK1IS2B06h9zFBOjZr+MPXeMRXoPj4eIPAfhNFJBAW3VmhtcdWiDhv0QatiE+72WKsHMP+FGNzazADFfKq6lWVyFPQJxF06thqq0StI9MSt3rvGIr0Hx8PEHgPwmikggLbqzR58hOnfG0WVvml671mvHBXWX2z0Cjs6hJZUrS8MPXfiYsvqX+3o9x99mjqlZ4budRYNRc5M/SPN2u8z1vQa1aN4Ecm3tmylmZm4VUaWI1pbDRpGdqqmgLX1hZ2qLZrRGgvqGBUFwUOzRY7G6zpsO57TlK5lD+odHxQl9HZr8il2J2IZkJgN+8gQiguIZCurMhMBv3kCEGKPIgk4pDz9oYw4gAr2S7870TJQ7ntOUrmkDB/0an3yur/DdRtingWAtJuo/xWO6Kt9SMFbNgbrJ8Z1BCF65CpaLiTiXjheXgJ32xWLgTv3NMv5XxBjMEM9MgrHESJMdaZu3U/H2BCPoBMR4dc3GdAP2K232+htkjQFU5rK0TM9E4Jsx42GyneZuKPiDsKIaZSycjcjCF687COHcGdLqd+VqejTXxzfR6ALatT6HhgRj6t9+TGiICpjcXKRG9vHyAr6S8sqS6vhOkDRbz1DCcGf+w+GRpPK74IBkTSoaFU0PGil+kbx2S26kI+wMZ8XKOQg2ZGOttzUZmgc1YFDI2tcMAuCBFGsFLQA9YD344RDIJGp9gtWEXAIFtkrXvKp3Z/To2Yh7vt+/6ouh0Y8a96P2JzCmgQuA3bms3DiVUQidzU6eRiwV+1CpYSFWaGt+GI4t1ykBa0Wcc05pSVsarmAVk2rtFvXlNBPtGUD7q6X76vl/SP8F1PxxSD1BZZiOlu+uKfT0n0ztLRKWQXwBCbia7lqILxWU1x1ICg+8IhJQwWQ6EEmYDuR59Jg0kkblsTaVkrrA4Ja1ejsGrnC4kU/e28glrNhx4eIhPNVBWWqPBBkhyX9WtpBPl6weJu0h+t24OkssNCjbLm6owqfjvE/w6UWKboBvsgGW+0Ya4Vx3fkbqL67YQSddxQGYKbwBSRh1LZqv15v0VVI5HbvqIVNV1BgDfjjrLImlZKtxuJ3b71cu1CX6LEE0yrTPYnrXe4AqV4TwFzS3fVZDLC34Z9VSPlyim+cAE6J8khoVAG3ZcDLPhUgisUrp17FSkg5z+mi8YRqpwTAigfeW8NIaSvDgB0UJT7jANsPPF1eIGA85UoPssDZ4Emf6xCfom/23cx9uZBgXWBuDPWp8ijTRUQc3O1jMuR+ZSsQ9zv4lKt9nDPPfX/kjfZ/LRFJDOCLphKDSAbFIXHlKmHC3JBJADi52pIT3BlfZI2EsJ0Ff1PA+yYtO3hwDCkClBo/Q58ZUt8H0MdfeoXpA5AMj5q1/BqI0VxQo9T3WTwpRAdVcJh026Abin/noncpTsH9iQGjpvAhaWgmCxpVb/+5SOPwE+7jLeUYPPvn9nLJ8HzEWw8wUtJ7rm9CBFCka4GxbsjQ+K8D1z8tyXq9aZ02gCIvJNF4eA86cpTsH9iQGjpvAhaWgmCxpVb/+5RHOyAzHnXF0YJLixelpaB41fanFSwjrt+rwUZZRAxrM822dG6d7J8SS4lQQpD6frZKxwiEjoyKBVtJ+hJyE3UTB+bi1m6gDx6jfcPYw+AO/2CAoiaOp1BOsiItyGiYtsDh/3utlLm10ty5+hIsGjt70taPFVBgf9PGk3lsitDng8PpPHy6G+laXlSfloTqFHqgloHIeEoiwN7NDGw88BYUBJlWFJ+SdsvjoPXUv+xKWvDdkrHuXsuxIzsEnptS3VBgf7/Fs1JoYG0OkRT/HKkA9vpB/fh5b7J2N3kIMvQJCzco/L60XC5O+ytsJe6buhgKDOVzrmzXU+6RryyFx36oPBJWvxhqPTGKqdXvAs2ZXhbqapHldfzbqSyFb+BLUZwfMx05+hIsGjvaengZ4kqM09PiDJVj4+y7EjOrWExzUACSpA+k+7QFsQDu59tMAQ7h5VXN5c30ZeIG5i1uZcVYMTJgCztW8VRG4GyrffGVYF2NFY5Q/qHR8UJfR2a/IiT7BTzgnDbeVr7TIcqB1Polrv5DFbAgzklSl9vRJ54q/9Hejw5bsUCFJEcrK2Jsu9cBOFGhb6LNG5AhL1X/DuB1sDQ3FRaK5tZBgu5vObYKodFKrsuKAvD2KmwFT0BftoRVZ9vsRs5rMbHQ+nDANCJQGeX/7+/xZLklK93s4Clp1MqX2gGXC5UOcS+Bh9rCEZLMuZnbaq5lscowBV+Nqshi+FveXVxEFOvYwIHZK21MzJV/aKD2GDMAJTE6TheHVtXE7flgdS6TEc6dbJhBgyXwPJBxezkxk7JgqeC07iiip5DvYa52Emw6F7Ca18i8a3S5+X/asRQYEBTavDVSnR7N+65Su09Us4nf8kho1EnV6eJtzCyj+Ei4xlfRR4bFVcoYSbX6Mts6hZfOVLoFkYPhwY9+u/Kf8n9jbZYFWo6LEM/lyJSI47uY1EGeNy86R2A1xG+jQt/iXj54QqzYNzi5jHnGsWiTBVCo+GZczRu8kNo7CmlF6T6W3OPpH53Lwzwd00su2R8XE007IA59HGnWF+fAJla8Y4anI86OBdQH+4BGhSKTVKV1Jh59hnN9RDOzz6ulquotFEPdbXx+2PKnYlY9HoV326IFkFRclz1JgSjKBE4yWDYT/TIxjJ3fQhkf+Ma3AWI/vff7auDQVakmekD+odeBZsvu6d9/4lTgEcUZehJiTbXHjw7av97y3KQycDXN750lj3BNlo0EiNSnP+PGDD/nKXLIEIr1+RlQe1a3Yhldr+e7jJYodsKw2Q9WW/B9/il1Ng8VKPX0r9IheHARkL+qqywDa7w2ILAX7WnH63kYSNcEUnLwsd2nJBSahXHScYohiJTOVXhRYO5R1ymnJPTiD4v5XzPo81KS9dFYIAWp30RnDtdrljOcqXa5FRtr2wLU7JTrdcWKkXm8S3brGYCkuoYa/w6chmX3ZhjE+kPLXHico7U4oLQY+0IbUhDJn9g07vVnbPaKMJPdtSKDtNELOJg7xGbeJRPVFMQxCK6sTKvoW4AAEpa7jCIc/ogwC/enoCt+oERQINW2BVUBsRa/J88UuJ2LCGtw4n/3iWjxBa0bclmQnfutgfYPZ1hkKr0AxCfvARPdmgmDhK4gXhaBNcFLEFfA2eVWj+nSCFmIAAAAAAAACVqs2AAvlYkVEhSM231OXqZ1Cr1EuJNHwXZqDVBpL5kDs5fkz1YrsRhVWfXGAEN3mhXVeTV2inFLov4Q/4TiuVlQ93snmgnf0nljtAGzGQuh4U63I6oEohEY0Vt1vK7FB3YQTTfPtvO0mPN0eJBfUy79UQDAk2BLA4MyehV/P3RhHMLDSBjUyrs8VwPHtskOskSw2ohQEr7WoKc5zSKfY4Y9nH3pMzFKP/bhDry+sN5xyweH5t8hQiDpXGfEwwmhFkRgADc+14PwYjj8Uim+bN9JYph8wELMHXzpZ2c0X60QxXKYHFOpGKFTJ75nzrzACRNR6ZwdBVBZl95MBh85GdQJXC2xgwE/MvKhPMVsI84rUWIDuo5gzZwAE4zoC0ENhAY9y7up0TUJN2hDl88izPLXsBmMG9wkvKNC7o93XTEAUBbYJ9fRUQ8sZr41Ixq/ZfBHZ78zgN59s8s6uMun36yWSgBQQihfR/gAB7dCQyghFDLJr39WG2yY/g4lmPL8ZQMEdw6QJ3tZdKluaqDFSFdLZRjMbXzLRi5SL9aJKFWoiwFEgUanFK4IAtKjsgUFl2Hb3CkIEVlC8cxsyTk4Q6DAmcm5ggA68qkoAAAABTmSDocArxkzNJeFzKZTqX41eko3pl7Rhi6CcMCK1aHwh5bKA4My3vdv+cHuFy/jOv0ohnOjHb+E29nWlgd8G0gL4lgHNhQTZYxRKGb1SJPq7AGSwUDZbbwAIYNKv1lbCtoFS+LG4nSpfA6Y41FXiswW0HD/nXt6NJCDm3sLr43xXjYuHoxPIanXQqfyk85+1OFlXiUGUmkXaNEwn1kE4rsuXvRnxIinD9oH447RfcHqMe7BQOM2z7fBTMAHWdPDmxQYWJwseygp/2lbjFnYFO1JEpiyivNLqr6Viymf62SVgV3dppjmtDu5JW8ny6MXCRXQaIrAPT3m3fd1x8H/7uDFrZ6axnMsArr9fFdrxzts/INy16nctsJpW8QpFEoQm8aUSTyUJEoj6sZ0nBvfxPto5rqKqD9FOE5aWziIWVzhi7s8Hs+zsTLK5WIQNDZAxU/zf0eL1kuRiSuzXpLi4+6qnK1iL+VmlTZQuqImDOiJj9Yw2wLEO4/6hdVuiaIIrL0tAlJKfl6X+wZIHvNV5IYANq5R7DdpYSji3DomV3NnBNJ2307W2V+rzYowu/T4Zc/a1CRl75VHhuvCMKAxqXWr/FcPej4BfBVRLvxixhF1sbAkeVC9+xYUDNdVcZK43rK0Jq1trx18Rk3BFIoDYeeZeu6sLAVf8mAmMNZjM4TEkmNNafh3b3X0eLMnS8RBqoAb2+dgccsZjbABreoyXhELRfQbh8PtvOv4R9eahBIPe23LjXnZumEAiNW8LAmgAlt+pQtLqSNNAljLh81WW/smyNwpeVAoAOGmgucD3nw5B4zItcW+ty5oy/GUEeaUFnQ/DRIf1Gvcy5miBsgaQnPx7tUROrRXimbKZo+JPRaVrk3DaKTWBFwxCcU1YzFSZ9WTSAx0XWvTDlrMRaL3lOiIAd6G9B+TU6QHcoACMMBTk8MQgAEb2SHXPjwSp5lpQOdYpzALdecHqRYpWRmybqQUMdXbTUxz6EYNUTWeJ9TxK3RqiJkYLSEsOPGTcv8MjTvH2T9pgAAp0YCwMYL96ejneC7IXLOmwio9wh/ziX/ZA5CCNib6Gk6GDFnHIhBGaZAyUq3ZiiXbVbubeXuoz69PD88KDC3tTAfg9/xxOU6O6kyYVGtqbyJBXXEG2EPhMOWFHddFL3NHiaYWZ1C9l5+XobwZK0GcUorkx1bUfyCsgxADOpI7iG7y3Tq6cdWsF6NhBIbsextLkjZomV3NnBNPPmsNjIZns+69B5eaLWTvcFuch10vP8m2afdzSL9fdXhI/NPusAitZotdPgdqsoY2Jndqeu/1tfSjzCIye3o18ri0YAABpL1mbJvyTQSYOA6yEGNXu4U0tm+57ZFCF7tp8KmLrWCRzXQu5Axwf9L0E4/TwyOONWsdqN9T975yc6F8KmIScCOKr3JYYALU2wbNPfNteH6ipu2dzgmQaTX5LJEgmLDPrkZso1H3O9HdgGelv02xxuH4f9IwcNE1yygWS7RGWEnxNxXhj+DP1qS3JpmrQ3PFZGKJt4K1/juoNNy4zn4Hisy4Y2UE4iGny70tUu7R7HiCUU2kpjJWySvHJZtaFwIfNotxyr2dIEEhJAFISwELuWCl8CZ9oSFUC+dqlc60Wg+UDDr2kjvoYZofDyTfcU6IupxCXYFiQoQOnThdi9m6RbDrvU9E5tGCIekG7volE6LIFd04wtIQo4+5Frsbau6YGCOnSkwqcHd1DiXvFxi9l8uKv6Ae/zsnJBtV6OSSc687GVTmap9RaB9xnjRn5ekCh90durBefyfGDXSqXPfxIjTZVX/b1wpB65i+d/qPjgiSmMPisx4n4ZsdKLoB44X5omgf/PxQpoPG75Eyh2OlX3UrUOO6zFBepM4qS5JcB4vzzrD2ZkAHyRIVY4GUioT1KyCQysOs/GM8VN28N/U68GQ7jtNvtrl5Z57BP4gBWowfm5xDAEDMkLLekLdeTJVHGpwUBVEp7VfZD/J+cikgIic+1QFtbwgyaBjvT2Vjra7p2uoBZQLJWGJQBZbNwDIShlK9O6R4am7MCKHggA5IKU4ThNSetixhF1sbSGhUcK5Xp49RGTAIlTCUAMpsfh1+/kUYL0OEC4d1XYwCb3kNHxYcB3nv+G/iJISOJbEsbGPoq23rNCt9BcPI3EB9SZtCAoVMt/Dxth+EKkqbE0J5aoPlQWElAFwoWemGcRooOViQS/5ZSgKayRe5pLgkixKV2T8hbrQW9BmBE43JXozC39Hx/BY+WUzDN4fEeHFZIfIlE2+snD+ic1KPs2rmmYIxhAoYvpxCeTGH78cYh2yEE/+Ei0d6wBWDNT+AQaVfhKCXdugaDehSwpL7RfG7ouDzI++FsYbH2s+lhXw23Qt/w4k49Ty+wq2MxasipOq8atpGBsRv5IQAACIO3FLIaQC49ooXu1+iz2OYkN0gb6dxD/ntlblicOLWDxO3y75rQZqi4tdzgpYLLAGDVW0JYawqoRrqAEfcjj0SkhO2+na2yvpGRAdHuaMhihP3gInuzQQxn41fazuYRudI9EcyKpviZjzdHiQX1LDRhpIx3ifUCfvLoyiTAFRr1qia3Rc72uaCARCoumdVfocBFWsyWu/MDeMyXGJ/4a7vaGiwFUFxwGGqa3L2YWXs59W6KKF3fbOchO2I5hDxsuP+4dMNwrx+eS0uanNlkibi00VSWioTKsVsDZG+WFiu8i+jH2+5XMB/lu6CxPq05wIVoKdq444Z8GIJ2d9706FBCSHAoxrlcSKkCOXbia7VbHGNEjmyrD1lJc00KzOTj0HKwHHkXs/V0oZWq+Grmc1I9xXh3/C/vmpadEhWO9duEUDdsnSC4mwNLxY9QG2SjB+6u9tWbMdKbQDwMjyO/Fuoe2T8d5/yZ2weCZYaS/gydeTJRiVQgabhs5G5AJHgtRQReJPxWoNqq8nXKMd68OFdmBfjeznxuonfqQNmyWUE07alq6P8KEGCw3iOw2iYNINS1gW2nIxMwSOa6F3MCWhgER6odKAenzloU2Ta31nlY58XYOcBODK/Ub6n73zltUDSdk0Oe0bVCYtlCmcwcVyZNEqmF3YFp5oLVktrW7zY+j8L5GaihdvUqzkH5c2Lgtkf/4Ut47Yb7T1u8yRuV6h9psa0ZurljIrll3LoYVl0dJSAQdXr4W2aHhAWUJV4vjc/l0i5rxUKLmoH+rVBNKv0up0Ja9DweLTC5ahvHIUuqiWQ0H5+eRw7wK10dVudX6UAdQzeZvwFhbG6ZPVP4gPCJqQo+Qg27ecMaun+FpZLKs21nmkaEuF22b3z+6bH2O3orQ/srFlELvw3R6w2enRm6KH04KAZ225ZOYzSV92lfksIJPHNbagpua+L00D2iEZNBva7uCf7em4jUgxOVG8tA1kCdIxk1XyplPEPwN8dbIPCA0TVrV1kw/3mMgdbDR7Xsp+e/6hNVGD+O46QoOgXZB9rlEnXI+0cay+sevEWpnJ1G8IkD9CiNnwzkDycsNKxil+y3mplC0nqrtoRAk88qDq+nQ4gSKqy60o4VObHggIF/6cmmi2acnM/kh6iZZrga19vuK7swMI6wzQAw/nylxeYmdgIQiOQH9jN6i1Y80+wsz8KEJLKXYdGmBx+V/ir9vi8Xy6CNdj7j9JxcmOD04JtG0jmQAAeD7pegk/RNcsoFkrDEoAstm4BuVHqkBpH57P4GQpNg7en4equaw2FpvKA9GbtRjmuii6xw7zEkRFaTXUAMpNjNQC6favKc7ooHU/I6lZw7XZF1BvHAIad3BJPle0VIJ7C/45+vMnR64ucNzB0efcKExdk1mQiEN+zVkR5+c7kR9mDwyjm0BU4byjdflf0NI85EdW0z6YWx6XTWdlS1rD9sitHjUaonBBIgy1/cSQjQIgwr/uesylYZXgh3gG1JpDsUUjRVJeGY64KKkCGbWBuQPcRYiGa3Mjbc2qQ6P5KX3uzHV0ZNZIeE3PWB1S3u67zAkZMfr7bIKigZMO3uu3ANEA+EiOHhHTJ1Oy1N4JD872ursFUaWksNqTN94ACGzwDId1wgLhZ68kFh1xCA/iZ62/X76ST1lMp1HjcS6k57uKpX2CQLQreZ3AMjg7csdvgiUZb9ZOKIixgKw6OWbEq5q1RmB9idvKVrWvrCm7c4tYOgZ7Byx9Jn5VLGho3eVfdC3/DiTFd0PfTpSC4sKTnar0BOzb6hGIk2dtegxiz1oaAsA0PFx661zevxlA5m0vyPxtPiKMuql6QG3xHId6QdCCb2wsGFwTiOzi9W0l1pl5IgiRDLbSqkNZEJUepHH4mr8ZErZkfffYRSvNT4xABI4QKCHNCE+WdnayhPV8klNdLfEJk60CZcYoj2ymSm+ftLrzyVpmT6jpXai7Lwndzgw+sfLhZLdkjTesCObGA+UWwvc4rU9xWqR/R8Ss63vkiTC0aUcnRtVAAhVearueOP93zKqDN/IcV9y4oCUbfI//AdpWYPYQG8uB2JAHAcMCanQSH/6lxbAcZd1wOwyL9NGi6uiOraZ9MLY9LprOytAqN8U0rU2DvNVUvGLgvrLJr7uBjFK8fUujj9YjXD9LaECYNNF9n8Ylimc8HLitqSKE/e0d7w83bkRC8pQBasH82L0NF+jtUcHVAh6iBmSFU7+v+y0Yxy660HBpwT44YDkKVZSyZ+n57IOnN/HXCoG7eZzlY2Nt9bGFvo7CF+wAkLYieG0TBpBqWsC205GFZ2Abuj9Qz+zSCiXATqcDQI/O88tsvwnyokfMonjiilrEDe/2sMzx9syO9YqD1NFRZEglmc0kyENytT8ZcrkCka1vc+wnVI1k/APE+iJha0TiZAi9+AIKHOaCQasB3mpAT9b595dZru3Fgv8JAPbsfhIgoO9y0X1hOWWco/FfX+qXkznWsRz113g6TZZlnFDBvLPL672bPsFCh6DtwAKj4jLD4hso/gBElEwZfeUvLF4VS6IxU/ltpim1JFKmAy6BrpBrRJMxNpxx25hx/5QLB1aB5Q8ei92jpEO24CzjVf1Jy15PwndylxBoiHarw/YhSnepM+T9awNVeqi7jRFyYXIwkAYsL1HyDwcl7aJRaIvOaYaGigr7MEdqQOfLH9r5AHnVUje5oJiq+WgE8CtVZBF96XTvn/TqDvkiDjznGqe+QNAfj5rJmJuOKobHl/vKJjw8Ti0XMpFRfEhEyQSzfbhRUwq673NI6TO0jGcVPcAOTXruelcuR93/gSPImpB3rBmXuBqlNwqUngyJylsF8FDerzTU6VZJwHKevsFLRdelL3pblujuIYHXauS7/FHudpfXKT+HdsFtZ89EEo5/1zmVm7uOGgKozzzEWw8g3PqWW4FbvT09VaXSUjfD9PJvz+3j0Mor+fd3xiceCRIVZm1JA7WRBDlbqo/teiSQct+ygHbiqxh+Q21Jh+pwqiB5cAFBrGznKVr+QAWDP9xLiMGTXLuVHUjTrjn68KXiAuIgH3d/yUJB3ZNfpE8w7EAkscINy7dGr+a1wfxXvgZ2hUov4xNHqR9aKTzfGWyjjfToHxrpLFZHP/BxVAoH9fcf4D5RbC9zitSq6dSjqE5oDOkryT5L9Z3iVvxTJdkZxiZ0V+ulsJ99qSjaoEkhpw3dxJVtvR7Kb+JBzqJff5GunS98X0anS/VyRN8zyib/sYFxgGUjCToiGKSa6LkS8HgEPrdrTvQRu18TvY99sGiQUCDlsZhy9g1gQioqkcZnUAh8Za00ybuZ0KeyOFA7WYfQDQrSJ2WxKQqe9kmtZ3Jb+2s26ptY76iFYgJvySsqxGjTTFeVKE2uQjknUTX/vFHWdQAAEKfXKnH+T2D/5xl+h96RBPeCTVJjt5JXZTBiGVB9KFZ3/HYfqveekDcOtl+V/5UxAbUUS2hgb9FDrwb3LWN5HpwBjMD2xl6mcyqv1R7szmOajPl8VgJcfG8zwCRq+LhgHWVpKdcAoQepnv9MIV8ouZ888KafX8vs9WygJLRHwFvFwwDrK0lOuATwwD7RsjP8p7Z/d/Q3YWVke3/6lLUPHlMPc38Jiwf+pgdVWl8RpEmUhYHmA8zHFhyUqSea/+18x+5UV1Xk1be4wky6y5Si+jCsQe1xQs+mp0AF2Voxr4XdGMqhNLU+gdkax1b2WKAXIzHV72pJeCCNhHvX2Ox5NnSOEgUjcf45dxOEE8X8C0sMc+DnjFJeNAbT+wzVqubE2iPLU/tZQk0UmRUK/RTQWgaAeXszSVyEBXot//7nfbVkuUtpseCAMQiPtMYk5xazf+IXepUv6EZrWJ/aajWxyLQ9OEpvyJnYv4AOGXR73VXCh0mgBJausn0+/gitf7AL5oHAlqPNZtFQmt0JyMVEdQCm6IsYgoCHdTJ6zC+tyarH1ICwSS0DcoUI+47+RRgvSCafTCMp99+CzPudUvDIA0ByNk4bbOkJeW2BdP4025K8G5Z7fz4lFS+sNst1R7jkCnIkDv6u/iXXgOSikVGLzizXxu1Y/LqedH00KnpB6d9tFG0BlZJWT24E4URmPVci3mSxfgsPgZ9/uYMRBirj7zkBYlDlbqo/tee4ozFXCwD6bmcvt/weAe6cfWaEaIQQvGEYx3ZeICIxJvHJcTzDsaGPCWdCLANNVtyV4NiNJsonTHHTieUCpd1LWIG9/tTgJXJE3zLGmxRbTo/PK8+aL2ApTFUKxfpWT1fB3qvn6oe72rpgpiWEVyCCmmGB8/TYuRQH/q2a1sUOthmF/F2oE7AufTbsG5sG/IDYIFFn2a+hjYeZceO4ElGbOYJvn2EAax3EQnEXBtBXDVX1bMjbz8fdt+NzZStwhZCQgKfaWoI447a89X5c7AewxORQ8hmX77a139XdoEVFYELKb6A8fg5MgVETm743MqTJcbWjMHf2GxvIx6r5EInQfYAOTI5z2XpPh1ZWTvhZRaWhtC/R+bH81ulMYasn8pOeTA20ey73QY6/XlvQn7XC7T6gDKRMP4dXWfP2v2fp+rdNY0PaVevKIFTepuZ5ATh/Ug+7GytfQlLrTAri0tNmTRbo2hWbiND8z8I+gSSfT743L4Q4pij4chzoNMBHWaYCNWLlF+DvXHxfhWSXt5CCYMfOOPWNyNIK9qWr3jbJ8dU4fMOtu+qFtreKzRurRUqDxort32gAFyk4Vbe/wTuD8DR+NlGJArf9Pc/y8Dc9EAfDP9ofpoJ5DL+7YSEht5r6XKk8cezykEnzGemNINVThKZISN0d5TwhlPtxJwPxN8xKl0WQKu0jG+wLuNQa2/BxtKZ3U7tEzylk/kL6JJHPdKEZCdaoTOc5reCO7I/mTHIPBdU3HN0OnskL2HVS6YhHdhYnyr57zJx53AL3wxxbKJyyg0WPaFIbykbN+9AE3dj1HOFjoHsjulm+7APm+2eeMRZelCG2w/JzXg79WhB8oxoBb+OHdTEkmoEyLBLAfKZ/cY4G3y+SPK6ImlELKjLvEapH50JTBWcL+l4tocCi0EDwrDQOBLzopY/S8WGbKHsXo8w+oSkbLQwZpKnjdVjucmtuCKVse2vYK18wWUJNN1/mMi0EyxocslRlPO+qWZDa6RVQdKYbkWH+t7QE9Y6l6z3b2VN6pw9pgTZqbRzax8arCceU646B7I7pZmlH8MUDxMX3VTFf/utWAY2yrrElwfs0aKXSATwlAVN7BR0cn+dMnGRSnEZuaGouqqh58Kd0gFP8l7c5WgtIFfPC9QPupOAOq0o23ZmF2Sk2Lu+9f7JUnUwpfsMLiy49HtaCYGFNBjjXXFrMFHz34IYKf7QyaQdyq87IZHGiWUvgQMVHsn0XhMu+UmzBgOBpl3WrsMi++WKrLOjG5JEdW0z6YWx6XTWdlEVXWQk4aO1X2WhtqFVIAc/4MnXkyUPNKwZHdoasqQQlKb/+9X8VVNryC7pspTz3m8yzpv+K+bWI7HyfWm6NDagj/7o0JkzjCrAQ9wgtJ9cAV1lgABaQNXRsACauFq3HiSI5HWMwsNzEPwTxiUz7saumwkcCuJJo24E2jtv4rmEVQd6K4VNYQwaGj/KszFuKlMDzu+nnAAihhoZTkAfgeF+n85XDKKuU4ppKHU7KF/0GRTIf3/x3eKyJQbd8I5Enfe0YvUSovWWWZzmfIQcdVtGJULkG1CMuVXmcRHTVoUxadcFJLbtw7YK1Cp6AOA07V8q6uRikmhLQLJOkUoB2QhwoWbfbxFHxmrjsMrt0dCNESLauWgADwxrNkDuSaW5zmgTzjDFuvU9BCRtJ1BJUI7LBDY0vSMTeArLr9EIqvaw8INfcvs2V5CPlg6xljiWSTWegLrmlPn9QlFSf4v47Uht75IoIROjdQs9MNAG6wwRdBWvyEqAy96d0io2FI+GwdM8GKTp5hh4SpPJBkBRzZ8Jutf7kfibA0vFkQszKJfuFU8VjDdbBL1DE11uHZmXEa3Zx1RjEkALLCA8Ve8NoQ06cuW5U9LS737nKg5ILVFbmKDTRPk2lJY4Qw+z7szqek7oa1XrXw6d8l7kHguq8dMROhLAm/avEjuwuAZ3VX/pYbwy8u+PVZUJO3cGgvR+Hbz21q22QsdDGyWaOZg17zbl8Zx0D2R3SzfdgHzfbPGj5e8s1S55iuopHF6GNsq6xJcH4H+2X1HsLGyNhEqzlZokAdIDOq1uJq1bJzONsj9ICEgoXBnPYeUjZP6AjFpb9VoyPCjcBNBd+fqmx2ICDRmGhzf0/exWa8vE6V0I5akYdDIPHYJ7G9UiRyXLMIjqoGQ9sUlKlceKCn4P48YPBn5qxpy2BYCfyQii+E4WyyutnmO/l7jwGLSiGawDJDJwJbKoDZDAKkgqj8IZIEnPLifkMdTtxhISxJfBt/0Pf6WVt68zjpeV5TzJ32tVeWJ54mP2SewXe2LEcwD7hWXGwmPTBuLB4ZvHkLSiN7VeUxetLkQ9sAUK0Ee+B9mJjsblwwHjhthqOOrG1jH6Q+/gsJnoXS/EqOg+x7kyvvuxBN+qazzP3xZRr6XkNEtDa4zLOctFDMfSSJsYT8/kJ8dzU6qF3kTeVAy4YQkCsj2N6MWPdWfhbhtEiHZ2J9nLeAiDMhgvn/npOdUorB1PHN6waGzluXKGKzOWqvhlD/YSk5LZDediT3TzdPU8DMUoU8otiCGI3PCXPR3lQW5BDP13oJ3/io03rx8I9hDSO3EPbek7Xq6xxmXJy3ozcS6VNC1OMg5J/A1+ejphZJMs57kZzy70zazraaVfSTpfCoDAFAXBTQP4l6wHF41l9qgVo/TeQp85m6tYnTqTUeUQkPpQh3Qk+xp8qgD0yIMfm2FNj0Nz+Vc3pMFgsK04TKukLtBMf4RLJOqvr5KcIriUyki6iS8lxnQGHsgXwFact//7nfbUifDbl+87nWSjVPdOeWuf0RNnI5HoEq38XNO9GUvoDxGe0ACLkjBrAZyLptFiGiDqj9hFQAA6hGQnWqEh/MYACr2PqpPat7HnGD5Ox8HRq02skmDZZ2ojIVO/kqETRW30IDjddi+fGoEYrpSR2YbWu1/FLH61IKk8PXlaNa+D6KVlR5zt6fHqCB2+RShU9AcuK2gff3n3fFjzk5pL1nw7/hf5tbSuqZpe91gl5fbHhzS8gPPAA4MD+mQq5iGIUfBW9reo5kH4w59scWmhvLpVMqKKCnIwgZ+27QA7fSJmfFuLG6q/nwtrwMUFjnrbh4TKdEVcjnEMDOM2STcuVQrBn3Il/RXdU7iHFfcuXw5NOBDUzEqQXwwi6b5Ok3q0iAqv4V7TzjTO1v0IdplNAQnw8Z5mfSGk7kOGLzLjB1jmZ5mfJY6nGY9XU1TRdQuOtGe+GPMMO4YgZJBzXKIINvXAAVKOkMuS05aH6YYzNlZusNQ1rFQWCrDfHgvICvPhz3tbI9xLx0NG+q1wPMA6jRdT5OTpP+cuKAlG3yP/wHaJVMt27QYJATH2UKDIY8Dj4B5TCAboWtEE2j3gyF+drkjXm86m7LT15umIAE8QZh6n3ZEwl4ugQ4vhQHihPUCZKIk5/9l/PngPleUncymxud7eplpAjVp1ncl1q/Ahzq3h+LuC67EJ/nupk1d8sLdK2RG06ABQxurwDnwiZO+b4+swpjv10kn1N8TkDV0VQ1TLgIss3r2DrCzKpXu6Pr61mNjx4Qv/O1yRlIozALeSexptyV4NzaN7/nr+zh8VYfuugmQs2FUJ6gicWKySPtxWlAjbBBN//YA31kpZxqEJ+iPwZDRJekAlAHECVsZQSBRBJHzbTNCEFNMrBrhY97Rpsu+R2CKjOwLUGLJsG/BpmA+lLejxY/UhiLQ8sWvUR68kHRlBoxWJ5yRHwJPWlisMSb4+6aElRbL0P4sT/BvSIJ7wSechgeCu1to7Te7eH9Wnpw8VOgCYhpO0R07JX+gGKW30UohPEvR2t4yg79DeG69RIKhefxpORXALIDWwkp7HmGoH1stDCZZ0j+uRVjJD2AfTczl6iS8BUH92q97Rpsu+R2CKjRpwutzkxP7flqTz3a3VRnwv3IZRb2m7PR6xBjzRHMdSa4drxo5uidUK3nQd+hu3OilhogLUY/skzialOdV6vNN2Chd72dS1OxL5u+LHnJzSXrPh3/C/za2ldUzS97rBLy+2PDml5AesQXvp0CEXj0WFMOPeaanSrJOA5T18+9FA80Vp1+S3aYVqrThrUyXvK4eqnVQdHA0mNTkB/AEFDnNBINWA7zUgJ+t8+8us13biwX+EgHt2PwkQUHe5aLoR5QxtLLOUfivr/VLyZo0Rgbyxg6Zi9EbzPAUgHMlvncIYlRtL62XXeRTTUB56Jhe6brUfoocl/tLCXED1W5di30+5/LmvvxPCE4Bja8r0bXxcwxh1uT/PyPw9X0wVvoIpr+2tkgKGlkY4pecsMt/1n2Sk8nmZtf93h5GIZcnovgHxTqApvI5S+7PXMOL/Umo8ozx7YsUy7pseRrh8vnZlF3PPorFRQMTVaUp7cMG5fZcM0DxQpgvI723/hWlLvZ1/e1gK+dyFyGTiPluZpE7547pKwZUfeYirWoWxinUjBE4zM2CZ6JZe7SDdSUS4eM7J4QaNSw7chFf0MEblAZjIgLkLZNhYtPqu2uEjOAv522/tcaAA9Db4G3YI+tFAnndp85HqLHRGSVJxQ9hx5rovxgUWQbE0HEQetzdX2YA79sp6tVMGwB7FVbYiqoPUTnumvUv32YA7yLgxw3QIDxih3c3PleB/Gk8UVDrXJ7sj6oBMJOmthPVxEuZaOQZ13hAkrNXKK5aesIC9XKvEVSem3pLZdbxOLzCpOl5TcLpX/HkCRQJ53afOSGTx7CaZ4BTaUTsA7AwSaoVPOaot1QKbK8wbAHcBQCDIFwGJM3k8eYWGekCKkTwAHpIlhJd8LB7SeNE8TA7vGEqN7kpmk4ULsXrueGo/JSYETGQaeYn5I0B5rpogKAfK84imq45u75weQkzCjJrVSnzCOKVdnRAIrsj6oBMJHkJMqCg4iD1ubw+tg7Hk2dI4/3fCfPgmQOLZQ/avxG30DcrfArumx3sXzZU2VRnJ0SKOV0r7sDE8QGc3d83GVVGTWqlPmEccSmzPHsJpngFNpJFrYaTxyByDg+Y+2kGn7dMhfxc1TzCwz0gRUlemaCOkFCb1J/TkDCwe0njRPEwO7xhKje5KY69b+kd1NJ45A5BuXrBpcWeZErrVLjhHIDqfEfh5k5dbf2GpMSccNqBdFhMnptVE0e80QPNT7TKd24UgSuIlzLRyDcvWDS4s8yJXeVRuo3CuA6nxH4eZOOTpZYQAD0QbjJO7IfQnPUtDDsNFjtfpHyLNibua/pJZ3miB5qfaZRkhm8OEPbGm197mmdrfoQ8JECCQuttECeszyOmoiVrXQpBcoMmGhlbET1ubntfFqoWSbq2O++nH5irDejqPAwfGT5fWuTf6YC+3xnfhUtTqu1pL4nkNuRyBVCRT9xMsSxm0bvYcFXb9WhykTMqSAv/bD4T0jq/te6YC+3xnfiwR8R0gnEmORYdkh9Cc9S0MUIJHFD2HHmujIebXV/grsu2DwwcvWDS4s8yJXSWBD7yyRygxYL0KJ//sLTyeP8R0grBRADVwYyOdbIY025K8F9QjITrVC1XMbKSx1LAG3yOUFcgnfbMkDM8W/vQ7quQDanQPrrHaHtJ40TxMAfBLm6SN3sdWaxuVA2DZawa7JvuTc3C/JSYETGQaeR0SZv9fVkiNoDmpU6IkYRhCk6Xkn3E+tkZNaqU+YRxTL5Io5JAIrsj6oBMJHufwwbCPtmqFTzmqLV+jtu5gqh7IVEKrV9flfughh3T2ZldK+6xsoGzd3zh59yGNSce0hHd6V7T3o7JLWO4+95ogean2mUd7TRyg+RbkLaE7qd3fMpKaViIpq6xyGzOu9OVqnad03sv8brYietzet96/bZt9BMOXGNT8C4gkto8n2v7OmOBv+jjRmCuuglBroLTqXAskgaZY1TUs5/+hdkU7TJ69CV9NyuMPMubIQSOKHsOPNdHYaitKHZqhU85qi3VApsrzBsAdwbfMdqcB1PiPw8ycutv7DUg94tsnbi1gIxiMd86xMsSxm0bvZCsrUia2kiJGboHQoCisdumJ6R17NRRunxpQTk6JFHK6V9qQ1HwAB6IPGG0tqTj2kI7vRFZ6/1vCBwqpXrwTv5bDs1Qqec1RavrNQeoiuWnrB/nu+ncnRIo5XSvutzSeFfAbtzLKdEValA4DXkblnLgVNY22s2YLaj2stcrb6qMmtVKfMI44KnZL7zRA81PtMo7/tLdmqFTzmqNSWsjOF0i2V5g2AORDie8Q7p7Myulf1JUFAAPRRb+y06Cem5XGHmXNkIJHFD2HHmujsUh8OC7fq0OUiZnHe3RCq1fX6J9nNe4CfpogKAfK84vbu+de4BBL/hMpeQ25HIFUIvN6e7I+qATCntvlDqAQcRB63N4lfGwNP26ZDFdhvMvmdhCkiNoDmpU6IkXA+nVdrYehd4SQ+hOepaGJE8/L9bwgcKqV68E3UHYuxeu54ajpqweMjnYfiDm0187sCySBpljVOGIgrgxwlanT2Rk1qpT5hHKFUS3hA4VUr14JxN/IOIg9bm8LboNXtdHUeBg+VLoYW/zXJLGP43k46R7jZIO9iTVBjMQgkTgOSoW4CwgRv0U82/2eao+xZ4S0I7RQ0MHkDyYv1ib3vjBqwufZ9i2Aoxz3YwnJAnpanJG2sRbYAfXL9kBJAmNxflBGU50XbBYTtXXLDwxelcVfTtYhin/nTEYvng7DVNIJCj6DEklUGH3MsmFoLNPruiwODWKO7ySwzpcSlmdDQzL16tTp52eC4ieRg5G2Zsm+yUG/giABzDKfZ0VlAWi5Iom24h9hc3ab0nLZB1uqDIGdN5Zd/9HjEGN98MIkOupaG/T3SobyMZ8Bple6/BHnrunFzqnlLUGgOO4m0Au8f3/sFG9bPQnDgm+9QBX+f44gyltwxZ19gY0xCa2QtSbVdSrxMOl7GdQ5dUFW3NCvlXhgKHw2o5cidKBoGXlPKZVIR7b0Khifpiw4BG7MBI9YHEZPolcFwOuA3nMop7+fM19hFDlqo2gHjxBlHb067GxLTY4lsGwiB4Cg8zUQA/8EKgtiwt2VDwOEEhRgkSuu96QH1iFufHeOkUxRzDUNjdCy33jdxq3NRXNhEDwFB8XPqPrn+q3IWphx4AtU1nKDg3vcoLh+UqeJkKppgsU75V7Mf8FKcvmqWVtn90Z/rcRabX/7rNXDemloFSOHedu2hX34AYb09AAIYp/h8F3QAAABU80cqTa0SsD7qAAIfULFGgAhf0AKv7P4wAACKZgBbCZdX8L88ffgAAAAAAAG9pmk9x4AACsw/2sAAAAAAAABaCdWc4CWs41AFyKFgcD1ARjlau3B1dPyl+AAossPeNRFlWEq8AERfl6YPxmeNOg+uP5e/1rx96FAIpiGIQgAElhAAcmUkUZnqNgA0dRyCvgPQVr/iLvYChoguLfMODKAq7sx/zRhaUIByj/8ABq4QzNrHRABeQ5+bvdTh0DZNzQnlqzCAbesLlwh9ZKLraXUkAS+ESdy7ut4ZlTUBHXMoA5qKfczNNz/TEAUVUBg+Cgi5JMueiYMT5kIkg+rKuBevDD2LYiKO+wPcMfZ+9vn2CXVC7ragFh3mVwSb07FateN0Mitjmy47WduSIxlsx/jhnAOZJ1WLuLVFDDXQ6MIAACIWmgANC5IMlG1Iydi6OVtioBaQJhNQQAAQzWAUmOAADEBwnHNa3cMEW+jRp+9Z2iQRLMSsTWbOEAQjBJyh7u6j91qyhPujuBuE5V1XICsXOghZAh0rvLOAWgBnU756z1nknnMDUbJnknBTImZj/pI3OQRqZjiKeJATGP4a6AzhwIJV+p8ACWML24AAAAAAALXvMACDzjoRXRAh895+3v15/1ITEx3e4Jc7QnBCjgAfv2n0hYwAoqoH2DaxAd2JyKAvJAwfAAHxhzVDDDpI2EMAIJmPaQPp1Bna+4W14iYgz5Z4d+LvvYkHbtqp2bIkmfl/hxI/HADgHuwdJ/kYAEXsDHqO9YHL3d61oAAJbV0xyhABXDkAAAhE6sDxQ3pY4uzAR8bD7zAAm0fRhAACwiAhscAF87b6drbK+kvrdBzyoRVEIX1r2HvJtGH1gHRAklsFCKOTDkUiW1IgKNQSHwgDouZu0eAiilbivuUEIoWUc5R4SSVyItlV2u+vO5JO1isMZmY2qomCKKQtQa8z9np2qNkYOkPf1Uk6taeV8MLW6d92PsptgArAImGWDlo31yCaLuTVp5dPNV6Qdk5jv7rZ4/h5KgRYVihRDREFESnkd2UwJSNFaEC4A7Pbqy/q/U5X0Ujrolxdjp2oVsc0vZxiybG0IbWs/CVSlkMXT2QXsD/D6wgAARuHAfcaPEc+ymY5Yk7lLD6TzRgBCszDthK7+7bhh1EqQe63MD/Axrl3dTAIH344v0q/+Gg+rNoAf84l/h6Xp0oBVqqCWvZ88Ceq7bNiPMA2RzYjww0XNhyez89imXZJ0xsnSuYxkJFsgjPKupEaaoKdeOIWeZn2++iEkIvsx5WVVIjgQMRHduZsrTNY9ly+nhtrUagxndKhLied28Sk+Vqm1CEtZMq/xCFW/tjmEbgAAONhQPZ84Kw/fOwW2wwDBakr8DsuQAWpGU7j/oxMkXteNRbjahxYx4gguxL3YB7kdYX08Dj6LJ6dku2LE9QbaA6OaokE3piqJfgHfPWeNp0qy++PrpPDzz7kS6qZjliAEa4SiyIzFawpAvVg5Q8Ox6f2EdX3MX0Bwtp+ydl0GwygX3fR3TlLrm5rNMCha3cLqIbirhzJEdkXJagTXFDXEnkBcqkyjLmIEmgPBAByQUoL6e995kBduMfdzc4C8BHktzZbidEsgeTHaky6Wo9XRoZOMYAs36FnWSbWH6UF1fnJ/AD9iu7MDCOsTBfna7W5EmSkNGHhy58hDvV+XamdoH/cn0zgVgNXjgcvT1f/pgoTovvhG4nIkhiDCy1HELjkogvLNWUITKeHieXI95fCvZId5T5xDRKXlMUyT8GIccAjpoCVnDGeTgAAAAAH1h1nNKISaTNeS+vq6Ch4SRk0kprJs0MF6TfcVuL3YqSfpN7qIbnP49Jb4sBr4tWq5ueeo2W3r+1nWVUJNUkYRc+QuGXJ/M0gmw/0TfWeVjnxOy0F2BBUW5egk/RNGJV4hoQN16ZTcZuHwcEE5xlUTCyibKACfw5KzBbgc6rlEkJsYMFiCz/61C419zwdg58vZJLKxuteW2P9COquu0zWmrFCKoRO1V+cwqSNzm/W2cltTcptP2g6gz8bNBwAvR2vh2IPDXiInDAj6Ha+HYg8Jg6QVFkaijAblXsQKY0G+O3Wwvk/tANjf6ICuS9t7ExaAB5Y0jSBDi8AAsQ71qNa6WZvgySMghkk9RUvJ/urvyC4uj/Cwb5mcYTmASz28aeyKoLuFDHxQsyVfmjhEeoT5V+sCSXkt0WBe6PSBOYvTkKBHZCdKX35wCSqgvKuo8rSqlCOMqmLMqKbdPNBO/pPK6DhFsl2Pj6hoVa3yGMsOjdPri6XWd2vWZ8FhQBwv4lBfHI/zWj1RPzE/MT8xQBVUGTAM+qsy1oyB6dMDCx9OhMrXInQA8fybPBajf4v8C+t14Yy7GaCHV6bGiAaEmjPr09SLq1SlC6rG9qXrUsPRAMRQnUci3h0/oLL+h8x+7YRAip0xNChl2w0kIDnff6g/kjHn7bv94AAj9rTDcRJsKbMdCfENr0Jh6jKGkvmULF20zm7QslJ0X5cXnbO4T6gnymHurQPM9wJL8bXMg7kMtJzK2QFUKUnPZHZNVvIFyYT6Mw/W+m+sy5KH8CJs3pd0h++0GoiEqgR7qv6K2tUBcfOxidYHke8BhRJ1c+lbO0/pDT1vYOUPDseniCb/1UqwJ9CinDaRgbEb+SEAfEgMdDbMM3b8VGMHnKCjwZF/wpCVbij2j+BuhRWR1sq992yUqRnat7UukK/46xZ9bAy6GEDziu7MDCOsTBfna7W5EmSkxhkDYzxVFVsUS0UtG2YzOH6RTSCfMkBQI32m6bdoAf84l/h6Xp2r1EU2H+JWqAuPnQiayF/t3gaQAKTVNgudLcg250UrmNOntWAq8bzXUU9K7eNGvsi48tUsk/J91IzuSj5EcFb5t+9yXjEAATlEFxb5gZ6AUmJekYAecV3YP3hBACwO1LT043cOViuu0zWmrBn0N6+1RO3N8S376LXTgcWQfsIpXmt7Byh4dj08QTf+qlWBPnF5WxFOdNzWOgAUm5xqVHjY8wg8KHAhcJeREAHkgcOT8n3UjO5KPkRwVvl+KfZ6EDVOc6AchkC/YAmrhatx5+KwYmigmxMC1UVLPNKYIG6ztXPCxApMU+5FqHwugPeEhSYIh2VuV8qvzEQeNSJCctWNiKIe4Z+9HV5rpXSNv86zNj0PL14Vhjs7Yhz7HDMrS+Cd9SgAAAGEywk+JuK6cgZ7Xn2i3L0En6JoxKvV5mPJbmzMHoDgc1luXoJP0TRiVerzxE0aWcLtHRS7egUorQzmExZTwhkyAA+7xyorqj5UKtJIOAXS1FE7c3xLfvotdOE+yE2BLRxtGoy6UzU+unCzjFkpDbYMAegENzTzHc0yUfrUPj+DGn/ABoK/AQqva7qK+HaFF+SF5jFsnbiXKIqTMbHj8ZQMEzg2zYj0ZsN5U2EUe78sCLL/irMzzSDy9eo3wXzxFEL8G9XTH5+gyBqAfPCpTgAAhpoTF/py+DHpOFi7aZzbesrJlhHw6OJ7q5wM5o8U8vX3GHZU1NZWTHDAYTN66mtQf4BTNL540jtK34in7zRuo7k5yO/mcwCW150S6VXOpI7PHIF7w3nBeiYzeSbqdfm9q81qzmb/VV/wgQcPUe+VbgM6jSm3W/rSTEMQho4zARuM8VRKGHlJA52gIMkGktNn13Fi2KfG7aXViXsaVVXl5NvwkiGRU1yOqOzNc/22tEKX+uqN9F1WC4bFdrZh2BLW1cXgAAAEnhDaI/QvRf4EQtdZDYc4EjWrQxSok/o1TEdXR4vNywF+cQ0TiqTy0fSeK5fk3o7L7qXBiUOr02NDr5XChAtW+54GJKBDmzCaaR5MlGJUjzVZvfdzh8uGO1fd+6ZY+oNF+dIoPriMJf1nyEfAs1tazxPSAA9syI0pZa8DpkOjSkrOMaQp78x97y7L9TUEfkPZcrIkWB37E5A20tkYqCklQlOGDFnZKzz/EYPcCV+ioz78JsvmgXQ2xyMiaPlO8OstCipEKnFLdtNwDGshwP2qc3RLBXPVD5bJQBzbcMlsoxmNszgoKuDUKLxLJA+OaoCznzkYwABGMfw2b0By+E0jjAul1naDMv5CUdXlX/DKhQ0IpNJG3QmHqMoaS+XQUBSdrsetlejGgoCqFKSUPMQxSHtYGFEXALOk8YOUPDsfJNPIbBjgwkYF0KJ5NOl8BX5pxme+HIWKQYH7CqzJOThED79pszhBDWPF+B1MPskOwpGHSltjokt5uv5LkLwrUh6XLdMLQXIiu3j5OEn5Zu8I/QFiD+pMRM2kSEaoqq5cj3lxGU3jAdki7f5nVsxxfpV/8NB9WbP+nXGRKxhD5HakzhJwh07UW5yHOxV22bEeYBsjmxHhhoubDk9n57FMuyTpjZOlcxjISLZBJfuVLvwDSTctqZYQEKpwq62sw3ESbCmzHQnw1wwmTDKbPhkw9H0QR6aw3QpPwB/q87f/8ToYKKBOVgcW8oROq7CC+C5Dhq9WEdonbm+Jb99FrpwfVu4PAm/nnfnXgZDFCfvXlswXhewgVBPrcrbPJW2JdqGr+sVX/w0H1Pus9SIG+vF9G2J4Aj3YrQNLTiAiAG2KLzFqzyXSUQ0VVO+pkuMNMKtkple36L6gnymHurQPM9wJL8bXMg7kMtJzK2QFUKUnPZHZNVve7MfN1RY3pazLiU09DVgNz5tYjsexSxdCNkm/TGNSQ7EhP5gWmBFrgPFUTZNJAe8JClNKmNuvQeXptzUsXz451TNf39oEE+WpZdYusMjngFxDtPXQu5en4u3dvjSA3dH6g7jJZpHiqHVaGonrpAbuj9Qy8xZgDMZ/O7vPTQ4zbuByipdmdecBWK67TNaasUIqhE7VX51mbHoZBRdPfKda7wmhN/RUZ9+E2XzQL1YOUPDseniCb/1UqwKEiDAxM4bH0VvII6MFwsdAnBGfn1cASyf26ewqmjmX+MWNwAs2acYWWo4hccp+9nFGCi1lhMN4cXs3cDsPFHHWKNY0D1pS13OClfLEAE/mBXoBKR44OfUhzjUVGBhaMrmIC6P+FlQOn4i26tGQILXd9YODDyWkTunHLKq9uhqLGgLdPYw/dgnmq26QN8JxfDd3zfsk42dkzYlLJDG3q/tFjmt10tbFEtFLNZ61ROJmmhpdGrouhgASmEFae0f6iSaEHSbbYUMdXbTN3A7DxRx1ebXoqHmyWTBcz7VXlm/SxeX4n1+M8GWK4xoAf84l2hBYws9jR22QoFIuP/fMn8nHYUT7Ybtws4pb9oss5wq7bNiPR55csaGn+bub1qtZFuf+BXqnqV9m4Xaf2WY/fZO8BmRiC8BMyUlh3JASfMRROo529iajnQwl5a0Xg8EafD1Mr7RZkAjKGhCmbRxZlPaLcvQSfomjEq9Xlcr0l0a4xJ7ZSx+ioz78JsvmgXQ2xyMhZkVedtNqGN20urEwUYZA2M8VSGJ8TYdHxRubrH0BO2NpcBunx0hYS9Pw2RC0UgkPrBrHbR4wAAADnVZUsxpzlVg5LHWqJ2R/gnm2L8RpGy0G8thEE4A8bisuhLqyu21/T9nPIb95ra74g//A90q1+b6CPtLhNBV6H/lf6sX3rT1mEBwNnGLRT1FfvEkIllEI6zUhMbuNn/2EVurMSySmsmzQ5uATzJJZdGwOUxs2YWi3SAD21DHWKNY0D1XfZLH0LzcsBfnENEiDw36EQrN3A6uswnhgs3vBrEw5dZ+PGi4+gvJiByZQXmNmH/OJg5/ge6Va8Qvef9rS0bh6uAe0cNlIB1xYYBoWpCW6ZR5N9Uz9fv6PokBU9obotSNXA2mLHHQYX1DrT2K/6+gwxgAALIWbNOMLLUcQuO9DaP9a1DFI+In0tw1uLzcsszS93lrYMN+hjG/Ob5WDEHhm6Yhr9pFfE6wPI95MJuPoCcc+vooKY/ZfeAQIwkpiy2cEn+3ogJ5ypkqBtFLWggoclL17IgMODo7nIpuOrDvK0vN9QPY09jH4PHybAAH5aELil5uQl0d7XhHw6OJ8mB5Ul6td9uhMFOjBg9gj1rKQ/6mqZPq+UmzvCRX1suDgjvi7Z/b2HgALVXVIQqMU5mZUHRKTTf9f5lEZGAlX8+r1UXVcsmeaNZIaz5SkP0Ml6+f5P5VtZ9LCvhrhX5X0xjRSSwvtZMC+QrnymgyPORdgrouh9AgAH+wXwZQDPMtpzjUmyJ3TNIqam1b8WUc6x7iOc784Gea5pcnvk5RfRhWIPYpOhKmliOjkGIVbgmDmx5sb7dXLV57R3IifRh7R9kIfTqP1AT/JE+AGFDCrtTZqdjhKLIjNV/aVEN8OcFM96M5RII9iaU/nOBem/V+3y1LLrF1B9RqgAU8me5qCzZptnPIb+QuW6ukIFfs1S4lGoowHcifuA47ereQ+jU5WYpGwWaTS+eNIyO/OYDOlmTgmacp9RBGDI7AATfBaQU2j6+u7OLedg48Q+SNyzGLeaSEwQ8n9eJ5Sv0Q8F1b7iF1vXt377iybc1oTQmxzBazZ7WI88Y3yvJWChyXdpGBDu3l007Bv6U1YxEXIVsqT7ktpLUibypGD7krCzx3726k7c7ES2hrWpVqH2WJHvPbREH2SJFahHWxbbBpY/OCdZ26FucqShTC1LLBEd5ti5svxkbuszBf/aGFmhGBOPsj6WrvaAANKxuaFN9nCWQ1AAsgxHrANdZXKaVSTpuEHO6bk3wnr14pW0w9cO5ZMFmxMxPKBNmw9mQZltB/JVrnm/67qlKLBs5eCdgl6WCvqGCT6DYZQL8NG/6HiYWX4JVzBvTml97aC9pqAfarhVZcCd2sUvaHXe9Eu/UcCAULRh89M2q3WEbz4pHyhklQAyhETsZ1b5D0yUWEuSvRmFv6J3x07UK2OZZZ3AN0Hxkr0VDza5ULDFuCzsrlNKozIJ1Za720faDT9XNmryEr3mpuy71Tqw04elAsYnRuDonpGjpgKyTdjwgbLDOMIaKjDnWDLJoTyFxe48btpdWJexpVVnP4c2Dx9j80/zovvTgx3SJfUSGZx/YS5hFc+9lAD8HgABTxtH/J+DyG/c9DgTWDl1nsRPpbhkYOXWggFE6CyE3vLmi3bj6T3yx8OOY6lKvEFV3ISkrYYftp7fHBUbySKG857byuOitAqBwszhBI8oTTSPJkoxKoEe6r+jkIE1AzHFSplstOAuCyTiydBL5eVCd6Pf1VO36HD/tTCkQ1OLSWAFT4JZ933mMQXOBKkCWVoOYW4jMi5Wgk9vxGZ4yhM8HV7gHSOdHmZiAn7kf6qrljnYhsvs5iU5XVHyoVaTRmozMhAMBqf9/pAsUkKwYDZDXoDI9vaoVXlBxFnXl6CSEh0y2ZQRAPmpGFVqgAAE0iQS5wFQJedG0AZ0jPpVVSu1BzM/mvBMqCR/tHZxxH67RYaEHJkgHJDqk4Zx9uDPb5CYHG+BPcnBnfBWLl/oeaHxi0zsy9tuN9XjgvNJSiz1xc4R2zFq07AOpZsT3EAx19tAc2iMAJvl8x5dRAusK2QAxk26QABYjNedboGJemfZxnYMDM/Piwy3vFtI39OCSDKSk+G3iVdJOHqB2FnUKoG/bIs/dia+vLbAuss9v58SipX/48LcsGTgKYXBIU992eKw7p68pNY+bb+zXr+eBCQ2JXqKl5P9lEjd2ZLLvmYOfK4S/rPkI+BZ37NOrZwsrwZz87vtv0ZgT/5sYg+t5z3YO2QW7QhKASeAlJ9QT5TD3VoHme4Ei7/9Sod6vZBzcuOdHAzmju19xh2VRlAjBek607iGTxPiPUHQJ87d5aqgqtoVv3rHLaH4Qzha7nBSt1zhs1rVcAUPadFyuST0X5EwtyW2n4Yaz6k9FQmt0JP9JQW/DeLUWz7V1Fmyig/FT9nVzsM7H8VCotNcuSUaAeQlBIkr0Zhb+ismOgdU+SMi3NIudGLwC4i4DxeH+e+54b+62muRTh9VNuyFS4KCiVy2ckTdl3rjrRfvu+H+h/wZljxjx0G0RqZWnLonmGKOPGKQ1XmrVQttcWn7/RPomKRkmKfLlyLGF29vb3O4WW4/MjkcvbACgmJmbcI9prCPPXVcgGlY9s5KsoNHKiKw7YkZgKM17xzTDB+4DcKXFOMVFgiobIAAkT3XPCeb90QYcKkIkr1kA2jDTkOPp5BjvaYhdmsWj3KM7qo5vS66jYxa1IYgSWCOT27ETYbWMNSVpPVy/ywAbtBP6Suf/esWK4MreJiEr8mq8tDjbzMxak0OkSZIREC66L/x3dhNI0WykByQlY1hmkTikK9i/UQTO+CsXL/Q4MBmCZtKd7yub0QzKAvFfaczmUKSwZTyDAsovWp6rRWSmF6qaZvSHiAirm8XreLHPRdUFGoxfgM0ZlOcMmZqVmHw0/VC+aE5pWaFDeq9pjZQ+QGS8TVCNArmCWUPstJAw91J4YCg5wv1dcKfmjYAAOdBaaOaqJzarlE/w5GMR2M8S/MQlmnuSKfP6hV+aSguCWap+kiJLi0rIzvG77IfxCoV+iKGOf1CHTBbBQBqZZnctzmYtfOslgC+kPM2f7rRW8uaLdufhpelRxrSX5yJy7OIh9KkFmpdPk3wRKJt9ZOKlHEaUyGaZ3ntqwEbTQqXBQFAuegr3NGzew/sQfmtNcMiJuDLEGBIZRIxBfWP6Kn0kqWxrD9GUGp6zvhGH3Y5uPdBNt5Z5dU4JhvbHWr74KoAAU4UolfQDJ0ZIQEtp/uTIUvm86m7LTxUkeNBj0ums7KNhUl7zZsPA7LR7wBnU6rmCWUPj5BQ1YGf/OO6QAFz0eI9WMPA/6lzd2ghsioC0Vkr359i3oc/0DTf3xbDzB9Xtx+R0rDRC0UA6JivKQfpz5yi9mG8OKEJgYyxGO17MAAA7mFaOYECaauXXyo7BUNeIicMCiq6kCEBJYZry/5UTE6jzK7CzsrlNKWBNxdMeEArLyJA6uM+L3J30InIpXiOvxezf/WvXdgItz3ajWIqKoovF8TYBtpao4pqnUEs5utLqknPsaQa05nMrlGiNtgwm50AnZm7F9tHymK8o/ptzn5K04Q9FF+J7qVYtcu5UdSKjkaEDvRLPb+fEoqWCSgpCignnwj3Emn4PSdbrP9nP1Qglhn6a18J/q51k25YZormzYVBgQJD/e2AJppluCnQCUb7L9P7evXYVgraMTm+r0cFTUJ5fSTSncjSqSWwlNacsf8OgsLKPVJow1S2F4JD9UZ3B48ZNABmL8w2nZcB8EtkUaPQs7R0EhoM4euSMH6JrLoy8F0JWPZAvgKGlIb5JuOO2wzIMR6wC2q/CK0SS3y93UuSH2xPJFgVEgCj9PlmZ8aB7JGbD7Ldr2x7MHMRNjlO7thz/qjEa/5MP3Xe27F8MgmYvNBMHWKk1SLTZh36WHxbtwfwMmtj/MvHpAEoKQWAYSDyMO8yB6T+CB9UFkx/Uv7Q57HikPnBkcp2gU3mxWl6VHGtOL8P2xXySM7M7gGRweEh3Gy3mvB37fepIAlbTD1ydjYPnH/97/pw+7s6j0f+Oouy8LJLoUwfM1gWUwH6mKqJlj9Yl1pEPUj0WerjwhcXGEg8AnLKskr2aYJRTTvp07z20QL7XYDLPs05XQbpi9quTg6KPIM7J9Cof9xTwmJCM+bDwYpOnunSzOTjzccLp3yb/eQu9XN5wJqpEuHUzxBZ1xZ+zyyUap5gw6gHjF6Rb+ojcbJgsIAygE+7BUMENCitPg2xJNUWpNZVW/bLCIN3CkcLTEi7YfRb67w8uojKAqi323lYB3AVaezi7lonMdJkVOlWr6WU8vI1AtUnTM2uD9Fzsq0Dxbpvd6RsaXNqorfHxft878F6Uo6ibG5eXVjl5unAzBg30YeoO4PillicjJKST4lIKin/QIUJOKALxdzLbTotI3aQCcrE91kdGbX31CTQ8Bn9AVOrvN4/V9oytycvSM7s+hijDmK9KSxlwjO17+lNWhc1CiBHqQmsqv6/sFYqlpk40CPbjdiiPFqqAb40Xws9vX4lrApQ8hu4kLmWLco+RorkaFhSGUW9pD07/j3m9lOLl+815pSCOsdMawj0Y2FWQceA6jKWuoKrcsUlTxur7EzxyIWGm3bJB8lkfdi7WWX/vB1NUuUhipeVM9GUh/1NU0WpUhlR46SmjEPRxG3MepyJA7+rv54Rw/XtY/9e7mnxrGnc6rLhOj4kQVormzYVIwBX4Q8pxvem0CH5YVpwmVdHuO+uirHCAu4UCSg8CvsCeV8/DzXVQIesG3u9mzghYQCsHGwfcl8my7PJpNUv0gwy24liMuVXmcRHUomiCU6azZwp/0T2Wn+fYDh4wz440rKRhBkdqcMN79ffWByWzmMUdE13g0jiQWyYHmU3DR1nPzBOK7dWBOfC4QngHqV8JtO94jrHdK3N7iUQHbhMq5ZqagQzV5oohs5wBl+YhLNPckU+f1Cr80k4tj9alt7NMGfdkZJR9neN/JtQWrXLuVHUPlu8XXqKncs3r2DrHF8WRMDOuvHUQotrYQVGmJV2uSla64TDX0dqm/L48140tq+LvcLwBkgXEXYSQNKWkRvBnGrQWjpktPmai9pP7pVok4QEoLF09z2Wy6ibUu+Lb96N2w9fJsVhJ+5V0AnZm7CLU01Na7YHPPiEg+sel3k3ksXUncI2vZQxCyWb7/nvAZOAeufmMWtHELmNjXfI7fFwVpv2tuNwWQZlPm0/7wvNfR75N1k4qDBGynGtf+zskSaCXtfvTCKW/UKGzpVcFvcjj0fmP4gLteeMQMhUQvVvu3EJQuf+cBxnqa8xDo2SWsd8wMfotGLU3K0f/DlLxcl1j/7qAd9Ct+GE1G2bjzMhB7JDa0pVuoP5UncI2yI8t4qRu0Zls5eCd8ewYM/ildEp+weh2W8/+IRadwDI4OVInIvb9JWLGUIWPkSj+BT108Exwsem+L+sE/fAVT/HBLFM/H6qG1ZQiI3qK6Heu7mdCno6R/pkvTqTUfIORb2m/C0gRQPN9MCxclX3F3BddiEI4mQYSvpIYrHHCZV0fW4lhThPCL7en362pQYpJoS0C3kR1bTPpipM4Dj0hU4g6kCQIiwz44t0nvJSoXh89qcvx5509MoXy40o3xeYroB3WGnswofgfTMW+O5wIYFvR4sfqQxFoeWLX64KhYST1aPgtJFq1EFeRZir3S8RI6rn18Q9h6VtTu0pgcx6gSJI7CMhOo4fPPZWzyMbkj/dL0bia7wb6EC+Ubr8rtJoGOZ9/ra7CqWh7PkkZ0C3/YJ581bqipczsNJg60nkY1YbRRdRhasDn4OAGWh8r2iqPi+1k0sUgWn6eZI4zjsK5L0J+/Hkt75WdK2UE6dIT+PtQ7LBzpvOpsRuapVCtNuSi8A3DcoknY1dNhI8w1qdAhD63df72Pv99ztsKQ8ohieT/2O83Rnog604fIBI6OjnKTznmquZEC8WKTKWxgGIfK8v1A6qmd+P/7vDZAaL3P5C/gLO9ZTbVyvSjrcS02zMhbSXzW3570sWrpmk4fxNe0+tvUQhO0UNMgWQO8v/O1cVARS8esycDUfAMnnd8G6IKdbp+xKrW5BuhWSRXjdtU0X8y9qIp3a0GGAVcev5ddZ6uaXAcFm9MSx/HGbBSaMf9rAnk/bB2qdevZ/ZZbxBfQKvMtnZQBsrFB+7EMnxV//D+bK98kP0eP92S19vEhMEPJ/Xigrc3ceWVGWMC0C6t9xH84rSYpLvXt377iybc1oTQmxzBazZ7WI88Y3yvJWB/p0+ZSeYEIvS6jN65npNDXgs2Nkrjnu5EUDGOAilIeGNvGYYjfRa080BkxgyCECCJ6EHi9WKjVyNE4vJKNhLkh7hanpIVtYUVI68c9M5XU7ymkJK2SUKP9s7xP8FNBQYsKHcwwuJkvGkoLglmqfpJBr0i5dIiPwOVoe2vP/1jVhhgF0T78XUMy1/nPsKAwK0pVuoQlY+Qmy8cG+Wd98R9rkgyfEQf6Dv4fkwvB+XraTyi6+XEYN0Z/DB3Ip6Uzr+AvFYw4f+ynuqvtKw10oCDWMa+EAqqNxaaKotyHxTRFBaYxaTdZ6fp5kjjOOwrkvQn78eS3vlZ0rZQTp0hP4+1DssHOm86mxG5qlUK025KLwDcNy7dEuJ5h2M7Cz+3Sbh9JvOXQOIG2dYphGaYpDSdy6r7c9BG7XHteb7rNVtyV4NiAFYrCH7VK+g4NHar7HdS/DA3DGo3Pp/VyOcCuYi1OK8cpmgMzvS3N1pdUh92eB/Rv91AREYcEXAQBpU9xWqR+Ow5yBeVz/0YuAwrEGHGPRYTtFufjuzzApYeARacDO8lsVJMFpiDmdWlKt1B/Kk8ovlsWCyY/dPiIP9B38P3J9rkhMv7f7gOEmXLZbIVLqw2i/zn2FAUok80oiWN2YOEYXPT9Y+tBsvctEgKvUhQAcMByKdcjbGWEgwVmqU0DMBxGRNE3gfedMIllDaN1bfjUBSlueSAlntcMeIyigVhhzsFp/WuAXBQkMokYdtcVqcI4fr2sT+tzi/LlV5nER1KJoglOmszQiJbGYcvAUnZPVyJ7181iKPIMQvbJ4GDwlsgQsj7NUUjRU6ACK1ULCN2YtWQh78tW6WsicuYPeBbG7lreb9X6b0l0dr+S7UKuoPflDeRHxgnpPUj26UeCOTQRN0S3o7fJ1+SmHlfPxfV3YZOGoQiF0sSEVtXKrzOIjpZEzGZMZSNDJZXD1yRg/RNZdGXguzmMXDcPYQjkLs4Yf+6GObg0lGuyouWjSw/ZaKr7P41pcykRccCKZ6pR8YtTQMlKqwoTeOHiUNVLUovS2glu3YPMoLoCA2/wuJ3LQmgnfXP52O0mesP3XMhrsFTFzSaj0TeU0iAhu1y7lR1IqORoQO85jr+3MKPBRshbZBXUnnIkDv6u/bwFlXuxP3YVcWQiUlVgwcNGFBeKxhw+pr1HgJrQjCSPV2Uqs4c2yfKad9JMQXJp7yC1RW5ig00T5NdrXPgPfmp2RO3hhyqPhXYwVe8vN4dSPzWbigSBWWFbJeggV5PcPNVtyV4Lsv+rPouG6y/uJcRhKHfsslnGX2bfGAT+naMKqPBhw/9lRm9FI7PZGjCWmaBFdIsjcHu/Pq5s2FQYAKLXsGQZdmRi6Ccv9DbkZ1P7hiqEaKL5e05n9QkKmx8wjITbuZ0KejmaKvy3deB6dAz9HfjHUvsccLN0S4nmG6F+rGMMu70qqGBzD56/1en4YTmQYNcNoKw2piDRKP7oG/OWYBbxlJTRiHo4jVLMUP2TS+75zG21I3r0ast7oCeM610Oe1hRl6U3KJlghoUVp8G2JJqfxXwr7TMsz6gmfrqHSQx4HbsR0kHVKbFsg2f6E6v2JwPs93fZQ57eTia1Okhk2t87rkxIi+xi6WN4g5+334EpN3GwMhxo6Vs+12VmbgrdkZ43Kj+zscO7iaW300ECf3D7QWgmSzt1CA6c10WTujnfnj/0yXPo2f9HykZStLqZtbJDY/C3BmdXaS2I+mss/ubj7ADbgIqTfL3LPPyr/hQ2fwn7uM613p+x7lBG3XWhAONsWfY0GETPf3TOVXX4qzss4cHZZvfqXZhsorOyziNmlnEbNLCgXjDkAgmd4y48naMNUtmE1mJfwK9t/ZBtU/fXoSA8Y6yw+IS8UKCHhoorOyziNmlnDg5wZkfJ77eERp3qQUkltpgomgS0+Em/aiIlucWP7tnIpsFnXyMPSt+onCKYmSV2p2U3FPCYkIz6R3nMYSQct6SAAUf9K820eBYmR1vh8/SZ9au4M8ufmmwMv+IIFLd/cck6ia/96gqsD8XX6QfU/iGFvGCVwAJs7h++h2FiqZHJNuMRi8xV7sT92FXFx4ZotIjYg4QY/r4cDZvwCrxMc+KZteqEx+Mja9UJjj9EOxM+CKDb3ezZwQdhQxosFhW8N2JmjW120wUTFSyqWMMY22y8x1BrsJxIxjq5VeZxEdSiaIJTprNnCn+zm8Je7q4nyTDKxiERDNbJiWwXM2wAie2qEQAp5hoiCsLWGCpZMfzvhIoQrIaR7bpAXP9HwYxzzkqc7LNaEiHQA6VROwqA2lwuBR0Qp3AMjg4KJF68Dzws+unyb4IlGW/WTh8HEEFLfoKVwkiHtVUZH74Qgq9FDLSePyWnoGTRLqUNEMGKXBWwf1/aKuxA3oimOWTx1Q+BFhfD6ZteqEx+Mja9UJj8SajLWD3jaY9Zj8ZDyHW3xPzYKH16aisSaApuRkvJ5piW/WGOc+NVfOjMrLswlumADIUQEcwdBF7Z/xJgjjtEtS8ZUWOSJrbQosANBQg5s/OlAQ2kV04GYLaRmRZJxx7BYeBzcB1gIxiMd86oXxvDYiavIDyDOMkJCDSgJwauy7YPDBVw+Wq6a+ECyw3wbOM/meO79FS4MbyfukS+6o33qX82IE2OzIhBXRGN1AX5BSqxQHjiFR449FUjiUcgND9sBTRb/Fmzd3zYLvzDbkcgVQe8AKk4oew4810CfhyIkZugdBtgiqeNfsu6BYxT3W5Ljd0Xj7rfZOmvnyvA/jHY8YSo3uSmA3Q+L8JmJDD2u8Kbm9l3QLGQ//enBQULshCzIkR0Jz1LQxQc/sHCqlevBBP1zPn+QcRB63N2Y7xGVn3hdjzxzurSXx2Y/tQuyEeld65OmvnyvA/BxxEB8EubpI3ewFlwuLsXrueGob7uWLfTNuaOS4FAS8oUks3AAegCph3c3PleB+MzdC+N4bETV5AjkpWKA8cQqXcmzvEZWfeF2JMdaEFqTpeIwuNYigTzu0+ckMdjxhKje5KYFGa2Usm+5NzcK81toUWAGgpFLuEtU7coKF2Qmcm0p1oygpsL8CNmRCCuiMbqArhjmafN+rQ5SJk0erj3u4Lty3UoxtJK8okJC3d82NNjn060ZQU2F90RhVz+wcKqV68EGByms1Qqec1Qoop4t9M25o5LgUBuvrSgYDd3zYxRuklcYeZc1nookiz7Cp54ygjn2uDM9eKYB8g0o4lHIDQ/bN4ZHZ36goXZCO3xutydNfPleB/GOx4wlRvclMCGd3rm+70HEQetzdmO8RlZ94XYlZ8y/TECJOl4mcqw2Tpr58rwP4x2PGEqN7kpgP0azvX16ij5gE1Eembc0clwKon1Ullvwuy+qdV2sl+QUd0krjDzLmsXBJIybMWBdyUwJRbM1dl2weGBlhzqphTc3su6BYD4i47hFEI6QQEeB1gIxiMd7b1OB8EubpI3ewJY2n8JmJDD2toBCoDXeRd0CxivR8/6KOq7WSXQiBIjoTnqWhig5/YOFVK9eCDPSm8tXeqj5vQcRB63N2Y7xGVn3hdiVoGJYhZOo6rtaRfSbKGnWjKCmwvwI2ZEIK6IxuoD5ZQr1dZqhU85qiI9M25o5LgVRQIwEmVvVKZJYjpBB1DOyp1oygpsL7plN/jEyLb2XrwQVKwPBmevFMAooV/Xpm3NHJcChoRei+ZFwY3jNfdUb71L+bE8gwiB5qfaZQGgaTxyByDTovcUBrvIu6BYxd4IIoPgRJ0vEkDBnJ018+V4H8Y7HjCVG9yUwKM51WKA8cQqZjvEZWfeF2JWdvoKF2QiKTrRlBTYX4EbMiEFdEY3UA3hEuZaOQarh8tV018IFliFG5uC9Sdi1cNv7AJUjs7i6odoe0njRPCEqItkEGEQPNT7TKBzkZvCTs5qhU85qhRRTxb6ZtzRyXAoHkttVlCQjpBAzX3VG+9S/mx2rk92R9UAmEDJV2XbB4YJuL6ZtzRyXApivSErQ2/sAozm7pJXGHmXNrAJjNhwc6QcX0NFMPjSWlieyb6lGgA35b9vTF+DfFMFCYK4wRpaKmHZHyI/gUTDc7m5HBTRPAADLPq7rA4AChuV5QaIrJmADy0AAhf4OHMU5M+SRvJzgABoCz5CiKChyAPWv/UEIoWQAwlD6gAAXBiAOj8OdJxskgNroprdxlb87Z6dbsThMEnQhaEcWE3AfU2+sqqfi8H2AMy5lDVy0W9zKAEPcc2ltCWD6wFOVbhaAXhGTsXQAAAAhf7QwQX6hWLoADR5HXeJmTpVmhtWntI6F7gP3B3AzY5OAAFmlQFflGRa958DFrwxfYABUzEMQo+C/uRx+PKjZJeN7Aw9MVuDe+sIuSeE46Hu5TvfsRsDXuVACOd4uvxk3L/AAAHlcjjYFVAR+gCr4pEVgw0oDoB+n7Pchzg2wGYgjXNDp1NqR5C47PvKpvFY5zLE0VL2jYBia5ojxuIf9Gagmzrj909IHulnyPTiTwAAAD0JlqMnAAABh7AHdc9jZgADGkvZMVTJuYKurO2gjF+iy7W6CaSkQkr3/AO8Uby83rjhLFM/FK6TYQ5zw2TXkFg3g68EX0mFcM8f3lu35GJAj2LAAATTaSYABWTUi6PMu72DAAABq44iywcyTCC9CyOmJoUMbw0kD80K8S/8DDX+ABK9QNR1ibV9Vi23gL8PcFRm/rOxcD0cHDFzeIQ0ZPqtMyutRCRRMBJT7lQ6xJwCvqXSljzWZ9xe0JgcQGOp0iC0qpI2gDAmYktGbfPxxPnQvMk20MLhq3/AASYDiBIAI+kKwBnzubtjbYrGVFpcw0PoaNzcdCK1S+nQPgmSm+SgAAC7PM3PDBm3MGtAtjvzAxlD7P8OvfvNXN9rbO+q86hMQX+HCwA9UY6FnLDFd4Dx+M/9BBInJ8oPqqFiZvNplYrtzuTADOT2xdzgB1ELVowEJQAGQZRl3lO693BJK+cEUKKLDwVjAmSiGHBpK8qV8tGygS3KujR7/4GONsSfcaZ+FGf8UMzUX4TCzi1T9049X1l82qg6OUcEg+dEP9yD/bPRGNQaABJgFsXgThSuMHFJUM/Aag/VKnboTDoidloLsB7ZBSVfViIGO6XshXPe7xOXPQFgAeB9Oj9cNB+lU1Lrsg7n0jhHWu89/vU8NiHiMTDYhXZX9n2NK8eFlJpuGQsdrQND/WWyeGQh2RIgRy/Gp8t7fdAFS2JNX4WB007O/EUjQbp//gQpJ91TRpP66AACKxUlRdQpvr9wU6gdUWBr0hVmvK3ugAWPDFfaeZRpPwA0JP1UdHI8oSYTVVPWsVTYB6uuH5gZ3UuI1pNaJtSHgKjKtFDpUI/OQUEt7UgyHwZlLkc5OlYwaiUsQ+icTe/HGISrwXWk2JXMLGnliTlzW/9MTeRejlUjst+WyQTgqXvrwKGPMUZ0nOaPHWA54lvgWrdpwDdpqS6QyRg+MmFQFN3JlDJASgLY5XnRtQe/1vTpwrdeJZQufQk2jzWmS0BtwwNYOWjkxFL9MAeYeI5cHGdKfUpkcxmWcMYODTbN1irI/v5jh/HPyQYzrlSZKbFXrldD4x+QuxxY6E7/afcHH92+q9mQUlYTstBdgx5ut3B0+EpKB2/fu7/U5dxLkJBX7RcFX1O/M1r1EKH85mttEXviWXAjQ3MlMm8kZqi1BAjgDy/NOMz3O0O7BI1s9eAZYwFUFu5nNic529ncrz28MEVcl+kA8sScmPLfbbjeMhl6f6dRjD4UqXnnkiQGrMxj+M6QUC63D0wPJ1UyeBNG71kDD/hopQ4GrQpiikN2BVgCkOb8vzbIfBbZK7j9OFer42Q30YTtPAfmhXiX/gYa/wAJXp/YJTzA0LERr06v8RqCQTTsXiYbDUYmsDXEoPlVh3ycnGoZLX/Q64y9Lg7FTodUdQLkkoi0acECK4wWvyf2nTTZc77sY9e/Q8hmtmfGruj4AFoJIXl5NyIosOCiNhQ1Uy7C1Va2hMuC4yvoXz2rmPlaNeij7sM8/SNNof2v7QsACggVnEcnRsmeSXnmbvkWRFSNRfQoRYYm1T2a0/JhIcd4scYD6NnYnTxw0FXq7I/L33KPBsYFTU8qgH/0Dp77gtAfJQpt2Y5ozFnNLnRptM5gmW3qDvdCUe9HB9U4ZEUhYc7P+pp1d80i1UjX9mQ5Qq11+dzDoPrO5iP8t1V23TZlUIkk1Bz8xovIM14dPrac0LM60ewmlf2zlZFMQxCbZ+A5dO90MUbgF3bSpDTpSfBYw7YSNbZNAQpmd0tWlzUiFsC3xSYLyPcaj7DSqaBtqJ5KRzB2Df78VlNYSw7LmXadVoq15jGGH3MBFMbjAAe7LNXERWwNuEJa3s/JZIKYtSvgk4dxE2UiKRLEEfuXD5t4Mkf2pT7dP44+AK0z/qdMqpQ8n7rxI9V9OLEKY+yJVHCgCXyDe4MW7QqXFZj1F5SeGX4a5v4fVLga2mcHNSdMIShp2W50GKi6ioRzGDgLoezIKSsJ2WguwFI6/8bV/5TW5rowroBmgsKqC+nvjegEdDiTerxLF9Rlc8wNgTME3tiqJc+kcGQG94jcFdLE2AaYFpRjjaphM3spZQoHDq5uhIEp6j2GLZBsQKHjmyykAhGbV/5RPzmwK+x80+dwPB/6MLFbFIMft0l5dPnD5AuSSiLSFtJWGLIkJD0SqVTgqN7woHvwPXN6WgFSTL25E4vkH+7H2QJxtsJ8WYlchVFCJ9OFer42Q30SjoYu0IwOBAPWpnqtBeNf035QlJGEGCg7qTqvqkjMYgUskdbkFykjpLzhrhK/PO673mSnkbkhIlBXAFGPTm9NqMJu34zAOqacgMXfn2AvxDG6bmY2zPji+SZ06YHEMacZA1pE0yEAACsIWMh1pUchRaUs6UrHZPAmjd6yUp5Dvk5ONQyWySPfm8zGkL374tWeSCyJCTtmDi7YV+Se7ENGHx5B+NnVeln/zV3h36B9kESYGONtbCsu1IcRcdPBIemtr0FcQj47zZW+EhByUgAyJKrBTLYsL25vxCY1uGVKt/WH5SHtXT/tnxmNsbCnFfk0y/gIdoGvo/v+1p3L6eZk1UcKAOdOfUCD2JQ0payqLvHfLHPCgBBpGFevlUu86mS/QwnO0iJRI/3wmArDiB82dhnn6Mwl7cDkw3exD6zuY03vi1SkVRdIWbKr0iFAMcjBL6rBbTHndeFnf+80GGl64YjBiWZtywf9ckRFx08EjvmkN59hPycGwDTAxbY1SFiBktiSMwAYyasFJjvOncz8eI+wc7Nno7jL0uDsAbEsh4QW3ABFo042171thu9pnKuKBODAjlEihmTOA5dc9koWDlo315dGzyPet99wWgMAVo/3XGdRQCAYa/wALCo4UAS+c6jpoW6qVfFtPUewx5+uPySO8srRxe3/gjZAFNO9AJVwVGtLFeUJ4s+xl4Mp3PeHT6UK+94YgeX4yemJhSRQw0O4wZKXXuG9cauImTjpaMfOfSODIDe8RthiWJy99dDmz4SEf5zMzBqG492Lyc5gLqF+opRJ+VL+hSmp/aSJu+NW8RmNsbU/cDq+4FIfujX3FnnpVfMKAijZMoUVH0rCGvpXoRGRucP3rm9LQLOfKpl8v/7vjPT3xEM9GAXcdVo4Sa2i70G8OO3CgX1DCUAxiEK9iU8TJ4g7ktQwsmjvBmRvNfVy7lwD1oJiTg1YBnSM+gZFIOAglzQhSQbXr1KkidtPzS4jFyrVKMxQctHJin04V6DeRjYBpgTCNu/64VqYrBhljL8ZPTEwpIoYaK7rA9xkSnaQn7VZaoFKNcB93K+1kkSh5hj7f8rFlEaqWb8iO/A0EV3khqgAZsvus0modCwGAO2S6XwaPYCRCOXZDcf7+ZAL4t3wQP2CwSFFKzw+rYDPA7dh02jTdGwXC0gdMXwRqFgHI9TuAPvgrymHLRvry6Nnke8VswyQQasVYLmHAICQTmjq0bCjgiPJymC/pjbnOjq4iv2zgvX88ZCl9jJnx6is8zFl7yt8D7iPpYyJ3ceC/ElABs5XG80TRiVeso4T//hewiBk1WQWcalGSV6A1zYL5TNtcfK4pueu8wDRBCiwqJrTbqnfTpRO5DSR3ihf1M33Yx7r3HAI6iY+B5DwY7qTJEotcMOi9bBEyjLK3WKEDiCDW8AKXagaOYo/Z4ECxjloj7W6E6r6pIyERaWpURbJ2guGFuZu+SQzu5AAh1emKfut+1zaWL1sxDc+kcGan3Yx7r3HAI6hijLxeCt5NNAeF/G/gAKLam3WGsdpP3b3pwSW5Gzpn2gaB1vKPYGkNCprt/w7975DpIzNM3kZxqTrj9ukvLp84fIlcpGxcgqqgWMyXJd+Uuq/s0QeEKWYpEhIVdyL4ghKg1N+fXw+Abj/2YuHCoLHxV9ZfNqWrFWC5hgFUjCEuKMAAA/8P4F4rVUsfzPCbA4zlpoCXaYmrppvCAX8yF8kmQOUpu4qkIH9J6gEteU9E/oFdF/9FlWqlGifbVAa02vQtJDuL7V5BJWCqw+ncK+ssjdpTRvinKvRgZMlBho1abtljAA0hseXmE5mh27sV0hBH/ubOyqTQhsgadRJetl/1bJXwJ5l7o4PdiKyThKoDx27OXmkOnrxxFh4yZ2nRIJGuMEcTH1/n4FTI92RODi4hWrfwhkf2drXTfwjPxd7h46oYnV8OAAEEHQCFrQe/gQRGqqPwEU+bkWmnfHjjPpA4HhMEXveRPMioL0TAJcCOHBLYlFiIQ3vqBEboZsA0wMW2NUhYc70Xn4IUgrHx29pnZ7/cHHraHeMMtKrwXaALQZ7dwXx3moxz4AI0TqhtpLlQgLqQKKkI8mWjYADIuN8L2ZPv8koKRc3288VeMYyuwxf1ex+5UqKcYL1Ot/O+7GPPcaLgq7UE0JX9qPSDJBIiA1ZAendPUwb2bzJ6MnIQ+gm1k6yFpnDpIKve51cvdTJDmSBkEksODSAPQfRRUd3i6KanL75FkDCHTX8Iy/svCo2FAEC20rw6fPRWG7+xXzRrXBqPPb64Gn7eLi4qG3nu9O0699wWgPkoU27Mc0Zizmlzot7kHkGMs3+EJSd3GRaB7GHGIs0bCrGAIlBYvoXqd2DYeQuBRWowwmrTH47aVnrZRgziLGJ162LAEvNzSJ/djOEnhkRSgnjozYCdltj7l15cW8eg+KIwuf5unBy1jnfRJ/yZtB251nCnJi/9yycEBVRX6b5oMESiMz6B0jk4IviXXa3FIo+Da6+p50IsijmgetBMScGrAM6Rn0DHB5FDDlYqhrxF3+4B/K/xWA6KKdr98BClmN/XGg7c7hTXX3bVtpbUYSWWvpkBvkYK5zU61XbUym/DCHXaQcvkF+0LAAApxODWtB79/IVP40PvjPxdfJB0BC3GsrG72z9eAV5Qniz7GydJ4UXN94XeynGaTsvbvtU6w6g4Q3VP7bSTOXyTJlFosqnhJajHUk7dlitM//4Gb2rsQjf/Ciy15yME5CJNHxuIO7mW3UlululWxrMeLzmuOz1ziZSurM5ErkCtuARiPlCU7FlCfQxBxAQ/mYo6O+fbaYkiQT69R1Jdk+e56Q9y9YwSfcJjfUM0EqVCPPackpkZWhKd8ofxcccgN14dvYur7t8TiePK069UG3p/VtpWZLAfCPbS1OGfFI3LfrhYLsdwn+5Ha3/f2kYpAQFw1y7iPoZ7lg8UdBlFgoPWy6c84CzWfKI+/iX9ule7gLCL+aA1mGZpWFiqYyZyY3Xx5a/tAxpnZUB2UKhnepNkMXMrR4zuK/9kx65EYyu5XFZBoExI9ZlmIgsGZtap1WGk/+cBqpApBghHtbv6bRwKIfYZLMU//G1FlulGA1Qm9HJFgkmz8HGvM6+k3hg7GOK9sZmCULPXnnR2ofpb+pMww/XsHnuMFg30cktvWXaiFWdUH7T0m4QPuhYzxJnmTNi8wCBmSCivLN2puJ0zPikbl6CHLgisY5vQZhAACoc+R7jSwxAQWntk3K5g6xscwwY+/U5YNPiytyCE1c7kYsdHnCGhSyjJ1PfW0S3tj3u+vM3Xa1Bp4c61gduiSxF3Fy+aBOhGaNVy64mx1X1i+Nruw0n/zgNVIFIGWziZEoCMc36zpanugKx2ECvqqn7oVslYnIDY62s02gPriYw+S+A0z6Ypsv81JhAGLLVgpgiWM6a+IsJiVFSpxY5F3vvEokeV5hAfrwbG2DM+ffgZXPKIQ8bcjeZ3rgUguEzrT7NzinGxz1e32aS4XHuAIPbdvLxWRzFskGfFmAvBuISZgrqxmkPzpWHTE9AtgcYl4Ou3Ge0JLldpOPknxhh219yq0vYD0gWz3MBI3QgpYsZBHL/Ea8pbR+8NYv1JVhnxPTT+bzi622zvCTEOEWlO+oMF2ViYBtaA41p6bhB9eaifpAUQi3Ill/qSmQ71cC32mYAzgUQ+wyWYp/+NehHN2ezzIQE/JZkmQqYKF8dSqwO2oYYzBBojYT3uRY+5deXFM55/CIda/O5qQQ3VsWo7W9EX8MTzoDVpwdvdSJCBUw9KmHDGMOInFIOd8pcb9AAAC0fcg/0NVeqgZzozjJNySgpFzfb1grXx+XwTcQu5qj1WS3HW7xWJ/5nrtFKsoOjlHBINcx/Zsuib8irHujmVLrm8bHtLP4nqqNCMVEm8KKBnLMgxsZqTFqpA8nICoRg6sRxjAqKed+XHQca49nb6l70rUvcXnLugPeSm0crhSpUWNwZsNlrHMiEfMRtQkqFod2CRrZ+Vf8Olmg/up3PotnaXT6JzuRcQpUH5gXmKUN9oDqSx7KjLGT4O7pHENn4djpcN2cQT1487fVWlEQddxwquoGmzui5n8XSNN6So6j7sSoU4abqRBNglN7KbeWxa67sabZX9n2cMG9m8yejJx+rRvAV5/Fr3uKXpQlkWkd8LHCNu/64VqBX5yZJuDY2ZJIvvg1X9JQgduefkEJoCjwZF/wqCdUL206Q7nURCqLni4pc0GKdPCsFhsg4KYGTX/l8bdZj5EasLFHLRvpvbxMCYu+O26yYbBD/JMGl+p2LBi7WgF5raiIlvGnbuvMX6MBx74LBOuu15nqK+YLsyA4YVXUDhawlIAYaYQgw13/C8dM/coF21hmnHGavIC9Lp4lIiAlUOqvQyl75jF5oOAiGjYQ+IVniel5TYXIOtpjwk6FP22PJ1DGuquDgB+liWREk63ZHrVKxHQk1jen6eSFD1jzOQDfgObJvsm/wpEZzFeQuBYsgh+7KJjD9VUX9pJmj5AvY6Oc9cGeBE1KLmGC4GphGecig91qMLZnC2fAhOZ1chN+g9iOmL8eutED7la4eMf0dtvKXzp/N68wiQKXXxozYB1TjHQlZ2Ub9ciZ9zNOrxPR9QXWx9gsBXJ75taUWkBhX6jHHl9HwQmXE0TDBAxUZTqsAJTmIzJ/BZXF3oFiTegsMyEzN9eY9BQLBuRvWoobIQQYSLCZcHkmZrS9APLp1EfUg7hzL7WkytheuCxKki7DJ3BLurOgK6ae0K39rc6zUYkAxKzsk/YOQBtWO4yIyjTLXcr/fAEbOBPrRzjKkC85srl4XSGHcSus34DNg5HLW6o9wKDxaryZb41la0hrrJiiX1cu7qYQHVe2FCHOinWDPIGH5rToMAf57mLdOpNCRgIwV2olj2VGWMntvJ9dPYpeatetyg9ZBbkmrHAokijS0otH9yrERaXfYpw1x/cPKM+LMBeDWmKmEw9loDDUKKiLs2Z681KJRX/9agb9uuUF4EFhZQGYuIDo3xdzmECoUUV0cS1nQG1xuhB4R3cWMgjfjMecLaVW0fB7GSSiFllNEjaRASYMoB+JOMI/50876pYyLRn8TWJ2R4O3EX+EbRqvCVWZI+jmaZSGsIU6DkvCffbYHd1yBsCqhGuqVMND9WMa+E5/FyLww4AvsEh5uJxJHOT2ThoZ5CzAFFmSIlAbX6FP8YsA56HIOPzv9IJnL8iM4qoZZgTG1AHcW5aAwcE1KT0qQWalEKqstBhRg7MwFUngmZ05UdRoG7MuzsJGFUaNiw0pKCwkmnUEzmbkMumKuZTS09kcCLCZcHkmZsATASv+HPoreCMjoH3cchuONeN39wBfgrwx1fNk49VbmHRa8eiSOStgdlcRGGZjZ18sa1K4cXwbrQLtLlbTnpDC89OqGilpo9Vmng0Cpw2QewMy7cIH6us6Rt6iOLb3BF3J39inNg/0El4A9CClXubL40GGRgYrLkXlGkmH0IY7DRwoG85FVd/FDkNmqPmU30VDf9YisMzSsLFVwp0Z9CnhIgNllsKE6BgI7xoCxf+O9AYTllIaHU9OSDBngTIjv6w2vjx+KC0MCr7saS4uFBQP8Kf/sHiLGdoTsgJug49h2Ussxe4wXqi6mYENU6vDOLxX7sMDNv5dx3xML/UE+5V+HAzJefIvXlyiqM26icqSMAijWWg67Vm8r/kXfyvkWaVl+z2CiIKOb+iRzdnnhYKFIusiQFCT2nsUwNTyvIdvTpo3R4vFUon74sjwebnOFPzUHpiOkTfmu+GDjiFl3J3UXkK6540bOOFhX6KWmj1WaeDQKICYAY4Om6wCKNZaDrtWbyv+Rd/K+RZpWX7PYKJIOOdSSmk2fgDaSL0CF/m9YnJ+U2qbjaohR3+FJ87UEfEUhVD0MXgEYBvslYNRkSYmbag40Hka08H8jLGTYYgm1pRaQFt4SqzJIgZh7pFauXwWypH5cPF0S8XSq1ZdSiN0LRi4FoeRuqHkiPUDiBTKHyBKxH2woqmwtiVS+w/4v7pAaRAuMuCxfOg+0zaVFq4jpErV9uWrpx9C1Fs+XHtWYFL8wInk5YRZbpRgNUJvRyRXeBzLGRDQla2vtxmMmpJl3lhaUWj+5ViItLvsU4a4/th4/Q0YndZYoxQTuvz/1bJOK0gaZlikoU85ox7DnIVCcEY9JAeWKDNC6seQisIwkt2jowPR/Zop5MKRI2cD7NZe5jtGsiHHI44hiTt2WYfYhpLgex1yR/4qmfPMKyHtrANAHjOexYJJox+zWRh8Bmw7Bb5AmtpubR+6DP7bg/6U+bMQzZXnx9DkX73NDA4kC5wV+J1uW3olfMVpWR62+RHn1RLrYtQjbIY9nhcVGYNdzUPivfdk8mSLQcXwCRGLF84sDNzy3FiS8qXwLZgfAh64U0/OX3OPYSxrXygQgG0TcxY9lxvX6kNZg15qAdDkmyhzwmQYj1gDf2xtE35cTAmF5GGSsIlQdSEktgqfJrrkYckGHBIpnwx8CiMoyeNWpiAPXzl+KD4BIjFi+cYYPYSXXvN3TdRDlecV3z3VoBsq1Uo0NpoLkfloITsuvtQLFXz1sicFjVTuMwrgK0kdVSXwGmfTFNl/mpMIAbMbm/l3w3Xgb7Ey/IujiYR6fuqs7+iAzzEhrs93qdx0xeGMwyHZPeDCZPFbC3s0NqR8rA4fV5/nse/AOT8OwVmXH7nOFj1wVSF7RvVzVCE1UxxpjJhuRYmIBaTb7HvFLT4Q3S7sSzFmaeaqfPXi0b5vqHLS35qyTF+jwrwADzu5Hc4usS2KFAMgOrvm1XuoinosbmwSRvua2punQR6MOsPO+yVO23EQGqOzAsuC91K3ReNs22z2BlJ+WRAaOFo4ZWb1THGMwFk9KkFmpRCqrLQdtR+kvo5G0TflxSbn2r/D3NnblWIYWP7WpYDu/tvdAeRMkED/PDtlM5QUe3Blhd0yhFgT3se0XYerb3g4G1prL5nvqH1P1O2ZSH5+hgrtRLHsogk+bVvtKrnvd9nsb3O4Y3ZckGROw3Qw4IUK8zbqJypIwCKNZaDpMn5B02lmh9taYlfA+FEb1HN/RI5uzzwaqRegQAAI0AhcIzTvDUecFa78KW2x1oOaLDWHSJCqz1YpyRYI/S6xGI9DXh8OFIUPHLHQ3A/lPySWrzdg7FpL0iEqsyR9HM043BMAwR9AhKzRDe9byQ6xrNkX6YyDYN+woEiWOnqPv5esAHHOeAAO7DIKc/RnSE9cyVyRdT0fryts1eYXix3ggbcaNcPok0ZHONe04jUQC49VYGuljd7AIW82v39d8dNHMdTVNClxNEwwQM0ykO1Z3bduOPiBoSlG1YsKAuV79irDkDtGFvz9GzrPnOWMJXpArlCkXWACaTgtdQk8sopMZcow6QDuQi+be3jAit87BG14RE/ygdZMQ0tc7z+hFAbPUVvVHC24z9lD+DEJzc0i5sCVNQHB3jOHh5dOOr2gvYQEid5DzVU/nZxzK8W/krXAn20KEM5Z39EABZa8qSxqrMuWrScYpl3Sja0Bd3Cnus+GsUZX3RT8sOGYfIRq+VTCy3U1yuxeEi/gT+eK2plYM5C/wwHc5honAggNM+mIiHuNbtOmF7Fz4Cmjg1FrmLmR/MH8Pob6DyBA5EkxYkQ+2FFqOfWC+l2RHHf5bu/tvdAGiUZeHJesycXdclUhj5rk5NPp2oivxXQmxEM+hZf7JAVf+4hX24iA7S6cmSRgnOLXKyv9Ay+OlLcCAn9mdEqgiCVW8+SXBkGI9YA39sbRN+XEwJhjoo2+YJdAGswroywLm2AryaVQAB5jRrh8hYiDJCKmwMXHiASJLxykG1V/yVWGk+jzZcxsaQvmG2wjxw3wh2RrZTfTpH1opmUaZa7lSA1R4zG9PDea85TpgGZI1phdV9SUwWFW9t4O/AkNFrqn9tpJnL5Jkxbt1DqDtbONyXexYzTWIff3+B1m7RkjO74dRRwbn/FspWmd5gTvFfMcjuAfTZ3GkE8uUCCVTLdUgRj8n2J47Q/ICE1DbTLDLRKLZBxmTaOQWNIDwRX72IxnSjD+UJ95e/g50ytk62nm3cOcsQ1cN4rItdzLSkVFKbrM4i5fZGLD3BstP01uZWG6A/Um52UKpv0GugTkQlty0NBu2Tbf7wFLxSdJTfVfNo/n13E0u2/g3/sVDr7GDNu7tcthye1YSyG3qjU0Yg99pKIKovHK9UiOcYQ3Ljw7xpv79+pqIHvyxFlMMHErnhjXZ3L2nE6tVhKHir3lN5aQDS9mnsn2yQHfsvt8fi0Eu9BlDExcoUt41X8YFCSDDIX4iy+zC39G2E2fWS7F4AmGQAlE4grTCXOZAl7HXoaCSAGjM8KhTECkV7gv5iP5v0+Y2iYK+dLz7RkL71DTqjbi0dQ+Ye0Gihbr+PcsRErgNSu1pv7D9az/Zz3jBJqsSZaBHctIrISdOLsWpLVFZuM4hY/iy72OngEYQDJFXR8eDgIuFBYPHEIioFmaXVlnNCxvrkVgUaysj7fBsGZEcpqoVx2p48dmjY01j1ijlf+qaXLSq6K1f8DKnkxIoodwZ9D2laEE1tvGnOdGIK6dGkSwKqDKNK0AturTn8ej09DlXcmKUbG29g/D6vcqtJgQzPpWYWzzrQeeOHP1lUZC+9Q06o21uVXNm6BiXErQ+OwJr/aa8QVhCAIPwISR8y+fHUCSdX470UORiDZjAh9ZBu2D4GNV+NWjDMJGpDHahXPLuDPoevSF1FZMeC0PSC0dbAReeSY4ifK+CMYg2zI+O+u04msepGbMVtrUxEBN3WS7F4Ap5hoNN07UzvnR7z4dlgr62vpS7S0VOhmIJFVGt2P3Bpib5QvVk4TRhH7tHZNyQY+anft/aa8YNZZzQsb65FYINQRMGCYKMoSdtwS5k3j8/InRSmC02aTN8KbueFkL8RZfZhb+jdpKLKW7bL08Kr+TG+bUX55mT49yxH2ras1/NUgkHLDSf+4YYPWHO/LqaqFae4RVmxCHIuw67Wgy5dEANVIFLdtAMwlRQ35j19CvLiUN6OHKyI7Eyn5x03wgUjzdMzgoaMZvme3Zc4FlW3gVTd9RKVEO1qPtTuf0aoiZd5rnVE2sOd+XU1fNh7v+UcQWAOiQ2yIXf89Mu9jp4BGEOig3Z9OA+VXSD3PVt+5/DBwixcqx+nfNo9S+aYVi2IE3zdXfjM57XCNgx5pyUbQnktfQsPb6ovVpW4bowXBtuw1J+oQmHtgjP4Fdz+6qvKxBwZwMroWJQJxfPWVjhvki6n2DyEw2rWol4/MDfqSMss/hHwdWr3G+G+ueTsVk6ff6QAZtzJloEdy0iqoQRa+YroitYjRJNiTTgNdq6cWrMtv1FoD4Qq40IF41YiKfgmzc9IYCtRkKzeQ6/Wp3P6NUltD8AlWomdvm6u/GZzwgx7/9CrbTh4kOduFB3lYOAQpu52UKqJdT6bjWJg2x0LM6yXYvAFFAR+8T8x6r0Us0xv/JxPQ81NAjtUvn7E3kNgFJAjVp3dEh9ZIirNZyDpMf/6xwKJIpMNNTt9wRH9AI+Kz8v3K+52o9Hog/FDhTwkfBLZN9UdfTnDLlRJ0LP4YOJUuh7A/Tvm0epfNMUPBumcHrDneOeCaCZwpePneDw0c74SiAwcKKAM+h7StCOaTBP93UYa/y0W/s5ACqbvqJWbp2pnfMlZpiU2W4MdFrPCoUxApFe4MFLYrMLZ51gk2qtILqKWYechZffkD2kzVSpxz3j0lhAYIa3cr7naj0envBjLS7QdfTn6xqM/4aEJcEWJVmkgFir/bUWe/tNeILN07UzvmSs0L9nLa3sdLtk+2SBKqHtd4Mz6VmFs86sqzC7uedWW36iyuFlgyEf2YVIQ3Xwlz9b7qMhWa+zE4g1E9ISbudUJb/yfbJAlVD2gOQWYPX1MLY2iYHPN50ABCm7nhZC5fSCbpx86eZn7MLf0XOinZjOr7n91VeWB8BAVRwUJcBbbxAjSZdaSW+bq78ZnO6A5IOCHiCwB0SG2RDOza4mU/OOm+Fbq43JumZwUNGMoV8qgjGymGDhFFVwyIiXOZAjSZrCNoIVUTM7B+H1e5VaTAhmfSswtnnV+CeObVnhVRw2ZdiExMP6MJ1NdKp2Qcj2RMpt4Uymtx5Dr9anc/o04u5Mx/YVE2sOd+XU1fNizTi/cs06Jdlwwd05YP1JudlCq5dHx4OAi4Z7fb1ALnukpvqvcX7VnNCxvrkVgShTnb5urvxmc8IMNAURGikAzcSQEOyhACzH8MrHTfBaL66n03K7W3W7fUZS6rXgyRah33mpyDnvFIkjC4f4vBvm6u/GZzy5qokRlFNzIkNF0HhU2/ECp0J2gAX0GECkHgaDFb0g+B7Emigkp4vzCnV+nRqJk3lz7FXl2Y4UdMgSeYr3O1O3ZEaKjZOf0R8uzFU9W4Iiq1uZ4OU6py11Dnyvik/vUXGiguFbXSpR/C4Eswbe7ivEgvb2CaQ7w66RyWl9TJXhm4mheKmg1WPIkxcCWBj4QgQUu1mbhryai9ZDZVahvAfConL7dZRXlfXGUPuVgoLB4YOhiEf0STswmzjMFHJ/iIliYqeYGt7dkoM2PB+Z+g5k5gmBgC9VKuckaGm1Jp6CVrc82XcdKgifP3mbmLmupROD4QflokQDikbNmj3HwLKjusWM5ZfIM9ey4KdPYxId5NVV7JVvmYLagu84aFhYSOreGgdXuYd/Sh2yrC1fEE9PhfMjXsE0h3h44A8W5AcmMRiU87AjCf8T2MRB8yAkDHMEhag82EsQGYDvvrIOM3FhfBN/y1cBFoWFEEICOWCWMILQiWpRQPNF4S22LQZbOaDfBQBXttYL0odsqwtXcqicra+3TLQmogC3IBV63iMjqWpNPTso5zojpvQYgKLVhnY0m0Wpn2fp7oDe7AYeqBJy1B4+DQBldkdl2hpf2+iRmRh6Nwp68ABMO6vfbdniclInQ+DNOfo0AWrmCVOPEOUBir2cMEsJXspSPpHs6US0Xj9L3gclu5fUgkU012T6Y7GvLTPGYFwDA9fWQ2VgzRXMTc8e4vYN0xwvLh1PU1teV9cj6GqDa9ubPQO45ERPn7yCvKM5WXRol0mu7q2Z9snTkSjwjUDp/J+7rn3d9mcehKwcnFCZPNbvB5+MsugA6KZBvqYnphlsXrNsezL7WBQBXttRGMyRRoGuVVqUHYO97XsE0h3iIHCuVPWvYcULaF0HRZ1bQFFqwzraG8O1TgJ8cpyHBX+aLcJv5uLC+F9FiUWotUYu6eZN1fyYQVlQ7KcgwMcaICXCV/6SfHTzYSxAZNO++sg4zcWF8UZ58xJxjvkccJ54MTI6lqTUEUUXCrD/QBwunGz2JhJtDttsGt7XotGB2xWWzLpza4sSA9URPXpebLnRqOqHEHyWeNpHwQcvx3quZYdmcOqM2k1ncySNm/pq/oGuVVtjDOHLOr9lAU6FEAsxZN1fyaHtzRqQSKaa7J9wIo4zmeMv/4wLKvQGH7XBqUGcM6Mb0S7zZczp2fRnVzTzf64tJi9xn471XSeQvhYuXBWyY6gC61Rw/G+uxMauEwsALcgFXreIafMQwiPJZTCYAeyz+J0uoQ7pLCybhrMZOKTjkaprLOYCbk5rsFtqjz6oavVSrnI3mqZPNbm7l2pgfvOhRP+J7GIg+ZASEHrnCMNG5ehdHO7Ah7TD6w/SIAYYWJRai1Ri37UH+7+AHSWqd6z+0U8HjkKZdQebCWH+7qwIe0w+sP0iAEWqGmDgFt+ROqOstxZEHJYgZfQYgKLVhnY0m4jszrmeL5d015AWtkiyTlqDx8GgDKD8nwKlQ1eqlXORU3VQ4uToT/OE0rDx2vNG7lvlxAlOIdL9HTzYSxAZgO++sg4za5jYVRiDLiw/2byWYbGg/3zm/z+LgcATku1BDzViWwunG6wyhj0Xo1wAZj4Duiyo6zThepB3wb167dZu0gVX0pmXNYsMJIPWCIQlHcoj0nY+YEJyTwZeQYm7dXuZJ6JXrkNQbcq1DeHiBw+NZqw1HN1XSVSm09M1Etzr7KOROggADVoJqIPM7wgqkwSp2v9rthFDqJZ8BF0kn+DUyjBhBlWxJhOW93kjm8rP/phLGEgZbqSRZxtUJzHDp5OLcTHK2vNlYMOixcygA1MutPK81fXFCtrgwjwUA8sJRRajiuSUCe11QJozf0hPM5v7cu2+RAmelHR7EExMFiaAIZwb64XRhgCTZs0j6Sq1uF02bYQ7jztUQR1BWTftfJaczmaXjDAEj0BT7hE5tLi1RWXoKTTAAAsscAFRyNAwxlUbel0yUznC5MAQT/HSmvc9/mb/BiYOflkUEu757pKmy1I8HwJSVXOsOiAD0G/7l8aZgABzlGVdGpRAVcV6x02VWTFDGP4NWKr4MliBuSDkw2rmUBzvU1I4wcle/x/AZt8Jy5FQ6M7PO1oCb1MwlAG2EagrjCVpkuvQ4Id0yCKC065LZNyooMhCFZrduA1MIO6HGy22SjACKuh+DTyd63gGAXHrbipRgOINM7g15WpfbnjJ5b7d6u55x6feiijkf1AeGyNmB71AgR4pvd/tgkXSy8zZY73fPnoOOcbRZosUel/oYhJwmfbwByE8t3CkMGfaHvqNv4pN+KIYMikDNtShldJ4ZZh+g4Nr9lfFqv0cGtK2cHlWw1FtbS3IXDlXgnVDIr9As9cEyFugWevnXNI6EttiFOCozcPQFgAgZFUYbihdhm/Uc6uesmGwFLQNt5quQ3pefzGj7fgo6EN2QAjstg+p0RJWgRoyXfjKKKW+/N3GNumkRI0l84+xeLRk3/mh7a/aBPVHwcXo4VQ9yCjgvMhX8hcoNmXuCd2ZlAZ9r+AAVWSKe5PoqpsLnsbNLKdAmVHmFwQ4n3vUHUXcJ/Y/IUB3MPxlqcTM4ym+7HAPDuZ3LSBaepJ9gIZsZy6CjyF8DKAVc3O6ID7XJ2yUXG1qWLdr1lrTdSVf+ni1d6XTtbHuqHtnP9KY7Jwx3dh6heh5+qFEZmdUgF3ySlEHFu8lrtB9TvuHYOl+Maww1HhCQwBjYudMBzhReeL2RwAFxjuQqIAg0jCr3BTdufceaAHHxI0WKPsgQ220omcJ0oJSq6nMPYP7wrhW3DMTWUBUfX37FNCS/6tPa+HyG5anJbHuU9o/aufLoKNLe4V6H8wkJU5CKjxKaxrLsDLrbAVrtwZWyUlCoXhZ0xNXaKXueJsI3poS+mLBhcjFvKLmNDj+bGgdTwtwKJvr3BPzdopi5dwRdV2oHXiYb57kSMIuScUhSFU5eapXOEpjIEhiDJN/OqXPVF3KGkFQT52+xm3A8/B4g5SeGWEOfKpZloj/AyecI8929FREryuz/pWW3355FYBnxhgWlwzJhza/p3jmgAHAGUYAAAtT/46wRGUo/i7GzlPsq1J/O/G4QA8MvmQSf2LK8Xbw3eaKinGC9Trm/853Di1kp8Ey3XZCE5LRGcnkFpr1zf7OSgwrHObWCxhZ7GhyCBgVLY9LbMFyLrG3xMvQYmHwagEhVBeTvz3PIBPJd/h3MfR3Acft0l5dPnD5AuSTlRwphj3AT6iNhQxmyFuQYFEXHUcVVblGd8PCfk7EXHUcVVblGe+VHCgCdkiZKhw0ZsK23UtvUYEyi3AbV8aGAIf03youdPew2ONq6xnRAPNZn3F+Js1qKYIjbt6pIoVfTZ3aD1kkpc8DqzAzv5ntxO3tf89kFIesf3T3T/ihmbo3AyiOCqVQHhTWvwV+ZyCHQ6bCtt1E52DViBvf7QDThOGrlFRGWyTaW45g3bYsS91b3T2MwsIrcLOUq9XA7A2EaZ9rEB0mMj8Z16/I+hlDCsff6s5zZId2CRrZ8/Vt3/Z5Tm/L82x/qu6h7SXc0Qn2mb/C4+AYeGJgVc93pLlQgLqP2pPd99PDTSJXwgprMjeYq57vSXKhAXUkFvfS573eNZze+jB6OyT7hIBJgv8qGBtJ9BgfXI54sLeOKiZ9Xldlf2faQ43kmn1oFDr/uhA13AVcsKS5DkAJZkFJEGbvgK+iWEvnVSPxC7qDq76tYjDqNSfMy50jIEue09QpkAk4Kab38fURKIc35fm2Q5FOTSVaOl4hF9+6b/E4SyqeOhHi8sy4EMHsnzLmcpb15taaImXqFbHM7M2Q0Sc0ilrl2HMOlXXsy1dFiWFjIdaVHIUWoTaXNCiekQnMaTn/rqukVEomC+m2kLu9BMwTe2KlmHx9ys1Y93c82f+n+kMURwVL31iEgcq/d4jd3aCuW2HPMwsnLbJCf9vwKihS2RTa/10qFaCQaAasjK5JnSElw6DJFEfkwN4jTrEHAgd2EROe4mPOENqPXk+Hoy4Av4X9X106am8kwzWOyeChFuQDYFHbPXQAVDRZcNoVhlmIu0WXDaFYZZhFFquOel0HbnUZgg3IlHFMr82uOKh7HyuNXKKj+cMqB7zXRQE+5JDIkQdFGxAKMYrvkTpPnvdVKtGdtq9bBgjlmPR7+ed+0EmjD1slqUnCD8qdDSe/CQ6VKHsstxPEhKO7FbG1vhB7cZc9bq/4k9WVTzqtorcoqGTFvNbrqYHFlB2Wow1N+fXw+QiZgm9sVLMPj7k890mUzl85yymrHu7nmz3jqEAIsuMyzhItLRh4i565YCjPndLgMoBUVFeWectaBdEy5zSRllYZHpltc0jlLIlsVM5jicEDz8FMlsSQLjCVGg3C6OyP68MK3NguA/06ynBAtpvSgYSaKdkhxUb16bpWztDtyqfqwi1im9BA5H4/tFm4d/P8mPg3Pk2E6IVLJQpt2Y5hmxf3L+2nIXexoF6e6E7SHcokLowl2WzBI7HxTp262p2qERYYp42Y4hoW1Krqm53LfDeAzQxMtyPejVaDNRwnWDxO24gHmtsOeOFyQCWXlIHDHno+kR/K2gj8QWKWlX3rPQckCzNA73p1a6NXXOyrB8sRsCWqDMmoU8rhoNuS5670+gIjr9D/bX8v9hWhPH2QH68sSymEDR936Semy4yGYtzBRPC8aI2r/ymtzXRhbql53tBM3Bc8GnbpkagBWsV8uD7J/v3AicB4QbLvO3O52QL0MiWX6iyW9vBYEF1F5K3APWWtN1JpA1whrqSr/00PGHkVT1HsGE76+o2fKAP6ZPDy2cGiiANbhCyxFFRCZm2CkwreS1NA3QxqaYI8AhlRxkIZlCiM0prjPbyk1OaOTED0IjJ2z7D+bzndCn7Z9h/N5kkMiKgTPIAoEKBQxydlCkujW8RzOjssxiRwPvAb0B7pQ0mgkeAYCGJVcbcBS1j63U60A3nzPdkfUr74SvPUr4hQAFxjuQqIAg0jCr3BTdufceaAHHxI0WKPsgPui8/AqbYWfGtC41Zr0/c7ACYbNxwO+5SDg44ykODgfkJCdACBYxy0S2dSrZeNy+QWQ6FacwhCx0LzMV3L3+4oeAjWFxnGEDUNVQIJWKi5akqJZbs3kS/WAg9vf1C21dVFHOuiK4OFLFjkORa7OI30P7jxduBEJG5UBhTS1Q/IKBqG/ZG0Bq0ygDZllh/Llv14OPwyctdGfcE/N2imLo2agPNdxnI9C4qT54HNsCoSX4Tvz+5NC76Pj0jytPJyl2esAnCaLwQcXaXVs9SCsmg8qjxGRS//7OqDoMB4LVPFCeL9LkUB7z4ZpFhsGS2UKCWMu+R/JfiNoxbZRVmCfQsT+F2BAHw3uo2avPmgYaKgJLg/X9iS+lZ0ujwJzi1mrrXygQdiV32rUcN/t6D/p2lSyXhhYFl7qlpy6R23EPYZWs6jYiLS77FOGuP7Ry1jMnB7BMt07ku0Fbft+T1lZO7zYANHHVf/+8vxzmsl5o78wi1BhJnYrTfLRpdf77DZjVK1ugHI54ABMuBGhsFWHTE9AtmgoogjToTVtzVn2wXugKyQ6owJ3Tqp2cYslvBXXVdNy5eVE4CiMOCUjtB99TMHU2pLtlNdzmd9sstPqKYwnF9kZwrLIXUjH01KE2v4E84Lk9hsve+RRHi8VYAVwBDzhf8KQlW4pFHwblYDdDpBNNyJ0AdfXltgXWIWYxotJ/9QUvjbrMPu/DsMV3+MuJCxCV8V0ZV41klfSq6toueWJORqIS+PUKOaqpiK5QuX74eV5SDlMyuGHkAB8YaP21f+U1ua6JrOtWSH+uV0PjH5C/n7PBiMFjmypCzHAuhjqgFFse1SLjNDuwSNbPZHv3Tj4bOG5ZOrPbwpcKoh0B0zr1+R9DKGFY/Ul6OVSOy2KFUUHY2W4eia4AAPawdlT7wvnQ/z7U4uYDeWsaFGVQVGnf8TG2OAMW/BSV/baqg+Q/cRvmOxkyTqKQfFFWIE2ZF06slRMN7tY2r/frs65hGOMPK8U3pqslQ3/P3OwANKWhnPicCQc3TszGPQjh804Ivf6BccBxpAMWxKBxQLocIuhRWop1j7ijN++2GlHrlKoEaIuOo4qq3KM8TYCe946uAvxPTajCTVVuUZ6FFblGdyJE/aoABjvw9cmfJUNW3rF/V9dOmpvJFLG2Nqpf+fHkAw3O/jpvsFOJkuf+uq6RUSiYL6baCX0nvXG1b8DM01X3FvWiy71nQ/9P9IYobDVYqbaEzBN7YqWYfH3Jl84dekYkAIfTl1R1H8KOJRFhGOrFCOPG/EbXLBg6OZxwIY/8A82dVdPXVgrr3JEdGOJ2vbbPq/dwINkpT3ulkqalIPtAf6HUab55s8tMRG83OP4u44kA9fRrBYS/MDP9czEZU+L36xxPzW3Es5329UoPB7DBiyj30iXfU+jfDLZtHNV/Gax7rm2YXt76NY91zbIt5Vlgwv6mwTMDwBP6eKk1wAEymKLitDW+kZ+P2vFIAADD0zGhsk31WSPb5KvqxEDIi1G2OA6FyOPNBPu31e6ecXf6Q/sEzfR0pJe+5R4NkSZMFxdH4sR28ie/HGIddjtgQb82DSWoqd8Ojk+x0pNvazjYk1oTgA0QFg0lqKnfDo5PsdKTb173J7/Ay5PDBg+fTH59wI0NYEKBbmQf3CS18PhAyHoTUpvXerxK9//wh3s2j+4SWvh8IGQ9Cak6Wiax7u55tCJ5YllMIGj7v0k9O54b3mcJmCb2xUhdQhcdh/ZSo+3Ug7qkOSae9MISgcuzbSXqFSEYNZIgtSQokftNUJSwR+ILJKD0DtOTSqKVCoThc/MFenj68OHOMEyQ05fcNFA8bV7LZgkdj1j9Pmt0JkFRW5FsArt9Qdsz5yraSBicjzyjHYViTT+VyjmyBFCZHMS7qO1YDGooK7gAWZSvd6+kDnmLZQLO9YaLUDaO8j0g4IYy7hFLz76nfQlBuJlzAlsVM5jlUdVQr18KB3RRKDPheg5BGo4WJ3tuVl3mAaIILstmCR2PinTt1tTtUH3czdZOtR3NprWfUWGKeNmOIaFmg1qwGqb7bnLo80hCELiO3bZ9ftZUh3NDyKYIjbt6oRIeE88ckRfJV11w06/58zFNiB/odRtKERonsirMmnv240inZ444oVI4J7i/+JN7sDcp8ArA3kS9YYUGqNG6esdZ28AA/AFJhW8lqz5aBWEpXq4yMKNxYyPGgHGVlQOZf9jQ+PVRwMthDt09Iu0SHdgka2fM+1Pf6hfqBRgytpkmvx3B83YdBHloQ9oDkboosLXkiYbWZboQJXBXLgDR04HnorhOpbTmDBCtBnKQcPG0dVISq6wjYZdofSPlSj4Cjxn2qfPTgWPt/xyjapNmJtYbS4FfpWp7wMwK4Sg3Slr+BLrw/N1a1GXdrggVAdYqFVSivwLJDzK6sACCY4OsKrpsWZZOQE7m8jFKjBIptGJRx20+9U18KOBUncI2x1TfN9RBYJJs/B5okc3Z56BFf5h/JFXUWG4B5N3b2pO6ARXXWoJ/14403e4FlgU+6QE3Qg6vf/SekHXh05GrnAXamnUU7rG+jHWTwaBU4bLmNiFeVyx+ULL3VIjlPZPOZoG6XdiWWG2BO6GLJztiDHBxjpAJ7R+1c+XQUaW9wu4RQJiAM9RqifSMFqHMXbtO9kbdz0d6+KAefi6+9+i7wEhOf3fE/DsMbkp3jhlceWtuWN09L6wKambeHBMZJpTRVn+mWEFpCgArBxRizEHiLvFxuuqfxpW/7lDHvjzQSv74SZkNHbycuZfZLrB1i7i8x0SUpC9n3fGFITfrTKdyRQZrD3L5xF6I0bNY7bArOGNN4M94Xg7jjtOQ3a4wpyicc9dD04uFKVeFOz3OBKbQIwZ9oe+o2/xtDH0xFMol2AM5Yu2lIv32drs8MyYCaTjjUgi9/uJVjR2MT9Ds6j3HZCNw06zvCnMaoRvj7Qp4YFYCy/hkWlVAzdJgP94a8uVtZvl4RP2Zeh7/Ujsd6kB5lpV5M2RLDx3+pdYVQdAtlOqDmRHh5KYeV5hwIGha5EYpyQ1vUvHOEWKsgjfex9bKLZSQSJ+SS1ebr75qYLkLkrzQmDf9Q5LtdblLPlG4uq4ZcJutFfRBVd0K2SsTkMGTSkbeohMB4ftN1uigkwzbyLCYgNVo4YXhwcSlf839NibRHjLzJTN/B13DUQh+belrwdXYdTzqOZs7g4Urzi0DPaKdYKDHTzvqljItGgli3LOl/3tNbGIaNizepiLaa5/s3eHTDbIGU1J3D9YouTQzJOjO5RUV5eicyo2JVRNT3QeWlHLLqO8ZPjt60uTGspdMCHjlJpIii0yjsk+Yo1nf8/5mU7qzpCak7hG1VdVo2otyzpf97TWxiGjYs3qYfj8ai5PkBeQ4HKMZjIMSUlGvDeMAfNSRuCmNgcE9FrTlXGpml45HHixDpdUnx/NHNck/aX3O7JB46BS6/Iq2PgJyjZZyM6oQ3A/jFk3oLDMhMzfXm05PkBeQ4HKMYavukmL5ShfuJnSvIDIDJn5IbUjEAKAMW+d0jFix4ESa+IuZvVxGtuDBvvoOj4IBKovZdIZfNxUXpOa/hnJbSOfAmkDBqgL4RI0CzxdQtOHTSoaTy3xCwDmX28m1P/QMBFihpiEbZFYdIu0im7o8QkPzqX/VslfAUU4UI53u4FtysghLHiyJHji6/ZQGAJ+PVyU8NHrb8AA/+oWydZCkVGxKqJqe6Dy0o5ZdtG/BRp7t60uTGiQX2eTBQH2OuRjbiob4CtsnGbrj1tllv/GHSb0FhmQmZvrzBRG0LAsSw7An4pS+nq0vY8WBddtCFYOEDk7e2j8Vuqn4xjTLc+kAvkUbvsL4st8NyC7nU973iBXUTqd+Z9XaFin4EfBMWHdzFz0aYDplVXTcIdB5/WRFNySbR1UncI2qrqtG1FuWdL/vaa2MQ0bFm9TD+88KP6a64ldSND9Tj9Vi8N37M/B2ACizibkzYDuvbT3IIat6LvdZ189vKEbs3ECoOh50jWHAwxN1qGuOjX8vuQETHpay5/1j/deQJ9aUWj+zwdlfFAvd5zRsimq49COHMGUAwyDqm+b6hwjyMAn5LMkyFTBQv3Wg7fbzIUA+RctKDua5QI0HKJGcNkHlUWPIluaaMGYFpNaTP5aWH47gGeSv4eHvBOqxp6MQzaZtL4782vThog2ryAvS6eHTrDO31L3fQrGHP6YkjMtk1+S8RNb7OvBQn1Fn8smj2YlXUHO2WR5rF/+Q2ECnvWTldXZAsfSm9AcJ0fMBKGqkwRrb90Tth8TJgqxePsxqWXrVfpBhkMWlSZVYdikPp0nDKCNW2Gfw+8IvLmp0hI/ebJCAsFHuWaxnuRo1WlRqg+ndYPJiLZTP7rENEUL4AD4QgrnXxtNQid/jAJR39+yi8uKDA+PQx4BqyoA+c7LnaWqRyvTZdY0axwKIfYOKFnphn3kYBPyWZJkKmCq5j3sm48W9HctAYOCi/yzUuOAyCdXuYTV7w3Ewv5JP4WLeg5sQXc6wYX5QfV1gDE01EGV35n2uqZdBb5au1PKvsKN36nPdMudJc3BVukWZ1Tk0ATIRCjG3Ca6OFo4ZWb1THGHtMwBm5Fh+rjZctB0wOI5iu3xZsIoiiYr+BsYnuuWkM/L2vkHosbxvASQ/mkBvliVDpv+7PD57vZocInoEtJPTZ8u4//RyFu4GAVGlwemR2qvzoGAjtORy5mBEEjJeNkPEN1Tr45Qv3A0UtNHqs08GgUTkx4+lww07gY7TBLGM2OXG6LdOeoRO/xgmZLYoT4Ye/a4Z1xw5rpVJarug/ssOs2X3N6vZQOt6rt76PAqGwK2rVZlBRHgTnFrNXWvlAg7ErvtWo4b/b0H/TtKlkvDDEjnIqtaUWj+5ViItLvavTMuJEPRRrLQaaarxUAWJQ8kQlOp8bBQAaZAnPDcOCaBC422lIv32dz3A2bj+BdrxuwhioN3RvBxETBgdH1m+2Vfmjgi/o3Fbqp9McuRDTqrGupRG6FrF/qSEj8rIQ+/WL4zVWrErnxZgLwaMuvUIBu7s95j+lmw9/pzLwvoNFr0R/0NBUMYRHoKUMccjy9kB7YqWVC/aonLbE9tndfVIAzegGm1+pSZz1G9vNFuV+HDJCK/S8rQZc+7dMNegCVmI5ch5RC6XvUgZoN7jv3X+9K92+Kyzy27T4s3O+1dYKJgaKIW6FaJLxXbeQ9AFBmT9AoNc8SsDW0pd0N59LIfAIu8ovbEq6d4/utbWLGuQbe118sYItER1IDzljFTZGG612oG/SvSGx5Il78Xw/l+yHp/tiXwGmfTC2Cwdo5k0guu6Snr8MyXTgBNgNPW6a8UAgm0AuKnRuRIMoCb+YgDPUaon0jBasO5Klr92t2GWoT1dxX6uV1ItfZFLLiDohRux/nsni21iIvYafd6pLmb6oqky+AtYUc66Irg8A5NGmKeznTJYoANdJjHetC7ut5dSFqHIw288iwAXXiOzMwAC3w5A+HzApwqCJ+3fr80KRFh79TwMaBNFcO60RuESefYBUUphs3AAEquOhVMCg6AniibECBA6HP1Etmzg/iztXCAHwCNAdSW+FxV1Se51hKIsjizS5LLpoJGX+maSSpVHBalJ9sDfGmqh2QEG4aEfG6oICReahbad5h7JSLW423N5B1ZPcVLNhJbZZ1emB6Wu+fILRBL0XmSLBJNjzH09XE5HWqQADNKNIqF+3JLaDcAqm01g9Z80VRTZvp3Gnie7/iVRQ10RwzNKwsVYlaj3LNY2JtzVn2wXugKyQ6owcgfvSSG3ACgx8bJHjoGXUZ3/V3IGpOkSDRtYEP83PUPmKbVml+pO4RtbyKgLWWsr4HSpBEi1B9RjOGFV1WkvI/5sNqZn8XO5fSDX7EEf8u5R1j3GnGV2fWuAtE7GnVCHNuAjOHNyqUYL5XDdR7n8MYoRzQ+l0km9Lcm6Sz8y1b+exKX0iKSNE1vFNkjgmfLRhO2oVQkDdTEAgmuAW/i3jH9CV0s7nf54mrB8fAVvtKp5RUjw5xxsjwJfE+3/VslfAniGKO8Ztc1v57EvdHEGXI64ydGfHCwisbU6T9OH0rhTiDUATMt/CyirghzRpJ/kZno7/wNHbH4F8CAErZPoI+H01kmBDeMVSspnvgULPTDPvIwCfkteEXEW/mQgJ+SzJMhUwUaWJcYr7Ff7pxrFwC6/c481XsdDegf4Why0pEH1CMd2KiUYldK0HeUa3N+wnN63tGivdUecfybJkqvnpJsRpaHFFr/IQuB7oCUIN7nUKCHFTnAICwaYeZyZGo/aBRSNa8CKOwAzlbvAjohnTEmQZkQA1RTqD4HzWy5QqH1PVvDIb9574TyRujTBvJ1Dr+Nie6DIG2uRm9vbCdgaUPkOiRVfbFuxG2Zj6SgBrnrIp1yOEUFD4MMNfAY1Yd3MXPRpjJQLjDtWcpJonhmHos4IU1hJ2AFSr5Mhxeh/woNkIvAZq1wTgBYAkM1CpHRakU45QLhX4dAz59mFIwaCZYfK9d11yxIzvOdXhqh7Ys7NubrPBmvrlqjKGLoAYVyTWCH91Lw2QShsqkl5U5i9rZQGQm+uteGalP1MXNAoTn2dwB9mwYXNoJklPgy9pDClk+YxbhUnbSf/yAC/KyowA1L6CvAAAASvODdT1AY9QO/0Q+KOej6s62cWdZobN+PjK96qvCMGLP9oPPz1vIuwd+B+LVZs3crg0ztVgHO69n6osEUVH3vPlawvrbmJOfnscxy/dlVFtpJQOgEjLlH7vqJWhtV75sWhV23YNeiQAdNt1e9fhNwzEYK/84ghJYNqqKIWLrZlDhq7GbiMKs6nBhsAF9BhApB4OCINrmzdAxL4W9iSAp0KFTe3MEnyHYGKcnMWQXHi6AwVtMdVqyGarkC2NJkBmMsFwcuhXKlwnxl/4r3+wL5gV8z4uZiVeGTMV6Dfc2NovMJemohwzJQwO45KLIiFD6ZDJzivAkIoadT5vmc9yVw3jAsBBf7uow1/lnt9ak09RRt/aa8QYJnVKu0tcPEqjypy9ytvBfdiVrzRCtUG0yX/nd+9Z+8GgKPXegyhhDrgNH9nKq2xhnFCAX0GECkHftsb0S7zZc1XN1tvGnOdFvTk3V/Kf7Dp1W6AqhRSzb5rS024hKaS9wRZUTu8m6Z1dLbr2Oc8h+CaPU3P5yugXfTUMcDNtGnes7SRDhkMqq3k2NNzS0dA/qLstJwHyq6QfAFeXDqepra4tQf757oCWel11kXvAN5ggPpEWneVNFw91W1ZCjt7iAe/gdi1whTpxQ4uiXmGaNjHiDW8cKt/SdORKQncxlLrIV/UZC+9Q06pDwkC8R08tyO+RxwnngxFYsMJW6pCHuqXUjoC4eud7h88XQFv7TXiCCjJ+xVOnixjuE6X8QRYP311CiVgcoEOt1kPKkBaRwMjvG+bxN/PyJ0Rt6ylEodsqwtYO0EBHJbMfa7LAoSQQZbRf2vYJpDvEgxRmfswqQhadsauIrGWqhRSwbZ/sKYKBq6Cpy9ytvCz5T+FDY38pyQapWKriBy8CaN4YKx7fyGd5F9ctQePg0AZUxjstv1FlcLMMaPdFMQyjpmTpUe10v4NOiiAmYuvP0qKDeThxVCilg1dTBQNXRRnXOl/EEKfeTilEslZENvfwDCXMm8fn5E6JDkvkOA5S/WRRNPdC9SEECi4e9ydFRCvdW82ZdiExMP6MJ1NdKp2QcmHRGSMylyoKJbh5EAli/sfdRkKzea0tNt3sKu27Br0AtTshAsjEljn3QODHv/2fsBouhEe9mybdbi/9ph9YeiYVjIdC+9CHNLR0Dvj8HC2aEujTnOjqoI70qsE5YbroRywTBq9XGsFLrQtJUCzNLm+Rh9q+bqI2LYCDkFVPFiRd4uK9/rzHMOLO0wVU93s2TavhO0ApDv2RixD7zhJzJQwO45KamjW6mhO7+ZvhTdzsoVVQv3GyMQVJVJtks/5xcDA73KdsauhqZI6Sm+q/EczkSZYFq8o/o5QbQfzrY6lQX+tPg4hWqDaZL/zu0sK5bEumzYhDir45vy4xk/GNlYM0VzPfwdKAJ8T0XLCZz3n1t+RWdZwOihPkCtuYg4HbGroanRisTmv41SFUKKWDV1MFA1dE6QJ2AwBCsKhz7+phUyPW8MwEEiqmVwVj3CiGQpz7Knj8VZ10UVBs3pLEwsC0uqGoAz6Hr0hgAQP04D5WIinPVLh12DkXN/euR87kPIEqhRSwaupgoGrpTHPD3VbQe8iqUNENvfwDCXMm8fn5E6IsYPzfH4qzrooqDZtVYRCU0xlfu31FlALzRhCAqcJxJo/Qh02wG7XYORc3965HzuTZITwaWY+21UKKWDN+jaK0IMJkjHsnJKXirw+gzqWWqmZIY+P20L0gjTikq2paHzskdZtCeS405wk5koYHcclNTRrNvFxXbZl2ITEw/ownCIj48q6Ctrne03bClLldraW4TAi7GuRUyKpu+olgmYusGEyRj0qcvcrbwtCJs/fa2DS+p4OzfgQCWDHv/2fsBoujR7mDhQf+0w+sQkDGdPqm6fOihB5VL+EvRQCD28lzDA3T8AhCJzWdU9eBZHW5OcIRciVwGpXmtLTbd5GeEwsoIgSzsHlWhrHrT4OIVqg9BXLYl02bEIcVfHgwwcpfrIomnuhepCCBRcNc2UgvO3AsvVAs4QFThOJNH6ENmnVcFARxRmHREH+7+E7Av7TXiC0Bl1PxRSmLXuVt4Hwc1UzJDHx+2hgpbGe6QK1iQDByl+siiae6F6kHHsBxlvBWBTR0OK8CQidPyhA1b+z6bldrsCI+PKugra6JKHsNniiBcHq/6ZDJ7n8MHCJZd64pJYYyFOU3eOmFlBEHzjxdAVQ5rlfnOcJBZbBP36r8zllWK+8RjF6E8lxpzhJzJQwO45KamjWZthslK9RZQC80YQgKiB1XBQEcUZhe5n+bxpznRWKb2GzxqkzyoFmaXbQBDS1w8SqPKnL3K28LPlP32tg0vqeDs34EAwBLmTePz8idFI3dkTc66KKg2b0liYchk3wpu52UKsyUQpwCOKMwYPB4wd4lG6jDX+OlR1Q4uV+GlSsKgWZpdXUwUDV0TpAnYDAEPgedC738DsWuEJ+DWOVIBm4kgKtho1a2Ya9LpO8Vlsy6dnzj40bRaaqmVUAZ9D16QwAIH6cB8rERTnqlw67ByLm/vXI+dyR9dvuoyFZvNaWm272FXbdg16I8CNurpbddNX7ATbbiRWPAoUZHZvwIGxuddFFQbNsVXtRZkMcUUTDivAkInT8oQNW/s+m5Xa7AiPjyroK2uiSh7DZ4ogXB6v+mQye5/DBwiWXeuKSWGMhTlN3jphZQRBJmQyeosvDZv5TlgNvlItPLZcrYpPQmKkFg/7nHH42iZ9xAt+ddFFQbN6SxN4UKmlPwBzErB0oAnxPRaAes69vMeq6QWg1UJ8gVtzEHClqS97bnyJXAalmJzelrh4lUeVOXuVt4WfKfvtbBpfU8HZvwIKK2KPYQ4LBS+ZuJICrYaBCyr0Bh+1walBp7LV4lqVivAkInT8pboaYO144cB0uqwY6VX1R19OazqnrwLIGkgPcf2mvEFoDLqfiiKaS9wRZUTsqgj5P7tDmuV+c5wkFto3OOPxtEz7iCNNzAuT59dUaBrlVbQaF9QSqCQWV9VivAkInT8oQNW/s+m5Xa4ptkYgqSqTbNILEMCyKXT/2iB5c4jJfyrfBAlLRtsWEdZ5sRWOHfTWfGGTpeoGlEnYN7BI/junRcNJzAgBYGv3W7hAAAAHEjAo9PZDmw3lK1HBvtsTE1kkMABMZM/1uhIe5jIG+sOOm925lWfU8FLELwlYCIueaOL8grnvd4AMzkYAA9BW7AAAv2Bxothk/bFV02vh1Y/7Q80IVLwHteZr4O/AEDZc6ke0OltQAAAAD9RqDessAAACn1hLOSz/jXiArJtwnAAMl9xyMMgLDvMSPcEvdVBpj2gxozcllN61PtjsFhUJrpPwBT5ce/WsIHLrCTdFZcLSqT6HqqUI2Dp7IEB6AqZh9ZV2ne3Pe7wIS573eAfN1blBjIAfdUYxJAAcb9Q4iTVEFO3xbZAOSN5OdlO4jeoM64AiCkaXFbDACaMJnV1KlJizcfGdzh7kJYchhuZ9TvzAAFJjlpjwhR8AA36OA0J3LYy9QACIRgvCMnYy9R2kHAABxXJNh6ABdliQf+Gc48y5eboQDDx48xJO44j0R4fcyHAvxlWQh41d9Z6FHPOHFMFLzNW+rQzO49rDTjtDbUXGLNV982Su5qClFy1vG9lrLM3QHzlz7FIBnQ1eOD5ReffZXuCm3/HCH7kE7NEtiUWIidjTFL8/i6+9sG5ZaHMSATIbsLXeiBnPAGX1st9cOrqBD15zT5bgIROrBTU+DKghSqGuX5tj6wpWAkLAo39qyUH873jBiAqef9nPaIsINOOhE6r7lG8HD44SlQ1/Cu5PLHJXkBC8YBEKlchPLNn/cDcgPLt5SN2v17B0wvSSr4TiJpJjJnyIiGuxbKB1W5A8/BzARrkzgID9hfMOHAaDH8tIHfIZ2ONxpAM1hmABFYqSg4PbgN3HAWmrrEKPnn0ACKuOLq5lN4Og09yHtlgGVBBGlIwAdCT8uBkMDgAAA84so+hV4MwR7mLKel8e7IXI5SZKjMZjF6CQhTYwfOjvEupoI7C3ODeoS61N6wYllMIFvqWcLOWSnuiNXYxUtXK5TE1faUo5uwFKwFN9QIjdB9+OMQ6ecikLD0FEw7SkVauUXcn2YAof9cfvlYjdyUVqQdLbgNN+z1c+CwdDAAVTaGFy8OyECAOBNXN+LHmGqoVBA39qyUH873h3eE/Il7UrGmfaxOGlv93QLcdiuVCAuo/O5TGH7dAjxJA9rDf9TUwFbDE80FiB2iwqw6wTuqeh9O7OrOlzZyAt3b3gPYuMEJxGOLqUGidjTbmi/uSl8b/acWd0hAUXOL86FPlbXCS1EPRpDG4t/+vUAfTuy5SNK6HbTbt4lMaWe8rXLnF/S5pSQgdCviMdE4ftkwzA9t+9pWQPQQMgOODbNP+3rZ5TH2HItA2fdDjUp3X7TfOEK9elSXMzttVcw8ejJCrzkZ0LgNEld9I9hdchyxRJ/gTNcYc1wPgsKJIiNxrqdywY8SaBd5/dqPB73SxNgGlfuJobPGSc0erTzbKv1d5p+YFYbegEtc3tSkIHs4I+3KY3rfH1UeeFplMYEAzAk94/x9m+QvwnUjjSljzWc+jgY4f0frQ7dPSLsgxVS00oBE2qi+qWU4oLBtV6WTyzIxUX1Sy75PsrhBLOTbIe3Iz6AM35iyoOzRY4PLY9c/UOuInD7F5ttGrVyGcl85zOHdRognuAQ1xmIPjt1S1YflikjkO9lna0mqMqmI9GyRPycqlchPLSOLOMUs7Wk1RlUxHpYm4/N7zZXUZAHZkFJWCG4b5lTvyk7erf2Pmp0leL11uMSaMbuXcDfFT9x4P60PDuBG411O5YNV6tr4do2ALshO0h3BTcHZH0fxMrkTeCwFDQ6Kdz+sPZZh+wlUX4uNY4Cr0aeBHxKVrZ9GjBIBeA1gFTqUybXQ/xyuxPNBYgXN9ZSSEaIQL1gxLKYQN+gUeJC3d5V6tr4do2AOfqYGopwLHyOLXmWKbbvjVbI7fVIFiCtJJ4ZkTrz50ir88JbhM6dGL6FjaZiOPT5le7uWsJr6q07hffq5deXFGBRhFC3Y9767Mw3ilZcwbuPkkG8jIPylSGXwf46jhxoDI7bBQtEK/ffrd0hc3QrZxoqssmYsVIKXkIGuxMUO0h3nlqS70fk6TN+pMQIvrVWvKlkCm2onkpG82KSXH8KcAuWU+7b7FNOs9DQvaxGj0/vSdnXDNZIcAXdbmwVrcVKPS+69deu9YP8Yg/WZ667OHXg6AEWdry4m+4OVDVtz9v5QQ6tec01SsGRfqH+CluOYTCpeLyaMX/344QcbBMS9wVGcIhidjfbQW1xdDKvuQySRo/lpXHzVwVAEEeQbLYTdT9V8okwSi/ZwxlOup+x9GDtQGl1Q48+biAE0Ac8WjepEX8WHzFKFdrChAsv8V38QdAV9VPBuIwAUvVX1ftFH909SuI4tsbHJmG8UrLmDdx83YvXA4CQr85E+2xaIPHyRSNsnyzPuL4oQ0hROyGwroleCH0LA9uPgBw2ppOfxQbYziUiS0f1NHLwfydyovqllOKCxmASNzH/ek9yua05gxAwVlgkMLzzEisvQ+6rcb5XzBieqG1YwQVfSDaW5f40J4G6by6WzwESvKv0UvgaWGTjIO/Y7HeVkw2YqkU1ItzDd9ZW6pTwlzaFLHsz4JurwRE7VzdIdQX1xi3SikDIXXGKZp+3mENCWiT9eazoJFD/vxYUGKnDZ2BgtDjcikrp8tmYdpvAlqUSAGTIMekMIjeG4UkDg52lMPrOpbVx8q8rA5SuMF+5EuIY4Nr+L5kzZJXYH34CucSmo+H7mnAINIHSyGDYLB/FYFrgMbF/cv7achd7GgXqfbmzLRyQBOgY2XvRWje9988L22N1DJ2V1wrH8HeWrfovja4TvaanrG6hk6+g4MZbnjzp+4uqqvUgJ4FrcfTx3n0Sv3v+MJ4SkHwPX7IPgevnnCN5BSkfGpeUquhGXSm/7fgbK4gnlEkkJ4IDLE/KZxTyCEj7ZbpjDaAkQJFssZT3fgK5xKaj4fuacAg0gXGEqM87ab1sIMI0P1HJ8pRNSNaO9MOjk+Uoa+ZF0h55uHM/7JwNcIrhcfjzNOljrxY7Ll36tQWXhS+YPX+WP95KRvNikl82L5g3/ZeLCwYp0Mw5OZP3bdFXenDOTiHgmD/nJcCj60BLPl+cL2fMNTfcb7OAJiT4vjDkqRht23H5JX4DLFJFQQXGSIZGSkw1rHuMoYT8tdEfiXC9hERoSQgUGheIKWA9r2GDfmks8t8GgPPgFs8oAn1AiKqvqBEU7BRtbRv7124kwuEJBPcPFzh5NQQLNifUM3CNGBTlV09500u05GbKs4Aka/1RpIDOWCQwRKQOgcWsetNODMCecAT5Mw3ilZcwbuPoYWX+K7+IOgK+ldWc5sgsv8V38QdAV9VPBuIwAUvVX1frOUwyxmP4AIJXHZDEubHeX83wfkNQIQ6/swjDCYnmgsRx3l/N8H5DUCEOv+inNddPj3FYNKgeH7TCbEw6u565Hc6+ViMbECpzfsua1gXNK3ekkR1kqXgt/+G0jDBOn4Knnu6zjB1iTetg2yeD/Eg6J313fxibq9mVOzOpmZHB0xA1YMC2b2DuROr6im0FSSzGZJAc9V+/1Bluxit2GEItkd4+0hdyh7tn5yl3/U9vFP9Y/LpDFRvTwJAu7SCZDH8SitSDdfjinoEfgrc5l3hl1I3h7d36p5PUg36ijXthzin6012DAfPYXJS/jwoYhNhE26uFfKJBKCzxDe3pHxaEeFX/VmpiQvXGD1Cfu0XyV4SbDhYgGUenOhwimlxPMl1f3omZ4OtFzMNHAd/HRq6OaQnM+8A3ZMpmrYmI4Uqc1aqEsihFu483b+FT97hrtgceXkoxXvhT5E+BCHDmboOotPvo0GkekrFt50WUSctWmtoZR8nN8SxQxRVzuaxIM6nZLbEH2DZBtJwqCZa+QtkZGJiFA8gmB0swMZK0QMZ2dtnUeaCTBLMYhhk6BFimgrr7kqmCXJJJ10y4A9QnLV93GwJGkPzitbmVUEdQX1/nWUtFPFDAGgHpKMWEY4lCJGbYwAYRKBUaCsp953uQiGwwvrpYWpXYDvFYHGA3yBUM7zpL5JTgCUzQiwsfC7oeo4wwBASq8ef04cwz7yMAn5KNUl9NgkmbHXaSsz7gYTmfhHPGMXewmqBarirdJDqERf5do2AK6X4SfXNnkvVR/hXCJikEV9L6vK20LCRfkcWg8KP0q5AFY7JlAfS4hqcq4Y1vpUnmSnzIIgwMM9pBA2iXPREXKohXQ9MJb0t0Bx2A6Mlog9t+O73Cr2uzEnSpXITy0jizimGGoNhlnW06bA9611AeXbykbtfr2DS01i8OuG3oAHW3QOUsByq4dN+6+8w9N+IBYWH0k/j41zJQ1WI4LnMXqF9kG7xCAbfNIr+Qx5lFhW+ASewQN/aslDuk8Ih0xmefV+89fBI46qzt6+7eqlGiIGkSidsq3QexbNPC8YACAw/J0mb9ERVOXUggGKFoBo719s29zALE6rDRr3hUOrwuoLITO0MU/V22KGwCCK0yxksZP0s7ViNHoVBE7eK92WbOnv+U8y9+qs8o+yBSF3mAaIIUWGKeNmOF2w5fXI4XMSEx0qCDgAALs/b+UJfiY6RKKAFSuU4uSALH9M5vXtpA7AA5Vgff6CxhZtSNy5aN9cPepmI0v0vtlGrMLjQ4E3apZs+R78cIb9xgb7jfpWRoAnG1JlqpJx4qiEiiYAMx1asKrComjC9hughLvMQw3C5A8aGrYNh5TR6iKBPuGI6wpppQCJgVPt0Mh71jeqlGiIGkSid4JwKzaBEEmGbC9BuMqDAze82XDkAVgR+IDqKe9WFj1ppUQR4Qeggmk8ugKDM98BZEIx3SAEmPO1etnTyFHt9QIPJGFBXy5aN9Ty95/ZPG5KFyGHeCfZabmke4eOj9cXnLTkb/XyM39Sd9HiIxIrSgAKoIvxFPBlerCx600t24jwg9A0uRmyrOAJGv9UaSAzd64wlHKaRLcELkcpMjQAJsrRwgTZWjffpYbr9AIfHPsgUb1Q2rO+VqOvqz80YRjS51Kzca8AAmPrj6QOWe2YArmSn7wx44wB9rl9VPKgCiM8HGtvEcIFtFwVdkQGk71b3sgtEoT6UutpY6svILVzyzLtlp9Tyn5hYhu4Ce95kKMBBiN4cEgAHm+gOgig37FboGdDAHwCX2nztTE2lXzx1XvI6CR3Goi9+3kUuTq5DKXEqMn3CKS0R/xPyoXpBQzrvP/Ht/y0HiSskSXsE0Zc4b3bkafgnSSknDdcTVmIOf4sAbm6Q6vI5dUUEezPgm6vBETxNnEEQsGHSHmSIhgkdj051wfIAynJnmZVfRNGvoXtYjR6xnpnQpK9zE351sXBlsBPA6j9wVPO/H/AxIw4GyJPgeQIIJ1aq2/vFvjAnku/DNyY7P79jhS5dvZ9GOStwSceiMZNw4rzKd3M635C1S4w4HGV/ZzXHxhHzHysRMmbN25Y9Nl6CzpcAm5n5CJa1W9u1wABqApRUe1QnfeRyf1o0dWnZG4YEcmFPoHRnwNgGDhwcFERZSYMV18LT0Rr4NhpwaPnNemjA7t/+t3r3489Z6AalrqsLsjltc4ipuQtiTpmOzl5IAAfGQTTQEmjGyxYxV1+xrDNJLJFsscHWFRqjDd6O8x314foRSeb3+YKhr1SMcYTh8HX6WebkXbcbnPL5njKp+n6EhuO+eqRWwGxYij6/Aiu5W4as0eghPLVphswGkzn3JNMVuk+B/XlfkG3u473kMkQgdgYShR30W2N1X5RYA5zSKZkR68+Hf/jO/osDqzwR2pax2dody+ojlTAlx5OyCaScomT/tPmCh6LTFRU6biN8MWvujB231ivBpZrZYjNzcIkWXvBjmDK9qflbVqDI5ITuYahohAbN7Soz4dwULFhLnqaBNF97XFRfgZcSjiRB83gWqs4LevC5SYrsOqajSPCAgQTsfifpzzcRcixjL7nBM4NH8UaxaJ1/3mCNCbLePsn9xnXuv34OhAOrw4DHbWqB2VfO9k7NR+Ge2bXaNvg5bY5GlWieHZCVUNkEwH8B+XGF+SrcuNBAHbDUArFCDCfr3sz6sSIrXA4vz7NWEAKg5Zi9rAd/WaxU5WWP14Q2SCeSn7P13WGKjengSBd2kEyGP4lFakG66zIxaD0bu2tppREOyq5LpdXiToHFe7D0j3OhDMGArV9mhDLCoPqLVgmgaLRj4CGMyBsutKiitfNThgjE0fn74fvAL8Yv7Br9bRSM7Ax5exaGcJurL4a905ObzmPc7i+QigCW40t5hKC7rzHel4BuvJQNEmW4Fpq5gBxrdwjF44EInqZqriLRPwKuiuf2/vQzfeEm5eGBWuv/5wFF/COFh9KTius+BFdNmaUNDZgGcBN23ycW25/0Ky4PAp0yFaiFNfD5OzH2jYpmtWa7HeV5uiWT3sttl6rYPpWvJA/gl0U215jAXEuh94+oBT8vvBt9huyfaGlmco2vuVxXgWZyjbHVN831DtUpxSYGfIFYSMKnTy1ycss/2tSo4v+kkEwQ7q8hAf9OlxiZDThBLttIPot2GCJrYaEgO3tClTmrVQjDB7CTB7DjO2QS5ynFcUdGUyAWvkjK1lx2StplV2TZdMEMEex5pS5g6oug0f7V3nQ9/GvLU1d7nYRhX/OzfSK00nOKvc2jJbBNq509nRgUhRGbxIJrix6NNoPNDAtbzLyc9locsut0ictU1xG2GOUU/r06NgYR+OjtyA0bxceTzLfSvxaLHaWlXUZcu0CYxxjUs0T8whXkFbie/o+1veQbrViveEnvnlkV/f14s4YWBCHqFeprTGamdkwxME1XKypijdPfdvAXciRYulMMdqfJo0FGo8kMdvN8gROokezrV825m95hhnoqSqomYAzciw/slwzfUO1SnHa7oePXJ27ut3k5M7ETXSaAdLBXaiW+GZHDX+sUY48ndvLua0v73+ci2UimoOYcKOwvovHepGjEuOooIsgLUrjLPzpF8JZm1ljg6wqNUYbvOKkJuMVNg1CFD43mZQiGe9urqCBrpFCGrie6jTSOAI+KL5iKL9JikYpbb5mDJUQB0aoYUtB/LDwpCVQZ+7KX5BOr23iDvQYeucsvedf66YdGce8fBTY7irCXHoJT35sRrq3N/DZAGQ709PTP4vq73OwjATvs8wXR8GWnb4qq/Y2XKprJZw8DdjBJcnwqLmJWBXpmtpA3EuadP3RpvQnQfamMo0VTFVzT2wtSYmMbq55dfLQfeimqg8wyZM93bHilwB6hOWr7uNgS1d4xpaU6JslUwUplm+lbssWM5wBx53Arp5aKP2pq4oygwKRfM0qtNFbwM4Gy/xMysdiWTO5HJXKrmNqMYoTZrGUpf3q6sNmAJ4tPJFqCKnsOw1NMi3LQGD1OzSrMxyAwVpYsrZCqP9Sajyj4fbEqNdPqAlgmW13wLDyQy1Sux+2m6M5/OvbT3JXQJQj5FsSsJBX3rQYVUQJet/FEZ39iO/YVpBxA1zUwCNvKGmGr8e6E1i6aYqYTDBAzRJmhS20jQya0GPc+sJRVWfgE9j3KSiZIs9wuknZ56Lb32wip958E+vsSCoMGSXeSKVNXiE6U78oZHoqkd62MZThYRxjv9K44ytZ8pEikzWfAiumzNKGhu5w8rhMeiTnxLuT+lsYg3Ck3sNIs7sLdaqiLiUayyXcd29bcdkeYmEosPhVgzkMtsm/rqJ3sM/0NyQdEaJcIoyZ8sNvAQF/30BRJNgmODrCqjK2SwePzHB0zd5GAT8lGqS97mnU2OrV7gTGU+QszlGRlOeR1Rx1HvQ8SgFR2x7sMG94/qw3UXVR4xPZ1NZ0ipAUilTpAzUddx2oV+fj3fZH0RXM9DD0HKKILB/10WY6D78C4wkrc7heqgCB4S92dhN6JMmGZoGBnwU3giJZd01B/Jn+5TVknaO1GAgThGc2t91YSgnNr9rtBtsUfBWoo9gX3mnpouKfF+7Uzacccbwf3SALH7scWlYWKmH23hAxSfKQT+hVYSgLlE71LblEDCKb5WJV40Cd2j/ermIi1JESRTY/hRxvqgUHik6og5K7s1HlUxswGY7+9RghegK2oGGjD5tQ2sz3bPBdk6LT3Y/N5yKmaKWqO582OX7x50YOgyZHc52lB9DumKitVnNQQFH1HgYx5ih6vm3M3vMMM9FMxa+nOLGAg+xkMvf36eyiwj3pJ9va0xHvSvo6jhZIrnFOGk0OD/u9SoWxDOjvOSTdxrIbiEYPeaZNjY8KLTaMxucPRPIav3RJ/BFLLNxQ3jypk/gge07fFBaIWNhbNkZhqkOenxrh21qjAAEVvDsNH/RX/oaTZ92G3sAOfdxlA6RoV6jj0Df8e1v2j5z0nV6bFFOTZgdEdZf18zOnKjqHwbcSXAGLkt6XPkwo9OqGf09ZBY9TNYNKwVW6Q4bBlcR08wsZbLipP6iWirVrc8gRnxYbi+WMsNqzHDVhsg0CYn88KQGl+/OV3Y3xeYC1dqeWf04cgKLm5vwtWN31vH3d8DAjB6slJuZe+xwdYVUZWyWDxTm3mpLMU//GNExtqzvNTKgd4+dpWKkA4PuhYqB2B7kkLaDhhptf0YuMQhyDbhxh1oO12/FVpsiWGdV6aQYvYzv7YVER5vxlMB4IQ6TmVJNBo6BJZWeDD2jHXsvx/KDY/6DqdnhkrpcIGBJ+RM+WjbJ4P8SDonfXd/GPK76Zv6s6okGzX1lgJC7JX0IM1bzEN3r4b9Uf3JSu4garyQZtvuocFYiiqidKaAGO504mS6z5j7Xt4R0/B/HtkhpEuJ/5SrrTJPp/yVTSFMA6THahDXIDt1hWk8mHYAAA2VGzYIKj2mE4gMudy2MvmwA4judYQk2RjUoA4Yqfa+DzzYW1UFhCVUd3WAntyeOboDjpdH5L/fOu/DIcauj2EoRtu37bXfSqOcP1YFXFpqFiADe/BnkJ3iuISsrI7zkk3cayDp5WddM9bANZtdZN2k7O7exmXbSvMUfn9BJQeV7TWuQbsAFJgG6DsjtBC4dXSZRxI4rKNtM4DKsbasgou9WsDoTzFHjSdsFpibAG/tjaJwCC0xAu+db++P/WzPaCzW2rZHbxS2j8aAAAbUahiqqVPKk7ZLDiBHFDISqhA+W4uv21BruSSSLtReNZIX5/EIH4Whsbm/WdK6DSAy4FGaaLJxRHf4V6V7FwFMySr2ZKGkAxh/kXVeTqY+zfl+XAQpyCwIy/wewku7dFOHc8g7o76MGuvhDoJ4mAejDh0JIZUN1mIa8FyMaRPMQLN7BrqyPIgcT9zginBc7YDhzyDujvowd0QTe28MMcGfMjUmVBJ9Aiklva/rEo2GESV0MHbLHB1hUf04cwz7yMAn5KNUl+CLIvkXfWuQ1v1kIW/ISD50bJJ49PjgCBaYInpx8EP62zoAFBNOoKWdNJ7Tmh3trK+TX92Y5kLsLjxfKJGInyLGDIi0GVDdZiGvBHjs3Pcrg1/njZ8W/IigObH8DED5J9sS5n8O/MBj0PocIr9/ve32tmqZ4WEqJfGlLMDqH484lYuhMAUWZJ/vzsxwLgjDQ4UKQTCHZY23hcOtllxUsZVq40QhY9nzLOSGG4EI3EJNNySX9ktF/hQ0G47DmAMKYVVBxK4XmPPZkjQP/0chgDsDAqyeeaDSGtFjUxQjKSnzIIgwKI/qoDCFyG3x/2KnU0gk7NaFEBbAEDEWBqdFM+Bub5mx7Hxy2W5eGA4w1oNIt9G3SObcTX5J8hxRccmahDHEXR23c44FNDR30EaHZkUHcoqheyGIFEsAo9tzE+E4+CHxzo0QZ5Nh72t8LUXsTF+F/7FsxhC0dnqLIYIrM3FoFZfUxHwbU8LZSZrwIw8AU8UicLbSER0OzeO52baWberyP6QRkBES4S7x+/ZxSJYVJhEY82H0zByUDqeABlj1Eny0Mi9L8tLNCy8hI1l96JQKj6beaALwyhYigAnu8nZQQihZAAAmKe573eANx+nlpLsyd72YNdwAh1EAITVdB7PWXEyOLlRgcwAYm/DtK14ipIxnNC11+aDgCytXHIoi/K581YFNOqzneRRD0Ps06HHWPFet3DxcVOrdQivBoRMlfzv/rZdzN3P/Bg7ips3c2KGugT3QstRihNYDsNecW6N5MMJbB2iemH3KHwGZRjOcafG9ZQ8xqk9k04fnN68gV+KW9Ky1olSct8uxf03b0AWDkjdilARqSIDqrfihqKU3rjCWwdonph9yh1AcNeZKvYndeI3vcadksU/mbyxH2l1dYAqOcNejOND/lyWspFo9BpvyIa6NavD4WUcRyFSZnNhSpR/1Fmbyz/sGAb2/kKqKm+P7eh0voSGEXmgYbwl0vaQGMAK0+d0eNAZM1Tqxu9NBe4GR6eyk35ENdGtXh8MYarfDeftSxYPtCL2qRyHPjRTa5UbJBXxjV7TBEeEhmvbmneGB2W33ah3VZaZg0YWDO1Bmbw1z/2Fiu1n7o3+qmDU5q9x9pGqy8R0jXNNG8q3YTRd4Gr2mCI8JCgKHnueViaRiYK+VnSG/Ihrobbkc2Wwwkt+U2zCA6q34w5HN/tYCV6nY5N8ld2z0UTRqhdMYgpYvbF4pIf5nqgfvQaNTQkeNAZM1TsWxuaiq0+Ned14jde03lAiXDB3FfO4T16ZEPFJD/hPP2pYsH2jgwSKjT545ykkCEM7t4w39Qi2W80DDeEul7SAvFE0cHYKSms0xKQUfgVNt7OkdZaxAvl2L+mPthTIPNeY56lb6gZt/uCjjmTt+JlmY7p/tylCPHOzPcL3rYCEeNAZM1Tq4PDWzPg2lGsxWVhyNtOj8/dslPZCrVOssCFAvdov65tISh/+Oyjw1sl9XtMER4SFAUPPc8rE0kJg3eth7WG84owsGdoLj0UlsSfbohcwgOqt+KGopTeuMJbB2iemH3KHUBw15kq9id14je9xp2SxT+ZvLEfaXV1gCo5w1yNL9y/eiHikh/SGWxpATCDz1+dwnhVnLMxX+GopTeuMI7G2Oe7Rf1zaQlD/8di0jiOQqTM+0M0fLYrszeWW8dRBdDOvWlzXmc2LvN5VyAmEHnr87hPHuWqHvatKW/9IlAyWOZO34mWZjun+3KUI8c7M9wvetfwNgpKazTEouwtBJHr/0Xtoeewmi2dhc7jNeXbj889lLVkwEvsGAb2/kKqKm20LQkv0gx3EUushID0qHnueViaRaZGt2R0qc19RiqSAJ7Gj0vmi7CXTeTLG31AI+GDk+oGbf8n5ykkCEM7s5ryN47uSAabGmvLv49W/FDeEul7SA9Kh57nlYmkZMTRnS0Zqzbf3Ojqjha3WYDL/hwQaxfqjU3mgYailN64wj4omjjEFzVg1rwFUVNnkQHVXBccU0Oz9zfyE0+d0eNAZM1Tq0QNVwNHKrT5tGbCwZ2oOCDWFPRCkOfVOssCFAn/TsLS+wYBvb+QqoqbQVHnPZKi5Quh0a5oYr4b2xrVF71tZaZg0YWDO1B2QSEGQ9HncHa+Sn7tkI0w5XFy7icQIcqVtPaZbJmsfmbyAMc/B9kuBp4mD5laU6rr2grP+GpvJ6yVd7HMIjnaSR/9PsN9dhEBG9JlEWy3mT0ZqES3hGwEtGjexdFTydSfeIgKPP2CUUJDCLzJ6NOyWKfzN5Yj7S6usAVHOGvRnGh/y44+y1sExFRxz6ZwRBji2kjeyySRxJuUZ65aPQY1SOQ58aKbXKjPhof8ua44podn7m/kJp87o8aAyZqnVogargaOVWnzaM2FgztQcEGsPjx/iI5U5q9x9oRe1SOQ58aKbXKjqB2YK+MavaYIjwkGepEnHS8fxo/YWgkj1/6L20PPYTRbOwudxmvLtx+eeylqyYCX2DAN7fyFVFTaYI1h8y08vBxokjc8dRBdDOvW2stUkVA6/9F7advQBYOSN2KUBGpIgOqt+KGopTeuMJbB2iemH3KHUBw15kq9id14je9xp2SxT+ZvLEfaXV1gCo5w1tVItlvMQ5zaby0YNpRrMVq8PhZRxHIVJmc2FKlH/UWZvLP+wYBvb+QqoqbPIgOquC44podn7m/kJp87o8aAyZqnWQY0uu++0Af7byAMeRvBoNpRrMVq8PhjDVb4bz9qWLB9oRe1SOQ58aKbXKjZIK+MavaYIjwkGepEnHS8fxo/YWgkj1/6L20PPYTRRAl0Kq+DwbWdYp3n7UsWD7Qp4iFjnZs2KNPuIaUopW+OEC6eteWRLQ57Vi59M+UC8Ql3Wk15IRq3+bHmQH5cyotQOqk/LV4oIRQ1kwXWOPSjkPIcpKk3L850htNpIHN0UWoQku4JC3fPKdwS8BvsmE1juzaETkcdVyOCZVXAAAAFnj9yT418AA+p6wpUma+5tm5OuGzEANLHD7vHy41xgFqd+YYDA9sZeogRr/8Rj+oo4Z2ZAyj4VDAZw6AtkTDU8O4TZ4dYFnjwhDoSQEUAAAVilkA5FxGWXbbClcHfmMpMwg1mqIHFFv+tAX63HVqtjeqyps6OoCbqpMKEUBE68Oihkfu7fLK/EOACYKQrPIigHpc1erO0xw2DQuRwBZmNwW6Hz0YAACxTAsSQk9tQYvMA6rlj3jYhpiggsjqSvk4Aivelt1JuIuSnRwYjgbpL0kTmEP7Ctf7ACFR1+K2KWfTQ+Ejizr2rkRQZGnePtOrFFKp8HaYuztJeoqNCkjc5FFUTEPexCH0zni8sXaHwo9VsdMxuU6XoIj5BHTEaZ5n2NoymFcekYHaIZKfvdshzn1TapX7hTlE44kYLO7bAV4OcYO9NnaZ37Rbo8TkRSoW46YNt+VC81YQPv4V3hiSskVFvz4JsXsE0ZCvR9cK4NAKtMsZSLhy53OZIpEC2beDenDrwp85tWOiR8P/JRykpvKFc4fuc8Vsv21eBbeDLEp5bVM5OAo0pVg5ktpJkxP5hWsUpAy4FhNatt4SOe/w7cmKjIgeUoUORxg6nsaeKpMCbb1guIsQPuSqWkx/MOIFWmWMpqPh+5pZB9HU9KPMvfqrQ5d71eaKTrtgN1vKbc/C04SdQFiQbLO+7GPXLijWx11x+/HCD9nZpEApUOuF3yomTWeEcr887rvMpNlNZsjrhd78Mw0mAwXp6iKmEsGPpQIpa4UxMtqq1MQ+anM8CYwtzJFjYr00oK02g1vFFMQtZKWviqDeyfZ3As8wfQGS/ADw4W3vuORfDgnKILi5j2h9gYw0TFNJeoBxsKCAQ6pe8AVpsAV8n3Obk2gfQmzCr1Yxmq1LL2u9QO0R2oIBXmsmabHZsctqBh4D6Myj2DCKcKG5rTUzP553XaXLRvqbmIpakW4XxHET4CGMIdJ0u13beOBM7giK5hcVrYGX4dx9PHeSCbR3ph0cnylDY1G2fuUjdpX72yTE8rMrHGs0pNl3eLWDJDp2I5JtGAMVUI11AutBUISZmfzCtYpSBlwLCZz82IJqyCcM9CWOBztPgCv693HoMgCT+4NJVX29T6abl7QWFqFy/9jDQ7gpuB0XOz+ovPvqeO44wgpViQDpcIyNdkAawTaO9MOjk+Uoa/Apc0a3MIOrEtzt1Uxk95NO7Vu+sD5++vwiBZgycrScwINzX0NVeqbrgHNdVQr20yCkijyuNGWpo2Q+DoM+a3WEe6ImY95Q283wVJKVhwK+MB7ct0+RlowZ5wi/D+LFEdjeRYdaEGgb65l2QWwah8cy3K/0AQSjg68mrEu3trdRuONZOFslsBMvUmrpOZkHDLkcsWzLNbdMJ6wBpURYk6xa5+Weoo94qLTGKnV+LQbfeMYuTTwpP5NboOryPbRmOOfIKKW877I8pADuLLLPQpAYjt7RWVVvgAjCrJHvuPXs0blnNqT2tSyXEDvYw4d37ggaNw8DhKpXITy1lAAuhDit1SuDBQU7yUabJPEXjIi8m3sj6P4mY49Z06ANSySpAE3nNCTWAARhXKSe/P2rZMAPfPKS5AQkUYEtS07X78Zs/lzY87UrkDUlyktNKARMHDTd5sOVCaub8Whbu4+hYtDeKVl0dsr9ISq0+0MRQ1vtyUAvL6GfEcHAiV0KoOkUVbhOtyHyA7diBWY5p+lS4sql9ll9ffuFGs3c76zsA5LuQNAtdjqkcn4oGgRB6AjbJrWYUrEgHTSE06oF5wki5j5WJov/YSxBkOW86WcqPIacbu0KPIFYPkDHgdz0MS5TtFhEsnxkKpjMx7zfx8PIsPnHvN+26cr+uQ4ij76P0DaPEMtSeKCRI/xJqLbcBF46F4XbgmytG+/Swi2zXeOdLscBD39tEM36TJVEYaBZoMEYAPwaRjKcHdRoAQRhDpOhAAclk9oX7vNenfUwAEY+2/ORQ3BlZ2QfA9YxgQ6wsLwK884Rou73q806HVaKsFv+9RPfjhDWCkc/J64G1tzCDqxLc81SrFE5TtnF/RosMmPCw6hEa4XTLE4M44F/pvlHMeEhpoLQ6hEa4XaIZTKaL9NRp4ySi2Co38kZ2KXE3u/LMi+XP6WdHNPfpWtstojFvK+F4dx9PHefRK/e/26O2gm1y7KKsnQLWWaZwwbDnnhTJj0KD7Uw7tTUv+R7clceI95v4+djlVcG1zfUpluKZ6EpAVME8Vg4o/HliFsnzSL3q3NkO13+uErvhTql6t7/yOMHTSEy2mrH1M1ztzNfa/lD5BZbkoH4cqBjR55bk507dIenZkE0zO4oq32vBq035XE/o5xF4zh9ovPvsr3BTb/jhD9wuadcJtludSAnfvyb35toAlac62HcH2o7Yj1Wm3Krh72UTkwxJ/k6SqhEbwm1GTACTFfmV7vGh5fwuehiXNodSB7OcwP8csaR83blx48L3c5oCOajH5ig5PrAyMEu334O8IwZkisoVtAP9dBYws9ZM02OzY5bUCpIvM6NMHvmdFaN732WY4VnIo5fW1n7AxuivKBWOo9gQ5z9gYKKkjBoirhvekh5R9AWAB+0GkrylCiQa1Sr9eYdy2jbAxSldoV+Q2mxDKE98EI5bUC5hAfvgjUlHpl48BGQUVTnaKagJBnET9caqWbyzgvNwinW9RWEaqWbyzi8R+r+q7hePubY7CCKx4v+V1N/mPlYl+IGKYgni3cHPWDuPp47z6JX74c/Jvfm2gCVpzq8Kxo7Lzho0sToOLWd1wf3IWnT6IiQPyfG5DYTGP3ao6x15dCMjkv+R7cld5ObsLLVSlMlHPCIdMaEzsWG7W+fQz4j1P6gVJXp5ShQ5v3+uErvhTlIQGVmiOZT1zB/1TvO0ahPAVT0PUygyc1L4+F3Qw2t5XKWg6ZxzXRcc6kWMVcpfAu4mTkPxJduPW52DyUsWj+8ymygdfvMfKxTJPuEUloj/AuQr5pj0VlXOJS2QfR1PSjzL36q1QoZ13dH+d+XCuCZhvpQwmHcauhRkEtM7Y3XBztMwUbfF+o5y/EQDOqFyJ1jhECzErejY1c8Ift6IkpkS3L8abIPgevnnCNNeEFPWl2Me4ffjhDWCkc/J65S5f+N6X+YDBxfiVj4xiagmxnLD6UaagJBnEaRAPEBcvq5OuF00Zt07ONRZrex8pZvG4jNnBrWfi9OH0bri3O1zALC8Cvsg+B6+ecI3CK9+YV+SgL80JV68w7ltG4Ifq9Gzn57IYluXPoqCt3pC0ndjOAEEYQ6Thip228AFCI1wupwAIx9t+cXrzrRoO+vYAHO/95MhBOa7I+j+Jm2cBVukQOw7WXpmNtiE06ofAINIFxhKjQH0JK+J7spQ8zTbw7pBacrNI4x3woTjWiu+J1x3KFOCBiKglxyhgGgYobroTgOqqhEBT8OKrDTwpsWfRJ/r9qgJqSpi019GX+K7+Ih6y3uB78vprpfILn2u4G/tWShuj0krS9UCNQxgw/Xkv+LGgHyxOhFqH5BPH2JgMPMqXEhWBUf8HBJcBxBZAk5FNsnpczQjcYE+VgdbAZ7mLuJ56BL6GCgp3krAD/ZOL+rkvq3mUFmcE4OArFDsbpvSmHAVbpEKF1qtDvvaJQlnH33K9eQWtMAlRjeuiEakDXKZQrlI4w3B0sdcrWy/j52OjOHC77j4iuz9hPo+CTUwFbzrQ3sotdW+n7a3HzYH5aKYT+tfOWkWD20wGQvxtYjWnrMhKNuWjOI6eI59boWKo7WP4EY/7BTEK4M17Ix1hpf1zOZ0Pn8EJDaeIHAkMf/y5SY5/G1bkH0BxyBTCKV0EWOeB38M8+Yre6u3zciPaJYGqqlWK8XL5OgI28/79CnQEFv730FSR1XLTLEwVuFbIYbm6XkyTfND8wlG+GQJxjAgqI2aMhHuiFnTyoBje54GfugyYIFwm8pxK/PIASctI2xLpMFm1Yi2yPwOuV4qDTODrjvbOokGRULLpKXQpPZDhIrZM2gDcI/otg5x0haQih3CT5P8WBroyshMfcwNvhM9tooFDrVo10Ajnhjm9HGX6U5WdAG+04IHk5XNNXqV7zcwDnEHNCcEUW+7XVjmD/s99knbuo7m0pY49UqDreT2dQFEPgOKGe5VrSXRQjUORIohvqAU+uO77X6uWVMYtNty8ZVyuR2Yui1+kv+exKX1NmR3Odpwk6rU1IAe6te53OTlOFKLy07Irozow2b+Jpy/kQU/B+EQN4if8XZZdmAvvZKk+0YOg+VlO3eZNKZklra9rGBH4XwWM/zXpYWFiy3U9wBg5+y5134IgFKMKh7EdXQfIVwA8Y2IAB9F9FHf+3Qp+2MoDw/vdTKXjMcj+NbALLdrDV8ead17wzvOkvh1MHBdAiET4AYbZE7Zt1j3m33ClZPuQf6FzJXEq7FULIcqMSuJYl6Wqx6QfR1PSjzL36r7w8muvh1bi4/PNoGyP56qG2eOeKWuFMMfjPnVdQShwQgABOcABUgBTHKNBO3AAxEgyRodcFYV4exzfwZ6hFxv4r3md+O5z6KaqYp+6jfR8xkOZ4gRLRSDwXR2y48QTZWjffpY2gk2yDbhX79VaHyaD3purEtzgESOgH4OgJbxEY4SDigAgAzRfVAAEZf0+/bDUbY2xjeXk59mexrxvUnvq82WiH1aepMjvJTwnk+BH0ddz4DbzdCMT+jq804z0DQLXYzBM5oWMFjMzpmZ9wAAMrzQWIHaLCImheYpDaE1+G2N7VAWcXNrntP4AW3JXJwkFyBx1O0yzj59x8AmI1+95RFT3+5mWQs1mluRJ0VCaub8Whbu4+hYtDeKVl0dsr9ISDecK26dqGhXMXGRONS+4E0MqA+gSci5jS2fkQ2Df5vLq5LLtNyDzM1KeHaWAhwbu89W18R6rivaZbaoe+ubNzkQfSGzFob27Plt7gz7Up3at8jjza0f535cK4Jiv+TZuyBXeIAyIFXknXXFNTRj3vAaD5ubihTXlD4VfevAFgLV52pHRTVTFP3Ub6Pkw+7u+z/XAcTaBilxN7vyzIvlzwWDqWGyv2AiktvmIP1ndqrLtPspUAAYIryhPEHRMYU08WTPwq5bOZUCV1tZ+wMqxGqkHFzQhDPLZzVoWGbLf+V0y1BA9n12U5UMEa/7hNYdNDfShhMNksCdMTMdXsg+B6+ecI3fsIcG8ZoS7hIAADcGU63/vJgmyIHwjQ++M3/I7xe+EstnMrveFasehYAOgIW4VnHtXcWME9L9VVOTKnqDBjfdf9Mwbqjvjl75MOqyVVI71b7CcC6EOKNU2Yalw0/gwaYiFTTjd2gvq83K13NfQ1V6puvhgD36UOv7Qq1YphH0dC8xSG0JslspRhUOHZZ8gFlnZ6y3uCPRFAn3DTGBrg8NXJhAqE1c34sxbimehKQyXYAbt/5gPNbmD/qm7KKLd3HxgI/3h/CVHRLJKAPySpUuHhVZwPo8TlNNXKPZAz74+qbpdGgXo+IJhnfvVwYJ9VEFVBOym4hh14wT1ZKTNny29wZ7mK871lWGFD0c2UW8mnXj7BTSyAosgVg2fsc6Z4EBTXk/tKnfM80Fh6B8zLQJG0sSHRTVTFPw87RapFqaRVsIqfeqIal/D92vi/fj3o6ncwx7hP8QWMZD9upEO3bpUCtzxv1GiP8BbBhnNBB1sdivKE8QdH2JM7uO4AKb27Z5G7dY835AQYa7+5iLL4PpZwhpW6GnOmLAwoy8K+cKtzCKCr2U14FMQwmG5nZC3cn/6f34M7owbc0kTryVOFJS3TjJ02Q/mVyOYw8d8L5DkzQALWs/YIElUNqxwARj7bga7TGLA/hB23cyLlj5rLibiKVXN07GCel+t9Z2tJqjKjBG0AO0c2z7kMxoScxfa2BSBMoV7KsMKDfaiKw4C+oAAGVaBrGH9Kl5kM/wkK5SS5kdzmrrC/hQym7SdnOl/CdBy7HBJ9+Qb6aa5xYPFvpN3i/MTa/azPKeBFM2pvtibQho04xpL1a3RD0FDMym3WOgBj421mco2kD6BJyTDZo/BI4QTBZWayoju5XFUi30S6PuaUouaZ4/ToNtP6BP7LFqfbMTaPXd1kbVNx5oAp9QNiIZW/6PzLixeDt43L3Hbme+YZIqYYbPJgiuMRrd1gswzNAwQBkdznacJOq1PDv0SQyJ2x/EK9WUPjqFrW5ZT33/nidYyi5Ssj2z+2w2AzOJcPK9hfy0XE/sJ9WYviQ27V8RIfqatFo5oLfZhX9BZ0acxGt1Oi8XZ6ipHNTa10pAexArKaCaQ67/g2v8tlaMR7MxjTrBERwVx8Ez22igUOtWjQS7Bhjm9HGSStdGQd/nk648tbDnrFiL1CGYk/77CC34E6WG9OqmBwqXRlBXP/QZCg/J+FyImJG+u7ldkOKO8EKM3xyTSYsI802qfyO6Px1jHX+pD5L3ebqf/MQLrmdRY71BusVhzVLZO/QdidOxQDrpsUdfaw61RxQYcGsHvMkc0587amiELC+dcDA44zrrIzWFXkRjN2jO/m9psG0/594cQgP7WcLCekYzSHRbGTmBTrMQs/XKFbAd5N6jhM4aOczPT1Z+8KFn+hNxsSd/fehavfcMs6F0j22v5cTkiuO8OXK/6pdgXg7KjS2g33AuqzD88jhSORqZyqoE+kNyY6H/1ze5nNwj4G0gwsj2k35GM2guXtPGLPlQpWQ0T5geAbbwHc5UQwxEdxbMegOwqjkcZtOOxTkUdw2dyUStgdyPjlAhVHHTdXQqIcn0fMDeSDA/15zumoOOl0h+q2P3BQkLZS+daDjyrRyg0mi7w7pDWXmVvc7CMK/52Za6tqU3CHQdJ7ADLvtjo1Ce05nzEopaDW/YvvWJGRti1KwBJS9wHfQ/l7BaDjMpZDKlXtUuMuQAMITGOJEP560J0J0W+RC55up5XIWxEokCDm/WdIqSlDD4dVDkKfxYEkMOeGy84cS7fAZPiAL9niBH0M48lldQFxiqGkBhL5gZFdQIEAncHA7VoB6piFzHFzd/fPpzfvLAN+PwTdCC5y0oiL2sVW3mTDgGpjcCqqTUt0bbwuJOQ6JrF1EaSlyXCeOrncxCByyKXNa4yJ+yK/2VM/NYqI0q0LmYkrzFaDyyGkqeZonz0VTWPOy8Iq0n6+eAV/JpkdbIJ7MvTZs2xu/FYlQf8AknHsMuQ4dqPKHy3Z6kqcce59YIQ04Q6o/qhn9IJmqtWz+9i46oSz05FKJA/b2ezNphyQCBwFBh3kU7jrIH8alPZ2AjoSPp+a3fmJA3oyI2z/rZHFu/tXfeK2N3tPINXjbg8Xrk3gC/Wwoss+VGrbDPEl/1M8aAgmPRKER2g74+m2FtVBYSADSQzR5EgduXWsxYWkztDjUEv5G0A3eEmyqreovz4UB/ArSHp4PlgZZo5lbYgRlJ9sf4pP+zHLi0hsHKUonTukorpwCfkoCQopuEHM1ReNlmcnHesScz+Me9Hd3U5FBMFmQIVjihDf4V7a6pPODaReZhTtci9ixkDSYdAxH7pld9einp0VInsYjpX1zeh51uw1Cozsr1azvfbuBItiMG6EpSZB9KTjCSZIZtu5xwKTnEWL333IFM3Ra/SX/D4uW6qpu0nbeY3Ht4KtkWmroPQVU8e9vV5uSVW7jukVQ9AsvsJi5xBi7tZ1EYL7XFO3Ccj01oX9GpXeuM7T4wAzipFbbtxx8QNQrvMNgUvT7J6QjbIM9QYxm0w/ottfMC8sGuuiBgOTBMPrd6n8j4se6/VsOl/O3pKyRlTzNE+eiqbj9RDqo7b9l8NChqikJNhsvsFqcvL2dGS5PkA6RfO9K/0HIU8iermT6IzL0uYTA6o2+uJRXqWBtlqCkn+NrbIRNxcoi5ApEkg/+oBnANJ5fQxQ1VFHAfoGxJNtBeLFOaa6W18dQuN91sSkboW8V6IXqHFRncPiYonL/d9V01OkEx6JOzoBfrYUIC5qqSQSc16V9j9qAmg21lZfeMiYvZeboDay8iMYuDw/E3du53W1Ox1QftPIH5zF3lAYRYX6EBotDxCOrYhaOvlcezHLi2aN4iJ07pILPPfEaBlROV1HpzSQ6UuSuTRZUge5YxDP1ja7+px5tUt9gGy+1z3k4pUcx8q/TTYaG8uf5WNVwvn9qYS+OMM3SYGrIH1rUwpyFDklboxbcnrewdB20JIHnOCK5vijEEFAAKRlElkYiSxg/HThh4aS68Sss+BFdNw51L/sJzBLXZKJmAovHUolAsx0HfH02wtqoLBdLlM2Ddw6k/eYpdCCR3ssquiD/xPHqkvRXCSjmz+JqDFKQlUDj46X2Hq1ZVcZyTK0W+9LmjJHku7NavKUpaJRW5wVjiGCWuyG7Pm1fEoXk5Aq5v1nStZrf0sICj8RZL24L2AL1gQfClqSN8QV7MDGSHkZfaEbAwWUe4ST5ORE96g9gicCXKEj6u9aDtQexzuT/UkH5qUO/IdE1i6iNJS5Lg7E2fnH05CnkT1BW6bc8vKI+785gGttWJwcl7cHII1Kq6w46bxp5QKaRJlLIZAHhznPTNG3LbT4rA3noiut9860HHlDRHdabnGCY232rYUI9z/ORUxh2LjqhFJnYF04YOQoyazVRrFKtKX1XMFtNt+2YKFtVBZpZ8pEikRK8Q/PZ6S9uCgM3qfCUlSVU+CtRR7AvNJtvzICqnTScwf8Ug80MC1DdfsIXTznsVW3ysxuZbTenFuImxnJ+1ms32pFE/QdNmk8BTn/Tve1tC5zY2qW/a4AnR4X+WyWDxxh4jhduy66MrYex4FaYN2E9aaxqsCdYXpucsCwKVIHfasgCn1A2Ik8hFcxPrp60FR4Ac+rYjpyFV5gIuBW7ctDD+BKOHVaGxcdUIpM1nv6g21NbcEHtANlboh/EfCX8Fzfw2QCfNDNNULQ8FBSaQYgnVVAAK9PzLEni68PkO82QZlswXqF+nI3UbjjWThE9sDCpKQ0W+l4yOHd1F9rcR3gY9n7bO/GIlgavLUfjw6/6OBXLCC2lJ+S7hWSrRqe9eyR7yXJTjSQea/35OZXWU2yfn5AWknqvjGleNEp/HPxzq42Lehzao0Tm926cNjrBU6wCm6DcZQHAXWElYg5MjKDsOT98otHgAEVXmaJ4n/zTM/M004BIkVm75P2l/PxfqyOBoyI/naM/AABP7QA3vwZjKmwM7VHsYINkkZgBtRvhngjp++PUV9RP/2bvChCI6J22CI0XrA/YwC0MAHABehlyq0Xq21QuPYLMqWaK1hgq509XophOPAMRfBnVLxnsgUJLjiVAROBynWAFlqU9nYCOhJHPWu5/xpeUD8LGmFym2rTTQuGeezwkIAeNfuBsFsM0TJVX+QhbVzpstAFY4oTAPYDwHD2w5mACMJcXCGI5vdm3frWx9BkhAZoqIZnL9tbO3ZSwNqr20Vf7vmQzuZYu/b/uCK3ZYsZwrDeog87fS4zzgKmsFXvqH9SgAnEksIFgEkxBCqoNsGXKblwbPmXiCOYreXmQL4dx2SnvkAY4jiDek+7a3BNUFGhDY95SGFV7V0eLQdiUvoEiJ/BsbHhP+vbQsP9VCcHI2fJ+G4PdlmHB3wHEGbAx2yVz+bm763MS/7ZWhb3ZoGqOFZLv5jBzfz2tbKxxQ+TYcjGxH1Iwe+ysHPkhXGbTD+i218wPANt4DucuD46kecPWzxgkugESUMhY2cwtB/gEtdocYWdB2XftzrPdixGK3/88IZ4wbGzJKkW2/mRPm0lgTGHf0wOcgmrylKWhxaeSa+aLqFHkRHyXf7IED9epUghF5PEiEmoTcunSJZKJT11SgIe7Pd6f28gu5S0XbPHPTsnuKiph9tqgfhY0wuU2XhDAxhSd+e7QtOwkYVxBjVBCWY0squeYm9UJcs0D2n/jpROxeuZZcosAoFkxZcJHIAsq6leOeHbTenFrYbSnf5+V5b1H8I4I98rq0nImpKiyRDJiEDk7n9jS5oyNSiK8auSHp+phXVCq23c44FVDLC5Hs4EauKmGkBFUAKpMCN0EkPy84XKbLkH91/Cc6YvDDAFbZTyCTqAli+WKOOEeLX6S8xutblk2tpAsOQkSq6gx4UEiLH7bl3elu5nwAmQyOABQKsAAjyXFwhiOcHAuUwMzCU+NKV1q+5L8by7LymbLSXIYyXKaNlHGbTD+iSkT/9JYu/b/uCK3YjudQwsNC0779i1FTqTWAImbm/BtEbwkCfpWv6DJRkRtn/UgiLeSjwBSaSnIJazb5DomsXURpKXJivSa7Vpq1H40TY4GV5gS+AiBa/0i8jVaEFjQZwHOdv5x/eTZ4jjvO2IAEEWa4vQPhUj3b2DIJJWHtI6AALnTf5A55rWi3+hF2uOXrBTiP9H+GI5nVWW6MF0AE6UQAnRqGogLKEEl2mqNgAA0TMVV+aTasHky96mYheQmq6Dt+6knBJAXyBu/07v/tQlIp0z73fq0mf/pAfBERHK8LkMX0/dQT7W0FGSzfW8yWb6/beV4m8Dncf5cz0DZmCKA4ahAoL1f+YrKIDVcvQsBbeooO/T+mbc0clwKGGMrJcvuRKMXBjet6LAGFg9pPGieFcHY8cDf9HGjMFDQw3gh3T2ZldK++Z+Oa20KLADQUG+tFLABQP239gSKKMo8hhYPaTxoniXtDb6BuVvgUQQ/z7iPhuUcSwurpX4j0zbmjkuBSTbNNutlTHfDPY3dF9uEetuak49pCO70XbQGDT9umQePgKMWeBRxTk6JFHK6V+J7MxlZ94XYPShEbpotAJqJwHXNg6rtZafdWP5R13VavA/JDoCxxDzf0Vy09YP+1rwKpRE//2Fp5PGaXHcYdBF+Nf0KLADQUKGU52Pt+SKlwY3pLBj0WEyem1URiq5Lz6kL86g+4eyhHsy+6SQNMsaqP6BX+5kMBMu0jnBLXrUkKubu+bBWioMeiwmT02qiaH1IX51B9w+JWXaw0BlF5RxLC6ulfiPTNuaOS4FJNspoRPzDb+wKGT29gPUjKCmwvwIfUhfnUH3DHsWwCtkkB1+/MO6ezMrpX4nszGVn3hdgSAWo0ZJxcRYGDTb+wD7FroQsHtJ40TwrfDtlToahkMFMWcioP3icnRIo5XSvpod4dUUBntd0cTYI+W/2bm5SgbGunHD2Fg9pPGieGgYJ2gMGn7dMheBiRmdoF9vjO/EfvuGMRXLiYXGhry9Hs/JiOkEJBovqGNyQ+hOepaGKCQJWw+E9I6v1bWoHYQNY9ROe6a9TAY7xGVn3hdhuY/4w/U1ok6XjFSvu4SG+3c3PleB/F/aOXFnmRKZtAdyLEOsTEGdoF9vjO/EsxwJ6XTXNoTiAK/gxl2t50FQSkh5BFkVvKOu6rV4H5GCLJ1gv+1KmyvMGwBzj1/0GlPc+YWGekCKj5+rLettCiwA0FCcePBp9yJ8xtjXL6Aryjruq1eB+fltaG30DcrfAoYYvnJ0SKOV0r79cL8b51PGv2XdAsCQea5W03dNNJ0vFZ4prXmZWJ6kZQU2F+BD6kL86g+4e1E8+cO9YGQ9oDmpU6J5rbQosANBRluvMJMjmguUpcyo7VhIb7dzc+V4H8X9o5cWeZEpm0B3IsRKtdhaJ//sLTyeQnszGVn3hdg7Fda4AqwEL4gga5SlzIOM2em5XGHmXNbBzGGg6tHWBiTvgqNkGkyaaICgHyvOEGJa0jX9CiwA0FCcePBp9yHRmC2k7DNHUnHtIR3egP9JdoDBp+3TIXgZJREif/7C08nj+uRs+zMZWfeF2B17pE8z+aC5SlyYtLHKSI5R13VavA/i/tHLizzIlcecBPgGk9tGTQFAPleca4fLVdNfCBLjPfb3gB7G7ovsRNcAAF0WEyem1UTQ+pC/OoPuGPyZ149C+FhZIDqfEfh5k5wxiK5cTC40a/tbstmI4zhci4Mb4Isit5R13VavA/IwRZkDqx26YnpHV+jGLCSnWTnumvUvZlbEERNzey7oFg43wPhffUuNv7ATjEA9SMoKbC+8/LP31IX51B9w9pJFqA6nxH4eZOX2FZDGIrlxMLjQ19qUfZht/YCuuUcIMLB7SeNE8S9obfQNyt8Ct5uE/B+BoMh7QHNSp0TzW2hRYAaCjLdf294Aexu6L7F7TyxvlHXdVq8D+L+0cuLPMiUzaBWaeMNdlTWif/7C08nkJ7MxlZ94XYOxS4Rvyr1/rXo3dF8EWRW8o67qtXgfkYIsyB1Y7dMT0jq/RjFhJTrJz3TXqXsytiCIm5vZd0Cwcb4Hwvuluq7WWwfM9FhMnptVEX3sEgSth8J6R1R532SI2gOalTol13vMePCoQLtlN4uK9Wve9UMflfsW4+Pos2cQauYkA4nyvfNR39/k5mmp9Sp2Ea3xY1vGMVyLTiMKB672031MjvMW5YN8zsW+WjTrkdsV8V8sijF03qq3wdDzlnzg1lWEJzEU6KliuO9xN3r4tdyxQkgXFjy/Xqtjk0ApyCjLSlhDnX7AuEKNvXL64kEH/EL5rN7S+KBZIyrRtA7rvXCKJtrGy7p/LRunCvp2JQD3A/XT8mX4+Pv94VXk1lIn6PdTIn8CNIV95m/YvkuuY2zWgNu+cxGYzTYl33b2Pny38OBBv6T8YW4FnWzON6bGew/en93Vuk1k77dq3IFl135aBJXuq2uSYhmqtZpakbv1tQtmVlrhiP3lGyzqjr3D2P+qLz1l5GH0F0+PxiY5wujppmBjsqYPup1duhG2nCx6OcVSrpYu2IXYdz9lxjGd7ttd1AwmUdYsNra7n57+jh5ppqwK5+Y7YLbHLuLGaQKqhoC7PD0b/W95shaGP7xDHSRzFwHYMsUJe3K02Wx/SbIQQt1boU3PbuBVhYrg+eGvD4MwH2kDyunProJWReb4Thl3dh629Jme/xJYNT/37xc0qha3sp3QXeAUlC/mGolRmlEGx5N9Jfnq/0PaU+9LfXVJ3BqEj+NRaI/jDyqr2xoppuLUyZy9Hw43s+dkQhW7HjZ08qjWwGa0jFzqL53Vkwf65Y9QHPsc0Wglv9anZnoe6PAAky2hmLFUAUDr+RCnMqoQ/OWkwlhjpV50nVPO/21chsn6LCObN9Ll9fmNNbOWjws1UkrAp2FSnxWWOVikR3MJHYVAtb+bnMJO41iD7kqkz1aKWpmbONVAWp/Aq5f6lO3pHe1uWhlNlIdMgoLi2ro58Z8PzDyDvfq5d5/WVOEPmm0xl+Tb4IqtYnI9GxRg+FKy17tpc+usJlHtY7an6YfTDelcJD0dcwxkOMWC6TtJ93jpWcZJ09Iu8bKzHdPUXMf48cBm7gOPxyK7/Sr6n3vrbc1EQ/o7GSN60oEBp2n3CN95snCu6nLKmKWDk/0A6xt6JWe2LSLesrQlH0TJDhWrl/622jPzIDDBWGbfBG5r/4fkI0P9gR3sQMdS9y4/3rvlTGxfzHrC/4dyrR7rN+6jUGcAgiS1zU+50nTmPGAwcpPipt+HpphzcAM/BVO8y79dfCmSOsSAB7f3OZTXtK8l4P+PqNDs6iRGwpejbRLlti//xNj5X7X76lLR8wxyrd1jF6pI8D01jvWU+MQJALvAphuNAOLyufxtHCdMZwVT0zhkjDJNBULVVu5UtkPCQompf6VWFNyyL8BqPd89JxKaMmCP+xRzQtfvjHy9s0XC/VL5/El/7pz334yq87Tw7ifh0ACA9MW4jN1fj+sEIyBlZZ7mJ7NHCPE7yuu/PocxAbwJ79pGIxbeCQtOLQYOl8uI2SzKC3yF97XyWIA/HnMEUF/pcqbJnbWZIawLcQ5kIttqAMATQqd3n+nmyoXXI/N9JsmYLkUrsV1sOthRX/hK9XvfV6nzxsk+yQ0k4hB19vz9XM7co2Y1T1mtjQ3RsWdMXL2NF9sHDIOtKyg/Fi67tb202bWgJ/AQYhlTRLLGzNeok6QjoHaD86bZUuuv1lNsBgAAAAAAAAAAAAAAAAB3RZv1fQFULsBblkwdYYYrvLaLS4vi476kPRi8XCmmRPVtE7c4Qyrg5Z530aR7khO3p//++3spc2q83SQtbdxijzTuI9eLte+SYNeCZtH4Io63fvakJFzEekmysU3V+EDb1a5YoRf7XgD4o7Gtub7HPK3lnhNayBzT/OqB3cWYmCnPBBJgug0O29ZHxbg4XXjXoy0dmwj6ITx/+40iwIYudTmDu/gapctJtGzDQB8P985cxZ1sPO1T7Cs5Blf1wLroywYkp9WHdDpZBpS97y/vLOaLbJfiKNX4sIJJYK9qfQh1LSx2y7xEX91krKzaddP3lNTtFeDdisYn30iqFTn/Lh05CHCGPDZUGFx/e9a/JVZ9NEyzGlC/cgz13n8aKAo3dO7tnTSLSrFWuiADIUxEILrVmk9u/PQak8Cbv1J8Yv2lkh+iPW0uL6nKOkPNc+wrzbONgaq2brpos/3o2uN9KDzvmdmVyJHUtCxgl5ynOFZilDaYWb8Q8Y/YekkNJTt2pVg+2S3L2zxTZjwTu99kFqeOkg2y5m1WOtAyjPllD0Bz9jtZ+unXcbjFfBxyz2EikES9elBakM6esft57ec+a1X34kr1f3ADj3Tvdqd7KvGXzV3irJr92mEWkN1nO/XkhjziZmv5bnMu71KgUy38gGg01NWiSCaYPyCGpordoUKSVap62bLVcWR2YVHbgTuG4HBy+e1/yaLTlDj5Q9A3Et+QYXAwN5M7gRFeJdIfOcPxs1Yh45Xev1EP21oOTCf4am6rBdq6CbbLJdJFZqWa2lR/fMXSuDVuJEP99lwD57H81bwzQHY7yv+dJTXiPAnjENMuLVFWSLfaTBWhr78fYPD6z2XQe/u0pIow723cqsMFxih2j8eQqmnLa1bW/cqKWkmD+Adv3cxEGcsaMVBeBsYTDcpYDlTJoB5kP0ApCIA7m91EHEiMq+kXRda4aoEu/fxXyBv73QHXDYdZrxTj9y+hoU/vXAs8i2Pdo9C2caxavVBeD8iwTd0YgquKgjfgS/J/8kkcvJfDXqFAWA9adYSuz8cUcWcItHgS1gRpn3fxRXm9nmzS5Od4sXbnZkAFdK1Ita/XuQZgja7Gb9+rf7Uu1Vi398G1Mp0v6yMv2+hRKBDEkrTvLfndpL/kTg48aB1M60M6t/goSry7QQTIxS3TjDZLhk9CWmlspOcWNUyHM7qtTwvjJUW46ZG4I9kUTJYJPvbYK+AYb49bUMChfGnX4pfmufW0J7L61HBVy/ACRGPwDLeDP6cjDPe/7K1Xr+MsG4bRLlAjXQa71Jaa8GYqRncwey2wXaqjKujAQuqNHD53FA0HBHZcp5D1XuYCh9veFKez+B65G0cuKs+jJ9CDmGDbGHp1qLwqOHCkBl1eh9ujgBDpe/gxy3R5aAwGcCN//2UHz3X063D5u1MFo5yhev4gPcZid2opM+iXcy7VR/Hd5Yydg7y4yRhpn4MDY16OIm4k2zkR+/aZw3Ak/qQvC7eA2cz5K4DxyFC8PgJmJWd9prhhIKXaC4RPn2I8PLw+2bR1hyb6IO35ULK67BmPm9nVmlCnlW0TiWDegUCOtyBTaE3gIvK4ujHp2lczN5kdP9zlI7H6LF1r8uq7vqy2RKIH20MZXthlmbKEooy4Bo+vixGXZ+eMgz4snsvYacrxrgdPoA42v+G1Hj446V1cNs6A0C9Lm+kRyTuOeth6WnPT7OkVc1F3z/+QXmZpIhAW9aIa/1PX7Sq6/4vxnjn5jl2JNjMJtoVP7NcylvH+Nkf/mj2Oy47URE/Tl+Fc4S4+O5PWOHXuNUUtVv/DuTaTpK5Zo8jROy8UUGtJ0aFw1QJKx762rvtABIyiFP4l5woEOaLwCZ382azo9yu1MjAxn2uuswZpCRaHlztIlUKAVb+cRHRCGrr+8scHtXR99ebwdm2LBfi/L3wZmb75PvW+bcFPyh0zPu+zty3fH6lk+etb2e5rTp/j+Zr63WXLNT435lUV+z6nvWzN6zKPAW6u2IlIU/dX299PIntWEs8VSNcb9rqilkOml59AV3mTGh2FiCBnvmOroDQ7xrkS0WUvXr9SpyVzl8eZ3VZLZJOR/7TTeVo9wRybames3KMkUBTL8hX2ViDf/olQXoUg6PSMAvQM8XJfqPme+674xivtSEb86GloeA/kE2NKfGilBaOvFyZcJ6AwVgrnaFpf+u2G22am78tzwf118ZeUhbqKXV/Ne8RaRJhkgHYZD+BIm8anBELRo8R/KEZTf8Nj+J3cyNsamZypV58fjNUIOKvoY5FVEGiXZkkAiH3G9G8fwYbT/dCxUmFeyh2fMg6wRx3uhRp2gHcB931fwk+zmP91pukpjVXKmQtV9ms5Jh+kIs090LH5QGTEym2iWNleGQjHylK32jrKO2R/yHZGL3GMKvqtQU/0yl5h7eRF7bckJiVDIQ2oTmtc24R1xdgZWXh/v1nYg1s7/rxa7ycWm2rqsKo07IFdjgJhk+S/XL3VB4JNn9LVfV1uOZr720mebwzFmMBsTMv8Pu9Tcs72d7ffufddLPX+wQsHXRlmUb5fwQ9q+PM7Gx+LuVdC49zWk+Iz12dey1QzkJ6H//XtxUXITLtr/mNMm1ixfjTxJl5QVFwWWTM+Hi2Ae7WbEwBVprDsqML9pjS2G1bUyUtptbzK2CmRQ7y+ouGpQ+U23HofIZGlrpr07fA626MnoGHWautc4cfRVfKlPCPTFPPe6CAcOn/83SC+8nOmUaFui1T75rL9rv0LN3Rk3/mu8o+12bOD9qk3S5SsKwGvtniOdomhmJiSeKFbl75HVxo7nqP3Z8uWRLbKx/BFBZsJ0/YmX58GNU6MvJ0bMNRG+AAklkqdXjSbJggpJ5JcAONlmQrLpRW95oJuCYjLtjTjTZHVKezZziasabtgxCgKZsT80+nOhq7cNYJcsdsTpE3XaM9/4CK1fXsXbJdFp6X433qClZC3XD5mjN19ETJjOZRbChm/j/gxRNpbq0bkdfH2Cu59rwy3svd9KLL9pAn2cDhgh4NVf38Dji8KbJKSCSb19naS5symHfPH225kz/1uEFAf/eB1TuH2YdWhelQRn4NStlql589tq/B0sJhdGsqEo79+OK8u+SLX+tG3DIt9zxVKBaWn80GHRV4EaTHYOxIu9mbBbG/BR/xgSvyWUiBVdB4/gGn6x54/VCUsjF7STlNTXKbU4CmCK3liU++v+9WJQCXQMLTd1cqKttoV10WKQBKQVPIj+AAAAAAAAAAAAAAAAAAAAAAJbQ5ytK4WwZ9PG/MFdNeQKMJnuf4RZz/NPRTwlREFj6vOxwzeLOYJVLGAW2ag8aw6oZo8YNqTKCA9PbOqx+D1GG+aB9Ka2bjbnPpR7k7SjSM+9r/qz1xujZQLUfqFOQ7+kHsPhlhd4FrynJzXVVb8hYyHseZlA44qKHcRQJOJWpGj85qjfzr1PiKcXONeBlirVME24TgZNd+xqi5UkSUfpgz/GHVBLUw5nf9TtElq+1vpH+JuB1t5H7QccZxPnvNjPe/Wka6Dm8LBYYe30hQ+jk/ccxluIsJK682uVY+almrH5exuJpPaFfy02o9ZnVypopyFmaJHdnHXv5U0MR/dJPmXEy65Cl9c3iSjh7H61MeZfsG9qNel6wdQJjpCdSDeLGpehKyDs2yvhpRRyHooPqR5MAxI/2btlv4imA7JcU0L6GypsscuEJ2LcLtpNt4kQmO3MbOp67r9jfDVOWHE9MSjV3PcJ5i6ypFu8bvu5xvB1OmJbwc7+8zlLFi8SpAo3O0vWqtFqUXCUayzoefSYC6FPt8UcMuz3We6m/W57Ub+pTyScEFgwLpQLa4dY8WLQU31e8yl38DzvdHJ9VfVLs5fugN4Z/tT4OmNEYLcUvzUwpgLbc3WdQJ4YrvH2ZBcLmhvOUruzocTbZQPTJUjawz5HffR5yxP+7c9gHUIr44CA0oKXqDjfowZDKF1H4IfKRJdn4nrtJ93iL5YLQxEIvihQGBCUnPmHmkc+e/5R2HywrfdBr150kXIOuDj7jc9Ajfs9tPrO9WDdhaA7+E9R24BZlzm1sa06hG46//J6xUVyBsK2od+kxf3G6rF80PvaKjrwQlQuL00NAXpt3QMTmyZT4y8RM4jlGC7GE3Jj1H2xtRzSj+lkdQWMZAAAAAAAAAANHSq3ORol19wv+qgDJep2n5fY8PNDh4xVbj7uEn/17sZr98ShASGQBITanJA3caf/zqCF9/7tQgo77eEd79URJ/35GQWMSA9NOJ7n/+AR8t6LapMx7EXuNsbRu3z+L1n0PSaSGB/X9dqA/ZLNqoYCue/2i1dC1MIor0cRZnJrw6FIo3oui8TPOA+KfEjIrDf9aSP3DBonSxC0FsejQIB1xkv+8qoKZDX6GLD8vY4huBj0xOMsqtSaf44QQAm607hcqhXfeT7YDwfPhUzeVnHsHl+18ZC4Y6uKVWOw3kluTg6dht17nmGaaq9wOFqzQ7zTFLI5les6t3+WC05q4p6i3fVk9L2x5XyHL8U8V5o4V+YoaT/dxE3FvlVrSdkhwvNwLJcdsufrKkxmtsCvZ29pjae6f7r4G2fefbmNR/lk8MbRWKjZK5/4zvMseG5GWhe2wjo1+fIoM+WAME9IXwWleXqgANbRIECETzgbttr4yUkQXdG1rnN57R/xfPRFYz0GVFEPNht1D1L0prqpiXEkLIHwvN5sCAo+jRbysl6Z60tgepzrLx6AmLp9/ap16+TxIUOGtewbooroiT6kO2Lr2NGxZyHRJIS28x/lUdildp8aqvZXOWIeQ/qNOHTtV+9v4kZ4ah27wI94XMn3YCLRm/E10cmoHNEmGTxIPPYBHuk5zs00mxAIMKAysBL+B8h7I6HHuC8S/i5IAutUEwM9jLfO9poUhvRE5rg3IYNt7y0SYpq1n0SzKi9wEnj+DMr4J258F/seXqLf7EA74JdRW+kme66NnpxnwfchIs/yXLj+KEFo562Fnox9X8nT93l+1zlSndxRDAtW6yf6/lBk7Vl27p9Jq7SCwX1e5h7LDR64+mOCoRAJe6McL7sdH53iOmQLzP/j8UtSk6NT/YmSUNuKKhOvvh7UAuNmxFQFuWXt5EKk+067/bz+f4fg0g1Bm3/P5CKd3aJl9nTP1+WTs8SVPnw99/97iaSdm3koBpg7I+Lgnh9ku39taMmvNmCOQmTsI1aAJiokHCEMG/m2rv0YJCCo5Xv+NWy4FfTrHg4EqIgVfff22Nz1n5ZpKQmnKXHfNOICLE25QHN6pnR6yvWvKjf+AOtwN2uzBM1kmlKOmoTGYBMuvaymTPpcfYqsAFtBgozsADd2uVo2fQZyYdBBJ0k6lM8LaNud9PZp+/vNLvo9m8s9cHqR8OQ+W1nAtJTuBJjGp4LPmkzLpiOvZHvB64n831/GZwZwzpfxs9cAnaebBz5IDKvYAZs/HSmx+uBama+Jrr4yP1Bl09TIfzdTylrn0Q8MPFI4PVCYJfw/TS6eBxNyeLmRyp92L4ucfGibxxDM1/kf1YOM5r3CzmfFFPZ9Hpb8Dz1EWkrSFuEoUts/3SeEI3Tl/+LAhamjfi2J7i4BzOXsh9j+ogQUwL1vIV9RHdO0fsr9oj1QEzJ9sJw3tyj53miiq1a7Z6mYlRabikIlqq6pw13P0fioSV+n4obWhI+AP568UqtS4pMiUszAc9kPaWPnqmFr8yZK3iunLWhFqdNthuutbYLjzVKmJDdbaNg2fpkPnqTtsz8NhIrg6hs5+sC3vbVgdiY/ae/0mKq+4liIpSUfJarvWjh7lJrc1PT1d0sUcLEiL1Dh5AfWxhpGQbwmqBzJPMPPCfknPivN0ICz38S3aVGaIdP1k7x4GHecjv+ZlaYygj0frodeT84B4e335IvpLnbd1TtBnSlqe5mcZOpxHyyj4BAmTJvBPMUR4lfCW/V3L4pe9j/Ct+f04kisKOKOoJf8k3NjiuGiEwJDwQYmLqIzj+tfXY2xeeM7LyjsxmiBtSwKDQmuYnGR6ovpDxJcGW91pnCYAAAAAAAAAAAAAAAAA==";
  const inactive = (s) => !!(s.blocked || s.retiredStructure || s.disabled);
  const furnaces = /* @__PURE__ */ new Map([
    ["electricBlastFurnace", ["LV", "白铜"]],
    ["mvBlastFurnace", ["MV", "白铜"]],
    ["mvKanthalBlastFurnace", ["MV", "坎塔尔"]],
    ["hvBlastFurnace", ["HV", "镍铬"]],
    ["hvKanthalBlastFurnace", ["HV", "坎塔尔"]]
  ]);
  function familyOf(s) {
    const type = s.out ?? "";
    const boiler = /^rcBoiler(LP|HP)(Solid|Liquid)([0-9]+)$/.exec(type);
    if (boiler) return {
      key: "boiler",
      title: "RC 锅炉",
      axes: ["压力", "燃料", "锅筒数量"],
      choices: [boiler[1] === "HP" ? "高压" : "低压", boiler[2] === "Liquid" ? "液体" : "固体", `${boiler[3]} 块`]
    };
    const furnace = furnaces.get(type);
    if (furnace) return { key: "industrialBlast", title: "工业高炉", axes: ["能源仓", "线圈"], choices: furnace };
    const farm = /^forestry_farm_(small|medium|large)$/.exec(type);
    if (farm) return {
      key: "farm",
      title: "多方块农场",
      axes: ["规模"],
      choices: [farm[1] === "small" ? "小型" : farm[1] === "medium" ? "中型" : "大型"]
    };
  }
  function variantText(row) {
    const f = familyOf(row);
    return [row.id, row.out, row.name, f?.title, ...f?.choices ?? [], inactive(row) ? "停用 退役" : ""].join(" ");
  }
  function groupStructures(rows2, matches) {
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows2) {
      const family = familyOf(row);
      const key = family?.key ?? `single:${row.id}`;
      let group = groups.get(key);
      if (!group) groups.set(key, group = { family, rows: [], hits: [] });
      group.rows.push(row);
      if (matches(row)) group.hits.push(row);
    }
    return [...groups.values()].filter((g) => g.hits.length);
  }
  function selectVariant(rows2, preferred) {
    let remaining = rows2;
    const axes = familyOf(rows2[0]).axes.map((label, i) => {
      const values = [...new Set(remaining.map((row) => familyOf(row).choices[i]))];
      const value = values.includes(preferred[i]) ? preferred[i] : values[0];
      remaining = remaining.filter((row) => familyOf(row).choices[i] === value);
      return { label, values, value };
    });
    return { axes, row: remaining[0] };
  }
  function mountOptions(host, rows2, initial, changed) {
    const fields = familyOf(initial).axes.map((name) => {
      const label = document.createElement("label");
      const field = document.createElement("select");
      label.append(name, field);
      host.append(label);
      return field;
    });
    const sync = (choices) => {
      const { axes, row } = selectVariant(rows2, choices);
      axes.forEach(({ values, value }, i) => {
        fields[i].replaceChildren(...values.map((v) => new Option(v, v)));
        fields[i].value = value;
      });
      return row;
    };
    sync(familyOf(initial).choices);
    for (const field of fields) field.onchange = () => changed(sync(fields.map((f) => f.value)));
  }
  const excluded = /* @__PURE__ */ new Set([
    "bucket",
    "clayBucket",
    "cellUniversalFluid",
    "smallBackpack",
    "mediumBackpack",
    "seedBag",
    "rocket",
    "endPortal"
  ]);
  function equipment(id, item) {
    return !excluded.has(id) && (item?.device || item?.container || item?.connector);
  }
  const multi = [
    "portal",
    "steamPurifier",
    "steamPresser",
    "distillationTower",
    "rcBoilerLPSolid36",
    "rcTank_aluminium_9x7",
    "gardenPortal",
    "forestry_farm_large",
    "steamSeparator",
    "largeChemicalReactor",
    "mvKanthalBlastFurnace",
    "cleanroom",
    "steamBlender",
    "largeSteamTurbine",
    "steamPump",
    "brickBlast",
    "steamGrinder",
    "vacuumFreezer",
    "hpSteamFuser",
    "smeltery",
    "oilCracker",
    "implosionCompressor",
    "hpSteamSquasher",
    "cokeOven",
    "collector",
    "steamOven"
  ];
  const single = [
    "lvArcFurnace",
    "lvRockBreaker",
    "lvElectrolyzer",
    "lvFermenter",
    "lvChemicalBath",
    "lvPolarizer",
    "lvFormingPress",
    "lvLaserEngraver",
    "lvCombustionGenerator",
    "lvCutter",
    "lvSifter",
    "lvThermalCentrifuge",
    "lvWiremill",
    "lvFluidSolidifier",
    "lvOven",
    "lvRecycler",
    "lvBrewery",
    "lvScanner",
    "transformerMVLV",
    "batteryBuffer4by4LV",
    "forestry_fermenter",
    "lvLathe",
    "fuseBox",
    "assembler",
    "lvFluidHeater",
    "lvBender",
    "lvGasTurbine",
    "lvElectromagneticSeparator",
    "lvFluidCanner",
    "lvFluidExtractor",
    "lvCanner",
    "lvExtruder",
    "lvMatterAmplifier",
    "lvUnpackager",
    "automationChestBufferLV",
    "automationItemDistributorLV",
    "toolStation",
    "partBuilder",
    "stencilTable",
    "forestry_beehouse",
    "forestry_carpenter",
    "forestry_fabricator",
    "solarBoiler",
    "cauldron",
    "bench",
    "furnace",
    "extractor",
    "lvMiner",
    "lvPrinter",
    "trashItem",
    "automationFilterLV",
    "chest",
    "oakDrawer4",
    "bronzeDrum",
    "wirelessChargerLV",
    "wirelessChargerMV",
    "wirelessChargerHV",
    "wirelessChargerEV",
    "wirelessChargerIV",
    "wirelessChargerLuV",
    "wirelessChargerZPM",
    "wirelessChargerUV",
    "wirelessChargerUHV",
    "hvMicrowaveTransmitter",
    "largeChest",
    "patternChest",
    "glassTank",
    "copperChest",
    "ironChest",
    "steelChest",
    "goldChest",
    "diamondChest",
    "crystalChest",
    "obsidianChest",
    "darkSteelChest",
    "dirtChest"
  ];
  const variants = {
    steamPurifier: ["hpSteamPurifier"],
    steamPresser: ["hpSteamPresser"],
    steamSeparator: ["hpSteamSeparator"],
    steamBlender: ["hpSteamBlender"],
    steamPump: ["hpSteamPump"],
    steamGrinder: ["hpSteamGrinder"],
    hpSteamFuser: ["steamFuser"],
    hpSteamSquasher: ["steamSquasher"],
    forestry_farm_large: ["forestry_farm_small", "forestry_farm_medium"],
    mvKanthalBlastFurnace: ["electricBlastFurnace", "mvBlastFurnace", "hvBlastFurnace", "hvKanthalBlastFurnace"],
    // The large turbine is only a portrait in this host, not a buildable structure.
    largeSteamTurbine: ["turbine", "mvSteamTurbine", "hvSteamTurbine"],
    transformerMVLV: ["transformerLVULV"],
    assembler: ["mvAssembler", "hvAssembler"],
    forestry_beehouse: ["forestry_apiary"],
    solarBoiler: ["hpSolarBoiler"],
    furnace: ["autoFurnace"],
    extractor: ["hpExtractor"],
    oakDrawer4: ["oakDrawer", "oakDrawer2"],
    bronzeDrum: ["steelDrum"]
  };
  function alternatives(id, catalog) {
    if (id.startsWith("lv")) return ["mv", "hv"].map((tier) => tier + id.slice(2));
    if (id.startsWith("automation")) return ["ULV", "MV", "HV"].map((tier) => id.slice(0, -2) + tier);
    if (id === "rcBoilerLPSolid36") return catalog.filter((k) => /^rcBoiler(LP|HP)(Solid|Liquid)\d+$/.test(k));
    if (id === "rcTank_aluminium_9x7") return catalog.filter((k) => /^rcTank_[a-z]+_\d+x\d+$/.test(k));
    if (id === "batteryBuffer4by4LV") return catalog.filter((k) => /^batteryBuffer\d+by\d+(ULV|LV|MV|HV)$/.test(k));
    return variants[id] ?? [];
  }
  function machineRoster(bridge) {
    const items = bridge.ITEMS ?? {};
    const structures = /* @__PURE__ */ new Map();
    for (const row of bridge.STRUCTURES ?? []) if (row.out) structures.set(row.out, row);
    const catalog = [.../* @__PURE__ */ new Set([...Object.keys(items), ...structures.keys()])];
    function entry(id, group) {
      const name = items[id]?.name || structures.get(id)?.name || id;
      const members = [.../* @__PURE__ */ new Set([id, ...alternatives(id, catalog)])].filter((key) => equipment(key, items[key]) || structures.has(key));
      const terms = [.../* @__PURE__ */ new Set([id, ...members])].map((key) => {
        const item = items[key], row = structures.get(key);
        return [
          key,
          item?.name,
          item?.searchAliases,
          item?.group,
          item?.machineType,
          item?.voltage,
          item?.tier,
          item?.container && "容器",
          item?.connector && "连接器",
          row && variantText(row)
        ].filter(Boolean).join(" ");
      }).join(" ");
      return { id, name, group, members, search: group + " " + terms };
    }
    return [...multi.map((id) => entry(id, "多方块")), ...single.map((id) => entry(id, "单方块"))];
  }
  function ownedMachineIds(bridge) {
    const owned = /* @__PURE__ */ new Set();
    const state = bridge.Game?.state;
    if (!state) return owned;
    const structures = new Set(bridge.STRUCTURES?.map((row) => row.out));
    const add = (id) => {
      if (id && (equipment(id, bridge.ITEMS?.[id]) || structures.has(id))) owned.add(id);
    };
    const collect = (inventory) => {
      if (!inventory || typeof inventory !== "object") return;
      for (const [id, n] of Object.entries(inventory)) {
        if (Number.isSafeInteger(n) && n > 0) add(id);
      }
    };
    collect(state.inventory);
    for (const device of state.devices ?? []) add(device.type);
    for (const container of state.containers ?? []) {
      add(container.type);
      collect(container.inventory);
    }
    return owned;
  }
  const ATLAS_UV = {
    hash: "136e728283",
    size: 512,
    tileSize: 16,
    cols: 32,
    usedSlots: 929,
    animations: { "m:steam_macerator:top:active": { "count": 4, "ticks": 4 }, "m:miner:top:active": { "count": 4, "ticks": 4 }, "m:lv_macerator:top:active": { "count": 4, "ticks": 4 }, "m:lv_miner:top:active": { "count": 4, "ticks": 4 }, "m:gt_centrifuge_lv:side:active": { "count": 4, "ticks": 1 }, "m:gt_centrifuge_lv:front:active": { "count": 4, "ticks": 1 }, "m:gt_centrifuge_lv:top:active": { "count": 4, "ticks": 1 }, "m:gt_centrifuge_mv:side:active": { "count": 4, "ticks": 1 }, "m:gt_centrifuge_mv:front:active": { "count": 4, "ticks": 1 }, "m:gt_centrifuge_mv:top:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_lv:side:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_lv:front:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_lv:top:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_mv:side:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_mv:front:active": { "count": 4, "ticks": 1 }, "m:gt_mixer_mv:top:active": { "count": 4, "ticks": 1 }, "m:gt_sifter_lv:front:active": { "count": 4, "ticks": 1 }, "m:gt_laser_engraver_lv:front:active": { "count": 8, "ticks": 1 }, "m:gt_laser_engraver_mv:front:active": { "count": 8, "ticks": 1 }, "m:steam_boiler:front:active": { "count": 4, "ticks": 1 }, "m:steam_turbine:front:active": { "count": 4, "ticks": 1 }, "m:gt_steam_turbine_mv:front:active": { "count": 4, "ticks": 1 }, "m:gt_diesel_lv:front:active": { "count": 4, "ticks": 2 }, "m:gt_diesel_lv:top:active": { "count": 4, "ticks": 2 }, "m:gt_diesel_mv:front:active": { "count": 4, "ticks": 2 }, "m:gt_diesel_mv:top:active": { "count": 4, "ticks": 2 }, "m:gt_diesel_hv:front:active": { "count": 4, "ticks": 2 }, "m:gt_diesel_hv:top:active": { "count": 4, "ticks": 2 }, "m:gt_gas_turbine_mv:front:active": { "count": 4, "ticks": 1 }, "m:gt_electromagnetic_separator_lv:front:active": { "count": 4, "ticks": 1 }, "m:gt_gas_turbine_lv:front:active": { "count": 4, "ticks": 1 }, "m:gt_microtransmitter_hv:side:active": { "count": 4, "ticks": 4 }, "m:gt_microtransmitter_hv:front:active": { "count": 4, "ticks": 4 }, "m:gt_microtransmitter_hv:top:active": { "count": 4, "ticks": 4 }, "m:gt_rock_breaker_lv:front:active": { "count": 4, "ticks": 3 }, "m:gt_wireless_charger:front:active": { "count": 16, "ticks": 2 }, "mb:gt_cleanroom:ctrl:active": { "count": 4, "ticks": 1 }, "mc:fire_layer_0": { "count": 32, "ticks": 1, "frames": [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] }, "mc:lava_still": { "count": 20, "ticks": 2, "frames": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] }, "mc:portal": { "count": 32, "ticks": 1 }, "mc:water_still": { "count": 32, "ticks": 2 } },
    uv: { "__white": [977e-6, 977e-6, 0.030273, 0.030273], "platform_tile": [0.032227, 977e-6, 0.061523, 0.030273], "bbf_chimney": [0.063477, 977e-6, 0.092773, 0.030273], "bbf_chimney_active": [0.094727, 977e-6, 0.124023, 0.030273], "casing:ulv:side": [0.125977, 977e-6, 0.155273, 0.030273], "casing:ulv:top": [0.157227, 977e-6, 0.186523, 0.030273], "casing:bronze:side": [0.188477, 977e-6, 0.217773, 0.030273], "casing:bronze:top": [0.219727, 977e-6, 0.249023, 0.030273], "casing:bronze_bricks:side": [0.250977, 977e-6, 0.280273, 0.030273], "casing:bronze_bricks:top": [0.282227, 977e-6, 0.311523, 0.030273], "casing:steel:side": [0.313477, 977e-6, 0.342773, 0.030273], "casing:steel:top": [0.344727, 977e-6, 0.374023, 0.030273], "casing:lv:side": [0.375977, 977e-6, 0.405273, 0.030273], "casing:lv:top": [0.407227, 977e-6, 0.436523, 0.030273], "casing:mv:side": [0.438477, 977e-6, 0.467773, 0.030273], "casing:mv:top": [0.469727, 977e-6, 0.499023, 0.030273], "casing:hv:side": [0.500977, 977e-6, 0.530273, 0.030273], "casing:hv:top": [0.532227, 977e-6, 0.561523, 0.030273], "casing:solid_steel:side": [0.563477, 977e-6, 0.592773, 0.030273], "casing:solid_steel:top": [0.594727, 977e-6, 0.624023, 0.030273], "casing:tank:side": [0.625977, 977e-6, 0.655273, 0.030273], "casing:tank:top": [0.657227, 977e-6, 0.686523, 0.030273], "casing:plascrete:side": [0.688477, 977e-6, 0.717773, 0.030273], "casing:plascrete:top": [0.719727, 977e-6, 0.749023, 0.030273], "casing:bronze_plated:side": [0.750977, 977e-6, 0.780273, 0.030273], "casing:bronze_plated:top": [0.782227, 977e-6, 0.811523, 0.030273], "casing:mc_chest:side": [0.813477, 977e-6, 0.842773, 0.030273], "casing:mc_chest:top": [0.844727, 977e-6, 0.874023, 0.030273], "casing:mc_furnace:side": [0.875977, 977e-6, 0.905273, 0.030273], "casing:mc_furnace:top": [0.907227, 977e-6, 0.936523, 0.030273], "casing:mc_bench:side": [0.938477, 977e-6, 0.967773, 0.030273], "casing:mc_bench:top": [0.969727, 977e-6, 0.999023, 0.030273], "casing:mc_obsidian:side": [977e-6, 0.032227, 0.030273, 0.061523], "casing:mc_obsidian:top": [0.032227, 0.032227, 0.061523, 0.061523], "casing:mc_garden_portal:side": [0.063477, 0.032227, 0.092773, 0.061523], "casing:mc_garden_portal:top": [0.094727, 0.032227, 0.124023, 0.061523], "casing:mc_drawer:side": [0.125977, 0.032227, 0.155273, 0.061523], "casing:mc_drawer:top": [0.157227, 0.032227, 0.186523, 0.061523], "casing:mc_gold_tank:side": [0.188477, 0.032227, 0.217773, 0.061523], "casing:mc_gold_tank:top": [0.219727, 0.032227, 0.249023, 0.061523], "casing:mc_glass_tank:side": [0.250977, 0.032227, 0.280273, 0.061523], "casing:mc_glass_tank:top": [0.282227, 0.032227, 0.311523, 0.061523], "casing:mc_cauldron:side": [0.313477, 0.032227, 0.342773, 0.061523], "casing:mc_cauldron:top": [0.344727, 0.032227, 0.374023, 0.061523], "casing:mc_trash_item:side": [0.375977, 0.032227, 0.405273, 0.061523], "casing:mc_trash_item:top": [0.407227, 0.032227, 0.436523, 0.061523], "casing:mc_trash_fluid:side": [0.438477, 0.032227, 0.467773, 0.061523], "casing:mc_trash_fluid:top": [0.469727, 0.032227, 0.499023, 0.061523], "casing:mc_beehouse:side": [0.500977, 0.032227, 0.530273, 0.061523], "casing:mc_beehouse:top": [0.532227, 0.032227, 0.561523, 0.061523], "casing:mc_oak:side": [0.563477, 0.032227, 0.592773, 0.061523], "casing:mc_oak:top": [0.594727, 0.032227, 0.624023, 0.061523], "casing:mc_stencil_table:side": [0.625977, 0.032227, 0.655273, 0.061523], "casing:mc_stencil_table:top": [0.657227, 0.032227, 0.686523, 0.061523], "casing:mc_part_builder:side": [0.688477, 0.032227, 0.717773, 0.061523], "casing:mc_part_builder:top": [0.719727, 0.032227, 0.749023, 0.061523], "casing:mc_tool_station:side": [0.750977, 0.032227, 0.780273, 0.061523], "casing:mc_tool_station:top": [0.782227, 0.032227, 0.811523, 0.061523], "casing:mc_carpenter:side": [0.813477, 0.032227, 0.842773, 0.061523], "casing:mc_carpenter:top": [0.844727, 0.032227, 0.874023, 0.061523], "m:steam_furnace:side": [0.875977, 0.032227, 0.905273, 0.061523], "m:steam_furnace:front": [0.907227, 0.032227, 0.936523, 0.061523], "m:steam_furnace:front:active": [0.938477, 0.032227, 0.967773, 0.061523], "m:steam_furnace:top": [0.969727, 0.032227, 0.999023, 0.061523], "m:steam_furnace:item": [0.907227, 0.032227, 0.936523, 0.061523], "m:steam_macerator:side": [977e-6, 0.063477, 0.030273, 0.092773], "m:steam_macerator:front": [0.032227, 0.063477, 0.061523, 0.092773], "m:steam_macerator:front:active": [0.063477, 0.063477, 0.092773, 0.092773], "m:steam_macerator:top": [0.094727, 0.063477, 0.124023, 0.092773], "m:steam_macerator:top:active": [0.125977, 0.063477, 0.155273, 0.092773], "m:steam_macerator:top:active:0": [0.157227, 0.063477, 0.186523, 0.092773], "m:steam_macerator:top:active:1": [0.188477, 0.063477, 0.217773, 0.092773], "m:steam_macerator:top:active:2": [0.219727, 0.063477, 0.249023, 0.092773], "m:steam_macerator:top:active:3": [0.250977, 0.063477, 0.280273, 0.092773], "m:steam_macerator:item": [0.032227, 0.063477, 0.061523, 0.092773], "m:steam_compressor:side": [0.282227, 0.063477, 0.311523, 0.092773], "m:steam_compressor:side:active": [0.313477, 0.063477, 0.342773, 0.092773], "m:steam_compressor:front": [0.344727, 0.063477, 0.374023, 0.092773], "m:steam_compressor:front:active": [0.375977, 0.063477, 0.405273, 0.092773], "m:steam_compressor:top": [0.407227, 0.063477, 0.436523, 0.092773], "m:steam_compressor:top:active": [0.438477, 0.063477, 0.467773, 0.092773], "m:steam_compressor:item": [0.344727, 0.063477, 0.374023, 0.092773], "m:steam_alloy_furnace:side": [0.469727, 0.063477, 0.499023, 0.092773], "m:steam_alloy_furnace:front": [0.500977, 0.063477, 0.530273, 0.092773], "m:steam_alloy_furnace:front:active": [0.532227, 0.063477, 0.561523, 0.092773], "m:steam_alloy_furnace:top": [0.563477, 0.063477, 0.592773, 0.092773], "m:steam_alloy_furnace:item": [0.500977, 0.063477, 0.530273, 0.092773], "m:rubber_extractor:side": [0.594727, 0.063477, 0.624023, 0.092773], "m:rubber_extractor:side:active": [0.625977, 0.063477, 0.655273, 0.092773], "m:rubber_extractor:front": [0.657227, 0.063477, 0.686523, 0.092773], "m:rubber_extractor:front:active": [0.688477, 0.063477, 0.717773, 0.092773], "m:rubber_extractor:top": [0.719727, 0.063477, 0.749023, 0.092773], "m:rubber_extractor:top:active": [0.750977, 0.063477, 0.780273, 0.092773], "m:rubber_extractor:item": [0.657227, 0.063477, 0.686523, 0.092773], "m:miner:side": [0.782227, 0.063477, 0.811523, 0.092773], "m:miner:front": [0.813477, 0.063477, 0.842773, 0.092773], "m:miner:front:active": [0.844727, 0.063477, 0.874023, 0.092773], "m:miner:top": [0.875977, 0.063477, 0.905273, 0.092773], "m:miner:top:active": [0.907227, 0.063477, 0.936523, 0.092773], "m:miner:top:active:0": [0.938477, 0.063477, 0.967773, 0.092773], "m:miner:top:active:1": [0.969727, 0.063477, 0.999023, 0.092773], "m:miner:top:active:2": [977e-6, 0.094727, 0.030273, 0.124023], "m:miner:top:active:3": [0.032227, 0.094727, 0.061523, 0.124023], "m:miner:item": [0.813477, 0.063477, 0.842773, 0.092773], "m:lv_macerator:side": [0.063477, 0.094727, 0.092773, 0.124023], "m:lv_macerator:front": [0.094727, 0.094727, 0.124023, 0.124023], "m:lv_macerator:front:active": [0.125977, 0.094727, 0.155273, 0.124023], "m:lv_macerator:top": [0.157227, 0.094727, 0.186523, 0.124023], "m:lv_macerator:top:active": [0.188477, 0.094727, 0.217773, 0.124023], "m:lv_macerator:top:active:0": [0.219727, 0.094727, 0.249023, 0.124023], "m:lv_macerator:top:active:1": [0.250977, 0.094727, 0.280273, 0.124023], "m:lv_macerator:top:active:2": [0.282227, 0.094727, 0.311523, 0.124023], "m:lv_macerator:top:active:3": [0.313477, 0.094727, 0.342773, 0.124023], "m:lv_macerator:item": [0.094727, 0.094727, 0.124023, 0.124023], "m:lv_alloy_furnace:side": [0.344727, 0.094727, 0.374023, 0.124023], "m:lv_alloy_furnace:front": [0.375977, 0.094727, 0.405273, 0.124023], "m:lv_alloy_furnace:front:active": [0.407227, 0.094727, 0.436523, 0.124023], "m:lv_alloy_furnace:top": [0.438477, 0.094727, 0.467773, 0.124023], "m:lv_alloy_furnace:item": [0.375977, 0.094727, 0.405273, 0.124023], "m:lv_bender:side": [0.469727, 0.094727, 0.499023, 0.124023], "m:lv_bender:front": [0.500977, 0.094727, 0.530273, 0.124023], "m:lv_bender:front:active": [0.532227, 0.094727, 0.561523, 0.124023], "m:lv_bender:top": [0.563477, 0.094727, 0.592773, 0.124023], "m:lv_bender:item": [0.500977, 0.094727, 0.530273, 0.124023], "m:lv_wiremill:side": [0.594727, 0.094727, 0.624023, 0.124023], "m:lv_wiremill:front": [0.625977, 0.094727, 0.655273, 0.124023], "m:lv_wiremill:front:active": [0.657227, 0.094727, 0.686523, 0.124023], "m:lv_wiremill:top": [0.688477, 0.094727, 0.717773, 0.124023], "m:lv_wiremill:top:active": [0.719727, 0.094727, 0.749023, 0.124023], "m:lv_wiremill:item": [0.625977, 0.094727, 0.655273, 0.124023], "m:lv_assembler:side": [0.750977, 0.094727, 0.780273, 0.124023], "m:lv_assembler:front": [0.782227, 0.094727, 0.811523, 0.124023], "m:lv_assembler:front:active": [0.813477, 0.094727, 0.842773, 0.124023], "m:lv_assembler:top": [0.844727, 0.094727, 0.874023, 0.124023], "m:lv_assembler:top:active": [0.875977, 0.094727, 0.905273, 0.124023], "m:lv_assembler:item": [0.782227, 0.094727, 0.811523, 0.124023], "m:lv_miner:side": [0.907227, 0.094727, 0.936523, 0.124023], "m:lv_miner:front": [0.938477, 0.094727, 0.967773, 0.124023], "m:lv_miner:front:active": [0.969727, 0.094727, 0.999023, 0.124023], "m:lv_miner:top": [977e-6, 0.125977, 0.030273, 0.155273], "m:lv_miner:top:active": [0.032227, 0.125977, 0.061523, 0.155273], "m:lv_miner:top:active:0": [0.063477, 0.125977, 0.092773, 0.155273], "m:lv_miner:top:active:1": [0.094727, 0.125977, 0.124023, 0.155273], "m:lv_miner:top:active:2": [0.125977, 0.125977, 0.155273, 0.155273], "m:lv_miner:top:active:3": [0.157227, 0.125977, 0.186523, 0.155273], "m:lv_miner:item": [0.938477, 0.094727, 0.967773, 0.124023], "m:water_pump:side": [0.188477, 0.125977, 0.217773, 0.155273], "m:water_pump:front": [0.219727, 0.125977, 0.249023, 0.155273], "m:water_pump:front:active": [0.250977, 0.125977, 0.280273, 0.155273], "m:water_pump:top": [0.282227, 0.125977, 0.311523, 0.155273], "m:water_pump:top:active": [0.313477, 0.125977, 0.342773, 0.155273], "m:water_pump:item": [0.219727, 0.125977, 0.249023, 0.155273], "m:gt_centrifuge_lv:side": [0.344727, 0.125977, 0.374023, 0.155273], "m:gt_centrifuge_lv:side:active": [0.375977, 0.125977, 0.405273, 0.155273], "m:gt_centrifuge_lv:side:active:0": [0.407227, 0.125977, 0.436523, 0.155273], "m:gt_centrifuge_lv:side:active:1": [0.438477, 0.125977, 0.467773, 0.155273], "m:gt_centrifuge_lv:side:active:2": [0.469727, 0.125977, 0.499023, 0.155273], "m:gt_centrifuge_lv:side:active:3": [0.500977, 0.125977, 0.530273, 0.155273], "m:gt_centrifuge_lv:front": [0.532227, 0.125977, 0.561523, 0.155273], "m:gt_centrifuge_lv:front:active": [0.563477, 0.125977, 0.592773, 0.155273], "m:gt_centrifuge_lv:front:active:0": [0.594727, 0.125977, 0.624023, 0.155273], "m:gt_centrifuge_lv:front:active:1": [0.625977, 0.125977, 0.655273, 0.155273], "m:gt_centrifuge_lv:front:active:2": [0.657227, 0.125977, 0.686523, 0.155273], "m:gt_centrifuge_lv:front:active:3": [0.688477, 0.125977, 0.717773, 0.155273], "m:gt_centrifuge_lv:top": [0.719727, 0.125977, 0.749023, 0.155273], "m:gt_centrifuge_lv:top:active": [0.750977, 0.125977, 0.780273, 0.155273], "m:gt_centrifuge_lv:top:active:0": [0.782227, 0.125977, 0.811523, 0.155273], "m:gt_centrifuge_lv:top:active:1": [0.813477, 0.125977, 0.842773, 0.155273], "m:gt_centrifuge_lv:top:active:2": [0.844727, 0.125977, 0.874023, 0.155273], "m:gt_centrifuge_lv:top:active:3": [0.875977, 0.125977, 0.905273, 0.155273], "m:gt_centrifuge_lv:item": [0.532227, 0.125977, 0.561523, 0.155273], "m:gt_centrifuge_mv:side": [0.907227, 0.125977, 0.936523, 0.155273], "m:gt_centrifuge_mv:side:active": [0.938477, 0.125977, 0.967773, 0.155273], "m:gt_centrifuge_mv:side:active:0": [0.969727, 0.125977, 0.999023, 0.155273], "m:gt_centrifuge_mv:side:active:1": [977e-6, 0.157227, 0.030273, 0.186523], "m:gt_centrifuge_mv:side:active:2": [0.032227, 0.157227, 0.061523, 0.186523], "m:gt_centrifuge_mv:side:active:3": [0.063477, 0.157227, 0.092773, 0.186523], "m:gt_centrifuge_mv:front": [0.094727, 0.157227, 0.124023, 0.186523], "m:gt_centrifuge_mv:front:active": [0.125977, 0.157227, 0.155273, 0.186523], "m:gt_centrifuge_mv:front:active:0": [0.157227, 0.157227, 0.186523, 0.186523], "m:gt_centrifuge_mv:front:active:1": [0.188477, 0.157227, 0.217773, 0.186523], "m:gt_centrifuge_mv:front:active:2": [0.219727, 0.157227, 0.249023, 0.186523], "m:gt_centrifuge_mv:front:active:3": [0.250977, 0.157227, 0.280273, 0.186523], "m:gt_centrifuge_mv:top": [0.282227, 0.157227, 0.311523, 0.186523], "m:gt_centrifuge_mv:top:active": [0.313477, 0.157227, 0.342773, 0.186523], "m:gt_centrifuge_mv:top:active:0": [0.344727, 0.157227, 0.374023, 0.186523], "m:gt_centrifuge_mv:top:active:1": [0.375977, 0.157227, 0.405273, 0.186523], "m:gt_centrifuge_mv:top:active:2": [0.407227, 0.157227, 0.436523, 0.186523], "m:gt_centrifuge_mv:top:active:3": [0.438477, 0.157227, 0.467773, 0.186523], "m:gt_centrifuge_mv:item": [0.094727, 0.157227, 0.124023, 0.186523], "m:gt_electrolyzer_lv:side": [0.469727, 0.157227, 0.499023, 0.186523], "m:gt_electrolyzer_lv:side:active": [0.500977, 0.157227, 0.530273, 0.186523], "m:gt_electrolyzer_lv:front": [0.532227, 0.157227, 0.561523, 0.186523], "m:gt_electrolyzer_lv:front:active": [0.563477, 0.157227, 0.592773, 0.186523], "m:gt_electrolyzer_lv:top": [0.594727, 0.157227, 0.624023, 0.186523], "m:gt_electrolyzer_lv:item": [0.532227, 0.157227, 0.561523, 0.186523], "m:gt_electrolyzer_mv:side": [0.625977, 0.157227, 0.655273, 0.186523], "m:gt_electrolyzer_mv:side:active": [0.657227, 0.157227, 0.686523, 0.186523], "m:gt_electrolyzer_mv:front": [0.688477, 0.157227, 0.717773, 0.186523], "m:gt_electrolyzer_mv:front:active": [0.719727, 0.157227, 0.749023, 0.186523], "m:gt_electrolyzer_mv:top": [0.750977, 0.157227, 0.780273, 0.186523], "m:gt_electrolyzer_mv:item": [0.688477, 0.157227, 0.717773, 0.186523], "m:gt_chemical_reactor_lv:side": [0.782227, 0.157227, 0.811523, 0.186523], "m:gt_chemical_reactor_lv:front": [0.813477, 0.157227, 0.842773, 0.186523], "m:gt_chemical_reactor_lv:front:active": [0.844727, 0.157227, 0.874023, 0.186523], "m:gt_chemical_reactor_lv:top": [0.875977, 0.157227, 0.905273, 0.186523], "m:gt_chemical_reactor_lv:item": [0.813477, 0.157227, 0.842773, 0.186523], "m:gt_chemical_reactor_mv:side": [0.907227, 0.157227, 0.936523, 0.186523], "m:gt_chemical_reactor_mv:front": [0.938477, 0.157227, 0.967773, 0.186523], "m:gt_chemical_reactor_mv:front:active": [0.969727, 0.157227, 0.999023, 0.186523], "m:gt_chemical_reactor_mv:top": [977e-6, 0.188477, 0.030273, 0.217773], "m:gt_chemical_reactor_mv:item": [0.938477, 0.157227, 0.967773, 0.186523], "m:gt_fluid_extractor_lv:side": [0.032227, 0.188477, 0.061523, 0.217773], "m:gt_fluid_extractor_lv:side:active": [0.063477, 0.188477, 0.092773, 0.217773], "m:gt_fluid_extractor_lv:front": [0.094727, 0.188477, 0.124023, 0.217773], "m:gt_fluid_extractor_lv:front:active": [0.125977, 0.188477, 0.155273, 0.217773], "m:gt_fluid_extractor_lv:top": [0.157227, 0.188477, 0.186523, 0.217773], "m:gt_fluid_extractor_lv:top:active": [0.188477, 0.188477, 0.217773, 0.217773], "m:gt_fluid_extractor_lv:item": [0.094727, 0.188477, 0.124023, 0.217773], "m:gt_brewery_lv:side": [0.219727, 0.188477, 0.249023, 0.217773], "m:gt_brewery_lv:side:active": [0.250977, 0.188477, 0.280273, 0.217773], "m:gt_brewery_lv:front": [0.282227, 0.188477, 0.311523, 0.217773], "m:gt_brewery_lv:front:active": [0.313477, 0.188477, 0.342773, 0.217773], "m:gt_brewery_lv:top": [0.344727, 0.188477, 0.374023, 0.217773], "m:gt_brewery_lv:item": [0.282227, 0.188477, 0.311523, 0.217773], "m:gt_electric_furnace_lv:side": [0.375977, 0.188477, 0.405273, 0.217773], "m:gt_electric_furnace_lv:front": [0.407227, 0.188477, 0.436523, 0.217773], "m:gt_electric_furnace_lv:front:active": [0.438477, 0.188477, 0.467773, 0.217773], "m:gt_electric_furnace_lv:top": [0.469727, 0.188477, 0.499023, 0.217773], "m:gt_electric_furnace_lv:item": [0.407227, 0.188477, 0.436523, 0.217773], "m:gt_distillery_lv:side": [0.500977, 0.188477, 0.530273, 0.217773], "m:gt_distillery_lv:side:active": [0.532227, 0.188477, 0.561523, 0.217773], "m:gt_distillery_lv:front": [0.563477, 0.188477, 0.592773, 0.217773], "m:gt_distillery_lv:front:active": [0.594727, 0.188477, 0.624023, 0.217773], "m:gt_distillery_lv:top": [0.625977, 0.188477, 0.655273, 0.217773], "m:gt_distillery_lv:item": [0.563477, 0.188477, 0.592773, 0.217773], "m:gt_fluid_canner_lv:side": [0.657227, 0.188477, 0.686523, 0.217773], "m:gt_fluid_canner_lv:side:active": [0.688477, 0.188477, 0.717773, 0.217773], "m:gt_fluid_canner_lv:front": [0.719727, 0.188477, 0.749023, 0.217773], "m:gt_fluid_canner_lv:front:active": [0.750977, 0.188477, 0.780273, 0.217773], "m:gt_fluid_canner_lv:top": [0.782227, 0.188477, 0.811523, 0.217773], "m:gt_fluid_canner_lv:item": [0.719727, 0.188477, 0.749023, 0.217773], "m:gt_canner_lv:side": [0.813477, 0.188477, 0.842773, 0.217773], "m:gt_canner_lv:front": [0.844727, 0.188477, 0.874023, 0.217773], "m:gt_canner_lv:front:active": [0.875977, 0.188477, 0.905273, 0.217773], "m:gt_canner_lv:top": [0.907227, 0.188477, 0.936523, 0.217773], "m:gt_canner_lv:item": [0.844727, 0.188477, 0.874023, 0.217773], "m:gt_pump_lv:side": [0.938477, 0.188477, 0.967773, 0.217773], "m:gt_pump_lv:front": [0.969727, 0.188477, 0.999023, 0.217773], "m:gt_pump_lv:front:active": [977e-6, 0.219727, 0.030273, 0.249023], "m:gt_pump_lv:top": [0.032227, 0.219727, 0.061523, 0.249023], "m:gt_pump_lv:top:active": [0.063477, 0.219727, 0.092773, 0.249023], "m:gt_pump_lv:item": [0.969727, 0.188477, 0.999023, 0.217773], "m:gt_circuit_assembler_lv:side": [0.094727, 0.219727, 0.124023, 0.249023], "m:gt_circuit_assembler_lv:front": [0.125977, 0.219727, 0.155273, 0.249023], "m:gt_circuit_assembler_lv:front:active": [0.157227, 0.219727, 0.186523, 0.249023], "m:gt_circuit_assembler_lv:top": [0.188477, 0.219727, 0.217773, 0.249023], "m:gt_circuit_assembler_lv:top:active": [0.219727, 0.219727, 0.249023, 0.249023], "m:gt_circuit_assembler_lv:item": [0.125977, 0.219727, 0.155273, 0.249023], "m:gt_polarizer_lv:side": [0.250977, 0.219727, 0.280273, 0.249023], "m:gt_polarizer_lv:front": [0.282227, 0.219727, 0.311523, 0.249023], "m:gt_polarizer_lv:front:active": [0.313477, 0.219727, 0.342773, 0.249023], "m:gt_polarizer_lv:top": [0.344727, 0.219727, 0.374023, 0.249023], "m:gt_polarizer_lv:top:active": [0.375977, 0.219727, 0.405273, 0.249023], "m:gt_polarizer_lv:item": [0.282227, 0.219727, 0.311523, 0.249023], "m:gt_extruder_mv:side": [0.407227, 0.219727, 0.436523, 0.249023], "m:gt_extruder_mv:front": [0.438477, 0.219727, 0.467773, 0.249023], "m:gt_extruder_mv:front:active": [0.469727, 0.219727, 0.499023, 0.249023], "m:gt_extruder_mv:top": [0.500977, 0.219727, 0.530273, 0.249023], "m:gt_extruder_mv:top:active": [0.532227, 0.219727, 0.561523, 0.249023], "m:gt_extruder_mv:item": [0.438477, 0.219727, 0.467773, 0.249023], "m:gt_lathe_lv:side": [0.563477, 0.219727, 0.592773, 0.249023], "m:gt_lathe_lv:front": [0.594727, 0.219727, 0.624023, 0.249023], "m:gt_lathe_lv:front:active": [0.625977, 0.219727, 0.655273, 0.249023], "m:gt_lathe_lv:top": [0.657227, 0.219727, 0.686523, 0.249023], "m:gt_lathe_lv:item": [0.594727, 0.219727, 0.624023, 0.249023], "m:gt_ore_washer_lv:side": [0.688477, 0.219727, 0.717773, 0.249023], "m:gt_ore_washer_lv:side:active": [0.719727, 0.219727, 0.749023, 0.249023], "m:gt_ore_washer_lv:front": [0.750977, 0.219727, 0.780273, 0.249023], "m:gt_ore_washer_lv:front:active": [0.782227, 0.219727, 0.811523, 0.249023], "m:gt_ore_washer_lv:top": [0.813477, 0.219727, 0.842773, 0.249023], "m:gt_ore_washer_lv:item": [0.750977, 0.219727, 0.780273, 0.249023], "m:gt_forge_hammer_lv:side": [0.844727, 0.219727, 0.874023, 0.249023], "m:gt_forge_hammer_lv:front": [0.875977, 0.219727, 0.905273, 0.249023], "m:gt_forge_hammer_lv:front:active": [0.907227, 0.219727, 0.936523, 0.249023], "m:gt_forge_hammer_lv:top": [0.938477, 0.219727, 0.967773, 0.249023], "m:gt_forge_hammer_lv:item": [0.875977, 0.219727, 0.905273, 0.249023], "m:gt_assembler_mv:side": [0.969727, 0.219727, 0.999023, 0.249023], "m:gt_assembler_mv:front": [977e-6, 0.250977, 0.030273, 0.280273], "m:gt_assembler_mv:front:active": [0.032227, 0.250977, 0.061523, 0.280273], "m:gt_assembler_mv:top": [0.063477, 0.250977, 0.092773, 0.280273], "m:gt_assembler_mv:top:active": [0.094727, 0.250977, 0.124023, 0.280273], "m:gt_assembler_mv:item": [977e-6, 0.250977, 0.030273, 0.280273], "m:gt_assembler_hv:side": [0.125977, 0.250977, 0.155273, 0.280273], "m:gt_assembler_hv:front": [0.157227, 0.250977, 0.186523, 0.280273], "m:gt_assembler_hv:front:active": [0.188477, 0.250977, 0.217773, 0.280273], "m:gt_assembler_hv:top": [0.219727, 0.250977, 0.249023, 0.280273], "m:gt_assembler_hv:top:active": [0.250977, 0.250977, 0.280273, 0.280273], "m:gt_assembler_hv:item": [0.157227, 0.250977, 0.186523, 0.280273], "m:gt_mixer_lv:side": [0.282227, 0.250977, 0.311523, 0.280273], "m:gt_mixer_lv:side:active": [0.313477, 0.250977, 0.342773, 0.280273], "m:gt_mixer_lv:side:active:0": [0.344727, 0.250977, 0.374023, 0.280273], "m:gt_mixer_lv:side:active:1": [0.375977, 0.250977, 0.405273, 0.280273], "m:gt_mixer_lv:side:active:2": [0.407227, 0.250977, 0.436523, 0.280273], "m:gt_mixer_lv:side:active:3": [0.438477, 0.250977, 0.467773, 0.280273], "m:gt_mixer_lv:front": [0.469727, 0.250977, 0.499023, 0.280273], "m:gt_mixer_lv:front:active": [0.500977, 0.250977, 0.530273, 0.280273], "m:gt_mixer_lv:front:active:0": [0.532227, 0.250977, 0.561523, 0.280273], "m:gt_mixer_lv:front:active:1": [0.563477, 0.250977, 0.592773, 0.280273], "m:gt_mixer_lv:front:active:2": [0.594727, 0.250977, 0.624023, 0.280273], "m:gt_mixer_lv:front:active:3": [0.625977, 0.250977, 0.655273, 0.280273], "m:gt_mixer_lv:top": [0.657227, 0.250977, 0.686523, 0.280273], "m:gt_mixer_lv:top:active": [0.688477, 0.250977, 0.717773, 0.280273], "m:gt_mixer_lv:top:active:0": [0.719727, 0.250977, 0.749023, 0.280273], "m:gt_mixer_lv:top:active:1": [0.750977, 0.250977, 0.780273, 0.280273], "m:gt_mixer_lv:top:active:2": [0.782227, 0.250977, 0.811523, 0.280273], "m:gt_mixer_lv:top:active:3": [0.813477, 0.250977, 0.842773, 0.280273], "m:gt_mixer_lv:item": [0.469727, 0.250977, 0.499023, 0.280273], "m:gt_mixer_mv:side": [0.844727, 0.250977, 0.874023, 0.280273], "m:gt_mixer_mv:side:active": [0.875977, 0.250977, 0.905273, 0.280273], "m:gt_mixer_mv:side:active:0": [0.907227, 0.250977, 0.936523, 0.280273], "m:gt_mixer_mv:side:active:1": [0.938477, 0.250977, 0.967773, 0.280273], "m:gt_mixer_mv:side:active:2": [0.969727, 0.250977, 0.999023, 0.280273], "m:gt_mixer_mv:side:active:3": [977e-6, 0.282227, 0.030273, 0.311523], "m:gt_mixer_mv:front": [0.032227, 0.282227, 0.061523, 0.311523], "m:gt_mixer_mv:front:active": [0.063477, 0.282227, 0.092773, 0.311523], "m:gt_mixer_mv:front:active:0": [0.094727, 0.282227, 0.124023, 0.311523], "m:gt_mixer_mv:front:active:1": [0.125977, 0.282227, 0.155273, 0.311523], "m:gt_mixer_mv:front:active:2": [0.157227, 0.282227, 0.186523, 0.311523], "m:gt_mixer_mv:front:active:3": [0.188477, 0.282227, 0.217773, 0.311523], "m:gt_mixer_mv:top": [0.219727, 0.282227, 0.249023, 0.311523], "m:gt_mixer_mv:top:active": [0.250977, 0.282227, 0.280273, 0.311523], "m:gt_mixer_mv:top:active:0": [0.282227, 0.282227, 0.311523, 0.311523], "m:gt_mixer_mv:top:active:1": [0.313477, 0.282227, 0.342773, 0.311523], "m:gt_mixer_mv:top:active:2": [0.344727, 0.282227, 0.374023, 0.311523], "m:gt_mixer_mv:top:active:3": [0.375977, 0.282227, 0.405273, 0.311523], "m:gt_mixer_mv:item": [0.032227, 0.282227, 0.061523, 0.311523], "m:gt_sifter_lv:side": [0.407227, 0.282227, 0.436523, 0.311523], "m:gt_sifter_lv:front": [0.438477, 0.282227, 0.467773, 0.311523], "m:gt_sifter_lv:front:active": [0.469727, 0.282227, 0.499023, 0.311523], "m:gt_sifter_lv:front:active:0": [0.500977, 0.282227, 0.530273, 0.311523], "m:gt_sifter_lv:front:active:1": [0.532227, 0.282227, 0.561523, 0.311523], "m:gt_sifter_lv:front:active:2": [0.563477, 0.282227, 0.592773, 0.311523], "m:gt_sifter_lv:front:active:3": [0.594727, 0.282227, 0.624023, 0.311523], "m:gt_sifter_lv:top": [0.625977, 0.282227, 0.655273, 0.311523], "m:gt_sifter_lv:top:active": [0.657227, 0.282227, 0.686523, 0.311523], "m:gt_sifter_lv:item": [0.438477, 0.282227, 0.467773, 0.311523], "m:gt_cutter_lv:side": [0.688477, 0.282227, 0.717773, 0.311523], "m:gt_cutter_lv:front": [0.719727, 0.282227, 0.749023, 0.311523], "m:gt_cutter_lv:front:active": [0.750977, 0.282227, 0.780273, 0.311523], "m:gt_cutter_lv:top": [0.782227, 0.282227, 0.811523, 0.311523], "m:gt_cutter_lv:item": [0.719727, 0.282227, 0.749023, 0.311523], "m:gt_cutter_mv:side": [0.813477, 0.282227, 0.842773, 0.311523], "m:gt_cutter_mv:front": [0.844727, 0.282227, 0.874023, 0.311523], "m:gt_cutter_mv:front:active": [0.875977, 0.282227, 0.905273, 0.311523], "m:gt_cutter_mv:top": [0.907227, 0.282227, 0.936523, 0.311523], "m:gt_cutter_mv:item": [0.844727, 0.282227, 0.874023, 0.311523], "m:gt_laser_engraver_lv:side": [0.938477, 0.282227, 0.967773, 0.311523], "m:gt_laser_engraver_lv:front": [0.969727, 0.282227, 0.999023, 0.311523], "m:gt_laser_engraver_lv:front:active": [977e-6, 0.313477, 0.030273, 0.342773], "m:gt_laser_engraver_lv:front:active:0": [0.032227, 0.313477, 0.061523, 0.342773], "m:gt_laser_engraver_lv:front:active:1": [0.063477, 0.313477, 0.092773, 0.342773], "m:gt_laser_engraver_lv:front:active:2": [0.094727, 0.313477, 0.124023, 0.342773], "m:gt_laser_engraver_lv:front:active:3": [0.125977, 0.313477, 0.155273, 0.342773], "m:gt_laser_engraver_lv:front:active:4": [0.157227, 0.313477, 0.186523, 0.342773], "m:gt_laser_engraver_lv:front:active:5": [0.188477, 0.313477, 0.217773, 0.342773], "m:gt_laser_engraver_lv:front:active:6": [0.219727, 0.313477, 0.249023, 0.342773], "m:gt_laser_engraver_lv:front:active:7": [0.250977, 0.313477, 0.280273, 0.342773], "m:gt_laser_engraver_lv:top": [0.282227, 0.313477, 0.311523, 0.342773], "m:gt_laser_engraver_lv:item": [0.969727, 0.282227, 0.999023, 0.311523], "m:gt_laser_engraver_mv:side": [0.313477, 0.313477, 0.342773, 0.342773], "m:gt_laser_engraver_mv:front": [0.344727, 0.313477, 0.374023, 0.342773], "m:gt_laser_engraver_mv:front:active": [0.375977, 0.313477, 0.405273, 0.342773], "m:gt_laser_engraver_mv:front:active:0": [0.407227, 0.313477, 0.436523, 0.342773], "m:gt_laser_engraver_mv:front:active:1": [0.438477, 0.313477, 0.467773, 0.342773], "m:gt_laser_engraver_mv:front:active:2": [0.469727, 0.313477, 0.499023, 0.342773], "m:gt_laser_engraver_mv:front:active:3": [0.500977, 0.313477, 0.530273, 0.342773], "m:gt_laser_engraver_mv:front:active:4": [0.532227, 0.313477, 0.561523, 0.342773], "m:gt_laser_engraver_mv:front:active:5": [0.563477, 0.313477, 0.592773, 0.342773], "m:gt_laser_engraver_mv:front:active:6": [0.594727, 0.313477, 0.624023, 0.342773], "m:gt_laser_engraver_mv:front:active:7": [0.625977, 0.313477, 0.655273, 0.342773], "m:gt_laser_engraver_mv:top": [0.657227, 0.313477, 0.686523, 0.342773], "m:gt_laser_engraver_mv:item": [0.344727, 0.313477, 0.374023, 0.342773], "m:gt_chemical_bath_mv:side": [0.688477, 0.313477, 0.717773, 0.342773], "m:gt_chemical_bath_mv:side:active": [0.719727, 0.313477, 0.749023, 0.342773], "m:gt_chemical_bath_mv:front": [0.750977, 0.313477, 0.780273, 0.342773], "m:gt_chemical_bath_mv:front:active": [0.782227, 0.313477, 0.811523, 0.342773], "m:gt_chemical_bath_mv:top": [0.813477, 0.313477, 0.842773, 0.342773], "m:gt_chemical_bath_mv:item": [0.750977, 0.313477, 0.780273, 0.342773], "m:gt_compressor_lv:side": [0.844727, 0.313477, 0.874023, 0.342773], "m:gt_compressor_lv:side:active": [0.875977, 0.313477, 0.905273, 0.342773], "m:gt_compressor_lv:front": [0.907227, 0.313477, 0.936523, 0.342773], "m:gt_compressor_lv:front:active": [0.938477, 0.313477, 0.967773, 0.342773], "m:gt_compressor_lv:top": [0.969727, 0.313477, 0.999023, 0.342773], "m:gt_compressor_lv:top:active": [977e-6, 0.344727, 0.030273, 0.374023], "m:gt_compressor_lv:item": [0.907227, 0.313477, 0.936523, 0.342773], "m:gt_fluid_solidifier_lv:side": [0.032227, 0.344727, 0.061523, 0.374023], "m:gt_fluid_solidifier_lv:front": [0.063477, 0.344727, 0.092773, 0.374023], "m:gt_fluid_solidifier_lv:front:active": [0.094727, 0.344727, 0.124023, 0.374023], "m:gt_fluid_solidifier_lv:top": [0.125977, 0.344727, 0.155273, 0.374023], "m:gt_fluid_solidifier_lv:item": [0.063477, 0.344727, 0.092773, 0.374023], "m:gt_forming_press_lv:side": [0.157227, 0.344727, 0.186523, 0.374023], "m:gt_forming_press_lv:side:active": [0.188477, 0.344727, 0.217773, 0.374023], "m:gt_forming_press_lv:front": [0.219727, 0.344727, 0.249023, 0.374023], "m:gt_forming_press_lv:front:active": [0.250977, 0.344727, 0.280273, 0.374023], "m:gt_forming_press_lv:top": [0.282227, 0.344727, 0.311523, 0.374023], "m:gt_forming_press_lv:top:active": [0.313477, 0.344727, 0.342773, 0.374023], "m:gt_forming_press_lv:item": [0.219727, 0.344727, 0.249023, 0.374023], "m:steam_boiler:side": [0.344727, 0.344727, 0.374023, 0.374023], "m:steam_boiler:front": [0.375977, 0.344727, 0.405273, 0.374023], "m:steam_boiler:front:active": [0.407227, 0.344727, 0.436523, 0.374023], "m:steam_boiler:front:active:0": [0.438477, 0.344727, 0.467773, 0.374023], "m:steam_boiler:front:active:1": [0.469727, 0.344727, 0.499023, 0.374023], "m:steam_boiler:front:active:2": [0.500977, 0.344727, 0.530273, 0.374023], "m:steam_boiler:front:active:3": [0.532227, 0.344727, 0.561523, 0.374023], "m:steam_boiler:top": [0.563477, 0.344727, 0.592773, 0.374023], "m:steam_boiler:item": [0.375977, 0.344727, 0.405273, 0.374023], "m:gt_hp_solar:side": [0.594727, 0.344727, 0.624023, 0.374023], "m:gt_hp_solar:front": [0.625977, 0.344727, 0.655273, 0.374023], "m:gt_hp_solar:top": [0.657227, 0.344727, 0.686523, 0.374023], "m:gt_hp_solar:item": [0.625977, 0.344727, 0.655273, 0.374023], "m:steam_turbine:side": [0.688477, 0.344727, 0.717773, 0.374023], "m:steam_turbine:front": [0.719727, 0.344727, 0.749023, 0.374023], "m:steam_turbine:front:active": [0.750977, 0.344727, 0.780273, 0.374023], "m:steam_turbine:front:active:0": [0.782227, 0.344727, 0.811523, 0.374023], "m:steam_turbine:front:active:1": [0.813477, 0.344727, 0.842773, 0.374023], "m:steam_turbine:front:active:2": [0.844727, 0.344727, 0.874023, 0.374023], "m:steam_turbine:front:active:3": [0.875977, 0.344727, 0.905273, 0.374023], "m:steam_turbine:top": [0.907227, 0.344727, 0.936523, 0.374023], "m:steam_turbine:item": [0.719727, 0.344727, 0.749023, 0.374023], "m:gt_steam_turbine_mv:side": [0.938477, 0.344727, 0.967773, 0.374023], "m:gt_steam_turbine_mv:front": [0.969727, 0.344727, 0.999023, 0.374023], "m:gt_steam_turbine_mv:front:active": [977e-6, 0.375977, 0.030273, 0.405273], "m:gt_steam_turbine_mv:front:active:0": [0.032227, 0.375977, 0.061523, 0.405273], "m:gt_steam_turbine_mv:front:active:1": [0.063477, 0.375977, 0.092773, 0.405273], "m:gt_steam_turbine_mv:front:active:2": [0.094727, 0.375977, 0.124023, 0.405273], "m:gt_steam_turbine_mv:front:active:3": [0.125977, 0.375977, 0.155273, 0.405273], "m:gt_steam_turbine_mv:top": [0.157227, 0.375977, 0.186523, 0.405273], "m:gt_steam_turbine_mv:item": [0.969727, 0.344727, 0.999023, 0.374023], "m:gt_diesel_lv:side": [0.188477, 0.375977, 0.217773, 0.405273], "m:gt_diesel_lv:front": [0.219727, 0.375977, 0.249023, 0.405273], "m:gt_diesel_lv:front:active": [0.250977, 0.375977, 0.280273, 0.405273], "m:gt_diesel_lv:front:active:0": [0.282227, 0.375977, 0.311523, 0.405273], "m:gt_diesel_lv:front:active:1": [0.313477, 0.375977, 0.342773, 0.405273], "m:gt_diesel_lv:front:active:2": [0.344727, 0.375977, 0.374023, 0.405273], "m:gt_diesel_lv:front:active:3": [0.375977, 0.375977, 0.405273, 0.405273], "m:gt_diesel_lv:top": [0.407227, 0.375977, 0.436523, 0.405273], "m:gt_diesel_lv:top:active": [0.438477, 0.375977, 0.467773, 0.405273], "m:gt_diesel_lv:top:active:0": [0.469727, 0.375977, 0.499023, 0.405273], "m:gt_diesel_lv:top:active:1": [0.500977, 0.375977, 0.530273, 0.405273], "m:gt_diesel_lv:top:active:2": [0.532227, 0.375977, 0.561523, 0.405273], "m:gt_diesel_lv:top:active:3": [0.563477, 0.375977, 0.592773, 0.405273], "m:gt_diesel_lv:item": [0.219727, 0.375977, 0.249023, 0.405273], "m:gt_diesel_mv:side": [0.594727, 0.375977, 0.624023, 0.405273], "m:gt_diesel_mv:front": [0.625977, 0.375977, 0.655273, 0.405273], "m:gt_diesel_mv:front:active": [0.657227, 0.375977, 0.686523, 0.405273], "m:gt_diesel_mv:front:active:0": [0.688477, 0.375977, 0.717773, 0.405273], "m:gt_diesel_mv:front:active:1": [0.719727, 0.375977, 0.749023, 0.405273], "m:gt_diesel_mv:front:active:2": [0.750977, 0.375977, 0.780273, 0.405273], "m:gt_diesel_mv:front:active:3": [0.782227, 0.375977, 0.811523, 0.405273], "m:gt_diesel_mv:top": [0.813477, 0.375977, 0.842773, 0.405273], "m:gt_diesel_mv:top:active": [0.844727, 0.375977, 0.874023, 0.405273], "m:gt_diesel_mv:top:active:0": [0.875977, 0.375977, 0.905273, 0.405273], "m:gt_diesel_mv:top:active:1": [0.907227, 0.375977, 0.936523, 0.405273], "m:gt_diesel_mv:top:active:2": [0.938477, 0.375977, 0.967773, 0.405273], "m:gt_diesel_mv:top:active:3": [0.969727, 0.375977, 0.999023, 0.405273], "m:gt_diesel_mv:item": [0.625977, 0.375977, 0.655273, 0.405273], "m:gt_diesel_hv:side": [977e-6, 0.407227, 0.030273, 0.436523], "m:gt_diesel_hv:front": [0.032227, 0.407227, 0.061523, 0.436523], "m:gt_diesel_hv:front:active": [0.063477, 0.407227, 0.092773, 0.436523], "m:gt_diesel_hv:front:active:0": [0.094727, 0.407227, 0.124023, 0.436523], "m:gt_diesel_hv:front:active:1": [0.125977, 0.407227, 0.155273, 0.436523], "m:gt_diesel_hv:front:active:2": [0.157227, 0.407227, 0.186523, 0.436523], "m:gt_diesel_hv:front:active:3": [0.188477, 0.407227, 0.217773, 0.436523], "m:gt_diesel_hv:top": [0.219727, 0.407227, 0.249023, 0.436523], "m:gt_diesel_hv:top:active": [0.250977, 0.407227, 0.280273, 0.436523], "m:gt_diesel_hv:top:active:0": [0.282227, 0.407227, 0.311523, 0.436523], "m:gt_diesel_hv:top:active:1": [0.313477, 0.407227, 0.342773, 0.436523], "m:gt_diesel_hv:top:active:2": [0.344727, 0.407227, 0.374023, 0.436523], "m:gt_diesel_hv:top:active:3": [0.375977, 0.407227, 0.405273, 0.436523], "m:gt_diesel_hv:item": [0.032227, 0.407227, 0.061523, 0.436523], "m:gt_gas_turbine_mv:side": [0.407227, 0.407227, 0.436523, 0.436523], "m:gt_gas_turbine_mv:front": [0.438477, 0.407227, 0.467773, 0.436523], "m:gt_gas_turbine_mv:front:active": [0.469727, 0.407227, 0.499023, 0.436523], "m:gt_gas_turbine_mv:front:active:0": [0.500977, 0.407227, 0.530273, 0.436523], "m:gt_gas_turbine_mv:front:active:1": [0.532227, 0.407227, 0.561523, 0.436523], "m:gt_gas_turbine_mv:front:active:2": [0.563477, 0.407227, 0.592773, 0.436523], "m:gt_gas_turbine_mv:front:active:3": [0.594727, 0.407227, 0.624023, 0.436523], "m:gt_gas_turbine_mv:top": [0.625977, 0.407227, 0.655273, 0.436523], "m:gt_gas_turbine_mv:item": [0.438477, 0.407227, 0.467773, 0.436523], "m:chest:side": [0.657227, 0.407227, 0.686523, 0.436523], "m:chest:front": [0.688477, 0.407227, 0.717773, 0.436523], "m:chest:top": [0.719727, 0.407227, 0.749023, 0.436523], "m:chest:item": [0.688477, 0.407227, 0.717773, 0.436523], "m:battery_buffer:side": [0.750977, 0.407227, 0.780273, 0.436523], "m:battery_buffer:front": [0.782227, 0.407227, 0.811523, 0.436523], "m:battery_buffer:top": [0.813477, 0.407227, 0.842773, 0.436523], "m:battery_buffer:item": [0.782227, 0.407227, 0.811523, 0.436523], "m:gt_battery_mv:side": [0.844727, 0.407227, 0.874023, 0.436523], "m:gt_battery_mv:front": [0.875977, 0.407227, 0.905273, 0.436523], "m:gt_battery_mv:top": [0.907227, 0.407227, 0.936523, 0.436523], "m:gt_battery_mv:item": [0.875977, 0.407227, 0.905273, 0.436523], "m:gt_transformer_mvlv:side": [0.938477, 0.407227, 0.967773, 0.436523], "m:gt_transformer_mvlv:front": [0.969727, 0.407227, 0.999023, 0.436523], "m:gt_transformer_mvlv:top": [977e-6, 0.438477, 0.030273, 0.467773], "m:gt_transformer_mvlv:item": [0.969727, 0.407227, 0.999023, 0.436523], "m:gt_tank:side": [0.032227, 0.438477, 0.061523, 0.467773], "m:gt_tank:front": [0.063477, 0.438477, 0.092773, 0.467773], "m:gt_tank:top": [0.094727, 0.438477, 0.124023, 0.467773], "m:gt_tank:item": [0.063477, 0.438477, 0.092773, 0.467773], "m:gt_drawer:side": [0.125977, 0.438477, 0.155273, 0.467773], "m:gt_drawer:front": [0.157227, 0.438477, 0.186523, 0.467773], "m:gt_drawer:top": [0.188477, 0.438477, 0.217773, 0.467773], "m:gt_drawer:item": [0.157227, 0.438477, 0.186523, 0.467773], "m:stone_furnace:side": [0.219727, 0.438477, 0.249023, 0.467773], "m:stone_furnace:front": [0.250977, 0.438477, 0.280273, 0.467773], "m:stone_furnace:front:active": [0.282227, 0.438477, 0.311523, 0.467773], "m:stone_furnace:top": [0.313477, 0.438477, 0.342773, 0.467773], "m:stone_furnace:item": [0.250977, 0.438477, 0.280273, 0.467773], "m:mc_bench:side": [0.344727, 0.438477, 0.374023, 0.467773], "m:mc_bench:front": [0.375977, 0.438477, 0.405273, 0.467773], "m:mc_bench:top": [0.407227, 0.438477, 0.436523, 0.467773], "m:mc_bench:item": [0.375977, 0.438477, 0.405273, 0.467773], "m:mc_nether_portal:side": [0.438477, 0.438477, 0.467773, 0.467773], "m:mc_nether_portal:front": [0.469727, 0.438477, 0.499023, 0.467773], "m:mc_nether_portal:top": [0.500977, 0.438477, 0.530273, 0.467773], "m:mc_nether_portal:item": [0.469727, 0.438477, 0.499023, 0.467773], "m:mc_garden_portal:side": [0.532227, 0.438477, 0.561523, 0.467773], "m:mc_garden_portal:front": [0.563477, 0.438477, 0.592773, 0.467773], "m:mc_garden_portal:top": [0.594727, 0.438477, 0.624023, 0.467773], "m:mc_garden_portal:item": [0.563477, 0.438477, 0.592773, 0.467773], "m:mc_drawer_1:side": [0.625977, 0.438477, 0.655273, 0.467773], "m:mc_drawer_1:front": [0.657227, 0.438477, 0.686523, 0.467773], "m:mc_drawer_1:top": [0.688477, 0.438477, 0.717773, 0.467773], "m:mc_drawer_1:item": [0.657227, 0.438477, 0.686523, 0.467773], "m:mc_drawer_2:side": [0.719727, 0.438477, 0.749023, 0.467773], "m:mc_drawer_2:front": [0.750977, 0.438477, 0.780273, 0.467773], "m:mc_drawer_2:top": [0.782227, 0.438477, 0.811523, 0.467773], "m:mc_drawer_2:item": [0.750977, 0.438477, 0.780273, 0.467773], "m:mc_drawer_4:side": [0.813477, 0.438477, 0.842773, 0.467773], "m:mc_drawer_4:front": [0.844727, 0.438477, 0.874023, 0.467773], "m:mc_drawer_4:top": [0.875977, 0.438477, 0.905273, 0.467773], "m:mc_drawer_4:item": [0.844727, 0.438477, 0.874023, 0.467773], "m:mc_gold_tank:side": [0.907227, 0.438477, 0.936523, 0.467773], "m:mc_gold_tank:front": [0.938477, 0.438477, 0.967773, 0.467773], "m:mc_gold_tank:top": [0.969727, 0.438477, 0.999023, 0.467773], "m:mc_gold_tank:item": [0.938477, 0.438477, 0.967773, 0.467773], "m:mc_glass_tank:side": [977e-6, 0.469727, 0.030273, 0.499023], "m:mc_glass_tank:front": [0.032227, 0.469727, 0.061523, 0.499023], "m:mc_glass_tank:top": [0.063477, 0.469727, 0.092773, 0.499023], "m:mc_glass_tank:item": [0.032227, 0.469727, 0.061523, 0.499023], "m:mc_cauldron:side": [0.094727, 0.469727, 0.124023, 0.499023], "m:mc_cauldron:front": [0.125977, 0.469727, 0.155273, 0.499023], "m:mc_cauldron:top": [0.157227, 0.469727, 0.186523, 0.499023], "m:mc_cauldron:item": [0.125977, 0.469727, 0.155273, 0.499023], "m:mc_trash_item:side": [0.188477, 0.469727, 0.217773, 0.499023], "m:mc_trash_item:front": [0.219727, 0.469727, 0.249023, 0.499023], "m:mc_trash_item:top": [0.250977, 0.469727, 0.280273, 0.499023], "m:mc_trash_item:item": [0.219727, 0.469727, 0.249023, 0.499023], "m:mc_trash_fluid:side": [0.282227, 0.469727, 0.311523, 0.499023], "m:mc_trash_fluid:front": [0.313477, 0.469727, 0.342773, 0.499023], "m:mc_trash_fluid:top": [0.344727, 0.469727, 0.374023, 0.499023], "m:mc_trash_fluid:item": [0.313477, 0.469727, 0.342773, 0.499023], "m:mc_beehouse:side": [0.375977, 0.469727, 0.405273, 0.499023], "m:mc_beehouse:front": [0.407227, 0.469727, 0.436523, 0.499023], "m:mc_beehouse:top": [0.438477, 0.469727, 0.467773, 0.499023], "m:mc_beehouse:item": [0.407227, 0.469727, 0.436523, 0.499023], "m:mc_pattern_chest:side": [0.469727, 0.469727, 0.499023, 0.499023], "m:mc_pattern_chest:front": [0.500977, 0.469727, 0.530273, 0.499023], "m:mc_pattern_chest:top": [0.532227, 0.469727, 0.561523, 0.499023], "m:mc_pattern_chest:item": [0.500977, 0.469727, 0.530273, 0.499023], "m:mc_tinker_table:side": [0.563477, 0.469727, 0.592773, 0.499023], "m:mc_tinker_table:front": [0.594727, 0.469727, 0.624023, 0.499023], "m:mc_tinker_table:top": [0.625977, 0.469727, 0.655273, 0.499023], "m:mc_tinker_table:item": [0.594727, 0.469727, 0.624023, 0.499023], "m:mc_stencil_table:side": [0.657227, 0.469727, 0.686523, 0.499023], "m:mc_stencil_table:front": [0.688477, 0.469727, 0.717773, 0.499023], "m:mc_stencil_table:top": [0.719727, 0.469727, 0.749023, 0.499023], "m:mc_stencil_table:item": [0.688477, 0.469727, 0.717773, 0.499023], "m:mc_part_builder:side": [0.750977, 0.469727, 0.780273, 0.499023], "m:mc_part_builder:front": [0.782227, 0.469727, 0.811523, 0.499023], "m:mc_part_builder:top": [0.813477, 0.469727, 0.842773, 0.499023], "m:mc_part_builder:item": [0.782227, 0.469727, 0.811523, 0.499023], "m:mc_tool_station:side": [0.844727, 0.469727, 0.874023, 0.499023], "m:mc_tool_station:front": [0.875977, 0.469727, 0.905273, 0.499023], "m:mc_tool_station:top": [0.907227, 0.469727, 0.936523, 0.499023], "m:mc_tool_station:item": [0.875977, 0.469727, 0.905273, 0.499023], "m:mc_carpenter:side": [0.938477, 0.469727, 0.967773, 0.499023], "m:mc_carpenter:front": [0.969727, 0.469727, 0.999023, 0.499023], "m:mc_carpenter:top": [977e-6, 0.500977, 0.030273, 0.530273], "m:mc_carpenter:item": [0.969727, 0.469727, 0.999023, 0.499023], "m:gt_amplifab_lv:side": [0.032227, 0.500977, 0.061523, 0.530273], "m:gt_amplifab_lv:front": [0.063477, 0.500977, 0.092773, 0.530273], "m:gt_amplifab_lv:front:active": [0.094727, 0.500977, 0.124023, 0.530273], "m:gt_amplifab_lv:top": [0.125977, 0.500977, 0.155273, 0.530273], "m:gt_amplifab_lv:item": [0.063477, 0.500977, 0.092773, 0.530273], "m:gt_arc_furnace_lv:side": [0.157227, 0.500977, 0.186523, 0.530273], "m:gt_arc_furnace_lv:side:active": [0.188477, 0.500977, 0.217773, 0.530273], "m:gt_arc_furnace_lv:front": [0.219727, 0.500977, 0.249023, 0.530273], "m:gt_arc_furnace_lv:front:active": [0.250977, 0.500977, 0.280273, 0.530273], "m:gt_arc_furnace_lv:top": [0.282227, 0.500977, 0.311523, 0.530273], "m:gt_arc_furnace_lv:item": [0.219727, 0.500977, 0.249023, 0.530273], "m:gt_chemical_bath_lv:side": [0.313477, 0.500977, 0.342773, 0.530273], "m:gt_chemical_bath_lv:side:active": [0.344727, 0.500977, 0.374023, 0.530273], "m:gt_chemical_bath_lv:front": [0.375977, 0.500977, 0.405273, 0.530273], "m:gt_chemical_bath_lv:front:active": [0.407227, 0.500977, 0.436523, 0.530273], "m:gt_chemical_bath_lv:top": [0.438477, 0.500977, 0.467773, 0.530273], "m:gt_chemical_bath_lv:item": [0.375977, 0.500977, 0.405273, 0.530273], "m:gt_electric_oven_lv:side": [0.469727, 0.500977, 0.499023, 0.530273], "m:gt_electric_oven_lv:front": [0.500977, 0.500977, 0.530273, 0.530273], "m:gt_electric_oven_lv:front:active": [0.532227, 0.500977, 0.561523, 0.530273], "m:gt_electric_oven_lv:top": [0.563477, 0.500977, 0.592773, 0.530273], "m:gt_electric_oven_lv:top:active": [0.594727, 0.500977, 0.624023, 0.530273], "m:gt_electric_oven_lv:item": [0.500977, 0.500977, 0.530273, 0.530273], "m:gt_electromagnetic_separator_lv:side": [0.625977, 0.500977, 0.655273, 0.530273], "m:gt_electromagnetic_separator_lv:front": [0.657227, 0.500977, 0.686523, 0.530273], "m:gt_electromagnetic_separator_lv:front:active": [0.688477, 0.500977, 0.717773, 0.530273], "m:gt_electromagnetic_separator_lv:front:active:0": [0.719727, 0.500977, 0.749023, 0.530273], "m:gt_electromagnetic_separator_lv:front:active:1": [0.750977, 0.500977, 0.780273, 0.530273], "m:gt_electromagnetic_separator_lv:front:active:2": [0.782227, 0.500977, 0.811523, 0.530273], "m:gt_electromagnetic_separator_lv:front:active:3": [0.813477, 0.500977, 0.842773, 0.530273], "m:gt_electromagnetic_separator_lv:top": [0.844727, 0.500977, 0.874023, 0.530273], "m:gt_electromagnetic_separator_lv:top:active": [0.875977, 0.500977, 0.905273, 0.530273], "m:gt_electromagnetic_separator_lv:item": [0.657227, 0.500977, 0.686523, 0.530273], "m:gt_extruder_lv:side": [0.907227, 0.500977, 0.936523, 0.530273], "m:gt_extruder_lv:front": [0.938477, 0.500977, 0.967773, 0.530273], "m:gt_extruder_lv:front:active": [0.969727, 0.500977, 0.999023, 0.530273], "m:gt_extruder_lv:top": [977e-6, 0.532227, 0.030273, 0.561523], "m:gt_extruder_lv:top:active": [0.032227, 0.532227, 0.061523, 0.561523], "m:gt_extruder_lv:item": [0.938477, 0.500977, 0.967773, 0.530273], "m:gt_fermenter_lv:side": [0.063477, 0.532227, 0.092773, 0.561523], "m:gt_fermenter_lv:side:active": [0.094727, 0.532227, 0.124023, 0.561523], "m:gt_fermenter_lv:front": [0.125977, 0.532227, 0.155273, 0.561523], "m:gt_fermenter_lv:front:active": [0.157227, 0.532227, 0.186523, 0.561523], "m:gt_fermenter_lv:top": [0.188477, 0.532227, 0.217773, 0.561523], "m:gt_fermenter_lv:item": [0.125977, 0.532227, 0.155273, 0.561523], "m:gt_fluid_heater_lv:side": [0.219727, 0.532227, 0.249023, 0.561523], "m:gt_fluid_heater_lv:side:active": [0.250977, 0.532227, 0.280273, 0.561523], "m:gt_fluid_heater_lv:front": [0.282227, 0.532227, 0.311523, 0.561523], "m:gt_fluid_heater_lv:front:active": [0.313477, 0.532227, 0.342773, 0.561523], "m:gt_fluid_heater_lv:top": [0.344727, 0.532227, 0.374023, 0.561523], "m:gt_fluid_heater_lv:top:active": [0.375977, 0.532227, 0.405273, 0.561523], "m:gt_fluid_heater_lv:item": [0.282227, 0.532227, 0.311523, 0.561523], "m:gt_gas_turbine_lv:side": [0.407227, 0.532227, 0.436523, 0.561523], "m:gt_gas_turbine_lv:front": [0.438477, 0.532227, 0.467773, 0.561523], "m:gt_gas_turbine_lv:front:active": [0.469727, 0.532227, 0.499023, 0.561523], "m:gt_gas_turbine_lv:front:active:0": [0.500977, 0.532227, 0.530273, 0.561523], "m:gt_gas_turbine_lv:front:active:1": [0.532227, 0.532227, 0.561523, 0.561523], "m:gt_gas_turbine_lv:front:active:2": [0.563477, 0.532227, 0.592773, 0.561523], "m:gt_gas_turbine_lv:front:active:3": [0.594727, 0.532227, 0.624023, 0.561523], "m:gt_gas_turbine_lv:top": [0.625977, 0.532227, 0.655273, 0.561523], "m:gt_gas_turbine_lv:item": [0.438477, 0.532227, 0.467773, 0.561523], "m:gt_microtransmitter_hv:side": [0.657227, 0.532227, 0.686523, 0.561523], "m:gt_microtransmitter_hv:side:active": [0.688477, 0.532227, 0.717773, 0.561523], "m:gt_microtransmitter_hv:side:active:0": [0.719727, 0.532227, 0.749023, 0.561523], "m:gt_microtransmitter_hv:side:active:1": [0.750977, 0.532227, 0.780273, 0.561523], "m:gt_microtransmitter_hv:side:active:2": [0.782227, 0.532227, 0.811523, 0.561523], "m:gt_microtransmitter_hv:side:active:3": [0.813477, 0.532227, 0.842773, 0.561523], "m:gt_microtransmitter_hv:front": [0.844727, 0.532227, 0.874023, 0.561523], "m:gt_microtransmitter_hv:front:active": [0.875977, 0.532227, 0.905273, 0.561523], "m:gt_microtransmitter_hv:front:active:0": [0.907227, 0.532227, 0.936523, 0.561523], "m:gt_microtransmitter_hv:front:active:1": [0.938477, 0.532227, 0.967773, 0.561523], "m:gt_microtransmitter_hv:front:active:2": [0.969727, 0.532227, 0.999023, 0.561523], "m:gt_microtransmitter_hv:front:active:3": [977e-6, 0.563477, 0.030273, 0.592773], "m:gt_microtransmitter_hv:top": [0.032227, 0.563477, 0.061523, 0.592773], "m:gt_microtransmitter_hv:top:active": [0.063477, 0.563477, 0.092773, 0.592773], "m:gt_microtransmitter_hv:top:active:0": [0.094727, 0.563477, 0.124023, 0.592773], "m:gt_microtransmitter_hv:top:active:1": [0.125977, 0.563477, 0.155273, 0.592773], "m:gt_microtransmitter_hv:top:active:2": [0.157227, 0.563477, 0.186523, 0.592773], "m:gt_microtransmitter_hv:top:active:3": [0.188477, 0.563477, 0.217773, 0.592773], "m:gt_microtransmitter_hv:item": [0.844727, 0.532227, 0.874023, 0.561523], "m:gt_printer_lv:side": [0.219727, 0.563477, 0.249023, 0.592773], "m:gt_printer_lv:front": [0.250977, 0.563477, 0.280273, 0.592773], "m:gt_printer_lv:front:active": [0.282227, 0.563477, 0.311523, 0.592773], "m:gt_printer_lv:top": [0.313477, 0.563477, 0.342773, 0.592773], "m:gt_printer_lv:item": [0.250977, 0.563477, 0.280273, 0.592773], "m:gt_recycler_lv:side": [0.344727, 0.563477, 0.374023, 0.592773], "m:gt_recycler_lv:side:active": [0.375977, 0.563477, 0.405273, 0.592773], "m:gt_recycler_lv:front": [0.407227, 0.563477, 0.436523, 0.592773], "m:gt_recycler_lv:front:active": [0.438477, 0.563477, 0.467773, 0.592773], "m:gt_recycler_lv:top": [0.469727, 0.563477, 0.499023, 0.592773], "m:gt_recycler_lv:top:active": [0.500977, 0.563477, 0.530273, 0.592773], "m:gt_recycler_lv:item": [0.407227, 0.563477, 0.436523, 0.592773], "m:gt_rock_breaker_lv:side": [0.532227, 0.563477, 0.561523, 0.592773], "m:gt_rock_breaker_lv:front": [0.563477, 0.563477, 0.592773, 0.592773], "m:gt_rock_breaker_lv:front:active": [0.594727, 0.563477, 0.624023, 0.592773], "m:gt_rock_breaker_lv:front:active:0": [0.625977, 0.563477, 0.655273, 0.592773], "m:gt_rock_breaker_lv:front:active:1": [0.657227, 0.563477, 0.686523, 0.592773], "m:gt_rock_breaker_lv:front:active:2": [0.688477, 0.563477, 0.717773, 0.592773], "m:gt_rock_breaker_lv:front:active:3": [0.719727, 0.563477, 0.749023, 0.592773], "m:gt_rock_breaker_lv:top": [0.750977, 0.563477, 0.780273, 0.592773], "m:gt_rock_breaker_lv:item": [0.563477, 0.563477, 0.592773, 0.592773], "m:gt_scanner_lv:side": [0.782227, 0.563477, 0.811523, 0.592773], "m:gt_scanner_lv:front": [0.813477, 0.563477, 0.842773, 0.592773], "m:gt_scanner_lv:front:active": [0.844727, 0.563477, 0.874023, 0.592773], "m:gt_scanner_lv:top": [0.875977, 0.563477, 0.905273, 0.592773], "m:gt_scanner_lv:item": [0.813477, 0.563477, 0.842773, 0.592773], "m:gt_thermal_centrifuge_lv:side": [0.907227, 0.563477, 0.936523, 0.592773], "m:gt_thermal_centrifuge_lv:front": [0.938477, 0.563477, 0.967773, 0.592773], "m:gt_thermal_centrifuge_lv:front:active": [0.969727, 0.563477, 0.999023, 0.592773], "m:gt_thermal_centrifuge_lv:top": [977e-6, 0.594727, 0.030273, 0.624023], "m:gt_thermal_centrifuge_lv:item": [0.938477, 0.563477, 0.967773, 0.592773], "m:gt_unboxinator_lv:side": [0.032227, 0.594727, 0.061523, 0.624023], "m:gt_unboxinator_lv:front": [0.063477, 0.594727, 0.092773, 0.624023], "m:gt_unboxinator_lv:front:active": [0.094727, 0.594727, 0.124023, 0.624023], "m:gt_unboxinator_lv:top": [0.125977, 0.594727, 0.155273, 0.624023], "m:gt_unboxinator_lv:item": [0.063477, 0.594727, 0.092773, 0.624023], "m:gt_wireless_charger:side": [0.157227, 0.594727, 0.186523, 0.624023], "m:gt_wireless_charger:front": [0.188477, 0.594727, 0.217773, 0.624023], "m:gt_wireless_charger:front:active": [0.219727, 0.594727, 0.249023, 0.624023], "m:gt_wireless_charger:front:active:0": [0.250977, 0.594727, 0.280273, 0.624023], "m:gt_wireless_charger:front:active:1": [0.282227, 0.594727, 0.311523, 0.624023], "m:gt_wireless_charger:front:active:2": [0.313477, 0.594727, 0.342773, 0.624023], "m:gt_wireless_charger:front:active:3": [0.344727, 0.594727, 0.374023, 0.624023], "m:gt_wireless_charger:front:active:4": [0.375977, 0.594727, 0.405273, 0.624023], "m:gt_wireless_charger:front:active:5": [0.407227, 0.594727, 0.436523, 0.624023], "m:gt_wireless_charger:front:active:6": [0.438477, 0.594727, 0.467773, 0.624023], "m:gt_wireless_charger:front:active:7": [0.469727, 0.594727, 0.499023, 0.624023], "m:gt_wireless_charger:front:active:8": [0.500977, 0.594727, 0.530273, 0.624023], "m:gt_wireless_charger:front:active:9": [0.532227, 0.594727, 0.561523, 0.624023], "m:gt_wireless_charger:front:active:10": [0.563477, 0.594727, 0.592773, 0.624023], "m:gt_wireless_charger:front:active:11": [0.594727, 0.594727, 0.624023, 0.624023], "m:gt_wireless_charger:front:active:12": [0.625977, 0.594727, 0.655273, 0.624023], "m:gt_wireless_charger:front:active:13": [0.657227, 0.594727, 0.686523, 0.624023], "m:gt_wireless_charger:front:active:14": [0.688477, 0.594727, 0.717773, 0.624023], "m:gt_wireless_charger:front:active:15": [0.719727, 0.594727, 0.749023, 0.624023], "m:gt_wireless_charger:top": [0.750977, 0.594727, 0.780273, 0.624023], "m:gt_wireless_charger:item": [0.188477, 0.594727, 0.217773, 0.624023], "mb:brick_blast_furnace:body": [0.782227, 0.594727, 0.811523, 0.624023], "mb:brick_blast_furnace:ctrl": [0.813477, 0.594727, 0.842773, 0.624023], "mb:brick_blast_furnace:ctrl:active": [0.844727, 0.594727, 0.874023, 0.624023], "mb:coke_oven:body": [0.875977, 0.594727, 0.905273, 0.624023], "mb:coke_oven:ctrl": [0.907227, 0.594727, 0.936523, 0.624023], "mb:coke_oven:ctrl:active": [0.938477, 0.594727, 0.967773, 0.624023], "mb:gt_ebf:body": [0.969727, 0.594727, 0.999023, 0.624023], "mb:gt_ebf:ctrl": [977e-6, 0.625977, 0.030273, 0.655273], "mb:gt_ebf:ctrl:active": [0.032227, 0.625977, 0.061523, 0.655273], "mb:gt_ebf:coil": [0.063477, 0.625977, 0.092773, 0.655273], "mb:gt_cleanroom:body": [0.094727, 0.625977, 0.124023, 0.655273], "mb:gt_cleanroom:ctrl": [0.125977, 0.625977, 0.155273, 0.655273], "mb:gt_cleanroom:ctrl:active": [0.157227, 0.625977, 0.186523, 0.655273], "mb:gt_cleanroom:ctrl:active:0": [0.188477, 0.625977, 0.217773, 0.655273], "mb:gt_cleanroom:ctrl:active:1": [0.219727, 0.625977, 0.249023, 0.655273], "mb:gt_cleanroom:ctrl:active:2": [0.250977, 0.625977, 0.280273, 0.655273], "mb:gt_cleanroom:ctrl:active:3": [0.282227, 0.625977, 0.311523, 0.655273], "mb:gt_steam_grinder:body": [0.313477, 0.625977, 0.342773, 0.655273], "mb:gt_steam_grinder:ctrl": [0.344727, 0.625977, 0.374023, 0.655273], "mb:gt_steam_grinder:ctrl:active": [0.375977, 0.625977, 0.405273, 0.655273], "mb:gt_rc_tank:body": [0.407227, 0.625977, 0.436523, 0.655273], "mb:gt_rc_tank:ctrl": [0.438477, 0.625977, 0.467773, 0.655273], "mb:mc_smeltery:body": [0.469727, 0.625977, 0.499023, 0.655273], "mb:mc_smeltery:ctrl": [0.500977, 0.625977, 0.530273, 0.655273], "mb:mc_smeltery:ctrl:active": [0.532227, 0.625977, 0.561523, 0.655273], "mb:mc_rc_water_tank:body": [0.563477, 0.625977, 0.592773, 0.655273], "mb:mc_rc_water_tank:ctrl": [0.594727, 0.625977, 0.624023, 0.655273], "mb:mc_rc_water_tank:top": [0.625977, 0.625977, 0.655273, 0.655273], "vanilla:dchest_front_l": [0.657227, 0.625977, 0.686523, 0.655273], "vanilla:dchest_front_r": [0.688477, 0.625977, 0.717773, 0.655273], "vanilla:dchest_top_l": [0.719727, 0.625977, 0.749023, 0.655273], "vanilla:dchest_top_r": [0.750977, 0.625977, 0.780273, 0.655273], "vanilla:chest_side": [0.782227, 0.625977, 0.811523, 0.655273], "pipe:item": [0.813477, 0.625977, 0.842773, 0.655273], "pipe:fluid": [0.844727, 0.625977, 0.874023, 0.655273], "pipe:power": [0.875977, 0.625977, 0.905273, 0.655273], "mc:fire_layer_0": [0.907227, 0.625977, 0.936523, 0.655273], "mc:fire_layer_0:0": [0.938477, 0.625977, 0.967773, 0.655273], "mc:fire_layer_0:1": [0.969727, 0.625977, 0.999023, 0.655273], "mc:fire_layer_0:2": [977e-6, 0.657227, 0.030273, 0.686523], "mc:fire_layer_0:3": [0.032227, 0.657227, 0.061523, 0.686523], "mc:fire_layer_0:4": [0.063477, 0.657227, 0.092773, 0.686523], "mc:fire_layer_0:5": [0.094727, 0.657227, 0.124023, 0.686523], "mc:fire_layer_0:6": [0.125977, 0.657227, 0.155273, 0.686523], "mc:fire_layer_0:7": [0.157227, 0.657227, 0.186523, 0.686523], "mc:fire_layer_0:8": [0.188477, 0.657227, 0.217773, 0.686523], "mc:fire_layer_0:9": [0.219727, 0.657227, 0.249023, 0.686523], "mc:fire_layer_0:10": [0.250977, 0.657227, 0.280273, 0.686523], "mc:fire_layer_0:11": [0.282227, 0.657227, 0.311523, 0.686523], "mc:fire_layer_0:12": [0.313477, 0.657227, 0.342773, 0.686523], "mc:fire_layer_0:13": [0.344727, 0.657227, 0.374023, 0.686523], "mc:fire_layer_0:14": [0.375977, 0.657227, 0.405273, 0.686523], "mc:fire_layer_0:15": [0.407227, 0.657227, 0.436523, 0.686523], "mc:fire_layer_0:16": [0.438477, 0.657227, 0.467773, 0.686523], "mc:fire_layer_0:17": [0.469727, 0.657227, 0.499023, 0.686523], "mc:fire_layer_0:18": [0.500977, 0.657227, 0.530273, 0.686523], "mc:fire_layer_0:19": [0.532227, 0.657227, 0.561523, 0.686523], "mc:fire_layer_0:20": [0.563477, 0.657227, 0.592773, 0.686523], "mc:fire_layer_0:21": [0.594727, 0.657227, 0.624023, 0.686523], "mc:fire_layer_0:22": [0.625977, 0.657227, 0.655273, 0.686523], "mc:fire_layer_0:23": [0.657227, 0.657227, 0.686523, 0.686523], "mc:fire_layer_0:24": [0.688477, 0.657227, 0.717773, 0.686523], "mc:fire_layer_0:25": [0.719727, 0.657227, 0.749023, 0.686523], "mc:fire_layer_0:26": [0.750977, 0.657227, 0.780273, 0.686523], "mc:fire_layer_0:27": [0.782227, 0.657227, 0.811523, 0.686523], "mc:fire_layer_0:28": [0.813477, 0.657227, 0.842773, 0.686523], "mc:fire_layer_0:29": [0.844727, 0.657227, 0.874023, 0.686523], "mc:fire_layer_0:30": [0.875977, 0.657227, 0.905273, 0.686523], "mc:fire_layer_0:31": [0.907227, 0.657227, 0.936523, 0.686523], "mc:lava_still": [0.938477, 0.657227, 0.967773, 0.686523], "mc:lava_still:0": [0.969727, 0.657227, 0.999023, 0.686523], "mc:lava_still:1": [977e-6, 0.688477, 0.030273, 0.717773], "mc:lava_still:2": [0.032227, 0.688477, 0.061523, 0.717773], "mc:lava_still:3": [0.063477, 0.688477, 0.092773, 0.717773], "mc:lava_still:4": [0.094727, 0.688477, 0.124023, 0.717773], "mc:lava_still:5": [0.125977, 0.688477, 0.155273, 0.717773], "mc:lava_still:6": [0.157227, 0.688477, 0.186523, 0.717773], "mc:lava_still:7": [0.188477, 0.688477, 0.217773, 0.717773], "mc:lava_still:8": [0.219727, 0.688477, 0.249023, 0.717773], "mc:lava_still:9": [0.250977, 0.688477, 0.280273, 0.717773], "mc:lava_still:10": [0.282227, 0.688477, 0.311523, 0.717773], "mc:lava_still:11": [0.313477, 0.688477, 0.342773, 0.717773], "mc:lava_still:12": [0.344727, 0.688477, 0.374023, 0.717773], "mc:lava_still:13": [0.375977, 0.688477, 0.405273, 0.717773], "mc:lava_still:14": [0.407227, 0.688477, 0.436523, 0.717773], "mc:lava_still:15": [0.438477, 0.688477, 0.467773, 0.717773], "mc:lava_still:16": [0.469727, 0.688477, 0.499023, 0.717773], "mc:lava_still:17": [0.500977, 0.688477, 0.530273, 0.717773], "mc:lava_still:18": [0.532227, 0.688477, 0.561523, 0.717773], "mc:lava_still:19": [0.563477, 0.688477, 0.592773, 0.717773], "mc:portal": [0.594727, 0.688477, 0.624023, 0.717773], "mc:portal:0": [0.625977, 0.688477, 0.655273, 0.717773], "mc:portal:1": [0.657227, 0.688477, 0.686523, 0.717773], "mc:portal:2": [0.688477, 0.688477, 0.717773, 0.717773], "mc:portal:3": [0.719727, 0.688477, 0.749023, 0.717773], "mc:portal:4": [0.750977, 0.688477, 0.780273, 0.717773], "mc:portal:5": [0.782227, 0.688477, 0.811523, 0.717773], "mc:portal:6": [0.813477, 0.688477, 0.842773, 0.717773], "mc:portal:7": [0.844727, 0.688477, 0.874023, 0.717773], "mc:portal:8": [0.875977, 0.688477, 0.905273, 0.717773], "mc:portal:9": [0.907227, 0.688477, 0.936523, 0.717773], "mc:portal:10": [0.938477, 0.688477, 0.967773, 0.717773], "mc:portal:11": [0.969727, 0.688477, 0.999023, 0.717773], "mc:portal:12": [977e-6, 0.719727, 0.030273, 0.749023], "mc:portal:13": [0.032227, 0.719727, 0.061523, 0.749023], "mc:portal:14": [0.063477, 0.719727, 0.092773, 0.749023], "mc:portal:15": [0.094727, 0.719727, 0.124023, 0.749023], "mc:portal:16": [0.125977, 0.719727, 0.155273, 0.749023], "mc:portal:17": [0.157227, 0.719727, 0.186523, 0.749023], "mc:portal:18": [0.188477, 0.719727, 0.217773, 0.749023], "mc:portal:19": [0.219727, 0.719727, 0.249023, 0.749023], "mc:portal:20": [0.250977, 0.719727, 0.280273, 0.749023], "mc:portal:21": [0.282227, 0.719727, 0.311523, 0.749023], "mc:portal:22": [0.313477, 0.719727, 0.342773, 0.749023], "mc:portal:23": [0.344727, 0.719727, 0.374023, 0.749023], "mc:portal:24": [0.375977, 0.719727, 0.405273, 0.749023], "mc:portal:25": [0.407227, 0.719727, 0.436523, 0.749023], "mc:portal:26": [0.438477, 0.719727, 0.467773, 0.749023], "mc:portal:27": [0.469727, 0.719727, 0.499023, 0.749023], "mc:portal:28": [0.500977, 0.719727, 0.530273, 0.749023], "mc:portal:29": [0.532227, 0.719727, 0.561523, 0.749023], "mc:portal:30": [0.563477, 0.719727, 0.592773, 0.749023], "mc:portal:31": [0.594727, 0.719727, 0.624023, 0.749023], "mc:water_still": [0.625977, 0.719727, 0.655273, 0.749023], "mc:water_still:0": [0.657227, 0.719727, 0.686523, 0.749023], "mc:water_still:1": [0.688477, 0.719727, 0.717773, 0.749023], "mc:water_still:2": [0.719727, 0.719727, 0.749023, 0.749023], "mc:water_still:3": [0.750977, 0.719727, 0.780273, 0.749023], "mc:water_still:4": [0.782227, 0.719727, 0.811523, 0.749023], "mc:water_still:5": [0.813477, 0.719727, 0.842773, 0.749023], "mc:water_still:6": [0.844727, 0.719727, 0.874023, 0.749023], "mc:water_still:7": [0.875977, 0.719727, 0.905273, 0.749023], "mc:water_still:8": [0.907227, 0.719727, 0.936523, 0.749023], "mc:water_still:9": [0.938477, 0.719727, 0.967773, 0.749023], "mc:water_still:10": [0.969727, 0.719727, 0.999023, 0.749023], "mc:water_still:11": [977e-6, 0.750977, 0.030273, 0.780273], "mc:water_still:12": [0.032227, 0.750977, 0.061523, 0.780273], "mc:water_still:13": [0.063477, 0.750977, 0.092773, 0.780273], "mc:water_still:14": [0.094727, 0.750977, 0.124023, 0.780273], "mc:water_still:15": [0.125977, 0.750977, 0.155273, 0.780273], "mc:water_still:16": [0.157227, 0.750977, 0.186523, 0.780273], "mc:water_still:17": [0.188477, 0.750977, 0.217773, 0.780273], "mc:water_still:18": [0.219727, 0.750977, 0.249023, 0.780273], "mc:water_still:19": [0.250977, 0.750977, 0.280273, 0.780273], "mc:water_still:20": [0.282227, 0.750977, 0.311523, 0.780273], "mc:water_still:21": [0.313477, 0.750977, 0.342773, 0.780273], "mc:water_still:22": [0.344727, 0.750977, 0.374023, 0.780273], "mc:water_still:23": [0.375977, 0.750977, 0.405273, 0.780273], "mc:water_still:24": [0.407227, 0.750977, 0.436523, 0.780273], "mc:water_still:25": [0.438477, 0.750977, 0.467773, 0.780273], "mc:water_still:26": [0.469727, 0.750977, 0.499023, 0.780273], "mc:water_still:27": [0.500977, 0.750977, 0.530273, 0.780273], "mc:water_still:28": [0.532227, 0.750977, 0.561523, 0.780273], "mc:water_still:29": [0.563477, 0.750977, 0.592773, 0.780273], "mc:water_still:30": [0.594727, 0.750977, 0.624023, 0.780273], "mc:water_still:31": [0.625977, 0.750977, 0.655273, 0.780273], "wood:chest:top0": [0.657227, 0.750977, 0.686523, 0.780273], "wood:chest:lid0": [0.688477, 0.750977, 0.717773, 0.780273], "wood:chest:front0": [0.719727, 0.750977, 0.749023, 0.780273], "wood:chest:rearLid0": [0.750977, 0.750977, 0.780273, 0.780273], "wood:chest:back0": [0.782227, 0.750977, 0.811523, 0.780273], "wood:chest:lidSide": [0.813477, 0.750977, 0.842773, 0.780273], "wood:chest:side": [0.844727, 0.750977, 0.874023, 0.780273], "wood:chest:lock": [0.875977, 0.750977, 0.905273, 0.780273], "wood:chest:lockSide": [0.907227, 0.750977, 0.936523, 0.780273], "wood:chest:lockTop": [0.938477, 0.750977, 0.967773, 0.780273], "wood:largeChest:top0": [0.969727, 0.750977, 0.999023, 0.780273], "wood:largeChest:lid0": [977e-6, 0.782227, 0.030273, 0.811523], "wood:largeChest:front0": [0.032227, 0.782227, 0.061523, 0.811523], "wood:largeChest:rearLid0": [0.063477, 0.782227, 0.092773, 0.811523], "wood:largeChest:back0": [0.094727, 0.782227, 0.124023, 0.811523], "wood:largeChest:top1": [0.125977, 0.782227, 0.155273, 0.811523], "wood:largeChest:lid1": [0.157227, 0.782227, 0.186523, 0.811523], "wood:largeChest:front1": [0.188477, 0.782227, 0.217773, 0.811523], "wood:largeChest:rearLid1": [0.219727, 0.782227, 0.249023, 0.811523], "wood:largeChest:back1": [0.250977, 0.782227, 0.280273, 0.811523], "wood:largeChest:lidSide": [0.282227, 0.782227, 0.311523, 0.811523], "wood:largeChest:side": [0.313477, 0.782227, 0.342773, 0.811523], "wood:largeChest:lock": [0.344727, 0.782227, 0.374023, 0.811523], "wood:largeChest:lockSide": [0.375977, 0.782227, 0.405273, 0.811523], "wood:largeChest:lockTop": [0.407227, 0.782227, 0.436523, 0.811523], "m:largeChest:top": [0.969727, 0.750977, 0.999023, 0.780273], "m:largeChest:side": [0.313477, 0.782227, 0.342773, 0.811523], "m:largeChest:front": [0.032227, 0.782227, 0.061523, 0.811523], "m:largeChest:item": [0.032227, 0.782227, 0.061523, 0.811523], "wood:mc_bench:top": [0.438477, 0.782227, 0.467773, 0.811523], "wood:mc_bench:front": [0.469727, 0.782227, 0.499023, 0.811523], "wood:mc_bench:side": [0.500977, 0.782227, 0.530273, 0.811523], "wood:mc_cauldron:top": [0.532227, 0.782227, 0.561523, 0.811523], "wood:mc_cauldron:side": [0.563477, 0.782227, 0.592773, 0.811523], "wood:mc_cauldron:inner": [0.594727, 0.782227, 0.624023, 0.811523], "wood:mc_cauldron:bottom": [0.625977, 0.782227, 0.655273, 0.811523], "wood:copperChest:top0": [0.657227, 0.782227, 0.686523, 0.811523], "wood:copperChest:lid0": [0.688477, 0.782227, 0.717773, 0.811523], "wood:copperChest:front0": [0.719727, 0.782227, 0.749023, 0.811523], "wood:copperChest:rearLid0": [0.750977, 0.782227, 0.780273, 0.811523], "wood:copperChest:back0": [0.782227, 0.782227, 0.811523, 0.811523], "wood:copperChest:lidSide": [0.813477, 0.782227, 0.842773, 0.811523], "wood:copperChest:side": [0.844727, 0.782227, 0.874023, 0.811523], "wood:copperChest:lock": [0.875977, 0.782227, 0.905273, 0.811523], "wood:copperChest:lockSide": [0.907227, 0.782227, 0.936523, 0.811523], "wood:copperChest:lockTop": [0.938477, 0.782227, 0.967773, 0.811523], "m:copperChest:top": [0.657227, 0.782227, 0.686523, 0.811523], "m:copperChest:side": [0.844727, 0.782227, 0.874023, 0.811523], "m:copperChest:front": [0.719727, 0.782227, 0.749023, 0.811523], "m:copperChest:item": [0.719727, 0.782227, 0.749023, 0.811523], "wood:ironChest:top0": [0.969727, 0.782227, 0.999023, 0.811523], "wood:ironChest:lid0": [977e-6, 0.813477, 0.030273, 0.842773], "wood:ironChest:front0": [0.032227, 0.813477, 0.061523, 0.842773], "wood:ironChest:rearLid0": [0.063477, 0.813477, 0.092773, 0.842773], "wood:ironChest:back0": [0.094727, 0.813477, 0.124023, 0.842773], "wood:ironChest:lidSide": [0.125977, 0.813477, 0.155273, 0.842773], "wood:ironChest:side": [0.157227, 0.813477, 0.186523, 0.842773], "wood:ironChest:lock": [0.188477, 0.813477, 0.217773, 0.842773], "wood:ironChest:lockSide": [0.219727, 0.813477, 0.249023, 0.842773], "wood:ironChest:lockTop": [0.250977, 0.813477, 0.280273, 0.842773], "m:ironChest:top": [0.969727, 0.782227, 0.999023, 0.811523], "m:ironChest:side": [0.157227, 0.813477, 0.186523, 0.842773], "m:ironChest:front": [0.032227, 0.813477, 0.061523, 0.842773], "m:ironChest:item": [0.032227, 0.813477, 0.061523, 0.842773], "wood:steelChest:top0": [0.282227, 0.813477, 0.311523, 0.842773], "wood:steelChest:lid0": [0.313477, 0.813477, 0.342773, 0.842773], "wood:steelChest:front0": [0.344727, 0.813477, 0.374023, 0.842773], "wood:steelChest:rearLid0": [0.375977, 0.813477, 0.405273, 0.842773], "wood:steelChest:back0": [0.407227, 0.813477, 0.436523, 0.842773], "wood:steelChest:lidSide": [0.438477, 0.813477, 0.467773, 0.842773], "wood:steelChest:side": [0.469727, 0.813477, 0.499023, 0.842773], "wood:steelChest:lock": [0.500977, 0.813477, 0.530273, 0.842773], "wood:steelChest:lockSide": [0.532227, 0.813477, 0.561523, 0.842773], "wood:steelChest:lockTop": [0.563477, 0.813477, 0.592773, 0.842773], "m:steelChest:top": [0.282227, 0.813477, 0.311523, 0.842773], "m:steelChest:side": [0.469727, 0.813477, 0.499023, 0.842773], "m:steelChest:front": [0.344727, 0.813477, 0.374023, 0.842773], "m:steelChest:item": [0.344727, 0.813477, 0.374023, 0.842773], "wood:goldChest:top0": [0.594727, 0.813477, 0.624023, 0.842773], "wood:goldChest:lid0": [0.625977, 0.813477, 0.655273, 0.842773], "wood:goldChest:front0": [0.657227, 0.813477, 0.686523, 0.842773], "wood:goldChest:rearLid0": [0.688477, 0.813477, 0.717773, 0.842773], "wood:goldChest:back0": [0.719727, 0.813477, 0.749023, 0.842773], "wood:goldChest:lidSide": [0.750977, 0.813477, 0.780273, 0.842773], "wood:goldChest:side": [0.782227, 0.813477, 0.811523, 0.842773], "wood:goldChest:lock": [0.813477, 0.813477, 0.842773, 0.842773], "wood:goldChest:lockSide": [0.844727, 0.813477, 0.874023, 0.842773], "wood:goldChest:lockTop": [0.875977, 0.813477, 0.905273, 0.842773], "m:goldChest:top": [0.594727, 0.813477, 0.624023, 0.842773], "m:goldChest:side": [0.782227, 0.813477, 0.811523, 0.842773], "m:goldChest:front": [0.657227, 0.813477, 0.686523, 0.842773], "m:goldChest:item": [0.657227, 0.813477, 0.686523, 0.842773], "wood:diamondChest:top0": [0.907227, 0.813477, 0.936523, 0.842773], "wood:diamondChest:lid0": [0.938477, 0.813477, 0.967773, 0.842773], "wood:diamondChest:front0": [0.969727, 0.813477, 0.999023, 0.842773], "wood:diamondChest:rearLid0": [977e-6, 0.844727, 0.030273, 0.874023], "wood:diamondChest:back0": [0.032227, 0.844727, 0.061523, 0.874023], "wood:diamondChest:lidSide": [0.063477, 0.844727, 0.092773, 0.874023], "wood:diamondChest:side": [0.094727, 0.844727, 0.124023, 0.874023], "wood:diamondChest:lock": [0.125977, 0.844727, 0.155273, 0.874023], "wood:diamondChest:lockSide": [0.157227, 0.844727, 0.186523, 0.874023], "wood:diamondChest:lockTop": [0.188477, 0.844727, 0.217773, 0.874023], "m:diamondChest:top": [0.907227, 0.813477, 0.936523, 0.842773], "m:diamondChest:side": [0.094727, 0.844727, 0.124023, 0.874023], "m:diamondChest:front": [0.969727, 0.813477, 0.999023, 0.842773], "m:diamondChest:item": [0.969727, 0.813477, 0.999023, 0.842773], "wood:crystalChest:top0": [0.219727, 0.844727, 0.249023, 0.874023], "wood:crystalChest:lid0": [0.250977, 0.844727, 0.280273, 0.874023], "wood:crystalChest:front0": [0.282227, 0.844727, 0.311523, 0.874023], "wood:crystalChest:rearLid0": [0.313477, 0.844727, 0.342773, 0.874023], "wood:crystalChest:back0": [0.344727, 0.844727, 0.374023, 0.874023], "wood:crystalChest:lidSide": [0.375977, 0.844727, 0.405273, 0.874023], "wood:crystalChest:side": [0.407227, 0.844727, 0.436523, 0.874023], "wood:crystalChest:lock": [0.438477, 0.844727, 0.467773, 0.874023], "wood:crystalChest:lockSide": [0.469727, 0.844727, 0.499023, 0.874023], "wood:crystalChest:lockTop": [0.500977, 0.844727, 0.530273, 0.874023], "m:crystalChest:top": [0.219727, 0.844727, 0.249023, 0.874023], "m:crystalChest:side": [0.407227, 0.844727, 0.436523, 0.874023], "m:crystalChest:front": [0.282227, 0.844727, 0.311523, 0.874023], "m:crystalChest:item": [0.282227, 0.844727, 0.311523, 0.874023], "wood:obsidianChest:top0": [0.532227, 0.844727, 0.561523, 0.874023], "wood:obsidianChest:lid0": [0.563477, 0.844727, 0.592773, 0.874023], "wood:obsidianChest:front0": [0.594727, 0.844727, 0.624023, 0.874023], "wood:obsidianChest:rearLid0": [0.625977, 0.844727, 0.655273, 0.874023], "wood:obsidianChest:back0": [0.657227, 0.844727, 0.686523, 0.874023], "wood:obsidianChest:lidSide": [0.688477, 0.844727, 0.717773, 0.874023], "wood:obsidianChest:side": [0.719727, 0.844727, 0.749023, 0.874023], "wood:obsidianChest:lock": [0.750977, 0.844727, 0.780273, 0.874023], "wood:obsidianChest:lockSide": [0.782227, 0.844727, 0.811523, 0.874023], "wood:obsidianChest:lockTop": [0.813477, 0.844727, 0.842773, 0.874023], "m:obsidianChest:top": [0.532227, 0.844727, 0.561523, 0.874023], "m:obsidianChest:side": [0.719727, 0.844727, 0.749023, 0.874023], "m:obsidianChest:front": [0.594727, 0.844727, 0.624023, 0.874023], "m:obsidianChest:item": [0.594727, 0.844727, 0.624023, 0.874023], "wood:darkSteelChest:top0": [0.844727, 0.844727, 0.874023, 0.874023], "wood:darkSteelChest:lid0": [0.875977, 0.844727, 0.905273, 0.874023], "wood:darkSteelChest:front0": [0.907227, 0.844727, 0.936523, 0.874023], "wood:darkSteelChest:rearLid0": [0.938477, 0.844727, 0.967773, 0.874023], "wood:darkSteelChest:back0": [0.969727, 0.844727, 0.999023, 0.874023], "wood:darkSteelChest:lidSide": [977e-6, 0.875977, 0.030273, 0.905273], "wood:darkSteelChest:side": [0.032227, 0.875977, 0.061523, 0.905273], "wood:darkSteelChest:lock": [0.063477, 0.875977, 0.092773, 0.905273], "wood:darkSteelChest:lockSide": [0.094727, 0.875977, 0.124023, 0.905273], "wood:darkSteelChest:lockTop": [0.125977, 0.875977, 0.155273, 0.905273], "m:darkSteelChest:top": [0.844727, 0.844727, 0.874023, 0.874023], "m:darkSteelChest:side": [0.032227, 0.875977, 0.061523, 0.905273], "m:darkSteelChest:front": [0.907227, 0.844727, 0.936523, 0.874023], "m:darkSteelChest:item": [0.907227, 0.844727, 0.936523, 0.874023], "wood:dirtChest:top0": [0.157227, 0.875977, 0.186523, 0.905273], "wood:dirtChest:lid0": [0.188477, 0.875977, 0.217773, 0.905273], "wood:dirtChest:front0": [0.219727, 0.875977, 0.249023, 0.905273], "wood:dirtChest:rearLid0": [0.250977, 0.875977, 0.280273, 0.905273], "wood:dirtChest:back0": [0.282227, 0.875977, 0.311523, 0.905273], "wood:dirtChest:lidSide": [0.313477, 0.875977, 0.342773, 0.905273], "wood:dirtChest:side": [0.344727, 0.875977, 0.374023, 0.905273], "wood:dirtChest:lock": [0.375977, 0.875977, 0.405273, 0.905273], "wood:dirtChest:lockSide": [0.407227, 0.875977, 0.436523, 0.905273], "wood:dirtChest:lockTop": [0.438477, 0.875977, 0.467773, 0.905273], "m:dirtChest:top": [0.157227, 0.875977, 0.186523, 0.905273], "m:dirtChest:side": [0.344727, 0.875977, 0.374023, 0.905273], "m:dirtChest:front": [0.219727, 0.875977, 0.249023, 0.905273], "m:dirtChest:item": [0.219727, 0.875977, 0.249023, 0.905273], "wood:mc_tool_station:top": [0.469727, 0.875977, 0.499023, 0.905273], "wood:mc_tool_station:side": [0.500977, 0.875977, 0.530273, 0.905273], "wood:mc_tool_station:bottom": [0.532227, 0.875977, 0.561523, 0.905273], "wood:mc_part_builder:top": [0.563477, 0.875977, 0.592773, 0.905273], "wood:mc_part_builder:side": [0.594727, 0.875977, 0.624023, 0.905273], "wood:mc_part_builder:bottom": [0.625977, 0.875977, 0.655273, 0.905273], "wood:mc_stencil_table:top": [0.657227, 0.875977, 0.686523, 0.905273], "wood:mc_stencil_table:side": [0.688477, 0.875977, 0.717773, 0.905273], "wood:mc_stencil_table:bottom": [0.719727, 0.875977, 0.749023, 0.905273], "wood:mc_pattern_chest:top": [0.750977, 0.875977, 0.780273, 0.905273], "wood:mc_pattern_chest:side": [0.782227, 0.875977, 0.811523, 0.905273], "wood:mc_pattern_chest:bottom": [0.813477, 0.875977, 0.842773, 0.905273], "wood:mc_beehouse:top": [0.844727, 0.875977, 0.874023, 0.905273], "wood:mc_beehouse:bottom": [0.875977, 0.875977, 0.905273, 0.905273], "wood:mc_beehouse:side": [0.907227, 0.875977, 0.936523, 0.905273], "wood:mc_beehouse:front": [0.938477, 0.875977, 0.967773, 0.905273], "wood:mc_glass_tank:side": [0.969727, 0.875977, 0.999023, 0.905273], "wood:mc_glass_tank:top": [977e-6, 0.907227, 0.030273, 0.936523] }
  };
  const cycles = {
    lvFormingPress: [470, 400, 140],
    lvBender: [520, 410, 350],
    lvCutter: [660, 450, 500],
    lvLathe: [780, 500, 40],
    lvWiremill: [920, 480, 610],
    lvExtruder: [810, 430, 270],
    lvFluidSolidifier: [1050, 540, 230],
    lvFluidExtractor: [730, 420, 680],
    lvPolarizer: [910, 530, 80],
    assembler: [770, 470, 540],
    lvCanner: [690, 380, 200],
    lvFluidCanner: [800, 440, 30],
    lvUnpackager: [620, 510, 120],
    extractor: [880, 500, 480]
  };
  const processes = /* @__PURE__ */ new Set([
    "portal",
    "largeSteamTurbine",
    "largeChemicalReactor",
    "rcBoilerLPSolid36",
    "mvKanthalBlastFurnace",
    "brickBlast",
    "cokeOven",
    "smeltery",
    "collector",
    "furnace",
    "lvChemicalBath",
    "lvElectrolyzer",
    "lvPrinter",
    "cleanroom"
  ]);
  function albumPlayback(id, tile, lit) {
    if (!lit) return "idle";
    if (processes.has(id) || tile.startsWith("shape:steam") || ["front", "side", "top"].some((side) => ATLAS_UV.animations[`m:${tile}:${side}:active`])) return "loop";
    if (cycles[id]) return "cycle";
    if (tile === "steam_furnace" || tile === "lv_assembler") return "idle";
    return ATLAS_UV.uv[`m:${tile}:front:active`] ? "active" : "idle";
  }
  function workStroke(id, ms) {
    const [work, reset, offset] = cycles[id];
    return (ms + offset) % (work + reset) < work;
  }
  function albumStates(rows2, owned, devices, containers) {
    const working = /* @__PURE__ */ new Map();
    const deployed = /* @__PURE__ */ new Map();
    for (const c of containers) if (c.deployed) deployed.set(c.type, c);
    for (const d of devices) {
      if (!d.deployed) continue;
      deployed.set(d.type, d);
      if (machineStatus(d) === "running") working.set(d.type, d);
    }
    return rows2.map((row) => {
      const lit = row.members.some((id) => owned.has(id));
      const type = row.members.find((id) => working.has(id));
      const instance = type ? working.get(type) : deployed.get(row.members.find((id) => deployed.has(id)) ?? "");
      const status = type ? instance?.status ?? "" : "";
      return {
        id: row.id,
        lit,
        instance,
        running: lit && !!type,
        emittingSteam: /产汽/.test(status),
        residualHeat: /余热/.test(status)
      };
    });
  }
  const landmarks = {
    "rcTank_aluminium_9x7": [0.5, 0.21, 0.51, 0.24],
    "shape:distillationTower": [0.386, 0.23, 0.18, 0.16],
    "shape:steamPurifier": [0.64, 0.33, 0.79, 0.43],
    "shape:steamBlender": [0.26, 0.42, 0.22, 0.46],
    "shape:steamPresser": [0.8, 0.35, 0.81, 0.1],
    "shape:steamSeparator": [0.13, 0.38, 0.45, 0.07],
    "power_boiler_36": [0.54, 0.54, 0.46, 0.42],
    "gt_ebf": [0.44, 0.58, 0.35, 0.6],
    "shape:smeltery": [0.59, 0.77, 0.63, 0.69],
    "brick_blast_furnace": [0.36, 0.73, 0.12, 0.73],
    "coke_oven": [0.455, 0.81, 0.41, 0.78],
    "portal": [0.07, 0.57, 0.09, 0.34],
    "gardenPortal": [0.92, 0.5, 0.86, 0.25],
    "shape:forestry_farm_large": [0.86, 0.68, 0.68, 0.88],
    "shape:cleanroom": [0.16, 0.68, 0.18, 0.88],
    "shape:oilCracker": [0.74, 0.19, 0.56, 0.54],
    "power_reactor": [0.89, 0.24, 0.87, 0.59],
    "power_turbine": [0.72, 0.56, 0.26, 0.3],
    "shape:steamPump": [0.32, 0.15, 0.17, 0.61],
    "shape:steamSquasher": [0.2, 0.14, 0.87, 0.77],
    "shape:steamGrinder": [0.295, 0.765, 0.33, 0.72],
    "shape:steamFuser": [0.77, 0.81, 0.56, 0.81],
    "shape:vacuumFreezer": [0.065, 0.76, 0.09, 0.55],
    "shape:implosionCompressor": [0.69, 0.71, 0.46, 0.92],
    "shape:collector": [0.935, 0.65, 0.87, 0.9],
    "shape:steamOven": [0.232, 0.76, 0.29, 0.94]
  };
  const workshops = [
    [6, 0.39, 0.48, 0.13, 0.39],
    [6, 0.31, 0.67, 0.16, 0.65],
    [6, 0.83, 0.59, 0.78, 0.19],
    [5, 0.51, 0.74, 0.56, 0.33],
    [5, 0.15, 0.55, 0.38, 0.18],
    [6, 0.76, 0.39, 0.83, 0.54],
    [5, 0.59, 0.88, 0.48, 0.73],
    [4, 0.94, 0.79, 0.86, 0.86],
    [5, 0.39, 0.91, 0.26, 0.84],
    [6, 0.07, 0.37, 0.14, 0.22],
    [5, 0.63, 0.24, 0.48, 0.58],
    [5, 0.88, 0.32, 0.72, 0.94],
    // Workshop storage and advanced chests have their own quays.
    [6, 0.23, 0.58, 0.25, 0.55],
    [6, 0.72, 0.72, 0.76, 0.68]
  ];
  const courtyards = {
    4: [[0, 0], [2.1, 0.9], [4.2, 0.12], [2.9, 3]],
    5: [[1.2, 0], [3.5, 0.56], [0, 2.2], [2.25, 3.1], [4.4, 2.65]],
    6: [[2.25, 0], [1.15, 2.06], [3.44, 2.35], [0, 4.12], [2.1, 4.65], [4.34, 4.41]]
  };
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
  function settle(blocks, w, h, steps, margin) {
    for (let step = 0; step < steps; step++) {
      let error = 0;
      for (let i = 0; i < blocks.length; i++) {
        const a = blocks[i];
        for (let j = 0; j < i; j++) {
          const b = blocks[j];
          const dx = (a.w + b.w) / 2 + margin - Math.abs(a.x - b.x);
          const dy = (a.h + b.h) / 2 + margin - Math.abs(a.y - b.y);
          if (dx <= 0 || dy <= 0) continue;
          const axis = dx < dy ? "x" : "y";
          const shift = Math.min(dx, dy) * (a[axis] < b[axis] ? -1 : 1);
          const part = b.w * b.h / (a.w * a.h + b.w * b.h);
          a[axis] += shift * part;
          b[axis] -= shift * (1 - part);
          const tangent = axis === "x" ? "y" : "x";
          const slide = Math.abs(shift) * 0.35 * (a[tangent] < b[tangent] ? -1 : 1);
          a[tangent] += slide * part;
          b[tangent] -= slide * (1 - part);
          error = Math.max(error, Math.abs(shift));
        }
      }
      for (const b of blocks) {
        b.x = clamp(b.x, b.w / 2, w - b.w / 2);
        const side = Math.abs(b.x / w - 0.5) * 2;
        const taper = Math.min(w, h) * 0.14 * side ** 3;
        b.y = clamp(b.y, b.h / 2 + taper, h - b.h / 2 - taper * 0.72);
      }
      if (step && error < 0.03) return true;
    }
    return false;
  }
  function albumLayout(width, height, models, firstSingle) {
    const sky = Math.round(height * (width < height ? 0.15 : 0.18));
    const mx = Math.min(width * 0.06, Math.max(width * 0.026, height * 0.017)), my = height * 0.05;
    const fold = clamp((1.55 - width / height) / 1.06, 0, 1);
    const sizes = models.map(({ w, d, h, tileKey }) => {
      const span = (w + d) * Math.SQRT1_2;
      const rise = tileKey.startsWith("shape:steam") || tileKey.startsWith("power_boiler_") || tileKey === "gt_ebf" || tileKey === "gt_printer_lv" ? 1.2 : 0;
      return { w: span + 0.54, h: span / 2 + (h + rise) * Math.sqrt(0.75) + 0.36, rise };
    });
    const area = sizes.reduce((sum, s) => sum + s.w * s.h, 0);
    const initial = Math.sqrt(width * (height - sky) * (0.53 + 0.055 * fold) / area);
    for (let scale = initial; scale >= initial * 0.25; scale *= 0.97) {
      const w = (width - 2 * mx) / scale, h = (height - sky - my) / scale;
      const blocks = sizes.slice(0, firstSingle).map((size, i) => {
        const [x, y, u, v] = landmarks[models[i].tileKey];
        return { ...size, x: (x + (u - x) * fold) * w, y: (y + (v - y) * fold) * h };
      });
      let first = firstSingle;
      const groups = workshops.map(([count, x, y, u, v], i) => {
        const points = courtyards[count].map(([a, b]) => {
          if (i % 2) a = -a;
          if (i % 3) b = -b;
          return i % 4 === 1 ? [b, a] : [a, b];
        });
        const members = points.map(([x2, y2]) => {
          const s = sizes[first++];
          return { ...s, x: x2, y: y2 - s.rise * Math.sqrt(0.75) / 2 };
        });
        const left = Math.min(...members.map((b) => b.x - b.w / 2));
        const right = Math.max(...members.map((b) => b.x + b.w / 2));
        const top = Math.min(...members.map((b) => b.y - b.h / 2));
        const bottom = Math.max(...members.map((b) => b.y + b.h / 2));
        blocks.push({
          x: w * (x + (u - x) * fold),
          y: h * (y + (v - y) * fold),
          w: right - left,
          h: bottom - top,
          rise: 0
        });
        return members.map((b) => ({ ...b, x: b.x - (left + right) / 2, y: b.y - (top + bottom) / 2 }));
      });
      settle(blocks, w, h, 45, 0.65);
      const centres = blocks.splice(firstSingle);
      groups.forEach((members, i) => {
        for (const b of members) blocks.push({ ...b, x: centres[i].x + b.x, y: centres[i].y + b.y });
      });
      if (!settle(blocks, w, h, 160, 0.2)) continue;
      const slots = blocks.map((b) => {
        const width2 = Math.ceil(b.w * scale), height2 = Math.ceil(b.h * scale);
        return {
          x: Math.round(mx + b.x * scale - width2 / 2),
          y: Math.round(sky + b.y * scale - height2 / 2),
          width: width2,
          height: height2,
          rise: b.rise
        };
      });
      if (slots.some((a, i) => slots.some((b, j) => j < i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))) continue;
      return {
        sky,
        slots,
        pixelsPerUnit: scale,
        firstSingle,
        // Offset of the east corner from the base centre for non-square footprints.
        skew: models.map((m) => (m.w - m.d) * Math.SQRT1_2 / 2),
        core: models.map((m) => ["rcTank_aluminium_9x7", "power_boiler_36", "gt_ebf"].includes(m.tileKey))
      };
    }
    throw new Error("No disjoint projection fits the album canvas");
  }
  function hullChain(points) {
    const path = [];
    for (const p of points) {
      while (path.length >= 2) {
        const a = path[path.length - 2], b = path[path.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
        path.pop();
      }
      path.push(p);
    }
    path.pop();
    return path;
  }
  function paintStage(ctx, skyline, { sky, slots, firstSingle, core, skew, pixelsPerUnit: unit }) {
    const { width: w, height: h } = ctx.canvas;
    const horizon = Math.round(sky + unit * 1.7);
    const sw = Math.min(2560, Math.max(780, 350 * w / horizon));
    const sh = Math.max(220, Math.min(350, sw * horizon / w));
    ctx.drawImage(skyline, (2560 - sw) / 2, 0, sw, sh, 0, 0, w, horizon);
    const sea = ctx.createLinearGradient(0, horizon, 0, h);
    sea.addColorStop(0, "#264657");
    sea.addColorStop(0.32, "#112f44");
    sea.addColorStop(1, "#061524");
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizon, w, h - horizon);
    const reflection = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, h * 0.72);
    reflection.addColorStop(0, "#ffcd8080");
    reflection.addColorStop(0.54, "#65b6cc20");
    reflection.addColorStop(1, "#65b6cc00");
    ctx.fillStyle = reflection;
    ctx.fillRect(0, horizon, w, h - horizon);
    for (let i = 0; i < 2200; i++) {
      const x = i * 0.754877666 % 1 * w;
      const y = i * 0.56984029 % 1 * (h - horizon);
      ctx.fillStyle = i % 3 && Math.abs(x - w / 2) < w * 0.09 ? "#ffe3a333" : "#80c5dc18";
      ctx.fillRect(x, horizon + y, (0.25 + Math.sin(i) ** 4 * 1.4) * unit, Math.max(1, unit * 0.045));
    }
    const docks = slots.map((s, i) => {
      const span = s.width - 0.54 * unit;
      return {
        x: s.x + s.width / 2,
        y: s.y + s.height - span / 4 - unit * 0.18,
        r: span / 2 + unit * 0.81,
        offset: skew[i] * unit
      };
    });
    const piers = docks.slice(0, firstSingle).map((d) => [d]);
    let start = piers.length;
    for (const [count] of workshops) {
      piers.push(docks.slice(start, start + count));
      start += count;
    }
    const hubs = piers.map((pier) => ({
      pier,
      x: pier.reduce((sum, d) => sum + d.x, 0) / pier.length,
      y: pier.reduce((sum, d) => sum + d.y, 0) / pier.length
    }));
    const central = docks.filter((_, i) => core[i]);
    piers.push(central);
    const connected = [hubs[0]], rest = hubs.slice(1);
    const bridges = new Path2D();
    const joined = /* @__PURE__ */ new Set();
    while (rest.length) {
      let from = connected[0], end = 0, min2 = Infinity;
      for (const a of connected) for (let i = 0; i < rest.length; i++) {
        const b = rest[i], cost = (a.x - b.x) ** 2 + 2 * (a.y - b.y) ** 2;
        if (cost < min2) {
          min2 = cost;
          from = a;
          end = i;
        }
      }
      const to = rest.splice(end, 1)[0];
      bridges.moveTo(from.x, from.y);
      bridges.lineTo(to.x, to.y);
      if (!joined.has(from) && min2 < (unit * 10.3) ** 2) {
        piers.push([...from.pier, ...to.pier]);
        joined.add(from);
        joined.add(to);
      }
      connected.push(to);
    }
    const rail = (width, color) => {
      ctx.lineWidth = width * unit;
      ctx.strokeStyle = color;
      ctx.stroke(bridges);
    };
    rail(0.84, "#071420");
    rail(0.6, "#617c88");
    const bases = new Path2D();
    for (const pier of piers) {
      const points = pier.flatMap(({ x, y, r, offset }) => {
        const cut = r * 0.17;
        return [
          [x - r, y - offset / 2 - cut / 2],
          [x - r, y - offset / 2 + cut / 2],
          [x + r, y + offset / 2 - cut / 2],
          [x + r, y + offset / 2 + cut / 2],
          [x - offset - cut, y - r / 2],
          [x - offset + cut, y - r / 2],
          [x + offset - cut, y + r / 2],
          [x + offset + cut, y + r / 2]
        ];
      });
      points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const hull = [...hullChain(points), ...hullChain(points.reverse())];
      bases.moveTo(hull[0][0], hull[0][1]);
      for (const [x, y] of hull) bases.lineTo(x, y);
      bases.closePath();
    }
    const layer = (depth, color) => {
      ctx.save();
      ctx.translate(0, depth * unit);
      ctx.fillStyle = color;
      ctx.fill(bases);
      ctx.restore();
    };
    ctx.save();
    ctx.shadowBlur = unit * 0.67;
    ctx.shadowOffsetY = unit * 0.56;
    ctx.shadowColor = "#000a";
    layer(0.7, "#071524");
    ctx.restore();
    rail(0.53, "#2a4356");
    rail(0.07, "#8dccd6");
    layer(0.9, "#020f2044");
    layer(0.62, "#030b1488");
    layer(0.54, "#071522");
    layer(0.39, "#2c5167");
    layer(0.32, "#5ba7bd");
    layer(0.26, "#122d43");
    layer(0.075, "#81abb6");
    layer(0, "#3e5d70");
    ctx.save();
    ctx.clip(bases);
    ctx.lineWidth = unit * 0.09;
    ctx.strokeStyle = "#a4d3db6b";
    ctx.stroke(bases);
    for (let i = -h * 2; i < w + h * 2; i += 1.4 * unit) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h * 2, h);
      ctx.moveTo(i, 0);
      ctx.lineTo(i - h * 2, h);
      ctx.strokeStyle = "#101f344a";
      ctx.lineWidth = Math.max(1, unit * 0.04);
      ctx.stroke();
    }
    const glow = ctx.createLinearGradient(0, horizon, 0, h);
    glow.addColorStop(0, "#ffe4a735");
    glow.addColorStop(1, "#629abb00");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  const albumStyle = `
.gt3d-shell .ma-album:not([hidden]) {
  position: absolute;
  inset: 0;
  z-index: 100021;
  overflow: hidden;
  cursor: pointer;
  touch-action: none;
  background: #091827;
  outline: none;
}
.ma-album canvas {
  transform-origin: 0 0;
  display: block;
  width: 100%;
  height: 100%;
}
`;
  const colors = {
    brass: 15706112,
    copper: 15686912,
    tin: 13553358,
    iron: 10658466,
    bronze: 15693824,
    steel: 7895160,
    cobalt: 4545453,
    obsidian: 10769482,
    aluminium: 7912417,
    gold: 13618968,
    zinc: 15458785,
    glass: 15395562,
    stone: 2697513,
    ardite: 11765333,
    obzinite: 15190745,
    manyullyn: 9720239,
    pigIron: 13463661,
    blood: 6422528,
    emerald: 5753162,
    nickel: 14931594,
    silver: 10273735,
    lead: 7037848,
    platinum: 13619106,
    invar: 11053168,
    electrum: 15724381,
    quartz: 14342096,
    ender: 1333325,
    glue: 10657536,
    water: 3097844,
    tinkersGlue: 14276053
  };
  function smelteryTopColor(casting) {
    if (!casting?.molten) return;
    const { molten, order = [] } = casting;
    const valid = (key) => Object.hasOwn(colors, key) && Number.isFinite(molten[key]) && molten[key] > 0;
    const layers = order.filter(valid);
    for (const key of Object.keys(molten)) {
      if (valid(key) && !layers.includes(key)) layers.push(key);
    }
    const top = layers.at(-1);
    return top === void 0 ? void 0 : colors[top];
  }
  function smelterySurface(casting, devices = []) {
    const selected = smelteryTopColor(casting);
    if (selected !== void 0) return selected;
    for (const d of devices) {
      if (!d.deployed || d.type !== "smeltery") continue;
      const other = smelteryTopColor(d.casting);
      if (other !== void 0) return other;
    }
    return colors.steel;
  }
  function pack(sheet, views) {
    let x = 0, y = 0, rowHeight = 0, width = 0;
    for (const v of views) {
      if (x + v.width > 2048) {
        y += rowHeight;
        rowHeight = x = 0;
      }
      v.x = x;
      v.y = y;
      x += v.width;
      width = Math.max(width, x);
      rowHeight = Math.max(rowHeight, v.height);
    }
    sheet.width = width;
    sheet.height = y + rowHeight;
  }
  class MachineAlbum {
    constructor(bridge, shell, renderer, visual, resume) {
      this.bridge = bridge;
      this.renderer = renderer;
      this.visual = visual;
      this.resume = resume;
      this.root.className = "ma-album";
      this.root.hidden = true;
      this.root.tabIndex = 0;
      this.root.setAttribute("role", "button");
      this.root.setAttribute("aria-label", "机器全家福。黑色剪影为未收集，已收集的机器演示工作效果。双指、滚轮或加减键缩放，拖动或方向键平移，点击任意位置或按 Esc 关闭");
      this.root.innerHTML = `<style>${albumStyle}</style>`;
      this.root.append(this.canvas);
      this.root.onclick = (e) => {
        e.stopPropagation();
        if (!this.dragged || !e.detail) this.close();
      };
      this.root.onwheel = (e) => {
        e.preventDefault();
        this.transform(Math.exp(-e.deltaY * 2e-3), e.clientX, e.clientY);
      };
      this.root.onpointerdown = (e) => {
        if (e.button !== 0 || this.pointers.size === 2) return;
        this.dragged = this.pointers.size > 0;
        this.pointers.set(e.pointerId, e);
        this.root.setPointerCapture(e.pointerId);
      };
      this.root.onpointermove = (e) => {
        const prev = this.pointers.get(e.pointerId);
        if (!prev) return;
        const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
        if (!this.dragged && Math.hypot(dx, dy) < 5) return;
        this.dragged = true;
        this.pointers.set(e.pointerId, e);
        const other = [...this.pointers.values()].find((p) => p.pointerId !== e.pointerId);
        if (!other) return this.transform(1, 0, 0, dx, dy);
        const distance = (p) => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
        this.transform(
          distance(e) / distance(prev),
          (prev.clientX + other.clientX) / 2,
          (prev.clientY + other.clientY) / 2,
          dx / 2,
          dy / 2
        );
      };
      this.root.onlostpointercapture = (e) => {
        this.pointers.delete(e.pointerId);
      };
      this.root.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.close();
        }
        if (e.key === "Tab") e.preventDefault();
        if (e.key === "+" || e.key === "=" || e.key === "-") this.transform(e.key === "-" ? 0.8 : 1.25);
        if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          this.transform(
            1,
            0,
            0,
            e.key === "ArrowLeft" ? 64 : e.key === "ArrowRight" ? -64 : 0,
            e.key === "ArrowUp" ? 64 : e.key === "ArrowDown" ? -64 : 0
          );
        }
      };
      this.skyline.onload = () => this.refresh();
      this.skyline.onerror = () => {
        this.skyline.removeAttribute("src");
        this.root.setAttribute("aria-description", "背景加载失败，请重新打开图鉴");
      };
      shell.append(this.root);
    }
    root = document.createElement("section");
    canvas = document.createElement("canvas");
    stage = document.createElement("canvas");
    sheet = document.createElement("canvas");
    skyline = new Image();
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    resize = new ResizeObserver(() => this.refresh());
    rows = [];
    animated = [];
    layout;
    signatures = [];
    views = [];
    timer;
    frame;
    opener;
    lastDraw = 0;
    zoom = 1;
    panX = 0;
    panY = 0;
    pointers = /* @__PURE__ */ new Map();
    dragged = false;
    get isOpen() {
      return !this.root.hidden;
    }
    // Only transform the final poster. Gestures never resize individual views
    // or invalidate the cached WebGL readback.
    transform(factor, clientX, clientY, dx = 0, dy = 0) {
      const rect = this.root.getBoundingClientRect();
      const x = clientX === void 0 ? rect.width / 2 : clientX - rect.left;
      const y = clientY === void 0 ? rect.height / 2 : clientY - rect.top;
      const zoom = Math.max(1, Math.min(4, this.zoom * factor));
      const ratio = zoom / this.zoom;
      this.panX = Math.min(0, Math.max(rect.width * (1 - zoom), x + dx + (this.panX - x) * ratio));
      this.panY = Math.min(0, Math.max(rect.height * (1 - zoom), y + dy + (this.panY - y) * ratio));
      this.zoom = zoom;
      this.canvas.style.transform = `translate(${this.panX}px,${this.panY}px) scale(${zoom})`;
    }
    toggle() {
      if (this.isOpen) return this.close();
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : void 0;
      this.root.hidden = false;
      this.root.focus({ preventScroll: true });
      this.rows = machineRoster(this.bridge);
      this.resize.observe(this.root);
      document.addEventListener("visibilitychange", this.restart);
      this.reduced.addEventListener("change", this.restart);
      if (!this.skyline.src) this.skyline.src = backgroundUrl;
      this.restart();
    }
    close() {
      if (!this.isOpen) return;
      this.root.hidden = true;
      this.pointers.clear();
      this.dragged = false;
      this.stop();
      this.resize.disconnect();
      document.removeEventListener("visibilitychange", this.restart);
      this.reduced.removeEventListener("change", this.restart);
      this.animated = [];
      this.views = [];
      this.signatures = [];
      for (const c of [this.canvas, this.stage, this.sheet]) c.width = c.height = 0;
      this.opener?.focus({ preventScroll: true });
      this.opener = void 0;
      this.resume();
    }
    stop() {
      window.clearInterval(this.timer);
      this.timer = void 0;
      if (this.frame !== void 0) cancelAnimationFrame(this.frame);
      this.frame = void 0;
    }
    restart = () => {
      this.stop();
      if (!this.isOpen || document.hidden) return;
      this.refresh(true);
      this.timer = window.setInterval(() => this.refresh(), 800);
    };
    refresh(force = false) {
      const renderer = this.renderer();
      if (!renderer || !this.isOpen || document.hidden || !this.skyline.naturalWidth) return;
      const { clientWidth: w, clientHeight: h } = this.root;
      if (!w || !h) return;
      const density = Math.max(devicePixelRatio, 960 / Math.max(w, h), 720 / Math.min(w, h));
      const scale = Math.min(density, 2560 / Math.max(w, h), Math.sqrt(3686400 / (w * h)));
      const width = Math.round(w * scale), height = Math.round(h * scale);
      const { devices, containers } = this.bridge.Game.state;
      const states = albumStates(this.rows, ownedMachineIds(this.bridge), devices, containers);
      const models = states.map(({ id, instance }) => this.visual(id, instance));
      const resized = this.canvas.width !== width || this.canvas.height !== height || models.some(({ w: w2, d, h: h2, tileKey }, i) => {
        const old = this.views[i]?.def;
        return !old || old.w !== w2 || old.d !== d || old.h !== h2 || old.tileKey !== tileKey;
      });
      if (resized || !this.layout) {
        this.stage.width = this.canvas.width = width;
        this.stage.height = this.canvas.height = height;
        this.transform(0);
        this.layout = albumLayout(width, height, models, this.rows.findIndex((r) => r.group === "单方块"));
        paintStage(this.stage.getContext("2d"), this.skyline, this.layout);
        this.canvas.getContext("2d").drawImage(this.stage, 0, 0);
      }
      const { slots, pixelsPerUnit } = this.layout;
      const next = [];
      const views = states.map(({ id, lit, instance }, i) => {
        const slot = slots[i];
        const def = { ...models[i], emittingSteam: lit && id === "rcBoilerLPSolid36" };
        const playback = albumPlayback(id, def.tileKey, lit);
        if (lit && (id === "collector" || id === "largeChemicalReactor") && !def.liquid?.level) {
          def.liquid = { level: 0.73, color: [0.22, 0.53, 0.94] };
        }
        const surfaceColor = lit && id === "smeltery" ? smelterySurface(instance && "casting" in instance ? instance.casting : void 0, devices) : void 0;
        next[i] = JSON.stringify([lit, def.liquid && instance?.id, def.tileKey, def.w, def.d, def.h, surfaceColor]);
        if (!resized && next[i] === this.signatures[i]) return this.views[i];
        return {
          id,
          slot,
          def,
          surfaceColor,
          playback,
          running: playback !== "idle",
          lit,
          shadow: true,
          x: 0,
          y: 0,
          pixelsPerUnit,
          rise: slot.rise,
          width: slot.width,
          height: slot.height
        };
      });
      const changed = views.filter((_, i) => resized || next[i] !== this.signatures[i]);
      if (!changed.length && !force) return;
      this.signatures = next;
      this.views = views;
      if (this.frame !== void 0) cancelAnimationFrame(this.frame);
      this.frame = void 0;
      const still = changed.filter((v) => v.playback === "idle" || v.playback === "active");
      this.animated = views.filter((v) => v.playback === "loop" || v.playback === "cycle");
      if (still.length) {
        pack(this.sheet, still);
        this.draw(renderer, still, 0);
      }
      if (!this.animated.length) return;
      const batch = this.reduced.matches && !force ? changed.filter((v) => v.playback === "loop" || v.playback === "cycle") : this.animated;
      if (!batch.length) return;
      pack(this.sheet, batch);
      this.lastDraw = performance.now();
      this.draw(renderer, batch, this.reduced.matches ? 0 : this.lastDraw);
      if (!this.reduced.matches) this.frame = requestAnimationFrame(this.tick);
    }
    tick = (now) => {
      const renderer = this.renderer();
      if (!renderer) return;
      const step = 1e3 / 16;
      if (now - this.lastDraw >= step) {
        this.lastDraw = now - (now - this.lastDraw) % step;
        const dirty = this.animated.filter((v) => v.playback === "loop" || workStroke(v.id, now) !== v.running);
        if (dirty.length) this.draw(renderer, dirty, now);
      }
      this.frame = requestAnimationFrame(this.tick);
    };
    draw(renderer, views, now) {
      for (const v of views) if (v.playback === "cycle") v.running = !now || workStroke(v.id, now);
      renderer.drawPortraits(this.sheet, views, now / 1e3);
      const ctx = this.canvas.getContext("2d");
      for (const { slot: s, x, y, width, height, lit } of views) {
        ctx.drawImage(this.stage, s.x, s.y, s.width, s.height, s.x, s.y, s.width, s.height);
        if (!lit) ctx.filter = "brightness(0)";
        ctx.drawImage(this.sheet, x, y, width, height, s.x, s.y, width, height);
        if (!lit) ctx.filter = "none";
      }
    }
  }
  function bakeGroundPixels(theme, biome) {
    const { imul, max: max2, min: min2, round } = Math;
    const dst = new Uint8ClampedArray(256 * 256 * 4);
    function rect(x, y, w, h, rgb) {
      for (let j = y; j < y + h; j++) {
        let i = (j * 256 + x) * 4;
        for (let k = 0; k < w; k++) {
          dst[i++] = rgb >>> 16;
          dst[i++] = rgb >>> 8 & 255;
          dst[i++] = rgb & 255;
          dst[i++] = 255;
        }
      }
    }
    if (theme === "ae") {
      const tint = biome === "nether" ? [1.08, 0.92, 0.92] : biome === "garden" ? [0.92, 1.06, 0.95] : [1, 1, 1];
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = ((gx * 73856093 ^ gy * 19349663) & 15) - 7;
          const isBorder = gx === 0 || gy === 0;
          const baseR = min2(255, round(((isBorder ? 174 : 158) + n) * tint[0]));
          const baseG = min2(255, round(((isBorder ? 190 : 162) + n) * tint[1]));
          const baseB = min2(255, round(((isBorder ? 204 : 182) + n) * tint[2]));
          rect(ox, oy, 16, 16, baseR << 16 | baseG << 8 | baseB);
          const light = isBorder ? 3320258 : 13620194;
          rect(ox, oy, 16, 1, light);
          rect(ox, oy, 1, 16, light);
          const dark = isBorder ? 1930892 : 8028054;
          rect(ox + 15, oy, 1, 16, dark);
          rect(ox, oy + 15, 16, 1, dark);
          const dot = isBorder ? 14088191 : 15001586;
          rect(ox + 2, oy + 2, 1, 1, dot);
        }
      }
    } else if (theme === "endfield") {
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = ((gx * 73856093 ^ gy * 19349663) & 7) - 3;
          const isBorder = gx === 0 || gy === 0;
          const v = (isBorder ? 232 : 241) + n;
          const tr = biome === "nether" ? 6 : biome === "garden" ? -5 : 0;
          const tg = biome === "garden" ? 4 : biome === "nether" ? -6 : 0;
          const tb = biome === "nether" ? -8 : biome === "garden" ? -4 : -2;
          rect(ox, oy, 16, 16, min2(255, v + tr) << 16 | min2(255, v + tg) << 8 | min2(255, v + tb));
          const edge = isBorder ? 10132116 : 14211283;
          rect(ox, oy, 16, 1, edge);
          rect(ox, oy, 1, 16, edge);
          const pin = isBorder ? 2368548 : 11711147;
          rect(ox, oy, 2, 2, pin);
        }
      }
    } else {
      const hash2 = (x, y, seed = 0) => {
        let h = imul(x + 374761393, 668265263) ^ imul(y + 1274126177, 2246822519) ^ imul(seed + 1, 3266489917);
        h = imul(h ^ h >>> 13, 1274126177);
        return ((h ^ h >>> 16) >>> 0) / 4294967295;
      };
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const isChunkEdge = gx === 0 || gy === 0;
          const tileRand = hash2(gx, gy, 11);
          for (let py = 0; py < 16; py++) {
            for (let px = 0; px < 16; px++) {
              const wx = gx * 16 + px;
              const wy = gy * 16 + py;
              const pRand = hash2(wx, wy, 3);
              const pRand2 = hash2(wx >> 1, wy >> 1, 7);
              const isCellGrid = px === 0 || py === 0;
              let r = 46, g = 58, b = 48;
              if (biome === "overworld") {
                const grassShade = 0.86 + tileRand * 0.14 + (pRand - 0.5) * 0.16;
                r = 66 * grassShade;
                g = 104 * grassShade;
                b = 58 * grassShade;
                if (pRand2 > 0.84) {
                  r += 10;
                  g += 18;
                  b += 6;
                } else if (pRand < 0.08) {
                  r = 82 * grassShade;
                  g = 74 * grassShade;
                  b = 60 * grassShade;
                }
                if (isCellGrid) {
                  r *= 0.88;
                  g *= 0.9;
                  b *= 0.88;
                }
                if (isChunkEdge) {
                  r = r * 1.18 + 12;
                  g = g * 1.22 + 16;
                  b = b * 1.14 + 8;
                }
              } else if (biome === "nether") {
                const nShade = 0.82 + tileRand * 0.18 + (pRand - 0.5) * 0.24;
                r = 96 * nShade;
                g = 40 * nShade;
                b = 38 * nShade;
                if (pRand2 > 0.86 && pRand > 0.65) {
                  r = 185;
                  g = 86;
                  b = 32;
                } else if (pRand < 0.14) {
                  r = 56 * nShade;
                  g = 26 * nShade;
                  b = 28 * nShade;
                }
                if (isCellGrid) {
                  r *= 0.84;
                  g *= 0.82;
                  b *= 0.82;
                }
                if (isChunkEdge) {
                  r = r * 1.3 + 26;
                  g = g * 1.18 + 10;
                  b = b * 1.05 + 6;
                }
              } else if (biome === "garden") {
                const checker = gx + gy & 1 ? 1.04 : 0.96;
                const gShade = (0.9 + tileRand * 0.12 + (pRand - 0.5) * 0.14) * checker;
                r = 88 * gShade;
                g = 148 * gShade;
                b = 76 * gShade;
                if (pRand2 > 0.86) {
                  r += 14;
                  g += 22;
                  b += 10;
                }
                if (px > 3 && px < 13 && py > 3 && py < 13 && hash2(wx, wy, 99) > 0.9965) {
                  const fc = hash2(gx, gy, 53);
                  if (fc < 0.35) {
                    r = 246;
                    g = 222;
                    b = 96;
                  } else if (fc < 0.7) {
                    r = 244;
                    g = 166;
                    b = 192;
                  } else {
                    r = 245;
                    g = 250;
                    b = 255;
                  }
                }
                if (isCellGrid) {
                  r *= 0.91;
                  g *= 0.93;
                  b *= 0.91;
                }
                if (isChunkEdge) {
                  r = r * 1.16 + 14;
                  g = g * 1.18 + 18;
                  b = b * 1.12 + 10;
                }
              } else if (biome === "end") {
                const eShade = 0.88 + tileRand * 0.12 + (pRand - 0.5) * 0.18;
                r = 186 * eShade;
                g = 182 * eShade;
                b = 132 * eShade;
                if (pRand < 0.12) {
                  r *= 0.78;
                  g *= 0.77;
                  b *= 0.74;
                }
                if (isCellGrid) {
                  r *= 0.91;
                  g *= 0.9;
                  b *= 0.89;
                }
                if (isChunkEdge) {
                  r = r * 0.95 + 16;
                  g = g * 0.88 + 8;
                  b = b * 1.12 + 24;
                }
              } else {
                const mShade = 0.85 + tileRand * 0.16 + (pRand - 0.5) * 0.2;
                r = 112 * mShade;
                g = 116 * mShade;
                b = 126 * mShade;
                if (pRand2 < 0.16) {
                  r *= 0.78;
                  g *= 0.79;
                  b *= 0.82;
                }
                if (isCellGrid) {
                  r *= 0.88;
                  g *= 0.89;
                  b *= 0.9;
                }
                if (isChunkEdge) {
                  r = r * 1.2 + 12;
                  g = g * 1.22 + 14;
                  b = b * 1.28 + 18;
                }
              }
              const di = (wy * 256 + wx) * 4;
              dst[di] = max2(0, min2(255, round(r)));
              dst[di + 1] = max2(0, min2(255, round(g)));
              dst[di + 2] = max2(0, min2(255, round(b)));
              dst[di + 3] = 255;
            }
          }
        }
      }
    }
    return dst;
  }
  const chests = /* @__PURE__ */ new Set([
    "chest",
    "largeChest",
    "copperChest",
    "ironChest",
    "steelChest",
    "goldChest",
    "diamondChest",
    "crystalChest",
    "obsidianChest",
    "darkSteelChest",
    "dirtChest"
  ]);
  function workshopLidHeight(key) {
    return chests.has(key) || key === "mc_pattern_chest" ? 14 / 16 : void 0;
  }
  const tables = /* @__PURE__ */ new Set(["mc_stencil_table", "mc_part_builder", "mc_tool_station"]);
  const feet = [[0, 0], [0, 12], [12, 0], [12, 12]];
  const supported = /* @__PURE__ */ new Set([
    ...chests,
    ...tables,
    "mc_bench",
    "mc_beehouse",
    "mc_pattern_chest",
    "mc_cauldron",
    "mc_glass_tank"
  ]);
  const cache = /* @__PURE__ */ new Map();
  function workshopContacts(key, rot) {
    if (tables.has(key) || key === "mc_cauldron") {
      return feet.map(([x, y]) => ({ x: x / 16, y: y / 16, w: 4 / 16, d: 4 / 16 }));
    }
    if (key === "mc_glass_tank") {
      return [{ x: 2 / 16, y: 2 / 16, w: 12 / 16, d: 12 / 16, rim: 1 / 16 }];
    }
    if (chests.has(key)) {
      const wide = key === "largeChest";
      const swap = rot === 1 || rot === 3;
      return [{
        x: 1 / 16,
        y: 1 / 16,
        w: wide && !swap ? 30 / 16 : 14 / 16,
        d: wide && swap ? 30 / 16 : 14 / 16,
        rim: key === "crystalChest" ? 1 / 16 : 0
      }];
    }
  }
  function workshopFaces(key, rot) {
    if (!supported.has(key)) return;
    const id = key + rot;
    const cached = cache.get(id);
    if (cached) return cached;
    const faces = [];
    const swap = rot === 1 || rot === 3;
    function face(normal, vertices, part, crop = [0, 0, 16, 16]) {
      if (swap) {
        for (const v of vertices) [v[0], v[1]] = [v[1], v[0]];
        if (normal !== "z") normal = normal === "x" ? "y" : "x";
      }
      faces.push({ vertices, tile: "wood:" + key + ":" + part, crop, normal });
    }
    function top(x, y, X, Y, z, tile = "top", crop) {
      face("z", [[x, y, z], [X, y, z], [X, Y, z], [x, Y, z]], tile, crop);
    }
    function front(x, X, y, z, Z, tile, crop) {
      face("y", [[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]], tile, crop);
    }
    function side(y, Y, x, z, Z, tile = "side", crop) {
      face("x", [[x, Y, z], [x, y, z], [x, y, Z], [x, Y, Z]], tile, crop);
    }
    function walls(x, y, z, X, Y, Z) {
      front(x, X, Y, z, Z, "side", [x, 16 - Z, X - x, Z - z]);
      side(y, Y, X, z, Z, "side", [16 - Y, 16 - Z, Y - y, Z - z]);
    }
    if (chests.has(key)) {
      const halves = key === "largeChest" ? 2 : 1;
      const end = 16 * halves - 1, mid = halves * 8;
      const segment = (end - 1) / halves;
      for (let i = 0; i < halves; i++) {
        const x = 1 + i * segment, X = x + segment;
        if (rot < 2) top(x, 1, X, 15, 14, "top" + i);
        else top(X, 15, x, 1, 14, "top" + (halves - 1 - i));
        front(x, X, 15, 9, 14, (rot < 2 ? "lid" : "rearLid") + i);
        front(x, X, 15, 0, 9, (rot < 2 ? "front" : "back") + i);
      }
      side(1, 15, end, 9, 14, "lidSide");
      side(1, 15, end, 0, 9);
      if (key === "crystalChest") {
        front(1, 15, 1, 0, 9, "back0");
        side(1, 15, 1, 0, 9);
      }
      if (rot < 2) {
        top(mid - 1, 15, mid + 1, 16, 10, "lockTop");
        front(mid - 1, mid + 1, 16, 6, 10, "lock");
        side(15, 16, mid + 1, 6, 10, "lockSide");
      }
    } else if (tables.has(key)) {
      top(0, 0, 16, 16, 16);
      walls(0, 0, 12, 16, 16, 16);
      for (const [x, y] of feet) walls(x, y, 0, x + 4, y + 4, 12);
    } else if (key === "mc_pattern_chest") {
      top(0, 0, 16, 16, 14);
      walls(0, 0, 0, 16, 16, 14);
    } else if (key === "mc_cauldron") {
      top(0, 0, 16, 16, 16);
      walls(0, 0, 3, 16, 16, 16);
      for (const [x, y] of feet) walls(x, y, 0, x + 4, y + 4, 3);
      top(2, 2, 14, 14, 4, "inner", [2, 2, 12, 12]);
      front(2, 14, 2, 4, 16, "side", [2, 0, 12, 12]);
      side(2, 14, 2, 4, 16, "side", [2, 0, 12, 12]);
    } else if (key === "mc_glass_tank") {
      for (const z of [0, 16]) top(2, 2, 14, 14, z, "top", [2, 2, 12, 12]);
      for (const plane of [2, 14]) {
        front(2, 14, plane, 0, 16, "side", [2, 0, 12, 16]);
        side(2, 14, plane, 0, 16, "side", [2, 0, 12, 16]);
      }
    } else {
      top(0, 0, 16, 16, 16);
      front(0, 16, 16, 0, 16, "front");
      side(0, 16, 16, 0, 16);
    }
    cache.set(id, faces);
    return faces;
  }
  function cropWorkshopUV([u, v, U, V], [x, y, w, h]) {
    const du = (U - u) / 15, dv = (V - v) / 15;
    return [u + x * du, v + y * dv, u + (x + w - 1) * du, v + (y + h - 1) * dv];
  }
  const shadowTint = {
    classic: [0.03, 0.035, 0.045, 0.42],
    ae: [0.1, 0.11, 0.18, 0.32],
    endfield: [0.14, 0.14, 0.12, 0.27],
    portrait: [0.03, 0.06, 0.09, 0.48]
  };
  function groundContacts(def, rot) {
    const { tileKey, w, d } = def;
    const plan = def.multiblock ? modelFor(def) : void 0;
    const base = plan && visibleBlocks(plan, rot, "layer", 0);
    if (!base) return workshopContacts(tileKey, rot) ?? [{ x: 0, y: 0, w, d }];
    if (base.length === w * d) return [{ x: 0, y: 0, w, d }];
    const cells = new Set(base.map((p) => p.y * w + p.x));
    const contacts = [];
    for (let y = 0; y < d; y++) {
      for (let x = 0; x < w; ) {
        if (!cells.has(y * w + x)) {
          x++;
          continue;
        }
        const start = x;
        while (x < w && cells.has(y * w + x)) x++;
        const above = contacts.find((p) => p.x === start && p.w === x - start && p.y + p.d === y);
        if (above) above.d++;
        else contacts.push({ x: start, y, w: x - start, d: 1 });
      }
    }
    return contacts;
  }
  const TILE = 16;
  const COLS = 32;
  function textureFrame(strip, seconds) {
    const step = Math.floor(seconds * 20 / strip.ticks);
    return strip.frames ? strip.frames[step % strip.frames.length] : step % strip.count;
  }
  class Atlas {
    animations = {};
    canvas;
    size;
    tileSize = TILE;
    cols = COLS;
    ctx;
    uv = /* @__PURE__ */ new Map();
    slot = 0;
    constructor() {
      this.canvas = document.createElement("canvas");
      this.canvas.width = TILE * COLS;
      this.canvas.height = TILE * COLS;
      const ctx = this.canvas.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      this.ctx = ctx;
      this.size = TILE * COLS;
    }
    /** 创建空白动态图集 */
    static createDynamic(tileSize = 16, cols = 32) {
      const atlas = new Atlas();
      atlas.tileSize = tileSize;
      atlas.cols = cols;
      atlas.size = tileSize * cols;
      atlas.canvas.width = atlas.size;
      atlas.canvas.height = atlas.size;
      atlas.ctx.imageSmoothingEnabled = false;
      return atlas;
    }
    /** 从托管/缓存 URL 加载预烘焙图集，并保留空槽供运行期动态追加瓦片 */
    static async fromHosted(url, meta) {
      const atlas = new Atlas();
      atlas.tileSize = meta.tileSize;
      atlas.cols = meta.cols;
      atlas.size = meta.size;
      atlas.animations = meta.animations ?? {};
      atlas.canvas.width = meta.size;
      atlas.canvas.height = meta.size;
      atlas.ctx.imageSmoothingEnabled = false;
      const img = await atlas.loadImage(url);
      let loaded = false;
      if (img) {
        atlas.ctx.clearRect(0, 0, meta.size, meta.size);
        atlas.ctx.drawImage(img, 0, 0, meta.size, meta.size);
        loaded = true;
      }
      for (const [k, v] of Object.entries(meta.uv)) {
        atlas.uv.set(k, v);
      }
      atlas.slot = meta.usedSlots;
      return { atlas, loaded };
    }
    loadImage(url) {
      return new Promise((resolve) => {
        const img = new Image();
        if (!url.startsWith("data:") && !url.startsWith("blob:")) {
          img.crossOrigin = "anonymous";
        }
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
    }
    /** 向图集空槽写入一个瓦片（自动计算 0.5px 防渗色 UV） */
    putTile(key, draw) {
      const existing = this.uv.get(key);
      if (existing) return existing;
      if (this.slot >= this.cols * this.cols) {
        return this.uv.get("__white") ?? [0, 0, 0.03, 0.03];
      }
      const T = this.tileSize;
      const col = this.slot % this.cols;
      const row = Math.floor(this.slot / this.cols);
      this.ctx.save();
      this.ctx.translate(col * T, row * T);
      this.ctx.clearRect(0, 0, T, T);
      this.ctx.imageSmoothingEnabled = false;
      draw(this.ctx, T);
      this.ctx.restore();
      const S2 = this.size;
      const inset = 0.5;
      const rectUV = [
        (col * T + inset) / S2,
        (row * T + inset) / S2,
        ((col + 1) * T - inset) / S2,
        ((row + 1) * T - inset) / S2
      ];
      this.uv.set(key, rectUV);
      this.slot++;
      return rectUV;
    }
    alias(key, targetKey) {
      const uv = this.uv.get(targetKey);
      if (uv) this.uv.set(key, uv);
    }
    uvOf(key) {
      return this.uv.get(key) ?? this.uv.get("__white") ?? [0, 0, 0.03125, 0.03125];
    }
    has(key) {
      return this.uv.has(key);
    }
  }
  function mat4Identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  }
  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] = a[0 * 4 + r] * b[c * 4 + 0] + a[1 * 4 + r] * b[c * 4 + 1] + a[2 * 4 + r] * b[c * 4 + 2] + a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }
  function mat4Ortho(l, r, b, t, n, f) {
    const m = new Float32Array(16);
    m[0] = 2 / (r - l);
    m[5] = 2 / (t - b);
    m[10] = -2 / (f - n);
    m[12] = -(r + l) / (r - l);
    m[13] = -(t + b) / (t - b);
    m[14] = -1000.1 / (f - n);
    m[15] = 1;
    return m;
  }
  function normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function mat4IsoView(center, dist = 200) {
    const rx = Math.SQRT1_2, ry = -Math.SQRT1_2, rz = 0;
    const ux = -Math.SQRT1_2 * 0.5, uy = -Math.SQRT1_2 * 0.5, uz = Math.sqrt(0.75);
    const zx = Math.sqrt(0.375), zy = Math.sqrt(0.375), zz = 0.5;
    const ex = center[0] + zx * dist;
    const ey = center[1] + zy * dist;
    const ez = zz * dist;
    const m = new Float32Array(16);
    m[0] = rx;
    m[1] = ux;
    m[2] = zx;
    m[3] = 0;
    m[4] = ry;
    m[5] = uy;
    m[6] = zy;
    m[7] = 0;
    m[8] = rz;
    m[9] = uz;
    m[10] = zz;
    m[11] = 0;
    m[12] = -(rx * ex + ry * ey + rz * ez);
    m[13] = -(ux * ex + uy * ey + uz * ez);
    m[14] = -(zx * ex + zy * ey + zz * ez);
    m[15] = 1;
    return m;
  }
  function mat4LookAt(eye, center, up) {
    const z = normalize([eye[0] - center[0], eye[1] - center[1], eye[2] - center[2]]);
    const x = normalize(cross(up, z));
    const y = cross(z, x);
    const m = new Float32Array(16);
    m[0] = x[0];
    m[1] = y[0];
    m[2] = z[0];
    m[3] = 0;
    m[4] = x[1];
    m[5] = y[1];
    m[6] = z[1];
    m[7] = 0;
    m[8] = x[2];
    m[9] = y[2];
    m[10] = z[2];
    m[11] = 0;
    m[12] = -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]);
    m[13] = -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]);
    m[14] = -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]);
    m[15] = 1;
    return m;
  }
  function mat4Invert(m) {
    const out = new Float32Array(16);
    const a = m;
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return mat4Identity();
    det = 1 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }
  function transformPoint(m, v) {
    const x = v[0], y = v[1], z = v[2];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const iw = w || 1;
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) / iw,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) / iw,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) / iw
    ];
  }
  function rayPlaneZ(ray, plane) {
    const dz = ray.dir[2];
    if (Math.abs(dz) < 1e-6) return null;
    const t = (plane - ray.origin[2]) / dz;
    if (t < 0) return null;
    return [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, plane];
  }
  function rayAABB(ray, min2, max2) {
    let tmin = -Infinity, tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      const o = ray.origin[i], d = ray.dir[i];
      if (Math.abs(d) < 1e-9) {
        if (o < min2[i] || o > max2[i]) return null;
      } else {
        let t1 = (min2[i] - o) / d;
        let t2 = (max2[i] - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }
    return tmin >= 0 ? tmin : tmax >= 0 ? tmax : null;
  }
  const BASE_PPU = 64 / Math.SQRT2;
  const PORT_TINT = {
    i: [0.32, 0.91, 0.67],
    o: [1, 0.6, 0.26],
    e: [1, 0.88, 0.26],
    f: [0.3, 0.72, 1],
    g: [0.63, 0.51, 0.97],
    r: [0.67, 0.73, 0.78],
    H: [0.76, 0.9, 0.96],
    d: [0.35, 0.43, 0.48],
    u: [1, 0.47, 0.16],
    k: [0.85, 0.58, 0.32],
    q: [0.82, 0.64, 0.23]
  };
  const EYE_DIR = [Math.sqrt(0.375), Math.sqrt(0.375), 0.5];
  const SHADE_TOP = 1, SHADE_Y = 0.82, SHADE_X = 0.62;
  const VERT = `#version 300 es
in vec3 aPos;
in vec2 aUV;
in vec3 aColor;
in float aShade;
uniform mat4 uVP;
out vec2 vUV;
out vec3 vColor;
out float vShade;
void main() {
  vUV = aUV;
  vColor = aColor;
  vShade = aShade;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;
  const FRAG = `#version 300 es
precision mediump float;
in vec2 vUV;
in vec3 vColor;
in float vShade;
uniform sampler2D uTex;
uniform float uAlpha;
uniform vec4 uShadow;
out vec4 outColor;
void main() {
  if (uShadow.a > 0.0) {
    // Signed distance to the contact box, in blocks. For open frames
    // fade into the hole as well as outwards, with rounded outer corners.
    vec2 q = abs(vUV) - vColor.xy;
    float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    if (vColor.z > 0.0) dist = max(dist, -dist - vColor.z);
    float fade = 1.0 - smoothstep(-0.25 * vShade, vShade, dist);
    outColor = vec4(uShadow.rgb, uShadow.a * fade);
    return;
  }
  vec4 t = texture(uTex, vUV);
  float a = t.a * uAlpha;
  if (a < 0.02) discard;
  outColor = vec4(t.rgb * vColor * vShade, a);
}`;
  class MeshBuilder {
    data = [];
    count = 0;
    contacts(def, rot, ox, oy, portrait = false) {
      const pad = portrait ? portraitPadding(def) : 0.16;
      const z = portrait ? 0 : 0.012;
      for (const { x, y, w, d, rim = 0 } of groundContacts(def, rot)) {
        const u = w / 2 + pad, v = d / 2 + pad;
        this.quad(
          ...shadowCorners(ox + x, oy + y, w, d, pad, z),
          [-u, -v, u, v],
          [w / 2, d / 2, rim],
          pad
        );
      }
    }
    tri(p0, p1, p2, uv, color, shade) {
      const [u0, v0, u1, v1] = uv;
      const verts = [
        [p0, u0, v1],
        [p1, u1, v1],
        [p2, (u0 + u1) * 0.5, v0]
      ];
      for (const [p, u, v] of verts) {
        this.data.push(p[0], p[1], p[2], u, v, color[0], color[1], color[2], shade);
        this.count++;
      }
    }
    quad(p0, p1, p2, p3, uv, color, shade) {
      const [u0, v0, u1, v1] = uv;
      const verts = [
        [p0, u0, v1],
        [p1, u1, v1],
        [p2, u1, v0],
        [p0, u0, v1],
        [p2, u1, v0],
        [p3, u0, v0]
      ];
      for (const [p, u, v] of verts) {
        this.data.push(p[0], p[1], p[2], u, v, color[0], color[1], color[2], shade);
        this.count++;
      }
    }
    line(a, b, color, alpha = 1) {
      const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const nx = -dir[1] / len * 0.04, ny = dir[0] / len * 0.04;
      this.quad(
        [a[0] + nx, a[1] + ny, a[2]],
        [b[0] + nx, b[1] + ny, b[2]],
        [b[0] - nx, b[1] - ny, b[2]],
        [a[0] - nx, a[1] - ny, a[2]],
        [0, 0, 0, 0],
        color,
        alpha
      );
    }
    /** 任意中心与尺寸的 3D 立方体（用于真实 3D 体积管道/弯头/接头，画顶、+x、+y 三可见面） */
    prism(x0, y0, z0, x1, y1, z1, uv, tint) {
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uv, tint, SHADE_TOP);
      this.quad([x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], uv, tint, SHADE_X);
      this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], uv, tint, SHADE_Y);
    }
    box(x, y, w, d, h, top, side, front, atlas, tint = [1, 1, 1], y0 = 0, rot = 0) {
      const uvTop = atlas.uvOf(top);
      const uvSide = atlas.uvOf(side);
      const uvFront = atlas.uvOf(front);
      const uvPlusY = rot === 0 ? uvFront : uvSide;
      const uvPlusX = rot === 1 ? uvFront : uvSide;
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          this.quad(
            [x + dx, y + dy, y0 + h],
            [x + dx + 1, y + dy, y0 + h],
            [x + dx + 1, y + dy + 1, y0 + h],
            [x + dx, y + dy + 1, y0 + h],
            uvTop,
            tint,
            SHADE_TOP
          );
        }
      }
      for (let dy = 0; dy < d; dy++) {
        for (let dz = 0; dz < h; dz++) {
          this.quad(
            [x + w, y + dy + 1, y0 + dz],
            [x + w, y + dy, y0 + dz],
            [x + w, y + dy, y0 + dz + 1],
            [x + w, y + dy + 1, y0 + dz + 1],
            uvPlusX,
            tint,
            SHADE_X
          );
        }
      }
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < h; dz++) {
          this.quad(
            [x + dx, y + d, y0 + dz],
            [x + dx + 1, y + d, y0 + dz],
            [x + dx + 1, y + d, y0 + dz + 1],
            [x + dx, y + d, y0 + dz + 1],
            uvPlusY,
            tint,
            SHADE_Y
          );
        }
      }
    }
  }
  const STATUS_COLOR = {
    idle: [0.45, 0.5, 0.58],
    running: [0.35, 0.9, 0.55],
    stalled: [0.95, 0.75, 0.25],
    "no-power": [0.4, 0.65, 1],
    "no-input": [0.95, 0.72, 0.3],
    "output-full": [1, 0.55, 0.2],
    depleted: [0.95, 0.3, 0.3],
    "no-vein": [0.7, 0.45, 0.9],
    "no-recipe": [0.6, 0.6, 0.65],
    off: [0.3, 0.3, 0.3]
  };
  const PIPE_COLOR = {
    item: [0.78, 0.6, 0.26],
    fluid: [0.62, 0.74, 0.84],
    power: [0.86, 0.68, 0.28]
  };
  function resolveDimBiome(dimId) {
    if (dimId === "nether") return "nether";
    if (dimId === "garden" || /^garden\d+$/.test(dimId)) return "garden";
    if (dimId === "end") return "end";
    if (dimId === "moon") return "moon";
    return "overworld";
  }
  function portraitProjection({ w, d, h }, width, height, rise, pixelsPerUnit) {
    const span = (w + d) * Math.SQRT1_2;
    const ppu = pixelsPerUnit ?? 0.92 * Math.min(width / span, height / (span / 2 + (h + rise) * Math.sqrt(0.75)));
    const halfW = width / (2 * ppu), halfH = height / (2 * ppu);
    const offset = (h + rise) * Math.sqrt(0.375);
    const view = mat4IsoView([w / 2 - offset, d / 2 - offset, 0]);
    return mat4Multiply(mat4Ortho(-halfW, halfW, halfH, -halfH, 0.1, 1e3), view);
  }
  function shadowCorners(x, y, w, d, p, z) {
    return [[x - p, y - p, z], [x + w + p, y - p, z], [x + w + p, y + d + p, z], [x - p, y + d + p, z]];
  }
  function portraitPadding({ w, d }) {
    return Math.min(0.16, (w + d) * 0.02);
  }
  class Renderer {
    constructor(canvas, atlas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
      if (!gl) throw new Error("需要 WebGL2");
      this.gl = gl;
      this.atlas = atlas;
      this.prog = this.link(VERT, FRAG);
      gl.useProgram(this.prog);
      this.uVP = gl.getUniformLocation(this.prog, "uVP");
      this.uTex = gl.getUniformLocation(this.prog, "uTex");
      this.uAlpha = gl.getUniformLocation(this.prog, "uAlpha");
      this.uShadow = gl.getUniformLocation(this.prog, "uShadow");
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
    }
    gl;
    atlas;
    prog;
    tex;
    // Per WebGL context, bounded by 3 themes × 5 biomes (3.75 MiB RGBA8).
    grounds = /* @__PURE__ */ new Map();
    chunkTex = null;
    decalTex = null;
    decals = null;
    uVP;
    uTex;
    uAlpha;
    uShadow;
    ground = null;
    groundSig = "";
    groundQuads = 0;
    /** 无限平面地面缓冲（花园维度的无尽超平坦草地，随镜头平移/缩放零开销无限铺满） */
    infiniteGround = null;
    infiniteGroundKey = "";
    shadows = null;
    shadowSig = "";
    shadowQuads = 0;
    zoneFill = null;
    zoneBorder = null;
    fencesBuf = null;
    fenceSig = "";
    fenceQuads = 0;
    /** 固定 16×16 平台的玻璃顶棚（真实平台相对地面 z=5） */
    roofBuf = null;
    glowstoneBuf = null;
    showGlassRoof = false;
    structures = null;
    effects = [];
    effectBuf = null;
    effectTick = -1;
    pipes = null;
    /** 架空管段（z >= 1）：常规视图下走 Depth Prepass 干净半透明，流体 Overlay 或选中高亮时实心呈现 */
    overheadPipes = null;
    highlightPipes = null;
    pulses = null;
    overheadPulses = null;
    highlightPulses = null;
    pulseTracks = [];
    lastPulseTime = -1;
    markers = null;
    ghostBuf = null;
    cursorBuf = null;
    hologramBuf = null;
    assembly = null;
    weatherBuf = null;
    weatherSplashBuf = null;
    mezzanine = false;
    /** 架空管段（z >= 1）常规视图下是否半透明显示（默认开启） */
    overheadTranslucent = true;
    overlay = "normal";
    theme = "classic";
    dimBiome = "overworld";
    weather = "clear";
    /** 降雨/降雪风偏角（度，与原版 Game.environment().rainAngle 对齐） */
    rainAngle = 0;
    highlightedWire = null;
    selectedId = null;
    /** 多选/编组选中高亮集合（含所有成员时整组高亮并连带高亮关联管线） */
    selectedIds = /* @__PURE__ */ new Set();
    /** 3D 地板工业分区框（GTIdle boardGroups 地坪标线） */
    zones = [];
    /** 主世界已申领区块归属映射（chunkKey -> ownerId），用于沿每片领地外沿绘制 3D 橡木栅栏与火把（仅主世界显示） */
    chunkOwners = null;
    /** 当前维度已安装世界锚的区块列表（用于在 3D 区块中心绘制紫金世界锚方尖碑与能量光柱） */
    worldAnchors = [];
    /** 3D 搜索匹配高亮集合（非 null 时：命中建筑亮金高亮，未命中柔和压暗） */
    searchMatchIds = null;
    /** 拖拽/移动单台或整组机器时的实时 3D 预览状态（含机器虚影与简化连线预览） */
    movePreview = null;
    portraitTime;
    animatedTiles = /* @__PURE__ */ new Set();
    uploadedFrames = /* @__PURE__ */ new Map();
    framePixels = /* @__PURE__ */ new Map();
    flowPhase = 0;
    zoom = 0.5;
    center = [8, 8];
    dpr = 1;
    sizeDirty = true;
    vp = mat4Multiply(mat4Ortho(-1, 1, -1, 1, 0.1, 1e3), mat4LookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
    invVP = mat4Invert(this.vp);
    quadCount = 0;
    link(vsSrc, fsSrc) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error("shader: " + gl.getShaderInfoLog(s));
        }
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(p));
      return p;
    }
    /** 切换 3D 渲染主题（经典深灰 / AE2 灰紫终端 / 终末地黑白工业风），同步更新清屏色、区块地砖纹理与接触阴影 */
    setTheme(next) {
      if (this.theme === next) return;
      this.theme = next;
      this.refreshChunkTexture();
    }
    /** 切换 3D 维度生态（主世界草地 / 下界地狱岩 / 花园翠绿草坪 / 末地石 / 月球灰岩） */
    setDimension(dimId) {
      const next = resolveDimBiome(dimId);
      if (this.dimBiome === next) return;
      this.dimBiome = next;
      this.refreshChunkTexture();
    }
    /** 同步原版天气（晴天 / 雨天 / 雷暴 / 下雪）与风偏角 */
    setWeather(weather, rainAngle = 0) {
      this.weather = weather;
      this.rainAngle = Number.isFinite(rainAngle) ? rainAngle : 0;
      if (weather === "clear") {
        if (this.weatherBuf) this.weatherBuf.count = 0;
        if (this.weatherSplashBuf) this.weatherSplashBuf.count = 0;
      }
    }
    refreshChunkTexture() {
      const gl = this.gl;
      gl.clearColor(0, 0, 0, 0);
      this.chunkTex = null;
      this.groundSig = "";
      this.shadowSig = "";
    }
    groundFor(biome) {
      const key = this.theme + ":" + biome;
      let texture = this.grounds.get(key);
      if (!texture) {
        texture = this.bakeChunkTexture(this.theme, biome);
        this.grounds.set(key, texture);
      }
      return texture;
    }
    warmGround(biome) {
      if (!this.chunkTex || this.gl.isContextLost()) return;
      this.groundFor(biome);
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.tex);
    }
    disposeGroundTextures() {
      if (!this.gl.isContextLost()) {
        for (const texture of this.grounds.values()) this.gl.deleteTexture(texture);
      }
      this.grounds.clear();
      this.chunkTex = null;
    }
    bakeChunkTexture(theme, biome) {
      const gl = this.gl;
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const ctx = c.getContext("2d");
      const pixels = ctx.createImageData(256, 256);
      pixels.data.set(bakeGroundPixels(theme, biome));
      ctx.putImageData(pixels, 0, 0);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return tex;
    }
    /** 当动态图集新增贴图后重新上传到 GPU */
    syncTexture() {
      this.uploadedFrames.clear();
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
    }
    /** 上传高清贴花画布（如 64×64/格 抽屉物品与数量图集）到独立 GPU 纹理 */
    syncDecalTexture(canvas) {
      const gl = this.gl;
      if (!this.decalTex) {
        this.decalTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      } else {
        gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    }
    resize() {
      this.sizeDirty = false;
      const gl = this.gl;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.floor(this.canvas.clientWidth * this.dpr));
      const h = Math.max(1, Math.floor(this.canvas.clientHeight * this.dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    }
    updateCamera() {
      const gl = this.gl;
      const w = this.canvas.width || 1, h = this.canvas.height || 1;
      const ppu = BASE_PPU * this.zoom * this.dpr;
      const halfH = h / 2 / ppu;
      const halfW = w / 2 / ppu;
      const view = mat4IsoView([this.center[0], this.center[1], 0], 200);
      const proj = mat4Ortho(-halfW, halfW, -halfH, halfH, 0.1, 1e3);
      this.vp = mat4Multiply(proj, view);
      this.invVP = mat4Invert(this.vp);
      gl.useProgram(this.prog);
      gl.uniformMatrix4fv(this.uVP, false, this.vp);
      if (this.dimBiome === "garden") {
        this.syncInfiniteGardenGround(halfW, halfH);
      }
    }
    /** 为无边界花园维度动态生成覆盖整屏视野的无缝平铺草坪（REPEAT 纹理采样，任意拖动/缩放永无尽头） */
    syncInfiniteGardenGround(halfW, halfH) {
      const reachChunks = Math.ceil(Math.max(halfW, halfH) * 2.6 / 16) + 4;
      const cCx = Math.floor(this.center[0] / 16);
      const cCy = Math.floor(this.center[1] / 16);
      const step = Math.max(1, Math.floor(reachChunks / 4));
      const snapX = Math.floor(cCx / step) * step;
      const snapY = Math.floor(cCy / step) * step;
      const pad = reachChunks + step;
      const minC_X = snapX - pad;
      const maxC_X = snapX + pad + 1;
      const minC_Y = snapY - pad;
      const maxC_Y = snapY + pad + 1;
      const key = `${minC_X},${minC_Y},${maxC_X},${maxC_Y}`;
      if (key === this.infiniteGroundKey && this.infiniteGround) return;
      this.infiniteGroundKey = key;
      const x0 = minC_X * 16;
      const x1 = maxC_X * 16;
      const y0 = minC_Y * 16;
      const y1 = maxC_Y * 16;
      const spanCX = maxC_X - minC_X;
      const spanCY = maxC_Y - minC_Y;
      const gb = new MeshBuilder();
      gb.quad(
        [x0, y0, 0],
        [x1, y0, 0],
        [x1, y1, 0],
        [x0, y1, 0],
        [0, spanCY, spanCX, 0],
        [1, 1, 1],
        1
      );
      this.infiniteGround = this.upload(this.infiniteGround, gb.data, gb.count);
    }
    upload(buf, data, count) {
      const gl = this.gl;
      let b = buf;
      if (!b) {
        const vao = gl.createVertexArray();
        const vbo = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        const stride = 9 * 4;
        const loc0 = gl.getAttribLocation(this.prog, "aPos");
        const loc1 = gl.getAttribLocation(this.prog, "aUV");
        const loc2 = gl.getAttribLocation(this.prog, "aColor");
        const loc3 = gl.getAttribLocation(this.prog, "aShade");
        gl.enableVertexAttribArray(loc0);
        gl.vertexAttribPointer(loc0, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(loc1);
        gl.vertexAttribPointer(loc1, 2, gl.FLOAT, false, stride, 12);
        gl.enableVertexAttribArray(loc2);
        gl.vertexAttribPointer(loc2, 3, gl.FLOAT, false, stride, 20);
        gl.enableVertexAttribArray(loc3);
        gl.vertexAttribPointer(loc3, 1, gl.FLOAT, false, stride, 32);
        b = { vao, vbo, count: 0 };
      }
      gl.bindVertexArray(b.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      b.count = count;
      return b;
    }
    defaultVisual(m) {
      return { w: 1, d: 1, h: 1, tier: 1, tileKey: m.type };
    }
    syncShadows(nodes, visuals) {
      const sig = nodes.length + "|" + nodes.map(({ x, y, rot }, i) => {
        const def = visuals[i];
        return def ? [x, y, rot, def.tileKey, def.w, def.d, def.h, def.multiblock].join(",") : "";
      }).join(";");
      if (this.shadows && sig === this.shadowSig) return;
      const mesh = new MeshBuilder();
      nodes.forEach(({ x, y, rot }, i) => {
        const def = visuals[i];
        if (def) mesh.contacts(def, rot, x, y);
      });
      this.shadows = this.upload(this.shadows, mesh.data, mesh.count);
      this.shadowQuads = mesh.count / 6;
      this.shadowSig = sig;
    }
    buildScene(s, paths, ghostIds, resolveVisual) {
      this.quadCount = 0;
      if (this.dimBiome === "garden") {
        const w = this.canvas.width || 1, h = this.canvas.height || 1;
        const ppu = BASE_PPU * this.zoom * this.dpr;
        this.syncInfiniteGardenGround(w / 2 / ppu, h / 2 / ppu);
        this.groundQuads = 1;
      } else {
        const gSig = this.theme + "|" + this.dimBiome + "|" + s.chunks.join("|");
        if (gSig !== this.groundSig || !this.ground) {
          this.groundSig = gSig;
          const gb = new MeshBuilder();
          const claimed = new Set(s.chunks);
          const skirtEast = this.theme !== "classic" ? [0.62, 0.66, 0.74] : this.dimBiome === "overworld" ? [0.64, 0.5, 0.36] : this.dimBiome === "nether" ? [0.56, 0.24, 0.22] : this.dimBiome === "end" ? [0.68, 0.65, 0.48] : [0.56, 0.58, 0.64];
          const skirtSouth = [skirtEast[0] * 0.72, skirtEast[1] * 0.72, skirtEast[2] * 0.74];
          for (const key of s.chunks) {
            const [cx, cy] = key.split(",").map(Number);
            const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
            gb.quad([x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 1, 1, 0], [1, 1, 1], 1);
            if (!claimed.has(`${cx + 1},${cy}`)) {
              gb.quad([x1, y0, 0], [x1, y1, 0], [x1, y1, -1.6], [x1, y0, -1.6], [0, 0.0625, 1, 0.1625], skirtEast, 1);
            }
            if (!claimed.has(`${cx},${cy + 1}`)) {
              gb.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, -1.6], [x0, y1, -1.6], [0, 0.0625, 1, 0.1625], skirtSouth, 1);
            }
          }
          this.ground = this.upload(this.ground, gb.data, gb.count);
          this.groundQuads = gb.count / 6;
        }
      }
      this.quadCount += this.groundQuads;
      const ownerEntries = this.dimBiome === "overworld" ? this.chunkOwners && Object.keys(this.chunkOwners).length > 0 ? Object.entries(this.chunkOwners).sort((a, b) => a[0].localeCompare(b[0])) : s.chunks.map((k) => [k, "self"]) : [];
      const aSig = this.worldAnchors.map((a) => `${a.cx},${a.cy}:${a.enabled ? 1 : 0}`).sort().join(";");
      const fSig = this.dimBiome + "|" + ownerEntries.map(([k, o]) => `${k}=${o}`).join(";") + "|A:" + aSig;
      if (fSig !== this.fenceSig || !this.fencesBuf) {
        this.fenceSig = fSig;
        const fb = new MeshBuilder();
        const whiteUV2 = this.atlas.uvOf("__white");
        const ownerMap = new Map(ownerEntries);
        const woodPost = [0.58, 0.41, 0.23];
        const woodRail = [0.68, 0.5, 0.29];
        const torchStick = [0.46, 0.3, 0.16];
        const flameOuter = [1, 0.58, 0.14];
        const flameCore = [1, 0.94, 0.54];
        const addPost = (px, py, withTorch) => {
          const pw = 0.13;
          fb.prism(px - pw, py - pw, 0, px + pw, py + pw, 0.68, whiteUV2, woodPost);
          if (withTorch) {
            const sw = 0.055;
            fb.prism(px - sw, py - sw, 0.68, px + sw, py + sw, 0.98, whiteUV2, torchStick);
            fb.prism(px - 0.085, py - 0.085, 0.98, px + 0.085, py + 0.085, 1.15, whiteUV2, flameOuter);
            fb.prism(px - 0.05, py - 0.05, 1.12, px + 0.05, py + 0.05, 1.24, whiteUV2, flameCore);
          }
        };
        for (const [key, owner] of ownerMap) {
          const [cx, cy] = key.split(",").map(Number);
          const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
          const inset = 0.22;
          if (ownerMap.get(`${cx},${cy - 1}`) !== owner) {
            const y = y0 + inset;
            fb.prism(x0 + inset, y - 0.05, 0.22, x1 - inset, y + 0.05, 0.34, whiteUV2, woodRail);
            fb.prism(x0 + inset, y - 0.05, 0.46, x1 - inset, y + 0.05, 0.58, whiteUV2, woodRail);
            for (let i = 0; i <= 16; i += 2) {
              const px = Math.min(x1 - inset, Math.max(x0 + inset, x0 + i));
              addPost(px, y, i === 0 || i === 8 || i === 16);
            }
          }
          if (ownerMap.get(`${cx},${cy + 1}`) !== owner) {
            const y = y1 - inset;
            fb.prism(x0 + inset, y - 0.05, 0.22, x1 - inset, y + 0.05, 0.34, whiteUV2, woodRail);
            fb.prism(x0 + inset, y - 0.05, 0.46, x1 - inset, y + 0.05, 0.58, whiteUV2, woodRail);
            for (let i = 0; i <= 16; i += 2) {
              const px = Math.min(x1 - inset, Math.max(x0 + inset, x0 + i));
              addPost(px, y, i === 0 || i === 8 || i === 16);
            }
          }
          if (ownerMap.get(`${cx - 1},${cy}`) !== owner) {
            const x = x0 + inset;
            fb.prism(x - 0.05, y0 + inset, 0.22, x + 0.05, y1 - inset, 0.34, whiteUV2, woodRail);
            fb.prism(x - 0.05, y0 + inset, 0.46, x + 0.05, y1 - inset, 0.58, whiteUV2, woodRail);
            for (let i = 2; i <= 14; i += 2) {
              addPost(x, y0 + i, i === 8);
            }
          }
          if (ownerMap.get(`${cx + 1},${cy}`) !== owner) {
            const x = x1 - inset;
            fb.prism(x - 0.05, y0 + inset, 0.22, x + 0.05, y1 - inset, 0.34, whiteUV2, woodRail);
            fb.prism(x - 0.05, y0 + inset, 0.46, x + 0.05, y1 - inset, 0.58, whiteUV2, woodRail);
            for (let i = 2; i <= 14; i += 2) {
              addPost(x, y0 + i, i === 8);
            }
          }
        }
        const rb = new MeshBuilder();
        const lamps = new MeshBuilder();
        for (const [key] of ownerMap) {
          const [cx, cy] = key.split(",").map(Number);
          const rx0 = cx * 16, ry0 = cy * 16, rx1 = rx0 + 16, ry1 = ry0 + 16;
          rb.quad([rx0, ry0, 5], [rx1, ry0, 5], [rx1, ry1, 5], [rx0, ry1, 5], whiteUV2, [0.62, 0.82, 1], 1);
          for (let x = rx0 + 3; x < rx1 - 1; x += 3) for (let y = ry0 + 3; y < ry1 - 1; y += 3) {
            lamps.prism(x, y, 4.84, x + 1, y + 1, 5, whiteUV2, [0.85, 0.52, 0.18]);
            for (const [dx, dy] of [[0.1, 0.1], [0.55, 0.09], [0.09, 0.54], [0.53, 0.52]]) {
              const u = x + dx, v = y + dy;
              lamps.quad([u, v, 5], [u + 0.36, v, 5], [u + 0.36, v + 0.36, 5], [u, v + 0.36, 5], whiteUV2, [1, 0.94, 0.58], 1);
            }
          }
        }
        this.roofBuf = this.upload(this.roofBuf, rb.data, rb.count);
        this.glowstoneBuf = this.upload(this.glowstoneBuf, lamps.data, lamps.count);
        const anchorObsidian = [0.18, 0.14, 0.24];
        const anchorGold = [0.95, 0.78, 0.24];
        const anchorCoreOn = [0.74, 0.38, 1];
        const anchorCoreOff = [0.36, 0.34, 0.42];
        const anchorBeam = [0.68, 0.36, 1];
        for (const a of this.worldAnchors) {
          const ax = a.cx * 16 + 1.2;
          const ay = a.cy * 16 + 1.2;
          fb.prism(ax - 0.42, ay - 0.42, 0, ax + 0.42, ay + 0.42, 0.26, whiteUV2, anchorObsidian);
          fb.prism(ax - 0.32, ay - 0.32, 0.26, ax + 0.32, ay + 0.32, 0.88, whiteUV2, anchorGold);
          fb.prism(ax - 0.2, ay - 0.2, 0.36, ax + 0.2, ay + 0.2, 1.18, whiteUV2, a.enabled ? anchorCoreOn : anchorCoreOff);
          if (a.enabled) {
            fb.prism(ax - 0.08, ay - 0.08, 1.18, ax + 0.08, ay + 0.08, 4.6, whiteUV2, anchorBeam);
            fb.quad(
              [ax - 0.85, ay - 0.85, 0.02],
              [ax + 0.85, ay - 0.85, 0.02],
              [ax + 0.85, ay + 0.85, 0.02],
              [ax - 0.85, ay + 0.85, 0.02],
              whiteUV2,
              anchorCoreOn,
              0.42
            );
          }
        }
        this.fencesBuf = this.upload(this.fencesBuf, fb.data, fb.count);
        this.fenceQuads = fb.count / 6;
      }
      this.quadCount += this.fenceQuads;
      const visuals = s.nodes.map((m) => resolveVisual(m));
      this.syncShadows(s.nodes, visuals);
      this.quadCount += this.shadowQuads;
      const zfb = new MeshBuilder();
      const zbb = new MeshBuilder();
      const whiteUV = this.atlas.uvOf("__white");
      for (const z of this.zones) {
        const zF = 8e-3;
        const zB = 0.015;
        const col = z.color;
        const borderCol = z.selected ? [Math.min(1, col[0] * 1.28 + 0.14), Math.min(1, col[1] * 1.28 + 0.14), Math.min(1, col[2] * 1.28 + 0.14)] : col;
        zfb.quad([z.x0, z.y0, zF], [z.x1, z.y0, zF], [z.x1, z.y1, zF], [z.x0, z.y1, zF], whiteUV, col, 1);
        const bw = z.selected ? 0.14 : 0.09;
        zbb.quad([z.x0, z.y0, zB], [z.x1, z.y0, zB], [z.x1, z.y0 + bw, zB], [z.x0, z.y0 + bw, zB], whiteUV, borderCol, 1);
        zbb.quad([z.x0, z.y1 - bw, zB], [z.x1, z.y1 - bw, zB], [z.x1, z.y1, zB], [z.x0, z.y1, zB], whiteUV, borderCol, 1);
        zbb.quad([z.x0, z.y0 + bw, zB], [z.x0 + bw, z.y0 + bw, zB], [z.x0 + bw, z.y1 - bw, zB], [z.x0, z.y1 - bw, zB], whiteUV, borderCol, 1);
        zbb.quad([z.x1 - bw, z.y0 + bw, zB], [z.x1, z.y0 + bw, zB], [z.x1, z.y1 - bw, zB], [z.x1 - bw, z.y1 - bw, zB], whiteUV, borderCol, 1);
      }
      this.zoneFill = this.upload(this.zoneFill, zfb.data, zfb.count);
      this.zoneBorder = this.upload(this.zoneBorder, zbb.data, zbb.count);
      this.quadCount += (zfb.count + zbb.count) / 6;
      const previewMap = /* @__PURE__ */ new Map();
      if (this.movePreview) {
        if (this.movePreview.nodes && this.movePreview.nodes.length > 0) {
          for (const n of this.movePreview.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
        } else {
          previewMap.set(this.movePreview.id, { x: this.movePreview.x, y: this.movePreview.y });
        }
      }
      const focusSet = /* @__PURE__ */ new Set();
      if (previewMap.size > 0) {
        for (const id of previewMap.keys()) focusSet.add(id);
      } else {
        for (const id of this.selectedIds) focusSet.add(id);
        if (this.selectedId) focusSet.add(this.selectedId);
      }
      const connectedPeers = /* @__PURE__ */ new Set();
      const hasSelection = focusSet.size > 0;
      if (hasSelection) {
        for (const w of s.wires) {
          if (focusSet.has(w.a) && !focusSet.has(w.b)) connectedPeers.add(w.b);
          else if (focusSet.has(w.b) && !focusSet.has(w.a)) connectedPeers.add(w.a);
        }
      }
      const sb = new MeshBuilder();
      const ghostB = new MeshBuilder();
      this.effects.length = 0;
      this.animatedTiles.clear();
      this.effectTick = -1;
      const db = new MeshBuilder();
      for (const [i, m] of s.nodes.entries()) {
        const def = visuals[i];
        if (!def) continue;
        const model = this.machineModel(def, m);
        const { tiles, isMulti, plan, rot } = model;
        if (ghostIds.has(m.id)) {
          const dark = [0.16, 0.2, 0.26];
          if (!this.drawWorkshop(ghostB, model.key, rot, m.x, m.y, dark)) {
            ghostB.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, dark, 0, rot);
          }
          continue;
        }
        const mpPos = previewMap.get(m.id);
        if (mpPos && this.movePreview) {
          const pTint = this.movePreview.ok ? [0.72, 1.18, 0.92] : [1.25, 0.45, 0.45];
          if (plan) {
            this.drawBlueprint(ghostB, plan, def, m, mpPos.x, mpPos.y, pTint, void 0, true);
          } else if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
            ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, 0, 0);
            ghostB.box(mpPos.x, mpPos.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, pTint, 1, 0);
            ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, def.h - 1, 0);
          } else if (!this.drawWorkshop(ghostB, model.key, rot, mpPos.x, mpPos.y, pTint)) {
            ghostB.box(mpPos.x, mpPos.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, pTint, 0, rot);
          }
        }
        let tint = mpPos ? [0.48, 0.52, 0.58] : focusSet.has(m.id) ? [1.26, 1.24, 1.05] : this.searchMatchIds ? this.searchMatchIds.has(m.id) ? [1.34, 1.28, 0.88] : [0.42, 0.45, 0.52] : connectedPeers.has(m.id) ? [1.1, 1.13, 1.18] : [1, 1, 1];
        if (this.overlay === "power") {
          tint = def.isPowerNode ? m.status === "no-power" ? [1.1, 0.55, 0.55] : [1.05, 1.12, 1.2] : [0.42, 0.45, 0.5];
        } else if (this.overlay === "fluid") {
          tint = def.isFluidNode ? [0.95, 1.1, 1.2] : [0.42, 0.45, 0.5];
        } else if (this.overlay === "item") {
          tint = def.isChest ? [1.15, 1.12, 0.9] : [0.65, 0.68, 0.72];
        }
        this.drawMachine(sb, def, m, tint, model, mpPos ? "moving" : "scene");
        if (def.frontDecalUV && this.decalTex) {
          const eps = 0.014;
          if (rot === 1) {
            const fx = m.x + def.w + eps;
            db.quad(
              [fx, m.y + def.d, 0],
              [fx, m.y, 0],
              [fx, m.y, def.h],
              [fx, m.y + def.d, def.h],
              def.frontDecalUV,
              tint,
              0.96
            );
          } else {
            const fy = m.y + def.d + eps;
            db.quad(
              [m.x, fy, 0],
              [m.x + def.w, fy, 0],
              [m.x + def.w, fy, def.h],
              [m.x, fy, def.h],
              def.frontDecalUV,
              tint,
              0.96
            );
          }
        }
        if (def.topMeter !== null && (!def.inspection || def.inspection.mode === "full")) {
          const meter = def.topMeter ?? { ratio: 1, color: STATUS_COLOR[m.status] ?? [0.6, 0.6, 0.6] };
          const ratio = Math.max(0, Math.min(1, meter.ratio));
          const surface = workshopLidHeight(model.key) ?? def.h;
          const zBg = surface + 0.016;
          const zFg = surface + 0.022;
          const pad = def.w > 1 ? 0.22 : 0.11;
          const barDepth = plan?.openBasin ? 0.09 : def.d >= 3 ? 0.22 : 0.17;
          const marginFront = plan?.openBasin ? 0.04 : def.d >= 3 ? 0.14 : 0.09;
          const x0 = m.x + pad;
          const x1 = m.x + def.w - pad;
          const y1 = m.y + def.d - marginFront;
          const y0 = y1 - barDepth;
          const trackCol = this.theme === "endfield" ? [0.18, 0.19, 0.22] : [0.09, 0.11, 0.14];
          const whiteUV2 = this.atlas.uvOf("__white");
          sb.quad([x0, y0, zBg], [x1, y0, zBg], [x1, y1, zBg], [x0, y1, zBg], whiteUV2, trackCol, 1);
          const insetX = 0.03;
          const insetY = 0.028;
          const innerW = Math.max(0, x1 - x0 - insetX * 2);
          if (ratio > 5e-3 && innerW > 0) {
            const fx0 = x0 + insetX;
            const fx1 = fx0 + innerW * ratio;
            sb.quad(
              [fx0, y0 + insetY, zFg],
              [fx1, y0 + insetY, zFg],
              [fx1, y1 - insetY, zFg],
              [fx0, y1 - insetY, zFg],
              whiteUV2,
              meter.color,
              1
            );
          }
        }
      }
      this.structures = this.upload(this.structures, sb.data, sb.count);
      this.decals = this.upload(this.decals, db.data, db.count);
      this.ghostBuf = this.upload(this.ghostBuf, ghostB.data, ghostB.count);
      this.quadCount += (sb.count + db.count + ghostB.count) / 6;
      const pb = new MeshBuilder();
      const opb = new MeshBuilder();
      const hpb = new MeshBuilder();
      const pulseTracks = [];
      const drawnSegs = /* @__PURE__ */ new Set();
      const drawnJoints = /* @__PURE__ */ new Set();
      const drawnStubs = /* @__PURE__ */ new Set();
      const pipeHalfOf = (medium) => medium === "power" ? 0.085 : medium === "fluid" ? 0.135 : 0.12;
      const HIGHLIGHT_COLOR = this.theme === "endfield" ? { item: [0.92, 0.62, 0.04], fluid: [0.06, 0.58, 0.88], power: [0.78, 0.16, 0.72] } : { item: [1, 0.84, 0.32], fluid: [0.42, 0.9, 1], power: [1, 0.48, 0.96] };
      const nodeById = new Map(s.nodes.map((n) => [n.id, n]));
      const previewEndpoint = (m) => {
        const def = resolveVisual(m) ?? { w: 1, d: 1, h: 1 };
        const mpPos = previewMap.get(m.id);
        if (mpPos) {
          return { x: mpPos.x, y: mpPos.y, w: def.w, d: def.d, h: def.h };
        }
        return { x: m.x, y: m.y, w: def.w, d: def.d, h: def.h };
      };
      for (const w of s.wires) {
        const isPreviewWire = previewMap.size > 0 && (previewMap.has(w.a) || previewMap.has(w.b));
        let path = paths[w.id] ?? [];
        if (isPreviewWire) {
          const ma = nodeById.get(w.a), mb2 = nodeById.get(w.b);
          if (ma && mb2) {
            const pa = previewEndpoint(ma), pb2 = previewEndpoint(mb2);
            const ax = pa.x + Math.floor(pa.w / 2), ay = pa.y + Math.floor(pa.d / 2);
            const bx = pb2.x + Math.floor(pb2.w / 2), by = pb2.y + Math.floor(pb2.d / 2);
            const pz = w.medium === "power" ? 1 : 0;
            path = ax === bx || ay === by ? [[ax, ay, pz], [bx, by, pz]] : [[ax, ay, pz], [bx, ay, pz], [bx, by, pz]];
          }
        }
        if (!path.length) continue;
        const isTripped = !!w.tripped;
        const isHoverWire = w.id === this.highlightedWire;
        const isSelectedWire = hasSelection && (focusSet.has(w.a) || focusSet.has(w.b));
        const isEmphasized = isHoverWire || isSelectedWire;
        const ovMatch = this.overlay === "normal" || this.overlay === w.medium;
        let col = isTripped ? [1, 0.28, 0.28] : isHoverWire ? [0.65, 1, 1] : isSelectedWire ? HIGHLIGHT_COLOR[w.medium] ?? [1, 0.92, 0.55] : PIPE_COLOR[w.medium] ?? [1, 1, 1];
        if (!isEmphasized && !isTripped) {
          if (!ovMatch) {
            col = [col[0] * 0.25, col[1] * 0.25, col[2] * 0.25];
          } else if (hasSelection) {
            col = [col[0] * 0.34, col[1] * 0.34, col[2] * 0.34];
          } else if (this.overlay !== "normal" && ovMatch) {
            col = [Math.min(1.2, col[0] * 1.28), Math.min(1.2, col[1] * 1.28), Math.min(1.2, col[2] * 1.28)];
          }
        }
        const pipeTex = isTripped || isHoverWire ? "__white" : `pipe:${w.medium}`;
        const uv = this.atlas.uvOf(pipeTex);
        const r = pipeHalfOf(w.medium) * (isHoverWire ? 1.22 : isSelectedWire ? 1.12 : 1);
        const bufForZ = (z0, z1) => isEmphasized ? hpb : z0 >= 1 && z1 >= 1 ? opb : pb;
        const showUnderground = this.mezzanine || isEmphasized;
        const dedupBucket = isEmphasized ? `H:${w.medium}` : `N:${w.medium}:${isTripped ? 1 : 0}:${ovMatch ? 1 : 0}`;
        const drawSeg = (x0, y0, z0, x1, y1, z1) => {
          if (!showUnderground && z0 < 0 && z1 < 0) return;
          const steps = Math.abs(x1 - x0) + Math.abs(y1 - y0) + Math.abs(z1 - z0);
          if (steps <= 1) {
            const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
            const ay = Math.min(y0, y1), by = Math.max(y0, y1);
            const az = Math.min(z0, z1), bz = Math.max(z0, z1);
            const ek = `${dedupBucket}|${ax},${ay},${az}-${bx},${by},${bz}`;
            if (drawnSegs.has(ek)) return;
            drawnSegs.add(ek);
            const cz0 = !showUnderground && z0 < 0 ? 0.02 : z0 + 0.5;
            const cz1 = !showUnderground && z1 < 0 ? 0.02 : z1 + 0.5;
            bufForZ(z0, z1).prism(
              ax + 0.5 - r,
              ay + 0.5 - r,
              Math.min(cz0, cz1) - r,
              bx + 0.5 + r,
              by + 0.5 + r,
              Math.max(cz0, cz1) + r,
              uv,
              col
            );
            return;
          }
          const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0), dz = Math.sign(z1 - z0);
          let runStart = -1;
          let runOverhead = false;
          const flushRun = (endStep) => {
            if (runStart < 0) return;
            const sx0 = x0 + dx * runStart, sy0 = y0 + dy * runStart, sz0 = z0 + dz * runStart;
            const sx1 = x0 + dx * endStep, sy1 = y0 + dy * endStep, sz1 = z0 + dz * endStep;
            const cz0 = !showUnderground && sz0 < 0 ? 0.02 : sz0 + 0.5;
            const cz1 = !showUnderground && sz1 < 0 ? 0.02 : sz1 + 0.5;
            (isEmphasized ? hpb : runOverhead ? opb : pb).prism(
              Math.min(sx0, sx1) + 0.5 - r,
              Math.min(sy0, sy1) + 0.5 - r,
              Math.min(cz0, cz1) - r,
              Math.max(sx0, sx1) + 0.5 + r,
              Math.max(sy0, sy1) + 0.5 + r,
              Math.max(cz0, cz1) + r,
              uv,
              col
            );
            runStart = -1;
          };
          for (let s2 = 0; s2 < steps; s2++) {
            const cx0 = x0 + dx * s2, cy0 = y0 + dy * s2, cz0 = z0 + dz * s2;
            const cx1 = cx0 + dx, cy1 = cy0 + dy, cz1 = cz0 + dz;
            const ax = Math.min(cx0, cx1), bx = Math.max(cx0, cx1);
            const ay = Math.min(cy0, cy1), by = Math.max(cy0, cy1);
            const az = Math.min(cz0, cz1), bz = Math.max(cz0, cz1);
            const ek = `${dedupBucket}|${ax},${ay},${az}-${bx},${by},${bz}`;
            const segOverhead = cz0 >= 1 && cz1 >= 1;
            if (drawnSegs.has(ek)) {
              flushRun(s2);
            } else {
              if (runStart >= 0 && segOverhead !== runOverhead) flushRun(s2);
              drawnSegs.add(ek);
              if (runStart < 0) {
                runStart = s2;
                runOverhead = segOverhead;
              }
            }
          }
          flushRun(steps);
        };
        if (path.length === 1) {
          const [x, y, z] = path[0];
          drawSeg(x, y, z, x, y, z);
        } else {
          for (let i = 0; i < path.length - 1; i++) {
            const [x0, y0, z0] = path[i];
            const [x1, y1, z1] = path[i + 1];
            drawSeg(x0, y0, z0, x1, y1, z1);
          }
        }
        const jr = r + 0.03;
        for (let i = 1; i < path.length - 1; i++) {
          const [jx, jy, jz] = path[i];
          if (!showUnderground && jz < 0) continue;
          const jk = `${dedupBucket}|${jx},${jy},${jz}`;
          if (drawnJoints.has(jk)) continue;
          drawnJoints.add(jk);
          bufForZ(jz, jz).prism(
            jx + 0.5 - jr,
            jy + 0.5 - jr,
            jz + 0.5 - jr,
            jx + 0.5 + jr,
            jy + 0.5 + jr,
            jz + 0.5 + jr,
            uv,
            [Math.min(1.25, col[0] * 1.12), Math.min(1.25, col[1] * 1.12), Math.min(1.25, col[2] * 1.12)]
          );
        }
        const aM = isPreviewWire ? void 0 : nodeById.get(w.a);
        const bM = isPreviewWire ? void 0 : nodeById.get(w.b);
        const drawPortStub = (m, cell) => {
          if (!m || !cell) return;
          const def = resolveVisual(m);
          if (!def) return;
          const [cx, cy, cz] = cell;
          if (!showUnderground && cz < 0) return;
          const sk = `${dedupBucket}|${m.id}|${cx},${cy},${cz}`;
          if (drawnStubs.has(sk)) return;
          drawnStubs.add(sk);
          const px = cx + 0.5, py = cy + 0.5, pz = cz + 0.5;
          const tx = Math.max(m.x, Math.min(m.x + def.w, px));
          const ty = Math.max(m.y, Math.min(m.y + def.d, py));
          const tz = Math.max(0, Math.min(def.h, pz));
          const minX = Math.min(px, tx) - r, maxX = Math.max(px, tx) + r;
          const minY = Math.min(py, ty) - r, maxY = Math.max(py, ty) + r;
          const minZ = Math.min(pz, tz) - r, maxZ = Math.max(pz, tz) + r;
          bufForZ(cz, cz).prism(minX, minY, minZ, maxX, maxY, maxZ, uv, col);
        };
        drawPortStub(aM, path[0]);
        drawPortStub(bM, path[path.length - 1]);
        const liveFlow = typeof w.flow === "number" && Number.isFinite(w.flow) ? w.flow : 0;
        const hasFlow = liveFlow > 1e-4;
        const allowPulse = path.length >= 2 && (isEmphasized || hasFlow && ovMatch && (w.medium !== "power" || this.overlay === "power"));
        if (allowPulse) {
          const ordered = w.reverse ? [...path].reverse() : path;
          const pts = ordered.map(([cx, cy, cz]) => [cx + 0.5, cy + 0.5, cz + 0.5]);
          const cumLen = [0];
          let totalLen = 0;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], b = pts[i + 1];
            totalLen += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
            cumLen.push(totalLen);
          }
          if (totalLen >= 0.75) {
            const pulseCol = isEmphasized ? this.theme === "endfield" ? [0.1, 0.1, 0.1] : [1, 1, 1] : w.medium === "fluid" ? w.flowColor ?? [0.72, 0.96, 1] : w.medium === "power" ? [0.98, 0.72, 1] : [1, 0.92, 0.48];
            const speed = w.medium === "power" ? 3.2 : hasFlow ? Math.min(3.4, 1.8 + Math.log10(1 + liveFlow) * 0.45) : 1.9;
            pulseTracks.push({
              pts,
              cumLen,
              totalLen,
              r,
              step: isEmphasized ? 2.4 : 3.4,
              speed,
              color: pulseCol,
              emphasized: isEmphasized,
              showUnderground
            });
          }
        }
      }
      this.pipes = this.upload(this.pipes, pb.data, pb.count);
      this.overheadPipes = this.upload(this.overheadPipes, opb.data, opb.count);
      this.highlightPipes = this.upload(this.highlightPipes, hpb.data, hpb.count);
      this.pulseTracks = pulseTracks;
      this.updateFlowPulses(this.lastPulseTime >= 0 ? this.lastPulseTime : 0);
      this.quadCount += (pb.count + opb.count + hpb.count) / 6;
      const mb = new MeshBuilder();
      for (const m of s.nodes) {
        if (m.status === "running" || m.status === "idle") continue;
        const def = resolveVisual(m);
        if (!def) continue;
        const col = STATUS_COLOR[m.status] ?? [0.8, 0.8, 0.8];
        const cx = m.x + def.w / 2, cy = m.y + def.d / 2, z = def.h + 0.3;
        const r = 0.16;
        mb.quad(
          [cx, cy - r, z],
          [cx + r, cy, z],
          [cx, cy + r, z],
          [cx - r, cy, z],
          this.atlas.uvOf("__white"),
          col,
          1
        );
        mb.line([cx, cy, z - 0.24], [cx, cy, z - 0.03], col);
      }
      this.markers = this.upload(this.markers, mb.data, mb.count);
      this.quadCount += mb.count / 6;
    }
    // Factory meshes keep the base UV between topology rebuilds. Advance only the
    // active 16x16 GPU tiles; the CPU atlas and numbered portrait frames never change.
    updateMaterials(seconds) {
      const { atlas, gl } = this;
      const origin = (key) => {
        const [u, v] = atlas.uvOf(key);
        return [Math.floor(u * atlas.size), Math.floor(v * atlas.size)];
      };
      for (const key of this.animatedTiles) {
        const frame = textureFrame(atlas.animations[key], seconds);
        if (this.uploadedFrames.get(key) === frame) continue;
        const src = key + ":" + frame;
        let pixels = this.framePixels.get(src);
        if (!pixels) {
          pixels = atlas.ctx.getImageData(...origin(src), atlas.tileSize, atlas.tileSize);
          this.framePixels.set(src, pixels);
        }
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, ...origin(key), gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        this.uploadedFrames.set(key, frame);
      }
    }
    material(key) {
      const strip = this.atlas.animations[key];
      if (!strip) return key;
      if (this.portraitTime !== void 0) return key + ":" + textureFrame(strip, this.portraitTime);
      this.animatedTiles.add(key);
      return key;
    }
    /** 独立 60fps 轻量流向箭头层：每帧只重建活跃/高亮管线的极少顶点，实现丝滑方向流动 */
    updateFlowPulses(nowSec) {
      this.updateMaterials(nowSec);
      this.updateIndustry(nowSec);
      this.lastPulseTime = nowSec;
      const nb = new MeshBuilder();
      const ob = new MeshBuilder();
      const hb = new MeshBuilder();
      const whiteUV = this.atlas.uvOf("__white");
      for (const tr of this.pulseTracks) {
        const offset = (nowSec * tr.speed % tr.step + tr.step) % tr.step;
        const halfW = tr.r * (tr.emphasized ? 0.95 : 0.82);
        const headLen = tr.r * (tr.emphasized ? 1.55 : 1.35);
        const tailLen = tr.r * (tr.emphasized ? 0.72 : 0.62);
        let segIdx = 0;
        for (let dist = offset; dist < tr.totalLen - 0.12; dist += tr.step) {
          while (segIdx < tr.cumLen.length - 2 && tr.cumLen[segIdx + 1] < dist) segIdx++;
          const s0 = tr.cumLen[segIdx];
          const s1 = tr.cumLen[segIdx + 1];
          const segLen = s1 - s0;
          if (segLen < 1e-4) continue;
          const a = tr.pts[segIdx];
          const b = tr.pts[segIdx + 1];
          if (!tr.showUnderground && a[2] < 0.01 && b[2] < 0.01) continue;
          const t = (dist - s0) / segLen;
          const px = a[0] + (b[0] - a[0]) * t;
          const py = a[1] + (b[1] - a[1]) * t;
          const pz = a[2] + (b[2] - a[2]) * t;
          const dx = (b[0] - a[0]) / segLen;
          const dy = (b[1] - a[1]) / segLen;
          const dz = (b[2] - a[2]) / segLen;
          const buf = tr.emphasized ? hb : pz >= 1 ? ob : nb;
          if (Math.abs(dz) > 0.7) {
            const zTip = pz + dz * headLen;
            const zBase = pz - dz * tailLen;
            const fy = py + tr.r + 0.025;
            buf.tri([px - halfW, fy, zBase], [px + halfW, fy, zBase], [px, fy, zTip], whiteUV, tr.color, 1);
            const fx = px + tr.r + 0.025;
            buf.tri([fx, py - halfW, zBase], [fx, py + halfW, zBase], [fx, py, zTip], whiteUV, tr.color, 0.92);
          } else {
            const perpX = -dy;
            const perpY = dx;
            const zTop = pz + tr.r + 0.026;
            const tip = [px + dx * headLen, py + dy * headLen, zTop];
            const left = [px - dx * tailLen + perpX * halfW, py - dy * tailLen + perpY * halfW, zTop];
            const right = [px - dx * tailLen - perpX * halfW, py - dy * tailLen - perpY * halfW, zTop];
            buf.tri(left, right, tip, whiteUV, tr.color, 1);
          }
        }
      }
      this.pulses = this.upload(this.pulses, nb.data, nb.count);
      this.overheadPulses = this.upload(this.overheadPulses, ob.data, ob.count);
      this.highlightPulses = this.upload(this.highlightPulses, hb.data, hb.count);
    }
    get activePulseTrackCount() {
      return this.pulseTracks.length;
    }
    /** 独立 60fps 3D 天气粒子层（主世界下雨/雷暴斜向立体雨丝+地面水花，下雪轻飘雪花；随镜头平移与缩放自动铺满视野） */
    updateWeather(nowSec) {
      if (this.dimBiome !== "overworld" || this.weather === "clear") {
        if (this.weatherBuf) this.weatherBuf.count = 0;
        if (this.weatherSplashBuf) this.weatherSplashBuf.count = 0;
        return;
      }
      const w = this.canvas.width || 1;
      const h = this.canvas.height || 1;
      const ppu = BASE_PPU * this.zoom * this.dpr;
      const halfW = w / 2 / ppu;
      const halfH = h / 2 / ppu;
      const spanX = Math.min(72, Math.max(18, (halfW + halfH * 1.45) * 1.35));
      const spanY = spanX;
      const cx0 = this.center[0];
      const cy0 = this.center[1];
      const anchorX = Math.floor(cx0);
      const anchorY = Math.floor(cy0);
      const minX = anchorX - Math.ceil(spanX * 0.5);
      const minY = anchorY - Math.ceil(spanY * 0.5);
      const isThunder = this.weather === "thunder";
      const isSnow = this.weather === "snow";
      const whiteUV = this.atlas.uvOf("__white");
      const wb = new MeshBuilder();
      const sb = new MeshBuilder();
      const rx = Math.SQRT1_2;
      const ry = -Math.SQRT1_2;
      const windAngleRad = Math.max(-24, Math.min(24, this.rainAngle || (isThunder ? -14 : -8))) * Math.PI / 180;
      const windSlope = Math.tan(windAngleRad);
      const zTop = isSnow ? 15 : 17;
      const count = isSnow ? 180 : isThunder ? 320 : 230;
      const pxWorld = 1 / Math.max(12, BASE_PPU * this.zoom);
      const { sin, floor } = Math;
      const hash01 = (n) => {
        const s = sin(n * 127.1 + 311.7) * 43758.5453123;
        return s - floor(s);
      };
      if (isSnow) {
        const snowCol = [0.95, 0.98, 1];
        const halfS = Math.max(0.06, pxWorld * 2.1);
        const ux = -Math.SQRT1_2 * 0.5;
        const uy = -Math.SQRT1_2 * 0.5;
        const uz = Math.sqrt(0.75);
        for (let i = 0; i < count; i++) {
          const h1 = hash01(i * 3 + 1);
          const h2 = hash01(i * 3 + 2);
          const h3 = hash01(i * 3 + 3);
          const speed = 2.2 + h3 * 1.6;
          const prog = (nowSec * speed / zTop + h2) % 1;
          const z = (1 - prog) * zTop;
          const sway = sin(nowSec * (1.4 + h3 * 1.2) + i) * 0.45;
          const drift = (zTop - z) * windSlope * 0.5 + sway;
          const bx = minX + h1 * spanX + rx * drift;
          const by = minY + hash01(i * 7 + 5) * spanY + ry * drift;
          const r = halfS * (0.75 + h3 * 0.55);
          const p0 = [bx - rx * r - ux * r, by - ry * r - uy * r, z - uz * r];
          const p1 = [bx + rx * r - ux * r, by + ry * r - uy * r, z - uz * r];
          const p2 = [bx + rx * r + ux * r, by + ry * r + uy * r, z + uz * r];
          const p3 = [bx - rx * r + ux * r, by - ry * r + uy * r, z + uz * r];
          wb.quad(p0, p1, p2, p3, whiteUV, snowCol, 0.92 + h3 * 0.08);
        }
      } else {
        const rainCol = isThunder ? [0.76, 0.9, 1] : [0.72, 0.88, 1];
        const splashCol = [0.8, 0.93, 1];
        const halfWDrop = Math.max(0.022, pxWorld * (isThunder ? 1.15 : 0.95));
        const dropLen = isThunder ? 1.55 : 1.22;
        for (let i = 0; i < count; i++) {
          const h1 = hash01(i * 5 + 1);
          const h2 = hash01(i * 5 + 2);
          const h3 = hash01(i * 5 + 3);
          const h4 = hash01(i * 5 + 4);
          const speed = (isThunder ? 24 : 18) + h3 * 7;
          const phase = nowSec * speed / zTop + h2;
          const prog = phase - floor(phase);
          const zBot = (1 - prog) * zTop;
          const zHead = zBot + dropLen * (0.75 + h4 * 0.55);
          const landX = minX + h1 * spanX;
          const landY = minY + h4 * spanY;
          const x0 = landX + rx * (zBot * windSlope);
          const y0 = landY + ry * (zBot * windSlope);
          const x1 = landX + rx * (zHead * windSlope);
          const y1 = landY + ry * (zHead * windSlope);
          const shade = 0.85 + h3 * 0.15;
          wb.quad(
            [x0 - rx * halfWDrop, y0 - ry * halfWDrop, zBot],
            [x0 + rx * halfWDrop, y0 + ry * halfWDrop, zBot],
            [x1 + rx * halfWDrop, y1 + ry * halfWDrop, zHead],
            [x1 - rx * halfWDrop, y1 - ry * halfWDrop, zHead],
            whiteUV,
            rainCol,
            shade
          );
          if (i % 4 === 0 && prog > 0.88) {
            const spT = (prog - 0.88) / 0.12;
            const sr = 0.08 + spT * 0.24;
            const st = Math.max(0.025, pxWorld * 1);
            const sz = 0.045;
            sb.quad([landX - sr, landY - sr, sz], [landX + sr, landY - sr, sz], [landX + sr, landY - sr + st, sz], [landX - sr, landY - sr + st, sz], whiteUV, splashCol, 1 - spT * 0.5);
            sb.quad([landX - sr, landY + sr - st, sz], [landX + sr, landY + sr - st, sz], [landX + sr, landY + sr, sz], [landX - sr, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
            sb.quad([landX - sr, landY - sr, sz], [landX - sr + st, landY - sr, sz], [landX - sr + st, landY + sr, sz], [landX - sr, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
            sb.quad([landX + sr - st, landY - sr, sz], [landX + sr, landY - sr, sz], [landX + sr, landY + sr, sz], [landX + sr - st, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
          }
        }
      }
      this.weatherBuf = this.upload(this.weatherBuf, wb.data, wb.count);
      this.weatherSplashBuf = this.upload(this.weatherSplashBuf, sb.data, sb.count);
    }
    // Only moving parts are streamed. Static walls and routing stay in the scene buffers.
    updateIndustry(seconds) {
      if (!this.effects.length) {
        if (this.effectBuf) this.effectBuf.count = 0;
        return;
      }
      const tick = Math.floor(seconds * 24);
      if (this.effectTick === tick) return;
      this.effectTick = tick;
      const b = new MeshBuilder();
      this.drawIndustry(b, seconds);
      this.effectBuf = this.upload(this.effectBuf, b.data, b.count);
    }
    drawIndustry(b, seconds) {
      const white = this.atlas.uvOf("__white");
      for (const { kind, x, y, z, side, level } of this.effects) {
        const t = seconds + x * 0.37 + y * 0.21;
        const point = (u, v) => side ? [x + 1.043, y + u, z + v] : [x + u, y + 1.043, z + v];
        if (kind === "rotor") {
          this.rotor(b, x, y, z, side, t * 3.2);
        } else if (kind === "fire") {
          for (let i = 0; i < 5; i++) {
            const u = 0.27 + i * 0.115, h = 0.41 + 0.11 * Math.sin(t * 12 + i * 2) + (2 - Math.abs(i - 2)) * 0.08;
            b.quad(point(u - 0.058, 0.23), point(u + 0.058, 0.23), point(u + 0.04, h), point(u - 0.04, h), white, i % 2 ? [1, 0.74, 0.14] : [1, 0.32, 0.045], 1);
          }
        } else if (kind === "steam") {
          for (let i = 0; i < 4; i++) {
            const a = ((t * 0.83 + i * 0.25) % 1 + 1) % 1, radius = 0.055 + 0.05 * Math.sin(a * Math.PI);
            const u = x + 0.5 + 0.21 * a + 0.08 * Math.sin(t * 3 + i), v = y + 0.5 + 0.09 * Math.cos(t * 3 + i);
            const h = z + 1.15 + a * 0.94;
            b.prism(u - radius, v - radius, h, u + radius, v + radius, h + 0.11, white, [0.73, 0.84, 0.95]);
          }
        } else {
          for (let i = 0; i < 3; i++) {
            const u = 0.3 + i * 0.19 + 0.025 * Math.sin(t * 6 + i), v = 0.19 + ((t * 0.6 + i / 3) % 1 + 1) % 1 * level * 0.6;
            b.quad(point(u, v), point(u + 0.045, v), point(u + 0.045, v + 0.045), point(u, v + 0.045), white, [0.85, 0.98, 1], 1);
          }
        }
      }
    }
    /** 用独立的颜色、深度缓冲绘制透明图鉴，不切换游戏相机或重建场景。 */
    drawPortrait(canvas, def) {
      this.drawPortraits(canvas, [{ x: 0, y: 0, width: canvas.width, height: canvas.height, def, running: true }]);
    }
    /** One FBO and one readback for the whole batch. Without a clock, preserve the static preview API. */
    drawPortraits(canvas, views, seconds) {
      const { width, height } = canvas;
      const ctx = canvas.getContext("2d");
      const gl = this.gl;
      if (!ctx || !width || !height || gl.isContextLost()) return;
      const mesh = new MeshBuilder();
      const ranges = [];
      const sceneEffects = this.effects;
      try {
        this.effects = [];
        this.portraitTime = seconds ?? 0;
        for (const { def, running, surfaceColor, width: width2, height: height2, shadow, pixelsPerUnit, rise: reserved } of views) {
          const shadowStart = mesh.count;
          if (shadow) mesh.contacts(def, 0, 0, 0, true);
          const first = mesh.count;
          const m = {
            id: "",
            type: def.tileKey,
            x: 0,
            y: 0,
            rot: 0,
            status: running ? "running" : "idle",
            progress: 0
          };
          this.effects.length = 0;
          this.drawMachine(mesh, def, m, [1, 1, 1], this.machineModel(def, m), seconds === void 0 ? "portrait" : "scene");
          if (running && seconds !== void 0) this.drawPortraitProcess(mesh, def, surfaceColor);
          if (seconds !== void 0 && this.effects.length) this.drawIndustry(mesh, seconds);
          const rise = this.effects.some((e) => e.kind === "steam" && e.z >= def.h - 1) ? 1.2 : 0;
          const vp = portraitProjection(def, width2, height2, reserved ?? rise, pixelsPerUnit);
          ranges.push({ shadowStart, first, count: mesh.count - first, vp });
        }
      } finally {
        this.effects = sceneEffects;
        this.portraitTime = void 0;
      }
      const image = ctx.createImageData(width, height);
      const viewport = gl.getParameter(gl.VIEWPORT);
      const drawFB = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
      const readFB = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      const rb = gl.getParameter(gl.RENDERBUFFER_BINDING);
      const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      const vbo = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      const texture = gl.getParameter(gl.TEXTURE_BINDING_2D);
      const fb = gl.createFramebuffer();
      const color = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
      let buf = null;
      try {
        if (!fb || !color || !depth) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return;
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.BLEND);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniform1f(this.uAlpha, 1);
        buf = this.upload(null, mesh.data, mesh.count);
        views.forEach(({ x, y, width: width2, height: height2 }, i) => {
          const { vp, shadowStart, first, count } = ranges[i];
          gl.viewport(x, y, width2, height2);
          gl.uniformMatrix4fv(this.uVP, false, vp);
          if (shadowStart < first) {
            gl.depthMask(false);
            gl.uniform4fv(this.uShadow, shadowTint.portrait);
            gl.drawArrays(gl.TRIANGLES, shadowStart, first - shadowStart);
            gl.uniform4f(this.uShadow, 0, 0, 0, 0);
            gl.depthMask(true);
          }
          gl.drawArrays(gl.TRIANGLES, first, count);
        });
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(image.data.buffer));
      } finally {
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFB);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFB);
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.enable(gl.BLEND);
        gl.uniformMatrix4fv(this.uVP, false, this.vp);
        gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
        if (buf) {
          gl.deleteVertexArray(buf.vao);
          gl.deleteBuffer(buf.vbo);
        }
        gl.deleteFramebuffer(fb);
        gl.deleteRenderbuffer(color);
        gl.deleteRenderbuffer(depth);
      }
      ctx.putImageData(image, 0, 0);
    }
    static drawMelt(mesh, atlas, def, color, ox, oy, sheen = 1, pitch = 1) {
      const rgb = [(color >> 16) / 255, (color >> 8 & 255) / 255, (color & 255) / 255];
      const x = ox + def.w - 1, y = oy + def.d - 1, z = (def.h - 1) * pitch + 1 - 0.18;
      mesh.quad([ox + 1, oy + 1, z], [x, oy + 1, z], [x, y, z], [ox + 1, y, z], atlas.uvOf("__white"), rgb, sheen);
    }
    /** Process samples for the collection only. Never add these to the live factory. */
    drawPortraitProcess(mesh, def, surfaceColor) {
      const key = def.tileKey;
      if (key === "shape:smeltery" && surfaceColor !== void 0) {
        const t = this.portraitTime ?? 0;
        const sheen = 1 + 0.08 * Math.sin(2 * t) + 0.035 * Math.sin(4.7 * t);
        Renderer.drawMelt(mesh, this.atlas, def, surfaceColor, 0, 0, sheen);
      } else if (key === "shape:steamFuser" || key === "shape:steamOven" || key === "gt_printer_lv") {
        this.effects.push({ kind: "steam", x: (def.w - 1) / 2, y: (def.d - 1) / 2, z: def.h - 1, side: false, level: 0 });
      } else if (key === "gt_ebf") {
        this.effects.push({ kind: "steam", x: 1, y: 1, z: def.h - 1, side: false, level: 0 });
      } else if (key === "gt_electrolyzer_lv" || key === "gt_chemical_bath_lv") {
        this.effects.push({ kind: "bubbles", x: 0, y: 0, z: 0, side: false, level: 0.91 });
      } else if (key === "stone_furnace" || key === "brick_blast_furnace") {
        const brick = key === "brick_blast_furnace";
        const x = def.w / 2, y = def.d + 0.02, z = brick ? 1.26 : 0.125;
        const r = brick ? 0.29 : 0.3125, top = z + (brick ? 0.48 : 0.31);
        mesh.quad(
          [x - r, y, z],
          [x + r, y, z],
          [x + r, y, top],
          [x - r, y, top],
          this.atlas.uvOf(this.material("mc:fire_layer_0")),
          [1, 1, 1],
          1
        );
      }
    }
    machineModel(def, m) {
      const active = m.status === "running";
      const key = def.tileKey;
      const tiles = this.tilesFor(key, active, def.tier);
      const isMulti = !!def.multiblock || key === "portal" || key === "gardenPortal";
      const plan = isMulti ? modelFor(def) : void 0;
      const rot = isMulti ? 0 : m.rot;
      return { key, active, tiles, isMulti, plan, rot };
    }
    drawWorkshop(mesh, key, rot, x, y, tint) {
      const faces = workshopFaces(key, rot);
      if (!faces) return false;
      const world = ([u, v, z]) => [x + u / 16, y + v / 16, z / 16];
      for (const { vertices: [a, b, c, d], tile, crop, normal } of faces) {
        mesh.quad(
          world(a),
          world(b),
          world(c),
          world(d),
          cropWorkshopUV(this.atlas.uvOf(tile), crop),
          tint,
          normal === "z" ? SHADE_TOP : normal === "x" ? SHADE_X : SHADE_Y
        );
      }
      return true;
    }
    /** 只画机器本体；图鉴与实景共用贴图、箱子拼接和控制器，图鉴不加入装配裁切或动态效果。 */
    drawMachine(sb, def, m, tint, model, mode) {
      const { key, active, tiles, isMulti, plan, rot } = model;
      if (plan) {
        const preview = mode === "portrait";
        this.drawBlueprint(sb, plan, def, m, m.x, m.y, tint, preview ? void 0 : def.inspection, preview);
        if (!preview && key === "shape:smeltery" && def.smelteryColor !== void 0 && this.assembly?.id !== m.id) {
          const view = def.inspection;
          if (view?.mode !== "layer" || view.layer === def.h - 1) {
            Renderer.drawMelt(sb, this.atlas, def, def.smelteryColor, m.x, m.y, 1, view?.mode === "explode" ? layerPitch : 1);
          }
        }
        return;
      }
      if (!isMulti && this.drawWorkshop(sb, key, rot, m.x, m.y, tint)) return;
      if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, 0);
        sb.box(m.x, m.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, tint, 1, 0);
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, def.h - 1, 0);
      } else {
        sb.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, rot);
      }
      if (!isMulti && steamRotors.has(key) && (rot === 0 || rot === 1)) {
        this.rotorWindow(sb, m.x, m.y, 0, rot === 1, active && mode === "scene");
      }
      if (!isMulti) return;
      const activeCtrl = `mb:${key}:ctrl:active`;
      const ctrl = active && this.atlas.has(activeCtrl) ? this.material(activeCtrl) : `mb:${key}:ctrl`;
      if (this.atlas.has(ctrl)) {
        const cx = m.x + Math.floor(def.w / 2);
        const cz = def.coilKey ? 0 : Math.max(0, Math.floor(def.h / 2) - 1);
        if (m.rot === 1) {
          const fx = m.x + def.w + 0.01;
          const cy = m.y + Math.floor(def.d / 2);
          sb.quad(
            [fx, cy + 1, cz],
            [fx, cy, cz],
            [fx, cy, cz + 1],
            [fx, cy + 1, cz + 1],
            this.atlas.uvOf(ctrl),
            [1, 1, 1],
            0.85
          );
        } else {
          const fy = m.y + def.d + 0.01;
          sb.quad(
            [cx, fy, cz],
            [cx + 1, fy, cz],
            [cx + 1, fy, cz + 1],
            [cx, fy, cz + 1],
            this.atlas.uvOf(ctrl),
            [1, 1, 1],
            0.92
          );
        }
      }
      if (key === "brick_blast_furnace" || key === "brickBlast") {
        const chimTex = active ? "bbf_chimney_active" : "bbf_chimney";
        const cx = m.x + 1, cy = m.y + 1, zt = def.h + 0.012;
        sb.quad(
          [cx, cy, zt],
          [cx + 1, cy, zt],
          [cx + 1, cy + 1, zt],
          [cx, cy + 1, zt],
          this.atlas.uvOf(chimTex),
          [1, 1, 1],
          1
        );
      }
    }
    rotor(b, x, y, z, side, angle) {
      const uv = this.atlas.uvOf("__white");
      const at = (a, radius) => {
        const u = 0.5 + Math.cos(a) * radius, v = z + 0.5 + Math.sin(a) * radius;
        return side ? [x + 1.046, y + u, v] : [x + u, y + 1.046, v];
      };
      for (let i = 0; i < 6; i++) {
        const a = angle + i * Math.PI / 3;
        b.quad(at(a, 0.07), at(a + 0.82, 0.07), at(a + 0.48, 0.385), at(a - 0.16, 0.345), uv, i % 2 ? [0.48, 0.65, 0.74] : [0.87, 0.94, 1], 1);
      }
    }
    rotorWindow(b, x, y, z, side, running) {
      const white = this.atlas.uvOf("__white");
      const frame = (inset, depth, color) => {
        if (side) b.prism(x + 1, y + inset, z + inset, x + 1 + depth, y + 1 - inset, z + 1 - inset, white, color);
        else b.prism(x + inset, y + 1, z + inset, x + 1 - inset, y + 1 + depth, z + 1 - inset, white, color);
      };
      frame(0.06, 0.028, [0.12, 0.17, 0.21]);
      frame(0.425, 0.065, [0.94, 0.65, 0.24]);
      if (running) this.effects.push({ kind: "rotor", x, y, z, side, level: 0 });
      else this.rotor(b, x, y, z, side, 0);
    }
    drawPortal(mesh, plan, garden, x, y, tint, view, active = false) {
      const frame = this.atlas.uvOf(garden ? "casing:mc_garden_portal:side" : "casing:mc_obsidian:side");
      const surface = this.atlas.uvOf(garden ? "field:gardenPortal" : active ? this.material("mc:portal") : "field:portal");
      for (const b of visibleBlocks(plan, 0, view?.mode, view?.layer)) {
        if (b.part === "F") mesh.prism(x + b.x, y, b.z, x + b.x + 1, y + 1, b.z + 1, frame, tint);
      }
      const [u, v, u1, v1] = surface;
      const sheet = (z, height, lower) => {
        const left = x + 1, right = x + plan.w - 1, mid = y + 0.5;
        mesh.quad(
          [left, mid, z],
          [right, mid, z],
          [right, mid, z + height],
          [left, mid, z + height],
          [u, v1 - (v1 - v) * (lower + height) / 3, u1, v1 - (v1 - v) * lower / 3],
          tint,
          1
        );
      };
      if (view?.mode === "layer") {
        if (view.layer > 0 && view.layer < 4) sheet(view.layer, 1, view.layer - 1);
      } else if (view?.mode === "explode") {
        for (let z = 1; z <= 3; z++) sheet(z * layerPitch, 1, z - 1);
      } else sheet(1, 3, 0);
    }
    drawBlueprint(mesh, plan, def, m, ox, oy, tint, view, preview = false) {
      const key = def.tileKey, active = m.status === "running";
      if (key === "portal" || key === "gardenPortal") {
        this.drawPortal(mesh, plan, key === "gardenPortal", ox, oy, tint, view, active && this.portraitTime !== void 0);
        return;
      }
      const atlas = this.atlas, white = atlas.uvOf("__white");
      const boiler = key.startsWith("power_boiler_");
      const live = active && !preview;
      const casing = boiler && def.tier < 3 ? "bronze" : key === "power_reactor" ? "plascrete" : "solid_steel";
      const texture = key.startsWith("shape:") || key === "schematic" ? def.textureKey ?? key : key;
      const body = atlas.uvOf(atlas.has(`mb:${texture}:body`) ? `mb:${texture}:body` : `casing:${casing}:side`);
      const control = boiler ? "steam_boiler" : key === "power_reactor" ? "gt_chemical_reactor_mv" : "steam_turbine";
      const face = `mb:${texture}:ctrl`;
      const ctrl = atlas.uvOf(atlas.has(face) ? active && atlas.has(face + ":active") ? this.material(face + ":active") : face : this.tilesFor(control, active && !def.residualHeat).front);
      const coil = atlas.uvOf(def.coilKey ?? "mb:gt_ebf:coil");
      const heat = active ? [tint[0] * 1.65, tint[1] * 0.83, tint[2] * 0.5] : tint;
      const facingX = m.rot === 1;
      for (const p of visibleBlocks(plan, m.rot, view?.mode, view?.layer)) {
        if (!preview && this.assembly?.id === m.id && p.z >= this.assembly.layers) continue;
        const x = ox + p.x, y = oy + p.y, z = p.z, top = z + 1;
        if (plan.openBasin && p.z > 0) {
          for (const [a, b, c, d] of collectorRim(p.x, p.y)) {
            mesh.prism(x + a, y + b, z, x + c, y + d, top, body, tint);
          }
          const t = rimWidth;
          const left = x + (p.x ? 0 : t), right = x + (p.x ? 1 - t : 1);
          const back = y + (p.y ? 0 : t), front = y + (p.y ? 1 - t : 1);
          const level = def.liquid?.level ?? 0;
          const depth = z + collectorSurface(level);
          const water = level > 0 ? [0.18 * tint[0], 0.57 * tint[1], 0.88 * tint[2]] : [0.19, 0.14, 0.1];
          const surface = active && level > 0 && this.portraitTime !== void 0 ? atlas.uvOf(this.material("mc:water_still")) : white;
          mesh.quad([left, back, depth], [right, back, depth], [right, front, depth], [left, front, depth], surface, water, 1);
          continue;
        }
        if (p.part === "w" || p.part === "j" || p.part === "q" && key.startsWith("rcTank_")) {
          const mat = key.split("_")[1];
          const tile = `rc:${mat}:${p.part}`;
          const panel = atlas.uvOf(atlas.has(tile) ? tile : "casing:solid_steel:side");
          if (p.part === "j") {
            const ratio = def.liquid?.level ?? 0;
            const fill = Math.max(0, Math.min(1, ratio * plan.h - Math.round(z / (view?.mode === "explode" ? layerPitch : 1))));
            mesh.prism(x + 0.03, y + 0.03, z + 0.02, x + 0.97, y + 0.97, z + 0.98, white, [0.13, 0.21, 0.26]);
            if (fill > 0 && def.liquid) mesh.prism(x + 0.02, y + 0.02, z + 0.01, x + 0.98, y + 0.98, z + fill, white, def.liquid.color);
            for (const dz of [0, 0.9]) mesh.prism(x, y, z + dz, x + 1, y + 1, z + dz + 0.1, white, [0.65, 0.74, 0.78]);
            for (const dx of [0, 0.9]) {
              mesh.prism(x + dx, y + 0.91, z, x + dx + 0.1, y + 1, top, white, [0.6, 0.72, 0.76]);
              mesh.prism(x + 0.91, y + dx, z, x + 1, y + dx + 0.1, top, white, [0.6, 0.72, 0.76]);
            }
          } else {
            if (p.top) mesh.quad([x, y, top], [x + 1, y, top], [x + 1, y + 1, top], [x, y + 1, top], panel, tint, SHADE_TOP);
            if (p.front) mesh.quad([x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, top], [x, y + 1, top], panel, tint, SHADE_Y);
            if (p.right) mesh.quad([x + 1, y + 1, z], [x + 1, y, z], [x + 1, y, top], [x + 1, y + 1, top], panel, tint, SHADE_X);
          }
          continue;
        }
        if ((boiler || key === "power_reactor") && p.x === def.w - 1 && p.y === 0 && p.right) {
          for (const offset of [0.22, 0.62]) {
            const u = x + 1.01, v = y + offset;
            const copper = [0.83 * tint[0], 0.47 * tint[1], 0.22 * tint[2]];
            mesh.prism(u, v, z, u + 0.12, v + 0.12, top, white, copper);
            mesh.prism(u - 0.01, v - 0.03, z + 0.08, u + 0.15, v + 0.15, z + 0.21, white, [0.3, 0.38, 0.44]);
          }
        }
        if (p.part === "b" && p.front) {
          for (const dz of [0.25, 0.45, 0.65]) mesh.prism(x + 0.13, y + 1, z + dz, x + 0.87, y + 1.035, z + dz + 0.085, white, [0.14, 0.16, 0.18]);
        }
        if (p.part === "A" || p.part === "l") {
          const frame2 = p.part === "l" ? [0.65, 0.85, 0.9] : def.tier >= 2 ? [0.48, 0.53, 0.58] : [0.73, 0.48, 0.24];
          for (const dz of [0, 0.91]) {
            for (const dv of [0, 0.91]) {
              mesh.prism(x, y + dv, z + dz, x + 1, y + dv + 0.09, z + dz + 0.09, white, frame2);
              mesh.prism(x + dv, y, z + dz, x + dv + 0.09, y + 1, z + dz + 0.09, white, frame2);
            }
          }
          for (const u of [0, 0.91]) for (const v of [0, 0.91]) mesh.prism(x + u, y + v, z + 0.09, x + u + 0.09, y + v + 0.09, top - 0.09, white, frame2);
          continue;
        }
        if (p.part === "P") {
          for (const u of [0.25, 0.65]) for (const v of [0.25, 0.65]) {
            mesh.prism(x + u - 0.09, y + v - 0.09, z, x + u + 0.09, y + v + 0.09, top, white, [0.91, 0.53, 0.26]);
          }
          for (const dz of [0.06, 0.83]) mesh.prism(x + 0.11, y + 0.11, z + dz, x + 0.91, y + 0.91, z + dz + 0.09, white, [0.39, 0.52, 0.59]);
          continue;
        }
        if (p.part === "v" && key === "power_reactor") {
          const level = Math.min(1, Math.max(0, def.liquid?.level ?? 0));
          const side = p.right && p.x === def.w - 1;
          for (const dz of [0, 0.86]) mesh.prism(x, y, z + dz, x + 1, y + 1, z + dz + 0.14, white, [0.4, 0.6, 0.66]);
          for (const u of [0, 0.92]) for (const v of [0, 0.92]) mesh.prism(x + u, y + v, z + 0.14, x + u + 0.08, y + v + 0.08, z + 0.86, white, [0.68, 0.85, 0.87]);
          if (level > 0 && def.liquid) {
            mesh.prism(x + 0.08, y + 0.08, z + 0.14, x + 0.92, y + 0.92, z + 0.14 + 0.72 * level, white, def.liquid.color);
            if (live && level > 0.1) this.effects.push({ kind: "bubbles", x, y, z, side, level });
          }
          continue;
        }
        if (p.part === "t" && p.front) this.rotorWindow(mesh, x, y, z, false, live);
        if (p.part === "t" && p.right) this.rotorWindow(mesh, x, y, z, true, live);
        if (p.part === "m" && p.top && boiler && live && def.emittingSteam) {
          this.effects.push({ kind: "steam", x, y, z, side: false, level: 0 });
        }
        if (p.part === "H" && (p.front || p.right) && live && key.startsWith("shape:steam") && this.portraitTime !== void 0) {
          this.effects.push({ kind: "steam", x: x + (p.right ? 0.7 : 0), y: y + (p.front ? 0.7 : 0), z: z - 0.7, side: false, level: 0 });
        }
        if (p.part === "s" && (boiler || key === "coke_oven") && (facingX ? p.right : p.front)) {
          if (live && !def.residualHeat) this.effects.push({ kind: "fire", x, y, z, side: facingX, level: 0 });
        }
        const uv = p.part === "h" ? coil : p.part === "I" ? atlas.uvOf("casing:steel:side") : body;
        const tone = p.part === "h" ? heat : tint;
        if (p.top) mesh.quad([x, y, top], [x + 1, y, top], [x + 1, y + 1, top], [x, y + 1, top], uv, tone, SHADE_TOP);
        if (p.front) mesh.quad([x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, top], [x, y + 1, top], uv, tone, SHADE_Y);
        if (p.right) mesh.quad([x + 1, y + 1, z], [x + 1, y, z], [x + 1, y, top], [x + 1, y + 1, top], uv, tone, SHADE_X);
        if (p.part === "V" && p.top) {
          mesh.prism(x + 0.07, y + 0.07, top, x + 0.93, y + 0.93, top + 0.018, white, [0.18, 0.25, 0.29]);
          for (let j = 0; j < 5; j++) {
            const v = y + 0.13 + j * 0.16;
            mesh.prism(x + 0.13, v, top + 0.018, x + 0.87, v + 0.078, top + 0.045, white, [0.69, 0.84, 0.88]);
          }
        }
        if (p.part === "D") {
          const upper = p.z > 2 || p.z === 2 && view?.mode !== "explode";
          const panel = (a, b, c, d, color) => {
            if (facingX) mesh.prism(x + 1, y + a, z + b, x + 1.02, y + c, z + d, white, color);
            else mesh.prism(x + a, y + 1, z + b, x + c, y + 1.02, z + d, white, color);
          };
          panel(0.05, 0, 0.95, 1, [0.41, 0.49, 0.54]);
          const inset = upper ? [0.2, 0.39, 0.46] : [0.68, 0.74, 0.78];
          if (facingX) mesh.prism(x + 1.02, y + 0.16, z + 0.13, x + 1.04, y + 0.84, z + 0.84, white, inset);
          else mesh.prism(x + 0.16, y + 1.02, z + 0.13, x + 0.84, y + 1.04, z + 0.84, white, inset);
        }
        if (p.part === "s" && key === "shape:cleanroom" && p.top) {
          mesh.quad([x, y, top + 0.01], [x + 1, y, top + 0.01], [x + 1, y + 1, top + 0.01], [x, y + 1, top + 0.01], ctrl, tint, 1);
        }
        if (p.part === "m" && p.top) {
          mesh.prism(x + 0.1, y + 0.1, top, x + 0.9, y + 0.9, top + 0.07, white, [0.17, 0.19, 0.22]);
          for (let i = 0; i < 4; i++) {
            const v = y + 0.17 + i * 0.19;
            mesh.prism(x + 0.16, v, top + 0.07, x + 0.84, v + 0.085, top + 0.12, white, active ? [1, 0.59, 0.22] : [0.56, 0.61, 0.66]);
          }
        }
        if (p.part === "s") {
          if (facingX && p.right) mesh.quad([x + 1.01, y + 1, z], [x + 1.01, y, z], [x + 1.01, y, top], [x + 1.01, y + 1, top], ctrl, tint, 0.9);
          if (!facingX && p.front) mesh.quad([x, y + 1.01, z], [x + 1, y + 1.01, z], [x + 1, y + 1.01, top], [x, y + 1.01, top], ctrl, tint, 0.96);
        }
        const port = PORT_TINT[p.part];
        if (!port) continue;
        const frame = [0.13, 0.16, 0.19];
        const light = [port[0] * tint[0], port[1] * tint[1], port[2] * tint[2]];
        if (p.front && p.y === def.d - 1) {
          mesh.prism(x + 0.15, y + 1, z + 0.15, x + 0.85, y + 1.04, z + 0.85, white, frame);
          mesh.prism(x + 0.26, y + 1.04, z + 0.26, x + 0.74, y + 1.06, z + 0.74, white, light);
        }
        if (p.right && p.x === def.w - 1) {
          mesh.prism(x + 1, y + 0.15, z + 0.15, x + 1.04, y + 0.85, z + 0.85, white, frame);
          mesh.prism(x + 1.04, y + 0.26, z + 0.26, x + 1.06, y + 0.74, z + 0.74, white, light);
        }
        if (p.top && (view?.mode === "explode" || view?.mode === "layer")) {
          mesh.prism(x + 0.17, y + 0.17, top, x + 0.83, y + 0.83, top + 0.015, white, frame);
          mesh.prism(x + 0.27, y + 0.27, top + 0.015, x + 0.73, y + 0.73, top + 0.03, white, light);
        }
      }
    }
    tilesFor(type, active = false, tierHint) {
      const a = this.atlas;
      if (a.has(`mb:${type}:body`)) {
        const body = `mb:${type}:body`;
        const top = a.has(`mb:${type}:top`) ? `mb:${type}:top` : body;
        return { top, side: body, front: body };
      }
      if (type === "stone_furnace" && !a.has("m:stone_furnace:front")) {
        return {
          top: "platform_furnace_side",
          side: "platform_furnace_side",
          front: active ? "platform_furnace_active" : "platform_furnace"
        };
      }
      const tier = tierHint ?? 1;
      const fb = tier >= 4 ? "casing:hv" : tier === 3 ? "casing:mv" : tier === 2 ? "casing:lv" : "casing:bronze";
      const face = (name, fallback) => {
        const key = "m:" + type + ":" + name;
        if (active && a.has(key + ":active")) return this.material(key + ":active");
        return a.has(key) ? key : fallback;
      };
      const side = face("side", fb + ":side");
      return { top: face("top", fb + ":top"), side, front: face("front", side) };
    }
    setHologram(h) {
      if (!h) {
        if (this.hologramBuf) this.hologramBuf.count = 0;
        return;
      }
      const mesh = new MeshBuilder(), white = this.atlas.uvOf("__white");
      const color = hologramColors[h.state];
      for (const p of visibleBlocks(h.plan, 0)) {
        const x = h.x + p.x, y = h.y + p.y, z = p.z;
        const tint = p.part === "s" ? [1, 1, 1] : color;
        if (h.plan.openBasin && z > 0) {
          for (const [a, b, c, d] of collectorRim(p.x, p.y)) mesh.prism(x + a, y + b, z, x + c, y + d, z + 1, white, tint);
          continue;
        }
        mesh.prism(x + 0.035, y + 0.035, z + 0.035, x + 0.965, y + 0.965, z + 0.965, white, tint);
      }
      this.hologramBuf = this.upload(this.hologramBuf, mesh.data, mesh.count);
    }
    setCursor(cell) {
      const b = new MeshBuilder();
      if (cell) {
        const { x, y, w, d, color, rot } = cell;
        const z = 0.05;
        b.quad([x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z], this.atlas.uvOf("__white"), color, 1);
        if (rot !== void 0) {
          const edge = [1, 0.96, 0.6];
          const z2 = 0.08;
          const t = 0.16;
          if (rot === 0) b.quad([x, y + d - t, z2], [x + w, y + d - t, z2], [x + w, y + d, z2], [x, y + d, z2], this.atlas.uvOf("__white"), edge, 1);
          else if (rot === 1) b.quad([x + w - t, y, z2], [x + w, y, z2], [x + w, y + d, z2], [x + w - t, y + d, z2], this.atlas.uvOf("__white"), edge, 1);
          else if (rot === 2) b.quad([x, y, z2], [x + w, y, z2], [x + w, y + t, z2], [x, y + t, z2], this.atlas.uvOf("__white"), edge, 1);
          else b.quad([x, y, z2], [x + t, y, z2], [x + t, y + d, z2], [x, y + d, z2], this.atlas.uvOf("__white"), edge, 1);
        }
      }
      this.cursorBuf = this.upload(this.cursorBuf, b.data, b.count);
    }
    drawRoof() {
      if (!this.showGlassRoof || this.dimBiome !== "overworld" || !this.roofBuf?.count) return;
      const gl = this.gl;
      gl.depthMask(false);
      gl.uniform1f(this.uAlpha, 0.16);
      this.draw(this.roofBuf);
      if (this.glowstoneBuf?.count) {
        gl.uniform1f(this.uAlpha, this.mezzanine ? 0.4 : 0.78);
        this.draw(this.glowstoneBuf);
      }
      gl.uniform1f(this.uAlpha, 1);
      gl.depthMask(true);
    }
    render() {
      const gl = this.gl;
      this.chunkTex ??= this.groundFor(this.dimBiome);
      if (this.sizeDirty || this.canvas.width <= 1 || this.canvas.height <= 1) this.resize();
      this.updateCamera();
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(this.uTex, 0);
      if (this.mezzanine) {
        gl.depthMask(false);
        gl.uniform1f(this.uAlpha, 0.14);
        gl.bindTexture(gl.TEXTURE_2D, this.chunkTex);
        const activeGround = this.dimBiome === "garden" ? this.infiniteGround : this.ground;
        if (activeGround) this.draw(activeGround);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniform1f(this.uAlpha, 0.34);
        if (this.structures) this.draw(this.structures);
        if (this.effectBuf?.count) this.draw(this.effectBuf);
        this.drawRoof();
        gl.depthMask(true);
        gl.uniform1f(this.uAlpha, 1);
        if (this.pipes) this.draw(this.pipes);
        if (this.overheadPipes && this.overheadPipes.count > 0) this.draw(this.overheadPipes);
        if (this.pulses && this.pulses.count > 0) this.draw(this.pulses);
        if (this.overheadPulses && this.overheadPulses.count > 0) this.draw(this.overheadPulses);
        if (this.highlightPipes && this.highlightPipes.count > 0) this.draw(this.highlightPipes);
        if (this.highlightPulses && this.highlightPulses.count > 0) this.draw(this.highlightPulses);
        if (this.markers) this.draw(this.markers);
      } else {
        gl.uniform1f(this.uAlpha, 1);
        gl.bindTexture(gl.TEXTURE_2D, this.chunkTex);
        const activeGround = this.dimBiome === "garden" ? this.infiniteGround : this.ground;
        if (activeGround) this.draw(activeGround);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        if (this.zoneFill && this.zoneFill.count > 0) {
          gl.depthMask(false);
          gl.uniform1f(this.uAlpha, this.theme === "endfield" ? 0.16 : 0.14);
          this.draw(this.zoneFill);
          gl.uniform1f(this.uAlpha, 1);
          gl.depthMask(true);
        }
        if (this.zoneBorder && this.zoneBorder.count > 0) {
          gl.depthMask(false);
          gl.uniform1f(this.uAlpha, 0.88);
          this.draw(this.zoneBorder);
          gl.uniform1f(this.uAlpha, 1);
          gl.depthMask(true);
        }
        if (this.shadows?.count) {
          gl.depthMask(false);
          gl.colorMask(true, true, true, false);
          gl.uniform4fv(this.uShadow, shadowTint[this.theme]);
          this.draw(this.shadows);
          gl.uniform4f(this.uShadow, 0, 0, 0, 0);
          gl.colorMask(true, true, true, true);
          gl.depthMask(true);
        }
        if (this.fencesBuf && this.fencesBuf.count > 0) this.draw(this.fencesBuf);
        if (this.structures) this.draw(this.structures);
        if (this.effectBuf?.count) this.draw(this.effectBuf);
        this.drawRoof();
        if (this.decalTex && this.decals && this.decals.count > 0) {
          gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
          this.draw(this.decals);
          gl.bindTexture(gl.TEXTURE_2D, this.tex);
        }
        if (this.pipes) this.draw(this.pipes);
        if (this.pulses && this.pulses.count > 0) this.draw(this.pulses);
        if (this.overheadPipes && this.overheadPipes.count > 0) {
          if (!this.overheadTranslucent || this.overlay === "fluid") {
            this.draw(this.overheadPipes);
            if (this.overheadPulses && this.overheadPulses.count > 0) this.draw(this.overheadPulses);
          } else {
            gl.colorMask(false, false, false, false);
            this.draw(this.overheadPipes);
            gl.colorMask(true, true, true, true);
            gl.depthFunc(gl.LEQUAL);
            gl.depthMask(false);
            gl.uniform1f(this.uAlpha, this.theme === "endfield" ? 0.44 : 0.48);
            this.draw(this.overheadPipes);
            if (this.overheadPulses && this.overheadPulses.count > 0) {
              gl.uniform1f(this.uAlpha, 0.85);
              this.draw(this.overheadPulses);
            }
            gl.depthFunc(gl.LESS);
            gl.depthMask(true);
            gl.uniform1f(this.uAlpha, 1);
          }
        }
        if (this.highlightPipes && this.highlightPipes.count > 0) {
          this.draw(this.highlightPipes);
          if (this.highlightPulses && this.highlightPulses.count > 0) this.draw(this.highlightPulses);
          gl.depthMask(false);
          gl.depthFunc(gl.GREATER);
          gl.uniform1f(this.uAlpha, 0.42);
          this.draw(this.highlightPipes);
          if (this.highlightPulses && this.highlightPulses.count > 0) {
            gl.uniform1f(this.uAlpha, 0.72);
            this.draw(this.highlightPulses);
          }
          gl.depthFunc(gl.LESS);
          gl.uniform1f(this.uAlpha, 1);
          gl.depthMask(true);
        }
        if (this.markers) this.draw(this.markers);
      }
      const cursor = this.cursorBuf;
      const hologram = this.hologramBuf;
      if (hologram && hologram.count > 0) {
        gl.depthMask(false);
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1f(this.uAlpha, 0.34);
        this.draw(hologram);
        gl.uniform1f(this.uAlpha, 1);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
      }
      if (cursor && cursor.count > 0) {
        gl.depthMask(false);
        gl.uniform1f(this.uAlpha, 0.38);
        this.draw(cursor);
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
      const ghost = this.ghostBuf;
      if (ghost && ghost.count > 0) {
        gl.depthMask(false);
        gl.uniform1f(this.uAlpha, 0.66);
        this.draw(ghost);
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
      if (this.dimBiome === "overworld" && this.weather !== "clear") {
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.depthMask(false);
        if (this.weatherSplashBuf && this.weatherSplashBuf.count > 0) {
          gl.uniform1f(this.uAlpha, 0.42);
          this.draw(this.weatherSplashBuf);
        }
        if (this.weatherBuf && this.weatherBuf.count > 0) {
          gl.uniform1f(this.uAlpha, this.weather === "snow" ? 0.78 : this.weather === "thunder" ? 0.62 : 0.52);
          this.draw(this.weatherBuf);
        }
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
    }
    draw(b) {
      const gl = this.gl;
      gl.bindVertexArray(b.vao);
      gl.drawArrays(gl.TRIANGLES, 0, b.count);
    }
    // ── 拾取 ─────────────────────────────────────────────
    rayAt(px, py) {
      const rect = this.canvas.getBoundingClientRect();
      const ndcX = (px - rect.left) / rect.width * 2 - 1;
      const ndcY = 1 - (py - rect.top) / rect.height * 2;
      const near = transformPoint(this.invVP, [ndcX, ndcY, -1]);
      const far = transformPoint(this.invVP, [ndcX, ndcY, 1]);
      const dir = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      return { origin: near, dir: [dir[0] / len, dir[1] / len, dir[2] / len] };
    }
    pickMachine(state, px, py, resolveVisual) {
      const ray = this.rayAt(px, py);
      const getVis = resolveVisual ?? ((m) => this.defaultVisual(m));
      let best = null;
      for (const m of state.nodes) {
        const def = getVis(m);
        if (!def) continue;
        const v = def.inspection;
        const base = v?.mode === "layer" ? v.layer : 0;
        const height = v?.mode === "explode" ? (def.h - 1) * layerPitch + 1 : v?.mode === "layer" ? base + 1 : def.h;
        const t = rayAABB(ray, [m.x, m.y, base], [m.x + def.w, m.y + def.d, height]);
        if (t !== null && (!best || t < best.t)) best = { m, t };
      }
      return best?.m ?? null;
    }
    /** 精确浮点世界坐标拾取（z = 0 平面），用于无漂移的光标中心缩放 */
    pickWorld(px, py) {
      const ray = this.rayAt(px, py);
      const hit = rayPlaneZ(ray, 0);
      if (!hit) return null;
      return [hit[0], hit[1]];
    }
    pickCell(px, py) {
      const w = this.pickWorld(px, py);
      if (!w) return null;
      return { x: Math.floor(w[0]), y: Math.floor(w[1]) };
    }
    /** 找出遮挡住该格的高结构 */
    occluders(state, cx, cy, resolveVisual) {
      const out = /* @__PURE__ */ new Set();
      const target = [cx + 0.5, cy + 0.5, 0.02];
      const eye = [
        target[0] + EYE_DIR[0] * 60,
        target[1] + EYE_DIR[1] * 60,
        60 * EYE_DIR[2]
      ];
      const dir = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]);
      const ray = {
        origin: target,
        dir: [dir[0] / len, dir[1] / len, dir[2] / len]
      };
      const getVis = resolveVisual ?? ((m) => this.defaultVisual(m));
      for (const m of state.nodes) {
        const def = getVis(m);
        if (!def || def.h < 2) continue;
        if (m.x === cx && m.y === cy) continue;
        const t = rayAABB(ray, [m.x, m.y, 0], [m.x + def.w, m.y + def.d, def.h]);
        if (t !== null && t < 58) out.add(m.id);
      }
      return out;
    }
    /** 将屏幕像素位移正确换算到 z=0 地面平面上的世界坐标位移 */
    screenDeltaToWorld(dx, dy) {
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const p0 = rayPlaneZ(this.rayAt(cx, cy), 0);
      const p1 = rayPlaneZ(this.rayAt(cx + dx, cy + dy), 0);
      if (!p0 || !p1) return [0, 0];
      return [p1[0] - p0[0], p1[1] - p0[1]];
    }
    worldToScreen(x, y, z) {
      const p = transformPoint(this.vp, [x, y, z]);
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: rect.left + (p[0] + 1) / 2 * rect.width,
        y: rect.top + (1 - p[1]) / 2 * rect.height
      };
    }
  }
  const { abs, sign, min, max } = Math;
  const DX = new Int8Array([1, 0, -1, 0, 0, 0]);
  const DY = new Int8Array([0, 1, 0, -1, 0, 0]);
  const DZ = new Int8Array([0, 0, 0, 0, 1, -1]);
  const OPP = new Uint8Array([2, 3, 0, 1, 5, 4]);
  const MIN_Z = -3;
  const MAX_Z = 2;
  const NZ = MAX_Z - MIN_Z + 1;
  const BASE_STEP = 1.15;
  const SHARE_STEP = 1;
  class FlatMinHeap {
    states;
    fs;
    gs;
    size = 0;
    constructor(cap = 8192) {
      this.states = new Int32Array(cap);
      this.fs = new Float64Array(cap);
      this.gs = new Float64Array(cap);
    }
    clear() {
      this.size = 0;
    }
    grow() {
      const cap = this.states.length * 2;
      const ns = new Int32Array(cap);
      ns.set(this.states);
      this.states = ns;
      const nf = new Float64Array(cap);
      nf.set(this.fs);
      this.fs = nf;
      const ng = new Float64Array(cap);
      ng.set(this.gs);
      this.gs = ng;
    }
    push(state, g, f) {
      if (this.size >= this.states.length) this.grow();
      let i = this.size++;
      const states = this.states, fs = this.fs, gs = this.gs;
      while (i > 0) {
        const p = i - 1 >> 1;
        if (fs[p] <= f) break;
        states[i] = states[p];
        fs[i] = fs[p];
        gs[i] = gs[p];
        i = p;
      }
      states[i] = state;
      fs[i] = f;
      gs[i] = g;
    }
    popState = 0;
    popG = 0;
    pop() {
      const n = this.size;
      if (n === 0) return false;
      const states = this.states, fs = this.fs, gs = this.gs;
      this.popState = states[0];
      this.popG = gs[0];
      const lastIdx = n - 1;
      this.size = lastIdx;
      if (lastIdx > 0) {
        const ls = states[lastIdx], lf = fs[lastIdx], lg = gs[lastIdx];
        let i = 0;
        for (; ; ) {
          const l = (i << 1) + 1;
          if (l >= lastIdx) break;
          const r = l + 1;
          const m = r < lastIdx && fs[r] < fs[l] ? r : l;
          if (lf <= fs[m]) break;
          states[i] = states[m];
          fs[i] = fs[m];
          gs[i] = gs[m];
          i = m;
        }
        states[i] = ls;
        fs[i] = lf;
        gs[i] = lg;
      }
      return true;
    }
  }
  function defaultSize(_m) {
    return { w: 1, d: 1, h: 1 };
  }
  const MED_CODE = { item: 0, fluid: 1, power: 2 };
  function buildPowerNets(wires) {
    const parent = /* @__PURE__ */ new Map();
    const find = (x) => {
      let r = x;
      while (parent.get(r) && parent.get(r) !== r) r = parent.get(r);
      let c = x;
      while (parent.get(c) && parent.get(c) !== r) {
        const n = parent.get(c);
        parent.set(c, r);
        c = n;
      }
      return r;
    };
    for (const w of wires) {
      if (w.medium !== "power") continue;
      if (!parent.has(w.a)) parent.set(w.a, w.a);
      if (!parent.has(w.b)) parent.set(w.b, w.b);
      const ra = find(w.a), rb = find(w.b);
      if (ra !== rb) parent.set(ra, rb);
    }
    const out = /* @__PURE__ */ new Map();
    for (const w of wires) {
      if (w.medium === "power") out.set(w.id, find(w.a));
    }
    return out;
  }
  function shareGroupKey(w, powerNet) {
    if (w.medium === "power") return `power:${powerNet ?? w.id}`;
    if (w.medium === "fluid") return `fluid:${w.a}:${w.fluid ?? w.id}`;
    return `item:${w.a}`;
  }
  function sinkPortKey(w) {
    if (w.medium === "fluid") return `sink:fluid:${w.b}:${w.fluid ?? w.id}`;
    if (w.medium === "item") return `sink:item:${w.b}`;
    return "";
  }
  function preferredZOf(w) {
    if ((w.level ?? 0) < 0) return -1;
    if (w.medium === "power") return -1;
    if (w.medium === "fluid") return 1;
    return 0;
  }
  function buildLayerCostTable(w, prefZ) {
    const tbl = new Float32Array(NZ);
    for (let zi = 0; zi < NZ; zi++) {
      const nz = zi + MIN_Z;
      if (nz === prefZ) {
        tbl[zi] = 0;
        continue;
      }
      if ((w.level ?? 0) < 0) {
        tbl[zi] = nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.6 + max(0, nz) * 0.6;
      } else if (w.medium === "power") {
        tbl[zi] = nz === -2 ? 0.22 : nz === -3 ? 0.5 : nz === 0 ? 1.15 : 1.8 + nz * 0.5;
      } else if (w.medium === "fluid") {
        tbl[zi] = nz === 2 ? 0.45 : nz === 0 ? 1.85 : nz === -1 ? 1.1 : 1.5 + abs(nz - 1) * 0.3;
      } else {
        tbl[zi] = nz === 1 ? 0.55 : nz === -1 ? 0.65 : nz === -2 ? 0.85 : nz === 2 ? 1.15 : 1.2;
      }
    }
    return tbl;
  }
  function simplify3D(cells) {
    if (cells.length < 3) return cells;
    const out = [cells[0]];
    for (let i = 1; i < cells.length - 1; i++) {
      const [x0, y0, z0] = cells[i - 1];
      const [x1, y1, z1] = cells[i];
      const [x2, y2, z2] = cells[i + 1];
      const d1x = sign(x1 - x0), d1y = sign(y1 - y0), d1z = sign(z1 - z0);
      const d2x = sign(x2 - x1), d2y = sign(y2 - y1), d2z = sign(z2 - z1);
      if (d1x !== d2x || d1y !== d2y || d1z !== d2z) out.push(cells[i]);
    }
    out.push(cells[cells.length - 1]);
    return out;
  }
  function walkVoxels(path, visit) {
    if (!path.length) return;
    if (path.length === 1) {
      visit(path[0][0], path[0][1], path[0][2]);
      return;
    }
    for (let i = 0; i < path.length - 1; i++) {
      const [x0, y0, z0] = path[i];
      const [x1, y1, z1] = path[i + 1];
      const dx = sign(x1 - x0), dy = sign(y1 - y0), dz = sign(z1 - z0);
      const steps = abs(x1 - x0) + abs(y1 - y0) + abs(z1 - z0);
      let x = x0, y = y0, z = z0;
      const start = i === 0 ? 0 : 1;
      if (start === 1) {
        x += dx;
        y += dy;
        z += dz;
      }
      for (let s = start; s <= steps; s++) {
        visit(x, y, z);
        x += dx;
        y += dy;
        z += dz;
      }
    }
  }
  function computePaths3D(state, sizeOf = defaultSize) {
    if (!state.wires.length) {
      return { paths: {}, metrics: { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 } };
    }
    const nodeCount = state.nodes.length;
    const byId = /* @__PURE__ */ new Map();
    const nodeW = new Int16Array(nodeCount);
    const nodeD = new Int16Array(nodeCount);
    const nodeH = new Int16Array(nodeCount);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < nodeCount; i++) {
      const m = state.nodes[i];
      byId.set(m.id, i);
      const s = sizeOf(m);
      const w = s.w, d = s.d, h = s.h ?? 1;
      nodeW[i] = w;
      nodeD[i] = d;
      nodeH[i] = h;
      if (m.x < minX) minX = m.x;
      if (m.y < minY) minY = m.y;
      if (m.x + w > maxX) maxX = m.x + w;
      if (m.y + d > maxY) maxY = m.y + d;
    }
    if (!isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 16;
      maxY = 16;
    }
    const bx0 = minX - 5, bx1 = maxX + 5;
    const by0 = minY - 5, by1 = maxY + 5;
    const W = bx1 - bx0 + 1;
    const H = by1 - by0 + 1;
    const WH = W * H;
    const V = WH * NZ;
    const S2 = V * 6;
    const vidx = (x, y, z) => ((z - MIN_Z) * H + (y - by0)) * W + (x - bx0);
    const machineOcc = new Uint8Array(V);
    const groundMachine = new Uint8Array(WH);
    const portOwnerA = new Int32Array(V);
    const portOwnerB = new Int32Array(V);
    const portOwnerCnt = new Uint8Array(V);
    const markPort = (x, y, z, ownerCode) => {
      if (x < bx0 || x > bx1 || y < by0 || y > by1 || z < MIN_Z || z > MAX_Z) return;
      const v = vidx(x, y, z);
      if (machineOcc[v]) return;
      const c = portOwnerCnt[v];
      if (c === 0) {
        portOwnerA[v] = ownerCode;
        portOwnerCnt[v] = 1;
      } else if (c === 1) {
        if (portOwnerA[v] !== ownerCode) {
          portOwnerB[v] = ownerCode;
          portOwnerCnt[v] = 2;
        }
      } else if (portOwnerA[v] !== ownerCode && portOwnerB[v] !== ownerCode && c < 255) {
        portOwnerCnt[v] = c + 1;
      }
    };
    for (let i = 0; i < nodeCount; i++) {
      const m = state.nodes[i];
      const w = nodeW[i], d = nodeD[i], h = nodeH[i];
      const maxDz = min(h - 1, MAX_Z);
      for (let dx = 0; dx < w; dx++) {
        const gx = m.x + dx;
        for (let dy = 0; dy < d; dy++) {
          const gy = m.y + dy;
          groundMachine[(gy - by0) * W + (gx - bx0)] = 1;
          for (let dz = 0; dz <= maxDz; dz++) {
            machineOcc[vidx(gx, gy, dz)] = 1;
          }
        }
      }
    }
    for (let i = 0; i < nodeCount; i++) {
      const m = state.nodes[i];
      const w = nodeW[i], d = nodeD[i], h = nodeH[i];
      const ownerCode = i + 1;
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          markPort(m.x + dx, m.y + dy, -1, ownerCode);
          if (h <= MAX_Z) markPort(m.x + dx, m.y + dy, h, ownerCode);
        }
      }
      for (let dy = 0; dy < d; dy++) {
        markPort(m.x + w, m.y + dy, 0, ownerCode);
        markPort(m.x - 1, m.y + dy, 0, ownerCode);
      }
      for (let dx = 0; dx < w; dx++) {
        markPort(m.x + dx, m.y + d, 0, ownerCode);
        markPort(m.x + dx, m.y - 1, 0, ownerCode);
      }
    }
    const portCache = /* @__PURE__ */ new Map();
    const getPorts = (nodeIdx, w, prefZ) => {
      const underFlag = (w.level ?? 0) < 0 ? 1 : 0;
      const ck = nodeIdx * 6 + MED_CODE[w.medium] * 2 + underFlag;
      const cached = portCache.get(ck);
      if (cached) return cached;
      const m = state.nodes[nodeIdx];
      const wX = nodeW[nodeIdx], dY = nodeD[nodeIdx], hZ = nodeH[nodeIdx];
      const voxels = [];
      const dirs = [];
      const biases = [];
      const seen = /* @__PURE__ */ new Set();
      const pushIfFree = (x, y, z, dir, bias) => {
        if (x < bx0 || x > bx1 || y < by0 || y > by1 || z < MIN_Z || z > MAX_Z) return;
        const v = vidx(x, y, z);
        if (machineOcc[v] || seen.has(v)) return;
        seen.add(v);
        voxels.push(v);
        dirs.push(dir);
        biases.push(bias);
      };
      const bottomBias = prefZ < 0 ? 0 : w.medium === "fluid" ? 1.8 : 1.35;
      for (let dx = 0; dx < wX; dx++) {
        for (let dy = 0; dy < dY; dy++) pushIfFree(m.x + dx, m.y + dy, -1, 5, bottomBias);
      }
      if (hZ <= MAX_Z) {
        const topBias = prefZ < 0 ? 2.6 : w.medium === "fluid" ? 0.55 : 1.25;
        for (let dx = 0; dx < wX; dx++) {
          for (let dy = 0; dy < dY; dy++) pushIfFree(m.x + dx, m.y + dy, hZ, 4, topBias);
        }
      }
      const maxSideZ = min(hZ - 1, MAX_Z);
      for (let dz = 0; dz <= maxSideZ; dz++) {
        const zBias = w.medium === "fluid" ? dz === 1 ? 0 : dz === 0 ? 0.5 : 0.75 : abs(dz - prefZ) * 0.45;
        for (let dy = 0; dy < dY; dy++) {
          pushIfFree(m.x + wX, m.y + dy, dz, 0, zBias);
          pushIfFree(m.x - 1, m.y + dy, dz, 2, zBias);
        }
        for (let dx = 0; dx < wX; dx++) {
          pushIfFree(m.x + dx, m.y + dY, dz, 1, zBias + 0.25);
          pushIfFree(m.x + dx, m.y - 1, dz, 3, zBias);
        }
      }
      const res = { voxels, dirs, biases };
      portCache.set(ck, res);
      return res;
    };
    const powerNets = buildPowerNets(state.wires);
    const wireCount = state.wires.length;
    const wireAIdx = new Int32Array(wireCount);
    const wireBIdx = new Int32Array(wireCount);
    const wireMed = new Uint8Array(wireCount);
    const wireGroupId = new Int32Array(wireCount);
    const wireSinkId = new Int32Array(wireCount);
    const wirePrefZ = new Int8Array(wireCount);
    const wireLayerCosts = new Array(wireCount);
    const strToId = /* @__PURE__ */ new Map();
    let nextKeyId = 1;
    const intern = (s) => {
      if (!s) return 0;
      let id = strToId.get(s);
      if (id === void 0) {
        id = nextKeyId++;
        strToId.set(s, id);
      }
      return id;
    };
    for (let i = 0; i < wireCount; i++) {
      const w = state.wires[i];
      wireAIdx[i] = byId.get(w.a) ?? -1;
      wireBIdx[i] = byId.get(w.b) ?? -1;
      wireMed[i] = MED_CODE[w.medium];
      wireGroupId[i] = intern(shareGroupKey(w, powerNets.get(w.id)));
      wireSinkId[i] = intern(sinkPortKey(w));
      const pz = preferredZOf(w);
      wirePrefZ[i] = pz;
      wireLayerCosts[i] = buildLayerCostTable(w, pz);
    }
    const occTable = new Array(V);
    const congestion = new Float64Array(V);
    const activeVoxels = [];
    const inActiveVoxels = new Uint8Array(V);
    const gStamp = new Uint32Array(S2);
    const gScore = new Float64Array(S2);
    const came = new Int32Array(S2);
    const goalStamp = new Uint32Array(V);
    const goalBias = new Float32Array(V);
    const heap = new FlatMinHeap(8192);
    let runStamp = 1;
    const checkOcc = (v, wIdx, med, grp, isGoal, sinkId) => {
      const arr = occTable[v];
      if (!arr || arr.length === 0) return 0;
      let shared = false;
      for (let i = 0; i < arr.length; i++) {
        const e = arr[i];
        if (e.wireIdx === wIdx) continue;
        if (e.medCode !== med) return -1;
        const ok = e.groupId === grp || med === 1 && sinkId !== 0 && e.sinkId === sinkId || isGoal && med === 0 && sinkId !== 0 && e.sinkId === sinkId;
        if (!ok) return -1;
        shared = true;
      }
      return shared ? 1 : 0;
    };
    const routeWire = (wIdx, strict) => {
      const ai = wireAIdx[wIdx], bi = wireBIdx[wIdx];
      if (ai < 0 || bi < 0) return null;
      const a = state.nodes[ai], b = state.nodes[bi];
      const w = state.wires[wIdx];
      const med = wireMed[wIdx];
      const grp = wireGroupId[wIdx];
      const sinkId = wireSinkId[wIdx];
      const prefZ = wirePrefZ[wIdx];
      const lCosts = wireLayerCosts[wIdx];
      const ownerA = ai + 1, ownerB = bi + 1;
      const starts = getPorts(ai, w, prefZ);
      const goals = getPorts(bi, w, prefZ);
      if (!starts.voxels.length || !goals.voxels.length) return null;
      runStamp++;
      if (runStamp >= 4294967294) {
        gStamp.fill(0);
        goalStamp.fill(0);
        runStamp = 1;
      }
      const stamp = runStamp;
      for (let i = 0; i < goals.voxels.length; i++) {
        const gv = goals.voxels[i];
        goalStamp[gv] = stamp;
        goalBias[gv] = goals.biases[i];
      }
      const gcx = b.x + (nodeW[bi] - 1) * 0.5;
      const gcy = b.y + (nodeD[bi] - 1) * 0.5;
      const distAB = abs(a.x - b.x) + abs(a.y - b.y);
      const hWeight = distAB > 18 ? 1.25 : 1.08;
      const maxCost = strict ? max(4.5 * distAB + 56, 48) : max(6 * distAB + 240, 220);
      const maxExpansions = strict ? min(12e3, max(3e3, distAB * 240)) : min(4500, max(1500, distAB * 100));
      heap.clear();
      for (let i = 0; i < starts.voxels.length; i++) {
        const sv = starts.voxels[i];
        const sd = starts.dirs[i];
        const isGoal = goalStamp[sv] === stamp;
        const occRes = checkOcc(sv, wIdx, med, grp, isGoal, sinkId);
        if (occRes < 0 && strict) continue;
        const initG = starts.biases[i] + (occRes === 1 ? 0 : congestion[sv]) + (occRes < 0 ? 28 : 0);
        const sk = sv * 6 + sd;
        if (gStamp[sk] !== stamp || initG < gScore[sk]) {
          gStamp[sk] = stamp;
          gScore[sk] = initG;
          came[sk] = -1;
          const zi = sv / WH | 0;
          const rem = sv - zi * WH;
          const yi = rem / W | 0;
          const xi = rem - yi * W;
          const sx = xi + bx0, sy = yi + by0, sz = zi + MIN_Z;
          const h = (abs(sx - gcx) + abs(sy - gcy)) * hWeight + abs(sz - prefZ) * 0.6;
          heap.push(sk, initG, initG + h);
        }
      }
      let endState = -1;
      let expansions = 0;
      while (heap.pop() && expansions++ < maxExpansions) {
        const ck = heap.popState;
        const cg = heap.popG;
        if (gStamp[ck] === stamp && cg > gScore[ck]) continue;
        const cv = ck / 6 | 0;
        if (goalStamp[cv] === stamp) {
          endState = ck;
          break;
        }
        if (cg > maxCost) continue;
        const cd = ck - cv * 6;
        const oppD = OPP[cd];
        const czi = cv / WH | 0;
        const crem = cv - czi * WH;
        const cyi = crem / W | 0;
        const cxi = crem - cyi * W;
        for (let d = 0; d < 6; d++) {
          if (d === oppD) continue;
          const nxi = cxi + DX[d];
          if (nxi < 0 || nxi >= W) continue;
          const nyi = cyi + DY[d];
          if (nyi < 0 || nyi >= H) continue;
          const nzi = czi + DZ[d];
          if (nzi < 0 || nzi >= NZ) continue;
          const xyIdx = nyi * W + nxi;
          const nv = nzi * WH + xyIdx;
          if (machineOcc[nv]) continue;
          const isGoal = goalStamp[nv] === stamp;
          const occRes = checkOcc(nv, wIdx, med, grp, isGoal, sinkId);
          if (occRes < 0 && strict) continue;
          const shared = occRes === 1;
          const stepCost = occRes < 0 ? BASE_STEP + 20 : shared ? SHARE_STEP : BASE_STEP;
          const turnCost = d === cd ? 0 : d >= 4 || cd >= 4 ? 0.9 : 0.45;
          const zCost = isGoal ? goalBias[nv] * 0.35 : lCosts[nzi];
          let extra = shared ? 0 : congestion[nv];
          if (!isGoal && !shared) {
            const pc = portOwnerCnt[nv];
            if (pc > 0) {
              const hasThird = pc > 2 || portOwnerA[nv] !== ownerA && portOwnerA[nv] !== ownerB || pc === 2 && portOwnerB[nv] !== ownerA && portOwnerB[nv] !== ownerB;
              if (hasThird) extra += med === 2 && nzi < 3 ? 0.15 : 0.85;
            }
            if (nzi >= 4 && groundMachine[xyIdx]) {
              extra += 1.15;
            }
          }
          const nextG = cg + stepCost + turnCost + zCost + extra;
          const nk = nv * 6 + d;
          if (gStamp[nk] !== stamp || nextG < gScore[nk]) {
            gStamp[nk] = stamp;
            gScore[nk] = nextG;
            came[nk] = ck;
            const nx = nxi + bx0, ny = nyi + by0, nz = nzi + MIN_Z;
            const h = (abs(nx - gcx) + abs(ny - gcy)) * hWeight + abs(nz - prefZ) * 0.6;
            heap.push(nk, nextG, nextG + h);
          }
        }
      }
      if (endState < 0) return null;
      const cells = [];
      let cur = endState;
      while (cur >= 0) {
        const v = cur / 6 | 0;
        const zi = v / WH | 0;
        const rem = v - zi * WH;
        const yi = rem / W | 0;
        const xi = rem - yi * W;
        cells.push([xi + bx0, yi + by0, zi + MIN_Z]);
        cur = came[cur];
      }
      cells.reverse();
      return simplify3D(cells);
    };
    const regStamp = new Uint32Array(V);
    let regSeq = 1;
    const registerPath = (wIdx, path) => {
      if (!path.length) return;
      const last = path[path.length - 1];
      const lastV = vidx(last[0], last[1], last[2]);
      const med = wireMed[wIdx];
      const grp = wireGroupId[wIdx];
      const sinkId = wireSinkId[wIdx];
      regSeq++;
      const seq = regSeq;
      walkVoxels(path, (x, y, z) => {
        const v = vidx(x, y, z);
        if (v < 0 || v >= V || regStamp[v] === seq) return;
        regStamp[v] = seq;
        let arr = occTable[v];
        if (!arr) {
          arr = [];
          occTable[v] = arr;
        }
        if (!inActiveVoxels[v]) {
          inActiveVoxels[v] = 1;
          activeVoxels.push(v);
        }
        arr.push({
          wireIdx: wIdx,
          medCode: med,
          groupId: grp,
          sinkId: med === 1 || v === lastV ? sinkId : 0
        });
      });
    };
    const unregisterPath = (wIdx, path) => {
      if (!path || !path.length) return;
      walkVoxels(path, (x, y, z) => {
        const v = vidx(x, y, z);
        if (v < 0 || v >= V) return;
        const arr = occTable[v];
        if (!arr) return;
        for (let i = arr.length - 1; i >= 0; i--) {
          if (arr[i].wireIdx === wIdx) arr.splice(i, 1);
        }
      });
    };
    const evaluateCollisions = () => {
      let collisionVoxels = 0;
      const conflictWires = /* @__PURE__ */ new Set();
      const hotVoxels = [];
      for (let k = 0; k < activeVoxels.length; k++) {
        const v = activeVoxels[k];
        const arr = occTable[v];
        if (!arr || arr.length < 2) continue;
        let bad = false;
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            const ea = arr[i], eb = arr[j];
            const ok = ea.medCode === eb.medCode && (ea.groupId === eb.groupId || ea.sinkId !== 0 && ea.sinkId === eb.sinkId);
            if (!ok) {
              bad = true;
              conflictWires.add(ea.wireIdx);
              conflictWires.add(eb.wireIdx);
            }
          }
        }
        if (bad) {
          collisionVoxels++;
          hotVoxels.push(v);
        }
      }
      return { collisionVoxels, conflictWires, hotVoxels };
    };
    const order = [];
    for (let i = 0; i < wireCount; i++) order.push(i);
    const distOf = (i) => {
      const ai = wireAIdx[i], bi = wireBIdx[i];
      if (ai < 0 || bi < 0) return 0;
      const a = state.nodes[ai], b = state.nodes[bi];
      return abs(a.x - b.x) + abs(a.y - b.y);
    };
    order.sort((p, q) => {
      if (wireMed[p] !== wireMed[q]) return wireMed[p] - wireMed[q];
      const dp = distOf(p), dq = distOf(q);
      if (dp !== dq) return dp - dq;
      return state.wires[p].id.localeCompare(state.wires[q].id);
    });
    const wirePaths = new Array(wireCount);
    const fallbackSet = /* @__PURE__ */ new Set();
    const routeOne = (wIdx) => {
      const ai = wireAIdx[wIdx], bi = wireBIdx[wIdx];
      if (ai < 0 || bi < 0) {
        wirePaths[wIdx] = [];
        return;
      }
      fallbackSet.delete(wIdx);
      let path = routeWire(wIdx, true);
      if (!path) {
        path = routeWire(wIdx, false);
        fallbackSet.add(wIdx);
      }
      if (!path) {
        const a = state.nodes[ai], b = state.nodes[bi];
        const ax = a.x + (nodeW[ai] >> 1), ay = a.y + (nodeD[ai] >> 1);
        const bx = b.x + (nodeW[bi] >> 1), by = b.y + (nodeD[bi] >> 1);
        path = simplify3D([[ax, ay, -1], [ax, ay, MIN_Z], [bx, ay, MIN_Z], [bx, by, MIN_Z], [bx, by, -1]]);
      }
      wirePaths[wIdx] = path;
      registerPath(wIdx, path);
    };
    for (let i = 0; i < order.length; i++) routeOne(order[i]);
    let bestEval = evaluateCollisions();
    let bestFallback = fallbackSet.size;
    let bestPaths = wirePaths.slice();
    for (let iter = 0; iter < 3; iter++) {
      const evalRes = iter === 0 ? bestEval : evaluateCollisions();
      if (evalRes.collisionVoxels === 0 && fallbackSet.size === 0) break;
      const seedRip = /* @__PURE__ */ new Set([...evalRes.conflictWires, ...fallbackSet]);
      const toRip = new Set(seedRip);
      if (!toRip.size) break;
      for (let i = 0; i < evalRes.hotVoxels.length; i++) {
        congestion[evalRes.hotVoxels[i]] += 3.2;
      }
      for (const wIdx of seedRip) {
        const w = state.wires[wIdx];
        const prefZ = wirePrefZ[wIdx];
        for (const nIdx of [wireAIdx[wIdx], wireBIdx[wIdx]]) {
          if (nIdx < 0) continue;
          const ports = getPorts(nIdx, w, prefZ);
          for (let pi = 0; pi < ports.voxels.length; pi++) {
            const arr = occTable[ports.voxels[pi]];
            if (!arr) continue;
            for (let ei = 0; ei < arr.length; ei++) {
              const other = arr[ei].wireIdx;
              if (other !== wIdx && toRip.size < 36) toRip.add(other);
            }
          }
        }
      }
      const prevFallback = new Set(fallbackSet);
      for (const wIdx of toRip) unregisterPath(wIdx, wirePaths[wIdx]);
      const ripList = [...toRip].sort((p, q) => {
        const pf = prevFallback.has(p) ? 0 : evalRes.conflictWires.has(p) ? 1 : 2;
        const qf = prevFallback.has(q) ? 0 : evalRes.conflictWires.has(q) ? 1 : 2;
        if (pf !== qf) return pf - qf;
        return distOf(q) - distOf(p) || state.wires[p].id.localeCompare(state.wires[q].id);
      });
      for (let i = 0; i < ripList.length; i++) routeOne(ripList[i]);
      const after = evaluateCollisions();
      const better = after.collisionVoxels < bestEval.collisionVoxels || after.collisionVoxels === bestEval.collisionVoxels && fallbackSet.size < bestFallback;
      if (better) {
        bestEval = after;
        bestFallback = fallbackSet.size;
        bestPaths = wirePaths.slice();
      }
      if (bestEval.collisionVoxels === 0 && bestFallback === 0) break;
    }
    const paths = {};
    let totalVoxels = 0;
    let elevatedWires = 0;
    for (let i = 0; i < wireCount; i++) {
      const p = bestPaths[i] ?? [];
      paths[state.wires[i].id] = p;
      if (!p.length) continue;
      let isElevated = false;
      walkVoxels(p, (_x, _y, z) => {
        totalVoxels++;
        if (z !== 0) isElevated = true;
      });
      if (isElevated) elevatedWires++;
    }
    return {
      paths,
      metrics: {
        totalVoxels,
        elevatedWires,
        collisions: bestEval.collisionVoxels,
        fallbackWires: bestFallback
      }
    };
  }
  const PLUGIN_VERSION = "0.20.16";
  const PLUGIN_CHANGELOG = [
    {
      version: "0.20.16",
      date: "2026-12-30",
      highlights: ["修复透明、透空模型下方的黑色矩形。主视图和机器全家福的接触阴影沿桌腿、锅脚、储罐底框和机器底座柔和渐隐。"]
    },
    {
      version: "0.20.15",
      date: "2026-12-30",
      highlights: ["手机端 3D 顶栏新增「搜机器」入口；背包与机器搜索支持中文输入法组合选词，不再在拼音组合期间打断输入，并继续与 2D 搜索及 3D 箱子高亮同步。"]
    },
    {
      version: "0.20.14",
      date: "2026-12-26",
      highlights: ["优化 3D 布线和地表计算，按主题和维度生态复用地表纹理，首次出图后空闲时预热主世界或花园地表。"]
    },
    {
      version: "0.20.13",
      date: "2026-12-26",
      highlights: ["按 GTNH 原版重绘匠魂工坊、炼药锅、蜂箱、箱子与玻璃储罐。全家福新增 12 个独立收藏位置，大箱、模具箱、九种特殊箱与玻璃储罐分别点亮。"]
    },
    {
      version: "0.20.12",
      date: "2026-12-26",
      highlights: ["3D 工厂中的匠魂冶炼炉现在只显示本炉实际最顶层的熔液。暂停时仍可看到液面，空炉露出炉底。"]
    },
    {
      version: "0.20.11",
      date: "2026-12-26",
      highlights: ["全家福中的匠魂冶炼炉按炉内分层顺序只显示最顶层的熔液，不再并排显示多种熔液。空炉时演示银灰色熔融钢。"]
    },
    {
      version: "0.20.10",
      date: "2026-12-26",
      highlights: ["修复全家福中匠魂冶炼炉误显示岩浆的问题。炉内按实际熔液显示最多四种颜色，空炉时演示锡、钴、铝和金的熔液。"]
    },
    {
      version: "0.20.9",
      date: "2026-12-26",
      highlights: ["机器全家福改为夜港群像。大型结构围绕中央主岛展开，单方块分布在栈桥相连的小码头上，取代逐排展台。横屏和竖屏都能一屏看全 90 项收藏。"]
    },
    {
      version: "0.20.8",
      date: "2026-12-26",
      highlights: ["重新编排机器全家福。多方块结构按体量分层居中展示，消除宽屏上的孤立短排。单方块阵列统一间距与行高，展台两侧保留对称边距。"]
    },
    {
      version: "0.20.7",
      date: "2026-12-26",
      highlights: ["全家福按统一方块比例展示，多方块结构保留真实大小。新增九档无线充电器和 HV 微波能量发射机，十台设备分别收集点亮。"]
    },
    {
      version: "0.20.6",
      date: "2026-12-26",
      highlights: ["全家福中大多数已收集机器可演示工作效果，使用 GTNH 和 MC 原版多帧材质、机械加工与复位动作。补齐激光蚀刻机 8 帧动画及机器侧面和发光层，工厂视图仍按实际运行状态显示。"]
    },
    {
      version: "0.20.5",
      date: "2026-12-25",
      highlights: ["移除全家福平台两侧的黄色装饰点。机器底部的阴影按实际占地尺寸绘制，与主视图使用相同的等距投影，紧贴各自的底座。"]
    },
    {
      version: "0.20.4",
      date: "2026-12-25",
      highlights: ["移除全家福底部的绿色运行指示灯；运行中的机器只由自身 3D 运行动效表现。"]
    },
    {
      version: "0.20.3",
      date: "2026-12-25",
      highlights: ["全家福改用与 3D 工厂相同的模型和渲染器，展示已部署机器的实际运行状态。移除标题栏和底部计数，全屏展示，点击任意位置即可关闭。"]
    },
    {
      version: "0.20.2",
      date: "2026-12-25",
      highlights: [
        "3D 机器浮窗新增可折叠订单队列：查看当前配方与排队订单，直接添加、修改配方、下一批优先、取消、移除和改送机器。",
        "重新设计端口过滤区：输入/输出分组并用图标区分物品和流体，紧凑布局展示全部端口。",
        "容器物品过滤候选优先列出库存已有物品；压缩抽屉与多格抽屉的顶部储量条按原版容量口径计算，物流视图显示最满一格。"
      ]
    },
    {
      version: "0.20.1",
      date: "2026-12-24",
      highlights: ["统一 3D 视图、合成、GTOS 与 AI 顶栏入口的高度、内边距、字距和主题配色。"]
    },
    {
      version: "0.20.0",
      date: "2026-12-24",
      highlights: [
        "合成中心已拆为独立插件，原清单可继续使用。双击工作台打开详情窗。",
        "机器图鉴直接展示全家福。整图自动适配窗口，同系列任一规格即可点亮。"
      ]
    },
    {
      version: "0.19.1",
      date: "2026-12-22",
      highlights: [
        "机器图鉴改为一张可缩放的全家福：26 座结构和 54 个单方块及配套设备。",
        "同系列任一规格即可点亮，未拥有时原位显示黑色剪影。搜索定位后点击可看结构或配方。"
      ]
    },
    {
      version: "0.19.0",
      date: "2026-12-22",
      highlights: [
        "新增机器全家福图鉴：已拥有的机器显示彩色模型，未拥有的显示黑色剪影。",
        "可按名称、ID、类型和拥有状态筛选。点击多方块看结构，点击单方块或配套设备查配方。"
      ]
    },
    {
      version: "0.18.5",
      date: "2026-12-22",
      highlights: ["补齐匠魂冶炼炉底座外圈和炉墙四角，进度条两端贴合炉沿。保留 3×3 敞口，建造用料不变。"]
    },
    {
      version: "0.18.4",
      date: "2026-12-21",
      highlights: [
        "校正匠魂冶炼炉的敞口和内底、洁净室顶置过滤器及双格门，补齐工业高炉双能源仓。",
        "校正蒸汽设备、真空冷冻机、内爆压缩机、石油裂化装置、蒸馏塔和农场的部件示意。"
      ]
    },
    {
      version: "0.18.3",
      date: "2026-12-21",
      highlights: ["建造和合成中心的材料统一显示已有量/需求量，保留缺料颜色，不再重复标注差额。"]
    },
    {
      version: "0.18.2",
      date: "2026-12-21",
      highlights: ["RC 集水器顶部改为敞口，水面随实际储量升降，图鉴与全息投影同步显示槽沿。"]
    },
    {
      version: "0.18.1",
      date: "2026-12-21",
      highlights: ["普通与高压蒸汽设备各自独立列出，直接预览选址。RC 锅炉、工业高炉、多方块农场和 RC 蓄水器保留规格选择。"]
    },
    {
      version: "0.17.0",
      date: "2026-12-21",
      highlights: ["结构图鉴覆盖宿主 144 项多方块，支持搜索、材料清单、四种结构视图与缺料预览。", "RC 蓄水器统一入口，支持铁、钢、铝、不锈钢与底面、高度、仪表玻璃选择，沿用原版造价。", "下界门和花园门使用连续传送面，罐体加载原版材质。"]
    },
    {
      version: "0.16.0",
      date: "2026-12-21",
      highlights: [
        "全息建造：有结构蓝图的多方块可先预览再选址。绿色可建，黄色提示缺料，红色提示位置冲突。",
        "点击地面调整投影，确认后逐层组装；取消或按 Esc 不消耗材料。"
      ]
    },
    {
      version: "0.15.0",
      date: "2026-12-20",
      highlights: [
        "工业动力：RC 锅炉增加管束、炉排和蒸汽，蒸汽轮机增加旋转叶片，焦炉运行时显示炉火。",
        "大型化学反应釜显示外露铜管、观察窗和代表流体槽液位。暂停和堵塞时停止动态效果。"
      ]
    },
    {
      version: "0.14.0",
      date: "2026-12-20",
      highlights: [
        "逐方块结构：MV 坎塔尔电力高炉、砖高炉、焦炉。线圈随运行状态变色。",
        "在设备面板选择完整、剖视、分层或展开。仓位是结构示意，不影响接线、占地与存档。"
      ]
    },
    {
      version: "0.13.0",
      date: "2026-12-19",
      highlights: [
        "合成中心统一配方图鉴、合成清单与 3D 工作台；按 Shift+C 打开，双击工作台直达手工配方。",
        "按物品搜索、查看用途、收藏和批量合成。缺料时可带着配方与数量加入清单，点击原料回查配方，支持手机布局。"
      ]
    },
    {
      version: "0.12.3",
      date: "2026-12-19",
      highlights: ["每个主世界区块的玻璃顶棚嵌入 4×4 排列的萤石，随顶棚开关一起显示或隐藏。"]
    },
    {
      version: "0.12.2",
      date: "2026-12-19",
      highlights: ["主世界草地恢复平整，移除区块内的地面火把和褐色光斑，保留围栏上的火把。"]
    },
    {
      version: "0.12.1",
      date: "2026-12-19",
      highlights: ["主世界玻璃顶棚默认隐藏，可在 3D 底栏切换显示，自动记住本机选择。"]
    },
    {
      version: "0.12.0",
      date: "2026-12-19",
      highlights: [
        "3D 视图与合成清单移入 GTOS 左侧，适配手机窄屏；旧版游戏没有 GTOS 时保留悬浮入口。",
        "可在 3D 视图中按 G 部署设备及建造多方块，双击工作台查看手工配方。",
        "同步移动端面板、框选与整组拖拽、机器及背包增量刷新优化。"
      ]
    },
    {
      version: "0.11.7",
      date: "2026-12-14",
      highlights: [
        "底栏维度切换按钮全面对齐 GTIdle 原版顺序（主世界 → 下界 → 花园 → 末地 → 月球）并接入对应原版方块/传送门图标，同时同步显示自定义花园名称"
      ]
    },
    {
      version: "0.11.6",
      date: "2026-12-14",
      highlights: [
        "为模具桌（stencilTable）、部件加工台（partBuilder）、工具装配台（toolStation）与林业木工机（forestry_carpenter）补齐独立三面贴图，彻底区分于原版工作台并更新内容哈希图集"
      ]
    },
    {
      version: "0.11.5",
      date: "2026-12-14",
      highlights: [
        "合成清单全区域接入 NEI 快捷键（R 查合成配方 / U 查材料用途）：覆盖目标行、原料总览、工序项、喂料清单、副产物、搜索下拉、换配方浮层与多机流体标签，在 2D 任意页面与 3D 视图下均全局生效"
      ]
    },
    {
      version: "0.11.4",
      date: "2026-12-14",
      highlights: [
        "将随身背包的拖拽垃圾桶缩小并移至右上角标题栏「快速归仓」左侧（🗑 丢弃），释放背包底部空间且拖动丢弃更顺手"
      ]
    },
    {
      version: "0.11.3",
      date: "2026-12-14",
      highlights: [
        "合成清单库存统计现已计入本维度机器内部缓存（流体槽与机器输出格），直连产线里堆满的熔融 PE / 冷却液 / 焊锡等不再误报缺料（并带「含机缓」标记与找料定位）",
        "多台同类机器选机时展示每台机器内部的流体与 mB 储量、电路号、自定义名称及订单数，含配方所需流体的机器自动置顶标绿（同步增强原版 2D「选择加工设备」弹窗）"
      ]
    },
    {
      version: "0.11.2",
      date: "2026-12-14",
      highlights: [
        "大幅优化「合成清单」空间利用率：修复被宿主全局 button/input min-height:43px 撑高导致的巨大按钮和迷你模式顶栏挤压溢出问题",
        "原料卡片改为单行紧凑布局（高密度一屏直览），默认优先聚焦显示缺料项并一键折叠/展开「已备齐」原料，打开清单无需滚屏就能同时看到目标、缺料与自底向上工序表"
      ]
    },
    {
      version: "0.11.1",
      date: "2026-12-14",
      highlights: [
        "液体容器（金储罐 / 玻璃储罐 / RC 蓄水器等）的双击悬浮窗体与右侧属性栏新增「丢弃<流体名>」按钮，直接复用原版流体丢弃二次确认弹窗（支持输入 mB 数量与「全部（含余液）」）",
        "随身背包底部新增「🗑 拖到此处丢弃（二次确认）」垃圾桶区域，支持从背包/箱子/机器拖入整组、半组或单件物品，弹出可调整数量的二次确认框后再永久销毁"
      ]
    },
    {
      version: "0.11.0",
      date: "2026-12-14",
      highlights: [
        "新增全局 AE2 风格「手工合成清单（Checklist）」悬浮窗（2D 原版页与 3D 视图全程可用，快捷键 Shift+C / 右下角「✓ 合成清单」/ 3D 顶栏入口）",
        "优先沿用原版收藏配方（bookmarks.recipes）自动展开多目标合成树，支持「扣库存」开关、原地切换任意配方路线、将已自动化中间品「视为底层原料」、多份命名计划持久化与迷你悬浮模式",
        "自底向上拓扑排序工序：手工步骤支持原地一键「手搓此步」与「一键手搓就绪步骤」；机器步骤支持一键「定位机器（3D 飞跃 / 2D 居中）」、打开原版下单窗、展开「喂料清单」并点击原料高亮含料箱子；原版 2D「制造-配方」卡片右上角自动注入「+ 清单」快捷按钮"
      ]
    },
    {
      version: "0.10.4",
      date: "2026-12-14",
      highlights: [
        "2D 连接画布加速优化已合入游戏本体，隐藏右下角与 3D 顶栏的「2D 加速」入口并自动停用旧版外挂钩子，避免与游戏原生实现冲突"
      ]
    },
    {
      version: "0.10.3",
      date: "2026-12-13",
      highlights: [
        "深度重构 3D 布线引擎为扁平 TypedArray 内存池 + 世代印记（彻底消除百万级 Map/Set 哈希与对象 GC），实测全量布线提速 5–7×（花园 1 257 管线从 350–1200ms 降至 ~48ms）",
        "新增按维度拓扑签名缓存的 3D 路由结果：按 F9 开关 3D 或来回切换主世界 / 花园 / 下界时若拓扑未变，0ms 秒开不再重复布线",
        "顺手消除每帧 render() 中重复查询 canvas.clientWidth/Height 造成的强制同步回流（110ms/Trace）"
      ]
    },
    {
      version: "0.10.2",
      date: "2026-12-13",
      highlights: [
        "底栏新增「架空半透」独立开关（默认开启，持久化到 localStorage），可一键在半透明透视与实心架空管廊之间切换"
      ]
    },
    {
      version: "0.10.1",
      date: "2026-12-13",
      highlights: [
        "架空管廊（z >= 1）常规视图升级为 Depth Prepass 干净半透明透视（无管壁自重叠发脏），清晰看穿下方机器正脸、抽屉图标与顶部进度条",
        "选中机器关联连线或切到「流体」Overlay 时架空管自动恢复 100% 实心显示，不牺牲流体排查体验",
        "布线新增走廊软偏好：流体管优先从机器侧面出管并沿机器间过道架空走线，大幅减少直接横穿机器头顶的情况"
      ]
    },
    {
      version: "0.10.0",
      date: "2026-12-13",
      highlights: [
        "完整接入 GTIdle 原生编组（boardGroups）：3D 地板绘制彩色工业分区框与实线安全标线，配可点击悬浮标牌、小地图分区色块与底栏「显示编组」开关",
        "支持 Shift + 单击 / Shift + 拖拽矩形框选多台机器，右侧面板支持创建编组、改名换色、增减成员、解散、一键「全部启动 / 全部暂停」并高亮整组关联 3D 管线",
        "支持整组 3D 拖拽移动预览与原子写回（复用原版 Game.createNodeMovePreview + Game.moveNodes），顶栏搜索框与空选态目录支持一键飞跃整条产线编组"
      ]
    },
    {
      version: "0.9.6",
      date: "2026-12-13",
      highlights: [
        "3D 布线引擎升级工业介质分层管廊：电缆默认走地下夹层 z = -1、物品管走地面 z = 0、流体管走低架桥 z = 1",
        "修复异种流体混管与端点传递膨胀：改为严格同源分组 + 流体带具体流体 ID 区分（异种流体 0 混管），同目标同流体汇入储罐自动并干线",
        "引入 Rip-up & Reroute（拆线重布 + 历史拥堵成本）与可采纳步长权重，并新增渲染层共享管段/法兰去重（消除 Z-fighting 并显著降顶点数）"
      ]
    },
    {
      version: "0.9.5",
      date: "2026-12-13",
      highlights: [
        "管道流向指示升级为独立 60fps 丝滑方向箭头层，彻底告别原先 5Hz 跳闪白点",
        "接入 GTIdle 活体实时边流量（edge.flow / reverse）：空闲管道保持安静整洁，仅正在真实传输物品/流体（及选中高亮连线）时按实际流向流动，流体箭头自动按流体着色"
      ]
    },
    {
      version: "0.9.4",
      date: "2026-12-13",
      highlights: [
        "流体 Overlay 升级：所有带流体槽的机器（化学反应器、蒸馏室、电解机、锅炉、涡轮等）与储罐统一在顶部显示流体储量/输出堆积比例及对应流体色",
        "物流 Overlay 升级：所有带物品槽的机器（按输出槽堆积度优先，无输出槽回退输入槽）与箱子/抽屉统一显示物品堆积进度条（≥80% 黄橙预警、≥95% 橙红满载）",
        "同步优化电力 / 流体 / 物流 Overlay 下的机器高亮判定，改为直接使用真实储能/流体槽/物品槽能力判断"
      ]
    },
    {
      version: "0.9.3",
      date: "2026-12-13",
      highlights: [
        "左上角品牌旁新增当前版本号徽标，点击即可弹出版本更新日志（Changelog）窗口",
        "更新日志弹窗支持经典 / AE / 终末地三套界面风格，并支持点击遮罩或按 Esc 快速关闭"
      ]
    },
    {
      version: "0.9.2",
      date: "2026-12-13",
      highlights: [
        "顶部状态灯升级为真实迷你进度 / 电量 / 储量 / 流体液位条（深色底槽 + 按比例彩色填充）",
        "常规视图按设备主职责显示（加工机看进度、电池箱/发电机看电量、箱子/抽屉看占用率、储罐/锅炉看对应流体色液位，工具/传送门/变压器保持顶面干净）",
        "切换到「电力 Overlay」时，全部具备内部电容的电动加工机与发电/储能设备统一自动切换为电量百分比条"
      ]
    },
    {
      version: "0.9.1",
      date: "2026-12-13",
      highlights: [
        "机器窗体与右侧属性栏接入图文配方条（显示原料/产物图标、EU/t、耗时、电路号与高炉热量）",
        "点击配方条任意原料/产物一键高亮 3D 地图中存有该物品的箱子与机器",
        "3D 视图内支持原生 R / U 查配方快捷键，跳转前保留镜头与已开窗体，按 F9 瞬回原位"
      ]
    },
    {
      version: "0.9.0",
      date: "2026-12-13",
      highlights: [
        "完整适配 GTIdle 经典 / AE / 终末地三套界面风格，支持顶栏一键循环切换并同步原版设置",
        "WebGL2 3D 场景背景、预烘焙单 Quad 区块地砖与悬浮小地图随主题实时换装"
      ]
    },
    {
      version: "0.8.0",
      date: "2026-12-13",
      highlights: [
        "MC Storage Drawers 风格 3D 抽屉正面实时绘制所存物品图标与数量（支持 1×1 / 1×2 / 2×2 抽屉）"
      ]
    },
    {
      version: "0.7.2",
      date: "2026-12-13",
      highlights: [
        "右侧属性栏与悬浮节点窗体支持直接内联修改或清空机器与箱子的自定义名称（自动校验并同步存档）"
      ]
    },
    {
      version: "0.7.1",
      date: "2026-12-13",
      highlights: [
        "修复木工机等多槽位机器的输入/输出网格塌缩为单列的问题，并拆分右侧属性栏的输入与输出槽位"
      ]
    },
    {
      version: "0.7.0",
      date: "2026-12-13",
      highlights: [
        "双击详情窗升级为非遮罩、可自由拖拽的多窗口工作台（可同时打开多个箱子/机器互相拖拽物品）",
        "打开任意节点窗体时自动联动展开 B 键随身背包，移除窗内重复背包区"
      ]
    },
    {
      version: "0.6.2",
      date: "2026-12-13",
      highlights: [
        "窗体与属性栏流体槽接入 GTIdle 原生流体贴图与着色填充条"
      ]
    },
    {
      version: "0.6.1",
      date: "2026-12-13",
      highlights: [
        "移除 230px 固定左栏释放 3D 视野，改为左上角可折叠悬浮小地图 + 顶栏机器搜索 + 「诊断」二级面板"
      ]
    },
    {
      version: "0.6.0",
      date: "2026-12-13",
      highlights: [
        "MC MouseTweaks 风格精准分堆搬运（左拖整组、右拖半组、Alt/中键拖 1 个、Shift/Alt+滚轮逐个转移）",
        "3D ↔ 2D 双向同步机器搜索与物品搜索（支持中文/英文/拼音），同步高亮 3D 含料容器",
        "0 延迟增强悬浮提示（显示物品全名与快速归仓目标箱），修复背包横向滚动条"
      ]
    },
    {
      version: "0.5.1",
      date: "2026-12-13",
      highlights: [
        "新增一键「快速归仓」（Quick-Stack），自动按本维度库存最多的同类箱子归类背包物品并支持满箱顺延"
      ]
    },
    {
      version: "0.5.0",
      date: "2026-12-12",
      highlights: [
        "3D 模式支持手动搬运物品：B 键可拖动悬浮背包、MC 风格双栏搬运窗、直接拖拽投放到 3D 建筑与桶/单元装卸液"
      ]
    },
    {
      version: "0.4.3",
      date: "2026-12-12",
      highlights: [
        "同步读取 GTIdle/GTOS 自定义重命名，底栏新增「显示命名」与「显示 ID」独立悬浮气泡开关"
      ]
    },
    {
      version: "0.4.1",
      date: "2026-12-12",
      highlights: [
        "以 GTIdle Game.state.positions 为唯一数据源（160×320 固定步距双向同步，无需独立位置存储）",
        "3D 移动升级为按住直接拖拽 + 半透明 3D 虚影与简化连线预览；新增 Railcraft 木桶风格 RC 集水器材质",
        "修复开启 2D 加速后流体/气体/电量条被背景遮挡的问题，图集文件名改用不可变内容哈希（v0.4.2）"
      ]
    },
    {
      version: "0.3.4",
      date: "2026-12-11",
      highlights: [
        "新增「2D 加速」开关并基于 Chrome Trace 深度优化（消除 300+ 合成层爆炸、SVG 滤镜与全画布闪烁 + 离屏裁剪，Layerize 提速 14.7×）",
        "优化 3D 缩放手感为 20%–250% 细腻对数缩放（v0.3.2），离线缓存完整 GT5U+MC 原版三面图集（v0.3.0）"
      ]
    }
  ];
  function tankChoices({ Game, ITEMS, STRUCTURES }) {
    const tanks = [];
    for (const row of STRUCTURES ?? []) {
      const out = row.out;
      if (!out) continue;
      const item = ITEMS[out];
      const r = item?.rcTank;
      if (!r) continue;
      const side = r.width - 2;
      const limit = !r.gauge || row.blocked || row.retiredStructure ? 0 : Game.tankGaugeLimit?.(out) ?? 2 * side ** 2 + 4 * side * (r.height - 2) - 1;
      const label = (row.name || item.name)?.split("蓄水器")[0] || r.material;
      tanks.push({ ...r, row, out, label, limit, volume: item.volume });
    }
    return tanks;
  }
  function tankPlan(game, tank, count) {
    const { row, limit, wall, gauge } = tank;
    const gauges = Number.isFinite(count) ? Math.max(0, Math.min(limit, Math.floor(count))) : 0;
    if (row.retiredStructure || row.blocked) return { gauges, input: row.input ?? {}, max: 0 };
    const input = game.structureInputs?.(row.id, { gauges }) ?? { ...row.input };
    if (!game.structureInputs && gauges && gauge) {
      input[wall] -= gauges;
      input[gauge] = gauges;
    }
    return { gauges, input, max: game.buildMax?.(row.id, { gauges }) ?? 0 };
  }
  function readyTank(game, tanks, owned) {
    for (const tank of tanks) {
      const need = tank.row.input?.[tank.wall] ?? 0;
      const gauges = game.state.mode === "sandbox" ? 0 : Math.max(0, need - owned(tank.wall));
      if (gauges > tank.limit || gauges && (!tank.gauge || gauges > owned(tank.gauge))) continue;
      if (tankPlan(game, tank, gauges).max > 0) return { tank, gauges };
    }
  }
  const previewHint = "预览/选址不扣料，确认建造时才扣料。";
  class TankPicker {
    constructor(bridge, stage, materials, preview) {
      this.bridge = bridge;
      this.materials = materials;
      const el = this.dialog;
      el.id = "gt3d-tank-picker";
      el.setAttribute("aria-label", "RC 蓄水器规格");
      el.innerHTML = `
      <style>
        #gt3d-tank-picker { margin:auto; padding:0; width:min(390px,92vw); max-height:90dvh; overflow:auto;
          border:1px solid #435366; border-radius:8px; background:#141921; color:#eef4fc; font-size:13px; }
        #gt3d-tank-picker::backdrop { background:rgba(0,0,0,.56); }
        #gt3d-tank-picker section { display:grid; gap:10px; padding:12px; }
        #gt3d-tank-picker .tank-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
        #gt3d-tank-picker label { display:grid; gap:4px; color:#b6c8db; }
        #gt3d-tank-picker :is(input,select) { box-sizing:border-box; min-width:0; width:100%; background:#10151c;
          color:#eef4fc; padding:5px; border:1px solid #435366; border-radius:4px; font-size:16px; }
        #gt3d-tank-picker :is(input,select,button) { min-height:36px; }
        #gt3d-tank-picker .gt3d-ing-chip { font-size:12px; padding:4px; overflow-wrap:anywhere; }
        #gt3d-tank-picker .gt3d-build-card { gap:8px; }
      </style>
      <div class="gt3d-diag-head"><strong>RC 蓄水器 · 选择规格</strong><button type="button" class="gt3d-btn" aria-label="关闭规格选择">×</button></div>
      <section>
        <div class="tank-fields">
          <label>材质<select name="material"></select></label>
          <label>底面<select name="width"></select></label>
          <label>高度<select name="height"></select></label>
          <label>仪表玻璃（块）<input type="number" min="0" step="1" inputmode="numeric" name="gauges" /></label>
        </div>
        <div aria-live="polite" class="gt3d-build-card"></div>
        <small>${previewHint}</small>
        <button type="button" class="gt3d-btn active">预览/选址</button>
      </section>`;
      stage.append(el);
      this.material = el.querySelector("[name=material]");
      this.width = el.querySelector("[name=width]");
      this.height = el.querySelector("[name=height]");
      this.gauge = el.querySelector("input");
      this.summary = el.querySelector(".gt3d-build-card");
      el.querySelector("button").onclick = () => el.close();
      el.onkeydown = (e) => e.stopPropagation();
      this.gauge.oninput = () => this.refresh();
      this.gauge.onblur = () => {
        if (!this.gauge.value) this.gauge.value = "0";
      };
      el.querySelector("section button").onclick = () => {
        const gauges = this.refresh(true);
        preview(this.selected.row.id, { gauges });
      };
    }
    dialog = document.createElement("dialog");
    material;
    width;
    height;
    gauge;
    summary;
    selected;
    open(tanks, tank, gauges) {
      const options = (el, values, value) => {
        el.replaceChildren(...Array.from(values, ([id, name]) => new Option(name, id)));
        if (values.has(value)) el.value = value;
      };
      options(this.material, new Map(tanks.map((t) => [t.material, t.label])), tank.material);
      this.width.value = this.height.value = "";
      this.gauge.value = String(gauges);
      const select = () => {
        const family = tanks.filter((t) => t.material === this.material.value);
        options(this.width, new Map(family.map((t) => [String(t.width), `${t.width} × ${t.width}`])), this.width.value || String(tank.width));
        const sizes = family.filter((t) => t.width === Number(this.width.value));
        options(this.height, new Map(sizes.map((t) => [String(t.height), `${t.height} 格`])), this.height.value || String(tank.height));
        this.selected = sizes.find((t) => t.height === Number(this.height.value));
        this.gauge.max = String(this.selected.limit);
        this.gauge.disabled = !this.selected.limit;
        this.refresh(true);
      };
      this.material.onchange = this.width.onchange = this.height.onchange = select;
      select();
      this.dialog.showModal();
      this.dialog.scrollTop = 0;
    }
    refresh(normalize2 = false) {
      const tank = this.selected;
      const { gauges, input, max: max2 } = tankPlan(this.bridge.Game, tank, this.gauge.valueAsNumber);
      if (normalize2 || this.gauge.value && this.gauge.valueAsNumber !== gauges) this.gauge.value = String(gauges);
      const capacity = tank.volume ? ` · ${tank.volume.toLocaleString()} mB` : "";
      const status = max2 ? `可建 ${max2} 座` : "暂不可建 · 仍可预览";
      this.summary.classList.toggle("ready", max2 > 0);
      this.summary.innerHTML = `
      <strong>${tank.width} × ${tank.width} × ${tank.height}${capacity}</strong>
      <div>仪表玻璃可替换 0–${tank.limit} 块非框架壁板，保留底部阀门。</div>
      <div>${status} · 材料（可用/需要）</div>
      <div class="gt3d-build-ings">${this.materials(input)}</div>`;
      return gauges;
    }
  }
  class FamilyPicker {
    constructor(bridge, stage, materials, preview) {
      this.bridge = bridge;
      this.materials = materials;
      const el = this.dialog;
      el.id = "gt3d-family-picker";
      el.setAttribute("aria-labelledby", "gt3d-family-title");
      el.innerHTML = `
      <div class="gt3d-diag-head"><strong id="gt3d-family-title"></strong><button type="button" class="gt3d-btn" aria-label="关闭规格选择">×</button></div>
      <section><div class="gt3d-variant-fields"></div>
        <div class="gt3d-build-card" aria-live="polite"><strong></strong><div></div><div></div><div class="gt3d-build-ings"></div></div>
        <small>${previewHint}</small><button type="button" class="gt3d-btn active">预览/选址</button>
      </section>`;
      stage.append(el);
      this.summary = el.querySelector(".gt3d-build-card");
      this.action = el.querySelector("section > button");
      el.querySelector("button").onclick = () => el.close();
      el.onkeydown = (e) => e.stopPropagation();
      this.action.onclick = () => {
        if (this.selected) preview(this.selected.id);
      };
    }
    dialog = document.createElement("dialog");
    selected;
    summary;
    action;
    open(rows2, initial) {
      this.dialog.querySelector("#gt3d-family-title").textContent = `${familyOf(initial).title} · 选择规格`;
      const fields = this.dialog.querySelector(".gt3d-variant-fields");
      fields.replaceChildren();
      mountOptions(fields, rows2, initial, (row) => {
        this.selected = row;
        this.refresh();
      });
      this.selected = initial;
      this.refresh();
      this.dialog.showModal();
      this.dialog.scrollTop = 0;
    }
    refresh() {
      const row = this.selected;
      if (!row) return;
      const { Game, ITEMS } = this.bridge;
      const retired = inactive(row);
      const max2 = retired ? 0 : Game.buildMax?.(row.id) ?? 0;
      const cost = (retired ? void 0 : Game.structureInputs?.(row.id)) ?? row.input ?? {};
      const [title, note, status, chips] = this.summary.children;
      title.textContent = row.name || ITEMS[row.out]?.name || row.id;
      note.textContent = row.note || "";
      status.textContent = (retired ? "旧版已停用 · 仅供预览" : max2 ? `可建 ${max2} 座` : "暂不可建 · 仍可预览") + " · 材料（可用/需要）";
      this.summary.classList.toggle("ready", max2 > 0);
      const html = this.materials(cost);
      if (chips.innerHTML !== html) chips.innerHTML = html;
      this.action.textContent = retired ? "仅预览" : "预览/选址";
    }
  }
  const esc = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const PAGE = 24;
  class Workshop {
    constructor(bridge, stage, button, host) {
      this.bridge = bridge;
      this.button = button;
      this.host = host;
      this.panel.id = this.panel.className = "gt3d-build";
      this.panel.innerHTML = `
      <div class="gt3d-diag-head"><strong>建造与部署</strong><button type="button" id="gt3d-build-close" class="gt3d-btn" aria-label="关闭">×</button></div>
      <div class="gt3d-diag-tabs">
        <button type="button" class="gt3d-btn" data-gt3d-btab="deploy">待部署设备</button>
        <button type="button" class="gt3d-btn" data-gt3d-btab="multiblock">多方块建造</button>
      </div>
      <div class="gt3d-panel-toolbar">
        <input id="gt3d-build-search" type="search" class="gt3d-search" placeholder="名称 / 拼音 / ID" aria-label="搜索" />
        <label class="gt3d-build-toggle"><input id="gt3d-build-only-ready" type="checkbox" />仅看可用</label>
      </div>
      <div id="gt3d-build-body" class="gt3d-diag-body"></div>`;
      stage.append(this.panel);
      this.variants = new FamilyPicker(bridge, stage, (input) => this.inventory().materials(input), (id) => {
        if (!this.valid()) return;
        this.close();
        this.host.preview(id);
      });
      this.picker = new TankPicker(bridge, stage, (input) => this.inventory().materials(input), (id, options) => {
        if (!this.valid()) return;
        this.close();
        this.host.preview(id, options);
      });
      this.body = this.panel.querySelector(".gt3d-diag-body");
      this.query = this.panel.querySelector("input[type=search]");
      this.ready = this.panel.querySelector("input[type=checkbox]");
      button.addEventListener("click", () => this.toggleBuild());
      this.panel.querySelector("button").addEventListener("click", () => this.close());
      this.panel.querySelector(".gt3d-diag-head").onpointerdown = (e) => {
        if (e.button === 0 && window.innerWidth > 820 && !e.target.closest("button")) this.host.drag(this.panel, e);
      };
      this.panel.onpointerdown = () => this.host.front(this.panel);
      this.panel.querySelectorAll("[data-gt3d-btab]").forEach((btn) => {
        btn.onclick = () => {
          this.tab = btn.dataset.gt3dBtab === "deploy" ? "deploy" : "multiblock";
          this.show();
        };
      });
      this.query.oninput = () => {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => this.resetList(), 90);
      };
      this.ready.onchange = () => this.resetList();
      this.body.onclick = (e) => {
        const btn = e.target.closest("button");
        if (!btn || btn.disabled || !this.valid()) return;
        const { page, deploy, tank } = btn.dataset;
        if (btn.dataset.family) {
          const all = this.bridge.STRUCTURES ?? [];
          const initial = all.find((s) => s.id === btn.dataset.family);
          const family = initial && familyOf(initial);
          if (initial && family) this.variants.open(all.filter((s) => familyOf(s)?.key === family.key), initial);
          return;
        }
        if (tank) {
          this.openTankPicker(tank);
          return;
        }
        if (page) {
          this.page += Number(page);
          this.render();
          this.body.scrollTop = 0;
          return;
        }
        if (btn.dataset.preview) {
          this.close();
          this.host.preview(btn.dataset.preview);
          return;
        }
        if (deploy) {
          const result = liveDeployEntity(this.bridge, this.dim, deploy);
          if (!result.ok) {
            this.host.notify(result.msg || "摆放失败", "err");
            this.render();
            return;
          }
          this.close();
          this.host.changed(result.id);
          this.host.notify("已定位到新建筑，按 4 可调整位置", "ok");
        }
      };
    }
    variants;
    picker;
    panel = document.createElement("aside");
    body;
    query;
    ready;
    tab = "deploy";
    dim = "";
    page = 0;
    lastRefresh = 0;
    previous = "";
    searchTimer = 0;
    get isOpen() {
      return this.panel.classList.contains("open");
    }
    close() {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = 0;
      this.picker.dialog.close();
      this.variants.dialog.close();
      this.panel.classList.remove("open");
      this.button.classList.remove("active");
    }
    toggleBuild() {
      if (this.isOpen) this.close();
      else this.show();
    }
    openTankPicker(id) {
      if (!this.isOpen || this.tab !== "multiblock") {
        this.tab = "multiblock";
        this.show();
      }
      if (!this.isOpen || !this.valid()) return;
      const tanks = tankChoices(this.bridge);
      const requested = id ? tanks.filter((t) => t.row.id === id || t.out === id) : tanks;
      if (!requested.length) {
        this.host.notify("未找到对应的蓄水器规格", "err");
        return;
      }
      const ready = readyTank(this.bridge.Game, requested, this.inventory().owned);
      this.picker.open(tanks, ready?.tank ?? requested[0], ready?.gauges ?? 0);
    }
    deployable(type) {
      const def = this.bridge.ITEMS[type];
      return !!(def?.device || def?.container) && !def.global && !def.equipBackpack && !def.seedBag && (!def.portableFluid || !!def.portableDeployable);
    }
    valid() {
      if (this.host.visiting() || this.dim !== this.host.dim()) {
        this.close();
        this.host.notify("仅可操作当前维度的己方设备", "err");
        return false;
      }
      return this.isOpen;
    }
    show() {
      this.dim = this.host.dim();
      this.panel.classList.add("open");
      if (!this.valid()) return;
      this.panel.style.cssText = "";
      this.host.front(this.panel);
      this.button.classList.add("active");
      this.panel.querySelectorAll("[data-gt3d-btab]").forEach((b) => b.classList.toggle("active", this.tab === b.dataset.gt3dBtab));
      this.query.value = "";
      this.ready.checked = false;
      this.ready.parentElement.style.display = this.tab === "deploy" ? "none" : "";
      this.resetList();
    }
    resetList() {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = 0;
      this.page = 0;
      this.render();
      this.body.scrollTop = 0;
    }
    refresh(now) {
      if (this.isOpen && !this.searchTimer && now - this.lastRefresh >= 1e3 && !this.body.matches(":active")) this.render();
    }
    inventory() {
      const { Game, ITEMS } = this.bridge;
      const stock = Game.craftQuantityReader?.(this.dim);
      const owned = (id) => stock?.owned(id) ?? Game.count?.(id, this.dim) ?? 0;
      const sandbox = Game.state.mode === "sandbox";
      const materials = (input) => Object.entries(input).map(([id, need]) => {
        const have = owned(id);
        const lack = !sandbox && have < need;
        const quantity = sandbox ? `×${need}` : `${have}/${need}`;
        return `<span class="gt3d-ing-chip ${lack ? "lack" : "ok"}" data-gt3d-item="${esc(id)}">${this.bridge.itemImage?.(id) || ""}${esc(ITEMS[id]?.name || id)} ${quantity}</span>`;
      }).join("");
      return { owned, materials };
    }
    render() {
      if (!this.valid()) return;
      this.lastRefresh = performance.now();
      if (this.variants.dialog.open) {
        this.variants.refresh();
        return;
      }
      if (this.picker.dialog.open) {
        this.picker.refresh();
        return;
      }
      const { Game, ITEMS, STRUCTURES } = this.bridge;
      const q = this.query.value.trim().toLowerCase();
      const label = (id) => ITEMS[id]?.name || id;
      const icon = (id) => this.bridge.itemImage?.(id) || "";
      const matches = (item, extra) => !q || extra.toLowerCase().includes(q) || matchesItemQuery(this.bridge, item, q);
      const rows2 = [];
      const card = (item, title, note, buttons, ingredients = "") => `
      <div class="gt3d-build-card">
        <div class="gt3d-build-card-top">
          <span data-gt3d-item="${esc(item)}">${icon(item)}</span>
          <div class="gt3d-build-card-meta"><div class="gt3d-build-card-name">${esc(title)}</div>
            <div class="gt3d-build-card-sub">${esc(note)}</div></div>
          <div class="gt3d-build-card-acts">${buttons}</div>
        </div>
        ${ingredients ? `<div class="gt3d-build-ings">${ingredients}</div>` : ""}
      </div>`;
      if (this.tab === "deploy") {
        for (const e of Game.deployables?.(this.dim) ?? []) {
          if (!this.deployable(e.type) || !matches(e.type, `${e.id} ${e.label || ""}`)) continue;
          const source = !e.storage || e.storage === "inventory" ? "随身背包" : `容器 ${e.storage}`;
          rows2.push({ ready: true, html: () => card(
            e.type,
            e.label || label(e.type),
            `${source} · ${e.id}`,
            `<button type="button" class="gt3d-btn active" data-deploy="${esc(e.id)}">摆放</button>`
          ) });
        }
      } else {
        const { owned, materials } = this.inventory();
        const tanks = tankChoices(this.bridge);
        const hits = tanks.filter((t) => matches(t.out, `RC 蓄水器 储罐 ${t.row.id} ${t.row.name || ""} ${t.material} ${t.width}x${t.width}x${t.height}`));
        if (hits.length) {
          const ready = readyTank(Game, hits, owned);
          const choice = ready?.tank ?? hits[0];
          if (ready || !this.ready.checked) rows2.push({ ready: !!ready, html: () => card(
            choice.out,
            "RC 蓄水器",
            `${ready ? "有可建规格" : "暂不可建"} · ${new Set(tanks.map((t) => t.material)).size} 种材质 · ${tanks.length} 种规格`,
            `<button type="button" class="gt3d-btn" data-tank="${esc(choice.row.id)}">选择规格</button>`
          ) });
        }
        const candidates = (STRUCTURES ?? []).filter((s) => s.out && !ITEMS[s.out]?.rcTank);
        const groups = groupStructures(candidates, (s) => matches(s.out, variantText(s)) || q.split(/\s+/).every((term) => variantText(s).toLowerCase().includes(term)));
        for (const group of groups) {
          const ready = group.hits.find((s2) => !inactive(s2) && (Game.buildMax?.(s2.id) ?? 0) > 0);
          if (!ready && this.ready.checked) continue;
          const s = ready ?? group.hits.find((row) => !inactive(row)) ?? group.hits[0];
          if (group.family) {
            const count = group.rows.filter((row) => !inactive(row)).length;
            const detail = q ? s.name ?? s.id : `${group.family.axes.join(" / ")} · ${count} 种现行规格`;
            const state = inactive(s) ? "已停用 · 仅供预览" : ready ? "有可建规格" : "暂不可建";
            rows2.push({ ready: !!ready, html: () => card(
              s.out,
              group.family.title,
              `${state} · ${detail}`,
              `<button type="button" class="gt3d-btn" data-family="${esc(s.id)}">选择规格</button>`
            ) });
            continue;
          }
          const max2 = ready ? Game.buildMax?.(s.id) ?? 0 : 0;
          const status = inactive(s) ? "已停用 · 仅供预览" : max2 ? `可建 ${max2}` : "暂不可建";
          rows2.push({ ready: max2 > 0, html: () => card(
            s.out,
            s.name || label(s.out),
            `${status} · ${s.note || s.id}`,
            `<button type="button" class="gt3d-btn" data-preview="${esc(s.id)}">预览/选址</button>`,
            materials((inactive(s) ? void 0 : Game.structureInputs?.(s.id)) ?? s.input ?? {})
          ) });
        }
      }
      rows2.sort((a, b) => Number(b.ready) - Number(a.ready));
      this.page = Math.min(this.page, Math.max(0, Math.ceil(rows2.length / PAGE) - 1));
      this.display(rows2.slice(this.page * PAGE, (this.page + 1) * PAGE), rows2.length);
    }
    display(rows2, total) {
      const pages = Math.max(1, Math.ceil(total / PAGE));
      const pager = pages < 2 ? "" : `<div class="gt3d-diag-tabs">
      <button type="button" class="gt3d-btn" data-page="-1" ${this.page ? "" : "disabled"}>上一页</button>
      <span>${this.page + 1}/${pages}</span>
      <button type="button" class="gt3d-btn" data-page="1" ${this.page + 1 < pages ? "" : "disabled"}>下一页</button></div>`;
      const hint = this.tab === "multiblock" ? `<div class="gt3d-build-card-sub">${previewHint}</div>` : "";
      const html = pager + hint + (rows2.map((row) => row.html()).join("") || (this.tab === "deploy" ? "没有匹配的待部署设备。可先打开「合成」制作工作台。" : "暂无匹配结果，试试其他关键词或取消筛选。"));
      if (html !== this.previous) {
        this.body.innerHTML = html;
        this.previous = html;
      }
    }
  }
  const CELL_PX = 128;
  const GRID_COLS = 16;
  const ATLAS_PX = CELL_PX * GRID_COLS;
  function loadIcon(url) {
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
  function drawCountBadge(ctx, text2, cx, cy, fontSize, maxWidth) {
    ctx.save();
    ctx.font = `700 ${fontSize}px ui-monospace, Consolas, "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const metrics = ctx.measureText(text2);
    const bw = Math.min(maxWidth, Math.ceil(metrics.width) + 10);
    const bh = fontSize + 5;
    ctx.fillStyle = "rgba(18, 12, 6, 0.78)";
    ctx.fillRect(Math.round(cx - bw / 2), Math.round(cy - bh / 2), bw, bh);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.95)";
    ctx.strokeText(text2, cx, cy + 0.5, maxWidth);
    ctx.fillStyle = "#fff9eb";
    ctx.fillText(text2, cx, cy + 0.5, maxWidth);
    ctx.restore();
  }
  class DrawerFaceManager {
    constructor(bridge) {
      this.bridge = bridge;
      this.canvas = document.createElement("canvas");
      this.canvas.width = ATLAS_PX;
      this.canvas.height = ATLAS_PX;
      this.ctx = this.canvas.getContext("2d");
      this.ctx.imageSmoothingEnabled = false;
    }
    canvas;
    ctx;
    entries = /* @__PURE__ */ new Map();
    nextSlot = 0;
    iconCache = /* @__PURE__ */ new Map();
    loadingIcons = /* @__PURE__ */ new Set();
    pendingRedraw = false;
    dirty = false;
    readDrawerSlots(gtType, items) {
      const mode = gtType === "oakDrawer4" ? 4 : gtType === "oakDrawer2" || gtType === "oakCompDrawer" ? 2 : 1;
      const rows2 = Object.entries(items).filter(([, n]) => n > 0).map(([item, n]) => ({ item, n })).sort((a, b) => b.n - a.n || a.item.localeCompare(b.item)).slice(0, mode);
      return { mode, slots: rows2 };
    }
    ensureIcon(itemId) {
      if (this.iconCache.has(itemId)) return this.iconCache.get(itemId) ?? null;
      if (this.loadingIcons.has(itemId)) return null;
      const iconKey = this.bridge.ITEMS[itemId]?.icon;
      const url = iconKey && this.bridge.assetURL ? this.bridge.assetURL(iconKey) : "";
      if (!url) {
        this.iconCache.set(itemId, null);
        return null;
      }
      this.loadingIcons.add(itemId);
      void loadIcon(url).then((img) => {
        this.loadingIcons.delete(itemId);
        this.iconCache.set(itemId, img);
        this.pendingRedraw = true;
      });
      return null;
    }
    syncScene(scene) {
      const forceAll = this.pendingRedraw;
      this.pendingRedraw = false;
      let changed = false;
      for (const m of scene.state.nodes) {
        const nm = scene.meta.get(m.id);
        if (!nm || !/^oak.*Drawer/i.test(nm.gtType)) continue;
        const { mode, slots } = this.readDrawerSlots(nm.gtType, nm.items);
        if (!slots.length) {
          if (this.entries.has(m.id)) {
            this.entries.delete(m.id);
            changed = true;
          }
          continue;
        }
        const iconState = slots.map((s) => this.ensureIcon(s.item) ? "1" : "0").join("");
        const sig = `${mode}|${iconState}|${slots.map((s) => `${s.item}:${Math.round(s.n)}`).join(",")}`;
        let entry = this.entries.get(m.id);
        if (!entry) {
          if (this.nextSlot >= GRID_COLS * GRID_COLS) continue;
          const slot = this.nextSlot++;
          const col = slot % GRID_COLS;
          const row = Math.floor(slot / GRID_COLS);
          const inset = 1;
          entry = {
            slot,
            sig: "",
            uv: [
              (col * CELL_PX + inset) / ATLAS_PX,
              (row * CELL_PX + inset) / ATLAS_PX,
              ((col + 1) * CELL_PX - inset) / ATLAS_PX,
              ((row + 1) * CELL_PX - inset) / ATLAS_PX
            ]
          };
          this.entries.set(m.id, entry);
        }
        if (forceAll || entry.sig !== sig) {
          entry.sig = sig;
          this.paintDrawerFace(entry.slot, mode, slots);
          changed = true;
        }
      }
      if (changed) this.dirty = true;
      return changed;
    }
    paintDrawerFace(slotIndex, mode, slots) {
      const col = slotIndex % GRID_COLS;
      const row = Math.floor(slotIndex / GRID_COLS);
      const ox = col * CELL_PX;
      const oy = row * CELL_PX;
      const ctx = this.ctx;
      ctx.save();
      ctx.clearRect(ox, oy, CELL_PX, CELL_PX);
      ctx.translate(ox, oy);
      ctx.imageSmoothingEnabled = false;
      const drawItemIcon = (itemId, x, y, sz) => {
        const img = this.iconCache.get(itemId);
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const w = img.naturalWidth, h = img.naturalHeight;
          if (h > w && h % w === 0) {
            ctx.drawImage(img, 0, 0, w, w, x, y, sz, sz);
          } else {
            ctx.drawImage(img, 0, 0, w, h, x, y, sz, sz);
          }
        } else {
          ctx.fillStyle = "rgba(230, 210, 170, 0.75)";
          ctx.fillRect(x + 4, y + 4, sz - 8, sz - 8);
        }
      };
      if (mode === 1) {
        const s = slots[0];
        if (s) {
          drawItemIcon(s.item, 36, 22, 56);
          drawCountBadge(ctx, formatCount(s.n), 64, 96, 22, 92);
        }
      } else if (mode === 2) {
        const rowsY = [22, 74];
        for (let i = 0; i < Math.min(2, slots.length); i++) {
          const s = slots[i];
          const y0 = rowsY[i];
          drawItemIcon(s.item, 24, y0, 32);
          drawCountBadge(ctx, formatCount(s.n), 82, y0 + 16, 18, 48);
        }
      } else {
        const quads = [[20, 18], [72, 18], [20, 72], [72, 72]];
        for (let i = 0; i < Math.min(4, slots.length); i++) {
          const s = slots[i];
          const [qx, qy] = quads[i];
          drawItemIcon(s.item, qx + 5, qy + 1, 26);
          drawCountBadge(ctx, formatCount(s.n), qx + 18, qy + 33, 14, 38);
        }
      }
      ctx.restore();
    }
    uvFor(nodeId) {
      return this.entries.get(nodeId)?.uv ?? null;
    }
    reset() {
      this.entries.clear();
      this.nextSlot = 0;
      this.ctx.clearRect(0, 0, ATLAS_PX, ATLAS_PX);
      this.dirty = true;
    }
  }
  function filterItemIds(items, ids = Object.keys(items)) {
    return ids.filter((id) => {
      if (!Object.hasOwn(items, id)) return false;
      const item = items[id];
      return !item.fluid && !item.device && !item.container && !item.tool;
    });
  }
  function inventoryFirst(ids, inventory) {
    const stocked = [];
    const rest = [];
    for (const id of ids) {
      if (inventory && inventory[id] > 0) stocked.push(id);
      else rest.push(id);
    }
    return stocked.concat(rest);
  }
  function prioritizeContainerItems(bridge, nodeId) {
    const dialog = document.querySelector("#dialog[open]");
    if (!dialog) return;
    const inventory = () => bridge.Game.node(nodeId)?.inventory;
    const select = dialog.querySelector("#port-filter");
    if (select) {
      const stock = inventory();
      const all = select.options[0];
      if (!stock || all?.value !== "") return;
      const stocked = Array.from(select.options).filter((option) => option.value && stock[option.value] > 0);
      if (!stocked.length) return;
      const value = select.value;
      all.after(...stocked);
      select.value = value;
      return;
    }
    const grid = dialog.querySelector("#filter-item-grid");
    const chips = dialog.querySelector("#filter-selected");
    const search = dialog.querySelector("#filter-search");
    const prev = dialog.querySelector("#filter-prev");
    const next = dialog.querySelector("#filter-next");
    const label = dialog.querySelector("#filter-page");
    const { itemImage } = bridge;
    const findItems = bridge.Catalog?.search?.bind(bridge.Catalog);
    if (!grid || !chips || !search || !prev || !next || !label || !findItems || !itemImage) return;
    const candidates = filterItemIds(bridge.ITEMS);
    const pageSize = 96;
    let query = "";
    let matches = inventoryFirst(candidates, inventory());
    let page = 0;
    const syncSelection = () => {
      const selected = new Set(Array.from(chips.querySelectorAll("[data-filter-item]"), (b) => b.dataset.filterItem));
      for (const button of grid.querySelectorAll("[data-filter-item]")) {
        const on = selected.has(button.dataset.filterItem);
        button.classList.toggle("selected", on);
        button.setAttribute("aria-pressed", String(on));
      }
    };
    const paintPage = () => {
      const pages = Math.max(1, Math.ceil(matches.length / pageSize));
      const buttons = matches.slice(page * pageSize, (page + 1) * pageSize).map((id) => {
        const button = document.createElement("button");
        button.className = "item-choice";
        button.dataset.filterItem = id;
        button.setAttribute("aria-label", bridge.ITEMS[id].name ?? id);
        button.innerHTML = itemImage(id);
        return button;
      });
      grid.replaceChildren(...buttons);
      if (!buttons.length) grid.innerHTML = '<p class="small muted">没有匹配的物品。</p>';
      syncSelection();
      bridge.customTitles?.(grid);
      grid.scrollTop = 0;
      prev.disabled = page === 0;
      next.disabled = page === pages - 1;
      label.textContent = `${page + 1} / ${pages} 页 · ${matches.length} 项`;
    };
    const updateSearch = () => {
      const text2 = search.value.trim();
      if (text2 === query) return;
      query = text2;
      const hits = query ? filterItemIds(bridge.ITEMS, findItems(query)) : candidates;
      matches = inventoryFirst(hits, inventory());
      page = 0;
      paintPage();
    };
    grid.addEventListener("click", syncSelection);
    chips.addEventListener("click", syncSelection);
    search.oninput = (event) => {
      if (!event.isComposing) updateSearch();
    };
    search.addEventListener("compositionend", updateSearch);
    prev.onclick = () => {
      page--;
      paintPage();
    };
    next.onclick = () => {
      page++;
      paintPage();
    };
    if (matches.slice(0, pageSize).some((id, index) => id !== candidates[index])) paintPage();
  }
  function orderContext(d, bridge) {
    const { Game, ITEMS } = bridge;
    const item = ITEMS[d.type];
    const state = Game.state;
    const job = state.jobs?.find((j) => j.machines?.includes(d.id));
    if (job) return { kind: "prepaid", job };
    const group = state.groups?.find((g) => g.members.includes(d.id));
    if (group || d.groupOrder) return { kind: "group", name: group?.name ?? d.groupOrder?.group };
    if (Game.isSmeltery?.(d) || item?.machineType === "smeltery") return { kind: "smeltery" };
    if (d.casting?.job || Game.minerSpec?.(d.type) || Game.isTrash?.(d) || Game.isForestryFarm?.(d) || item?.forestryHive || item?.manual || item?.manualOnly || d.type === "bench") {
      return { kind: "special" };
    }
    const recipes = Game.machineRecipes?.(d.type);
    if (item?.boiler || Game.automaticOnlyMachine?.(d.type)) {
      return { kind: "auto", canView: !item?.boiler && !!recipes?.length };
    }
    const limit = Game.orderSlots?.();
    if (!limit || !Number.isInteger(limit) || limit < 1 || !recipes?.length) {
      return { kind: "special" };
    }
    return { kind: "manual", limit };
  }
  function orderSummary(order) {
    const mode = order.automatic ? "自动匹配" : { finite: "定量", cycle: "循环", infinite: "无限" }[order.mode];
    const left = order.mode === "infinite" ? "持续执行" : `剩 ${order.remaining}/${order.batch} 次`;
    return `${mode} · ${left} · 已完成 ${order.done}`;
  }
  function orderSlots(d, limit) {
    const slots = Array.from({ length: limit }, (_, position) => {
      const index = position - 1;
      const order = position === 0 ? d.order : d.queue?.[index];
      const status = !order ? "空槽" : position === 0 ? d.paused ? "已暂停" : d.active ? "执行中" : "当前" : order.runNext ? "下一批优先" : `排队 ${position}`;
      return { position, index, order, status };
    });
    const count = Number(!!d.order) + (d.queue?.length ?? 0);
    return { slots, count, full: count >= limit, pending: d.pendingOrder?.recipe };
  }
  function orderTarget(d, position) {
    const order = position === 0 ? d.order : d.queue?.[position - 1];
    if (!order) return null;
    const output = position === 0 ? d.output : order.output;
    const stamp = JSON.stringify([
      order.recipe,
      order.mode,
      order.batch,
      order.automatic,
      order.runNext,
      output,
      position === 0 ? d.pendingOrder?.recipe : order.remaining
    ]);
    return { position, index: position - 1, order, output, stamp };
  }
  function matchesOrder(d, target) {
    const live = orderTarget(d, target.position);
    return live?.order === target.order && live.stamp === target.stamp;
  }
  function orderHint(d, order, current) {
    if (!current) {
      if (order.runNext) return "已设为下一批优先";
      return d.active ? "优先后将在当前批次完成后切换，保留未完成的原订单。" : "尚未投料，设为优先后立即切换。";
    }
    return order.mode === "cycle" ? "每轮完成后回到队尾。" : "";
  }
  let panelId = 0;
  function markup(el, html) {
    if (html === fragments.get(el)) return;
    fragments.set(el, html);
    el.innerHTML = html;
  }
  const fragments = /* @__PURE__ */ new WeakMap();
  class MachineOrderPanel {
    constructor(root, id, bridge, host) {
      this.root = root;
      this.id = id;
      this.bridge = bridge;
      this.host = host;
      root.className = "gt3d-orders";
      root.innerHTML = `
      <div class="oq-head">
        <button type="button" data-oq="toggle" aria-controls="${this.prefix}"></button>
        <button type="button" data-oq="add">＋ 添加</button>
      </div>
      <div class="oq-list" id="${this.prefix}"></div>
      <div class="oq-next"></div>
      <div class="oq-notice"></div>
      <div class="oq-special"></div>`;
      root.addEventListener("click", (e) => {
        const button = e.target.closest("button[data-oq]");
        if (!button || button.disabled) return;
        const row = button.closest("[data-row-key]");
        this.act(button.dataset.oq, Number(row?.dataset.rowKey ?? 0));
      });
      root.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !this.menu && !this.expanded) return;
        e.stopPropagation();
        e.preventDefault();
        this.act(this.menu ? "back" : "toggle", this.selected);
      });
    }
    prefix = `gt3d-orders-${++panelId}`;
    expanded = false;
    selected = 0;
    menu = null;
    confirming = false;
    displayed = [];
    lastSignature = "";
    name(recipe) {
      const output = this.bridge.RECIPE_BY_ID?.[recipe]?.out;
      return output ? this.bridge.ITEMS[output]?.name || output : recipe;
    }
    destination(output) {
      if (!output || output === "machine") return "机器输出格";
      if (output === "inventory") return "随身库存";
      const c = this.bridge.Game.state.containers.find((c2) => c2.id === output);
      return c ? c.label || `${this.bridge.ITEMS[c.type]?.name ?? c.type} #${this.bridge.Game.containerNumber?.(c) ?? c.id}` : output;
    }
    resetMenu() {
      this.menu = null;
      this.confirming = false;
    }
    stale() {
      this.resetMenu();
      this.host.notify("订单已变化，请重新选择。");
    }
    sync(d) {
      const ctx = orderContext(d, this.bridge);
      const manual = ctx.kind === "manual";
      if (this.menu && (!manual || !matchesOrder(d, this.menu))) this.stale();
      const selectedOrder = this.selected && this.displayed[this.selected]?.order;
      if (selectedOrder) this.selected = (d.queue?.indexOf(selectedOrder) ?? -1) + 1;
      if (!this.expanded) this.selected = 0;
      const job = ctx.kind === "prepaid" ? ctx.job : null;
      const signature = JSON.stringify([
        job ? [job.recipe, job.n, job.completed, job.blocked, job.stopAt, job.machineOutput] : ctx,
        d.order,
        d.queue,
        d.pendingOrder,
        d.output,
        d.paused,
        d.config,
        d.active?.recipe,
        d.active?.total,
        d.active?.euRate,
        this.expanded,
        this.selected,
        this.menu?.position,
        this.confirming,
        this.menu && this.destination(this.menu.output)
      ]);
      if (signature === this.lastSignature && this.displayed.every((t) => !t || t.order === (t.position ? d.queue?.[t.index] : d.order))) return;
      this.lastSignature = signature;
      const get = (selector) => this.root.querySelector(selector);
      const focus = this.root.contains(document.activeElement);
      get(".oq-head").hidden = get(".oq-list").hidden = !manual;
      const notice = get(".oq-notice");
      const special = get(".oq-special");
      const next = get(".oq-next");
      next.hidden = !manual || this.expanded || !d.queue?.length;
      if (!manual) {
        this.displayed = [];
        get(".oq-list").replaceChildren();
        let message = "", link = "", recipe = d.active?.recipe || d.order?.recipe;
        if (ctx.kind === "prepaid") {
          const j = ctx.job;
          recipe = j.recipe;
          message = `制造任务 · ${this.name(j.recipe)} · 已完成 ${j.completed ?? 0}/${j.n} 次 · ${j.machineOutput ? "机器输出格" : "送库存"}`;
          if (j.stopAt) message += " · 本次后停止";
          if (j.blocked) message += ` · ${j.blocked}`;
          message += " · 任务期间不可下单";
        } else if (ctx.kind === "group") {
          message = `由设备组 ${ctx.name ?? ""} 分配订单 · 工厂 / 设备`;
          link = '<button type="button" data-oq="group">查看设备组</button>';
        } else if (ctx.kind === "auto") {
          message = d.paused ? "自动运行已暂停" : "按输入自动运行 · 无手动订单";
          if (ctx.canView && this.bridge.factoryRecipePicker) link = '<button type="button" data-oq="view">查看配方</button>';
        } else if (ctx.kind === "smeltery" && this.bridge.factoryRecipePicker) {
          link = '<button type="button" data-oq="smeltery">匠魂熔炼与浇铸</button>';
        }
        text(notice, message);
        markup(special, link + (recipe && recipe !== "boil" ? this.host.recipe(recipe, "当前配方", ctx.kind === "prepaid" ? void 0 : d) : ""));
        this.root.hidden = !message && !special.childElementCount;
        return;
      }
      this.root.hidden = false;
      markup(special, "");
      const model = orderSlots(d, ctx.limit);
      const toggle = get("[data-oq=toggle]");
      text(toggle, `${this.expanded ? "▾" : "▸"} 订单队列  ${model.count}/${ctx.limit}`);
      toggle.setAttribute("aria-expanded", String(this.expanded));
      const add = get("[data-oq=add]");
      add.disabled = model.full || !this.bridge.factoryRecipePicker;
      text(add, model.full ? "队列已满" : add.disabled ? "下单不可用" : "＋ 添加");
      text(notice, model.pending ? `待切换配方 · ${this.name(model.pending)}（当前批次完成后生效）` : "");
      const first = d.queue?.[0];
      if (first && !next.hidden) {
        const more = (d.queue?.length ?? 0) - 1;
        text(next, `${first.runNext ? "下一批优先" : "排队首位"} · ${this.name(first.recipe)}${more ? " · 另有 " + more + " 单" : ""}`);
      }
      this.displayed = model.slots.map((s) => orderTarget(d, s.position));
      const visible = this.expanded ? model.slots : model.slots.filter((s) => !s.position && s.order);
      rows(get(".oq-list"), visible, (s) => String(s.position), (s) => {
        const el = document.createElement("div");
        const key = this.prefix + "-" + s.position;
        el.innerHTML = `<div class="oq-row">
        <button type="button" data-oq="select" aria-controls="${key}">
          <b></b><i></i><strong></strong><small></small>
        </button>
        <button type="button" data-oq="more" aria-controls="${key}-actions">•••</button>
      </div>
      <div class="oq-detail" id="${key}"></div>
      <div class="oq-actions" id="${key}-actions"></div>`;
        return el;
      }, (el, s) => {
        const { order, position, status } = s;
        const selected = !!order && position === this.selected;
        const activeMenu = position === this.menu?.position;
        const main2 = el.querySelector("[data-oq=select]");
        const more = el.querySelector("[data-oq=more]");
        const out = order && this.bridge.RECIPE_BY_ID?.[order.recipe]?.out;
        const name = order ? this.name(order.recipe) : "空槽 · 添加订单";
        el.dataset.state = !order ? "empty" : !position ? "current" : order.runNext ? "priority" : "queued";
        main2.disabled = !order && add.disabled;
        main2.setAttribute("aria-expanded", String(selected));
        text(main2.querySelector("b"), order ? status : "＋");
        const icon = main2.querySelector("i");
        if (icon.dataset.out !== (out ?? "")) {
          icon.dataset.out = out ?? "";
          icon.innerHTML = out ? this.bridge.itemImage?.(out) ?? "" : "";
        }
        text(main2.querySelector("strong"), name);
        text(main2.querySelector("small"), order ? orderSummary(order) : "");
        more.hidden = !order;
        more.setAttribute("aria-label", `${status} · ${name} · 订单操作`);
        more.setAttribute("aria-expanded", String(activeMenu));
        const detail = el.querySelector(".oq-detail");
        const preview = position ? { type: d.type, config: d.config } : d;
        markup(detail, selected ? this.host.recipe(order.recipe, position ? "排队配方" : "当前配方", preview) : "");
        const actions = el.querySelector(".oq-actions");
        if (activeMenu && order) this.renderMenu(actions, d, this.menu);
        else markup(actions, "");
      });
      if (focus && !this.root.contains(document.activeElement)) this.focusRow(this.selected);
    }
    focusRow(position) {
      const row = this.root.querySelector(`[data-row-key="${position}"] [data-oq=select]`);
      (row ?? this.root.querySelector("[data-oq=toggle]"))?.focus({ preventScroll: true });
    }
    renderMenu(el, d, target) {
      const { Game, factoryRecipePicker } = this.bridge;
      const { position, order, output } = target;
      const button = (action, label, disabled = false) => `<button type="button" data-oq="${action}" ${disabled ? "disabled" : ""}>${label}</button>`;
      let buttons = "";
      let hint = orderHint(d, order, !position);
      if (this.confirming) {
        const action = position ? "移除" : "取消";
        hint = `${action}「${this.name(order.recipe)}」？${orderSummary(order)}。`;
        if (!position) hint += d.active ? "已投料，将解除暂停并完成当前批次；后续排队订单保留。" : "尚未投料，立即取消并保留后续排队订单。";
        if (!position && d.pendingOrder) hint += "待切换配方也会取消。";
        buttons = button("back", "返回") + button("confirm", "确认" + action);
      } else if (position) {
        buttons = button("priority", "下一批优先", !!order.runNext || !Game.prioritizeMachineOrder) + button("remove", "移除订单", !Game.removeMachineQueue);
      } else {
        buttons = button("edit", "修改配方", !factoryRecipePicker);
        if (output && output !== "machine" && !order.automatic && Game.redirectOrderToMachine) {
          buttons += button("redirect", "改送机器");
        }
        buttons += button("cancel", "取消当前", !Game.cancel);
      }
      markup(el, "<div></div><small></small>" + buttons);
      text(el.firstElementChild, this.confirming ? "" : "输出至 " + this.destination(output));
      text(el.querySelector("small"), hint);
    }
    act(action, position) {
      const { Game, factoryRecipePicker } = this.bridge;
      const d = Game.node(this.id);
      if (!d) return this.stale();
      const ctx = orderContext(d, this.bridge);
      if (action === "group" && ctx.kind === "group") {
        this.host.leave();
        Object.assign(this.bridge.ui, { tab: "factory", factorySub: "设备", dim: d.dim, boardExpanded: false });
        this.bridge.render();
        document.querySelector("#factory-groups-live")?.scrollIntoView({ block: "start" });
        return;
      }
      if (action === "smeltery" && ctx.kind === "smeltery") {
        this.host.leave();
        factoryRecipePicker?.(this.id);
        return;
      }
      if (action === "view" && ctx.kind === "auto" && ctx.canView) {
        this.host.dialog(() => factoryRecipePicker?.(this.id));
        return;
      }
      const refresh = () => this.sync(d);
      const reject = () => {
        this.stale();
        refresh();
      };
      if (ctx.kind !== "manual") return reject();
      if (action === "toggle" || action === "back") {
        this.resetMenu();
        if (action === "toggle") this.expanded = !this.expanded;
        refresh();
        return;
      }
      const target = this.displayed[position];
      if (action === "add" || action === "select" && !target) {
        if (orderSlots(d, ctx.limit).full || !factoryRecipePicker) return reject();
        this.pickRecipe(factoryRecipePicker);
        return;
      }
      if (!target || !matchesOrder(d, target)) return reject();
      if (action === "select" || action === "more") {
        const show = action === "more" && this.menu?.position !== position;
        this.resetMenu();
        if (action === "select") this.expanded = true;
        this.selected = position;
        if (show) this.menu = target;
        refresh();
        return;
      }
      const menu = this.menu;
      if (!menu || menu.position !== position || !matchesOrder(d, menu)) return reject();
      if (action === "edit" && !position && factoryRecipePicker) {
        this.resetMenu();
        refresh();
        this.pickRecipe(factoryRecipePicker, menu);
        return;
      }
      if (action === "cancel" || action === "remove") {
        this.confirming = true;
        refresh();
        this.root.querySelector("[data-oq=back]")?.focus();
        return;
      }
      const { index } = menu;
      let apply;
      if (action === "confirm" && this.confirming) {
        if (position && Game.removeMachineQueue) apply = () => Game.removeMachineQueue(d.id, index);
        if (!position && Game.cancel) apply = () => Game.cancel(d.id);
      } else if (action === "priority" && position && !target.order.runNext && Game.prioritizeMachineOrder) {
        apply = () => Game.prioritizeMachineOrder(d.id, index);
      } else if (action === "redirect" && !position && Game.redirectOrderToMachine && !menu.order.automatic && menu.output && menu.output !== "machine") {
        apply = () => Game.redirectOrderToMachine(d.id, menu.output);
      }
      if (!apply) return reject();
      this.resetMenu();
      this.bridge.attempt(apply);
      const live = Game.node(this.id);
      if (live) this.sync(live);
    }
    pickRecipe(picker, edit) {
      this.host.dialog(() => {
        picker(this.id, !!edit, false);
        const dialog = document.querySelector("#dialog[open]");
        dialog?.querySelector("#factory-order-confirm")?.addEventListener("click", (event) => {
          const live = this.bridge.Game.node(this.id);
          const ctx = live && orderContext(live, this.bridge);
          if (live && ctx?.kind === "manual" && (edit ? matchesOrder(live, edit) : !orderSlots(live, ctx.limit).full)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          dialog.close();
          this.stale();
        }, true);
      });
    }
  }
  const ENERGY_BAR_COLOR = [0.85, 0.58, 0.87];
  const ENERGY_LOW_COLOR = [0.95, 0.36, 0.36];
  const STORAGE_OK_COLOR = [0.68, 0.87, 0.48];
  const STORAGE_WARN_COLOR = [0.96, 0.76, 0.28];
  const STORAGE_FULL_COLOR = [0.98, 0.45, 0.24];
  const DEFAULT_FLUID_COLOR = [0.42, 0.78, 0.9];
  const PROGRESS_COLOR = {
    running: [0.35, 0.92, 0.55],
    idle: [0.48, 0.58, 0.68],
    stalled: [0.95, 0.75, 0.25],
    "no-power": [0.36, 0.68, 1],
    "no-input": [0.96, 0.76, 0.28],
    "output-full": [1, 0.52, 0.2],
    depleted: [0.95, 0.3, 0.3],
    "no-vein": [0.7, 0.45, 0.9],
    "no-recipe": [0.55, 0.6, 0.65],
    off: [0.38, 0.4, 0.44]
  };
  function hexToRgb01(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
  }
  function clamp01(v) {
    if (!Number.isFinite(v) || v <= 0) return 0;
    return v >= 1 ? 1 : v;
  }
  function readMachineProgress(rawDev, jobs) {
    const d = rawDev;
    const job = (Array.isArray(jobs) ? jobs.find((j) => Array.isArray(j.machines) && j.machines.includes(d.id)) : void 0) || d.active || d.mining;
    if (job && Number.isFinite(job.total) && (job.total ?? 0) > 0 && Number.isFinite(job.remaining)) {
      return clamp01(1 - (job.remaining ?? 0) / job.total);
    }
    if (d.active && typeof d.active.progress === "number" && Number.isFinite(d.active.progress)) {
      return clamp01(d.active.progress);
    }
    if (typeof d.progress === "number" && Number.isFinite(d.progress)) {
      return clamp01(d.progress);
    }
    return 0;
  }
  function computeNodeMeterData(nm, rawEntity, bridge, dim) {
    const itemDef = bridge.ITEMS?.[nm.gtType] ?? {};
    const gtType = nm.gtType;
    if (gtType === "portal" || gtType === "gardenPortal" || gtType === "endPortal" || gtType === "junction" || gtType === "itemJunction" || gtType === "pipeWater" || gtType === "pipeSteam" || itemDef.manual || itemDef.manualOnly || itemDef.transformer || itemDef.fuseBox || itemDef.trashKind) {
      return {
        primaryKind: "none",
        primaryRatio: 0,
        hasEnergy: false,
        energyRatio: 0,
        hasFluid: false,
        fluidRatio: 0,
        hasItem: false,
        itemRatio: 0
      };
    }
    let hasEnergy = false;
    let energyRatio = 0;
    if (nm.entityKind === "device" && rawEntity && itemDef.voltage && bridge.Game.energyCapacity) {
      const cap = Number(bridge.Game.energyCapacity(rawEntity)) || 0;
      if (cap > 0) {
        hasEnergy = true;
        const cur = "energy" in rawEntity && typeof rawEntity.energy === "number" ? rawEntity.energy : nm.energy;
        energyRatio = clamp01(cur / cap);
      }
    }
    let hasFluid = false;
    let fluidRatio = 0;
    let overlayFluidId;
    if (typeof itemDef.volume === "number" && itemDef.volume > 0) {
      const info = rawEntity && bridge.Game.fluidStorageInfo ? bridge.Game.fluidStorageInfo(rawEntity) : null;
      const entries = info?.entries ?? Object.entries(nm.fluids).filter(([, n]) => n > 0);
      const cap = info?.capacity || itemDef.volume;
      const used = entries.reduce((sum, [, n]) => sum + n, 0);
      let mainFluid;
      let maxAmt = -1;
      for (const [f, n] of entries) {
        if (n > maxAmt) {
          maxAmt = n;
          mainFluid = f;
        }
      }
      hasFluid = true;
      fluidRatio = cap > 0 ? clamp01(used / cap) : 0;
      overlayFluidId = mainFluid || info?.fixedFluid;
    } else if (nm.entityKind === "device" && rawEntity) {
      const fInfo = bridge.Game.machineFluidSlots ? bridge.Game.machineFluidSlots(rawEntity) : null;
      const slots = fInfo?.slots ?? [];
      if (slots.length > 0) {
        hasFluid = true;
        const outSet = fInfo?.spec?.output;
        const recipeOutSet = /* @__PURE__ */ new Set();
        const recId = nm.lastRecipe;
        const rec = recId ? bridge.RECIPE_BY_ID?.[recId] : void 0;
        if (rec) {
          if (rec.out && bridge.ITEMS?.[rec.out]?.fluid) recipeOutSet.add(rec.out);
          for (const k of Object.keys(rec.outputs ?? {})) {
            if (bridge.ITEMS?.[k]?.fluid) recipeOutSet.add(k);
          }
        }
        const isOutFluid = (f) => {
          if (!f) return false;
          if (recipeOutSet.size > 0) return recipeOutSet.has(f);
          return Boolean(outSet && outSet.has(f));
        };
        const outSlots = slots.filter((s) => s.capacity > 0 && isOutFluid(s.fluid));
        const pickFrom = (list) => {
          let best = null;
          let bestR = -1;
          for (const s of list) {
            if (s.capacity <= 0) continue;
            const r = clamp01(s.n / s.capacity);
            if (r > bestR) {
              bestR = r;
              best = s;
            }
          }
          return best;
        };
        const chosen = pickFrom(outSlots.filter((s) => s.n > 0)) || (outSlots.length > 0 ? pickFrom(outSlots) : null) || pickFrom(slots.filter((s) => s.n > 0)) || pickFrom(slots);
        if (chosen && chosen.capacity > 0) {
          fluidRatio = clamp01(chosen.n / chosen.capacity);
          overlayFluidId = chosen.fluid || void 0;
        }
      } else if (gtType === "collector") {
        hasFluid = true;
        fluidRatio = clamp01((nm.fluids.water ?? 0) / 16e3);
        overlayFluidId = "water";
      }
    }
    let hasItem = false;
    let storageRatio = 0;
    let itemRatio = 0;
    if (nm.entityKind === "container" || typeof itemDef.slots === "number" && itemDef.slots > 0) {
      if (!(typeof itemDef.volume === "number" && itemDef.volume > 0)) {
        hasItem = true;
        if (itemDef.drawer) {
          const inventory = (rawEntity && "inventory" in rawEntity ? rawEntity.inventory : void 0) ?? nm.items ?? {};
          let units;
          let cap;
          if (rawEntity && bridge.Game.drawerUnits && bridge.Game.drawerCapacity) {
            units = bridge.Game.drawerUnits(rawEntity);
            cap = bridge.Game.drawerCapacity(rawEntity);
          } else {
            units = Object.values(inventory).reduce((s, n) => s + (n > 0 ? n : 0), 0);
            const slots = rawEntity && bridge.Game.containerSlots ? bridge.Game.containerSlots(rawEntity) : itemDef.slots;
            cap = Number(slots) * 64;
          }
          storageRatio = cap > 0 ? clamp01(units / cap) : 0;
          itemRatio = storageRatio;
          const compartments = Number(itemDef.compartments);
          if (!itemDef.compacting && compartments > 1 && cap > 0) {
            const fullest = Object.values(inventory).reduce((max2, n) => n > max2 ? n : max2, 0);
            if (fullest > 0) itemRatio = clamp01(fullest / (cap / compartments));
          }
        } else {
          const st = rawEntity && bridge.Game.storage ? bridge.Game.storage(nm.id, dim) : null;
          const cap = (rawEntity && bridge.Game.containerSlots ? Number(bridge.Game.containerSlots(rawEntity)) : 0) || st?.capacity || (Number(itemDef.slots) || 0);
          const used = st?.used ?? Object.keys(nm.items).length;
          storageRatio = cap > 0 ? clamp01(used / cap) : 0;
          itemRatio = storageRatio;
        }
      }
    } else if (nm.entityKind === "device" && rawEntity) {
      const slotSpec = bridge.Game.itemSlots ? bridge.Game.itemSlots(rawEntity) : null;
      const outCap = slotSpec?.out ?? 0;
      const inCap = slotSpec?.in ?? 0;
      const side = outCap > 0 ? "out" : inCap > 0 ? "in" : null;
      if (side) {
        hasItem = true;
        const capSlots = side === "out" ? outCap : inCap;
        const dev = rawEntity;
        const cells = bridge.Game.machineItemCells ? bridge.Game.machineItemCells(rawEntity, side) : null;
        if (cells && cells.length > 0) {
          const totalItems = cells.reduce((s, c) => s + (c && c.n > 0 ? c.n : 0), 0);
          const denom = Math.max(capSlots, cells.length) * 64;
          itemRatio = denom > 0 ? clamp01(totalItems / denom) : 0;
        } else {
          const buf = side === "out" ? dev.itemBuffer?.out : dev.itemBuffer?.in;
          const totalItems = Object.values(buf ?? {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
          itemRatio = capSlots > 0 ? clamp01(totalItems / (capSlots * 64)) : 0;
        }
      }
    }
    if (typeof itemDef.volume === "number" && itemDef.volume > 0) {
      return {
        primaryKind: "fluid",
        primaryRatio: fluidRatio,
        fluidId: overlayFluidId,
        hasEnergy,
        energyRatio,
        hasFluid,
        fluidRatio,
        overlayFluidId,
        hasItem,
        itemRatio
      };
    }
    if (nm.entityKind === "container" || typeof itemDef.slots === "number" && itemDef.slots > 0) {
      return {
        primaryKind: "storage",
        primaryRatio: storageRatio,
        hasEnergy,
        energyRatio,
        hasFluid,
        fluidRatio,
        overlayFluidId,
        hasItem,
        itemRatio
      };
    }
    const isPurePower = Boolean(
      itemDef.energyStorage || itemDef.charger || itemDef.generatorEut || itemDef.generatorKind || gtType === "solar"
    );
    if (isPurePower) {
      if (hasEnergy) {
        return {
          primaryKind: "energy",
          primaryRatio: energyRatio,
          hasEnergy,
          energyRatio,
          hasFluid,
          fluidRatio,
          overlayFluidId,
          hasItem,
          itemRatio
        };
      }
      return {
        primaryKind: "energy",
        primaryRatio: 0,
        hasEnergy: false,
        energyRatio: 0,
        hasFluid,
        fluidRatio,
        overlayFluidId,
        hasItem,
        itemRatio
      };
    }
    if (itemDef.boiler || gtType === "collector") {
      if (hasFluid) {
        return {
          primaryKind: "fluid",
          primaryRatio: fluidRatio,
          fluidId: overlayFluidId || (gtType === "collector" ? "water" : "steam"),
          hasEnergy,
          energyRatio,
          hasFluid,
          fluidRatio,
          overlayFluidId: overlayFluidId || (gtType === "collector" ? "water" : "steam"),
          hasItem,
          itemRatio
        };
      }
    }
    const jobs = bridge.Game.state.jobs;
    const prog = rawEntity && nm.entityKind === "device" ? readMachineProgress(rawEntity, jobs) : 0;
    return {
      primaryKind: "progress",
      primaryRatio: prog,
      hasEnergy,
      energyRatio,
      hasFluid,
      fluidRatio,
      overlayFluidId,
      hasItem,
      itemRatio
    };
  }
  function resolveTopMeter(data, status, overlay, fluidColorOf) {
    if (!data) return null;
    if (overlay === "power") {
      if (data.hasEnergy) {
        const col = status === "no-power" || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
        return { ratio: data.energyRatio, color: col };
      }
      if (data.primaryKind === "energy") {
        return { ratio: 0, color: ENERGY_LOW_COLOR };
      }
      return null;
    }
    if (overlay === "fluid") {
      if (data.hasFluid) {
        return { ratio: data.fluidRatio, color: fluidColorOf(data.overlayFluidId) };
      }
      return null;
    }
    if (overlay === "item") {
      if (data.hasItem) {
        const col = data.itemRatio >= 0.95 ? STORAGE_FULL_COLOR : data.itemRatio >= 0.8 ? STORAGE_WARN_COLOR : STORAGE_OK_COLOR;
        return { ratio: data.itemRatio, color: col };
      }
      return null;
    }
    switch (data.primaryKind) {
      case "none":
        return null;
      case "energy": {
        const col = status === "no-power" || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
        return { ratio: data.primaryRatio, color: col };
      }
      case "storage": {
        const col = data.primaryRatio >= 0.95 ? STORAGE_FULL_COLOR : data.primaryRatio >= 0.8 ? STORAGE_WARN_COLOR : STORAGE_OK_COLOR;
        return { ratio: data.primaryRatio, color: col };
      }
      case "fluid": {
        const col = fluidColorOf(data.fluidId);
        return { ratio: data.primaryRatio, color: col };
      }
      case "progress": {
        const col = PROGRESS_COLOR[status] ?? PROGRESS_COLOR.idle;
        const isAlert = status === "no-power" || status === "no-input" || status === "output-full" || status === "depleted";
        if (isAlert && data.primaryRatio <= 0.02) {
          return { ratio: 1, color: col };
        }
        const ratio = status === "running" ? Math.max(0.12, data.primaryRatio) : data.primaryRatio;
        return { ratio, color: col };
      }
    }
  }
  class FluidColorCache {
    constructor(bridge) {
      this.bridge = bridge;
    }
    cache = /* @__PURE__ */ new Map();
    loading = /* @__PURE__ */ new Set();
    dirty = false;
    colorOf(fluidId) {
      if (!fluidId) return DEFAULT_FLUID_COLOR;
      const hit = this.cache.get(fluidId);
      if (hit) return hit;
      const hex = this.bridge.BUCKET_FLUID_COLORS?.[fluidId];
      if (hex) {
        const rgb = hexToRgb01(hex);
        if (rgb) {
          this.cache.set(fluidId, rgb);
          return rgb;
        }
      }
      const spec = this.bridge.FLUID_TEXTURES?.[fluidId];
      if (spec?.tint && spec.tint.length === 3) {
        const rgb = [spec.tint[0] / 255, spec.tint[1] / 255, spec.tint[2] / 255];
        this.cache.set(fluidId, rgb);
        return rgb;
      }
      if (!this.loading.has(fluidId) && typeof Image !== "undefined" && typeof document !== "undefined") {
        const asset = spec?.asset || this.bridge.ITEMS?.[fluidId]?.icon;
        const url = asset && this.bridge.assetURL ? this.bridge.assetURL(asset) : "";
        if (url) {
          this.loading.add(fluidId);
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            try {
              const frame = spec?.frame ?? [0, 0, Math.min(32, img.naturalWidth || 16), Math.min(32, img.naturalHeight || 16)];
              const c = document.createElement("canvas");
              c.width = 8;
              c.height = 8;
              const ctx = c.getContext("2d");
              if (ctx) {
                ctx.drawImage(img, frame[0], frame[1], frame[2], frame[3], 0, 0, 8, 8);
                const px = ctx.getImageData(0, 0, 8, 8).data;
                let r = 0, g = 0, b = 0, w = 0;
                for (let i = 0; i < px.length; i += 4) {
                  if (px[i + 3] < 40) continue;
                  r += px[i];
                  g += px[i + 1];
                  b += px[i + 2];
                  w++;
                }
                if (w > 0) {
                  const rr = r / w / 255, gg = g / w / 255, bb = b / w / 255;
                  const lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
                  const boost = lum < 0.28 ? 0.28 / Math.max(0.08, lum) : 1;
                  this.cache.set(fluidId, [Math.min(1, rr * boost), Math.min(1, gg * boost), Math.min(1, bb * boost)]);
                  this.dirty = true;
                }
              }
            } catch {
            }
          };
          img.src = url;
        }
      }
      return DEFAULT_FLUID_COLOR;
    }
  }
  const GROUP_COLOR_PRESETS = [
    "#65c7b6",
    "#3d9bd6",
    "#7165c8",
    "#ad65c8",
    "#c1c865",
    "#e09a3e",
    "#d96b6b",
    "#5cc46d",
    "#50b5d6",
    "#c87ca8"
  ];
  function computeGroupBounds3D(scene, groups, previewMap, pad = 0.45) {
    const nodeMap = new Map(scene.state.nodes.map((n) => [n.id, n]));
    const out = [];
    for (const g of groups) {
      if (g.dim !== scene.dim) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const memberIds = [];
      for (const id of g.members) {
        const n = nodeMap.get(id);
        if (!n) continue;
        const sp = scene.meta.get(id)?.spec ?? { w: 1, d: 1 };
        const pos = previewMap?.get(id);
        const nx = pos ? pos.x : n.x;
        const ny = pos ? pos.y : n.y;
        memberIds.push(id);
        if (nx < x0) x0 = nx;
        if (ny < y0) y0 = ny;
        if (nx + sp.w > x1) x1 = nx + sp.w;
        if (ny + sp.d > y1) y1 = ny + sp.d;
      }
      if (!memberIds.length) continue;
      const zx0 = x0 - pad;
      const zy0 = y0 - pad;
      const zx1 = x1 + pad;
      const zy1 = y1 + pad;
      out.push({
        group: g,
        memberIds,
        x0,
        y0,
        x1,
        y1,
        zx0,
        zy0,
        zx1,
        zy1,
        // 标准等距下 (-X, -Y) 在屏幕正上方，放顶角最醒目且不挡建筑
        anchorX: (zx0 + zx1) * 0.5,
        anchorY: zy0
      });
    }
    return out;
  }
  function buildFloorZones(bounds, selectedSet) {
    return bounds.map((b) => {
      const rgb = hexToRgb01(b.group.color) ?? [0.4, 0.78, 0.71];
      const selected = b.memberIds.length > 0 && b.memberIds.every((id) => selectedSet.has(id));
      return {
        id: b.group.id,
        x0: b.zx0,
        y0: b.zy0,
        x1: b.zx1,
        y1: b.zy1,
        color: rgb,
        selected
      };
    });
  }
  function findExactGroupForSelection(groups, selectedIds) {
    if (selectedIds.size === 0) return null;
    for (const g of groups) {
      if (g.members.length === selectedIds.size && g.members.every((id) => selectedIds.has(id))) {
        return g;
      }
    }
    return null;
  }
  const ATLAS_CDN_URL = `https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.${ATLAS_UV.hash}.png`;
  function loadHostImg(url) {
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
  function isUsableFace(img) {
    if (!img) return false;
    const w = img.naturalWidth, h = img.naturalHeight;
    if (w <= 0 || h <= 0) return false;
    if (w === h && w <= 64) return true;
    if (w <= 32 && h > w && h % w === 0) return true;
    if (w === 2 * h && h <= 32) return true;
    return false;
  }
  class HybridAtlasManager {
    constructor(bridge) {
      this.bridge = bridge;
    }
    atlas;
    source = "fallback";
    dynamicRegistered = /* @__PURE__ */ new Set();
    async init() {
      const pw = getPageWindow();
      const candidates = [];
      if (pw.__GTIDLE_3D_ATLAS_URL__) {
        candidates.push({ url: pw.__GTIDLE_3D_ATLAS_URL__, tag: "override" });
      }
      if (typeof GM_getResourceURL === "function") {
        try {
          const resUrl = GM_getResourceURL("atlas");
          if (resUrl) candidates.push({ url: resUrl, tag: "gm-resource" });
        } catch {
        }
      }
      candidates.push({ url: ATLAS_CDN_URL, tag: "cdn" });
      for (const c of candidates) {
        const { atlas, loaded } = await Atlas.fromHosted(c.url, ATLAS_UV);
        if (loaded && this.verifyLastSlotOpaque(atlas)) {
          this.atlas = atlas;
          this.source = c.tag;
          this.installPortalTiles();
          await this.loadTankTiles();
          return;
        }
      }
      const fb = Atlas.createDynamic(16, 32);
      fb.putTile("__white", (c, T) => {
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, T, T);
      });
      fb.putTile("platform_tile", (c, T) => {
        c.fillStyle = "#242a33";
        c.fillRect(0, 0, T, T);
      });
      this.atlas = fb;
      this.source = "fallback";
      this.installPortalTiles();
    }
    installPortalTiles() {
      for (const garden of [false, true]) {
        this.atlas.putTile(garden ? "field:gardenPortal" : "field:portal", (ctx, size) => {
          for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const radius = Math.hypot((x - 7.5) * 1.3, y - 7.5);
            const wave = Math.sin(radius * 1.5 + Math.atan2(y - 7.5, x - 7.5) * 2 + Math.sin(x + y));
            const light = 39 + wave * 11 + (x * 21 + y * 37) % 13 + (radius > 8 ? 13 : 0);
            ctx.fillStyle = `hsl(${garden ? 163 + wave * 12 : 274 + wave * 10},85%,${light}%)`;
            ctx.fillRect(x, y, 1, 1);
          }
        });
      }
    }
    async loadTankTiles() {
      const { ITEMS, assetURL } = this.bridge;
      if (!assetURL) return;
      const textures = /* @__PURE__ */ new Map();
      for (const item of Object.values(ITEMS)) {
        const tank = item.rcTank;
        if (!tank) continue;
        for (const [part, id] of [["w", tank.wall], ["q", tank.valve], ["j", tank.gauge]]) {
          const icon = ITEMS[id]?.icon;
          if (icon) textures.set(`rc:${tank.material}:${part}`, icon);
        }
      }
      await Promise.all([...textures].map(async ([key, icon]) => {
        const img = await loadHostImg(assetURL(icon));
        if (!img || !img.naturalWidth || !img.naturalHeight) return;
        this.atlas.putTile(key, (ctx, t) => {
          const size = Math.min(img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, 0, 0, size, size, 0, 0, t, t);
        });
      }));
    }
    /** 自检管道槽位是否不透明，防止旧版缓存图集导致管道透明/箱子错位 */
    verifyLastSlotOpaque(atlas) {
      try {
        const uv = atlas.uvOf("pipe:power");
        const px = Math.floor((uv[0] + uv[2]) / 2 * atlas.size);
        const py = Math.floor((uv[1] + uv[3]) / 2 * atlas.size);
        const alpha = atlas.ctx.getImageData(px, py, 1, 1).data[3];
        return alpha > 128;
      } catch {
        return true;
      }
    }
    /** 对未收录在内置三面映射表中的 GTIdle 未来新机器，动态从宿主同源贴图补图 */
    async ensureUnknownTypes(gtTypes) {
      const unknown = gtTypes.filter((t) => !GTIDLE_SPECS[t] && !this.dynamicRegistered.has(t));
      if (!unknown.length || !this.bridge.assetURL) return false;
      let added = false;
      await Promise.all(unknown.map(async (type) => {
        this.dynamicRegistered.add(type);
        const itemDef = this.bridge.ITEMS[type];
        const icon = itemDef?.icon;
        const url = icon && this.bridge.assetURL ? this.bridge.assetURL(icon) : "";
        const img = await loadHostImg(url);
        if (!isUsableFace(img)) return;
        const low = type.toLowerCase();
        const v = itemDef?.voltage ?? 0;
        const casing = v >= 512 || low.startsWith("hv") ? "hv" : v >= 128 || low.startsWith("mv") ? "mv" : v >= 32 || low.startsWith("lv") ? "lv" : "bronze";
        this.atlas.putTile(`m:dyn_${type}:front`, (c, T) => {
          c.fillStyle = "#4a4f58";
          c.fillRect(0, 0, T, T);
          const w = img.naturalWidth, h = img.naturalHeight;
          if (h > w && h % w === 0) c.drawImage(img, 0, 0, w, w, 0, 0, T, T);
          else if (w === 2 * h) c.drawImage(img, 0, 0, h, h, 0, 0, T, T);
          else c.drawImage(img, 0, 0, w, h, 0, 0, T, T);
        });
        this.atlas.alias(`m:dyn_${type}:side`, `casing:${casing}:side`);
        this.atlas.alias(`m:dyn_${type}:top`, `casing:${casing}:top`);
        added = true;
      }));
      return added;
    }
    /** 为未知类型返回动态瓦片键（若已补图） */
    tileKeyFor(gtType, fallbackKey) {
      if (GTIDLE_SPECS[gtType]) return fallbackKey;
      if (this.atlas.has(`m:dyn_${gtType}:front`)) return `dyn_${gtType}`;
      return fallbackKey;
    }
  }
  const USERSCRIPT_CSS = `
.gt3d-holo:not([hidden]) { position:absolute; z-index:65; left:50%; transform:translateX(-50%); bottom:12px; width:min(430px,94%); box-sizing:border-box; display:grid; grid-template-columns:1fr auto auto; gap:6px; align-items:center; background:#101c27f5; color:#edf5ff; border:1px solid #58dca2; padding:10px 12px; border-radius:8px; font-size:13px; box-shadow:0 5px 20px #0006; }
.gt3d-holo output { grid-column:1/-1; max-height:72px; overflow:auto; color:#72efbb; overflow-wrap:anywhere; }
.gt3d-holo[data-state=missing] output { color:#ffd065; }
.gt3d-holo[data-state=conflict] output { color:#ff9583; }
.gt3d-holo small { grid-column:1/-1; color:#b3c6d9; font-size:11px; }
.gt3d-holo button.gt3d-btn { min-height:34px; padding:4px 8px; }
.gt3d-holo button:disabled { opacity:.45; cursor:not-allowed; }
/* 独立版不能给按钮套用 .gtos-launch，否则会同时触发宿主命令行。 */
#app .topbar .gt3d-actions { display: flex; align-items: center; gap: inherit; margin-top: 0; }
#app .topbar .gt3d-actions button {
  padding: 6px 11px; min-height: 34px; font: 700 14px/1.2 monospace; letter-spacing: normal;
}
/* Keep the native GTOS launcher on the same text treatment as the other topbar launchers. */
#app .topbar .gtos-launch { letter-spacing: normal; }
#app .topbar .stats:has(.gt3d-actions) { gap: 8px; white-space: nowrap; }
@media (max-width: 760px) {
  #app .topbar:has(.gt3d-actions) { padding-inline: 10px; gap: 6px; }
  #app .topbar .stats:has(.gt3d-actions) { gap: 5px; }
  #app .topbar .stats:has(.gt3d-actions) :is(.gtos-launch, .gt3d-actions button) { padding-inline: 6px; letter-spacing: 0; }
}
@media (max-width: 440px) {
  #app .topbar:has(.gt3d-actions) .mobile-brand span,
  #app .topbar .stats:has(.gt3d-actions) .gtag-launch-btn kbd { display: none; }
}
.gt3d-dock {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 99990;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.gt3d-fab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: 999px;
  border: 1px solid #3c4d60;
  background: linear-gradient(180deg, #1b2430, #121820);
  color: #eef3fa;
  font: 600 13px/1 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0,0,0,0.55);
  transition: transform 0.12s, border-color 0.12s, background 0.12s;
}
.gt3d-fab:hover {
  transform: translateY(-1px);
  border-color: #e0a13c;
  background: linear-gradient(180deg, #243040, #171f2a);
}
.gt3d-fab.boost-on {
  border-color: #4fc98a;
  background: linear-gradient(180deg, #173026, #10201a);
  color: #c8f7dc;
}
.gt3d-fab b { color: #e0a13c; }
.gt3d-fab.boost-on b { color: #4fc98a; }
.gt3d-fab kbd {
  font: 10px ui-monospace, Consolas, monospace;
  color: #8b98aa;
  border: 1px solid #324050;
  border-radius: 4px;
  padding: 1px 4px;
}

.gt3d-shell {
  position: fixed;
  inset: 0;
  z-index: 99995;
  display: none;
  grid-template-columns: 1fr 310px;
  grid-template-rows: 44px 1fr 56px;
  grid-template-areas:
    "top top"
    "stage right"
    "bottom bottom";
  background: #0b0d10;
  color: #d6dce6;
  font: 13px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  user-select: none;
}
.gt3d-shell.open { display: grid; }
.gt3d-shell * { box-sizing: border-box; }
.gt3d-shell input, .gt3d-shell textarea { -webkit-user-select: text; user-select: text; }

.gt3d-top {
  grid-area: top;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  background: linear-gradient(180deg, #161b22, #101419);
  border-bottom: 1px solid #262d38;
}
.gt3d-brand { font-weight: 700; letter-spacing: 0.1em; font-size: 14px; color: #eef2f8; }
.gt3d-brand span { color: #e0a13c; }
.gt3d-ver-btn {
  font: 600 11px/1 ui-monospace, Consolas, monospace;
  color: #9fb2c8;
  background: #141c26;
  border: 1px solid #2e3b4c;
  border-radius: 999px;
  padding: 4px 8px;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s, background 0.12s;
}
.gt3d-ver-btn:hover { color: #ffcf70; border-color: #e0a13c; background: #1c2734; }
.gt3d-cl-mask {
  position: fixed;
  inset: 0;
  z-index: 100020;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(6, 9, 14, 0.62);
  backdrop-filter: blur(2px);
}
.gt3d-cl-mask.open { display: flex; }
.gt3d-cl-dialog {
  width: min(560px, calc(100vw - 36px));
  max-height: min(76vh, 660px);
  display: flex;
  flex-direction: column;
  background: #12171f;
  color: #d6dce6;
  border: 1px solid #354457;
  border-radius: 8px;
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.72);
  overflow: hidden;
}
.gt3d-cl-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: #171e28;
  border-bottom: 1px solid #263140;
}
.gt3d-cl-head strong { font-size: 14px; color: #f0f4fa; }
.gt3d-cl-body {
  padding: 12px 16px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.gt3d-cl-entry {
  padding: 10px 12px;
  border-radius: 6px;
  background: #0e131a;
  border: 1px solid #232d3b;
}
.gt3d-cl-entry.current { border-color: #e0a13c; background: #151b24; }
.gt3d-cl-ver-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.gt3d-cl-ver { font: 700 13px/1 ui-monospace, Consolas, monospace; color: #f0c068; }
.gt3d-cl-cur { font: 600 10px/1 system-ui, sans-serif; padding: 2px 6px; border-radius: 999px; background: rgba(224,161,60,0.18); border: 1px solid #e0a13c; color: #ffd480; }
.gt3d-cl-date { margin-left: auto; font: 11px ui-monospace, Consolas, monospace; color: #7e8b9e; }
.gt3d-cl-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; line-height: 1.5; color: #cfd7e3; }
.gt3d-stat {
  font: 11.5px ui-monospace, Consolas, monospace;
  color: #8994a5;
  padding: 3px 8px;
  border: 1px solid #262d38;
  border-radius: 4px;
  background: #0e1216;
}
.gt3d-stat b { color: #e2e8f0; }
.gt3d-spacer { flex: 1; }

.gt3d-btn {
  font: inherit;
  font-size: 12px;
  color: #d6dce6;
  background: #1b212a;
  border: 1px solid #2a3340;
  border-radius: 4px;
  padding: 4px 10px;
  cursor: pointer;
}
.gt3d-dim-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.gt3d-dim-btn .tab-item-icon,
.gt3d-dim-btn img,
.gt3d-dim-btn svg {
  width: 16px;
  height: 16px;
  flex: none;
  image-rendering: pixelated;
}
.gt3d-btn:hover { background: #242d39; border-color: #3f4e60; }
.gt3d-btn.active { background: #293848; border-color: #e0a13c; color: #fff; }
.gt3d-btn.ov-active { background: #233344; border-color: #4aa8d8; color: #e8f6ff; }
.gt3d-btn.danger { border-color: #633131; color: #f2a8a8; }
.gt3d-btn.danger:hover { background: #3b1c1c; }
.gt3d-shell kbd {
  font: 10px ui-monospace, Consolas, monospace;
  color: #8793a4;
  border: 1px solid #2e3947;
  border-radius: 3px;
  padding: 0 3px;
  margin-left: 3px;
}

.gt3d-right {
  grid-area: right;
  background: #14181e;
  border-left: 1px solid #262d38;
  overflow-y: auto;
  padding: 10px;
}
.gt3d-title {
  font-size: 10.5px;
  letter-spacing: 0.16em;
  color: #7e8798;
  text-transform: uppercase;
  margin: 4px 0 7px;
}

/* ── 左上角可折叠半透明悬浮小地图 ── */
.gt3d-map-card {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 12;
  background: rgba(14, 19, 25, 0.88);
  border: 1px solid #2e3b4b;
  border-radius: 6px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.5);
  overflow: hidden;
  width: 184px;
}
.gt3d-map-card.collapsed { width: auto; }
.gt3d-map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  background: rgba(22, 29, 38, 0.9);
  border-bottom: 1px solid #26313e;
  font-size: 11px;
  color: #9aa7b8;
}
.gt3d-map-card.collapsed .gt3d-map-head { border-bottom: none; }
.gt3d-map-card.collapsed .gt3d-map-body { display: none; }
.gt3d-map-body { padding: 6px; }
.gt3d-minimap {
  display: block;
  width: 170px;
  height: 170px;
  border: 1px solid #242e3a;
  border-radius: 4px;
  background: #080a0d;
  cursor: pointer;
}

/* ── 顶栏紧凑机器搜索 + 按需下拉结果 ── */
.gt3d-top-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: 220px;
}
.gt3d-top-search-close { display: none !important; }
.gt3d-search-drop {
  position: absolute;
  left: 0;
  top: calc(100% + 6px);
  width: 280px;
  max-height: 320px;
  overflow-y: auto;
  z-index: 40;
  background: rgba(17, 22, 29, 0.98);
  border: 1px solid #354456;
  border-radius: 6px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
  padding: 6px;
  display: none;
  flex-direction: column;
  gap: 4px;
}
.gt3d-search-drop.open { display: flex; }

/* ── 顶栏「诊断」角标与悬浮二级诊断面板 ── */
.gt3d-diag-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 999px;
  background: #d9822b;
  color: #111;
  font: 700 10px/1 ui-monospace, Consolas, monospace;
}
.gt3d-diag-badge:empty { display: none; }
.gt3d-diag {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 24;
  width: 340px;
  max-height: calc(100% - 28px);
  background: rgba(17, 22, 29, 0.96);
  border: 1px solid #354558;
  border-radius: 7px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.68);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-diag.open { display: flex; }
.gt3d-diag-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: #18202a;
  border-bottom: 1px solid #273240;
}
.gt3d-diag-head strong { font-size: 13px; color: #eef3fa; margin-right: auto; }
.gt3d-diag-tabs {
  display: flex;
  gap: 4px;
  padding: 6px 8px;
  background: #12171e;
  border-bottom: 1px solid #242d38;
}
.gt3d-diag-tabs .gt3d-btn { flex: 1; padding: 3px 6px; font-size: 11.5px; text-align: center; }
.gt3d-diag-body {
  padding: 8px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gt3d-diag-group {
  font-size: 11px;
  font-weight: 600;
  color: #9aa7b8;
  margin: 4px 0 2px;
  display: flex;
  justify-content: space-between;
}
.gt3d-build {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 400px;
  max-width: calc(100% - 24px);
  max-height: calc(100% - 24px);
  z-index: 26;
  background: #141921;
  border: 1px solid #2d3846;
  border-radius: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.68);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-build.open { display: flex; }
.gt3d-build .gt3d-diag-head { cursor: move; flex: none; }
.gt3d-build .gt3d-diag-body { min-height: 0; }
.gt3d-panel-toolbar select { max-width: 28%; min-width: 0; font-size: 12px; }
.gt3d-build-card, .gt3d-diag-body > .gt3d-diag-tabs { flex: none; }
.gt3d-build-card .gt3d-btn:disabled { opacity: .5; cursor: not-allowed; }
.gt3d-confirm-box { max-height: 85dvh; overflow-y: auto; }
.gt3d-confirm-box .gt3d-loss { color: #ff948e; font-weight: bold; }
.gt3d-panel-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: #10151c;
  border-bottom: 1px solid #242d38;
}
.gt3d-panel-toolbar .gt3d-search { flex: 1; min-width: 0; }
.gt3d-build-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #aebcd0;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.gt3d-card-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gt3d-build-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border-radius: 5px;
  background: #10151c;
  border: 1px solid #263140;
}
.gt3d-build-card.ready { border-color: #2f5e48; }
.gt3d-build-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gt3d-build-card-top img { width: 24px; height: 24px; image-rendering: pixelated; flex: none; }
.gt3d-build-card-meta { flex: 1; min-width: 0; }
.gt3d-build-card-name { font-size: 12.5px; font-weight: 600; color: #eef4fc; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.gt3d-build-card-sub { font-size: 11px; color: #8c9cb2; margin-top: 1px; }
.gt3d-build-card-acts { display: flex; align-items: center; gap: 4px; flex: none; }
.gt3d-build-ings { display: flex; flex-wrap: wrap; gap: 4px; }
.gt3d-ing-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10.5px;
  background: #18212c;
  border: 1px solid #2b3848;
  color: #cbd7e6;
}
.gt3d-ing-chip.ok { border-color: #2b5944; color: #9de8c0; }
.gt3d-ing-chip.lack { border-color: #6b2f35; color: #f6a4aa; }
.gt3d-ing-chip img { width: 14px; height: 14px; image-rendering: pixelated; }
.gt3d-item.err { border-left-color: #e05a5a; }
.gt3d-item.paused { border-left-color: #798da6; }
.gt3d-hint { font-size: 11px; color: #6c7686; margin: 5px 0 10px; }

.gt3d-list { display: flex; flex-direction: column; gap: 5px; }
.gt3d-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border-radius: 3px;
  background: #191f27;
  border-left: 2px solid #4aa8d8;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-item.warn { border-left-color: #e0a13c; }
.gt3d-item:hover { background: #212a36; }
.gt3d-item .cnt { margin-left: auto; font: 10.5px ui-monospace, Consolas, monospace; color: #8c98a8; }

.gt3d-stage {
  grid-area: stage;
  position: relative;
  overflow: hidden;
  background: radial-gradient(circle at 50% 40%, #141a22 0%, #080a0d 78%);
  transition: background 0.35s ease;
}
/* ── 维度专属大气背景图（透明 WebGL2 画布自然透出：主世界 MC 空岛蓝天白云 + 昼夜/天气联动 / 下界熔岩余烬 / 花园正午草坪晴空 / 末地紫雾虚空 / 月球星海） ── */
.gt3d-stage[data-dim-biome="overworld"] {
  /* MC 原版空岛白昼天空：顶部清透天蓝 #78a7ff → 地平线淡青雾 #c6e2ff + 方块白云层 + 下方空岛淡雾虚空 */
  background:
    /* MC 风格像素方形太阳（右上高空） */
    linear-gradient(135deg, rgba(255, 252, 214, 0.92), rgba(255, 240, 168, 0.85)) 84% 11% / 44px 44px no-repeat,
    radial-gradient(circle 120px at 84% 12%, rgba(255, 248, 200, 0.42) 0%, rgba(255, 244, 184, 0) 72%),
    /* MC 方块状平流白云（多层扁平方块云带） */
    linear-gradient(180deg, rgba(255, 255, 255, 0.82), rgba(235, 246, 255, 0.62)) 14% 16% / 138px 22px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.72), rgba(235, 246, 255, 0.52)) 19% 19% / 84px 16px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.78), rgba(235, 246, 255, 0.56)) 58% 12% / 168px 24px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.62), rgba(226, 242, 255, 0.42)) 66% 15% / 96px 15px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.52), rgba(226, 242, 255, 0.30)) 86% 29% / 124px 18px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.38), rgba(220, 238, 255, 0.16)) 8% 38% / 110px 14px no-repeat,
    /* 空岛经典天际线：上亮天蓝 → 中部地平线白蓝雾 → 底部微深空岛下方大气雾 */
    linear-gradient(180deg, #689ef5 0%, #86b9fb 34%, #b5d9fc 58%, #cde6fd 72%, #9dc3e8 88%, #779ec7 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-phase="sunset"] {
  /* 日出/黄昏 MC 空岛暖橘晚霞 */
  background:
    linear-gradient(135deg, rgba(255, 214, 138, 0.92), rgba(255, 146, 82, 0.85)) 84% 24% / 44px 44px no-repeat,
    radial-gradient(ellipse 68% 36% at 84% 28%, rgba(255, 152, 84, 0.45) 0%, rgba(255, 120, 68, 0) 72%),
    linear-gradient(180deg, rgba(255, 218, 186, 0.62), rgba(255, 174, 132, 0.38)) 18% 18% / 140px 20px no-repeat,
    linear-gradient(180deg, rgba(255, 212, 178, 0.56), rgba(255, 166, 124, 0.32)) 60% 14% / 160px 22px no-repeat,
    linear-gradient(180deg, #4b6cb0 0%, #7d7eb2 32%, #d8967c 62%, #f0b27a 78%, #6d617a 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-phase="night"] {
  /* MC 空岛午夜星空 + 方形银月 */
  background:
    linear-gradient(135deg, rgba(236, 244, 255, 0.92), rgba(188, 208, 238, 0.82)) 82% 14% / 36px 36px no-repeat,
    radial-gradient(circle 100px at 82% 15%, rgba(180, 212, 255, 0.22) 0%, rgba(140, 180, 240, 0) 70%),
    radial-gradient(circle at 12% 14%, rgba(255,255,255,0.85) 1px, transparent 1.6px),
    radial-gradient(circle at 26% 24%, rgba(220,236,255,0.75) 1px, transparent 1.5px),
    radial-gradient(circle at 44% 10%, rgba(255,255,255,0.8) 1.2px, transparent 1.8px),
    radial-gradient(circle at 63% 19%, rgba(210,230,255,0.75) 1px, transparent 1.5px),
    radial-gradient(circle at 74% 8%, rgba(255,255,255,0.85) 1px, transparent 1.6px),
    radial-gradient(circle at 91% 32%, rgba(220,236,255,0.7) 1px, transparent 1.5px),
    linear-gradient(180deg, #0b1428 0%, #101e3b 48%, #182b4d 76%, #0c1629 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="rain"] {
  /* 阴雨天：仅让天空背景转为铅灰厚云，不对整块 .gt3d-stage（含机器/UI）套 filter，避免画面发灰雾蒙蒙 */
  background:
    linear-gradient(180deg, rgba(162, 178, 198, 0.42), rgba(118, 134, 156, 0.24)) 12% 14% / 170px 26px no-repeat,
    linear-gradient(180deg, rgba(150, 168, 188, 0.38), rgba(108, 124, 146, 0.22)) 54% 10% / 210px 28px no-repeat,
    linear-gradient(180deg, rgba(138, 156, 178, 0.34), rgba(96, 114, 136, 0.18)) 82% 22% / 150px 22px no-repeat,
    linear-gradient(180deg, #4b5d73 0%, #5c7088 38%, #6d8199 68%, #4c5e74 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="rain"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #0b1220 0%, #131e30 48%, #18263b 76%, #0c1422 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"] {
  background:
    linear-gradient(180deg, rgba(120, 136, 158, 0.36), rgba(76, 90, 112, 0.22)) 16% 12% / 190px 28px no-repeat,
    linear-gradient(180deg, rgba(110, 126, 148, 0.34), rgba(68, 82, 104, 0.20)) 60% 10% / 220px 30px no-repeat,
    linear-gradient(180deg, #2b3749 0%, #37465c 42%, #44566e 72%, #283344 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #080d18 0%, #0f1828 52%, #152136 78%, #070c16 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="snow"] {
  background:
    linear-gradient(180deg, rgba(242, 248, 255, 0.72), rgba(210, 224, 240, 0.42)) 16% 14% / 170px 24px no-repeat,
    linear-gradient(180deg, rgba(238, 246, 255, 0.68), rgba(202, 218, 236, 0.38)) 58% 12% / 195px 26px no-repeat,
    linear-gradient(180deg, #7f97b5 0%, #9ab2cc 44%, #b5cae0 74%, #7b93ae 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="snow"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #101b30 0%, #182742 52%, #223554 78%, #0e182b 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"]::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 3;
  background: rgba(216, 236, 255, 0.9);
  opacity: 0;
  animation: gt3d-lightning 11s infinite;
}
@keyframes gt3d-lightning {
  0%, 93%, 95.5%, 97.5%, 100% { opacity: 0; }
  94% { opacity: 0.14; }
  96.5% { opacity: 0.08; }
}
.gt3d-stage[data-dim-biome="nether"] {
  background:
    radial-gradient(ellipse 60% 34% at 50% 88%, rgba(255, 118, 36, 0.34) 0%, rgba(180, 40, 16, 0.14) 48%, rgba(40, 8, 8, 0) 78%),
    radial-gradient(ellipse 46% 28% at 18% 22%, rgba(215, 62, 34, 0.22) 0%, rgba(80, 12, 10, 0) 72%),
    radial-gradient(ellipse 50% 30% at 84% 26%, rgba(255, 140, 48, 0.16) 0%, rgba(60, 10, 10, 0) 72%),
    linear-gradient(180deg, #2a0a0b 0%, #1d0708 52%, #130405 100%);
}
.gt3d-stage[data-dim-biome="garden"] {
  background:
    radial-gradient(circle 180px at 82% 14%, rgba(255, 248, 198, 0.46) 0%, rgba(255, 232, 148, 0.14) 46%, rgba(255, 232, 148, 0) 78%),
    radial-gradient(ellipse 52% 20% at 24% 18%, rgba(255, 255, 255, 0.32) 0%, rgba(255, 255, 255, 0) 72%),
    radial-gradient(ellipse 42% 16% at 62% 24%, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0) 70%),
    linear-gradient(180deg, #4fa4e8 0%, #7bc4f2 42%, #4a8e7a 82%, #244a42 100%);
}
.gt3d-stage[data-dim-biome="end"] {
  background:
    radial-gradient(ellipse 64% 40% at 32% 24%, rgba(154, 92, 236, 0.24) 0%, rgba(80, 34, 136, 0) 70%),
    radial-gradient(ellipse 54% 36% at 76% 74%, rgba(196, 130, 255, 0.18) 0%, rgba(64, 24, 110, 0) 70%),
    radial-gradient(circle at 20% 40%, rgba(255,255,255,0.65) 1px, transparent 1.5px),
    radial-gradient(circle at 72% 18%, rgba(232,210,255,0.6) 1px, transparent 1.5px),
    linear-gradient(180deg, #170c26 0%, #0d0718 56%, #07030e 100%);
}
.gt3d-stage[data-dim-biome="moon"] {
  background:
    radial-gradient(circle at 14% 18%, rgba(255,255,255,0.8) 1px, transparent 1.8px),
    radial-gradient(circle at 38% 12%, rgba(210,232,255,0.7) 1px, transparent 1.6px),
    radial-gradient(circle at 76% 22%, rgba(255,255,255,0.75) 1.2px, transparent 2px),
    radial-gradient(circle at 86% 64%, rgba(190,220,255,0.6) 1px, transparent 1.6px),
    radial-gradient(ellipse 56% 32% at 62% 28%, rgba(84, 124, 198, 0.16) 0%, rgba(20, 30, 56, 0) 72%),
    linear-gradient(180deg, #060912 0%, #090d1a 55%, #04060c 100%);
}
.gt3d-gl { display: block; width: 100%; height: 100%; touch-action: none; -webkit-user-select: none; user-select: none; }
.gt3d-mob-only { display: none; }
.gt3d-mob-sheet-bar { display: none; }
.gt3d-labels {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 4;
}
.gt3d-tag {
  position: absolute;
  left: 0;
  top: 0;
  transform: translate(-50%, -100%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(11, 15, 20, 0.84);
  border: 1px solid rgba(90, 114, 142, 0.55);
  color: #e6edf7;
  font: 11px/1.35 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  text-shadow: 0 1px 2px #000;
  will-change: transform;
}
.gt3d-tag.named {
  border-color: rgba(224, 161, 60, 0.78);
  color: #ffe8b5;
}
.gt3d-tag.portal {
  border-color: #a78bfa;
  background: rgba(24, 14, 42, 0.90);
  color: #efe5ff;
}
.gt3d-tag.portal.garden {
  border-color: #4fc98a;
  background: rgba(12, 34, 24, 0.90);
  color: #c8ffe1;
}
.gt3d-tag.selected {
  border-color: #79e6ff;
  background: rgba(16, 36, 48, 0.94);
  z-index: 2;
}
.gt3d-tag .tid {
  font: 10px/1.2 ui-monospace, Consolas, monospace;
  color: #8cb2d8;
}
.gt3d-zone-tag {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(12, 16, 23, 0.88);
  border: 1.5px solid var(--zc, #65c7b6);
  color: #edf3fc;
  font: 600 11.5px/1.35 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
  transition: background 0.12s, box-shadow 0.12s;
  will-change: transform;
  z-index: 5;
}
.gt3d-zone-tag:hover {
  background: rgba(24, 32, 44, 0.96);
  box-shadow: 0 0 0 2px var(--zc, #65c7b6), 0 4px 12px rgba(0, 0, 0, 0.65);
}
.gt3d-zone-tag.selected {
  background: var(--zc, #65c7b6);
  color: #0b0f14;
  text-shadow: none;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.7), 0 4px 14px rgba(0, 0, 0, 0.65);
  z-index: 6;
}
.gt3d-zone-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--zc, #65c7b6);
  flex: none;
}
.gt3d-zone-tag.selected .gt3d-zone-dot { background: #0b0f14; }
.gt3d-zone-cnt { font: 600 10.5px ui-monospace, Consolas, monospace; opacity: 0.78; }
.gt3d-marquee {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: none;
  pointer-events: none;
  z-index: 15;
  overflow: visible;
}
.gt3d-marquee.open { display: block; }
.gt3d-marquee polygon {
  fill: rgba(224, 161, 60, 0.18);
  stroke: #ffd166;
  stroke-width: 1.8;
  stroke-dasharray: 6 4;
  vector-effect: non-scaling-stroke;
}
.gt3d-marquee.chunk-mode polygon {
  fill: rgba(82, 217, 245, 0.20);
  stroke: #52d9f5;
}
.gt3d-group-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 6px 0;
  padding: 8px;
  border-radius: 5px;
  background: #0e131a;
  border: 1px solid #263140;
}
.gt3d-group-form-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gt3d-group-form input[type="text"] {
  flex: 1;
  min-width: 0;
  background: #0a0e13;
  color: #eef4fc;
  border: 1px solid #3c4d62;
  border-radius: 4px;
  padding: 4px 7px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-group-form input[type="text"]:focus { border-color: #e0a13c; }
.gt3d-group-form input[type="color"] {
  width: 30px;
  height: 26px;
  padding: 1px;
  border: 1px solid #3c4d62;
  border-radius: 4px;
  background: #0a0e13;
  cursor: pointer;
}
.gt3d-color-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.gt3d-swatch {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1.5px solid rgba(255, 255, 255, 0.25);
  cursor: pointer;
  padding: 0;
}
.gt3d-swatch.active { border-color: #fff; box-shadow: 0 0 0 1.5px #e0a13c; }
.gt3d-group-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--zc, #65c7b6);
  background: rgba(20, 28, 38, 0.85);
  color: #edf3fc;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-group-chip:hover { filter: brightness(1.18); }
.gt3d-badge {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  top: 10px;
  padding: 3px 9px;
  border-radius: 3px;
  background: rgba(10, 12, 16, 0.78);
  border: 1px solid #2a3340;
  font-size: 11.5px;
  color: #a9b6c7;
  pointer-events: none;
}
.gt3d-toasts {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  align-items: flex-end;
  pointer-events: none;
}
.gt3d-toast {
  background: rgba(20, 25, 32, 0.95);
  border: 1px solid #2b3542;
  border-left: 3px solid #e0a13c;
  padding: 5px 11px;
  border-radius: 3px;
  font-size: 12px;
}
.gt3d-toast.ok { border-left-color: #4fc98a; }
.gt3d-toast.err { border-left-color: #e05a5a; }

.gt3d-bottom {
  grid-area: bottom;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  background: #101419;
  border-top: 1px solid #262d38;
  overflow-x: auto;
}
.gt3d-group { display: flex; align-items: center; gap: 5px; flex: none; }
.gt3d-sep { width: 1px; height: 22px; background: #262d38; flex: none; }

.gt3d-sec { border-top: 1px solid #262d38; padding-top: 8px; margin-top: 8px; }
.gt3d-sec h4 { margin: 0 0 6px; font-size: 10.5px; letter-spacing: 0.14em; color: #7e8798; text-transform: uppercase; }
.gt3d-blueprint .gt3d-cuts:not([hidden]) { display: flex; gap: 4px; margin-bottom: 5px; }
.gt3d-blueprint .gt3d-cuts .gt3d-btn { flex: 1; min-width: 0; padding: 4px 2px; font-size: 12px; min-height: 30px; }
.gt3d-blueprint .gt3d-sub { white-space: normal; line-height: 1.5; }
@media (max-width: 820px) { .gt3d-blueprint .gt3d-cuts .gt3d-btn { min-height: 36px; } }
.gt3d-row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 2px 0; }
.gt3d-row span:last-child { font-family: ui-monospace, Consolas, monospace; color: #b9c3d1; }
.gt3d-wire {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: #12171d;
  border: 1px solid #252d38;
  border-radius: 3px;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-wire:hover { border-color: #4a6680; background: #18212b; }
.gt3d-wire-meta { flex: 1; min-width: 0; }
.gt3d-sub { font: 10.5px ui-monospace, Consolas, monospace; color: #7e8798; }
.gt3d-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px; }
.gt3d-actions .gt3d-btn { text-align: center; white-space: nowrap; }

/* ── 非遮罩可拖拽多实例节点窗体（支持同时打开多个机器/箱子并互相拖拽物品） ── */
.gt3d-win {
  position: absolute;
  z-index: 25;
  width: fit-content;
  min-width: 390px;
  max-width: min(520px, calc(100% - 24px));
  max-height: calc(100% - 28px);
  background: rgba(18, 23, 30, 0.96);
  border: 1px solid #344456;
  border-radius: 8px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.66);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #dbe3ee;
}
.gt3d-win.focused {
  border-color: #6b8eb4;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(107, 142, 180, 0.25);
}
.gt3d-win-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  background: linear-gradient(180deg, #1d2530, #161d26);
  border-bottom: 1px solid #273240;
  cursor: move;
  user-select: none;
}
.gt3d-win-head img { width: 24px; height: 24px; image-rendering: pixelated; flex: none; pointer-events: none; }
.gt3d-win-title { font-size: 13.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-win-mob-handle { display: none; }
.gt3d-win-acts { grid-template-columns: repeat(3, 1fr); margin-top: 0; }
.gt3d-win-body {
  padding: 10px 12px;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.gt3d-meter { height: 7px; background: #0c1015; border: 1px solid #232c37; border-radius: 4px; overflow: hidden; margin-top: 4px; }
.gt3d-meter > i { display: block; height: 100%; background: linear-gradient(90deg, #4aa8d8, #7fd8ff); }
.gt3d-meter.energy > i { background: linear-gradient(90deg, #b873d4, #e1a8f5); }
.gt3d-slot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 6px; }
.gt3d-slot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 7px;
  background: #0f141a;
  border: 1px solid #232c38;
  border-radius: 4px;
  font-size: 11.5px;
}
.gt3d-slot img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-slot .sn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-slot .sq { font: 11px ui-monospace, Consolas, monospace; color: #e0a13c; }
.gt3d-ports {
  --port-height: 31px;
  --port-in: #6ee2c1;
  --port-out: #ffb875;
  --port-box: #ffd083;
  --port-drop: #76caff;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 0;
}
.gt3d-ports h4 { flex-basis: 100%; margin: 0; }
.gt3d-port-group { display: flex; flex: 1 1 auto; align-items: flex-start; gap: 9px; min-width: 0; max-width: 100%; }
.gt3d-port-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: var(--port-height);
  color: var(--port-in);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.gt3d-port-group[data-direction="out"] .gt3d-port-label { color: var(--port-out); }
.gt3d-ports svg { width: 15px; height: 15px; flex: none; pointer-events: none; }
.gt3d-port-list { display: flex; flex: 1 1 auto; flex-wrap: wrap; gap: 5px; min-width: 0; }
.gt3d-port-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: min(52px, 100%);
  max-width: 100%;
  min-height: var(--port-height);
  padding: 4px 8px;
  font: 500 12px/1.35 system-ui, "Microsoft YaHei", sans-serif;
  white-space: normal;
  overflow-wrap: anywhere;
  border-radius: 5px;
  border: 1px solid #374659;
  background: #1a2330;
  color: #e3ebf6;
  cursor: pointer;
  touch-action: manipulation;
}
.gt3d-port-chip svg { color: var(--port-drop); }
.gt3d-port-chip[data-kind="item"] svg { color: var(--port-box); }
.gt3d-port-chip:hover { border-color: #8bb9e8; background: #26374a; color: #fff; }
.gt3d-port-chip:focus-visible { outline: 2px solid var(--port-in); outline-offset: 1px; }
.gt3d-port-chip:active { transform: translateY(1px); }
@media (max-width: 820px), (pointer: coarse) {
  .gt3d-ports { --port-height: 40px; }
  .gt3d-port-chip { font-size: 13px; }
}

/* ── MC 风格格子网格（用于双击弹窗、悬浮背包、右侧检查器可拖拽格） ── */
.gt3d-cell-grid {
  display: grid;
  grid-template-columns: repeat(9, 40px);
  gap: 4px;
  max-height: 236px;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 2px;
  width: fit-content;
}
.gt3d-cell-grid.compact {
  width: 100%;
  grid-template-columns: repeat(auto-fill, 40px);
  max-height: 196px;
}
.gt3d-cell {
  position: relative;
  width: 40px;
  height: 40px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #0d1218;
  border: 1px solid #2b3644;
  border-radius: 4px;
  cursor: default;
  user-select: none;
  touch-action: none;
}
.gt3d-cell.filled {
  cursor: grab;
  background: #141d26;
  border-color: #3b4b5e;
}
.gt3d-cell.filled:hover {
  border-color: #e0a13c;
  background: #1d2834;
}
.gt3d-cell.search-hit {
  border-color: #f3c452 !important;
  box-shadow: inset 0 0 0 1px #f3c452, 0 0 6px rgba(243, 196, 82, 0.35);
  background: #272214 !important;
}
.gt3d-cell.search-dim {
  opacity: 0.24;
}
.gt3d-cell.drop-over {
  border-color: #4fc98a !important;
  box-shadow: inset 0 0 0 1px #4fc98a;
  background: #193126 !important;
}
.gt3d-cell img {
  width: 28px;
  height: 28px;
  image-rendering: pixelated;
  pointer-events: none;
}
.gt3d-cell .cq {
  position: absolute;
  right: 2px;
  bottom: 0;
  font: 600 10px/1.1 ui-monospace, Consolas, monospace;
  color: #fff;
  text-shadow: 1px 1px 1px #000, -1px -1px 1px #000;
  pointer-events: none;
}
.gt3d-fluid-row {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  min-height: 28px;
  border-radius: 4px;
  background: #0d141c;
  border: 1px solid #2d3d4f;
  font-size: 12px;
  margin-bottom: 5px;
}
.gt3d-fluid-row.compact {
  padding: 3px 7px;
  min-height: 24px;
  font-size: 11.5px;
  margin-bottom: 4px;
}
.gt3d-fluid-fill {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 0;
  opacity: 0.78;
  overflow: hidden;
  pointer-events: none;
  background: linear-gradient(90deg, #3576a8, #4ba3d8);
}
.gt3d-fluid-fill .fluid-surface-texture {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  image-rendering: pixelated;
}
.gt3d-fluid-row > span {
  position: relative;
  z-index: 1;
  color: #f4f8ff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.75);
}
.gt3d-fluid-row > span:first-child {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gt3d-fluid-row > span:last-child {
  flex: none;
  font-family: ui-monospace, Consolas, monospace;
}
.gt3d-fluid-row.drop-over {
  border-color: #4fc98a;
  box-shadow: inset 0 0 0 1px #4fc98a;
}
.gt3d-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.gt3d-sec-head h4 { margin: 0; }

/* ── 悬浮背包抽屉（按 B 键开关） ── */
.gt3d-bag {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 20;
  width: fit-content;
  max-width: calc(100% - 28px);
  background: rgba(18, 23, 30, 0.96);
  border: 1px solid #354558;
  border-radius: 7px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-bag.open { display: flex; }
.gt3d-bag-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  background: #18202a;
  border-bottom: 1px solid #273240;
  cursor: move;
}
.gt3d-bag-head strong { font-size: 12.5px; color: #eef3fa; }
.gt3d-bag-head .gt3d-btn { min-height: 0 !important; padding: 3px 7px !important; font-size: 11px; line-height: 1.25; }
.gt3d-bag-body {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gt3d-bag-trash {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 3px 7px;
  min-height: 0 !important;
  border-radius: 4px;
  border: 1px dashed #9a4b50;
  background: rgba(120, 34, 40, 0.18);
  color: #e8a7ab;
  font: 600 11px/1.25 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  cursor: default;
  transition: border-color 0.12s, background 0.12s, color 0.12s, transform 0.1s;
}
.gt3d-bag-trash.drop-over {
  border-style: solid;
  border-color: #ff6b6b;
  background: rgba(210, 48, 56, 0.34);
  color: #fff;
  box-shadow: 0 0 0 2px rgba(255, 107, 107, 0.35);
}
.gt3d-fluid-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.gt3d-fluid-discard-btn {
  align-self: flex-start;
  padding: 2px 8px;
  font-size: 11px;
}
.gt3d-confirm-mask {
  position: fixed;
  inset: 0;
  z-index: 100025;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(6, 9, 14, 0.65);
  backdrop-filter: blur(2px);
}
.gt3d-confirm-mask.open { display: flex; }
.gt3d-confirm-box {
  width: min(380px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 8px;
  background: #141a23;
  color: #e2eaf6;
  border: 1px solid #4a5a70;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
}
.gt3d-confirm-box h3 { margin: 0; font-size: 14.5px; color: #fff; }
.gt3d-confirm-box p { margin: 0; font-size: 12.5px; color: #b7c3d4; line-height: 1.5; }
.gt3d-confirm-qty { display: flex; align-items: center; gap: 6px; }
.gt3d-confirm-qty input { flex: 1; }
.gt3d-confirm-acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }

/* ── 拖拽物品跟随浮标 ── */
.gt3d-drag-ghost {
  position: fixed;
  z-index: 100005;
  pointer-events: none;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(15, 22, 30, 0.94);
  border: 1px solid #e0a13c;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.6);
  color: #eef4fc;
  font: 12px/1.2 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
}
.gt3d-drag-ghost.target-ok { border-color: #4fc98a; }
.gt3d-drag-ghost img { width: 24px; height: 24px; image-rendering: pixelated; }

/* ── 搜索框（与原版 2D 物品搜索 / 机器搜索双向同步） ── */
.gt3d-search-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
}
.gt3d-search {
  flex: 1;
  min-width: 0;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #2b3746;
  border-radius: 4px;
  padding: 4px 8px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-search:focus { border-color: #e0a13c; }
.gt3d-search::placeholder { color: #677589; }
.gt3d-search-badge {
  font: 10.5px ui-monospace, Consolas, monospace;
  color: #f3c452;
  white-space: nowrap;
}
.gt3d-search-badge:empty { display: none; }
.gt3d-btn.qstack { border-color: #4b6b52; color: #b8f0c8; }
.gt3d-num-input {
  width: 64px;
  background: #0c1015;
  color: #eef3fa;
  border: 1px solid #2b3644;
  border-radius: 4px;
  padding: 2px 6px;
  font: 12px ui-monospace, Consolas, monospace;
}

/* ── 0 延迟增强悬浮提示（高于 3D 壳和弹窗，显示物品名、归仓主力箱与精准分堆按键） ── */
.gt3d-tip {
  position: fixed;
  z-index: 100010;
  pointer-events: none;
  max-width: 290px;
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(13, 18, 25, 0.96);
  border: 1px solid #485b70;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.68);
  color: #edf3fc;
  font: 12px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  display: none;
}
.gt3d-tip.show { display: block; }
.gt3d-tip-name { font-weight: 650; color: #fff; font-size: 12.5px; }
.gt3d-tip-qstack { margin-top: 3px; font-size: 11px; color: #7ee2a8; }
.gt3d-tip-keys { margin-top: 4px; font-size: 10.5px; color: #8c9ab0; border-top: 1px solid #222c38; padding-top: 4px; }

/* 机器订单：槽位按钮保持固定，只有选中的一行展示配方。 */
.gt3d-orders {
  --oq-bg: #111923; --oq-line: #324052; --oq-sub: #adbdcf; --oq-accent: #77dcc2;
  --oq-hot: #ffd184; --oq-selected: #1b3038; --oq-danger: #ffaba3; --oq-hit: 30px;
  margin-top: 7px; background: var(--oq-bg); border: 1px solid var(--oq-line);
  border-radius: 6px; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere;
}
html[data-ui-theme="ae"] .gt3d-orders {
  --oq-bg: #dce1ed; --oq-line: #8a93ab; --oq-sub: #46506a; --oq-accent: #005a68;
  --oq-hot: #803c00; --oq-selected: #c2d7e2; --oq-danger: #912123; border-radius: 0;
}
html[data-ui-theme="endfield"] .gt3d-orders {
  --oq-bg: #fafaf7; --oq-line: #b7b7ae; --oq-sub: #515149; --oq-accent: #005e52;
  --oq-hot: #894200; --oq-selected: #edeee1; --oq-danger: #982417; border-radius: 0;
}
.gt3d-orders [hidden], .gt3d-orders[hidden] { display: none !important; }
.gt3d-orders :is(.oq-actions,.oq-next,.oq-notice):empty { display: none; }
.gt3d-orders [data-oq] {
  font: inherit; padding: 4px 8px; min-height: var(--oq-hit); color: inherit; background: transparent;
  border: 1px solid transparent; border-radius: 4px; box-shadow: none; cursor: pointer;
}
.gt3d-orders [data-oq]:disabled { color: var(--oq-sub); cursor: default; opacity: .8; }
.gt3d-orders button:focus-visible { outline: 2px solid var(--oq-accent); outline-offset: -2px; }
.gt3d-orders [data-oq]:enabled:hover { background: var(--oq-selected); border-color: var(--oq-accent); }
.gt3d-orders .oq-head, .gt3d-orders .oq-row { display: flex; align-items: stretch; gap: 3px; }
.gt3d-orders .oq-head { padding: 3px 5px; }
.gt3d-orders [data-oq=toggle] { text-align: left; font-weight: 700; flex: 1; }
.gt3d-orders :is([data-oq=add],[data-oq=priority],[data-oq=view],[data-oq=group]) { color: var(--oq-accent); font-weight: 600; }
.gt3d-orders [data-oq=more] { min-width: var(--oq-hit); padding: 0 6px; letter-spacing: 1px; }
.gt3d-orders [data-oq=more][aria-expanded=true] { background: var(--oq-selected); color: var(--oq-accent); }
.gt3d-orders [data-row-key] { border-top: 1px solid var(--oq-line); padding: 3px 5px; }
.gt3d-orders [data-oq=select] {
  flex: 1; min-width: 0; display: grid; align-items: center; gap: 5px;
  grid-template-columns: auto auto minmax(0,1fr) auto; text-align: left; padding: 4px 6px;
}
.gt3d-orders [data-oq=select][aria-expanded=true] { background: var(--oq-selected); }
.gt3d-orders .oq-row :is(b,small), .gt3d-orders .oq-actions small { font-size: 11.5px; color: var(--oq-sub); }
.gt3d-orders [data-state=current] b { color: var(--oq-accent); }
.gt3d-orders [data-state=priority] b, .gt3d-orders .oq-notice { color: var(--oq-hot); }
.gt3d-orders [data-state=empty] strong { color: var(--oq-sub); font-weight: 400; }
.gt3d-orders .oq-row i :is(img,svg) { display: block; width: 21px; height: 21px; image-rendering: pixelated; }
.gt3d-orders :is(.oq-next,.oq-notice) { padding: 5px 10px; }
.gt3d-orders .oq-next { color: var(--oq-sub); border-top: 1px solid var(--oq-line); }
.gt3d-orders .gt3d-recipe-box { margin: 0; background: transparent; border: 0; box-shadow: none; padding: 6px; }
.gt3d-orders .oq-actions { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 6px; }
.gt3d-orders .oq-actions :is(div,small):not(:empty) { flex-basis: 100%; }
.gt3d-orders .oq-actions :empty { display:none; }
.gt3d-orders .oq-actions button { border-color: var(--oq-line); }
.gt3d-orders :is([data-oq=cancel],[data-oq=remove],[data-oq=confirm]) { color: var(--oq-danger); }
@media (max-width: 820px), (pointer: coarse) {
  .gt3d-orders { --oq-hit: 40px; font-size: 13px; }
  .gt3d-orders .gt3d-ritem { width: 40px; height: 40px; }
}
@media (max-width: 460px) {
  .gt3d-orders [data-oq=select] { grid-template-columns: auto auto minmax(0,1fr); row-gap: 1px; }
  .gt3d-orders .oq-row small:not(:empty) { grid-column: 1 / -1; }
}

/* ── 图文配方条（点击任意原料/产物一键高亮 3D 地图含该物品的箱子，悬停按 R/U 查配方） ── */
.gt3d-recipe-box {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 5px;
  background: #0f151d;
  border: 1px solid #263342;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.gt3d-recipe-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font: 11px/1.2 ui-monospace, Consolas, monospace;
  color: #93a4ba;
}
.gt3d-recipe-pill {
  padding: 1px 5px;
  border-radius: 3px;
  background: #1a2430;
  border: 1px solid #304154;
  color: #e6c072;
  font-size: 10.5px;
}
.gt3d-recipe-flow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.gt3d-recipe-arrow {
  color: #e0a13c;
  font-weight: 700;
  font-size: 14px;
  padding: 0 3px;
}
.gt3d-ritem {
  position: relative;
  width: 34px;
  height: 34px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #151e28;
  border: 1px solid #314052;
  border-radius: 4px;
  cursor: pointer;
}
.gt3d-ritem:hover { border-color: #e0a13c; background: #1f2c3a; }
.gt3d-ritem.catalyst { border-style: dashed; border-color: #5b7896; }
.gt3d-ritem img { width: 24px; height: 24px; image-rendering: pixelated; pointer-events: none; }
.gt3d-ritem .rq {
  position: absolute;
  right: 1px;
  bottom: 0;
  font: 600 9.5px/1.1 ui-monospace, Consolas, monospace;
  color: #fff;
  text-shadow: 1px 1px 1px #000, -1px -1px 1px #000;
  pointer-events: none;
}
.gt3d-ritem .rf {
  position: absolute;
  right: 1px;
  top: 0;
  font: 600 8.5px/1 ui-monospace, Consolas, monospace;
  color: #a8e4ff;
  text-shadow: 1px 1px 1px #000;
  pointer-events: none;
}

/* ── 内联改名控件（右侧属性栏 & 悬浮节点窗体标题栏） ── */
.gt3d-rename-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 6px;
}
.gt3d-rename-bar input {
  flex: 1;
  min-width: 0;
  background: #0c1016;
  color: #eef4fc;
  border: 1px solid #48607a;
  border-radius: 4px;
  padding: 3px 7px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-rename-bar input:focus { border-color: #e0a13c; }
.gt3d-head-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gt3d-head-row .gt3d-head-title {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ═══════════════════════════════════════════════════════════
   AE（Applied Energistics 2 灰紫终端）主题适配
   ═══════════════════════════════════════════════════════════ */
html[data-ui-theme="ae"] .gt3d-fab {
  border-radius: 0;
  background: #b8bccd;
  color: #252c40;
  border: 1px solid #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f, 0 6px 18px rgba(0,0,0,0.35);
}
html[data-ui-theme="ae"] .gt3d-fab:hover { background: #c5c9da; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-fab b { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-fab.boost-on { background: #bbcbd6; border-color: #007d97; color: #07566b; }
html[data-ui-theme="ae"] .gt3d-fab kbd { color: #444d65; border-color: #74788f; border-radius: 0; background: #cfd3e2; }

html[data-ui-theme="ae"] .gt3d-shell {
  background: #1e202a;
  color: #2c3142;
}
html[data-ui-theme="ae"] .gt3d-top,
html[data-ui-theme="ae"] .gt3d-bottom {
  background: #b8bccd;
  border-color: #72768b;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95;
}
html[data-ui-theme="ae"] .gt3d-brand { color: #20263a; text-shadow: 0 1px #ffffff66; }
html[data-ui-theme="ae"] .gt3d-brand span { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-ver-btn { border-radius: 0; background: #9fa5bc; color: #1c2438; border-color: #61677e; box-shadow: inset 1px 1px #eceef8, inset -1px -1px #74788f; }
html[data-ui-theme="ae"] .gt3d-ver-btn:hover { background: #bbcbd6; border-color: #007d97; color: #054e5f; }
html[data-ui-theme="ae"] .gt3d-cl-dialog { border-radius: 0; background: #c6c8d3; color: #252c40; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 16px 36px rgba(0,0,0,0.5); }
html[data-ui-theme="ae"] .gt3d-cl-head { background: #aeb3c6; border-bottom-color: #777c94; }
html[data-ui-theme="ae"] .gt3d-cl-head strong { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-cl-entry { border-radius: 0; background: #b7bdce; border-color: #7d839b; }
html[data-ui-theme="ae"] .gt3d-cl-entry.current { border-color: #007d97; background: #c0ced8; }
html[data-ui-theme="ae"] .gt3d-cl-ver { color: #055b6e; }
html[data-ui-theme="ae"] .gt3d-cl-cur { border-radius: 0; background: #007d97; border-color: #007d97; color: #fff; }
html[data-ui-theme="ae"] .gt3d-cl-date { color: #4a526a; }
html[data-ui-theme="ae"] .gt3d-cl-list { color: #22293d; }
html[data-ui-theme="ae"] .gt3d-stat {
  background: #a4a9be;
  color: #363d52;
  border-color: #6d7389;
  border-radius: 0;
  box-shadow: inset 1px 1px #7a7e95, inset -1px -1px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-stat b { color: #162033; }
html[data-ui-theme="ae"] .gt3d-right {
  background: #c6c8d3;
  border-left: 2px solid #70758b;
  color: #2c3142;
}
html[data-ui-theme="ae"] .gt3d-stage { background: #1e202a; }
html[data-ui-theme="ae"] .gt3d-btn {
  border-radius: 0;
  background: #9fa5bc;
  color: #22293d;
  border-color: #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f;
  text-shadow: 0 1px #ffffff55;
}
html[data-ui-theme="ae"] .gt3d-btn:hover { background: #b5bbcf; border-color: #467b94; }
html[data-ui-theme="ae"] .gt3d-btn.active,
html[data-ui-theme="ae"] .gt3d-btn.ov-active {
  background: #bbcbd6;
  border-color: #007d97;
  color: #064d60;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5, inset 0 0 0 2px #25a3bd;
}
html[data-ui-theme="ae"] .gt3d-btn.danger { background: #c29ca4; border-color: #8c4c57; color: #52131d; }
html[data-ui-theme="ae"] .gt3d-btn.danger:hover { background: #cfadb4; }
html[data-ui-theme="ae"] .gt3d-shell kbd { color: #404860; border-color: #70758b; border-radius: 0; background: #cfd3e2; }
html[data-ui-theme="ae"] .gt3d-sec { border-top-color: #8f94aa; }
html[data-ui-theme="ae"] .gt3d-sec h4,
html[data-ui-theme="ae"] .gt3d-title,
html[data-ui-theme="ae"] .gt3d-sub,
html[data-ui-theme="ae"] .gt3d-hint { color: #4d536a; }
html[data-ui-theme="ae"] .gt3d-row span:last-child { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-wire,
html[data-ui-theme="ae"] .gt3d-item {
  border-radius: 0;
  background: #b7bdce;
  border-color: #7d839b;
  color: #252c40;
}
html[data-ui-theme="ae"] .gt3d-wire:hover,
html[data-ui-theme="ae"] .gt3d-item:hover { background: #c5cbe0; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-item .cnt { color: #444c64; }
html[data-ui-theme="ae"] .gt3d-btn.qstack { border-color: #05677c; color: #054e5f; background: #a8c4cf; }
html[data-ui-theme="ae"] .gt3d-search,
html[data-ui-theme="ae"] .gt3d-num-input,
html[data-ui-theme="ae"] .gt3d-rename-bar input {
  border-radius: 0;
  background: #9299b0;
  color: #1c2235;
  border-color: #62697f;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-search::placeholder,
html[data-ui-theme="ae"] .gt3d-rename-bar input::placeholder { color: #404860; }
html[data-ui-theme="ae"] .gt3d-search-badge { color: #05677c; font-weight: 700; }
html[data-ui-theme="ae"] .gt3d-map-card,
html[data-ui-theme="ae"] .gt3d-bag,
html[data-ui-theme="ae"] .gt3d-win,
html[data-ui-theme="ae"] .gt3d-diag,
html[data-ui-theme="ae"] .gt3d-build,
html[data-ui-theme="ae"] .gt3d-search-drop {
  border-radius: 0;
  background: #c6c8d3;
  color: #2c3142;
  border: 2px solid #63677c;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 12px 28px rgba(0,0,0,0.45);
}
html[data-ui-theme="ae"] .gt3d-win.focused { border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-map-head,
html[data-ui-theme="ae"] .gt3d-bag-head,
html[data-ui-theme="ae"] .gt3d-win-head,
html[data-ui-theme="ae"] .gt3d-diag-head,
html[data-ui-theme="ae"] .gt3d-diag-tabs {
  background: #aeb3c6;
  border-bottom-color: #777c94;
  color: #20263a;
}
html[data-ui-theme="ae"] .gt3d-bag-head strong,
html[data-ui-theme="ae"] .gt3d-diag-head strong,
html[data-ui-theme="ae"] .gt3d-win-title { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-cell-grid { background: #cdd0dd; border: 1px solid #f2f3fa; box-shadow: inset 1px 1px #858aa0; }
html[data-ui-theme="ae"] .gt3d-cell {
  border-radius: 0;
  background: #a8acbf;
  border-color: #dce0ee;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-cell.filled { background: #9ea3b8; border-color: #d4d8e8; }
html[data-ui-theme="ae"] .gt3d-cell.filled:hover { background: #bec5d8; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-cell.search-hit { background: #b8d3df !important; border-color: #008ca7 !important; box-shadow: inset 0 0 0 2px #008ca7; }
html[data-ui-theme="ae"] .gt3d-meter { border-radius: 0; background: #8f95ac; border-color: #63687e; }
html[data-ui-theme="ae"] .gt3d-fluid-row { border-radius: 0; background: #555e77; border-color: #6c7792; }
html[data-ui-theme="ae"] .gt3d-badge { border-radius: 0; background: rgba(184,188,205,0.92); color: #20263a; border-color: #62687e; }
html[data-ui-theme="ae"] .gt3d-toast { border-radius: 0; background: #c6c8d3; color: #20263a; border-color: #63677c; border-left-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-tip,
html[data-ui-theme="ae"] .gt3d-drag-ghost {
  border-radius: 0;
  background: rgba(51, 57, 75, 0.96);
  border: 2px solid #25a4bc;
  color: #f4f6fc;
}
html[data-ui-theme="ae"] .gt3d-ports { --port-in: #005963; --port-out: #773b11; --port-box: #764206; --port-drop: #115e98; }
html[data-ui-theme="ae"] .gt3d-port-chip { border-radius: 0; background: #dce1ef; color: #20263a; border-color: #6c7288; }
html[data-ui-theme="ae"] .gt3d-port-chip:hover { background: #eefaff; border-color: #087f96; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-diag-badge { background: #087f96; color: #fff; border-radius: 0; }
html[data-ui-theme="ae"] .gt3d-recipe-box { border-radius: 0; background: #b7bdce; border-color: #7d839b; box-shadow: inset 1px 1px #7a7e95; }
html[data-ui-theme="ae"] .gt3d-recipe-meta { color: #3d445c; }
html[data-ui-theme="ae"] .gt3d-recipe-pill { border-radius: 0; background: #a7adc2; border-color: #6c7288; color: #194d5e; }
html[data-ui-theme="ae"] .gt3d-recipe-arrow { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-ritem { border-radius: 0; background: #a8acbf; border-color: #dce0ee; box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5; }
html[data-ui-theme="ae"] .gt3d-ritem:hover { background: #c1c7da; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-zone-tag { border-radius: 0; background: rgba(198, 200, 211, 0.94); color: #1c2235; border-width: 2px; box-shadow: inset 1px 1px #eceef8, 0 3px 8px rgba(0,0,0,0.35); }
html[data-ui-theme="ae"] .gt3d-zone-tag.selected { background: var(--zc, #087f96); color: #ffffff; }
html[data-ui-theme="ae"] .gt3d-marquee polygon { stroke: #008ca7; fill: rgba(37, 163, 189, 0.22); }
html[data-ui-theme="ae"] .gt3d-group-form { border-radius: 0; background: #b7bdce; border-color: #7d839b; }
html[data-ui-theme="ae"] .gt3d-group-form input[type="text"] { border-radius: 0; background: #9299b0; color: #1c2235; border-color: #62697f; }
html[data-ui-theme="ae"] .gt3d-group-chip { border-radius: 0; background: #b7bdce; color: #1c2235; }

/* ═══════════════════════════════════════════════════════════
   终末地（Endfield 黑白工业 + 明黄信号色）主题适配
   ═══════════════════════════════════════════════════════════ */
html[data-ui-theme="endfield"] .gt3d-fab {
  border-radius: 0;
  background: #161616;
  color: #ededed;
  border: 1px solid #353535;
  box-shadow: 0 6px 18px rgba(0,0,0,0.28);
}
html[data-ui-theme="endfield"] .gt3d-fab:hover { border-color: #fffa00; background: #222; }
html[data-ui-theme="endfield"] .gt3d-fab b { color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-fab.boost-on { background: #fffa00; color: #161616; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-fab.boost-on b { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-fab kbd { border-radius: 0; border-color: #555; color: #c8c8c0; }

html[data-ui-theme="endfield"] .gt3d-shell {
  background: #eaeae6;
  color: #161616;
  font-variant-numeric: tabular-nums;
}
html[data-ui-theme="endfield"] .gt3d-top {
  background: #161616;
  color: #ededed;
  border-bottom: 3px solid #fffa00;
}
html[data-ui-theme="endfield"] .gt3d-brand { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-brand span { color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-ver-btn { border-radius: 0; background: #262626; color: #fffa00; border-color: #464642; }
html[data-ui-theme="endfield"] .gt3d-ver-btn:hover { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-dialog { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-cl-head { background: #161616; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-cl-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-cl-entry { border-radius: 0; background: #f4f4f0; border-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-cl-entry.current { border-color: #161616; background: #fffde6; }
html[data-ui-theme="endfield"] .gt3d-cl-ver { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-cl-cur { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-date { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-cl-list { color: #222220; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-stat {
  border-radius: 0;
  background: #242424;
  color: #bdbdb6;
  border-color: #3f3f3c;
}
html[data-ui-theme="endfield"] .gt3d-top .gt3d-stat b { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn {
  border-radius: 0;
  background: #262626;
  color: #ededed;
  border-color: #464642;
}
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn:hover { background: #363632; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; font-weight: 700; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn.danger { background: #3a1917; border-color: #b3261e; color: #ffd4d0; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search { border-radius: 0; background: #222; color: #fff; border-color: #484844; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search:focus { border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search-badge { color: #fffa00; }

html[data-ui-theme="endfield"] .gt3d-bottom {
  background: #ffffff;
  border-top: 2px solid #161616;
}
html[data-ui-theme="endfield"] .gt3d-sep { background: #d4d4ce; }
html[data-ui-theme="endfield"] .gt3d-right {
  background: #ffffff;
  border-left: 2px solid #161616;
  color: #161616;
}
html[data-ui-theme="endfield"] .gt3d-stage { background: #eaeae6; }
html[data-ui-theme="endfield"] .gt3d-btn {
  border-radius: 0;
  background: #f0f0ec;
  color: #161616;
  border-color: #bdbdb7;
}
html[data-ui-theme="endfield"] .gt3d-btn:hover { background: #e3e3dd; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-btn.active,
html[data-ui-theme="endfield"] .gt3d-btn.ov-active {
  background: #161616;
  color: #fffa00;
  border-color: #161616;
  font-weight: 600;
}
html[data-ui-theme="endfield"] .gt3d-btn.danger { background: #fff0ef; border-color: #b3261e; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-btn.danger:hover { background: #b3261e; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-shell kbd { border-radius: 0; border-color: #9e9e96; color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-top kbd { border-color: #555; color: #bdbdb6; }
html[data-ui-theme="endfield"] .gt3d-sec { border-top-color: #d9d9d4; }
html[data-ui-theme="endfield"] .gt3d-sec h4,
html[data-ui-theme="endfield"] .gt3d-title,
html[data-ui-theme="endfield"] .gt3d-sub,
html[data-ui-theme="endfield"] .gt3d-hint { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-row span:last-child { color: #161616; font-weight: 500; }
html[data-ui-theme="endfield"] .gt3d-wire,
html[data-ui-theme="endfield"] .gt3d-item {
  border-radius: 0;
  background: #f4f4f0;
  border-color: #d6d6d0;
  border-left-color: #161616;
  color: #161616;
}
html[data-ui-theme="endfield"] .gt3d-wire:hover,
html[data-ui-theme="endfield"] .gt3d-item:hover { background: #eaeae4; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-item.warn { border-left-color: #d49200; }
html[data-ui-theme="endfield"] .gt3d-item.err { border-left-color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-item .cnt { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-btn.qstack { border-color: #fffa00; color: #fffa00; background: #262622; }
html[data-ui-theme="endfield"] .gt3d-search,
html[data-ui-theme="endfield"] .gt3d-num-input,
html[data-ui-theme="endfield"] .gt3d-rename-bar input {
  border-radius: 0;
  background: #ffffff;
  color: #161616;
  border-color: #9e9e98;
}
html[data-ui-theme="endfield"] .gt3d-search:focus,
html[data-ui-theme="endfield"] .gt3d-rename-bar input:focus { border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-search-badge { color: #161616; background: #fffa00; padding: 1px 4px; }

html[data-ui-theme="endfield"] .gt3d-map-card,
html[data-ui-theme="endfield"] .gt3d-bag,
html[data-ui-theme="endfield"] .gt3d-win,
html[data-ui-theme="endfield"] .gt3d-diag,
html[data-ui-theme="endfield"] .gt3d-build,
html[data-ui-theme="endfield"] .gt3d-search-drop {
  border-radius: 0;
  background: rgba(255, 255, 255, 0.96);
  color: #161616;
  border: 2px solid #161616;
  box-shadow: 4px 4px 0 rgba(22, 22, 22, 0.16);
}
html[data-ui-theme="endfield"] .gt3d-win.focused { border-color: #161616; box-shadow: 5px 5px 0 rgba(22, 22, 22, 0.28), 0 0 0 2px #fffa00; }
html[data-ui-theme="endfield"] .gt3d-map-head,
html[data-ui-theme="endfield"] .gt3d-bag-head,
html[data-ui-theme="endfield"] .gt3d-win-head,
html[data-ui-theme="endfield"] .gt3d-diag-head {
  background: #161616;
  color: #ededed;
  border-bottom: 2px solid #fffa00;
}
html[data-ui-theme="endfield"] .gt3d-map-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-bag-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-win-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-diag-head .gt3d-btn {
  background: #2b2b2b;
  color: #ededed;
  border-color: #555;
}
html[data-ui-theme="endfield"] .gt3d-win-head .gt3d-sub,
html[data-ui-theme="endfield"] .gt3d-bag-head .gt3d-sub { color: #b8b8b0; }
html[data-ui-theme="endfield"] .gt3d-bag-head strong,
html[data-ui-theme="endfield"] .gt3d-diag-head strong,
html[data-ui-theme="endfield"] .gt3d-win-title { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-diag-tabs { background: #f0f0ec; border-bottom-color: #d6d6d0; }
html[data-ui-theme="endfield"] .gt3d-minimap { border-radius: 0; border-color: #161616; background: #f4f4f0; }

html[data-ui-theme="endfield"] .gt3d-cell {
  border-radius: 0;
  background: #efefeb;
  border-color: #c8c8c0;
}
html[data-ui-theme="endfield"] .gt3d-cell.filled { background: #e3e3dd; border-color: #96968e; }
html[data-ui-theme="endfield"] .gt3d-cell.filled:hover { background: #fffce0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-cell.search-hit { background: #fffa00 !important; border-color: #161616 !important; box-shadow: inset 0 0 0 1px #161616; }
html[data-ui-theme="endfield"] .gt3d-meter { border-radius: 0; background: #e4e4de; border-color: #bdbdb6; }
html[data-ui-theme="endfield"] .gt3d-fluid-row { border-radius: 0; background: #323438; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-badge { border-radius: 0; background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-toast { border-radius: 0; background: #161616; color: #fff; border-color: #161616; border-left-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-tag { border-radius: 0; background: rgba(22, 22, 22, 0.9); border-color: #161616; color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-tag.named { border-color: #fffa00; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-tag .tid { color: #c8c8c0; }
html[data-ui-theme="endfield"] .gt3d-tip,
html[data-ui-theme="endfield"] .gt3d-drag-ghost {
  border-radius: 0;
  background: #161616;
  border: 2px solid #fffa00;
  color: #f4f4f0;
}
html[data-ui-theme="endfield"] .gt3d-ports { --port-in: #006854; --port-out: #934009; --port-box: #8a5000; --port-drop: #0062a5; }
html[data-ui-theme="endfield"] .gt3d-port-chip { border-radius: 0; background: #f0f0ec; color: #161616; border-color: #a8a8a0; }
html[data-ui-theme="endfield"] .gt3d-port-chip:hover { --port-box: #fffa00; --port-drop: #fffa00; background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-diag-badge { background: #fffa00; color: #161616; border-radius: 0; }
html[data-ui-theme="endfield"] .gt3d-recipe-box { border-radius: 0; background: #f4f4f0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-recipe-meta { color: #464642; }
html[data-ui-theme="endfield"] .gt3d-recipe-pill { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-recipe-arrow { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-ritem { border-radius: 0; background: #e6e6e0; border-color: #9e9e96; }
html[data-ui-theme="endfield"] .gt3d-ritem:hover { background: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-zone-tag { border-radius: 0; background: rgba(22, 22, 22, 0.92); color: #ffffff; border-width: 2px; box-shadow: 2px 2px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-zone-tag.selected { background: #fffa00; color: #161616; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-marquee polygon { stroke: #161616; fill: rgba(255, 250, 0, 0.26); }
html[data-ui-theme="endfield"] .gt3d-group-form { border-radius: 0; background: #f4f4f0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-group-form input[type="text"] { border-radius: 0; background: #ffffff; color: #161616; border-color: #9e9e98; }
html[data-ui-theme="endfield"] .gt3d-group-chip { border-radius: 0; background: #161616; color: #ffffff; }

html[data-ui-theme="ae"] .gt3d-bag-trash { border-radius: 0; border-color: #9e4b56; background: #ccb3b8; color: #611520; }
html[data-ui-theme="ae"] .gt3d-bag-trash.drop-over { border-color: #b3261e; background: #d98d96; color: #36070d; }
html[data-ui-theme="ae"] .gt3d-confirm-box { border-radius: 0; background: #c6c8d3; color: #1f263a; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 16px 36px rgba(0,0,0,0.48); }
html[data-ui-theme="ae"] .gt3d-confirm-box h3 { color: #161d30; }
html[data-ui-theme="ae"] .gt3d-confirm-box p { color: #3a4259; }
html[data-ui-theme="endfield"] .gt3d-bag-trash { border-radius: 0; border-color: #b3261e; background: #fff0ef; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-bag-trash.drop-over { background: #b3261e; color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-confirm-box { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-confirm-box h3 { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-confirm-box p { color: #4a4a46; }

/* ── 多人领地区块标牌、队友 3D 实时光标与移动端自适应 ── */
.gt3d-mp-chunk-tag {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(12, 17, 24, 0.88);
  border: 1.5px solid var(--mc, #58b4ff);
  color: #edf4ff;
  font: 600 11px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
}
.gt3d-mp-chunk-tag .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6c788a;
}
.gt3d-mp-chunk-tag .dot.on { background: #4fc98a; box-shadow: 0 0 6px #4fc98a; }
.gt3d-mp-chunk-tag .ck { color: #8fa3bd; font: 500 10px ui-monospace, Consolas, monospace; }
.gt3d-mp-cursor {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: flex-start;
  gap: 3px;
  pointer-events: none;
  transform-origin: 0 0;
  will-change: transform;
  z-index: 6;
}
.gt3d-mp-cursor .ptr-svg {
  width: 17px;
  height: 20px;
  flex: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.65));
}
.gt3d-mp-cursor.viewport {
  align-items: center;
  gap: 5px;
}
.gt3d-mp-cursor .vp-svg {
  width: 22px;
  height: 22px;
  flex: none;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.7));
}
.gt3d-mp-cursor .nm {
  margin-top: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--mc, #ff8f5c);
  color: #0b0e12;
  font: 700 10.5px/1.25 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
}
.gt3d-mp-cursor.viewport .nm {
  margin-top: 0;
  border-radius: 999px;
  background: rgba(12, 18, 26, 0.90);
  color: #edf5ff;
  border: 1.5px solid var(--mc, #ff8f5c);
}
/* 3D 队友选中机器角标（贴在对应机器右上角顶面） */
.gt3d-mp-sel-badges {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  pointer-events: none;
  z-index: 5;
}
.gt3d-mp-sel-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(10, 15, 22, 0.90);
  border: 1.5px solid var(--mc, #ff8f5c);
  color: #f0f6ff;
  font: 700 10px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
}
.gt3d-mp-sel-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mc, #ff8f5c);
  box-shadow: 0 0 5px var(--mc, #ff8f5c);
  display: inline-block;
}
.gt3d-mp-owner-pill {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--mc, #58b4ff);
  color: var(--mc, #58b4ff);
  font: 600 10.5px/1.2 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  flex: none;
}
.gt3d-mp-fence-btn {
  position: absolute;
  left: 0;
  top: 0;
  min-width: 24px !important;
  min-height: 24px !important;
  height: 24px !important;
  padding: 0 6px !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  border: 1.5px solid #e0a13c;
  background: rgba(28, 20, 10, 0.92);
  color: #ffe3a3;
  font: 700 13px/1 system-ui, "Microsoft YaHei", sans-serif;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
  transition: background 0.12s, border-color 0.12s, color 0.12s;
  z-index: 6;
}
.gt3d-mp-fence-btn:hover {
  background: #3d2a12;
  border-color: #ffd06b;
  color: #ffffff;
}
.gt3d-mp-fence-btn.selected {
  background: #1c4a34;
  border-color: #4fc98a;
  color: #d8ffea;
  padding: 0 10px !important;
  font-size: 11px;
  white-space: nowrap;
}
@media (max-width: 820px) {
  .gt3d-shell {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr auto;
    grid-template-areas:
      "top"
      "stage"
      "bottom";
  }
  .gt3d-mob-only { display: inline-flex; align-items: center; justify-content: center; }
  .gt3d-btn kbd { display: none; }
  /* 顶栏：强制单行横向滚动，彻底消灭 4 行堆叠遮挡 */
  .gt3d-top {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    height: 40px;
    min-height: 40px;
    padding: 0 8px;
    gap: 5px;
  }
  .gt3d-top::-webkit-scrollbar, .gt3d-bottom::-webkit-scrollbar { display: none; }
  .gt3d-brand { font-size: 12px; letter-spacing: 0.2px; flex: none; }
  .gt3d-ver-btn, .gt3d-stat, .gt3d-top-search, .gt3d-top .gt3d-spacer, #gt3d-btn-theme, #gt3d-btn-sync { display: none !important; }
  .gt3d-top .gt3d-btn { padding: 4px 8px; font-size: 11.5px; flex: none; height: 28px; min-height: 28px; display: inline-flex; align-items: center; }
  #gt3d-btn-close { margin-left: auto; }
  /* 底栏：强制单行紧凑横滑，仅占 42px */
  .gt3d-bottom {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    height: 42px;
    min-height: 42px;
    padding: 0 8px;
    gap: 6px;
  }
  .gt3d-bottom .gt3d-group { flex: none; flex-wrap: nowrap; }
  .gt3d-bottom .gt3d-spacer { display: none; }
  .gt3d-bottom .gt3d-btn { padding: 4px 8px; font-size: 11.5px; flex: none; height: 28px; min-height: 28px; display: inline-flex; align-items: center; }
  .gt3d-badge, .gt3d-mode-badge { display: none !important; }
  .gt3d-map-card { top: 8px; left: 8px; }
  /* 移动端属性/访客面板：默认隐藏不遮挡画面，仅按需展开并自带顶部「收起 ×」关闭栏 */
  .gt3d-right {
    display: none;
    position: fixed;
    left: 8px;
    right: 8px;
    bottom: 48px;
    width: auto;
    max-height: 46vh;
    border-radius: 10px;
    border: 1px solid #354558;
    border-left: 1px solid #354558;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
    z-index: 25;
    padding-top: 6px;
  }
  .gt3d-right.mob-open { display: flex; flex-direction: column; overflow-y: auto; gap: 6px; padding: 8px 10px 10px; }
  .gt3d-mob-sheet-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
    margin-bottom: 2px;
    border-bottom: 1px solid #243040;
    flex: none;
  }
  .gt3d-mob-pill {
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: #485b74;
    margin-left: calc(50% - 17px);
  }
  .gt3d-stage, .gt3d-gl { touch-action: none !important; }
  /* ── 移动端重新设计的机器 / 箱子底部抽屉窗体（全宽自适应、大触控区、零溢出）── */
  .gt3d-desk-hint { display: none !important; }
  .gt3d-win {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    min-width: 0 !important;
    max-width: none !important;
    max-height: 100dvh !important;
    border-radius: 0 !important;
    border: none !important;
    box-shadow: none !important;
    z-index: 42;
  }
  .gt3d-win-mob-handle {
    display: none !important;
  }
  .gt3d-win-mob-handle > i {
    width: 38px;
    height: 4px;
    border-radius: 999px;
    background: #4e627c;
  }
  .gt3d-win-head {
    padding: max(10px, env(safe-area-inset-top)) 12px 10px;
    gap: 7px;
    cursor: default;
    flex: none;
  }
  .gt3d-win-head img { width: 26px; height: 26px; }
  .gt3d-win-title { font-size: 13.5px; }
  .gt3d-win-head .gt3d-btn {
    height: 30px;
    min-height: 30px;
    padding: 0 9px !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px !important;
  }
  .gt3d-win-body {
    flex: 1;
    min-height: 0;
    padding: 10px 12px max(16px, env(safe-area-inset-bottom));
    gap: 10px;
    -webkit-overflow-scrolling: touch;
  }
  .gt3d-win-acts {
    display: flex !important;
    flex-shrink: 0;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    gap: 6px;
    padding-bottom: 2px;
  }
  .gt3d-win-acts::-webkit-scrollbar { display: none; }
  .gt3d-win-acts .gt3d-btn {
    flex: none;
    height: 34px;
    min-height: 34px;
    padding: 0 11px;
    font-size: 12px;
    border-radius: 7px;
  }
  .gt3d-cell-grid, .gt3d-cell-grid.compact {
    width: 100% !important;
    grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)) !important;
    gap: 5px !important;
    max-height: 48dvh !important;
    padding: 3px !important;
  }
  .gt3d-cell {
    width: 100% !important;
    height: 46px !important;
    border-radius: 6px !important;
    touch-action: manipulation !important;
  }
  .gt3d-cell img { width: 32px; height: 32px; }
  .gt3d-cell .cq { font-size: 10.5px; right: 3px; bottom: 1px; }
  .gt3d-fluid-row { min-height: 34px; font-size: 12.5px; padding: 6px 10px; border-radius: 6px; }
  /* 移动端随身背包、诊断面板同步全屏，顶栏关闭按钮永远固定可见不超屏 */
  .gt3d-bag {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    max-width: none !important;
    max-height: 100dvh !important;
    border-radius: 0 !important;
    border: none !important;
    z-index: 46;
  }
  .gt3d-bag-head { padding: max(10px, env(safe-area-inset-top)) 12px 10px; gap: 6px; cursor: default; flex-wrap: nowrap; overflow-x: auto; flex: none; }
  .gt3d-bag-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px max(16px, env(safe-area-inset-bottom)); }
  .gt3d-diag, .gt3d-build {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    max-width: none !important;
    max-height: 100dvh !important;
    transform: none !important;
    border-radius: 0 !important;
    border: none !important;
    z-index: 48 !important;
  }
  /* 机器搜索：桌面在顶栏，手机改用「搜机器」按钮打开固定浮层。 */
  .gt3d-top-search.gt3d-mobile-open {
    display: flex !important;
    position: fixed;
    top: calc(46px + env(safe-area-inset-top, 0px));
    left: 8px;
    right: 8px;
    width: auto;
    z-index: 55;
    gap: 6px;
    padding: 6px;
    background: rgba(13, 18, 24, 0.98);
    border: 1px solid #3a4b60;
    border-radius: 8px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
  }
  .gt3d-top-search.gt3d-mobile-open .gt3d-search {
    min-height: 38px;
    padding: 7px 10px;
    font-size: 16px;
  }
  .gt3d-top-search.gt3d-mobile-open .gt3d-top-search-close {
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    flex: none;
    min-width: 38px;
    min-height: 38px;
    padding: 0 10px;
    font-size: 18px;
  }
  .gt3d-top-search.gt3d-mobile-open .gt3d-search-drop {
    left: 0;
    right: 0;
    width: auto;
    top: calc(100% + 6px);
    max-height: min(55dvh, 360px);
    z-index: 56;
  }
}
`;
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 2.5;
  const DEFAULT_ZOOM = 0.5;
  const WHEEL_STEP = 1.15;
  const BTN_STEP = 1.25;
  const SHOW_NAMES_KEY = "gtidle3d.showNames.v1";
  const SHOW_IDS_KEY = "gtidle3d.showIds.v1";
  const SHOW_GROUPS_KEY = "gtidle3d.showGroups.v1";
  const GLASS_ROOF_KEY = "gtidle3d.showGlassRoof.v1";
  const OVERHEAD_TRANSLUCENT_KEY = "gtidle3d.overheadTranslucent.v1";
  const MINIMAP_COLLAPSED_KEY = "gtidle3d.minimapCollapsed.v1";
  class GtIdle3DWidget {
    constructor(bridge) {
      this.bridge = bridge;
      registerStructures(bridge.STRUCTURES ?? []);
      this.drawerFaces = new DrawerFaceManager(bridge);
      this.fluidColors = new FluidColorCache(bridge);
      this.showNames = localStorage.getItem(SHOW_NAMES_KEY) !== "0";
      this.showIds = localStorage.getItem(SHOW_IDS_KEY) === "1";
      this.showGroups = localStorage.getItem(SHOW_GROUPS_KEY) !== "0";
      this.showGlassRoof = localStorage.getItem(GLASS_ROOF_KEY) === "1";
      this.overheadTranslucent = localStorage.getItem(OVERHEAD_TRANSLUCENT_KEY) !== "0";
      this.minimapCollapsed = localStorage.getItem(MINIMAP_COLLAPSED_KEY) === "1";
      this.mountStyles();
      this.mountDOM();
      this.bindEvents();
      this.syncLabelButtons();
      this.currentDim = bridge.ui?.dim || "overworld";
      this.getMpAdapter()?.onWidgetReady?.({
        bridge: this.bridge,
        rootEl: this.rootEl,
        fabEl: this.fabEl,
        renderer: () => this.renderer,
        getDim: () => this.currentDim,
        getMode: () => this.mode,
        setMode: (m) => this.setMode(m),
        switchDim: (dim, focusNodeId = null) => this.switchToDimension(dim, focusNodeId),
        rebuild: () => {
          if (this.open) this.rebuildFromLive(false);
        },
        refreshInspector: () => {
          if (this.open) {
            this.syncGroupZones();
            this.refreshInspector(true);
            this.needsRebuild = true;
          }
        },
        toast: (msg, kind = "info") => this.toast(msg, kind),
        flyToWorld: (wx, wy, zoom) => {
          if (!this.renderer) return;
          this.renderer.center = [wx, wy];
          if (zoom !== void 0) this.setZoom(zoom);
          this.renderer.updateCamera();
          this.needsRebuild = true;
        }
      });
    }
    hybridAtlas = null;
    drawerFaces;
    fluidColors;
    nodeMeters = /* @__PURE__ */ new Map();
    /** 管线流量防闪烁保持表：物品管按周期离散脉冲发包，保持最近 ~1.4s 内的真实流量避免一闪一灭 */
    wireFlowHold = /* @__PURE__ */ new Map();
    renderer = null;
    scene = null;
    paths = {};
    routeMetrics = { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 };
    routeMs = 0;
    /** 按维度缓存已求解的 3D 路由结果（key=dim, 校验 topologySig）：按 F9 或切维度秒开，仅拓扑变更时重算 */
    routeCache = /* @__PURE__ */ new Map();
    rootEl;
    stageEl;
    dockEl;
    fabEl;
    canvasEl;
    minimapEl;
    inspectorEl;
    mapCardEl;
    mapToggleEl;
    statPowerEl;
    searchDropEl;
    diagEl;
    diagBtnEl;
    diagBadgeEl;
    diagBodyEl;
    workshop;
    album;
    changelogMaskEl;
    confirmMaskEl;
    verBtnEl;
    badgeEl;
    labelsEl;
    marqueeEl;
    marqueePolyEl;
    toastsEl;
    showNamesBtnEl;
    showIdsBtnEl;
    showGroupsBtnEl;
    glassRoofBtnEl;
    overheadTransBtnEl;
    bagEl;
    bagBtnEl;
    themeBtnEl;
    currentTheme = "classic";
    bagSearchEl;
    bagSearchBadgeEl;
    machineSearchEl;
    machineSearchBadgeEl;
    topSearchEl;
    machineSearchBtnEl;
    mobileSearchOpen = false;
    tipEl;
    dimsEl;
    zoomLabelEl;
    open = false;
    bagOpen = false;
    diagOpen = false;
    changelogOpen = false;
    confirmOpen = false;
    diagTab = "issues";
    minimapCollapsed = false;
    showNames = true;
    showIds = false;
    showGroups = true;
    showGlassRoof = false;
    overheadTranslucent = true;
    lastDiagSig = "";
    lastBagSig = "";
    lastItemQuery = "";
    pointerPos = null;
    /** 从 3D 按 R/U 跳去查配方后设为 true，再次按 F9 返回时保留原镜头与打开的浮窗 */
    preserveViewOnResume = false;
    lastMachineQuery = "";
    itemDrag = null;
    labelEls = /* @__PURE__ */ new Map();
    zoneTagEls = /* @__PURE__ */ new Map();
    mpChunkEls = /* @__PURE__ */ new Map();
    mpCursorEls = /* @__PURE__ */ new Map();
    /** 队友光标在世界坐标系下的平滑插值位置（镜头平移/缩放 0ms 紧贴地面，网络包到达时 60fps 丝滑跟随） */
    mpCursorSmooth = /* @__PURE__ */ new Map();
    mpSelBadgeEls = /* @__PURE__ */ new Map();
    mpFenceBtnEls = /* @__PURE__ */ new Map();
    activePointers = /* @__PURE__ */ new Map();
    pinchState = null;
    /** 移动端右侧检查器抽屉开关状态（窄屏默认收起，选中机器/区块/点击面板按钮时平滑展开，随时可关） */
    mobileSheetOpen = false;
    /** 最近一次交互是否为无悬停指针的触屏/移动设备 */
    isTouchCursorMode = false;
    lastMpCursorSent = 0;
    groupBounds = [];
    lastGroupsSig = "";
    mode = "select";
    wireKind = "item";
    currentDim = "overworld";
    selectedId = null;
    inspection;
    hologram = null;
    holoBar = document.createElement("section");
    assembly;
    /** 多选/编组选中集合（单选时为空或仅含 selectedId，多选时含 ≥2 个节点 ID） */
    selectedIds = /* @__PURE__ */ new Set();
    /** 右侧检查器正在编辑或新建编组时锁定自动重绘，防止输入框失焦 */
    editingGroupId = null;
    creatingGroup = false;
    movingId = null;
    wireSourceId = null;
    /** 同时打开的多个非遮罩可拖拽机器/容器窗体 */
    nodeWindows = /* @__PURE__ */ new Map();
    focusedWinId = null;
    winZTop = 30;
    winDrag = null;
    hoverCell = null;
    ghost = /* @__PURE__ */ new Set();
    needsRebuild = true;
    pathsDirty = true;
    lastBuild = 0;
    lastSync = 0;
    lastTopologySig = "";
    lastInspectorSig = "";
    renamingInspectorId = null;
    raf = 0;
    groundIdle;
    dragging = false;
    moved = false;
    dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
    /** Shift+左键拖拽矩形框选 */
    marquee = null;
    /** 正在按住直接拖拽的单机或整组机器（移动模式下按住机器拖动） */
    dragMove = null;
    getMpAdapter() {
      return window.__GTIDLE_MP_ADAPTER__;
    }
    mountStyles() {
      if (document.getElementById("gt3d-style")) return;
      const style = document.createElement("style");
      style.id = "gt3d-style";
      style.textContent = USERSCRIPT_CSS;
      document.head.appendChild(style);
    }
    mountDOM() {
      document.documentElement.classList.remove("gt3d-boost2d", "gt3d-on-2dboard");
      try {
        localStorage.removeItem("gtidle3d.boost2d.enabled");
      } catch {
      }
      const dock = document.createElement("div");
      dock.className = "gt3d-dock";
      dock.id = "gt3d-dock";
      const fab = document.createElement("button");
      fab.className = "gt3d-fab";
      fab.id = "gt3d-fab";
      fab.type = "button";
      fab.title = "打开 3D 工厂视图（F9）";
      fab.setAttribute("aria-keyshortcuts", "F9");
      fab.innerHTML = "<b>3D</b> 工厂视图 <kbd>F9</kbd>";
      this.fabEl = fab;
      window.addEventListener("click", (e) => {
        const t = e.target;
        if (t?.closest("#gt3d-fab")) {
          e.stopImmediatePropagation();
          e.preventDefault();
          void this.toggle();
        }
      }, { capture: true });
      this.dockEl = dock;
      if (this.getMpAdapter()?.onWidgetReady) {
        dock.append(fab);
        document.body.appendChild(dock);
      } else {
        const app = document.getElementById("app");
        const placeDock = () => {
          const gtos = app?.querySelector(".topbar .gtos-launch");
          fab.classList.toggle("gt3d-fab", !gtos);
          if (gtos) {
            dock.className = "gt3d-actions";
            gtos.before(dock);
          } else {
            dock.className = "gt3d-dock";
            document.body.appendChild(dock);
          }
        };
        fab.textContent = "3D 视图";
        dock.append(fab);
        placeDock();
        if (app) new MutationObserver(placeDock).observe(app, { childList: true });
      }
      const shell = document.createElement("div");
      shell.className = "gt3d-shell";
      shell.id = "gt3d-shell";
      shell.innerHTML = `
      <header class="gt3d-top">
        <div class="gt3d-brand">GT<span>IDLE</span> 3D</div>
        <button type="button" class="gt3d-btn gt3d-mob-only" id="gt3d-btn-machine-search" title="搜索机器 / 命名 / 编组（支持中文与拼音）" aria-label="搜索机器" aria-controls="gt3d-top-search" aria-expanded="false">搜机器</button>
        <button type="button" class="gt3d-ver-btn" id="gt3d-btn-ver" title="查看更新日志（Changelog）">v${PLUGIN_VERSION}</button>
        <div class="gt3d-stat" id="gt3d-stat-power"><b>加载中…</b><span></span></div>
        <div class="gt3d-top-search" id="gt3d-top-search">
          <input type="search" class="gt3d-search" id="gt3d-machine-search" placeholder="搜机器 / 命名 / ID（与2D同步）" aria-label="搜索机器" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
          <span class="gt3d-search-badge" id="gt3d-machine-search-cnt"></span>
          <button type="button" class="gt3d-btn gt3d-top-search-close" id="gt3d-btn-machine-search-close" aria-label="关闭机器搜索">×</button>
          <div class="gt3d-search-drop" id="gt3d-search-drop"></div>
        </div>
        <div class="gt3d-spacer"></div>
        <button type="button" class="gt3d-btn" id="gt3d-btn-build" title="摆放设备或建造多方块">建造 <kbd>G</kbd></button>
        <button type="button" class="gt3d-btn" id="gt3d-btn-guide" title="机器全家福">机器图鉴</button>
        <button class="gt3d-btn" id="gt3d-btn-bag" title="打开/关闭随身背包抽屉（可拖到 3D 机器/箱子投放）">背包 <kbd>B</kbd></button>
        <button class="gt3d-btn" id="gt3d-btn-diag" title="打开工厂诊断面板（异常告警、高扇出枢纽、3D 管网状态）">诊断<span class="gt3d-diag-badge" id="gt3d-diag-badge"></span></button>
        <button class="gt3d-btn" id="gt3d-btn-theme" title="切换界面风格（经典 / AE / 终末地，实时同步原版设置与存档）">风格：经典</button>
        <button class="gt3d-btn" id="gt3d-btn-sync" title="强制重新同步 GTIdle 状态">同步</button>
        <button class="gt3d-btn gt3d-mob-only" id="gt3d-btn-sheet" title="展开或收起底部属性/区块面板">面板</button>
        <button class="gt3d-btn danger" id="gt3d-btn-close">返回 2D <kbd>F9</kbd></button>
      </header>

      <main class="gt3d-stage">
        <canvas class="gt3d-gl" id="gt3d-gl"></canvas>
        <div class="gt3d-labels" id="gt3d-labels"></div>
        <svg class="gt3d-marquee" id="gt3d-marquee" aria-hidden="true"><polygon id="gt3d-marquee-poly" points="" /></svg>
        <div class="gt3d-map-card ${this.minimapCollapsed ? "collapsed" : ""}" id="gt3d-map-card">
          <div class="gt3d-map-head">
            <span>区块小地图</span>
            <button type="button" class="gt3d-btn" id="gt3d-map-toggle" style="padding:1px 6px;font-size:11px">${this.minimapCollapsed ? "展开" : "收起"}</button>
          </div>
          <div class="gt3d-map-body">
            <canvas class="gt3d-minimap" id="gt3d-minimap" width="170" height="170"></canvas>
            <div class="gt3d-hint" style="margin:4px 0 0;font-size:10.5px">双击搬运 · B 背包 · U 夹层</div>
          </div>
        </div>
        <div class="gt3d-badge" id="gt3d-badge">选择模式</div>
        <aside class="gt3d-diag" id="gt3d-diag">
          <div class="gt3d-diag-head">
            <strong>工厂诊断</strong>
            <button type="button" class="gt3d-btn" id="gt3d-diag-close" style="padding:2px 7px;font-size:11px">×</button>
          </div>
          <div class="gt3d-diag-tabs">
            <button type="button" class="gt3d-btn active" data-gt3d-dtab="issues">异常告警</button>
            <button type="button" class="gt3d-btn" data-gt3d-dtab="hubs">高扇出枢纽</button>
            <button type="button" class="gt3d-btn" data-gt3d-dtab="network">3D 管网</button>
          </div>
          <div class="gt3d-diag-body" id="gt3d-diag-body"></div>
        </aside>
        <aside class="gt3d-bag" id="gt3d-bag">
          <div class="gt3d-bag-head" id="gt3d-bag-head">
            <strong>随身背包</strong>
            <span class="gt3d-sub" id="gt3d-bag-usage" style="margin-right:auto">0 / 0</span>
            <button type="button" class="gt3d-bag-trash" id="gt3d-bag-trash" data-gt3d-drop-trash="1" title="将背包、箱子或机器中的物品拖到此处丢弃（需二次确认）">🗑 丢弃</button>
            <button class="gt3d-btn qstack" id="gt3d-bag-qstack" title="将背包里与本维度箱子/抽屉同类的物品自动放回拥有该物品最多的箱子" style="padding:2px 7px;font-size:11px">快速归仓</button>
            <button class="gt3d-btn" id="gt3d-bag-sort" style="padding:2px 7px;font-size:11px">整理</button>
            <button class="gt3d-btn" id="gt3d-bag-close" style="padding:2px 7px;font-size:11px">×</button>
          </div>
          <div class="gt3d-bag-body">
            <div class="gt3d-search-wrap">
              <input type="search" class="gt3d-search" id="gt3d-bag-search" placeholder="搜物品名 / 拼音（与 2D 库存搜索同步，同时高亮 3D 箱子）" aria-label="搜索背包物品" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
              <span class="gt3d-search-badge" id="gt3d-bag-search-cnt"></span>
            </div>
            <div class="gt3d-cell-grid" id="gt3d-bag-grid" data-gt3d-drop-storage="inventory"></div>
            <div class="gt3d-hint" style="margin:0">设备拖到空地摆放 · 左拖整组 · 右拖半组 · Alt/中键拖1个</div>
          </div>
        </aside>
        <div class="gt3d-toasts" id="gt3d-toasts"></div>
        <div class="gt3d-tip" id="gt3d-tip"></div>
        <div class="gt3d-cl-mask" id="gt3d-cl-mask" role="dialog" aria-modal="true" aria-label="更新日志">
          <div class="gt3d-cl-dialog">
            <div class="gt3d-cl-head">
              <strong>GTIdle 3D 更新日志</strong>
              <span class="gt3d-cl-cur">v${PLUGIN_VERSION}</span>
              <a class="gt3d-btn" href="https://github.com/liooil/gtidle-3d" target="_blank" rel="noopener noreferrer" style="margin-left:auto;text-decoration:none;padding:2px 8px;font-size:11px">GitHub</a>
              <button type="button" class="gt3d-btn" id="gt3d-cl-close" style="padding:2px 8px;font-size:11px">×</button>
            </div>
            <div class="gt3d-cl-body" id="gt3d-cl-body"></div>
          </div>
        </div>
        <div class="gt3d-confirm-mask" id="gt3d-confirm-mask" role="dialog" aria-modal="true" aria-label="二次确认"></div>
      </main>

      <aside class="gt3d-right" id="gt3d-inspector">
        <div class="gt3d-hint">点击任意机器查看实时缓冲与连线，或按 4 移动机器、按 3 拉线</div>
      </aside>

      <footer class="gt3d-bottom">
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-mode="select">选择 <kbd>1</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="wire">连线 <kbd>3</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="move">移动 <kbd>4</kbd></button>
          ${this.getMpAdapter() ? '<button class="gt3d-btn" data-gt3d-mode="chunk" title="区块模式：选择、配置、扩张、移除或批量移动区块">区块 <kbd>5</kbd></button>' : ""}
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group" id="gt3d-wire-kinds" style="display:none">
          <button class="gt3d-btn active" data-gt3d-wkind="item">物品管</button>
          <button class="gt3d-btn" data-gt3d-wkind="pipe">流体管</button>
          <button class="gt3d-btn" data-gt3d-wkind="wire">电缆</button>
        </div>
        <div class="gt3d-group" id="gt3d-dims"></div>
        <div class="gt3d-spacer"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-btn-names" title="在 3D 地图上显示已重命名（rename）的机器/存储名称">显示命名</button>
          <button class="gt3d-btn" id="gt3d-btn-ids" title="在 3D 地图上显示每台机器/存储的唯一标识（如 d234、c908）">显示 ID</button>
          <button class="gt3d-btn" id="gt3d-btn-groups" title="在 3D 地板上显示产线编组地坪分区框与标题标牌">显示编组</button>
          <button type="button" class="gt3d-btn" id="gt3d-btn-glass-roof" title="显示或隐藏主世界机器上方的玻璃顶棚">玻璃顶棚</button>
          <button class="gt3d-btn" id="gt3d-btn-overhead-trans" title="常规视图下将架空管廊（z >= 1）以干净半透明显示，避免遮挡下方机器（流体视图和选中高亮时仍实心）">架空半透</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn ov-active" data-gt3d-ov="normal">常规</button>
          <button class="gt3d-btn" data-gt3d-ov="power">电力</button>
          <button class="gt3d-btn" data-gt3d-ov="fluid">流体</button>
          <button class="gt3d-btn" data-gt3d-ov="item">物流</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-zout" title="缩小">−</button>
          <button class="gt3d-btn" id="gt3d-zlabel" title="点击复位默认缩放 (50%)" style="min-width:48px;text-align:center;font-family:ui-monospace,Consolas,monospace">50%</button>
          <button class="gt3d-btn" id="gt3d-zin" title="放大">+</button>
        </div>
      </footer>
    `;
      document.body.appendChild(shell);
      this.rootEl = shell;
      this.stageEl = shell.querySelector(".gt3d-stage");
      this.canvasEl = shell.querySelector("#gt3d-gl");
      this.minimapEl = shell.querySelector("#gt3d-minimap");
      this.inspectorEl = shell.querySelector("#gt3d-inspector");
      this.mapCardEl = shell.querySelector("#gt3d-map-card");
      this.mapToggleEl = shell.querySelector("#gt3d-map-toggle");
      this.statPowerEl = shell.querySelector("#gt3d-stat-power");
      this.searchDropEl = shell.querySelector("#gt3d-search-drop");
      this.diagEl = shell.querySelector("#gt3d-diag");
      this.diagBtnEl = shell.querySelector("#gt3d-btn-diag");
      this.diagBadgeEl = shell.querySelector("#gt3d-diag-badge");
      this.diagBodyEl = shell.querySelector("#gt3d-diag-body");
      this.verBtnEl = shell.querySelector("#gt3d-btn-ver");
      this.changelogMaskEl = shell.querySelector("#gt3d-cl-mask");
      this.confirmMaskEl = shell.querySelector("#gt3d-confirm-mask");
      this.renderChangelogBody(shell.querySelector("#gt3d-cl-body"));
      this.badgeEl = shell.querySelector("#gt3d-badge");
      this.labelsEl = shell.querySelector("#gt3d-labels");
      this.marqueeEl = shell.querySelector("#gt3d-marquee");
      this.marqueePolyEl = shell.querySelector("#gt3d-marquee-poly");
      this.toastsEl = shell.querySelector("#gt3d-toasts");
      this.showNamesBtnEl = shell.querySelector("#gt3d-btn-names");
      this.showIdsBtnEl = shell.querySelector("#gt3d-btn-ids");
      this.showGroupsBtnEl = shell.querySelector("#gt3d-btn-groups");
      this.glassRoofBtnEl = shell.querySelector("#gt3d-btn-glass-roof");
      this.overheadTransBtnEl = shell.querySelector("#gt3d-btn-overhead-trans");
      this.dimsEl = shell.querySelector("#gt3d-dims");
      this.zoomLabelEl = shell.querySelector("#gt3d-zlabel");
      this.bagEl = shell.querySelector("#gt3d-bag");
      this.bagBtnEl = shell.querySelector("#gt3d-btn-bag");
      this.themeBtnEl = shell.querySelector("#gt3d-btn-theme");
      this.bagSearchEl = shell.querySelector("#gt3d-bag-search");
      this.bagSearchBadgeEl = shell.querySelector("#gt3d-bag-search-cnt");
      this.machineSearchEl = shell.querySelector("#gt3d-machine-search");
      this.machineSearchBadgeEl = shell.querySelector("#gt3d-machine-search-cnt");
      this.topSearchEl = shell.querySelector("#gt3d-top-search");
      this.machineSearchBtnEl = shell.querySelector("#gt3d-btn-machine-search");
      this.tipEl = shell.querySelector("#gt3d-tip");
      this.holoBar.className = "gt3d-holo";
      this.holoBar.hidden = true;
      this.holoBar.innerHTML = '<strong></strong><button class="gt3d-btn" type="button" data-cancel>取消</button><button class="gt3d-btn active" type="button" data-place disabled>确认建造</button><output></output><small>点击地面选址 · 拖动平移 · Esc 取消</small>';
      this.holoBar.querySelector("[data-cancel]").addEventListener("click", () => this.clearHologram());
      this.holoBar.querySelector("[data-place]").addEventListener("click", () => this.confirmHologram());
      this.stageEl.append(this.holoBar);
      shell.querySelector("#gt3d-btn-build").addEventListener("click", () => this.clearHologram());
      this.workshop = new Workshop(this.bridge, this.stageEl, shell.querySelector("#gt3d-btn-build"), {
        dim: () => this.currentDim,
        visiting: () => !!this.getMpAdapter()?.getVisitingBanner?.(),
        notify: (msg, kind) => this.toast(this.esc(msg), kind),
        front: (el) => {
          if (window.innerWidth <= 820) {
            this.setMobileSheetOpen(false);
            this.toggleBag(false);
          }
          el.style.zIndex = String(++this.winZTop);
        },
        drag: (el, e) => {
          this.startWindowDrag(el, e);
          el.style.transform = "none";
        },
        changed: (id) => this.afterWorkshopAction(id),
        preview: (id, options) => this.previewStructure(id, options)
      });
      this.album = new MachineAlbum(
        this.bridge,
        shell,
        () => this.renderer,
        (type, instance) => {
          const def = this.machineVisual(type, specForGtIdle(type));
          if (instance && (type === "collector" || def.tileKey === "power_reactor" || type.startsWith("rcTank_"))) {
            const device = !type.startsWith("rcTank_");
            const { id, dim, type: gtType } = instance;
            const data = computeNodeMeterData({
              id,
              gtType,
              spec: specForGtIdle(gtType),
              entityKind: device ? "device" : "container",
              statusText: instance.status ?? "",
              energy: 0,
              items: {},
              lastRecipe: "active" in instance ? instance.active?.recipe ?? null : null,
              fluids: { ..."buffer" in instance ? instance.buffer : {}, ...instance.fluids }
            }, instance, this.bridge, dim);
            if (data.hasFluid) def.liquid = { level: data.fluidRatio, color: this.fluidColors.colorOf(data.overlayFluidId) };
          }
          return def;
        },
        () => this.startLoop()
      );
      shell.querySelector("#gt3d-btn-guide").addEventListener("click", () => {
        this.workshop.close();
        this.clearHologram();
        this.album.toggle();
      });
    }
    bindEvents() {
      this.canvasEl.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        this.cancelGroundWarmup();
        this.renderer?.disposeGroundTextures();
        this.album.close();
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      });
      this.canvasEl.addEventListener("webglcontextrestored", () => {
        const old = this.renderer;
        if (!old || !this.hybridAtlas) return;
        const restored = new Renderer(this.canvasEl, this.hybridAtlas.atlas);
        restored.center = old.center;
        restored.zoom = old.zoom;
        restored.overlay = old.overlay;
        restored.mezzanine = old.mezzanine;
        restored.overheadTranslucent = this.overheadTranslucent;
        restored.showGlassRoof = this.showGlassRoof;
        this.renderer = restored;
        this.drawerFaces.reset();
        if (this.open) {
          this.syncUITheme();
          this.rebuildFromLive(false);
          this.startLoop();
        }
      });
      window.addEventListener("pagehide", () => {
        this.cancelGroundWarmup();
        this.renderer?.disposeGroundTextures();
      });
      this.rootEl.querySelector("#gt3d-btn-close").addEventListener("click", () => this.close());
      this.rootEl.querySelector("#gt3d-btn-sheet")?.addEventListener("click", () => {
        this.setMobileSheetOpen(!this.mobileSheetOpen);
      });
      this.verBtnEl.addEventListener("click", () => this.toggleChangelog());
      this.rootEl.querySelector("#gt3d-cl-close").addEventListener("click", () => this.toggleChangelog(false));
      this.changelogMaskEl.addEventListener("pointerdown", (e) => {
        if (e.target === this.changelogMaskEl) this.toggleChangelog(false);
      });
      this.confirmMaskEl.addEventListener("pointerdown", (e) => {
        if (e.target === this.confirmMaskEl) this.closeConfirmDialog();
      });
      this.bagBtnEl.addEventListener("click", () => this.toggleBag());
      this.themeBtnEl.addEventListener("click", () => this.cycleUITheme());
      this.rootEl.querySelector("#gt3d-bag-close").addEventListener("click", () => this.toggleBag(false));
      this.rootEl.querySelector("#gt3d-bag-qstack").addEventListener("click", () => this.runQuickStack());
      this.rootEl.querySelector("#gt3d-bag-sort").addEventListener("click", () => {
        const r = organizeLiveStorage(this.bridge, this.currentDim, "inventory");
        if (!r.ok) this.toast(r.msg ?? "整理失败", "err");
        else {
          this.syncLiveState();
          this.refreshBagPanel(true);
          this.toast("已整理随身背包", "ok");
        }
      });
      this.bagEl.addEventListener("pointerdown", () => {
        this.bagEl.style.zIndex = String(++this.winZTop);
      });
      this.rootEl.querySelector("#gt3d-bag-head").addEventListener("pointerdown", (e) => {
        const pe = e;
        if (pe.target.tagName === "BUTTON" || pe.button !== 0) return;
        this.startWindowDrag(this.bagEl, pe);
      });
      this.bindSearchField(this.bagSearchEl, (q) => {
        this.bridge.ui.inventoryQuery = q;
        this.lastItemQuery = q;
        this.applySyncedSearches(true);
      });
      this.mapToggleEl.addEventListener("click", () => {
        this.minimapCollapsed = !this.minimapCollapsed;
        this.mapCardEl.classList.toggle("collapsed", this.minimapCollapsed);
        this.mapToggleEl.textContent = this.minimapCollapsed ? "展开" : "收起";
        try {
          localStorage.setItem(MINIMAP_COLLAPSED_KEY, this.minimapCollapsed ? "1" : "0");
        } catch {
        }
      });
      this.diagBtnEl.addEventListener("click", () => this.toggleDiag());
      this.rootEl.querySelector("#gt3d-diag-close").addEventListener("click", () => this.toggleDiag(false));
      this.rootEl.querySelectorAll("[data-gt3d-dtab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.diagTab = btn.dataset.gt3dDtab;
          this.rootEl.querySelectorAll("[data-gt3d-dtab]").forEach((b) => b.classList.toggle("active", b === btn));
          this.lastDiagSig = "";
          this.refreshDiagnostics(true);
        });
      });
      this.bindSearchField(this.machineSearchEl, (q) => {
        this.bridge.ui.factoryQuery = q;
        this.lastMachineQuery = q;
        this.applySyncedSearches(true);
        this.renderSearchDropdown(!!q.trim());
      });
      this.machineSearchEl.addEventListener("focus", () => {
        if (this.machineSearchEl.value.trim()) this.renderSearchDropdown(true);
      });
      this.machineSearchBtnEl.addEventListener("click", () => {
        this.setMobileMachineSearchOpen(!this.mobileSearchOpen, true);
      });
      this.rootEl.querySelector("#gt3d-btn-machine-search-close").addEventListener("click", () => {
        this.setMobileMachineSearchOpen(false);
      });
      this.rootEl.addEventListener("pointerdown", (e) => {
        const target = e.target;
        if (!target?.closest("#gt3d-top-search")) {
          this.searchDropEl.classList.remove("open");
        }
        if (this.mobileSearchOpen && !target?.closest("#gt3d-top-search") && !target?.closest("#gt3d-btn-machine-search")) {
          this.setMobileMachineSearchOpen(false);
        }
      });
      this.bindItemTransferEvents();
      this.showNamesBtnEl.addEventListener("click", () => {
        this.showNames = !this.showNames;
        try {
          localStorage.setItem(SHOW_NAMES_KEY, this.showNames ? "1" : "0");
        } catch {
        }
        this.syncLabelButtons();
        this.updateMapLabels();
      });
      this.showIdsBtnEl.addEventListener("click", () => {
        this.showIds = !this.showIds;
        try {
          localStorage.setItem(SHOW_IDS_KEY, this.showIds ? "1" : "0");
        } catch {
        }
        this.syncLabelButtons();
        this.updateMapLabels();
      });
      this.showGroupsBtnEl.addEventListener("click", () => {
        this.showGroups = !this.showGroups;
        try {
          localStorage.setItem(SHOW_GROUPS_KEY, this.showGroups ? "1" : "0");
        } catch {
        }
        this.syncLabelButtons();
        this.syncGroupZones();
        this.updateMapLabels();
        this.needsRebuild = true;
      });
      this.glassRoofBtnEl.addEventListener("click", () => {
        this.showGlassRoof = !this.showGlassRoof;
        try {
          localStorage.setItem(GLASS_ROOF_KEY, this.showGlassRoof ? "1" : "0");
        } catch {
        }
        if (this.renderer) this.renderer.showGlassRoof = this.showGlassRoof;
        this.syncLabelButtons();
      });
      this.overheadTransBtnEl.addEventListener("click", () => {
        this.overheadTranslucent = !this.overheadTranslucent;
        try {
          localStorage.setItem(OVERHEAD_TRANSLUCENT_KEY, this.overheadTranslucent ? "1" : "0");
        } catch {
        }
        if (this.renderer) this.renderer.overheadTranslucent = this.overheadTranslucent;
        this.syncLabelButtons();
      });
      this.rootEl.querySelector("#gt3d-btn-sync").addEventListener("click", () => {
        this.routeCache.delete(this.currentDim);
        this.rebuildFromLive(false);
        this.toast("已从 GTIdle 实时同步", "ok");
      });
      this.rootEl.querySelectorAll("[data-gt3d-mode]").forEach((btn) => {
        btn.addEventListener("click", () => this.setMode(btn.dataset.gt3dMode));
      });
      this.rootEl.querySelectorAll("[data-gt3d-wkind]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.wireKind = btn.dataset.gt3dWkind;
          this.rootEl.querySelectorAll("[data-gt3d-wkind]").forEach((b) => b.classList.toggle("active", b === btn));
        });
      });
      this.rootEl.querySelectorAll("[data-gt3d-ov]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!this.renderer) return;
          this.renderer.overlay = btn.dataset.gt3dOv;
          this.rootEl.querySelectorAll("[data-gt3d-ov]").forEach((b) => b.classList.toggle("ov-active", b === btn));
          this.needsRebuild = true;
        });
      });
      this.rootEl.querySelector("#gt3d-zin").addEventListener("click", () => this.stepZoom(1));
      this.rootEl.querySelector("#gt3d-zout").addEventListener("click", () => this.stepZoom(-1));
      this.zoomLabelEl.addEventListener("click", () => this.setZoom(DEFAULT_ZOOM));
      this.canvasEl.addEventListener("pointerdown", (e) => this.onDown(e));
      this.canvasEl.addEventListener("dblclick", (e) => this.onDblClick(e));
      this.canvasEl.addEventListener("pointermove", (e) => this.onMove(e));
      window.addEventListener("pointermove", (e) => {
        if (this.dragging && this.open) this.onMove(e);
      });
      window.addEventListener("pointerup", (e) => this.onUp(e));
      window.addEventListener("pointercancel", (e) => this.onUp(e));
      this.canvasEl.addEventListener("contextmenu", (e) => e.preventDefault());
      this.canvasEl.addEventListener("wheel", (e) => {
        if (!this.open || !this.renderer) return;
        e.preventDefault();
        const factor = Math.abs(e.deltaY) < 40 ? Math.pow(1.0025, -e.deltaY) : e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP;
        this.setZoom(this.renderer.zoom * factor, e.clientX, e.clientY);
      }, { passive: false });
      this.minimapEl.addEventListener("pointerdown", (e) => {
        if (!this.renderer || !this.scene) return;
        const rect = this.minimapEl.getBoundingClientRect();
        const { x0, y0, span } = this.mapBounds();
        this.renderer.center = [
          x0 + (e.clientX - rect.left) / rect.width * span,
          y0 + (e.clientY - rect.top) / rect.height * span
        ];
        this.renderer.updateCamera();
        this.needsRebuild = true;
      });
      window.addEventListener("keydown", (e) => {
        if (e.key === "F9") {
          e.preventDefault();
          void this.toggle();
          return;
        }
        if (this.album.isOpen) {
          if (e.key === "Escape") {
            e.preventDefault();
            this.album.close();
          }
          return;
        }
        if (!this.open) return;
        if (document.querySelector("#dialog[open]")) return;
        if (this.hologram && e.key === "Escape") {
          e.preventDefault();
          this.clearHologram();
          return;
        }
        if (e.key === "Escape" && this.workshop.isOpen && !this.confirmOpen) {
          e.preventDefault();
          this.workshop.close();
          return;
        }
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !this.confirmOpen && !this.changelogOpen) {
          if (e.key.toLowerCase() === "g") {
            this.clearHologram();
            this.workshop.toggleBuild();
            return;
          }
          if ((e.key === "Delete" || e.key === "Backspace") && this.selectedId && this.selectedIds.size <= 1 && !this.workshop.isOpen) {
            e.preventDefault();
            this.confirmRemoval(this.selectedId);
            return;
          }
        }
        if (e.key === "1") this.setMode("select");
        else if (e.key === "3") this.setMode("wire");
        else if (e.key === "4") this.setMode("move");
        else if (e.key === "5" && this.getMpAdapter()) this.setMode("chunk");
        else if (e.key === "b" || e.key === "B") this.toggleBag();
        else if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.altKey && !e.metaKey) {
          const id = this.resolveItemAtPointer();
          if (id) {
            e.preventDefault();
            this.openRecipeLookup(id, "makes");
          }
        } else if (e.key === "u" || e.key === "U") {
          const id = !e.ctrlKey && !e.altKey && !e.metaKey ? this.resolveItemAtPointer() : null;
          if (id && this.bridge.selectCatalogItem) {
            e.preventDefault();
            this.openRecipeLookup(id, "uses");
            return;
          }
          if (!this.renderer) return;
          this.renderer.mezzanine = !this.renderer.mezzanine;
          this.needsRebuild = true;
          this.toast(this.renderer.mezzanine ? "夹层透视：开（查看地下 3 层管网）" : "夹层透视：关", "info");
        } else if (e.key === "Escape") {
          if (this.mobileSearchOpen) {
            e.preventDefault();
            this.setMobileMachineSearchOpen(false);
          } else if (this.confirmOpen) {
            this.closeConfirmDialog();
          } else if (this.changelogOpen) {
            this.toggleChangelog(false);
          } else if (this.nodeWindows.size > 0) {
            this.closeTopWindow();
          } else if (this.diagOpen) {
            this.toggleDiag(false);
          } else if (this.movingId || this.dragMove || this.wireSourceId) {
            this.movingId = null;
            this.dragMove = null;
            this.wireSourceId = null;
            if (this.renderer) {
              this.renderer.movePreview = null;
              this.renderer.setCursor(null);
            }
            this.refreshInspector(true);
            this.needsRebuild = true;
          } else if (this.selectedIds.size > 0 || this.selectedId) {
            this.setSelection([]);
          } else {
            this.close();
          }
        }
      });
      window.addEventListener("resize", () => {
        if (this.mobileSearchOpen && window.innerWidth > 820) this.setMobileMachineSearchOpen(false);
        if (this.open && this.renderer) {
          this.renderer.resize();
          this.needsRebuild = true;
        }
      });
    }
    async toggle() {
      if (this.open) {
        this.close();
        return;
      }
      const gate = this.getMpAdapter()?.canOpen3D?.();
      if (gate && !gate.ok) {
        const msg = gate.reason || "请先在画布上部署至少 1 台建筑以解锁 3D 工厂视图与领地";
        this.bridge.notify?.(msg);
        return;
      }
      await this.show();
    }
    detectHostTheme() {
      const raw = this.bridge.Game.state.settings?.uiTheme || document.documentElement.dataset.uiTheme || "classic";
      return raw === "ae" || raw === "endfield" ? raw : "classic";
    }
    syncUITheme() {
      const next = this.detectHostTheme();
      if (document.documentElement.dataset.uiTheme !== next) {
        document.documentElement.dataset.uiTheme = next;
      }
      if (this.stageEl) {
        const env = this.bridge.Game.environment?.(this.currentDim);
        const t = typeof env?.time === "number" ? env.time : 6e3;
        const phase = !env ? "day" : !env.day ? "night" : t < 1200 || t > 10800 ? "sunset" : "day";
        const rawW = env?.weather;
        const weather = rawW === "rain" || rawW === "thunder" || rawW === "snow" ? rawW : "clear";
        const settings = this.bridge.Game.state.settings;
        const fxOff = settings?.weatherEffects === "off";
        const activeWeather = fxOff ? "clear" : weather;
        if (this.stageEl.dataset.skyPhase !== phase) this.stageEl.dataset.skyPhase = phase;
        if (this.stageEl.dataset.skyWeather !== activeWeather) this.stageEl.dataset.skyWeather = activeWeather;
        this.renderer?.setWeather(activeWeather, typeof env?.rainAngle === "number" ? env.rainAngle : 0);
      }
      const labels = { classic: "经典", ae: "AE", endfield: "终末地" };
      text(this.themeBtnEl, `风格：${labels[next]}`);
      if (next !== this.currentTheme) {
        this.currentTheme = next;
        if (this.renderer) {
          this.renderer.setTheme(next);
          this.needsRebuild = true;
        }
      } else if (this.renderer && this.renderer.theme !== next) {
        this.renderer.setTheme(next);
        this.needsRebuild = true;
      }
    }
    cycleUITheme() {
      const order = ["classic", "ae", "endfield"];
      const cur = this.detectHostTheme();
      const next = order[(order.indexOf(cur) + 1) % order.length];
      const st = this.bridge.Game.state;
      this.bridge.attempt(() => {
        st.settings ??= {};
        st.settings.uiTheme = next;
        document.documentElement.dataset.uiTheme = next;
      });
      this.syncUITheme();
      const labels = { classic: "经典深色", ae: "AE 灰紫终端", endfield: "终末地黑白工业风" };
      this.toast(`已切换风格：${labels[next]}（已同步原版设置）`, "ok");
    }
    syncLabelButtons() {
      this.showNamesBtnEl.classList.toggle("ov-active", this.showNames);
      this.showIdsBtnEl.classList.toggle("ov-active", this.showIds);
      this.showGroupsBtnEl.classList.toggle("ov-active", this.showGroups);
      this.glassRoofBtnEl.classList.toggle("ov-active", this.showGlassRoof);
      this.glassRoofBtnEl.setAttribute("aria-pressed", String(this.showGlassRoof));
      this.overheadTransBtnEl.classList.toggle("ov-active", this.overheadTranslucent);
    }
    async show() {
      this.open = true;
      this.rootEl.classList.add("open");
      this.dockEl.style.display = "none";
      if (!this.hybridAtlas) {
        this.hybridAtlas = new HybridAtlasManager(this.bridge);
        await this.hybridAtlas.init();
      }
      if (!this.renderer) {
        this.renderer = new Renderer(this.canvasEl, this.hybridAtlas.atlas);
      }
      this.renderer.overheadTranslucent = this.overheadTranslucent;
      this.renderer.showGlassRoof = this.showGlassRoof;
      this.renderer.resize();
      if (window.innerWidth <= 820) {
        this.minimapCollapsed = true;
        this.mapCardEl.classList.add("collapsed");
        this.mapToggleEl.textContent = "展开";
        this.setMobileSheetOpen(false);
      }
      this.isTouchCursorMode = window.matchMedia?.("(pointer: coarse)")?.matches || "ontouchstart" in window && window.innerWidth <= 960;
      const resume = this.preserveViewOnResume;
      this.preserveViewOnResume = false;
      this.currentDim = this.bridge.ui?.dim || this.currentDim || "overworld";
      this.syncUITheme();
      this.pullQueriesFrom2D();
      this.rebuildFromLive(!resume);
      await this.syncHostTextures();
      this.startLoop();
    }
    close(preserveWindows = false) {
      this.setMobileMachineSearchOpen(false);
      this.cancelGroundWarmup();
      this.album.close();
      if (this.changelogOpen) this.toggleChangelog(false);
      if (this.confirmOpen) this.closeConfirmDialog();
      if (!preserveWindows) this.closeAllNodeWindows();
      this.open = false;
      this.clearHologram();
      this.assembly = void 0;
      if (this.renderer) this.renderer.assembly = null;
      this.workshop.close();
      this.rootEl.classList.remove("open");
      this.dockEl.style.display = "";
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      this.hideItemTooltip();
      try {
        this.bridge.render();
      } catch {
      }
    }
    /**
     * 响应 R（怎么造）/ U（用途）快捷键：暂时收起 3D 但保留镜头与全部已开浮窗，
     * 跳到 GTIdle 原版「制造-配方」页，查完按 F9 即可瞬回原位。
     */
    openRecipeLookup(itemId, mode) {
      if (!this.bridge.selectCatalogItem || !this.bridge.ITEMS[itemId]) return;
      this.preserveViewOnResume = true;
      this.close(true);
      this.bridge.selectCatalogItem(itemId, mode);
      this.bridge.notify?.(`已查看「${this.itemLabel(itemId)}」${mode === "makes" ? "合成配方" : "用途"}（按 F9 返回 3D 原位）`);
    }
    /** 解析当前鼠标指针下方对应的物品/流体/机器 ID（支持背包格、窗体槽、流体条、配方图标及 3D 场景中的机器/抽屉） */
    resolveItemAtPointer() {
      if (!this.pointerPos) return null;
      const { x, y } = this.pointerPos;
      const under = document.elementFromPoint(x, y);
      if (!under) return null;
      const itemEl = under.closest("[data-gt3d-item],[data-gt3d-ritem],[data-recipe-item]");
      if (itemEl) {
        const id = itemEl.dataset.gt3dItem || itemEl.dataset.gt3dRitem || itemEl.dataset.recipeItem;
        if (id && this.bridge.ITEMS[id]) return id;
      }
      const fluidEl = under.closest("[data-gt3d-fluid-id]");
      if (fluidEl) {
        const fid = fluidEl.dataset.gt3dFluidId;
        if (fid && this.bridge.ITEMS[fid]) return fid;
      }
      if (under === this.canvasEl && this.renderer && this.scene) {
        const hit = this.renderer.pickMachine(this.scene.state, x, y, (m) => this.resolveVisual(m));
        if (hit) {
          const nm = this.scene.meta.get(hit.id);
          if (nm) {
            if (/^oak.*Drawer/i.test(nm.gtType)) {
              const topItem = Object.entries(nm.items).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
              if (topItem && this.bridge.ITEMS[topItem]) return topItem;
            }
            if (this.bridge.ITEMS[nm.gtType]) return nm.gtType;
          }
        }
      }
      return null;
    }
    /** 直接以 GTIdle 的 Game.state.positions 为唯一数据源映射 3D 场景 */
    rebuildFromLive(recenter) {
      const raw = this.bridge.Game.state;
      const mp = this.getMpAdapter();
      const visiting = mp?.getVisitingBanner?.() ?? null;
      const scene = buildGtIdleScene(raw, visiting ? visiting.dim : this.currentDim);
      if (visiting) {
        scene.dim = visiting.dim;
        scene.state.nodes = [];
        scene.state.wires = [];
        scene.state.chunks = ["0,0"];
        scene.meta.clear();
      } else {
        this.currentDim = scene.dim;
      }
      const effectiveDim = visiting ? visiting.dim : this.currentDim;
      const biome = resolveDimBiome(effectiveDim);
      this.stageEl.dataset.dimBiome = biome;
      this.glassRoofBtnEl.style.display = biome === "overworld" ? "" : "none";
      this.renderer?.setDimension(effectiveDim);
      if (mp) {
        const off = visiting ? { gx: 0, gy: 0 } : mp.getLocalOffset?.(effectiveDim);
        if (off && (off.gx !== 0 || off.gy !== 0)) {
          for (const n of scene.state.nodes) {
            n.x += off.gx;
            n.y += off.gy;
          }
          const cSet = /* @__PURE__ */ new Set();
          for (const n of scene.state.nodes) {
            const sp = scene.meta.get(n.id)?.spec ?? { w: 1, d: 1 };
            const addC = (x, y) => cSet.add(`${Math.floor(x / 16)},${Math.floor(y / 16)}`);
            addC(n.x, n.y);
            addC(n.x + sp.w - 1, n.y + sp.d - 1);
          }
          cSet.add(`${Math.floor(off.gx / 16)},${Math.floor(off.gy / 16)}`);
          scene.state.chunks = [...cSet].sort();
        }
        mp.augmentScene(scene, effectiveDim);
      }
      this.scene = scene;
      this.pathsDirty = true;
      this.lastTopologySig = this.topologySignature();
      this.computeRoutes();
      this.syncWireFlows(performance.now());
      this.refreshNodeMeters();
      this.syncGroupZones();
      this.renderDimButtons();
      if (recenter) this.centerOnChunks();
      this.applySyncedSearches(false);
      this.refreshHUD();
      this.refreshInspector(true);
      this.needsRebuild = true;
      void this.syncHostTextures();
    }
    /** 对不在内置 GT5U+MC 三面图集里的未来新机器，从宿主同源按需补图 */
    async syncHostTextures() {
      if (!this.hybridAtlas || !this.scene) return;
      const types = [...new Set(this.scene.state.nodes.map((m) => m.type))];
      const changed = await this.hybridAtlas.ensureUnknownTypes(types);
      if (changed && this.renderer) {
        this.renderer.syncTexture();
        this.needsRebuild = true;
      }
    }
    topologySignature() {
      const raw = this.bridge.Game.state;
      const dim = this.currentDim;
      const positions = raw.positions || {};
      const prefix = `connection:${dim}:`;
      const devPart = raw.devices.filter((d) => d.deployed && d.dim === dim).map((d) => {
        const p = positions[prefix + d.id];
        return p ? `${d.id}@${p.x},${p.y}` : d.id;
      }).join(",");
      const contPart = raw.containers.filter((c) => c.deployed && c.dim === dim).map((c) => {
        const p = positions[prefix + c.id];
        return p ? `${c.id}@${p.x},${p.y}` : c.id;
      }).join(",");
      const edges = raw.edges.map((e) => `${e.id}:${e.from}>${e.to}`).join(",");
      const mpSig = this.getMpAdapter()?.getTopologySig(dim) ?? "";
      return `${dim}|${devPart}|${contPart}|${edges}|${mpSig}`;
    }
    /** 轻量热同步：每 250ms 从活体 Game.state 拉最新状态、进度、缓冲；仅拓扑变动时才重路由 */
    syncLiveState() {
      if (!this.scene) return;
      const sig = this.topologySignature();
      if (sig !== this.lastTopologySig) {
        this.rebuildFromLive(false);
        return;
      }
      const raw = this.bridge.Game.state;
      const devMap = new Map(raw.devices.map((d) => [d.id, d]));
      const contMap = new Map(raw.containers.map((c) => [c.id, c]));
      for (const m of this.scene.state.nodes) {
        const nm = this.scene.meta.get(m.id);
        if (!nm) continue;
        const d = devMap.get(m.id);
        if (d) {
          m.status = machineStatus(d);
          m.progress = typeof d.progress === "number" ? d.progress : 0;
          nm.customLabel = typeof d.label === "string" ? d.label.trim() : "";
          nm.statusText = d.paused ? "已暂停" : d.status || "运行/待机";
          nm.energy = d.energy ?? 0;
          nm.lastRecipe = d.active?.recipe ?? d.lastRecipe ?? null;
          nm.items = {};
          for (const [k, v] of Object.entries(d.itemBuffer?.in ?? {})) if (v > 0) nm.items[k] = v;
          for (const [k, v] of Object.entries(d.itemBuffer?.out ?? {})) if (v > 0) nm.items[k] = (nm.items[k] ?? 0) + v;
          nm.fluids = {};
          for (const [k, v] of Object.entries(d.buffer ?? {})) if (v > 0) nm.fluids[k] = v;
          for (const [k, v] of Object.entries(d.fluids ?? {})) if (v > 0) nm.fluids[k] = v;
        } else {
          const c = contMap.get(m.id);
          if (c) {
            nm.customLabel = typeof c.label === "string" ? c.label.trim() : "";
            nm.statusText = c.status || "储物";
            nm.items = {};
            for (const [k, v] of Object.entries(c.inventory ?? {})) if (v > 0) nm.items[k] = v;
            nm.fluids = {};
            for (const [k, v] of Object.entries(c.fluids ?? {})) if (v > 0) nm.fluids[k] = v;
          }
        }
      }
      this.syncUITheme();
      this.syncWireFlows(performance.now());
      this.refreshNodeMeters();
      const gSig = getLiveBoardGroups(this.bridge, this.currentDim).map((g) => `${g.id}:${g.name}:${g.color}:${g.members.join(",")}`).join("|");
      if (gSig !== this.lastGroupsSig) {
        this.lastGroupsSig = gSig;
        this.syncGroupZones();
        this.needsRebuild = true;
      }
      this.pullQueriesFrom2D();
      this.refreshHUD();
      this.refreshInspector(false);
      this.refreshAllNodeWindows(false);
      if (this.bagOpen) this.refreshBagPanel(false);
    }
    /** 从 GTIdle 活体边同步真实传输流量、实际流向与流体代表色（带短暂防闪烁保持） */
    syncWireFlows(nowMs) {
      if (!this.scene) return;
      const rawEdges = new Map(this.bridge.Game.state.edges.map((e) => [e.id, e]));
      const HOLD_MS = 1400;
      let activeChanged = false;
      for (const w of this.scene.state.wires) {
        const re = rawEdges.get(w.id);
        const prevActive = (w.flow ?? 0) > 1e-4;
        const prevRev = !!w.reverse;
        const instantFlow = re && typeof re.flow === "number" && Number.isFinite(re.flow) ? re.flow : 0;
        const instantRev = !!(re && (re.reverse || typeof re.signedCurrent === "number" && re.signedCurrent < 0));
        if (instantFlow > 1e-4) {
          w.flow = instantFlow;
          w.reverse = instantRev;
          this.wireFlowHold.set(w.id, { flow: instantFlow, reverse: instantRev, until: nowMs + HOLD_MS });
        } else {
          const held = this.wireFlowHold.get(w.id);
          if (held && held.until > nowMs) {
            w.flow = held.flow;
            w.reverse = held.reverse;
          } else {
            w.flow = 0;
            w.reverse = false;
            this.wireFlowHold.delete(w.id);
          }
        }
        if (w.medium === "fluid" && re?.fluid) {
          const base = this.fluidColors.colorOf(re.fluid);
          w.flowColor = [
            Math.min(1, base[0] * 0.72 + 0.34),
            Math.min(1, base[1] * 0.72 + 0.34),
            Math.min(1, base[2] * 0.72 + 0.34)
          ];
        }
        const nextActive = (w.flow ?? 0) > 1e-4;
        if (nextActive !== prevActive || !!w.reverse !== prevRev) activeChanged = true;
      }
      if (activeChanged) this.needsRebuild = true;
    }
    /** 刷新当前维度全部节点的顶条数据（进度 / 电量 / 储量 / 液位） */
    refreshNodeMeters() {
      if (!this.scene) return;
      const raw = this.bridge.Game.state;
      const devMap = new Map(raw.devices.map((d) => [d.id, d]));
      const contMap = new Map(raw.containers.map((c) => [c.id, c]));
      this.nodeMeters.clear();
      for (const m of this.scene.state.nodes) {
        const nm = this.scene.meta.get(m.id);
        if (!nm) continue;
        const rawEntity = nm.entityKind === "device" ? devMap.get(m.id) : contMap.get(m.id);
        if (nm.gtType === "smeltery") {
          const d = devMap.get(m.id);
          nm.smelteryColor = d?.deployed && d.type === "smeltery" && d.dim === nm.dim ? smelteryTopColor(d.casting) : void 0;
        }
        this.nodeMeters.set(m.id, computeNodeMeterData(nm, rawEntity, this.bridge, this.currentDim));
      }
    }
    machineVisual(type, sp) {
      return {
        w: sp.w,
        d: sp.d,
        h: sp.h,
        tier: sp.tier,
        gauges: sp.gauges,
        tileKey: sp.modelKey ?? this.hybridAtlas?.tileKeyFor(type, sp.tileKey) ?? sp.tileKey,
        textureKey: sp.tileKey,
        multiblock: sp.multiblock,
        coilKey: sp.coilKey
      };
    }
    resolveVisual(m) {
      if (!this.scene) return null;
      const nm = this.scene.meta.get(m.id);
      if (!nm) return null;
      const sp = nm.spec;
      const visual = this.machineVisual(nm.gtType, sp);
      const { tileKey } = visual;
      const overlay = this.renderer?.overlay ?? "normal";
      const meterData = this.nodeMeters.get(m.id);
      const topMeter = resolveTopMeter(
        meterData,
        m.status,
        overlay,
        (fid) => this.fluidColors.colorOf(fid)
      );
      return {
        ...visual,
        smelteryColor: nm.smelteryColor,
        inspection: this.inspection?.id === m.id && this.selectedId === m.id ? this.inspection : void 0,
        emittingSteam: /产汽/.test(nm.statusText),
        residualHeat: /余热/.test(nm.statusText),
        liquid: (nm.gtType === "collector" || tileKey === "power_reactor" || tileKey.startsWith("rcTank_")) && meterData?.hasFluid ? {
          level: meterData.fluidRatio,
          color: this.fluidColors.colorOf(meterData.overlayFluidId)
        } : void 0,
        isPowerNode: Boolean(meterData?.hasEnergy || meterData?.primaryKind === "energy" || sp.category === "generator"),
        isFluidNode: Boolean(meterData?.hasFluid || /tank|boiler|turbine|pump|collector|fluid/i.test(nm.gtType)),
        isChest: Boolean(meterData?.hasItem || sp.category === "container"),
        frontDecalUV: /^oak.*Drawer/i.test(nm.gtType) ? this.drawerFaces.uvFor(m.id) : null,
        topMeter
      };
    }
    computeRoutes() {
      if (!this.scene || !this.pathsDirty) return;
      const sc = this.scene;
      const cached = this.routeCache.get(sc.dim);
      if (cached && cached.sig === this.lastTopologySig) {
        this.paths = cached.paths;
        this.routeMetrics = cached.metrics;
        this.routeMs = 0;
        this.pathsDirty = false;
        return;
      }
      const t0 = performance.now();
      const res = computePaths3D(sc.state, (m) => {
        const sp = sc.meta.get(m.id)?.spec;
        return { w: sp?.w ?? 1, d: sp?.d ?? 1, h: sp?.h ?? 1 };
      });
      this.paths = res.paths;
      this.routeMetrics = res.metrics;
      this.routeMs = +(performance.now() - t0).toFixed(1);
      this.routeCache.set(sc.dim, { sig: this.lastTopologySig, paths: res.paths, metrics: res.metrics, ms: this.routeMs });
      this.pathsDirty = false;
    }
    cancelGroundWarmup() {
      if (this.groundIdle !== void 0) window.cancelIdleCallback(this.groundIdle);
      this.groundIdle = void 0;
    }
    // Only prepare the alternate ground after the first 3D frame. Never wake
    // the 2D page or force a bake on a busy frame with an idle timeout.
    scheduleGroundWarmup() {
      if (!window.requestIdleCallback || !this.renderer || !this.scene) return;
      const renderer = this.renderer;
      const target = renderer.dimBiome === "overworld" ? "garden" : "overworld";
      if (!this.scene.dims.some((d) => resolveDimBiome(d.id) === target)) return;
      this.cancelGroundWarmup();
      let attempts = 12;
      const prepare = (deadline) => {
        this.groundIdle = void 0;
        if (!this.open || document.hidden || this.album.isOpen || renderer !== this.renderer || renderer.dimBiome === target) return;
        if (deadline.timeRemaining() >= 6) renderer.warmGround(target);
        else if (--attempts > 0) this.groundIdle = window.requestIdleCallback(prepare);
      };
      this.groundIdle = window.requestIdleCallback(prepare);
    }
    startLoop() {
      if (this.raf) return;
      let firstFrame = true;
      const tick = (now) => {
        if (!this.open || this.album.isOpen) {
          this.raf = 0;
          return;
        }
        this.raf = requestAnimationFrame(tick);
        if (now - this.lastSync > 250) {
          this.lastSync = now;
          this.syncLiveState();
          this.workshop.refresh(now);
          if (this.hologram) this.refreshHologram();
        }
        if (this.renderer && this.scene) {
          if (this.assembly) {
            const { id, height, start } = this.assembly;
            const layers = assembledLayers(now - start, height);
            if (layers !== this.renderer.assembly?.layers) {
              this.renderer.assembly = layers < height ? { id, layers } : null;
              if (layers >= height) this.assembly = void 0;
              this.needsRebuild = true;
            }
          }
          if (this.fluidColors.dirty) {
            this.fluidColors.dirty = false;
            this.needsRebuild = true;
          }
          if (this.drawerFaces.syncScene(this.scene)) {
            this.renderer.syncDecalTexture(this.drawerFaces.canvas);
            this.drawerFaces.dirty = false;
            this.needsRebuild = true;
          }
          if (this.needsRebuild || now - this.lastBuild > 200) {
            this.computeRoutes();
            this.renderer.selectedId = this.movingId ?? this.wireSourceId ?? this.selectedId;
            this.renderer.selectedIds = new Set(this.selectedIds);
            let ghost = this.ghost;
            if (this.inspection && !this.movingId) {
              const target = this.scene.state.nodes.find((n) => n.id === this.inspection?.id);
              if (target) {
                ghost = new Set(this.ghost);
                const spec = this.scene.meta.get(target.id).spec;
                const blockers = this.renderer.occluders(this.scene.state, target.x + Math.floor(spec.w / 2), target.y + Math.floor(spec.d / 2), (m) => this.resolveVisual(m));
                for (const id of blockers) ghost.add(id);
                ghost.delete(target.id);
              }
            }
            this.renderer.buildScene(this.scene.state, this.paths, ghost, (m) => this.resolveVisual(m));
            this.lastBuild = now;
            this.needsRebuild = false;
          }
          this.renderer.updateFlowPulses(now * 1e-3);
          this.renderer.updateWeather(now * 1e-3);
          this.renderer.render();
          if (firstFrame) {
            firstFrame = false;
            this.scheduleGroundWarmup();
          }
          this.updateMapLabels();
          if (!this.minimapCollapsed) this.drawMinimap();
          if (this.isTouchCursorMode && now - this.lastMpCursorSent > 1800) {
            const mp = this.getMpAdapter();
            if (mp?.onPointerWorld) {
              this.lastMpCursorSent = now;
              mp.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, "viewport");
            }
          }
        }
      };
      this.raf = requestAnimationFrame(tick);
    }
    setMode(m) {
      this.clearHologram();
      this.mode = m;
      if (m !== "move") {
        this.movingId = null;
        this.dragMove = null;
        if (this.renderer) this.renderer.movePreview = null;
      }
      if (m !== "wire") this.wireSourceId = null;
      this.renderer?.setCursor(null);
      this.rootEl.querySelectorAll("[data-gt3d-mode]").forEach((b) => {
        b.classList.toggle("active", b.dataset.gt3dMode === m);
      });
      const wk = this.rootEl.querySelector("#gt3d-wire-kinds");
      wk.style.display = m === "wire" ? "flex" : "none";
      const labels = {
        select: "选择模式（点选/框选机器；拖拽已选中的机器或整组可直接移动）",
        move: "移动模式（按住机器拖拽；已多选/选编组时支持整组同步拖拽 · 右键/Esc 取消）",
        wire: "连线模式（点出口机器 → 点入口机器，调用原版 Game.connect）",
        chunk: "区块模式（点击己方区块单选 / Shift+点击多选；点击栅栏「+」建造新区块；右侧移除或批量移动区块）"
      };
      this.badgeEl.textContent = labels[m];
      if (m === "chunk") {
        this.selectedId = null;
        this.selectedIds.clear();
        if (window.innerWidth <= 820) this.setMobileSheetOpen(true);
      }
      this.getMpAdapter()?.onModeChange?.(m);
      this.syncGroupZones();
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
    /** 控制移动端底部属性抽屉开关（桌面端忽略，始终固定右侧） */
    setMobileSheetOpen(open) {
      this.mobileSheetOpen = open;
      this.inspectorEl?.classList.toggle("mob-open", open);
      this.rootEl?.querySelector("#gt3d-btn-sheet")?.classList.toggle("active", open);
    }
    /** 在移动端抽屉顶部注入统一的「收起 ×」关闭条，确保任何面板内容（含访客参观/机器详情/区块面板）随时可一键关闭 */
    ensureMobileSheetHandle() {
      if (window.innerWidth > 820 || !this.inspectorEl) return;
      if (this.inspectorEl.querySelector(".gt3d-mob-sheet-bar")) return;
      const bar = document.createElement("div");
      bar.className = "gt3d-mob-sheet-bar";
      bar.innerHTML = `<span class="gt3d-mob-pill"></span><button type="button" class="gt3d-btn" id="gt3d-mob-sheet-close" style="padding:2px 9px;font-size:11px">收起 ×</button>`;
      bar.querySelector("#gt3d-mob-sheet-close")?.addEventListener("click", () => this.setMobileSheetOpen(false));
      this.inspectorEl.insertBefore(bar, this.inspectorEl.firstChild);
    }
    /** 统一更新选中集（支持单选 / 多选 / 清空，并同步原版 2D BoardTools.select 与地板分区高亮） */
    setSelection(ids, opts) {
      const valid = new Set(this.scene?.state.nodes.map((n) => n.id) ?? []);
      const clean = [...new Set(ids)].filter((id) => valid.has(id));
      this.selectedIds = new Set(clean);
      this.selectedId = clean.length === 1 ? clean[0] : clean[0] ?? null;
      if (clean.length < 2) {
        this.creatingGroup = false;
        this.editingGroupId = null;
      }
      if (opts?.sync2D !== false) {
        try {
          this.bridge.BoardTools?.select?.(clean);
        } catch {
        }
      }
      const mp = this.getMpAdapter();
      if (mp?.onPointerWorld && this.open && this.renderer) {
        const selNode = this.selectedId ? this.scene?.state.nodes.find((n) => n.id === this.selectedId) : null;
        const kind = this.isTouchCursorMode ? "viewport" : "pointer";
        const wx = kind === "viewport" ? this.renderer.center[0] : selNode ? selNode.x + 0.5 : this.renderer.center[0];
        const wy = kind === "viewport" ? this.renderer.center[1] : selNode ? selNode.y + 0.5 : this.renderer.center[1];
        mp.onPointerWorld(this.scene?.dim || this.currentDim, wx, wy, this.selectedId, kind);
      }
      this.syncGroupZones();
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
    /** 同步当前维度 GTIdle boardGroups 到 3D 地板工业分区框（支持实时跟随整组拖拽虚影） */
    syncGroupZones() {
      if (!this.scene) {
        this.groupBounds = [];
        if (this.renderer) this.renderer.zones = [];
        return;
      }
      const effectiveDim = this.scene.dim;
      const visiting = this.getMpAdapter()?.getVisitingBanner?.() ?? null;
      const groups = visiting ? [] : getLiveBoardGroups(this.bridge, effectiveDim);
      const previewMap = /* @__PURE__ */ new Map();
      const mp = this.renderer?.movePreview;
      if (mp) {
        if (mp.nodes?.length) {
          for (const n of mp.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
        } else {
          previewMap.set(mp.id, { x: mp.x, y: mp.y });
        }
      }
      this.groupBounds = computeGroupBounds3D(this.scene, groups, previewMap.size ? previewMap : void 0);
      if (this.renderer) {
        const selSet = new Set(this.selectedIds);
        if (this.selectedId) selSet.add(this.selectedId);
        const baseZones = this.showGroups ? buildFloorZones(this.groupBounds, selSet) : [];
        const mpZones = this.getMpAdapter()?.getFloorZones?.(effectiveDim) ?? [];
        this.renderer.zones = [...mpZones, ...baseZones];
        this.renderer.chunkOwners = this.getMpAdapter()?.getClaimedChunkOwners?.(effectiveDim) ?? null;
        this.renderer.worldAnchors = this.getMpAdapter()?.getWorldAnchors?.(effectiveDim) ?? [];
      }
    }
    /** 将镜头居中适配到指定编组并选中整组 */
    flyToGroup(groupId) {
      if (!this.scene || !this.renderer) return;
      this.syncGroupZones();
      const gb = this.groupBounds.find((b) => b.group.id === groupId);
      if (!gb) return;
      this.setSelection(gb.memberIds);
      this.renderer.center = [(gb.x0 + gb.x1) * 0.5, (gb.y0 + gb.y1) * 0.5];
      const span = Math.max(gb.x1 - gb.x0, gb.y1 - gb.y0, 4);
      const targetZoom = Math.max(0.35, Math.min(1, 9.5 / span));
      this.setZoom(targetZoom);
      this.renderer.updateCamera();
      this.needsRebuild = true;
    }
    setZoom(nextZoom, anchorX, anchorY) {
      if (!this.renderer) return;
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
      if (Math.abs(clamped - this.renderer.zoom) < 1e-4) return;
      const before = anchorX !== void 0 && anchorY !== void 0 ? this.renderer.pickWorld(anchorX, anchorY) : null;
      this.renderer.zoom = clamped;
      this.renderer.resize();
      this.renderer.updateCamera();
      if (before && anchorX !== void 0 && anchorY !== void 0) {
        const after = this.renderer.pickWorld(anchorX, anchorY);
        if (after) {
          this.renderer.center[0] += before[0] - after[0];
          this.renderer.center[1] += before[1] - after[1];
          this.renderer.updateCamera();
        }
      }
      this.zoomLabelEl.textContent = `${Math.round(clamped * 100)}%`;
      this.needsRebuild = true;
    }
    stepZoom(dir) {
      if (!this.renderer) return;
      const factor = dir > 0 ? BTN_STEP : 1 / BTN_STEP;
      this.setZoom(this.renderer.zoom * factor);
    }
    centerOnChunks() {
      if (!this.renderer || !this.scene) return;
      let sx = 0, sy = 0, n = 0;
      for (const m of this.scene.state.nodes) {
        const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        sx += m.x + sp.w / 2;
        sy += m.y + sp.d / 2;
        n++;
      }
      if (n > 0) this.renderer.center = [sx / n, sy / n];
      this.renderer.zoom = DEFAULT_ZOOM;
      this.zoomLabelEl.textContent = `${Math.round(DEFAULT_ZOOM * 100)}%`;
      this.renderer.resize();
      this.renderer.updateCamera();
    }
    clearMoveState() {
      this.movingId = null;
      this.dragMove = null;
      if (this.renderer) {
        this.renderer.movePreview = null;
        this.renderer.setCursor(null);
      }
      this.syncGroupZones();
    }
    commitMove(id, nx, ny) {
      if (!this.scene) return false;
      const mp = this.getMpAdapter();
      if (mp?.isRemoteNode(id)) {
        if (!mp.canEditRemoteNode?.(id, this.scene.dim) || !mp.editRemoteNode) {
          this.clearMoveState();
          this.toast("你没有该区块的「编辑」权限，无法移动此建筑", "err");
          return false;
        }
        const res2 = mp.editRemoteNode({ nodeId: id, dim: this.scene.dim, op: "move", gx: nx, gy: ny });
        this.clearMoveState();
        if (!res2.ok) {
          this.toast(res2.msg ?? "协同移动失败", "err");
          return false;
        }
        this.toast(res2.msg ?? `已协同移动建筑至 (${nx}, ${ny})`, "ok");
        this.needsRebuild = true;
        return true;
      }
      const off = this.getMpAdapter()?.getLocalOffset?.(this.scene.dim) ?? { gx: 0, gy: 0 };
      const localNx = nx - off.gx;
      const localNy = ny - off.gy;
      const m = this.scene.state.nodes.find((x) => x.id === id);
      if (m && m.x === nx && m.y === ny) {
        this.clearMoveState();
        this.refreshInspector(true);
        this.needsRebuild = true;
        return true;
      }
      const res = liveMoveNode(this.bridge, this.scene.dim, id, localNx, localNy);
      if (!res.ok) {
        this.toast(res.msg ?? "此处不可放置", "err");
        return false;
      }
      this.clearMoveState();
      this.rebuildFromLive(false);
      this.toast(`已移至 (${nx}, ${ny}) 并同步写回 2D (${res.px}, ${res.py}) · 3D 路由 ${this.routeMs}ms`, "ok");
      return true;
    }
    onDown(e) {
      if (!this.renderer || !this.scene) return;
      this.isTouchCursorMode = e.pointerType === "touch";
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        this.pinchState = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
          zoom: this.renderer.zoom,
          midX: (pts[0].x + pts[1].x) * 0.5,
          midY: (pts[0].y + pts[1].y) * 0.5
        };
        this.dragging = false;
        this.dragMove = null;
        this.moved = true;
        return;
      }
      if (e.pointerType === "touch") e.preventDefault();
      try {
        this.canvasEl.setPointerCapture(e.pointerId);
      } catch {
      }
      this.dragging = true;
      this.moved = false;
      this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };
      if (this.hologram) {
        if (e.button === 2) {
          this.clearHologram();
          this.dragging = false;
        }
        return;
      }
      if (e.button === 2) {
        this.clearMoveState();
        this.wireSourceId = null;
        this.marquee = null;
        this.marqueeEl.classList.remove("open");
        this.refreshInspector(true);
        this.needsRebuild = true;
        return;
      }
      if (e.button === 0 && (this.mode === "select" || this.mode === "chunk") && e.shiftKey) {
        const wp = this.renderer.pickWorld(e.clientX, e.clientY) ?? [this.renderer.center[0], this.renderer.center[1]];
        this.marquee = {
          startX: e.clientX,
          startY: e.clientY,
          curX: e.clientX,
          curY: e.clientY,
          startWx: wp[0],
          startWy: wp[1],
          curWx: wp[0],
          curWy: wp[1],
          mode: this.mode,
          additive: true,
          active: false
        };
        return;
      }
      if (e.button === 0 && !this.movingId && (this.mode === "move" || this.mode === "select")) {
        const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, (m) => this.resolveVisual(m));
        const isAlreadySelected = !!hit && (this.selectedId === hit.id || this.selectedIds.has(hit.id));
        const mp = this.getMpAdapter();
        const canEditHit = !!hit && (!mp?.isRemoteNode(hit.id) || !!mp.canEditRemoteNode?.(hit.id, this.scene.dim));
        const canDirectDrag = !!hit && canEditHit && (this.mode === "move" || isAlreadySelected);
        if (canDirectDrag && hit) {
          const cell = this.renderer.pickCell(e.clientX, e.clientY);
          const grabDx = cell ? cell.x - hit.x : 0;
          const grabDy = cell ? cell.y - hit.y : 0;
          const isGroupDrag = this.selectedIds.size >= 2 && this.selectedIds.has(hit.id);
          const groupIds = isGroupDrag ? [...this.selectedIds].filter((gid) => !mp?.isRemoteNode(gid)) : [hit.id];
          const origins = /* @__PURE__ */ new Map();
          for (const gid of groupIds) {
            const gn = this.scene.state.nodes.find((n) => n.id === gid);
            if (gn) origins.set(gid, { x: gn.x, y: gn.y });
          }
          this.dragMove = {
            id: hit.id,
            groupIds,
            origins,
            grabDx,
            grabDy,
            startX: hit.x,
            startY: hit.y,
            curX: hit.x,
            curY: hit.y,
            ok: true,
            active: false
          };
          if (!isGroupDrag) {
            this.setSelection([hit.id]);
          } else {
            this.selectedId = hit.id;
          }
          this.refreshInspector(true);
          this.needsRebuild = true;
        }
      }
    }
    onMove(e) {
      if (!this.renderer || !this.scene) return;
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (this.pinchState && this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const nextZoom = this.pinchState.zoom * (dist / this.pinchState.dist);
        this.setZoom(nextZoom, midX, midY);
        return;
      }
      if (this.dragging && this.marquee && e.buttons & 1) {
        const mq = this.marquee;
        mq.curX = e.clientX;
        mq.curY = e.clientY;
        const wp = this.renderer.pickWorld(e.clientX, e.clientY);
        if (wp) {
          mq.curWx = wp[0];
          mq.curWy = wp[1];
        }
        if (!mq.active && Math.hypot(mq.curX - mq.startX, mq.curY - mq.startY) > 6) {
          mq.active = true;
          this.moved = true;
        }
        if (mq.active) {
          const sr = this.stageEl.getBoundingClientRect();
          let x0 = Math.min(mq.startWx, mq.curWx);
          let x1 = Math.max(mq.startWx, mq.curWx);
          let y0 = Math.min(mq.startWy, mq.curWy);
          let y1 = Math.max(mq.startWy, mq.curWy);
          if (mq.mode === "chunk") {
            x0 = Math.floor(x0 / 16) * 16;
            x1 = (Math.floor(x1 / 16) + 1) * 16;
            y0 = Math.floor(y0 / 16) * 16;
            y1 = (Math.floor(y1 / 16) + 1) * 16;
          }
          const corners = [
            this.renderer.worldToScreen(x0, y0, 0.08),
            this.renderer.worldToScreen(x1, y0, 0.08),
            this.renderer.worldToScreen(x1, y1, 0.08),
            this.renderer.worldToScreen(x0, y1, 0.08)
          ];
          const pts = corners.map((p) => `${(p.x - sr.left).toFixed(1)},${(p.y - sr.top).toFixed(1)}`).join(" ");
          this.marqueePolyEl.setAttribute("points", pts);
          this.marqueeEl.classList.toggle("chunk-mode", mq.mode === "chunk");
          this.marqueeEl.classList.add("open");
        }
        return;
      }
      if (this.dragging && this.dragMove && e.buttons & 1) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (!this.dragMove.active && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
          this.dragMove.active = true;
          this.moved = true;
        }
        if (this.dragMove.active) {
          const cell2 = this.renderer.pickCell(e.clientX, e.clientY);
          if (cell2) {
            const dm = this.dragMove;
            const sp = this.scene.meta.get(dm.id)?.spec ?? { w: 1, d: 1 };
            const nx = cell2.x - dm.grabDx;
            const ny = cell2.y - dm.grabDy;
            if (nx !== dm.curX || ny !== dm.curY || !this.renderer.movePreview) {
              const dgx = nx - dm.startX;
              const dgy = ny - dm.startY;
              const isGroup = dm.groupIds.length >= 2;
              const ok = dgx === 0 && dgy === 0 ? true : isGroup ? this.canMoveGroupBy(dm.groupIds, dm.origins, dgx, dgy) : this.canMoveTo(dm.id, nx, ny, sp.w, sp.d);
              dm.curX = nx;
              dm.curY = ny;
              dm.ok = ok;
              const previewNodes = isGroup ? dm.groupIds.map((gid) => {
                const orig = dm.origins.get(gid);
                return { id: gid, x: orig.x + dgx, y: orig.y + dgy };
              }) : void 0;
              this.renderer.movePreview = { id: dm.id, x: nx, y: ny, ok, nodes: previewNodes };
              this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
              this.syncGroupZones();
              this.needsRebuild = true;
            }
          }
          const mpDrag = this.getMpAdapter();
          const nowD = performance.now();
          if (mpDrag?.onPointerWorld && nowD - this.lastMpCursorSent > 45) {
            const wp = this.renderer.pickWorld(e.clientX, e.clientY);
            if (wp) {
              this.lastMpCursorSent = nowD;
              mpDrag.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, this.isTouchCursorMode ? "viewport" : "pointer");
            }
          }
          return;
        }
      }
      if (this.dragging && !this.dragMove) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.moved = true;
        if (this.moved && (e.pointerType === "touch" || e.buttons & 1 || e.buttons & 4)) {
          if (e.pointerType === "touch") e.preventDefault();
          const [wdx, wdy] = this.renderer.screenDeltaToWorld(dx, dy);
          this.renderer.center = [this.dragStart.cx - wdx, this.dragStart.cy - wdy];
          this.renderer.updateCamera();
          this.renderer.render();
          this.updateMapLabels();
          const mpPan = this.getMpAdapter();
          const now = performance.now();
          if (mpPan?.onPointerWorld && now - this.lastMpCursorSent > 50) {
            if (e.pointerType === "touch") {
              this.lastMpCursorSent = now;
              mpPan.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, "viewport");
            } else {
              const wp = this.renderer.pickWorld(e.clientX, e.clientY);
              if (wp) {
                this.lastMpCursorSent = now;
                mpPan.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, "pointer");
              }
            }
          }
          return;
        }
      }
      if (this.hologram) return;
      const cell = this.renderer.pickCell(e.clientX, e.clientY);
      const mp = this.getMpAdapter();
      if (mp?.onPointerWorld && this.open) {
        if (e.pointerType === "mouse" || e.pointerType === "pen") this.isTouchCursorMode = false;
        const now = performance.now();
        if (now - this.lastMpCursorSent > 45) {
          if (this.isTouchCursorMode) {
            this.lastMpCursorSent = now;
            mp.onPointerWorld(this.scene.dim, this.renderer.center[0], this.renderer.center[1], this.selectedId, "viewport");
          } else {
            const wp = this.renderer.pickWorld(e.clientX, e.clientY);
            if (wp) {
              this.lastMpCursorSent = now;
              mp.onPointerWorld(this.scene.dim, wp[0], wp[1], this.selectedId, "pointer");
            }
          }
        }
      }
      const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
      this.hoverCell = cell;
      if (!cell || !changed) return;
      this.updateCursor();
      if (this.mode !== "select") this.needsRebuild = true;
    }
    onUp(e) {
      this.activePointers.delete(e.pointerId);
      if (this.pinchState) {
        if (this.activePointers.size < 2) {
          this.pinchState = null;
          this.dragging = false;
        }
        return;
      }
      if (e.type === "pointercancel") {
        this.dragging = false;
        this.dragMove = null;
        this.marquee = null;
        this.marqueeEl.classList.remove("open");
        return;
      }
      if (!this.dragging) return;
      this.dragging = false;
      if (this.marquee) {
        const mq = this.marquee;
        this.marquee = null;
        this.marqueeEl.classList.remove("open");
        this.marqueePolyEl.setAttribute("points", "");
        if (mq.active && e.button === 0 && this.open && this.renderer && this.scene) {
          const wxMin = Math.min(mq.startWx, mq.curWx);
          const wxMax = Math.max(mq.startWx, mq.curWx);
          const wyMin = Math.min(mq.startWy, mq.curWy);
          const wyMax = Math.max(mq.startWy, mq.curWy);
          if (mq.mode === "chunk") {
            const mp = this.getMpAdapter();
            const count = mp?.onChunkModeMarquee?.(this.scene.dim, wxMin, wyMin, wxMax, wyMax, true) ?? 0;
            this.syncGroupZones();
            this.refreshInspector(true);
            this.needsRebuild = true;
            if (count > 0) this.toast(`已框选 ${count} 个己方区块`, "info");
            return;
          }
          const hitIds = [];
          for (const m of this.scene.state.nodes) {
            const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
            const mx0 = m.x, mx1 = m.x + sp.w;
            const my0 = m.y, my1 = m.y + sp.d;
            if (mx1 >= wxMin && mx0 <= wxMax && my1 >= wyMin && my0 <= wyMax) hitIds.push(m.id);
          }
          const next = e.shiftKey ? [...this.selectedIds, ...hitIds] : hitIds;
          this.setSelection(next);
          if (hitIds.length) this.toast(`已框选 ${this.selectedIds.size} 台建筑`, "info");
          return;
        }
        if (e.button === 0 && this.open) {
          this.handleClick(e.clientX, e.clientY, true);
        }
        return;
      }
      if (this.dragMove) {
        const dm = this.dragMove;
        this.dragMove = null;
        if (dm.active && e.button === 0 && this.open) {
          if (!dm.ok) {
            this.clearMoveState();
            this.toast("目标位置在 2D 画布上被占用或超出边界，已回弹原位", "err");
            this.needsRebuild = true;
          } else {
            if (dm.groupIds.length >= 2) {
              this.commitGroupMove(dm.groupIds, dm.curX - dm.startX, dm.curY - dm.startY);
            } else {
              this.commitMove(dm.id, dm.curX, dm.curY);
            }
          }
          return;
        }
      }
      if (this.moved || e.button !== 0 || !this.open) return;
      this.handleClick(e.clientX, e.clientY, e.shiftKey);
    }
    canMoveGroupBy(ids, origins, dgx, dgy) {
      if (!this.scene) return false;
      const idSet = new Set(ids);
      for (const id of ids) {
        const orig = origins.get(id);
        if (!orig) return false;
        const sp = this.scene.meta.get(id)?.spec ?? { w: 1, d: 1 };
        const nx = orig.x + dgx;
        const ny = orig.y + dgy;
        for (const o of this.scene.state.nodes) {
          if (idSet.has(o.id)) continue;
          const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
          if (nx < o.x + ov.w && nx + sp.w > o.x && ny < o.y + ov.d && ny + sp.d > o.y) return false;
        }
      }
      return canMoveLiveNodes(this.bridge, this.scene.dim, ids, dgx, dgy).ok;
    }
    commitGroupMove(ids, dgx, dgy) {
      if (!this.scene) return false;
      if (dgx === 0 && dgy === 0) {
        this.clearMoveState();
        this.needsRebuild = true;
        return true;
      }
      const res = liveMoveNodes(this.bridge, this.scene.dim, ids, dgx, dgy);
      if (!res.ok) {
        this.clearMoveState();
        this.toast(res.msg ?? "整组移动失败", "err");
        this.needsRebuild = true;
        return false;
      }
      this.clearMoveState();
      this.rebuildFromLive(false);
      this.toast(`已整组移动 ${ids.length} 台建筑 (${dgx >= 0 ? "+" : ""}${dgx}, ${dgy >= 0 ? "+" : ""}${dgy}) 并同步写回 2D · 3D 路由 ${this.routeMs}ms`, "ok");
      return true;
    }
    canMoveTo(id, x, y, w, d) {
      if (!this.scene) return false;
      const mp = this.getMpAdapter();
      if (mp?.isRemoteNode(id)) {
        if (!mp.canEditRemoteNode?.(id, this.scene.dim)) return false;
        for (const o of this.scene.state.nodes) {
          if (o.id === id) continue;
          const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
          if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
        }
        return true;
      }
      for (const o of this.scene.state.nodes) {
        if (o.id === id) continue;
        const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
        if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
      }
      const off = this.getMpAdapter()?.getLocalOffset?.(this.scene.dim) ?? { gx: 0, gy: 0 };
      return canMoveLiveNode(this.bridge, this.scene.dim, id, x - off.gx, y - off.gy).ok;
    }
    updateCursor() {
      if (!this.renderer || !this.scene || !this.hoverCell) return;
      if (this.mode === "move" && this.movingId) {
        const m = this.scene.state.nodes.find((x) => x.id === this.movingId);
        const sp = m ? this.scene.meta.get(m.id)?.spec : null;
        if (!m || !sp) return;
        const nx = this.hoverCell.x - Math.floor((sp.w - 1) / 2);
        const ny = this.hoverCell.y - Math.floor((sp.d - 1) / 2);
        const ok = nx === m.x && ny === m.y || this.canMoveTo(m.id, nx, ny, sp.w, sp.d);
        this.renderer.movePreview = { id: m.id, x: nx, y: ny, ok };
        this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
      } else if (this.mode === "wire") {
        this.renderer.movePreview = null;
        this.renderer.setCursor({ x: this.hoverCell.x, y: this.hoverCell.y, w: 1, d: 1, ok: true, color: [0.35, 0.72, 0.96] });
      } else {
        this.renderer.movePreview = null;
        this.renderer.setCursor(null);
      }
    }
    handleClick(px, py, shiftKey = false) {
      if (!this.renderer || !this.scene) return;
      if (this.hologram) {
        this.positionHologram(px, py);
        return;
      }
      const hit = this.renderer.pickMachine(this.scene.state, px, py, (m) => this.resolveVisual(m));
      if (this.mode === "move") {
        if (!this.movingId) {
          if (!hit) {
            this.toast("请按住机器直接拖拽，或单击机器后点击空地放下", "info");
            return;
          }
          const mpM = this.getMpAdapter();
          if (mpM?.isRemoteNode(hit.id) && !mpM.canEditRemoteNode?.(hit.id, this.scene.dim)) {
            this.toast("你没有该区块的「编辑」权限（只读）", "err");
            return;
          }
          this.movingId = hit.id;
          this.selectedId = hit.id;
          this.updateCursor();
          this.refreshInspector(true);
          this.needsRebuild = true;
          this.toast("已抓起，移动鼠标预览位置并点击放下（右键/Esc 取消）", "info");
          return;
        }
        const cell = this.renderer.pickCell(px, py);
        if (!cell) return;
        const sp = this.scene.meta.get(this.movingId)?.spec ?? { w: 1, d: 1 };
        const nx = cell.x - Math.floor((sp.w - 1) / 2);
        const ny = cell.y - Math.floor((sp.d - 1) / 2);
        this.commitMove(this.movingId, nx, ny);
        return;
      }
      if (this.mode === "wire") {
        if (!hit) {
          this.toast("请点击机器节点", "err");
          return;
        }
        if (!this.wireSourceId) {
          this.wireSourceId = hit.id;
          this.selectedId = hit.id;
          this.refreshInspector(true);
          this.needsRebuild = true;
          this.toast("已选起点，请再点目标机器", "info");
          return;
        }
        if (hit.id === this.wireSourceId) {
          this.wireSourceId = null;
          this.needsRebuild = true;
          return;
        }
        const mp = this.getMpAdapter();
        const isCross = !!mp && (mp.isRemoteNode(this.wireSourceId) || mp.isRemoteNode(hit.id));
        const fromOwner = mp?.getNodeOwner?.(this.wireSourceId)?.playerId;
        const toOwner = mp?.getNodeOwner?.(hit.id)?.playerId;
        const isSameRemoteEditable = isCross && !!fromOwner && fromOwner === toOwner && !!mp?.canEditRemoteNode?.(this.wireSourceId, this.scene.dim) && !!mp?.canEditRemoteNode?.(hit.id, this.scene.dim) && !!mp?.editRemoteNode;
        const res = isSameRemoteEditable ? mp.editRemoteNode({ nodeId: this.wireSourceId, targetNodeId: hit.id, dim: this.scene.dim, op: "connect", kind: this.wireKind }) : isCross && mp?.connectCrossEdge ? mp.connectCrossEdge(this.wireSourceId, hit.id, this.wireKind, this.currentDim) : liveConnect(this.bridge, this.wireSourceId, hit.id, this.wireKind);
        this.wireSourceId = null;
        if (!res.ok) {
          this.toast(res.msg ?? "连接失败", "err");
        } else {
          this.rebuildFromLive(false);
          this.toast(res.msg ?? (isCross ? "跨区块连线成功！" : "连接成功（已同步至 GTIdle）"), "ok");
        }
        return;
      }
      if (this.mode === "chunk") {
        const wp = this.renderer.pickWorld(px, py);
        if (wp) {
          const mp = this.getMpAdapter();
          const effectiveDim = this.scene.dim;
          const fenceBtns = mp?.getFenceExpandButtons?.(effectiveDim) ?? [];
          let pickedFence = null;
          let bestDist = 1.6;
          for (const fb of fenceBtns) {
            const bx0 = fb.cx * 16;
            const nearX = Math.abs(fb.wx - bx0) < 1 || Math.abs(fb.wx - (bx0 + 16)) < 1;
            const dPerp = nearX ? Math.abs(wp[0] - fb.wx) : Math.abs(wp[1] - fb.wy);
            const dPara = nearX ? Math.abs(wp[1] - fb.wy) : Math.abs(wp[0] - fb.wx);
            if (dPerp <= 1.35 && dPara <= 8 && dPerp < bestDist) {
              bestDist = dPerp;
              pickedFence = { cx: fb.cx, cy: fb.cy };
            }
          }
          if (pickedFence && mp?.onSelectFenceChunk) {
            mp.onSelectFenceChunk(effectiveDim, pickedFence.cx, pickedFence.cy);
          } else {
            const cx = Math.floor(wp[0] / 16);
            const cy = Math.floor(wp[1] / 16);
            mp?.onChunkModeClick?.(effectiveDim, cx, cy, shiftKey);
          }
          this.syncGroupZones();
          this.refreshInspector(true);
          this.needsRebuild = true;
        }
        return;
      }
      if (shiftKey && hit) {
        const next = new Set(this.selectedIds);
        if (this.selectedId && next.size === 0) next.add(this.selectedId);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        this.setSelection([...next]);
        if (window.innerWidth <= 820 && next.size > 0) this.setMobileSheetOpen(true);
        return;
      }
      this.setSelection(hit ? [hit.id] : []);
      if (window.innerWidth <= 820) {
        this.setMobileSheetOpen(!!hit);
      }
      if (!hit) {
        this.syncGroupZones();
        this.refreshInspector(true);
        this.needsRebuild = true;
      }
    }
    onDblClick(e) {
      if (this.hologram) return;
      if (!this.open || !this.renderer || !this.scene) return;
      const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, (m) => this.resolveVisual(m));
      if (!hit) return;
      const nm = this.scene.meta.get(hit.id);
      const mp = this.getMpAdapter();
      if (nm && mp?.onDblClickNode?.(hit.id, nm, this.scene.dim)) {
        return;
      }
      if (nm && !mp?.isRemoteNode(hit.id) && (nm.gtType === "portal" || nm.gtType === "gardenPortal")) {
        const rawDev = this.bridge.Game.state.devices.find((d) => d.id === hit.id);
        const targetDim = nm.gtType === "gardenPortal" ? rawDev?.garden : rawDev?.portal?.peerDim || (this.currentDim === "nether" ? "overworld" : "nether");
        if (targetDim) {
          this.switchToDimension(targetDim, rawDev?.portal?.peer ?? null);
          this.toast(`🌀 已通过传送门抵达 ${targetDim}`, "ok");
          return;
        }
      }
      if (this.getMpAdapter()?.isRemoteNode(hit.id)) {
        this.selectedId = hit.id;
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast("邻居建筑为只读视图；切换到连线模式 [3] 可与你的工厂跨区块互联", "info");
        return;
      }
      this.selectedId = hit.id;
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.openNodeModal(hit.id);
    }
    /** 切换到指定维度（可选聚焦目标节点，自动退出他人花园参观态） */
    switchToDimension(dim, focusNodeId = null) {
      this.clearHologram();
      this.assembly = void 0;
      if (this.renderer) this.renderer.assembly = null;
      this.workshop.close();
      if (this.confirmOpen) this.closeConfirmDialog();
      this.currentDim = dim;
      if (this.bridge.Game.dimensions?.().some((d) => d.id === dim)) {
        this.bridge.ui.dim = dim;
        this.bridge.Game.setDimension?.(dim);
      }
      this.selectedId = null;
      this.selectedIds.clear();
      this.editingGroupId = null;
      this.creatingGroup = false;
      this.movingId = null;
      this.wireSourceId = null;
      this.closeAllNodeWindows();
      this.drawerFaces.reset();
      this.rebuildFromLive(!focusNodeId);
      if (focusNodeId && this.scene && this.renderer) {
        const target = this.scene.state.nodes.find((n) => n.id === focusNodeId);
        if (target) {
          const sp = this.scene.meta.get(target.id)?.spec ?? { w: 1, d: 1 };
          this.selectedId = target.id;
          this.renderer.center = [target.x + sp.w / 2, target.y + sp.d / 2];
          this.renderer.updateCamera();
          this.refreshInspector(true);
          this.needsRebuild = true;
        } else {
          this.centerOnChunks();
        }
      }
    }
    /**
     * 调起 GTIdle 原生 <dialog id="dialog">（位于 top-layer，天然浮在 3D 壳上方！），
     * 用户配完关闭原生弹窗后无缝留在 3D 视图并立刻同步最新状态。
     */
    openNativeDialog(trigger) {
      trigger();
      const dlg = document.getElementById("dialog");
      if (dlg) {
        dlg.addEventListener("close", () => {
          this.rebuildFromLive(false);
          this.refreshAllNodeWindows(true);
        }, { once: true });
      }
    }
    startWindowDrag(el, pe) {
      const sr = this.stageEl.getBoundingClientRect();
      const wr = el.getBoundingClientRect();
      const left = wr.left - sr.left;
      const top = wr.top - sr.top;
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.right = "auto";
      el.style.bottom = "auto";
      this.winDrag = { el, startX: pe.clientX, startY: pe.clientY, left, top };
    }
    focusNodeWindow(nodeId) {
      const w = this.nodeWindows.get(nodeId);
      if (!w) return;
      w.z = ++this.winZTop;
      w.el.style.zIndex = String(w.z);
      this.focusedWinId = nodeId;
      for (const [id, win] of this.nodeWindows) {
        win.el.classList.toggle("focused", id === nodeId);
      }
    }
    /**
     * 打开一个非遮罩、可拖拽的机器/容器悬浮窗体（支持同时打开多个窗体并互相拖拽物品）：
     * - 若已打开该节点窗体则直接置顶聚焦；
     * - 自动帮忙展开 B 键随身背包，无需在每个机器窗体下重复放一份背包！
     */
    openNodeModal(nodeId) {
      const isMobile = window.innerWidth <= 820;
      if (isMobile) {
        this.setMobileSheetOpen(false);
        if (this.bagOpen) this.toggleBag(false);
        for (const oldId of [...this.nodeWindows.keys()]) {
          if (oldId !== nodeId) this.closeNodeWindow(oldId);
        }
      } else {
        if (!this.bagOpen) this.toggleBag(true);
      }
      const existing = this.nodeWindows.get(nodeId);
      if (existing) {
        this.focusNodeWindow(nodeId);
        this.updateNodeWindow(existing, true);
        return;
      }
      const el = document.createElement("section");
      el.className = "gt3d-win";
      el.dataset.gt3dWin = nodeId;
      if (!isMobile) {
        const idx = this.nodeWindows.size;
        const sr = this.stageEl.getBoundingClientRect();
        const baseLeft = Math.min(Math.max(210, Math.round(sr.width * 0.24)), Math.max(20, sr.width - 440));
        const left = Math.min(Math.max(16, baseLeft + idx % 5 * 44), Math.max(16, sr.width - 420));
        const top = Math.min(Math.max(46, 48 + idx % 5 * 34), Math.max(46, sr.height - 260));
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
      }
      const win = { id: nodeId, el, lastItemsSig: "", z: ++this.winZTop };
      el.style.zIndex = String(win.z);
      el.addEventListener("pointerdown", () => this.focusNodeWindow(nodeId));
      this.stageEl.appendChild(el);
      this.nodeWindows.set(nodeId, win);
      this.buildNodeWindowShell(win);
      this.focusNodeWindow(nodeId);
      this.updateNodeWindow(win, true);
    }
    closeNodeWindow(nodeId) {
      const win = this.nodeWindows.get(nodeId);
      if (!win) return;
      win.el.remove();
      this.nodeWindows.delete(nodeId);
      if (this.focusedWinId === nodeId) {
        let topWin = null;
        for (const w of this.nodeWindows.values()) {
          if (!topWin || w.z > topWin.z) topWin = w;
        }
        this.focusedWinId = topWin?.id ?? null;
        if (topWin) topWin.el.classList.add("focused");
      }
    }
    closeTopWindow() {
      let topWin = null;
      for (const w of this.nodeWindows.values()) {
        if (!topWin || w.z > topWin.z) topWin = w;
      }
      if (topWin) this.closeNodeWindow(topWin.id);
    }
    closeAllNodeWindows() {
      for (const w of this.nodeWindows.values()) w.el.remove();
      this.nodeWindows.clear();
      this.focusedWinId = null;
    }
    refreshAllNodeWindows(force) {
      if (!this.nodeWindows.size) return;
      for (const win of [...this.nodeWindows.values()]) {
        this.updateNodeWindow(win, force);
      }
    }
    runQuickStack() {
      const res = quickStackBackpackToWorld(this.bridge, this.currentDim);
      this.syncLiveState();
      this.refreshBagPanel(true);
      this.refreshAllNodeWindows(true);
      this.refreshInspector(true);
      if (!res.ok) {
        this.toast(res.msg, "err");
      } else if (res.movedStacks === 0) {
        this.toast(res.msg, "info");
      } else {
        this.toast(res.msg, "ok");
      }
    }
    commitRename(nodeId, nextLabel) {
      const res = liveRenameNode(this.bridge, nodeId, nextLabel);
      if (!res.ok) {
        this.toast(res.msg ?? "重命名失败", "err");
        return false;
      }
      if (this.scene) {
        const nm = this.scene.meta.get(nodeId);
        if (nm) nm.customLabel = res.label;
      }
      this.renamingInspectorId = null;
      this.syncLiveState();
      this.refreshInspector(true);
      this.refreshAllNodeWindows(true);
      this.updateMapLabels();
      this.toast(res.label ? `已命名为「${res.label}」` : "已恢复默认名称", "ok");
      return true;
    }
    canDropAt(x, y, type) {
      const mp = this.getMpAdapter();
      if (!this.scene || mp?.getVisitingBanner?.()) return false;
      const { w, d } = specForGtIdle(type);
      for (let i = x; i < x + w; i++) for (let j = y; j < y + d; j++) {
        if (mp?.canPlaceCell?.(this.currentDim, i, j) === false) return false;
      }
      return !this.scene.state.nodes.some((n) => {
        const size = this.scene.meta.get(n.id)?.spec;
        return x < n.x + (size?.w ?? 1) && x + w > n.x && y < n.y + (size?.d ?? 1) && y + d > n.y;
      });
    }
    afterWorkshopAction(id, focus = true) {
      this.clearHologram();
      if (id) {
        this.setMode("select");
        this.rebuildFromLive(false);
        if (focus) this.flyToNode(id);
        else this.setSelection([id]);
      } else this.syncLiveState();
      this.refreshBagPanel(true);
      this.refreshAllNodeWindows(true);
      this.refreshInspector(true);
    }
    clearHologram() {
      this.hologram = null;
      this.holoBar.hidden = true;
      this.renderer?.setHologram(null);
    }
    previewStructure(id, options) {
      const s = this.bridge.STRUCTURES?.find((row) => row.id === id);
      if (!s?.out || !this.renderer || !this.scene || this.getMpAdapter()?.getVisitingBanner?.()) return;
      const plan = modelFor({ ...specForGtIdle(s.out), gauges: options?.gauges });
      if (!plan) return;
      this.setMode("select");
      this.setSelection([]);
      this.setMobileSheetOpen(false);
      const [cx, cy] = this.renderer.center;
      const x = Math.round(cx - plan.w / 2), y = Math.round(cy - plan.d / 2);
      const off = this.getMpAdapter()?.getLocalOffset?.(this.currentDim);
      const h = { id, type: s.out, dim: this.currentDim, plan, options, x, y, state: "conflict" };
      search: for (let radius = 0; radius <= 4; radius++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const dy = radius - Math.abs(dx);
          for (const offset of dy ? [-dy, dy] : [0]) {
            const gx = x + dx, gy = y + offset;
            if (!this.canDropAt(gx, gy, h.type)) continue;
            if (!canMoveLiveNode(this.bridge, h.dim, "@new", gx - (off?.gx ?? 0), gy - (off?.gy ?? 0), h.type).ok) continue;
            h.x = gx;
            h.y = gy;
            break search;
          }
        }
      }
      this.hologram = h;
      this.holoBar.hidden = false;
      this.holoBar.querySelector("strong").textContent = (s.name || this.itemLabel(s.out)) + (options ? ` · 仪表玻璃 ×${options.gauges}` : ` · ${plan.w}×${plan.d}×${plan.h}`);
      this.refreshHologram(true);
    }
    positionHologram(px, py) {
      const h = this.hologram, cell = this.renderer?.pickCell(px, py);
      if (!h || !cell) return;
      const x = cell.x - Math.floor(h.plan.w / 2), y = cell.y - Math.floor(h.plan.d / 2);
      if (x === h.x && y === h.y) return;
      h.x = x;
      h.y = y;
      this.refreshHologram(true);
    }
    refreshHologram(moved = false) {
      const h = this.hologram, mp = this.getMpAdapter();
      if (!h || !this.renderer) return;
      const { Game, STRUCTURES } = this.bridge;
      const row = STRUCTURES?.find((s) => s.id === h.id);
      if (!row || row.out !== h.type || this.currentDim !== h.dim || mp?.getVisitingBanner?.()) {
        this.clearHologram();
        return;
      }
      const off = mp?.getLocalOffset?.(h.dim);
      const dest = canMoveLiveNode(this.bridge, h.dim, "@new", h.x - (off?.gx ?? 0), h.y - (off?.gy ?? 0), h.type);
      const reason = !this.canDropAt(h.x, h.y, h.type) ? "占地冲突或不在可建区域" : dest.reason;
      const inactive2 = row.retiredStructure || row.blocked;
      const costs = inactive2 ? {} : Game.structureInputs?.(h.id, h.options) ?? row.input ?? {};
      const sandbox = Game.state.mode === "sandbox";
      const stock = Game.craftQuantityReader?.(h.dim);
      const lack = sandbox ? [] : shortages(costs, (k) => stock?.owned(k) ?? Game.count?.(k, h.dim) ?? 0);
      const ready = !inactive2 && !!Game.buildMax?.(h.id, h.options);
      const state = placementState(!!reason, ready);
      if (moved || h.state !== state) {
        h.state = state;
        this.renderer.setHologram(h);
      }
      const msg = inactive2 ? "旧版或禁用结构 · 仅供查看" : reason || (ready ? "可建造" : lack.length ? "材料不足" : "暂不可建，请检查库存空间");
      const missing = !ready && lack.length ? " · 缺 " + lack.map((s) => this.itemLabel(s.id) + " ×" + s.missing).join("、") : "";
      this.holoBar.dataset.state = state;
      text(this.holoBar.querySelector("output"), `(${h.x}, ${h.y}) ${msg}${missing}`);
      this.holoBar.querySelector("[data-place]").disabled = state !== "ok";
    }
    confirmHologram() {
      if (!this.hologram || !this.open || !this.renderer) return;
      this.syncLiveState();
      this.refreshHologram();
      const h = this.hologram;
      if (!h || h.state !== "ok") return;
      const off = this.getMpAdapter()?.getLocalOffset?.(h.dim);
      const result = liveBuildStructure(this.bridge, h.dim, h.id, { type: h.type, x: h.x - (off?.gx ?? 0), y: h.y - (off?.gy ?? 0) }, h.options);
      if (!result.ok) {
        this.toast(this.esc(result.msg), "err");
        return;
      }
      this.afterWorkshopAction(result.id);
      const actual = this.scene?.state.nodes.find((n) => n.id === result.id);
      if (!result.relocated || actual?.x !== h.x || actual.y !== h.y) {
        this.toast("已建成，原版调整了位置，已定位到实际建筑。请勿重复建造。", "info");
      } else this.toast("建造完成", "ok");
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        this.assembly = { id: result.id, start: performance.now(), height: h.plan.h };
        this.renderer.assembly = { id: result.id, layers: 1 };
        this.needsRebuild = true;
      }
    }
    canRemove(id) {
      const mp = this.getMpAdapter();
      const n = this.bridge.Game.node(id);
      if (mp?.getVisitingBanner?.() || mp?.isRemoteNode(id) || !n?.deployed || n.dim !== this.currentDim) {
        this.toast("只能操作当前维度的己方建筑", "err");
        return false;
      }
      if (mp?.hasCrossLink?.(id)) {
        this.toast("请先在联机面板断开该建筑的跨区连线或撤回申请", "err");
        return false;
      }
      return true;
    }
    finishRemoval(id) {
      this.closeNodeWindow(id);
      this.workshop.close();
      this.clearMoveState();
      this.wireSourceId = null;
      this.setSelection([]);
      this.rebuildFromLive(false);
      this.refreshBagPanel(true);
      this.refreshAllNodeWindows(true);
      this.setMobileSheetOpen(false);
    }
    packNode(id) {
      if (!this.canRemove(id)) return;
      const res = livePackEntity(this.bridge, this.currentDim, id);
      if (!res.ok) {
        this.toast(this.esc(res.msg || "回收失败"), "err");
        return;
      }
      this.finishRemoval(id);
      this.toast("已回收到背包", "ok");
    }
    confirmRemoval(id) {
      if (!this.canRemove(id)) return;
      const dim = this.currentDim;
      const node = this.scene?.meta.get(id);
      if (!node) return;
      const packOnly = node.gtType === "bench";
      const pre = packOnly ? { ok: true, result: {}, msg: "" } : liveDismantleEntities(this.bridge, dim, [id], { preview: true });
      const p = pre.result;
      if (!pre.ok || !p) {
        this.toast(this.esc(pre.msg || "无法拆除此建筑"), "err");
        return;
      }
      const list = (items) => Object.entries(items ?? {}).map(([item, n]) => `${this.esc(this.itemLabel(item))} ×${n}`).join("、");
      const title = node.customLabel || this.itemLabel(node.gtType);
      this.setMobileSheetOpen(false);
      this.confirmOpen = true;
      this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认拆除 ${this.esc(title)}（${this.esc(id)}）？</h3>
        <p>${packOnly ? "工作台将完整回收到背包。" : `拆除 ${p.machines ?? 0} 台机器，断开 ${p.connections ?? 0} 条连线。`}</p>
        ${p.cards ? "<p>普通容器只移除连接卡片，仍保留容器和内容。要收回背包，请使用回收。</p>" : ""}
        ${node.gtType === "portal" ? "<p>另一端传送门也会被拆除。</p>" : ""}
        ${list(p.returned) ? `<p>预计返还：${list(p.returned)}</p>` : ""}
        ${p.contentsLost ? `<p class="gt3d-loss">将销毁内部物品或流体：${list(p.destroyed) || "无"}。加工 ${p.processing} 批、储能 ${p.energy}、热量 ${p.heat} 将丢失。${list(p.unfinished)}</p>` : ""}
        ${p.overflow ? `<p class="gt3d-loss">背包空间不足，将丢弃：${list(p.lost)}</p>` : ""}
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">${p.contentsLost || p.overflow ? "确认损失并拆除" : "确认拆除"}</button>
        </div>
      </div>`;
      this.confirmMaskEl.classList.add("open");
      this.confirmMaskEl.querySelector("#gt3d-cf-cancel").addEventListener("click", () => this.closeConfirmDialog());
      this.confirmMaskEl.querySelector("#gt3d-cf-ok").addEventListener("click", () => {
        this.closeConfirmDialog();
        if (dim !== this.currentDim || !this.canRemove(id)) return;
        if (packOnly) {
          this.packNode(id);
          return;
        }
        const res = liveDismantleEntities(this.bridge, dim, [id], {
          discardContents: !!p.contentsLost,
          contentsKey: p.contentsKey,
          discardOverflow: !!p.overflow,
          lossKey: p.lossKey
        });
        if (!res.ok) {
          this.toast(this.esc(res.msg || "拆除失败"), "err");
          return;
        }
        if (!res.result?.completed) {
          this.confirmRemoval(id);
          return;
        }
        this.finishRemoval(id);
        this.toast(res.result.cards ? "已移除容器连接卡片" : "已完成拆除", "ok");
      });
    }
    toggleBag(force) {
      this.bagOpen = force !== void 0 ? force : !this.bagOpen;
      this.bagEl.classList.toggle("open", this.bagOpen);
      this.bagBtnEl.classList.toggle("active", this.bagOpen);
      if (this.bagOpen) {
        this.setMobileMachineSearchOpen(false);
        this.bagEl.style.zIndex = String(++this.winZTop);
        this.refreshBagPanel(true);
      }
    }
    /** Search fields sit inside a user-select:none shell; keep IME composition
     *  untouched until the candidate is committed, then sync/search once. */
    bindSearchField(el, commit) {
      let composing = false;
      const apply = () => commit(el.value);
      el.addEventListener("compositionstart", () => {
        composing = true;
      });
      el.addEventListener("compositionend", () => {
        composing = false;
        queueMicrotask(apply);
      });
      el.addEventListener("input", (e) => {
        if (composing || e.isComposing || e.keyCode === 229) return;
        apply();
      });
      el.addEventListener("blur", () => {
        if (!composing) return;
        composing = false;
        apply();
      });
    }
    /** Mobile top bar keeps the desktop search hidden; a button opens this fixed overlay. */
    setMobileMachineSearchOpen(open, focus = false) {
      const next = open && window.innerWidth <= 820;
      this.mobileSearchOpen = next;
      this.topSearchEl.classList.toggle("gt3d-mobile-open", next);
      this.machineSearchBtnEl.classList.toggle("active", next);
      this.machineSearchBtnEl.setAttribute("aria-expanded", String(next));
      if (next) {
        if (focus) {
          this.machineSearchEl.focus();
          if (this.machineSearchEl.value.trim()) this.renderSearchDropdown(true);
        }
      } else {
        this.searchDropEl.classList.remove("open");
        this.machineSearchEl.blur();
      }
    }
    /** 从原版 2D ui.inventoryQuery / ui.factoryQuery 同步最新搜索词到 3D 输入框 */
    pullQueriesFrom2D() {
      const iq = typeof this.bridge.ui.inventoryQuery === "string" ? this.bridge.ui.inventoryQuery : "";
      const fq = typeof this.bridge.ui.factoryQuery === "string" ? this.bridge.ui.factoryQuery : "";
      let changed = false;
      if (iq !== this.lastItemQuery) {
        this.lastItemQuery = iq;
        if (document.activeElement !== this.bagSearchEl) this.bagSearchEl.value = iq;
        changed = true;
      }
      if (fq !== this.lastMachineQuery) {
        this.lastMachineQuery = fq;
        if (document.activeElement !== this.machineSearchEl) this.machineSearchEl.value = fq;
        changed = true;
      }
      if (changed) this.applySyncedSearches(false);
    }
    /** 根据双向同步的物品搜索 & 机器搜索，刷新 3D 场景高亮、左栏匹配列表与背包/弹窗高亮格 */
    applySyncedSearches(refreshGrids) {
      const iq = this.lastItemQuery.trim();
      const fq = this.lastMachineQuery.trim();
      if (this.scene && this.renderer) {
        if (!iq && !fq) {
          this.renderer.searchMatchIds = null;
          text(this.machineSearchBadgeEl, "");
          text(this.bagSearchBadgeEl, "");
        } else {
          const matched = /* @__PURE__ */ new Set();
          let machineHits = 0;
          let containerItemHits = 0;
          for (const m of this.scene.state.nodes) {
            const nm = this.scene.meta.get(m.id);
            if (!nm) continue;
            let hit = false;
            if (fq && matchesNodeQuery(this.bridge, nm, fq)) {
              hit = true;
              machineHits++;
            }
            if (iq) {
              const hasItem = Object.keys(nm.items).some((k) => matchesItemQuery(this.bridge, k, iq)) || Object.keys(nm.fluids).some((k) => matchesItemQuery(this.bridge, k, iq));
              if (hasItem) {
                hit = true;
                containerItemHits++;
              }
            }
            if (hit) matched.add(m.id);
          }
          this.renderer.searchMatchIds = matched;
          text(this.machineSearchBadgeEl, fq ? `${machineHits} 台` : "");
          text(this.bagSearchBadgeEl, iq ? `${containerItemHits} 箱` : "");
        }
        this.needsRebuild = true;
      }
      this.refreshHUD();
      if (refreshGrids) {
        this.lastBagSig = "";
        if (this.bagOpen) this.refreshBagPanel(true);
        this.refreshAllNodeWindows(true);
      }
    }
    showItemTooltip(el, x, y) {
      const item = el.dataset.gt3dItem;
      const owner = el.dataset.gt3dOwner;
      if (!item) {
        this.hideItemTooltip();
        return;
      }
      const label = el.dataset.gt3dTip || this.itemLabel(item);
      const n = Number(el.dataset.gt3dN ?? 1);
      const isEntity = !!el.dataset.gt3dEnt;
      const isBag = owner === "inventory";
      const qstack = isBag && !isEntity ? describeQuickStackTarget(this.bridge, this.currentDim, item) : null;
      const qHtml = qstack ? `<div class="gt3d-tip-qstack">归仓去向：${this.esc(qstack.targetName)}（已有 ×${formatCount(qstack.count)}）</div>` : "";
      const keysHtml = n > 1 && !isEntity ? '<div class="gt3d-tip-keys">左拖 整组 · 右拖 半组 · Alt/中键拖 1个<br>Shift+滚轮 ±1个 · Shift+点 转移 · R/U 查配方</div>' : '<div class="gt3d-tip-keys">左键拖到 3D 建筑 · Shift+点 转移 · R/U 查配方</div>';
      this.tipEl.innerHTML = `<div class="gt3d-tip-name">${this.esc(label)}</div>${qHtml}${keysHtml}`;
      this.tipEl.classList.add("show");
      const pad = 12;
      const tw = this.tipEl.offsetWidth || 220;
      const th = this.tipEl.offsetHeight || 60;
      let left = x + 16;
      let top = y + 18;
      if (left + tw > window.innerWidth - pad) left = x - tw - 14;
      if (top + th > window.innerHeight - pad) top = y - th - 14;
      this.tipEl.style.left = `${Math.max(pad, left)}px`;
      this.tipEl.style.top = `${Math.max(pad, top)}px`;
    }
    showRecipeItemTooltip(el, x, y) {
      const id = el.dataset.gt3dRitem;
      if (!id) {
        this.hideItemTooltip();
        return;
      }
      const tip = el.dataset.gt3dTip || this.itemLabel(id);
      const qstack = describeQuickStackTarget(this.bridge, this.currentDim, id);
      const qHtml = qstack ? `<div class="gt3d-tip-qstack">本维度主力库存：${this.esc(qstack.targetName)}（×${formatCount(qstack.count)}）</div>` : "";
      this.tipEl.innerHTML = `<div class="gt3d-tip-name">${this.esc(tip)}</div>${qHtml}<div class="gt3d-tip-keys">点击高亮 3D 含料箱子 · R 查配方 · U 查用途</div>`;
      this.tipEl.classList.add("show");
      const pad = 12;
      const tw = this.tipEl.offsetWidth || 220;
      const th = this.tipEl.offsetHeight || 56;
      let left = x + 16, top = y + 18;
      if (left + tw > window.innerWidth - pad) left = x - tw - 14;
      if (top + th > window.innerHeight - pad) top = y - th - 14;
      this.tipEl.style.left = `${Math.max(pad, left)}px`;
      this.tipEl.style.top = `${Math.max(pad, top)}px`;
    }
    hideItemTooltip() {
      this.tipEl?.classList.remove("show");
    }
    /** 将内部 recipeId（如 lv_distill_1128_10）渲染为图文配方条（含点击原料高亮 3D 箱子与 R/U 查配方） */
    renderRecipeBarHtml(recipeId, title = "当前配方", machine) {
      if (!recipeId) return "";
      const base = this.bridge.RECIPE_BY_ID?.[recipeId];
      if (!base) return `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${this.esc(recipeId)}</div>`;
      const r = machine ? this.bridge.Game.recipeForMachine?.(base, machine.type) ?? base : base;
      const stats = machine && this.bridge.Game.machineRecipeStats?.(machine, r);
      const chip = (itemId, qty, isCatalyst = false) => {
        const def = this.bridge.ITEMS[itemId];
        const isFluid = !!def?.fluid;
        const name = this.itemLabel(itemId);
        const tip = `${name} × ${qty}${isFluid ? " mB" : ""}${isCatalyst ? "（催化剂/模具，不消耗）" : ""}`;
        const icon = this.bridge.itemImage ? this.bridge.itemImage(itemId) : "";
        return `<button type="button" class="gt3d-ritem${isCatalyst ? " catalyst" : ""}" data-gt3d-ritem="${this.esc(itemId)}" data-gt3d-tip="${this.esc(tip)}">${icon}${isFluid ? '<span class="rf">mB</span>' : ""}<span class="rq">${formatCount(qty)}</span></button>`;
      };
      const inputs = Object.entries(r.input ?? {}).filter(([, n]) => n > 0);
      const catalysts = Object.entries(r.catalysts ?? {}).filter(([k, n]) => n > 0 && !this.bridge.ITEMS[k]?.device);
      const outputs = r.outputs && Object.keys(r.outputs).length ? Object.entries(r.outputs).filter(([, n]) => n > 0) : r.out ? [[r.out, r.n || 1]] : [];
      const pills = [];
      const eut = stats?.eut ?? r.eut;
      const seconds = stats?.seconds ?? r.seconds;
      if (eut) pills.push(`${+eut.toFixed(4)} EU/t`);
      if (seconds) pills.push(`${+seconds.toFixed(4)}s`);
      if (r.circuit !== void 0) pills.push(`电路 ${r.circuit}`);
      if (r.heat) pills.push(`${r.heat}K`);
      return `<div class="gt3d-recipe-box">
      <div class="gt3d-recipe-meta">
        <span>${this.esc(title)}</span>
        ${pills.map((p) => `<span class="gt3d-recipe-pill">${this.esc(p)}</span>`).join("")}
      </div>
      <div class="gt3d-recipe-flow">
        ${inputs.map(([k, v]) => chip(k, v)).join("")}
        ${catalysts.map(([k, v]) => chip(k, v, true)).join("")}
        <span class="gt3d-recipe-arrow">→</span>
        ${outputs.map(([k, v]) => chip(k, v)).join("")}
      </div>
    </div>`;
    }
    syncRecipe(el, recipe) {
      const id = recipe || "";
      if (el.dataset.rk === id) return;
      el.dataset.rk = id;
      el.style.display = id ? "" : "none";
      el.replaceChildren();
      if (id) el.insertAdjacentHTML("afterbegin", this.renderRecipeBarHtml(id));
    }
    refreshBagPanel(force) {
      if (!this.bagOpen) return;
      const rows2 = getDisplayCells(this.bridge, "inventory", this.currentDim);
      const sig = this.lastItemQuery + "|" + JSON.stringify(rows2.map((r) => r.cell ? [r.index, r.cell.item, r.cell.n, r.total, r.cell.entity ?? ""] : [r.index]));
      if (!force && sig === this.lastBagSig) return;
      this.lastBagSig = sig;
      const usage = this.bridge.Game.storage?.("inventory", this.currentDim);
      const cap = this.bridge.Game.sharedCapacity?.() ?? rows2.length;
      const uEl = this.bagEl.querySelector("#gt3d-bag-usage");
      if (uEl && usage) text(uEl, `${usage.used} / ${cap}`);
      const grid = this.bagEl.querySelector("#gt3d-bag-grid");
      syncGrid(grid, this.bridge, "inventory", rows2, this.lastItemQuery.trim());
    }
    /**
     * 统一物品格子交互引擎（作用于双击弹窗、悬浮背包与右侧检查器）：
     * - 按住有物格子拖拽：可拖放到弹窗内任意目标格/流体槽、悬浮背包格，或直接拖到 3D 画布上的任意机器/箱子/储罐上投放！
     * - Shift+单击 或 双击：一键快捷在「机器/容器 ↔ 随身背包」之间整格转移。
     */
    /**
     * MC MouseTweaks 风格精准搬运与增强悬浮提示引擎：
     * - 左键拖拽：搬运整组；右键拖拽：搬运半组（⌈n/2⌉）；中键拖拽 或 Alt+左键拖拽：精准搬运 1 个；
     * - Shift+左键 / 双击：快捷整组转移；Shift+右键：快捷转移半组；Alt+左键单击：快捷转移 1 个；
     * - 悬停格子按 Shift+滚轮（或 Alt+滚轮）：每格滚轮精准移走 1 个（不冲突普通滚轮翻页）；
     * - 悬停任意格子 0 延迟浮层显示物品全名、数量、归仓主力箱提示与操作按键。
     */
    bindItemTransferEvents() {
      const parseSource = (el) => {
        const kind = el.dataset.gt3dCellKind;
        const ownerId = el.dataset.gt3dOwner;
        const item = el.dataset.gt3dItem;
        if (!kind || !ownerId || !item) return null;
        return {
          kind,
          ownerId,
          index: Number(el.dataset.gt3dIdx ?? 0),
          side: el.dataset.gt3dSide,
          item,
          n: Number(el.dataset.gt3dN ?? 1),
          entity: el.dataset.gt3dEnt || void 0
        };
      };
      const doQuickTransfer = (el, count) => {
        const src = parseSource(el);
        if (!src) return;
        const want = count !== void 0 ? Math.max(1, Math.min(src.n, count)) : src.n;
        let res;
        if (src.kind === "machine") {
          res = transferToStorage(this.bridge, this.currentDim, src, "inventory", null, want);
        } else if (src.ownerId !== "inventory") {
          res = transferToStorage(this.bridge, this.currentDim, src, "inventory", null, want);
        } else {
          const targetId = this.focusedWinId || this.selectedId;
          if (!targetId) {
            this.toast("请先在 3D 地图选中一台机器/箱子，或直接把物品拖到 3D 建筑上", "info");
            return;
          }
          res = transferTo3DNode(this.bridge, this.currentDim, src, targetId, false, want);
        }
        if (!res.ok) this.toast(res.msg ?? "转移失败", "err");
        else {
          this.syncLiveState();
          this.refreshBagPanel(true);
          this.refreshAllNodeWindows(true);
          this.refreshInspector(true);
        }
      };
      window.addEventListener("pointermove", (e) => {
        this.pointerPos = { x: e.clientX, y: e.clientY };
      }, { capture: true, passive: true });
      this.rootEl.addEventListener("pointermove", (e) => {
        this.pointerPos = { x: e.clientX, y: e.clientY };
        if (this.itemDrag?.active) {
          this.hideItemTooltip();
          return;
        }
        const cellEl = e.target?.closest(".gt3d-cell.filled");
        if (cellEl) {
          this.showItemTooltip(cellEl, e.clientX, e.clientY);
          return;
        }
        const rItemEl = e.target?.closest(".gt3d-ritem");
        if (rItemEl) {
          this.showRecipeItemTooltip(rItemEl, e.clientX, e.clientY);
          return;
        }
        this.hideItemTooltip();
      });
      this.rootEl.addEventListener("click", (e) => {
        const fDiscBtn = e.target?.closest("[data-gt3d-discard-fluid]");
        if (fDiscBtn) {
          e.stopPropagation();
          const fid = fDiscBtn.dataset.gt3dDiscardFluid;
          const cid = fDiscBtn.dataset.gt3dDiscardCid;
          this.openFluidDiscard(fid, cid);
          return;
        }
        const rEl = e.target?.closest(".gt3d-ritem");
        if (!rEl) return;
        const itemId = rEl.dataset.gt3dRitem;
        if (!itemId) return;
        e.stopPropagation();
        const name = this.itemLabel(itemId);
        const next = this.lastItemQuery === name ? "" : name;
        this.bagSearchEl.value = next;
        this.bridge.ui.inventoryQuery = next;
        this.lastItemQuery = next;
        this.applySyncedSearches(true);
        if (next) {
          const hits = this.renderer?.searchMatchIds?.size ?? 0;
          this.toast(`已高亮含「${name}」的容器（本维度 ${hits} 处，再次点击取消）`, hits ? "ok" : "info");
        } else {
          this.toast("已取消物品高亮", "info");
        }
      });
      this.rootEl.addEventListener("pointerleave", () => this.hideItemTooltip());
      this.rootEl.addEventListener("contextmenu", (e) => {
        if (e.target?.closest(".gt3d-cell")) {
          e.preventDefault();
        }
      });
      this.rootEl.addEventListener("wheel", (e) => {
        const we = e;
        if (!we.shiftKey && !we.altKey) return;
        const cellEl = we.target?.closest(".gt3d-cell.filled");
        if (!cellEl) return;
        we.preventDefault();
        we.stopPropagation();
        doQuickTransfer(cellEl, 1);
      }, { passive: false });
      this.rootEl.addEventListener("pointerdown", (e) => {
        const pe = e;
        if (pe.button !== 0 && pe.button !== 1 && pe.button !== 2) return;
        const cellEl = pe.target?.closest(".gt3d-cell.filled");
        if (!cellEl) return;
        const src = parseSource(cellEl);
        if (!src) return;
        pe.stopPropagation();
        if (pe.button === 1) pe.preventDefault();
        this.hideItemTooltip();
        let count = src.n;
        if (!src.entity && src.n > 1) {
          if (pe.button === 2) count = Math.ceil(src.n / 2);
          else if (pe.button === 1 || pe.altKey) count = 1;
        }
        if (pe.button === 2 && pe.shiftKey) {
          pe.preventDefault();
          doQuickTransfer(cellEl, count);
          return;
        }
        this.itemDrag = {
          src,
          count,
          startX: pe.clientX,
          startY: pe.clientY,
          active: false,
          ghostEl: null,
          hoverNodeId: null,
          hoverDropEl: null
        };
      });
      this.rootEl.addEventListener("click", (e) => {
        const me = e;
        const cellEl = me.target?.closest(".gt3d-cell.filled");
        if (!cellEl) return;
        const isMob = window.innerWidth <= 820;
        if (!me.shiftKey && !me.altKey && !isMob) return;
        me.preventDefault();
        me.stopPropagation();
        doQuickTransfer(cellEl, me.altKey ? 1 : void 0);
      });
      this.rootEl.addEventListener("dblclick", (e) => {
        const cellEl = e.target?.closest(".gt3d-cell.filled");
        if (!cellEl) return;
        e.preventDefault();
        e.stopPropagation();
        doQuickTransfer(cellEl);
      });
      window.addEventListener("pointermove", (e) => {
        if (this.winDrag) {
          const sr = this.stageEl.getBoundingClientRect();
          const wr = this.winDrag.el.getBoundingClientRect();
          const dx = e.clientX - this.winDrag.startX;
          const dy = e.clientY - this.winDrag.startY;
          const maxL = Math.max(0, sr.width - Math.min(wr.width, 120));
          const maxT = Math.max(0, sr.height - 44);
          this.winDrag.el.style.left = `${Math.max(0, Math.min(maxL, this.winDrag.left + dx))}px`;
          this.winDrag.el.style.top = `${Math.max(0, Math.min(maxT, this.winDrag.top + dy))}px`;
          return;
        }
        const d = this.itemDrag;
        if (!d) return;
        if (!d.active && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 5) {
          d.active = true;
          this.hideItemTooltip();
          const g = document.createElement("div");
          g.className = "gt3d-drag-ghost";
          const modeTag = d.count < d.src.n ? ` <em style="color:#7ee2a8;font-style:normal">(分出 ${d.count})</em>` : "";
          g.innerHTML = `${this.bridge.itemImage ? this.bridge.itemImage(d.src.item) : ""}<span>${this.esc(this.itemLabel(d.src.item))} × ${d.count}${modeTag}</span><span class="gt3d-sub" id="gt3d-ghost-hint"></span>`;
          document.body.appendChild(g);
          d.ghostEl = g;
        }
        if (!d.active || !d.ghostEl) return;
        d.ghostEl.style.left = `${e.clientX}px`;
        d.ghostEl.style.top = `${e.clientY}px`;
        d.hoverDropEl?.classList.remove("drop-over");
        d.hoverDropEl = null;
        d.hoverNodeId = null;
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const dropTarget = under?.closest("[data-gt3d-drop-trash],.gt3d-cell,[data-gt3d-drop-fluid],[data-gt3d-drop-storage]");
        const hintEl = d.ghostEl.querySelector("#gt3d-ghost-hint");
        if (dropTarget) {
          dropTarget.classList.add("drop-over");
          d.hoverDropEl = dropTarget;
          d.ghostEl.classList.add("target-ok");
          if (hintEl) hintEl.textContent = dropTarget.hasAttribute("data-gt3d-drop-trash") ? "→ 松手确认丢弃" : "→ 放入此格";
        } else if (under === this.canvasEl && this.renderer && this.scene) {
          const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, (m) => this.resolveVisual(m));
          if (hit) {
            d.hoverNodeId = hit.id;
            const nm = this.scene.meta.get(hit.id);
            const label = nm?.customLabel || (nm ? this.itemLabel(nm.gtType) : hit.id);
            this.renderer.selectedId = hit.id;
            this.needsRebuild = true;
            d.ghostEl.classList.add("target-ok");
            if (hintEl) hintEl.textContent = `→ 投放到「${label}」`;
          } else if (d.src.entity && this.workshop.deployable(d.src.item)) {
            const cell = this.renderer.pickCell(e.clientX, e.clientY);
            const ok = cell && this.canDropAt(cell.x, cell.y, d.src.item);
            d.ghostEl.classList.toggle("target-ok", !!ok);
            if (hintEl) hintEl.textContent = ok ? `→ 摆放到 (${cell.x}, ${cell.y})` : "请选择己方空地";
          } else {
            d.ghostEl.classList.remove("target-ok");
            if (hintEl) hintEl.textContent = "";
          }
        } else {
          d.ghostEl.classList.remove("target-ok");
          if (hintEl) hintEl.textContent = "";
        }
      });
      const finishDrag = (e) => {
        if (this.winDrag) this.winDrag = null;
        const d = this.itemDrag;
        if (!d) return;
        this.itemDrag = null;
        d.hoverDropEl?.classList.remove("drop-over");
        d.ghostEl?.remove();
        if (!d.active || !this.open || e.type === "pointercancel") return;
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const trashTarget = under?.closest("[data-gt3d-drop-trash]");
        const cellTarget = under?.closest(".gt3d-cell");
        const fluidTarget = under?.closest("[data-gt3d-drop-fluid]");
        const storageArea = under?.closest("[data-gt3d-drop-storage]");
        if (trashTarget) {
          this.openItemDiscardConfirm(d.src, d.count);
          return;
        }
        let res = null;
        if (cellTarget) {
          const tk = cellTarget.dataset.gt3dCellKind;
          const tOwner = cellTarget.dataset.gt3dOwner;
          const tIdx = Number(cellTarget.dataset.gt3dIdx ?? 0);
          if (tk === "storage") {
            res = transferToStorage(this.bridge, this.currentDim, d.src, tOwner, tIdx, d.count);
          } else if (tk === "machine") {
            const tSide = cellTarget.dataset.gt3dSide || "in";
            res = transferToMachineSlot(this.bridge, this.currentDim, d.src, tOwner, tSide, tIdx, d.count);
          }
        } else if (fluidTarget) {
          const tNode = fluidTarget.dataset.gt3dDropFluid;
          const tFluid = fluidTarget.dataset.gt3dFluidId || void 0;
          const tSlot = fluidTarget.dataset.gt3dFluidSlot !== void 0 ? Number(fluidTarget.dataset.gt3dFluidSlot) : null;
          res = transferFluidCarrier(this.bridge, this.currentDim, d.src, tNode, tFluid, tSlot, e.ctrlKey);
        } else if (storageArea) {
          res = transferToStorage(this.bridge, this.currentDim, d.src, storageArea.dataset.gt3dDropStorage, null, d.count);
        } else if (under === this.canvasEl && this.renderer && this.scene) {
          const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, (m) => this.resolveVisual(m));
          if (hit) {
            res = transferTo3DNode(this.bridge, this.currentDim, d.src, hit.id, e.ctrlKey, d.count);
            if (res.ok) {
              const nm = this.scene.meta.get(hit.id);
              const label = nm?.customLabel || (nm ? this.itemLabel(nm.gtType) : hit.id);
              this.toast(`已投放 ${this.itemLabel(d.src.item)} × ${d.count} → ${label}`, "ok");
            }
          } else if (d.src.entity && this.workshop.deployable(d.src.item)) {
            const cell = this.renderer.pickCell(e.clientX, e.clientY);
            if (!cell || !this.canDropAt(cell.x, cell.y, d.src.item)) {
              this.toast("请选择己方领地内的空地", "err");
              return;
            }
            const off = this.getMpAdapter()?.getLocalOffset?.(this.currentDim) ?? { gx: 0, gy: 0 };
            const dep = liveDeployEntity(this.bridge, this.currentDim, d.src.entity, cell.x - off.gx, cell.y - off.gy);
            if (dep.ok) {
              this.afterWorkshopAction(dep.id, false);
              this.toast(`已摆放 ${this.esc(this.itemLabel(d.src.item))}`, "ok");
            } else this.toast(this.esc(dep.msg || "摆放失败"), "err");
            return;
          }
        }
        if (res) {
          if (!res.ok) this.toast(res.msg ?? "搬运失败", "err");
          this.syncLiveState();
          this.refreshBagPanel(true);
          this.refreshAllNodeWindows(true);
          this.refreshInspector(true);
        }
      };
      window.addEventListener("pointerup", finishDrag);
      window.addEventListener("pointercancel", finishDrag);
    }
    portFilterMarkup(ports) {
      if (!ports.length || !this.bridge.filterDialog) return "";
      const groups = ["in", "out"].map((direction) => {
        const group = ports.filter((p) => p.direction === direction);
        if (!group.length) return "";
        const label = direction === "in" ? "输入" : "输出";
        const names = group.map((p) => p.kind === "item" ? "物品" : p.fluid ? this.itemLabel(p.fluid) : "流体");
        const counts = /* @__PURE__ */ new Map();
        for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
        const seen = /* @__PURE__ */ new Map();
        const chips = group.map((p, i) => {
          const name = names[i];
          const index = (seen.get(name) ?? 0) + 1;
          seen.set(name, index);
          const text2 = counts.get(name) > 1 ? `${name} ${index}` : name;
          const item = p.kind === "item";
          const tip = this.esc(`${label} · ${item ? "" : "流体 "}${text2}（${p.key}）`);
          const icon = item ? '<path d="M8 1 14.5 4.5V11.5L8 15 1.5 11.5V4.5Z M1.5 4.5 8 8 14.5 4.5 M8 8V15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' : '<path fill="currentColor" d="M8 1C6 4 2.8 7.2 2.8 10a5.2 5.2 0 1 0 10.4 0C13.2 7.2 10 4 8 1ZM5 9a.7.7 0 0 1 1.4 0q0 1.7 1.4 2.4a.7.7 0 0 1-.6 1.3Q5 11.7 5 9Z" fill-rule="evenodd"/>';
          return `<button type="button" class="gt3d-port-chip" data-pkey="${this.esc(p.key)}" data-kind="${p.kind}" title="${tip}" aria-label="${tip}">
          <svg aria-hidden="true" viewBox="0 0 16 16">${icon}</svg><span>${this.esc(text2)}</span>
        </button>`;
        }).join("");
        return `<div class="gt3d-port-group" data-direction="${direction}" role="group" aria-label="${label}">
        <span class="gt3d-port-label"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 10v3.5h12V10 M8 2v8 ${direction === "in" ? "M4.5 6.5 8 10l3.5-3.5" : "M4.5 5.5 8 2l3.5 3.5"}"/>
        </svg>${label}</span>
        <div class="gt3d-port-list">${chips}</div>
      </div>`;
      });
      return `<div class="gt3d-sec gt3d-ports"><h4>端口过滤</h4>${groups.join("")}</div>`;
    }
    /**
     * 仅首次构建单个非遮罩可拖拽节点窗体 DOM 骨架（不再内置重复背包，直接与 B 键背包及其他节点窗体互通拖拽）。
     */
    buildNodeWindowShell(win) {
      if (!this.scene) return;
      const id = win.id;
      const sc = this.scene;
      const nm = sc.meta.get(id);
      if (!nm) return;
      const rawNode = this.bridge.Game.node(id);
      const isDevice = nm.entityKind === "device";
      const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
      const isItemContainer = !isDevice && !!itemDef.slots;
      const baseName = itemDef.name || nm.spec.name;
      const title = nm.customLabel ? `${nm.customLabel} · ${baseName} (${id})` : baseName + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : "");
      const iconHtml = this.bridge.itemImage ? this.bridge.itemImage(nm.gtType) : "";
      const ports = this.bridge.Game.ports ? this.bridge.Game.ports(id) : [];
      const filterablePorts = ports.filter((p) => p.kind === "item" || p.kind === "pipe");
      const isDrawer = /^oakDrawer/.test(nm.gtType);
      const orderPanel = isDevice && !!this.bridge.Game.orderSlots;
      const hasCircuit = isDevice && rawNode?.config && typeof rawNode.config.circuit === "number";
      const slotsCap = isDevice && rawNode && this.bridge.Game.itemSlots ? this.bridge.Game.itemSlots(rawNode) : { in: 0, out: 0 };
      win.el.innerHTML = `
      <div class="gt3d-win-mob-handle" aria-hidden="true"><i></i></div>
      <div class="gt3d-win-head" data-role="head">
        ${iconHtml}
        <div style="flex:1;min-width:0">
          <div class="gt3d-win-title" data-role="title">${this.esc(title)}</div>
          <div class="gt3d-sub" data-role="sub"></div>
        </div>
        <button type="button" class="gt3d-btn gt3d-mob-only" data-role="mob-bag" style="padding:3px 8px;font-size:11px">🎒背包</button>
        <button type="button" class="gt3d-btn" data-role="rename-btn" title="修改自定义名称（最多 24 字符，留空恢复默认）" style="padding:2px 7px;font-size:11px">改名</button>
        <button type="button" class="gt3d-btn" data-role="close" style="padding:2px 8px;font-size:11.5px">×</button>
      </div>
      <div class="gt3d-rename-bar" data-role="rename-bar" style="display:none;padding:6px 12px 0;margin:0">
        <input type="text" maxlength="24" data-role="rename-input" placeholder="输入新名称（留空恢复默认）" />
        <button type="button" class="gt3d-btn active" data-role="rename-save" style="padding:2px 8px;font-size:11.5px">保存</button>
        <button type="button" class="gt3d-btn" data-role="rename-cancel" style="padding:2px 7px;font-size:11.5px">取消</button>
      </div>
      <div class="gt3d-win-body">
        ${isDevice ? `
          <div>
            <div class="gt3d-row"><span>当前进度</span><span data-role="pct">0%</span></div>
            <div class="gt3d-meter"><i data-role="pct-bar" style="width:0%"></i></div>
            <div data-role="eu-wrap" style="display:none">
              <div class="gt3d-row" style="margin-top:5px"><span>内部电量</span><span data-role="eu"></span></div>
              <div class="gt3d-meter energy"><i data-role="eu-bar" style="width:0%"></i></div>
            </div>
            <div data-role="recipe-txt" style="display:none"></div>
          </div>
        ` : ""}

        <div class="gt3d-actions gt3d-win-acts">
          ${isDevice ? '<button type="button" class="gt3d-btn" data-role="pause">暂停机器</button>' : ""}
          ${isDevice && slotsCap.out > 0 ? '<button type="button" class="gt3d-btn" data-role="takeall">全部取出</button>' : ""}
          ${isDevice && nm.gtType !== "bench" && !orderPanel && (this.bridge.factoryRecipePicker || this.bridge.recipeDialog) ? '<button type="button" class="gt3d-btn" data-role="recipe">配方/下单</button>' : ""}
          ${isItemContainer ? '<button type="button" class="gt3d-btn" data-role="sort">整理容器</button>' : ""}
          ${this.bridge.configDialog ? '<button type="button" class="gt3d-btn" data-role="cfg">端口与配置</button>' : ""}
          ${isDrawer && this.bridge.drawerUpgradeDialog ? '<button type="button" class="gt3d-btn" data-role="drawer">抽屉升级</button>' : ""}
          <button type="button" class="gt3d-btn" data-role="pack">回收</button>
          <button type="button" class="gt3d-btn danger" data-role="dismantle">拆除</button>
          <button type="button" class="gt3d-btn" data-role="board2d">2D画布</button>
          ${this.bridge.focusEntity ? '<button type="button" class="gt3d-btn" data-role="focus2d">设备/存储</button>' : ""}
        </div>

        ${hasCircuit ? `
          <div class="gt3d-row" style="align-items:center">
            <span>编程电路</span>
            <span style="display:flex;gap:6px;align-items:center">
              <input data-role="circuit" class="gt3d-num-input" type="number" min="0" max="24" value="${rawNode.config.circuit}" />
              <button type="button" class="gt3d-btn" data-role="circuit-apply" style="padding:2px 8px">应用</button>
            </span>
          </div>
        ` : ""}

        <div class="gt3d-sec" data-role="fluids-sec" style="margin-top:0;display:none">
          <div class="gt3d-sec-head"><h4>流体槽（拖入桶/单元装卸）</h4></div>
          <div data-role="fluids"></div>
        </div>

        ${isItemContainer ? `
          <div class="gt3d-sec" style="margin-top:0">
            <div class="gt3d-sec-head">
              <h4 data-role="items-title">容器格子</h4>
              <span class="gt3d-sub gt3d-desk-hint">可跨窗体/背包互拖</span>
              <span class="gt3d-sub gt3d-mob-only">轻点物品一键取出</span>
            </div>
            <div class="gt3d-cell-grid" data-role="items" data-gt3d-drop-storage="${this.esc(id)}"></div>
          </div>
        ` : isDevice && (slotsCap.in > 0 || slotsCap.out > 0) ? `
          <div class="gt3d-sec" style="margin-top:0">
            <div class="gt3d-sec-head">
              <h4>物品槽</h4>
              <span class="gt3d-sub gt3d-mob-only">轻点一键取/放</span>
            </div>
            ${slotsCap.in > 0 ? '<div class="gt3d-sub" style="margin-bottom:3px">输入格</div><div class="gt3d-cell-grid compact" data-role="in"></div>' : ""}
            ${slotsCap.out > 0 ? '<div class="gt3d-sub" style="margin:6px 0 3px">输出格</div><div class="gt3d-cell-grid compact" data-role="out"></div>' : ""}
          </div>
        ` : ""}

        ${this.portFilterMarkup(filterablePorts)}
      </div>
    `;
      const q = (role) => win.el.querySelector(`[data-role="${role}"]`);
      if (orderPanel) {
        const root = q("recipe-txt");
        root.style.display = "";
        win.orders = new MachineOrderPanel(root, id, this.bridge, {
          recipe: (rid, title2, preview) => this.renderRecipeBarHtml(rid, title2, preview),
          dialog: (trigger) => this.openNativeDialog(trigger),
          notify: (message) => this.toast(message, "info"),
          leave: () => this.close()
        });
      }
      q("head")?.addEventListener("pointerdown", (e) => {
        if (window.innerWidth <= 820) return;
        const pe = e;
        if (pe.target.tagName === "BUTTON" || pe.button !== 0) return;
        this.startWindowDrag(win.el, pe);
      });
      q("mob-bag")?.addEventListener("click", () => {
        this.toggleBag(!this.bagOpen);
      });
      const renameBar = q("rename-bar");
      const renameInput = q("rename-input");
      const openWinRename = () => {
        if (!renameBar || !renameInput) return;
        renameInput.value = this.scene?.meta.get(id)?.customLabel ?? "";
        renameBar.style.display = "flex";
        renameInput.focus();
        renameInput.select();
      };
      const closeWinRename = () => {
        if (renameBar) renameBar.style.display = "none";
      };
      q("rename-btn")?.addEventListener("click", () => {
        if (renameBar?.style.display === "flex") closeWinRename();
        else openWinRename();
      });
      q("rename-save")?.addEventListener("click", () => {
        if (renameInput && this.commitRename(id, renameInput.value)) closeWinRename();
      });
      q("rename-cancel")?.addEventListener("click", closeWinRename);
      renameInput?.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          if (this.commitRename(id, renameInput.value)) closeWinRename();
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeWinRename();
        }
      });
      q("close")?.addEventListener("click", () => this.closeNodeWindow(id));
      q("pause")?.addEventListener("click", () => {
        const paused = liveTogglePause(this.bridge, id);
        this.syncLiveState();
        this.updateNodeWindow(win, true);
        this.toast(paused ? "已暂停" : "已启动", "info");
      });
      q("takeall")?.addEventListener("click", () => {
        const r = takeAllMachineOutputs(this.bridge, this.currentDim, id);
        if (!r.ok) this.toast(r.msg ?? "取出失败", "err");
        else {
          this.syncLiveState();
          this.refreshBagPanel(true);
          this.updateNodeWindow(win, true);
          this.toast(r.msg ?? "已取出产物", "ok");
        }
      });
      q("sort")?.addEventListener("click", () => {
        const r = organizeLiveStorage(this.bridge, this.currentDim, id);
        if (!r.ok) this.toast(r.msg ?? "整理失败", "err");
        else {
          this.syncLiveState();
          this.updateNodeWindow(win, true);
          this.toast("已整理容器", "ok");
        }
      });
      q("pack")?.addEventListener("click", () => this.packNode(id));
      q("dismantle")?.addEventListener("click", () => this.confirmRemoval(id));
      q("recipe")?.addEventListener("click", () => {
        this.openNativeDialog(() => {
          if (this.bridge.factoryRecipePicker) this.bridge.factoryRecipePicker(id, false, false);
          else this.bridge.recipeDialog?.(id);
        });
      });
      q("cfg")?.addEventListener("click", () => {
        this.openNativeDialog(() => this.bridge.configDialog?.(id));
      });
      q("drawer")?.addEventListener("click", () => {
        this.openNativeDialog(() => this.bridge.drawerUpgradeDialog?.(id));
      });
      q("board2d")?.addEventListener("click", () => {
        this.close();
        focusBoard2D(this.bridge, id);
      });
      q("focus2d")?.addEventListener("click", () => {
        this.close();
        this.bridge.focusEntity?.(id);
      });
      q("circuit-apply")?.addEventListener("click", () => {
        const inp = q("circuit");
        const val = Number(inp?.value);
        if (!Number.isInteger(val) || val < 0 || val > 24) {
          this.toast("电路号须在 0–24 之间", "err");
          return;
        }
        this.bridge.attempt(() => {
          const cur = this.bridge.Game.node(id);
          if (this.bridge.Game.setCircuit) this.bridge.Game.setCircuit(id, val);
          else if (cur?.config) cur.config.circuit = val;
        });
        this.toast(`已设置编程电路 #${val}`, "ok");
        this.updateNodeWindow(win, true);
      });
      win.el.querySelectorAll("[data-pkey]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.dataset.pkey;
          this.openNativeDialog(() => {
            this.bridge.filterDialog?.(id, key);
            if (nm.entityKind === "container" && filterablePorts.some((p) => p.key === key && p.kind === "item")) {
              prioritizeContainerItems(this.bridge, id);
            }
          });
        });
      });
    }
    /** 原地增量更新单个悬浮窗体的进度、电量、流体条和物品格（零闪烁、多窗口互不干扰） */
    updateNodeWindow(win, force) {
      if (!this.scene) return;
      const id = win.id;
      const sc = this.scene;
      const m = sc.state.nodes.find((x) => x.id === id);
      const nm = sc.meta.get(id);
      if (!m || !nm) {
        this.closeNodeWindow(id);
        return;
      }
      const rawNode = this.bridge.Game.node(id);
      const isDevice = nm.entityKind === "device";
      const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
      const isItemContainer = !isDevice && !!itemDef.slots;
      const q = (role) => win.el.querySelector(`[data-role="${role}"]`);
      const titleEl = q("title");
      if (titleEl) {
        const baseName = itemDef.name || nm.spec.name;
        const nextTitle = nm.customLabel ? `${nm.customLabel} · ${baseName} (${id})` : baseName + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : "");
        if (titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;
      }
      const subEl = q("sub");
      if (subEl) text(subEl, `${id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${nm.statusText}`);
      if (isDevice) {
        let progressPct = 0;
        const jobs = this.bridge.Game.state.jobs;
        const active = jobs?.find((j) => j.machines?.includes(id)) ?? rawNode?.active;
        if (active && active.total > 0) {
          progressPct = Math.max(0, Math.min(100, (1 - active.remaining / active.total) * 100));
        } else if (typeof rawNode?.progress === "number") {
          progressPct = Math.max(0, Math.min(100, rawNode.progress * 100));
        }
        const pctEl = q("pct");
        const pctBar = q("pct-bar");
        if (pctEl) text(pctEl, `${progressPct.toFixed(0)}%`);
        if (pctBar) pctBar.style.width = `${progressPct}%`;
        const maxEu = this.bridge.Game.energyCapacity && rawNode && itemDef.voltage ? this.bridge.Game.energyCapacity(rawNode) : 0;
        const euWrap = q("eu-wrap");
        if (euWrap) {
          if (maxEu > 0) {
            euWrap.style.display = "";
            const euPct = Math.max(0, Math.min(100, (nm.energy || 0) / maxEu * 100));
            const euEl = q("eu");
            const euBar = q("eu-bar");
            if (euEl) text(euEl, `${Math.round(nm.energy)} / ${Math.round(maxEu)} EU`);
            if (euBar) euBar.style.width = `${euPct}%`;
          } else {
            euWrap.style.display = "none";
          }
        }
        const recEl = q("recipe-txt");
        if (win.orders && rawNode) win.orders.sync(rawNode);
        else if (recEl) this.syncRecipe(recEl, nm.lastRecipe);
        const pauseBtn = q("pause");
        if (pauseBtn) text(pauseBtn, rawNode?.paused ? "启动机器" : "暂停机器");
      }
      if (this.itemDrag?.active) return;
      const nodeCells = isItemContainer ? getDisplayCells(this.bridge, id, this.currentDim) : [];
      const inCells = isDevice ? machineRows(this.bridge, rawNode, "in") : [];
      const outCells = isDevice ? machineRows(this.bridge, rawNode, "out") : [];
      const fluidRows = Object.entries(nm.fluids).slice(0, 12);
      const mFluidSlots = isDevice && rawNode && this.bridge.Game.machineFluidSlots ? this.bridge.Game.machineFluidSlots(rawNode)?.slots ?? [] : [];
      const contentSig = this.lastItemQuery + "|" + JSON.stringify([
        nodeCells,
        inCells,
        outCells,
        fluidRows,
        mFluidSlots
      ]);
      if (!force && contentSig === win.lastItemsSig) return;
      win.lastItemsSig = contentSig;
      const fSec = q("fluids-sec");
      const fEl = q("fluids");
      const isTank = !isDevice && !!itemDef.volume;
      const tankCap = isTank && rawNode && this.bridge.Game.fluidStorageInfo ? this.bridge.Game.fluidStorageInfo(rawNode).capacity : itemDef.volume || 16e3;
      if (fSec && fEl) {
        const fluids = mFluidSlots.length ? mFluidSlots.map((s, slot) => ({ ...s, slot })) : isTank && !fluidRows.length ? [{ fluid: "", n: 0, capacity: tankCap }] : fluidRows.map(([fluid, n]) => ({ fluid, n, capacity: tankCap }));
        fSec.style.display = fluids.length ? "" : "none";
        syncFluids(fEl, this.bridge, id, fluids, false, isTank);
      }
      if (isItemContainer) {
        const iTitle = q("items-title");
        const iEl = q("items");
        const used = this.bridge.Game.storage?.(id, this.currentDim)?.used ?? nodeCells.filter((r) => r.cell).length;
        if (iTitle) text(iTitle, `容器格子（${used} / ${itemDef.slots}）`);
        syncGrid(iEl, this.bridge, id, nodeCells, this.lastItemQuery.trim());
      } else if (isDevice) {
        const inEl = q("in");
        const outEl = q("out");
        syncGrid(inEl, this.bridge, id, inCells, this.lastItemQuery.trim(), "in");
        syncGrid(outEl, this.bridge, id, outCells, this.lastItemQuery.trim(), "out");
      }
    }
    /** 与 GTIdle 原版一致的维度图标（主世界草方块 / 下界地狱岩 / 花园传送门 / 末地石 / 月球火箭） */
    dimIconHtml(dimId) {
      if (dimId === "overworld") {
        if (this.bridge.tabItemIcon) return this.bridge.tabItemIcon("world");
      } else if (dimId === "nether" || dimId === "end") {
        if (this.bridge.dimensionBlockIcon) return this.bridge.dimensionBlockIcon(dimId);
        if (this.bridge.tabItemIcon) return this.bridge.tabItemIcon(dimId);
      } else if (dimId === "garden" || /^garden\d+$/.test(dimId)) {
        if (this.bridge.itemImage) return this.bridge.itemImage("gardenPortal");
      } else if (dimId === "moon") {
        if (this.bridge.itemImage) return this.bridge.itemImage("rocket");
      }
      return "";
    }
    renderDimButtons() {
      if (!this.scene) return;
      const visiting = this.getMpAdapter()?.getVisitingBanner?.() ?? null;
      const dims = visiting ? [null, ...this.scene.dims] : this.scene.dims;
      rows(this.dimsEl, dims, (d) => d ? `dim:${d.id}` : "visit", (d) => {
        const btn = document.createElement("button");
        btn.type = "button";
        if (d) {
          btn.className = "gt3d-btn gt3d-dim-btn";
          btn.dataset.dim = d.id;
          btn.insertAdjacentHTML("afterbegin", this.dimIconHtml(d.id));
          btn.append(document.createElement("span"));
        } else {
          btn.className = "gt3d-btn active";
          btn.id = "gt3d-leave-visit";
          btn.style.background = "rgba(28,58,42,0.92)";
        }
        btn.addEventListener("click", () => {
          this.getMpAdapter()?.onLeaveVisiting?.();
          if (d) this.switchToDimension(d.id, null);
          else this.rebuildFromLive(true);
        });
        return btn;
      }, (btn, d) => {
        if (d) {
          btn.classList.toggle("active", !visiting && d.id === this.currentDim);
          text(btn.lastElementChild, `${d.label} (${d.count})`);
        } else if (visiting) {
          btn.style.borderColor = visiting.color;
          text(btn, `🌿 正在参观 ${visiting.ownerName} 的${visiting.label} · 点击返回`);
        }
      });
    }
    toggleDiag(force) {
      this.diagOpen = force !== void 0 ? force : !this.diagOpen;
      this.diagEl.classList.toggle("open", this.diagOpen);
      this.diagBtnEl.classList.toggle("active", this.diagOpen);
      if (this.diagOpen) {
        this.lastDiagSig = "";
        this.refreshDiagnostics(true);
      }
    }
    toggleChangelog(force) {
      this.changelogOpen = force !== void 0 ? force : !this.changelogOpen;
      this.changelogMaskEl.classList.toggle("open", this.changelogOpen);
      this.verBtnEl.classList.toggle("active", this.changelogOpen);
    }
    closeConfirmDialog() {
      this.confirmOpen = false;
      this.confirmMaskEl.classList.remove("open");
      this.confirmMaskEl.innerHTML = "";
    }
    /** 液体容器丢弃入口：优先调用 GTIdle 原生 fluidDiscardDialog（浮在 3D 上方），不可用时退回内置二次确认弹窗 */
    openFluidDiscard(fluidId, containerId) {
      if (this.bridge.fluidDiscardDialog) {
        this.bridge.ui.invDim = this.currentDim;
        this.bridge.ui.dim = this.currentDim;
        this.bridge.Game.setDimension?.(this.currentDim);
        this.openNativeDialog(() => this.bridge.fluidDiscardDialog(fluidId, containerId));
        return;
      }
      const c = this.bridge.Game.storageEntity?.(containerId);
      const avail = c?.fluids?.[fluidId] ?? 0;
      if (!(avail > 0)) {
        this.toast("该储罐中没有该流体", "info");
        return;
      }
      const name = this.itemLabel(fluidId);
      this.confirmOpen = true;
      this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认丢弃 ${this.esc(name)}</h3>
        <p>仅丢弃储罐 <b>#${this.esc(containerId.slice(1))}</b> 内的流体（当前 <b>${Math.floor(avail)} mB</b>）。此操作不可撤销。</p>
        <div class="gt3d-confirm-qty">
          <input type="number" class="gt3d-num-input" id="gt3d-cf-qty" min="1" max="${Math.floor(avail)}" step="1" value="${Math.floor(avail)}" />
          <button type="button" class="gt3d-btn" id="gt3d-cf-all">全部</button>
        </div>
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">确认丢弃</button>
        </div>
      </div>
    `;
      this.confirmMaskEl.classList.add("open");
      let useAll = true;
      const qtyInp = this.confirmMaskEl.querySelector("#gt3d-cf-qty");
      qtyInp.addEventListener("input", () => {
        useAll = false;
      });
      qtyInp.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape") this.closeConfirmDialog();
      });
      this.confirmMaskEl.querySelector("#gt3d-cf-all").addEventListener("click", () => {
        useAll = true;
        qtyInp.value = String(Math.floor(avail));
      });
      this.confirmMaskEl.querySelector("#gt3d-cf-cancel").addEventListener("click", () => this.closeConfirmDialog());
      this.confirmMaskEl.querySelector("#gt3d-cf-ok").addEventListener("click", () => {
        const amt = useAll ? "all" : Number(qtyInp.value);
        const res = discardContainerFluid(this.bridge, this.currentDim, containerId, fluidId, amt);
        this.closeConfirmDialog();
        if (!res.ok) {
          this.toast(res.msg ?? "丢弃流体失败", "err");
          return;
        }
        this.syncLiveState();
        this.refreshAllNodeWindows(true);
        this.refreshInspector(true);
        this.toast(`已丢弃 ${name}`, "ok");
      });
    }
    /** 物品拖入垃圾桶后的二次确认弹窗（支持确认/调整丢弃数量，防止误丢贵重物品或带液桶） */
    openItemDiscardConfirm(src, defaultCount) {
      const name = this.itemLabel(src.item);
      const ent = src.entity ? this.bridge.Game.storageEntity?.(src.entity) : null;
      const bucketContent = ent?.content;
      const bucketNote = bucketContent && bucketContent.n > 0 ? `（桶内 <b>${Math.floor(bucketContent.n)} mB ${this.esc(this.itemLabel(bucketContent.id))}</b> 也会一并永久销毁）` : "";
      const maxN = Math.max(1, src.n);
      const initN = Math.max(1, Math.min(maxN, defaultCount));
      const canPickQty = !src.entity && maxN > 1;
      this.confirmOpen = true;
      this.confirmMaskEl.innerHTML = `
      <div class="gt3d-confirm-box">
        <h3>确认丢弃物品？</h3>
        <p>即将永久丢弃 <b>${this.esc(name)}</b> × <b id="gt3d-cf-preview-n">${initN}</b>${bucketNote}。丢弃后无法找回。</p>
        ${canPickQty ? `
          <div class="gt3d-confirm-qty">
            <input type="number" class="gt3d-num-input" id="gt3d-cf-qty" min="1" max="${maxN}" step="1" value="${initN}" />
            <button type="button" class="gt3d-btn" id="gt3d-cf-half">半组</button>
            <button type="button" class="gt3d-btn" id="gt3d-cf-all">整格(${maxN})</button>
          </div>
        ` : ""}
        <div class="gt3d-confirm-acts">
          <button type="button" class="gt3d-btn" id="gt3d-cf-cancel">取消</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-cf-ok">确认永久丢弃</button>
        </div>
      </div>
    `;
      this.confirmMaskEl.classList.add("open");
      const qtyInp = this.confirmMaskEl.querySelector("#gt3d-cf-qty");
      const previewN = this.confirmMaskEl.querySelector("#gt3d-cf-preview-n");
      const syncPreview = () => {
        if (qtyInp && previewN) {
          const v = Math.max(1, Math.min(maxN, Math.floor(Number(qtyInp.value) || 1)));
          previewN.textContent = String(v);
        }
      };
      qtyInp?.addEventListener("input", syncPreview);
      qtyInp?.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape") this.closeConfirmDialog();
      });
      this.confirmMaskEl.querySelector("#gt3d-cf-half")?.addEventListener("click", () => {
        if (qtyInp) {
          qtyInp.value = String(Math.ceil(maxN / 2));
          syncPreview();
        }
      });
      this.confirmMaskEl.querySelector("#gt3d-cf-all")?.addEventListener("click", () => {
        if (qtyInp) {
          qtyInp.value = String(maxN);
          syncPreview();
        }
      });
      this.confirmMaskEl.querySelector("#gt3d-cf-cancel").addEventListener("click", () => this.closeConfirmDialog());
      const okBtn = this.confirmMaskEl.querySelector("#gt3d-cf-ok");
      okBtn.addEventListener("click", () => {
        const want = qtyInp ? Math.max(1, Math.min(maxN, Math.floor(Number(qtyInp.value) || 1))) : initN;
        const res = discardTransferSource(this.bridge, this.currentDim, src, want);
        this.closeConfirmDialog();
        if (!res.ok) {
          this.toast(res.msg ?? "丢弃失败", "err");
          return;
        }
        this.syncLiveState();
        this.refreshBagPanel(true);
        this.refreshAllNodeWindows(true);
        this.refreshInspector(true);
        this.toast(`已丢弃 ${name} × ${want}`, "ok");
      });
    }
    renderChangelogBody(container) {
      container.innerHTML = PLUGIN_CHANGELOG.map((entry, idx) => `
      <section class="gt3d-cl-entry ${idx === 0 ? "current" : ""}">
        <div class="gt3d-cl-ver-row">
          <span class="gt3d-cl-ver">v${entry.version}</span>
          ${idx === 0 ? '<span class="gt3d-cl-cur">当前版本</span>' : ""}
          <span class="gt3d-cl-date">${entry.date}</span>
        </div>
        <ul class="gt3d-cl-list">
          ${entry.highlights.map((item) => `<li>${item}</li>`).join("")}
        </ul>
      </section>
    `).join("");
    }
    flyToNode(id) {
      if (!this.scene || !this.renderer) return;
      const m = this.scene.state.nodes.find((x) => x.id === id);
      if (!m) return;
      const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
      this.setSelection([m.id]);
      this.renderer.center = [m.x + sp.w / 2, m.y + sp.d / 2];
      this.renderer.updateCamera();
      this.needsRebuild = true;
    }
    renderSearchDropdown(open) {
      if (!open || !this.scene) {
        this.searchDropEl.classList.remove("open");
        return;
      }
      const fq = this.lastMachineQuery.trim();
      if (!fq) {
        this.searchDropEl.classList.remove("open");
        return;
      }
      const sc = this.scene;
      const lowQ = fq.toLowerCase();
      const groupMatches = getLiveBoardGroups(this.bridge, this.currentDim).filter((g) => {
        if (g.name.toLowerCase().includes(lowQ)) return true;
        const scFn = this.bridge.Search?.score;
        return typeof scFn === "function" ? scFn(fq, g.name) > 0 : false;
      }).slice(0, 8);
      const matches = sc.state.nodes.filter((n) => {
        const nm = sc.meta.get(n.id);
        return nm ? matchesNodeQuery(this.bridge, nm, fq) : false;
      }).slice(0, 24);
      const groupHtml = groupMatches.map((g) => `
      <div class="gt3d-item" data-sgroup="${this.esc(g.id)}" style="border-left-color:${this.esc(g.color)}">
        <span style="display:inline-flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
          <span class="gt3d-zone-dot" style="--zc:${this.esc(g.color)}"></span>
          <b>编组</b> ${this.esc(g.name)}
        </span>
        <span class="cnt">${g.members.length} 台</span>
      </div>
    `).join("");
      const nodeHtml = matches.map((m) => {
        const nm = sc.meta.get(m.id);
        const base = this.itemLabel(nm.gtType) || nm.spec.name;
        const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
        const warn = m.status === "no-power" || m.status === "output-full" || m.status === "no-input";
        return `<div class="gt3d-item ${warn ? "warn" : ""}" data-sdrop="${m.id}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <span class="cnt">${this.esc(m.id)}</span>
          </div>`;
      }).join("");
      this.searchDropEl.innerHTML = groupHtml || nodeHtml ? groupHtml + nodeHtml : '<div class="gt3d-hint" style="margin:4px">当前维度无匹配编组或机器</div>';
      this.searchDropEl.querySelectorAll("[data-sgroup]").forEach((el) => {
        el.addEventListener("click", () => {
          this.flyToGroup(el.dataset.sgroup);
          this.searchDropEl.classList.remove("open");
          if (this.mobileSearchOpen) this.setMobileMachineSearchOpen(false);
        });
      });
      this.searchDropEl.querySelectorAll("[data-sdrop]").forEach((el) => {
        el.addEventListener("click", () => {
          this.flyToNode(el.dataset.sdrop);
          this.searchDropEl.classList.remove("open");
          if (this.mobileSearchOpen) this.setMobileMachineSearchOpen(false);
        });
      });
      this.searchDropEl.classList.add("open");
    }
    refreshHUD() {
      if (!this.scene) return;
      const sc = this.scene;
      const dimLabel = sc.dims.find((d) => d.id === sc.dim)?.label ?? sc.dim;
      text(this.statPowerEl.firstElementChild, dimLabel);
      text(this.statPowerEl.lastElementChild, ` · ${sc.stats.nodes} 机 · ${sc.stats.wires} 线`);
      let issueCount = 0;
      for (const m of sc.state.nodes) {
        const nm = sc.meta.get(m.id);
        if (nm?.entityKind !== "device") continue;
        if (m.status === "no-power" || m.status === "output-full" || m.status === "no-input") issueCount++;
      }
      text(this.diagBadgeEl, issueCount > 0 ? String(issueCount) : "");
      if (this.diagOpen) this.refreshDiagnostics(false);
    }
    /** 二级诊断面板渲染（仅在用户点开「诊断」时更新）：按需展示异常告警 / 高扇出枢纽 / 3D 管网指标 */
    refreshDiagnostics(force) {
      if (!this.diagOpen || !this.scene) return;
      const sc = this.scene;
      if (this.diagTab === "network") {
        const rm = this.routeMetrics;
        const sig2 = `net|${sc.dim}|${sc.stats.nodes}|${sc.stats.wires}|${rm.totalVoxels}|${rm.elevatedWires}|${rm.collisions}|${this.routeMs}|${this.renderer?.mezzanine}`;
        if (!force && sig2 === this.lastDiagSig) return;
        this.lastDiagSig = sig2;
        this.diagBodyEl.innerHTML = `
        <div class="gt3d-row"><span>已部署建筑 / 容器</span><span>${sc.stats.nodes}</span></div>
        <div class="gt3d-row"><span>多方块数量</span><span>${sc.stats.multiblocks}</span></div>
        <div class="gt3d-row"><span>逻辑连线数</span><span>${sc.stats.wires}</span></div>
        <div class="gt3d-row"><span>覆盖区块（16×16）</span><span>${sc.stats.chunks}</span></div>
        <div class="gt3d-row"><span>3D 路径总体素</span><span>${rm.totalVoxels}</span></div>
        <div class="gt3d-row"><span>跨层立交管线</span><span>${rm.elevatedWires}</span></div>
        <div class="gt3d-row"><span>3D 碰撞体素</span><span style="color:${rm.collisions ? "#e05a5a" : "#4fc98a"}">${rm.collisions}</span></div>
        <div class="gt3d-row"><span>回退软碰撞管线</span><span>${rm.fallbackWires}</span></div>
        <div class="gt3d-row"><span>本次 3D 路由耗时</span><span>${this.routeMs} ms</span></div>
        <div class="gt3d-actions" style="margin-top:6px">
          <button type="button" class="gt3d-btn" id="gt3d-diag-mezz">${this.renderer?.mezzanine ? "关闭夹层透视 (U)" : "开启夹层透视 (U)"}</button>
          <button type="button" class="gt3d-btn" id="gt3d-diag-reroute">重新计算 3D 路由</button>
        </div>
      `;
        this.diagBodyEl.querySelector("#gt3d-diag-mezz")?.addEventListener("click", () => {
          if (!this.renderer) return;
          this.renderer.mezzanine = !this.renderer.mezzanine;
          this.needsRebuild = true;
          this.refreshDiagnostics(true);
        });
        this.diagBodyEl.querySelector("#gt3d-diag-reroute")?.addEventListener("click", () => {
          if (this.scene) this.routeCache.delete(this.scene.dim);
          this.pathsDirty = true;
          this.computeRoutes();
          this.needsRebuild = true;
          this.refreshDiagnostics(true);
          this.toast(`已重新计算 3D 路由（${this.routeMs} ms）`, "ok");
        });
        return;
      }
      if (this.diagTab === "hubs") {
        const deg = /* @__PURE__ */ new Map();
        for (const w of sc.state.wires) {
          deg.set(w.a, (deg.get(w.a) ?? 0) + 1);
          deg.set(w.b, (deg.get(w.b) ?? 0) + 1);
        }
        const hubs = [...deg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
        const sig2 = "hubs|" + hubs.map(([id, c]) => `${id}:${c}`).join(",");
        if (!force && sig2 === this.lastDiagSig) return;
        this.lastDiagSig = sig2;
        this.diagBodyEl.innerHTML = hubs.length ? `<div class="gt3d-list">${hubs.map(([id, cnt]) => {
          const nm = sc.meta.get(id);
          const base = nm ? this.itemLabel(nm.gtType) || nm.spec.name : id;
          const disp = nm?.customLabel ? `${nm.customLabel} (${base})` : base;
          return `<div class="gt3d-item" data-dnode="${id}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
              <span class="cnt">${cnt} 线</span>
            </div>`;
        }).join("")}</div>` : '<div class="gt3d-hint">当前维度暂无连线</div>';
        this.diagBodyEl.querySelectorAll("[data-dnode]").forEach((el) => {
          el.addEventListener("click", () => this.flyToNode(el.dataset.dnode));
        });
        return;
      }
      const groups = [
        { title: "缺电 / 过载跳闸", cls: "err", ids: [] },
        { title: "输出满 / 流体槽满", cls: "warn", ids: [] },
        { title: "缺料 / 等待输入", cls: "warn", ids: [] },
        { title: "已暂停", cls: "paused", ids: [] }
      ];
      for (const m of sc.state.nodes) {
        const nm = sc.meta.get(m.id);
        if (nm?.entityKind !== "device") continue;
        if (m.status === "no-power") groups[0].ids.push(m.id);
        else if (m.status === "output-full") groups[1].ids.push(m.id);
        else if (m.status === "no-input") groups[2].ids.push(m.id);
        else if (m.status === "off") groups[3].ids.push(m.id);
      }
      const sig = "issues|" + groups.map((g) => g.ids.map((id) => `${id}:${sc.meta.get(id)?.statusText}`).join(",")).join(";");
      if (!force && sig === this.lastDiagSig) return;
      this.lastDiagSig = sig;
      const nonEmpty = groups.filter((g) => g.ids.length > 0);
      if (!nonEmpty.length) {
        this.diagBodyEl.innerHTML = '<div class="gt3d-hint" style="color:#7ee2a8">本维度所有设备状态正常，无异常告警。</div>';
        return;
      }
      this.diagBodyEl.innerHTML = nonEmpty.map((g) => `
      <div>
        <div class="gt3d-diag-group"><span>${g.title}</span><span>${g.ids.length} 台</span></div>
        <div class="gt3d-list">${g.ids.slice(0, 20).map((id) => {
        const nm = sc.meta.get(id);
        const base = this.itemLabel(nm.gtType) || nm.spec.name;
        const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
        return `<div class="gt3d-item ${g.cls}" data-dnode="${id}" title="${this.esc(nm.statusText)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <span class="cnt" style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(nm.statusText)}</span>
          </div>`;
      }).join("")}</div>
      </div>
    `).join("");
      this.diagBodyEl.querySelectorAll("[data-dnode]").forEach((el) => {
        el.addEventListener("click", () => this.flyToNode(el.dataset.dnode));
      });
    }
    esc(s) {
      return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    itemLabel(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    /** 将 3D 场景中的自定义命名、唯一 ID 与产线编组标牌投影到画布覆盖层（仅显示在视口内，节点池复用零抖动） */
    updateMapLabels() {
      if (!this.renderer || !this.scene) return;
      const sc = this.scene;
      const rect = this.canvasEl.getBoundingClientRect();
      const cw = rect.width, ch = rect.height;
      if (cw <= 0 || ch <= 0) return;
      const preview = this.renderer.movePreview;
      const previewMap = /* @__PURE__ */ new Map();
      if (preview) {
        if (preview.nodes?.length) {
          for (const n of preview.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
        } else {
          previewMap.set(preview.id, { x: preview.x, y: preview.y });
        }
      }
      const activeIds = /* @__PURE__ */ new Set();
      for (const m of sc.state.nodes) {
        const nm = sc.meta.get(m.id);
        if (!nm) continue;
        const isPortal = nm.gtType === "portal" || nm.gtType === "gardenPortal";
        const portalDest = isPortal ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
        const hasName = this.showNames && !!nm.customLabel;
        const hasId = this.showIds;
        if (!hasName && !hasId && !portalDest) continue;
        const mp2 = previewMap.get(m.id);
        const gx = mp2 ? mp2.x : m.x;
        const gy = mp2 ? mp2.y : m.y;
        const sp = nm.spec;
        const pt = this.renderer.worldToScreen(gx + sp.w / 2, gy + sp.d / 2, sp.h + 0.15);
        const lx = pt.x - rect.left;
        const ly = pt.y - rect.top;
        if (lx < -180 || lx > cw + 180 || ly < -40 || ly > ch + 40) continue;
        activeIds.add(m.id);
        let el = this.labelEls.get(m.id);
        if (!el) {
          el = document.createElement("div");
          el.className = "gt3d-tag";
          this.labelsEl.appendChild(el);
          this.labelEls.set(m.id, el);
        }
        const portalText = portalDest ? `${portalDest.isGarden ? "🌿" : "🌀"} → ${portalDest.ownerName ? `${portalDest.ownerName}·` : ""}${portalDest.dimLabel} (${portalDest.wx}, ${portalDest.wy})` : "";
        const contentKey = `${hasName ? nm.customLabel : ""}|${hasId ? m.id : ""}|${portalText}`;
        if (el.dataset.k !== contentKey) {
          el.dataset.k = contentKey;
          const parts2 = [];
          if (portalText) parts2.push(`<span>${this.esc(portalText)}</span>`);
          if (hasName) parts2.push(`<span>${this.esc(nm.customLabel)}</span>`);
          if (hasId) parts2.push(`<span class="tid">${this.esc(m.id)}</span>`);
          el.innerHTML = parts2.join("");
        }
        el.classList.toggle("portal", !!portalDest);
        el.classList.toggle("garden", !!portalDest?.isGarden);
        el.classList.toggle("named", hasName && !portalDest);
        el.classList.toggle("selected", m.id === this.selectedId || this.selectedIds.has(m.id) || previewMap.has(m.id));
        el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
      }
      for (const [id, el] of this.labelEls) {
        if (!activeIds.has(id)) {
          el.remove();
          this.labelEls.delete(id);
        }
      }
      const activeZones = /* @__PURE__ */ new Set();
      if (this.showGroups && this.groupBounds.length > 0) {
        for (const gb of this.groupBounds) {
          const pt = this.renderer.worldToScreen(gb.anchorX, gb.anchorY, 0.08);
          const lx = pt.x - rect.left;
          const ly = pt.y - rect.top;
          if (lx < -140 || lx > cw + 140 || ly < -40 || ly > ch + 40) continue;
          const gid = gb.group.id;
          activeZones.add(gid);
          let el = this.zoneTagEls.get(gid);
          if (!el) {
            const btn = document.createElement("button");
            btn.type = "button";
            el = btn;
            el.className = "gt3d-zone-tag";
            el.title = "单击选中编组全部成员与关联管线；双击编辑编组";
            el.dataset.gid = gid;
            el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
            el.addEventListener("click", (ev) => {
              ev.stopPropagation();
              const cur = this.groupBounds.find((x) => x.group.id === gid);
              if (cur) this.setSelection(cur.memberIds);
            });
            el.addEventListener("dblclick", (ev) => {
              ev.stopPropagation();
              const cur = this.groupBounds.find((x) => x.group.id === gid);
              if (cur) {
                this.editingGroupId = gid;
                this.setSelection(cur.memberIds);
              }
            });
            this.labelsEl.appendChild(el);
            this.zoneTagEls.set(gid, el);
          }
          const isSel = gb.memberIds.length > 0 && gb.memberIds.every((id) => this.selectedIds.has(id));
          const contentKey = `${gb.group.name}|${gb.group.color}|${gb.memberIds.length}`;
          if (el.dataset.k !== contentKey) {
            el.dataset.k = contentKey;
            el.style.setProperty("--zc", gb.group.color);
            el.innerHTML = `<span class="gt3d-zone-dot"></span><span>${this.esc(gb.group.name)}</span><span class="gt3d-zone-cnt">· ${gb.memberIds.length}</span>`;
          }
          el.classList.toggle("selected", isSel);
          el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
        }
      }
      for (const [gid, el] of this.zoneTagEls) {
        if (!activeZones.has(gid)) {
          el.remove();
          this.zoneTagEls.delete(gid);
        }
      }
      const mp = this.getMpAdapter();
      const effectiveDim = this.scene.dim;
      const activeChunks = /* @__PURE__ */ new Set();
      if (mp?.getChunkBadges) {
        for (const b of mp.getChunkBadges(effectiveDim)) {
          const pt = this.renderer.worldToScreen(b.cx * 16 + 8, b.cy * 16 + 0.4, 0.12);
          const lx = pt.x - rect.left;
          const ly = pt.y - rect.top;
          if (lx < -160 || lx > cw + 160 || ly < -40 || ly > ch + 40) continue;
          activeChunks.add(b.key);
          let el = this.mpChunkEls.get(b.key);
          if (!el) {
            el = document.createElement("div");
            el.className = "gt3d-mp-chunk-tag";
            this.labelsEl.appendChild(el);
            this.mpChunkEls.set(b.key, el);
          }
          const k = `${b.ownerName}|${b.color}|${b.online}|${b.isSelf}`;
          if (el.dataset.k !== k) {
            el.dataset.k = k;
            el.style.setProperty("--mc", b.color);
            el.innerHTML = `<span class="dot ${b.online ? "on" : ""}"></span><span>${this.esc(b.ownerName)}${b.isSelf ? " (你)" : ""}</span><span class="ck">[${b.cx},${b.cy}]</span>`;
          }
          el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-100%)`;
        }
      }
      for (const [k, el] of this.mpChunkEls) {
        if (!activeChunks.has(k)) {
          el.remove();
          this.mpChunkEls.delete(k);
        }
      }
      const activeCursors = /* @__PURE__ */ new Set();
      if (mp?.getRemoteCursors) {
        const nowF = performance.now();
        for (const c of mp.getRemoteCursors(effectiveDim)) {
          let sm = this.mpCursorSmooth.get(c.playerId);
          if (!sm || Math.hypot(c.wx - sm.wx, c.wy - sm.wy) > 28) {
            sm = { wx: c.wx, wy: c.wy, lastFrame: nowF };
            this.mpCursorSmooth.set(c.playerId, sm);
          } else {
            const dt = Math.min(0.08, Math.max(1e-3, (nowF - sm.lastFrame) * 1e-3));
            const alpha = 1 - Math.exp(-dt * 26);
            sm.wx += (c.wx - sm.wx) * alpha;
            sm.wy += (c.wy - sm.wy) * alpha;
            sm.lastFrame = nowF;
          }
          const pt = this.renderer.worldToScreen(sm.wx, sm.wy, 0.25);
          const lx = pt.x - rect.left;
          const ly = pt.y - rect.top;
          if (lx < -100 || lx > cw + 100 || ly < -40 || ly > ch + 40) continue;
          activeCursors.add(c.playerId);
          let el = this.mpCursorEls.get(c.playerId);
          if (!el) {
            el = document.createElement("div");
            el.className = "gt3d-mp-cursor";
            this.labelsEl.appendChild(el);
            this.mpCursorEls.set(c.playerId, el);
          }
          const kind = c.kind === "viewport" ? "viewport" : "pointer";
          const k = `${c.name}|${c.color}|${kind}`;
          if (el.dataset.k !== k) {
            el.dataset.k = k;
            el.style.setProperty("--mc", c.color);
            el.classList.toggle("viewport", kind === "viewport");
            if (kind === "viewport") {
              el.innerHTML = `<svg class="vp-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="rgba(10,16,24,0.45)" stroke="${this.esc(c.color)}" stroke-width="2" stroke-dasharray="4 2"/><circle cx="12" cy="12" r="2.4" fill="${this.esc(c.color)}" stroke="#fff" stroke-width="1"/><path d="M12 1.5V5.2M12 18.8V22.5M1.5 12H5.2M18.8 12H22.5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg><span class="nm">📱 ${this.esc(c.name)}</span>`;
            } else {
              el.innerHTML = `<svg class="ptr-svg" viewBox="0 0 18 22" aria-hidden="true"><path d="M1.5 1.5L1.5 17.5L5.8 13.5L8.9 20L11.5 18.8L8.4 12.3L14.5 12.1L1.5 1.5Z" fill="${this.esc(c.color)}" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="nm">${this.esc(c.name)}</span>`;
            }
          }
          el.style.transform = kind === "viewport" ? `translate(${Math.round(lx - 11)}px,${Math.round(ly - 11)}px)` : `translate(${Math.round(lx - 1)}px,${Math.round(ly - 1)}px)`;
        }
      }
      for (const [k, el] of this.mpCursorEls) {
        if (!activeCursors.has(k)) {
          el.remove();
          this.mpCursorEls.delete(k);
          this.mpCursorSmooth.delete(k);
        }
      }
      const activeSelBadges = /* @__PURE__ */ new Set();
      if (mp?.getRemoteCursors) {
        const byNode = /* @__PURE__ */ new Map();
        for (const c of mp.getRemoteCursors(effectiveDim)) {
          if (!c.selectedId) continue;
          const list = byNode.get(c.selectedId) ?? [];
          list.push({ name: c.name, color: c.color });
          byNode.set(c.selectedId, list);
        }
        for (const [nodeId, peers] of byNode) {
          const node = sc.state.nodes.find((n) => n.id === nodeId);
          if (!node) continue;
          const sp = sc.meta.get(nodeId)?.spec ?? { w: 1, d: 1, h: 1 };
          const pt = this.renderer.worldToScreen(node.x + sp.w * 0.88, node.y + sp.d * 0.18, sp.h + 0.22);
          const lx = pt.x - rect.left;
          const ly = pt.y - rect.top;
          if (lx < -140 || lx > cw + 140 || ly < -40 || ly > ch + 40) continue;
          activeSelBadges.add(nodeId);
          let el = this.mpSelBadgeEls.get(nodeId);
          if (!el) {
            el = document.createElement("div");
            el.className = "gt3d-mp-sel-badges";
            this.labelsEl.appendChild(el);
            this.mpSelBadgeEls.set(nodeId, el);
          }
          const sig = peers.map((p) => `${p.name}:${p.color}`).join("|");
          if (el.dataset.k !== sig) {
            el.dataset.k = sig;
            el.innerHTML = peers.map((p) => `<span class="gt3d-mp-sel-pill" style="--mc:${this.esc(p.color)}"><i></i>${this.esc(p.name)}</span>`).join("");
          }
          el.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-15%,-100%)`;
        }
      }
      for (const [k, el] of this.mpSelBadgeEls) {
        if (!activeSelBadges.has(k)) {
          el.remove();
          this.mpSelBadgeEls.delete(k);
        }
      }
      const activeFences = /* @__PURE__ */ new Set();
      if (mp?.getFenceExpandButtons && this.mode === "chunk") {
        for (const fb of mp.getFenceExpandButtons(effectiveDim)) {
          const pt = this.renderer.worldToScreen(fb.wx, fb.wy, 0.72);
          const lx = pt.x - rect.left;
          const ly = pt.y - rect.top;
          if (lx < -40 || lx > cw + 40 || ly < -40 || ly > ch + 40) continue;
          activeFences.add(fb.key);
          let btn = this.mpFenceBtnEls.get(fb.key);
          if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "gt3d-mp-fence-btn";
            btn.textContent = "+";
            const cx = fb.cx, cy = fb.cy;
            btn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
            btn.addEventListener("click", (ev) => {
              ev.stopPropagation();
              this.selectedId = null;
              this.selectedIds.clear();
              this.getMpAdapter()?.onSelectFenceChunk?.(this.currentDim, cx, cy);
              if (window.innerWidth <= 820) this.setMobileSheetOpen(true);
              this.syncGroupZones();
              this.refreshInspector(true);
              this.needsRebuild = true;
            });
            this.labelsEl.appendChild(btn);
            this.mpFenceBtnEls.set(fb.key, btn);
          }
          if (btn.title !== fb.title) btn.title = fb.title;
          btn.classList.toggle("selected", fb.selected);
          text(btn, fb.selected ? "🧱 建造" : "+");
          btn.style.transform = `translate(${Math.round(lx)}px,${Math.round(ly)}px) translate(-50%,-50%)`;
        }
      }
      for (const [k, el] of this.mpFenceBtnEls) {
        if (!activeFences.has(k)) {
          el.remove();
          this.mpFenceBtnEls.delete(k);
        }
      }
    }
    /** 解析任意传送门（自己或邻居的下界门/花园门）的目标世界名称与精确落地坐标 */
    resolvePortalDest(nodeId, nm, dim) {
      if (nm.gtType !== "portal" && nm.gtType !== "gardenPortal") return null;
      const mpDest = this.getMpAdapter()?.getPortalDestination?.(nodeId, dim);
      if (mpDest) return mpDest;
      const rawDev = this.bridge.Game.state.devices.find((d) => d.id === nodeId);
      if (!rawDev) return null;
      if (nm.gtType === "gardenPortal") {
        const gDim = rawDev.garden;
        if (!gDim) return null;
        const label = this.bridge.Game.dimensions?.().find((d) => d.id === gDim)?.name || gDim;
        return { dim: gDim, dimLabel: label, wx: 0, wy: 0, isGarden: true };
      }
      const targetDim = rawDev.portal?.peerDim || (dim === "nether" ? "overworld" : "nether");
      const dimLabel = this.bridge.Game.dimensions?.().find((d) => d.id === targetDim)?.name || (targetDim === "nether" ? "下界" : targetDim === "overworld" ? "主世界" : targetDim);
      const peerId = rawDev.portal?.peer;
      const pos = peerId ? this.bridge.Game.state.positions?.[`connection:${targetDim}:${peerId}`] : void 0;
      const localCell = pos ? pxToCell(pos.x, pos.y) : { x: 0, y: 0 };
      const off = this.getMpAdapter()?.getLocalOffset?.(targetDim) ?? { gx: 0, gy: 0 };
      return { dim: targetDim, dimLabel, wx: localCell.x + off.gx, wy: localCell.y + off.gy, isGarden: targetDim === "garden" || /^garden\d+$/.test(targetDim) };
    }
    /** Only switch the inspector body when its structure changes. Keep the mobile handle mounted. */
    mountInspector(signature, markup2) {
      for (const child of Array.from(this.inspectorEl.childNodes)) {
        if (!(child instanceof Element && child.classList.contains("gt3d-mob-sheet-bar"))) child.remove();
      }
      this.inspectorEl.insertAdjacentHTML("beforeend", markup2);
      this.lastInspectorSig = signature;
    }
    updateInspectorReadings(status, energy, recipe) {
      text(this.inspectorEl.querySelector("[data-reading=status]"), status);
      const eu = this.inspectorEl.querySelector("[data-reading=eu]");
      eu.style.display = energy > 0 ? "" : "none";
      text(eu.lastElementChild, `${Math.round(energy)} EU`);
      this.syncRecipe(this.inspectorEl.querySelector("[data-reading=recipe]"), recipe);
    }
    updateInspectorList(role, entries, unit = "") {
      const list = this.inspectorEl.querySelector(`[data-list="${role}"]`);
      list.parentElement.style.display = entries.length ? "" : "none";
      rows(list, entries, ([id]) => id, () => {
        const row = document.createElement("div");
        row.className = "gt3d-row";
        row.append(document.createElement("span"), document.createElement("span"));
        return row;
      }, (row, [id, count]) => {
        text(row.firstElementChild, this.itemLabel(id));
        text(row.lastElementChild, Math.round(count) + unit);
      });
    }
    frameStructure(id, plan, mode) {
      const r = this.renderer, node = this.scene?.state.nodes.find((n) => n.id === id);
      if (!r || !node) return;
      const rect = this.canvasEl.getBoundingClientRect();
      const bottom = this.mobileSheetOpen && window.innerWidth <= 820 ? Math.min(rect.bottom, this.inspectorEl.getBoundingClientRect().top) : rect.bottom;
      const available = Math.max(160, bottom - rect.top);
      const h = mode === "explode" ? (plan.h - 1) * layerPitch + 1 : plan.h;
      const scale = Math.min((available - 42) / (h * 40 + (plan.w + plan.d) * 16), (rect.width - 32) / ((plan.w + plan.d) * 32));
      this.setZoom(Math.min(1.45, scale));
      r.updateCamera();
      const p = r.worldToScreen(node.x + plan.w / 2, node.y + plan.d / 2, h / 2);
      const [dx, dy] = r.screenDeltaToWorld(p.x - rect.left - rect.width / 2, p.y - rect.top - available / 2);
      r.center = [r.center[0] + dx, r.center[1] + dy];
      r.updateCamera();
    }
    bindBlueprint(id, plan) {
      const panel = this.inspectorEl.querySelector(".gt3d-blueprint");
      const modes = [["full", "完整"], ["section", "剖视"], ["layer", "分层"], ["explode", "展开"]];
      const view = this.inspection ?? { id, mode: "full", layer: 0 };
      const buttons = document.createElement("div");
      buttons.className = "gt3d-cuts";
      const layers = document.createElement("div");
      layers.className = "gt3d-cuts";
      const note = document.createElement("div");
      note.className = "gt3d-sub";
      note.setAttribute("aria-live", "polite");
      const refresh = () => {
        for (const b of buttons.querySelectorAll("button")) {
          const on = b.dataset.cut === view.mode;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", String(on));
        }
        layers.hidden = view.mode !== "layer";
        for (const b of layers.querySelectorAll("button")) {
          const on = Number(b.dataset.floor) === view.layer;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", String(on));
        }
        const z = view.layer;
        const names = new Set(plan.blocks.filter((b) => b.z === z && b.part !== "c").map((b) => parts[b.part]));
        note.textContent = view.mode === "layer" ? `${plan.layers[z]} · ${plan.blocks.filter((b) => b.z === z).length} 块` + (names.size > 1 ? `（${[...names].join("、")}）` : "") : view.mode === "section" ? "切去前侧与右侧，保留炉底和后壁" : view.mode === "explode" ? "各层垂直展开 · 不影响实际占地" : plan.note;
      };
      const choose = (mode, layer = view.layer) => {
        if (mode !== "full" && mode !== view.mode) this.frameStructure(id, plan, mode);
        view.mode = mode;
        view.layer = layer;
        this.inspection = mode === "full" ? void 0 : view;
        this.needsRebuild = true;
        refresh();
      };
      for (const [mode, label] of modes) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "gt3d-btn";
        b.textContent = label;
        b.dataset.cut = mode;
        b.onclick = () => choose(mode);
        buttons.append(b);
      }
      plan.layers.forEach((name, z) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "gt3d-btn";
        b.textContent = `第 ${z + 1} 层`;
        b.title = name;
        b.dataset.floor = String(z);
        b.onclick = () => choose("layer", z);
        layers.append(b);
      });
      panel.append(buttons, layers, note);
      refresh();
    }
    refreshInspector(force) {
      if (!this.scene) return;
      if (this.inspection && (this.inspection.id !== this.selectedId || this.selectedIds.size > 1 || this.mode === "chunk" || !this.scene.meta.has(this.inspection.id))) {
        this.inspection = void 0;
        this.needsRebuild = true;
      }
      this.renderInspectorInner(force);
      this.ensureMobileSheetHandle();
    }
    renderInspectorInner(force) {
      if (!this.scene) return;
      const sc = this.scene;
      if (this.mode === "chunk") {
        const mp2 = this.getMpAdapter();
        if (mp2?.renderChunkModeInspector && mp2.renderChunkModeInspector(sc.dim, this.inspectorEl, force)) {
          this.lastInspectorSig = "chunk-mode";
          return;
        }
      }
      if (this.selectedIds.size >= 2) {
        this.renderMultiInspector();
        return;
      }
      const m = this.selectedId ? sc.state.nodes.find((x) => x.id === this.selectedId) ?? null : null;
      if (!m) {
        this.renderEmptyInspector(force);
        return;
      }
      const nm = sc.meta.get(m.id);
      const wires = sc.state.wires.filter((w) => w.a === m.id || w.b === m.id);
      const mp = this.getMpAdapter();
      const wireLayout = wires.slice(0, 18).map((w) => {
        const other = sc.meta.get(w.a === m.id ? w.b : w.a);
        return [w.id, w.a, w.b, w.medium, w.material, other?.gtType, other?.customLabel];
      });
      const remoteOwner = mp?.isRemoteNode(m.id) ? mp.getNodeOwner?.(m.id) ?? { playerId: "remote", name: "邻居", color: "#58b4ff", online: true, rawId: m.id } : null;
      if (remoteOwner) {
        const medText2 = { item: "物品", fluid: "流体", power: "电力" };
        const baseTitle2 = this.itemLabel(nm.gtType) || nm.spec.name;
        const itemRows2 = Object.entries(nm.items).slice(0, 12);
        const fluidRows2 = Object.entries(nm.fluids).slice(0, 8);
        const canEditRemote = !!mp?.canEditRemoteNode?.(m.id, sc.dim);
        const isPortal = nm.gtType === "portal" || nm.gtType === "gardenPortal";
        const portalDest = isPortal ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
        const isVisitingGarden = !!mp?.getVisitingBanner?.();
        const extra = mp?.renderRemoteNodeExtra?.(m.id, nm) ?? "";
        const sig2 = JSON.stringify([
          "remote",
          sc.dim,
          m.id,
          remoteOwner,
          canEditRemote,
          nm.customLabel,
          nm.gtType,
          m.x,
          m.y,
          portalDest,
          isVisitingGarden,
          wires.length,
          wireLayout,
          extra
        ]);
        if (sig2 !== this.lastInspectorSig) {
          this.mountInspector(sig2, `
          <div class="gt3d-head-row">
            <div class="gt3d-head-title">${nm.customLabel ? this.esc(nm.customLabel) : this.esc(baseTitle2)}</div>
            <span class="gt3d-mp-owner-pill" style="--mc:${this.esc(remoteOwner.color)}">${this.esc(remoteOwner.name)} · ${remoteOwner.online ? "在线" : "离线"}</span>
          </div>
          <div class="gt3d-sub">${canEditRemote ? "🔑 协同编辑授权建筑（可移动/启停/改名/内部连线）" : "邻居领地只读建筑"} · ${this.esc(remoteOwner.rawId)} · ${this.esc(nm.gtType)}</div>
          <div class="gt3d-sec">
            <div class="gt3d-row"><span>状态</span><span data-reading="status"></span></div>
            <div class="gt3d-row"><span>世界坐标</span><span>(${m.x}, ${m.y})</span></div>
            ${portalDest ? `<div class="gt3d-row"><span>🌀 传送目标</span><span style="color:#d8b4fe"><b>${this.esc(portalDest.ownerName ? `${portalDest.ownerName} · ${portalDest.dimLabel}` : portalDest.dimLabel)}</b> (${portalDest.wx}, ${portalDest.wy}) [区块 ${Math.floor(portalDest.wx / 16)},${Math.floor(portalDest.wy / 16)}]</span></div>` : ""}
            <div class="gt3d-row" data-reading="eu"><span>电量</span><span></span></div>
            <div data-reading="recipe"></div>
          </div>
          ${canEditRemote ? `
            <div class="gt3d-actions">
              <button class="gt3d-btn active" id="gt3d-act-rem-move">移动建筑</button>
              ${nm.entityKind === "device" ? `<button class="gt3d-btn" id="gt3d-act-rem-pause">${nm.statusText === "已暂停" ? "启动机器" : "暂停机器"}</button>` : ""}
              <button class="gt3d-btn" id="gt3d-act-rem-rename">协同改名</button>
            </div>
          ` : ""}
          ${isPortal ? `<div class="gt3d-actions"><button class="gt3d-btn active" id="gt3d-act-portal-enter" style="width:100%;justify-content:center;border-color:#a78bfa;color:#efe5ff">${portalDest ? `${portalDest.isGarden ? "🌿" : "🌀"} 传送至 ${this.esc(portalDest.ownerName ? `${portalDest.ownerName}·${portalDest.dimLabel}` : portalDest.dimLabel)} (${portalDest.wx}, ${portalDest.wy})` : "🌀 通过此传送门前往参观（双击亦可）"}</button></div>` : ""}
          ${!isVisitingGarden ? `
            <div class="gt3d-actions">
              <button class="gt3d-btn active" id="gt3d-act-cross-from">申请从这里连线到我家</button>
              <button class="gt3d-btn" id="gt3d-act-cross-to">申请从我家连线到这里</button>
            </div>
          ` : '<div class="gt3d-hint">🌿 正在参观他人私人花园（只读，花园不与其他玩家连线）。</div>'}
          ${extra}
          <div class="gt3d-sec"><h4>存货（快照）</h4><div data-list="items"></div></div>
          <div class="gt3d-sec"><h4>流体（快照）</h4><div data-list="fluids"></div></div>
          <div class="gt3d-sec"><h4>关联连线（${wires.length}）</h4>
            <div class="gt3d-list">${wires.slice(0, 18).map((w) => {
            const isOut = w.a === m.id;
            const oid = isOut ? w.b : w.a;
            const on = sc.meta.get(oid);
            const arrow = w.medium === "power" ? "⚡" : isOut ? "→" : "←";
            const isCrossWire = w.id.startsWith("cross:");
            return `<div class="gt3d-wire" data-wid="${w.id}" data-oid="${oid}">
                <div class="gt3d-wire-meta">
                  <div>${arrow} ${on ? this.esc(on.customLabel || this.itemLabel(on.gtType) || on.spec.name) : oid}</div>
                  <div class="gt3d-sub">${medText2[w.medium]}${isCrossWire ? " · 跨区块" : ""}</div>
                </div>
                ${isCrossWire || canEditRemote ? `<button class="gt3d-btn danger" data-dis="${w.id}" style="padding:2px 6px;font-size:11px">断</button>` : ""}
              </div>`;
          }).join("") || '<div class="gt3d-hint">暂无连线</div>'}</div>
          </div>
        `);
          this.inspectorEl.querySelector("#gt3d-act-rem-move")?.addEventListener("click", () => {
            this.setMode("move");
            this.movingId = m.id;
            this.updateCursor();
            this.toast("已抓起协同建筑，点击目标空地即可放置（选择模式下直接拖拽亦可）", "info");
          });
          this.inspectorEl.querySelector("#gt3d-act-rem-pause")?.addEventListener("click", () => {
            const r = mp?.editRemoteNode?.({ nodeId: m.id, dim: sc.dim, op: "toggle_pause" });
            if (r) this.toast(r.msg ?? (r.ok ? "已发送协同启停指令" : "操作失败"), r.ok ? "ok" : "err");
          });
          this.inspectorEl.querySelector("#gt3d-act-rem-rename")?.addEventListener("click", () => {
            const next = prompt("输入新的协同建筑名称（留空恢复默认）：", nm.customLabel || "");
            if (next === null) return;
            const r = mp?.editRemoteNode?.({ nodeId: m.id, dim: sc.dim, op: "rename", label: next.trim().slice(0, 24) });
            if (r) this.toast(r.msg ?? (r.ok ? "已发送协同改名指令" : "操作失败"), r.ok ? "ok" : "err");
          });
          this.inspectorEl.querySelector("#gt3d-act-portal-enter")?.addEventListener("click", () => {
            mp?.onDblClickNode?.(m.id, nm, sc.dim);
          });
          this.inspectorEl.querySelector("#gt3d-act-cross-from")?.addEventListener("click", () => {
            this.setMode("wire");
            this.wireSourceId = m.id;
            this.toast("已选中邻居出口，请点击你自己的箱子/机器发送跨区连线申请", "info");
          });
          this.inspectorEl.querySelector("#gt3d-act-cross-to")?.addEventListener("click", () => {
            this.setMode("wire");
            this.toast("请先点击你自己的出口建筑，再点击此邻居建筑发送跨区连线申请", "info");
          });
          this.inspectorEl.querySelectorAll("[data-dis]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const wid = btn.dataset.dis;
              if (wid.startsWith("cross:")) {
                const r = mp?.disconnectCrossEdge?.(wid);
                if (r) {
                  if (!r.ok) this.toast(r.msg ?? "断开失败", "err");
                  else {
                    this.rebuildFromLive(false);
                    this.toast("已断开跨区块连线", "ok");
                  }
                }
              } else if (canEditRemote && mp?.editRemoteNode) {
                const r = mp.editRemoteNode({ nodeId: m.id, dim: sc.dim, op: "disconnect", edgeId: wid });
                this.toast(r.msg ?? (r.ok ? "已发送协同断开连线指令" : "断开失败"), r.ok ? "ok" : "err");
              }
            });
          });
        }
        this.updateInspectorReadings(nm.statusText, nm.energy, nm.lastRecipe);
        text(this.inspectorEl.querySelector("#gt3d-act-rem-pause"), nm.statusText === "已暂停" ? "启动机器" : "暂停机器");
        this.updateInspectorList("items", itemRows2);
        this.updateInspectorList("fluids", fluidRows2, " mB");
        return;
      }
      const ownerGroup = findLiveBoardGroupOf(this.bridge, this.currentDim, m.id);
      const tierName = ["石器", "蒸汽", "LV", "MV", "HV"][nm.spec.tier] ?? `T${nm.spec.tier}`;
      const isDevice = nm.entityKind === "device";
      const rawDev = isDevice ? this.bridge.Game.state.devices.find((d) => d.id === m.id) : null;
      const itemRows = Object.entries(nm.items).slice(0, 10);
      const fluidRows = Object.entries(nm.fluids).slice(0, 8);
      const medText = { item: "物品", fluid: "流体", power: "电力" };
      const baseTitle = this.itemLabel(nm.gtType) || nm.spec.name;
      const isRenaming = this.renamingInspectorId === m.id;
      const localPortalDest = nm.gtType === "portal" || nm.gtType === "gardenPortal" ? this.resolvePortalDest(m.id, nm, sc.dim) : null;
      const raw = this.bridge.Game.node(m.id);
      const def = this.bridge.ITEMS[nm.gtType] ?? {};
      const storage = !isDevice && !!def.slots;
      const inputs = isDevice ? machineRows(this.bridge, raw, "in") : [];
      const outputs = isDevice ? machineRows(this.bridge, raw, "out") : [];
      const machine = !!(inputs.length || outputs.length);
      const plan = modelFor(nm.spec);
      const sig = JSON.stringify([
        "node",
        sc.dim,
        m.id,
        nm.gtType,
        nm.customLabel,
        m.x,
        m.y,
        nm.origPos,
        isRenaming,
        ownerGroup,
        localPortalDest,
        storage,
        !!inputs.length,
        !!outputs.length,
        wires.length,
        wireLayout
      ]);
      if (sig !== this.lastInspectorSig) {
        this.mountInspector(sig, `
        <div class="gt3d-head-row">
          <div class="gt3d-head-title" title="${this.esc(nm.customLabel ? `${nm.customLabel} (${baseTitle})` : baseTitle)}">${nm.customLabel ? `${this.esc(nm.customLabel)} <span style="color:#8994a5;font-weight:400;font-size:12px">(${this.esc(baseTitle)})</span>` : this.esc(baseTitle)}</div>
          <button type="button" class="gt3d-btn" id="gt3d-act-rename" style="padding:2px 7px;font-size:11px;flex:none">改名</button>
        </div>
        ${isRenaming ? `
          <div class="gt3d-rename-bar">
            <input type="text" maxlength="24" id="gt3d-rename-input" value="${this.esc(nm.customLabel)}" placeholder="输入自定义名称（留空恢复默认）" />
            <button type="button" class="gt3d-btn active" id="gt3d-rename-save" style="padding:2px 8px;font-size:11.5px">保存</button>
            <button type="button" class="gt3d-btn" id="gt3d-rename-cancel" style="padding:2px 7px;font-size:11.5px">取消</button>
          </div>
        ` : ""}
        <div class="gt3d-sub">${m.id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${tierName}</div>
        ${plan ? `<section class="gt3d-sec gt3d-blueprint"><h4>多方块结构${plan.schematic ? "（示意）" : ""} · ${plan.blocks.length} 块</h4></section>` : ""}
        <div class="gt3d-sec">
          ${nm.customLabel ? `<div class="gt3d-row"><span>自定义名称</span><span style="color:#ffe4a8">${this.esc(nm.customLabel)}</span></div>` : ""}
          ${ownerGroup ? `<div class="gt3d-row"><span>所属编组</span><button type="button" class="gt3d-group-chip" id="gt3d-act-selgroup" style="--zc:${this.esc(ownerGroup.color)}" title="点击选中整个编组"><span class="gt3d-zone-dot"></span>${this.esc(ownerGroup.name)} · ${ownerGroup.members.length}</button></div>` : ""}
          <div class="gt3d-row"><span>状态</span><span data-reading="status"></span></div>
          <div class="gt3d-row"><span>3D 格坐标</span><span>(${m.x}, ${m.y})</span></div>
          ${localPortalDest ? `<div class="gt3d-row"><span>🌀 传送目标</span><span style="color:#d8b4fe"><b>${this.esc(localPortalDest.dimLabel)}</b> (${localPortalDest.wx}, ${localPortalDest.wy}) [区块 ${Math.floor(localPortalDest.wx / 16)},${Math.floor(localPortalDest.wy / 16)}]</span></div>` : ""}
          ${nm.origPos ? `<div class="gt3d-row"><span>2D 原版坐标</span><span>(${nm.origPos.x}, ${nm.origPos.y})</span></div>` : ""}
          <div class="gt3d-row" data-reading="eu"><span>电量</span><span></span></div>
          <div data-reading="recipe"></div>
        </div>
        <div class="gt3d-actions">
          ${localPortalDest ? `<button class="gt3d-btn active" id="gt3d-act-local-portal" style="border-color:#a78bfa;color:#efe5ff">${localPortalDest.isGarden ? "🌿" : "🌀"} 传送至 ${this.esc(localPortalDest.dimLabel)} (${localPortalDest.wx}, ${localPortalDest.wy})</button>` : ""}
          <button class="gt3d-btn" id="gt3d-act-modal">打开详情窗</button>
          <button class="gt3d-btn" id="gt3d-act-pack">回收</button>
          <button class="gt3d-btn danger" id="gt3d-act-dismantle">拆除</button>
          <button class="gt3d-btn" id="gt3d-act-move">${this.movingId === m.id ? "点地图放下…" : "移动"}</button>
          ${isDevice ? `<button class="gt3d-btn" id="gt3d-act-pause">${rawDev?.paused ? "启动" : "暂停"}</button>` : ""}
          ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-act-cfg">原版配置</button>' : ""}
          <button class="gt3d-btn" id="gt3d-act-board2d" title="切换到 工厂/连接 2D 画布并居中选中该卡片">2D连接画布</button>
          ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-act-2d" title="切换到 工厂/设备 或 库存/容器 列表定位">设备/存储页</button>' : ""}
        </div>
        <div class="gt3d-sec" data-reading="items">
          ${storage ? `<div class="gt3d-sec-head"><h4>物品（可拖到 3D 建筑投放）</h4></div><div class="gt3d-cell-grid compact" data-grid="storage"></div>` : machine ? `<div class="gt3d-sec-head"><h4>机器物品槽（可拖拽搬运）</h4></div>
              ${inputs.length ? '<div class="gt3d-sub" style="margin-bottom:3px">输入</div><div class="gt3d-cell-grid compact" data-grid="in"></div>' : ""}
              ${outputs.length ? '<div class="gt3d-sub" style="margin:6px 0 3px">输出</div><div class="gt3d-cell-grid compact" data-grid="out"></div>' : ""}` : '<h4>物品</h4><div data-list="items"></div>'}
        </div>
        <div class="gt3d-sec"><h4>流体</h4><div data-list="fluids"></div></div>
        <div class="gt3d-sec"><h4>连线（${wires.length}）</h4>
          <div class="gt3d-list">${wires.slice(0, 18).map((w) => {
          const isOut = w.a === m.id;
          const oid = isOut ? w.b : w.a;
          const on = sc.meta.get(oid);
          const arrow = w.medium === "power" ? "⚡" : isOut ? "→" : "←";
          return `<div class="gt3d-wire" data-wid="${w.id}" data-oid="${oid}">
              <div class="gt3d-wire-meta">
                <div>${arrow} ${on ? on.customLabel ? `${this.esc(on.customLabel)} (${this.esc(this.itemLabel(on.gtType) || on.spec.name)})` : this.esc(this.itemLabel(on.gtType) || on.spec.name) : oid}</div>
                <div class="gt3d-sub">${medText[w.medium]} · ${this.itemLabel(w.material)}</div>
              </div>
              <button class="gt3d-btn danger" data-dis="${w.id}" style="padding:2px 6px;font-size:11px">断</button>
            </div>`;
        }).join("") || '<div class="gt3d-hint">暂无连线</div>'}</div>
        </div>
      `);
        if (plan) this.bindBlueprint(m.id, plan);
        this.inspectorEl.querySelector("#gt3d-act-rename")?.addEventListener("click", () => {
          this.renamingInspectorId = this.renamingInspectorId === m.id ? null : m.id;
          this.refreshInspector(true);
          const inp = this.inspectorEl.querySelector("#gt3d-rename-input");
          if (inp) {
            inp.focus();
            inp.select();
          }
        });
        this.inspectorEl.querySelector("#gt3d-act-selgroup")?.addEventListener("click", () => {
          if (ownerGroup) this.setSelection(ownerGroup.members);
        });
        const inspRenameInput = this.inspectorEl.querySelector("#gt3d-rename-input");
        this.inspectorEl.querySelector("#gt3d-rename-save")?.addEventListener("click", () => {
          if (inspRenameInput) this.commitRename(m.id, inspRenameInput.value);
        });
        this.inspectorEl.querySelector("#gt3d-rename-cancel")?.addEventListener("click", () => {
          this.renamingInspectorId = null;
          this.refreshInspector(true);
        });
        inspRenameInput?.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            this.commitRename(m.id, inspRenameInput.value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            this.renamingInspectorId = null;
            this.refreshInspector(true);
          }
        });
        this.inspectorEl.querySelector("#gt3d-act-move")?.addEventListener("click", () => {
          this.setMode("move");
          this.movingId = m.id;
          this.updateCursor();
          this.refreshInspector(true);
        });
        this.inspectorEl.querySelector("#gt3d-act-pause")?.addEventListener("click", () => {
          const paused = liveTogglePause(this.bridge, m.id);
          this.syncLiveState();
          this.toast(paused ? "已暂停机器" : "已启动机器", "info");
        });
        this.inspectorEl.querySelector("#gt3d-act-pack")?.addEventListener("click", () => this.packNode(m.id));
        this.inspectorEl.querySelector("#gt3d-act-dismantle")?.addEventListener("click", () => this.confirmRemoval(m.id));
        this.inspectorEl.querySelector("#gt3d-act-modal")?.addEventListener("click", () => {
          this.openNodeModal(m.id);
        });
        this.inspectorEl.querySelector("#gt3d-act-local-portal")?.addEventListener("click", () => {
          if (!mp?.onDblClickNode?.(m.id, nm, sc.dim) && localPortalDest) {
            const rawP = rawDev;
            this.switchToDimension(localPortalDest.dim, rawP?.portal?.peer ?? null);
            this.toast(`🌀 已传送至 ${localPortalDest.dimLabel} (${localPortalDest.wx}, ${localPortalDest.wy})`, "ok");
          }
        });
        this.inspectorEl.querySelector("#gt3d-act-cfg")?.addEventListener("click", () => {
          this.openNativeDialog(() => this.bridge.configDialog?.(m.id));
        });
        this.inspectorEl.querySelector("#gt3d-act-board2d")?.addEventListener("click", () => {
          this.close();
          focusBoard2D(this.bridge, m.id);
        });
        this.inspectorEl.querySelector("#gt3d-act-2d")?.addEventListener("click", () => {
          this.close();
          this.bridge.focusEntity?.(m.id);
        });
        this.inspectorEl.querySelectorAll(".gt3d-wire").forEach((row) => {
          const wid = row.dataset.wid;
          row.addEventListener("mouseenter", () => {
            if (this.renderer) {
              this.renderer.highlightedWire = wid;
              this.needsRebuild = true;
            }
          });
          row.addEventListener("mouseleave", () => {
            if (this.renderer && this.renderer.highlightedWire === wid) {
              this.renderer.highlightedWire = null;
              this.needsRebuild = true;
            }
          });
          row.addEventListener("click", (e) => {
            if (e.target.tagName === "BUTTON") return;
            const target = this.scene?.state.nodes.find((x) => x.id === row.dataset.oid);
            if (target && this.renderer) {
              const sp = sc.meta.get(target.id)?.spec ?? { w: 1, d: 1 };
              this.selectedId = target.id;
              this.renderer.center = [target.x + sp.w / 2, target.y + sp.d / 2];
              this.renderer.updateCamera();
              this.refreshInspector(true);
              this.needsRebuild = true;
            }
          });
        });
        this.inspectorEl.querySelectorAll("[data-dis]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const wid = btn.dataset.dis;
            const crossRes = this.getMpAdapter()?.disconnectCrossEdge?.(wid);
            const res = crossRes ?? liveDisconnect(this.bridge, wid);
            if (!res.ok) this.toast(res.msg ?? "断开失败", "err");
            else {
              this.rebuildFromLive(false);
              this.toast(crossRes ? "已断开跨区块连线" : "已断开连线（同步至 GTIdle）", "ok");
            }
          });
        });
      }
      this.updateInspectorReadings(nm.statusText, nm.energy, nm.lastRecipe);
      text(this.inspectorEl.querySelector("#gt3d-act-pause"), rawDev?.paused ? "启动" : "暂停");
      text(this.inspectorEl.querySelector("#gt3d-act-move"), this.movingId === m.id ? "点地图放下…" : "移动");
      if (this.itemDrag?.active) return;
      if (storage) {
        const cells = getDisplayCells(this.bridge, m.id, this.currentDim).filter((r) => r.cell).slice(0, 18);
        const section = this.inspectorEl.querySelector("[data-reading=items]");
        section.style.display = cells.length ? "" : "none";
        if (cells.length) syncGrid(section.querySelector("[data-grid=storage]"), this.bridge, m.id, cells, "");
      } else if (machine) {
        syncGrid(this.inspectorEl.querySelector("[data-grid=in]"), this.bridge, m.id, inputs, this.lastItemQuery.trim(), "in");
        syncGrid(this.inspectorEl.querySelector("[data-grid=out]"), this.bridge, m.id, outputs, this.lastItemQuery.trim(), "out");
      } else this.updateInspectorList("items", itemRows);
      const slots = isDevice && raw ? this.bridge.Game.machineFluidSlots?.(raw)?.slots : null;
      const tank = !isDevice && !!def.volume;
      const capacity = (!isDevice && raw ? this.bridge.Game.fluidStorageInfo?.(raw)?.capacity : null) ?? (def.volume || 16e3);
      const fluids = slots?.length ? slots.map((s, slot) => ({ ...s, slot })).filter((s) => s.fluid || s.n > 0) : fluidRows.map(([fluid, n]) => ({ fluid, n, capacity }));
      const list = this.inspectorEl.querySelector("[data-list=fluids]");
      list.parentElement.style.display = fluids.length ? "" : "none";
      syncFluids(list, this.bridge, m.id, fluids, true, tank);
    }
    /** 空选态右侧检查器：展示操作提示 + 本维度产线编组目录（一键飞跃并选中整组） */
    renderEmptyInspector(force) {
      const mp = this.getMpAdapter();
      if (mp?.renderSelectedChunkInspector) {
        const handled = mp.renderSelectedChunkInspector(this.currentDim, this.inspectorEl, force);
        if (handled) {
          this.lastInspectorSig = "mp-chunk-expand";
          return;
        }
      }
      const groups = getLiveBoardGroups(this.bridge, this.currentDim);
      const sig = "empty|" + groups.map((g) => `${g.id}:${g.name}:${g.color}:${g.members.length}`).join(",");
      if (sig === this.lastInspectorSig) return;
      const listHtml = groups.length ? `<div class="gt3d-sec">
          <h4>本维度产线编组（${groups.length}）</h4>
          <div class="gt3d-list">${groups.map((g) => `
            <div class="gt3d-item" data-egroup="${this.esc(g.id)}" style="border-left-color:${this.esc(g.color)}">
              <span style="display:inline-flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                <span class="gt3d-zone-dot" style="--zc:${this.esc(g.color)}"></span>
                <span>${this.esc(g.name)}</span>
              </span>
              <span class="cnt">${g.members.length} 台</span>
            </div>
          `).join("")}</div>
        </div>` : "";
      this.mountInspector(sig, `
      <div class="gt3d-hint">点击任意机器查看实时缓冲与连线；按 <b>Shift + 点击/拖拽</b> 框选多台机器创建编组；按 <b>4</b> 移动、按 <b>3</b> 拉线。</div>
      ${listHtml}
    `);
      this.inspectorEl.querySelectorAll("[data-egroup]").forEach((el) => {
        el.addEventListener("click", () => this.flyToGroup(el.dataset.egroup));
      });
    }
    /** 多选 / 编组管理面板（创建、编辑名称与颜色、解散、增减成员、一键启停、整组移动） */
    renderMultiInspector() {
      if (!this.scene) return;
      const sc = this.scene;
      const ids = [...this.selectedIds];
      const groups = getLiveBoardGroups(this.bridge, this.currentDim);
      const exactGroup = findExactGroupForSelection(groups, this.selectedIds);
      const nodes = ids.map((id) => sc.state.nodes.find((n) => n.id === id)).filter((x) => !!x);
      const devMap = new Map(this.bridge.Game.state.devices.map((d) => [d.id, d]));
      let devCount = 0, runningCount = 0, pausedCount = 0, issueCount = 0, contCount = 0;
      for (const n of nodes) {
        const nm = sc.meta.get(n.id);
        if (nm?.entityKind === "device") {
          devCount++;
          const rd = devMap.get(n.id);
          if (rd?.paused || n.status === "off") pausedCount++;
          else if (n.status === "running") runningCount++;
          else if (n.status === "no-power" || n.status === "no-input" || n.status === "output-full") issueCount++;
        } else {
          contCount++;
        }
      }
      const touchedGroups = groups.filter((g) => g.members.some((mid) => this.selectedIds.has(mid)));
      const singleTouched = !exactGroup && touchedGroups.length === 1 ? touchedGroups[0] : null;
      const canExtendSingle = !!singleTouched && singleTouched.members.every((mid) => this.selectedIds.has(mid));
      const canShrinkSingle = !!singleTouched && ids.every((id) => singleTouched.members.includes(id));
      let internalWires = 0, externalWires = 0;
      for (const w of sc.state.wires) {
        const aIn = this.selectedIds.has(w.a), bIn = this.selectedIds.has(w.b);
        if (aIn && bIn) internalWires++;
        else if (aIn || bIn) externalWires++;
      }
      const isEditing = !!(exactGroup && this.editingGroupId === exactGroup.id);
      const sig = JSON.stringify([
        "multi",
        this.currentDim,
        ids,
        touchedGroups,
        isEditing,
        this.creatingGroup,
        devCount,
        contCount,
        nodes.slice(0, 32).map((n) => [n.id, sc.meta.get(n.id)?.customLabel])
      ]);
      const updateCounts = () => {
        text(this.inspectorEl.querySelector("[data-running]"), `${runningCount} / ${pausedCount}`);
        const issues = this.inspectorEl.querySelector("[data-issues]");
        issues.style.color = issueCount ? "#f0a642" : "#7ee2a8";
        text(issues, `${issueCount} 台`);
        for (const row of this.inspectorEl.querySelectorAll("[data-mnode]")) {
          const status = nodes.find((n) => n.id === row.dataset.mnode)?.status;
          row.classList.toggle("warn", status === "no-power" || status === "output-full" || status === "no-input");
        }
        text(this.inspectorEl.querySelector("[data-wires]"), `${internalWires} / ${externalWires} 条`);
      };
      if (sig === this.lastInspectorSig) return updateCounts();
      const renderColorForm = (formId, initName, initColor, submitLabel) => `
      <div class="gt3d-group-form" id="${formId}">
        <div class="gt3d-group-form-row">
          <input type="text" maxlength="48" id="gt3d-gf-name" value="${this.esc(initName)}" placeholder="输入编组名称" />
          <input type="color" id="gt3d-gf-color" value="${this.esc(initColor)}" title="自定义颜色" />
        </div>
        <div class="gt3d-color-swatches">
          ${GROUP_COLOR_PRESETS.map((c) => `<button type="button" class="gt3d-swatch ${c.toLowerCase() === initColor.toLowerCase() ? "active" : ""}" data-swatch="${c}" style="background:${c}" title="${c}"></button>`).join("")}
        </div>
        <div class="gt3d-actions" style="margin-top:2px">
          <button type="button" class="gt3d-btn active" id="gt3d-gf-save">${submitLabel}</button>
          <button type="button" class="gt3d-btn" id="gt3d-gf-cancel">取消</button>
        </div>
      </div>
    `;
      const headerTitle = exactGroup ? `<span style="display:inline-flex;align-items:center;gap:6px"><span class="gt3d-zone-dot" style="--zc:${this.esc(exactGroup.color)}"></span>${this.esc(exactGroup.name)}</span>` : `已多选 ${nodes.length} 台建筑`;
      this.mountInspector(sig, `
      <div class="gt3d-head-row">
        <div class="gt3d-head-title">${headerTitle}</div>
        <button type="button" class="gt3d-btn" id="gt3d-multi-clear" style="padding:2px 7px;font-size:11px;flex:none">取消选择</button>
      </div>
      <div class="gt3d-sub">${exactGroup ? `编组 ${exactGroup.id} · ` : ""}${devCount} 台机器 · ${contCount} 个容器</div>
      ${isEditing && exactGroup ? renderColorForm("gt3d-edit-g", exactGroup.name, exactGroup.color, "保存编组") : ""}
      ${!exactGroup && this.creatingGroup ? renderColorForm("gt3d-new-g", "新编组", GROUP_COLOR_PRESETS[groups.length % GROUP_COLOR_PRESETS.length], "创建编组") : ""}
      <div class="gt3d-sec">
        <div class="gt3d-row"><span>运行中 / 已暂停</span><span data-running></span></div>
        <div class="gt3d-row"><span>异常告警</span><span data-issues></span></div>
        <div class="gt3d-row"><span>组内连线 / 进出外线</span><span data-wires></span></div>
      </div>
      <div class="gt3d-actions">
        ${exactGroup ? `
          <button type="button" class="gt3d-btn" id="gt3d-g-edit">${isEditing ? "收起编辑" : "改名/换色"}</button>
          <button type="button" class="gt3d-btn danger" id="gt3d-g-dissolve">解散编组</button>
        ` : `
          ${touchedGroups.length === 0 ? `<button type="button" class="gt3d-btn active" id="gt3d-g-create">创建编组</button>` : ""}
          ${canExtendSingle ? `<button type="button" class="gt3d-btn active" id="gt3d-g-sync-members">加入「${this.esc(singleTouched.name)}」(${ids.length})</button>` : ""}
          ${canShrinkSingle && ids.length >= 2 ? `<button type="button" class="gt3d-btn" id="gt3d-g-sync-members">仅保留选中到「${this.esc(singleTouched.name)}」</button>` : ""}
        `}
        <button type="button" class="gt3d-btn" id="gt3d-g-move" title="切到移动模式，按住组内任意一台机器即可整组拖拽">整组移动</button>
        ${devCount > 0 ? `
          <button type="button" class="gt3d-btn" id="gt3d-g-start">全部启动</button>
          <button type="button" class="gt3d-btn" id="gt3d-g-pause">全部暂停</button>
        ` : ""}
      </div>
      ${!exactGroup && touchedGroups.length > 0 && !canExtendSingle && !canShrinkSingle ? `
        <div class="gt3d-hint" style="margin-top:6px">选区跨越已有编组（${touchedGroups.map((g) => this.esc(g.name)).join("、")}），如需重新编组请先解散原编组。</div>
      ` : ""}
      <div class="gt3d-sec">
        <h4>成员列表（${nodes.length} · Shift+点地图可增减）</h4>
        <div class="gt3d-list">${nodes.slice(0, 32).map((n) => {
        const nm = sc.meta.get(n.id);
        const base = this.itemLabel(nm.gtType) || nm.spec.name;
        const disp = nm.customLabel ? `${nm.customLabel} (${base})` : base;
        const warn = n.status === "no-power" || n.status === "output-full" || n.status === "no-input";
        return `<div class="gt3d-item ${warn ? "warn" : ""}" data-mnode="${n.id}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.esc(disp)}</span>
            <button type="button" class="gt3d-btn" data-mrem="${n.id}" title="${exactGroup ? "从编组移出" : "移出选区"}" style="padding:1px 6px;font-size:10.5px;flex:none">×</button>
          </div>`;
      }).join("")}</div>
      </div>
    `);
      updateCounts();
      this.inspectorEl.querySelector("#gt3d-multi-clear")?.addEventListener("click", () => this.setSelection([]));
      this.inspectorEl.querySelector("#gt3d-g-move")?.addEventListener("click", () => {
        this.setMode("move");
        this.toast("移动模式已开启：按住组内任意一台建筑拖拽即可整组移动", "info");
      });
      this.inspectorEl.querySelector("#gt3d-g-start")?.addEventListener("click", () => {
        const r = liveSetBatchPaused(this.bridge, ids, false);
        this.syncLiveState();
        this.refreshInspector(true);
        this.toast(r.changed > 0 ? `已启动 ${r.changed} 台设备（共 ${r.totalDevices} 台）` : "组内设备均已处于运行状态", "ok");
      });
      this.inspectorEl.querySelector("#gt3d-g-pause")?.addEventListener("click", () => {
        const r = liveSetBatchPaused(this.bridge, ids, true);
        this.syncLiveState();
        this.refreshInspector(true);
        this.toast(r.changed > 0 ? `已暂停 ${r.changed} 台设备（共 ${r.totalDevices} 台）` : "组内设备均已暂停", "info");
      });
      const bindGroupForm = (onCommit, onCancel) => {
        const nameInp = this.inspectorEl.querySelector("#gt3d-gf-name");
        const colInp = this.inspectorEl.querySelector("#gt3d-gf-color");
        this.inspectorEl.querySelectorAll("[data-swatch]").forEach((sw) => {
          sw.addEventListener("click", () => {
            if (colInp) colInp.value = sw.dataset.swatch;
            this.inspectorEl.querySelectorAll("[data-swatch]").forEach((b) => b.classList.toggle("active", b === sw));
          });
        });
        const submit = () => {
          if (!nameInp || !colInp) return;
          onCommit(nameInp.value, colInp.value);
        };
        this.inspectorEl.querySelector("#gt3d-gf-save")?.addEventListener("click", submit);
        this.inspectorEl.querySelector("#gt3d-gf-cancel")?.addEventListener("click", onCancel);
        nameInp?.addEventListener("keydown", (ev) => {
          ev.stopPropagation();
          if (ev.key === "Enter") {
            ev.preventDefault();
            submit();
          } else if (ev.key === "Escape") {
            ev.preventDefault();
            onCancel();
          }
        });
      };
      if (isEditing && exactGroup) {
        bindGroupForm(
          (name, color) => {
            const r = liveEditBoardGroup(this.bridge, this.currentDim, exactGroup.id, name, color);
            if (!r.ok) {
              this.toast(r.msg ?? "保存失败", "err");
              return;
            }
            this.editingGroupId = null;
            this.syncGroupZones();
            this.updateMapLabels();
            this.refreshInspector(true);
            this.needsRebuild = true;
            this.toast(`已更新编组「${name.trim()}」`, "ok");
          },
          () => {
            this.editingGroupId = null;
            this.refreshInspector(true);
          }
        );
      } else if (!exactGroup && this.creatingGroup) {
        bindGroupForm(
          (name, color) => {
            const r = liveCreateBoardGroup(this.bridge, this.currentDim, ids, name, color);
            if (!r.ok) {
              this.toast(r.msg ?? "创建失败", "err");
              return;
            }
            this.creatingGroup = false;
            this.syncGroupZones();
            this.updateMapLabels();
            this.refreshInspector(true);
            this.needsRebuild = true;
            this.toast(`已创建编组「${r.group?.name ?? name}」（${ids.length} 台）`, "ok");
          },
          () => {
            this.creatingGroup = false;
            this.refreshInspector(true);
          }
        );
      }
      this.inspectorEl.querySelector("#gt3d-g-create")?.addEventListener("click", () => {
        this.creatingGroup = !this.creatingGroup;
        this.refreshInspector(true);
        const inp = this.inspectorEl.querySelector("#gt3d-gf-name");
        if (inp) {
          inp.focus();
          inp.select();
        }
      });
      this.inspectorEl.querySelector("#gt3d-g-edit")?.addEventListener("click", () => {
        if (!exactGroup) return;
        this.editingGroupId = this.editingGroupId === exactGroup.id ? null : exactGroup.id;
        this.refreshInspector(true);
        const inp = this.inspectorEl.querySelector("#gt3d-gf-name");
        if (inp) {
          inp.focus();
          inp.select();
        }
      });
      this.inspectorEl.querySelector("#gt3d-g-dissolve")?.addEventListener("click", () => {
        if (!exactGroup) return;
        const r = liveRemoveBoardGroup(this.bridge, this.currentDim, exactGroup.id);
        if (!r.ok) {
          this.toast(r.msg ?? "解散失败", "err");
          return;
        }
        this.editingGroupId = null;
        this.syncGroupZones();
        this.updateMapLabels();
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast(`已解散编组「${exactGroup.name}」（保留所有机器）`, "info");
      });
      this.inspectorEl.querySelector("#gt3d-g-sync-members")?.addEventListener("click", () => {
        if (!singleTouched) return;
        const r = liveUpdateBoardGroupMembers(this.bridge, this.currentDim, singleTouched.id, ids);
        if (!r.ok) {
          this.toast(r.msg ?? "更新成员失败", "err");
          return;
        }
        this.syncGroupZones();
        this.updateMapLabels();
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast(`已更新编组「${singleTouched.name}」成员（共 ${ids.length} 台）`, "ok");
      });
      this.inspectorEl.querySelectorAll("[data-mnode]").forEach((row) => {
        row.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-mrem]")) return;
          const nid = row.dataset.mnode;
          const target = this.scene?.state.nodes.find((x) => x.id === nid);
          if (target && this.renderer) {
            const sp = sc.meta.get(target.id)?.spec ?? { w: 1, d: 1 };
            this.renderer.center = [target.x + sp.w / 2, target.y + sp.d / 2];
            this.renderer.updateCamera();
            this.needsRebuild = true;
          }
        });
      });
      this.inspectorEl.querySelectorAll("[data-mrem]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const remId = btn.dataset.mrem;
          const next = ids.filter((x) => x !== remId);
          if (exactGroup) {
            const r = liveUpdateBoardGroupMembers(this.bridge, this.currentDim, exactGroup.id, next);
            if (!r.ok) {
              this.toast(r.msg ?? "移出成员失败", "err");
              return;
            }
            this.setSelection(r.dissolved ? [] : next);
            this.toast(r.dissolved ? `编组「${exactGroup.name}」不足 2 台，已自动解散` : `已从「${exactGroup.name}」移出 ${remId}`, "info");
          } else {
            this.setSelection(next);
          }
        });
      });
    }
    mapBounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const key of this.scene?.state.chunks ?? []) {
        const [cx, cy] = key.split(",").map(Number);
        x0 = Math.min(x0, cx * 16);
        y0 = Math.min(y0, cy * 16);
        x1 = Math.max(x1, cx * 16 + 16);
        y1 = Math.max(y1, cy * 16 + 16);
      }
      if (!isFinite(x0)) {
        x0 = 0;
        y0 = 0;
        x1 = 16;
        y1 = 16;
      }
      const span = Math.max(x1 - x0, y1 - y0, 16) + 8;
      return { x0: x0 - 4, y0: y0 - 4, span };
    }
    drawMinimap() {
      if (!this.scene || !this.renderer) return;
      const ctx = this.minimapEl.getContext("2d");
      const { x0, y0, span } = this.mapBounds();
      const s = this.minimapEl.width / span;
      const th = this.currentTheme;
      const pal = th === "endfield" ? { bg: "#eaeae6", chunk: "#ffffff", border: "#c4c4bc", sel: "#161616", run: "#1c7c48", pow: "#0068a8", idle: "#c27b00", dim: "#d0d0c8", hit: "#161616", vp: "#161616" } : th === "ae" ? { bg: "#8a8fa6", chunk: "#b5bacd", border: "#6e738a", sel: "#ffffff", run: "#087f96", pow: "#4d5cc2", idle: "#8c6520", dim: "#7e839a", hit: "#00c4e8", vp: "#007d97" } : { bg: "#080a0d", chunk: "#1b2430", border: "#2b3746", sel: "#ffffff", run: "#4fc98a", pow: "#5aa0e0", idle: "#e0a13c", dim: "#2a3340", hit: "#ffe066", vp: "rgba(224,161,60,0.85)" };
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
      if (resolveDimBiome(this.currentDim) === "garden") {
        ctx.fillStyle = th === "classic" ? "#1c3323" : pal.chunk;
        ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
        ctx.strokeStyle = th === "classic" ? "rgba(92, 168, 104, 0.28)" : pal.border;
        const cMinX = Math.floor(x0 / 16) - 1;
        const cMaxX = Math.ceil((x0 + span) / 16) + 1;
        const cMinY = Math.floor(y0 / 16) - 1;
        const cMaxY = Math.ceil((y0 + span) / 16) + 1;
        for (let cx2 = cMinX; cx2 <= cMaxX; cx2++) {
          const px = (cx2 * 16 - x0) * s;
          ctx.beginPath();
          ctx.moveTo(px, 0);
          ctx.lineTo(px, this.minimapEl.height);
          ctx.stroke();
        }
        for (let cy2 = cMinY; cy2 <= cMaxY; cy2++) {
          const py = (cy2 * 16 - y0) * s;
          ctx.beginPath();
          ctx.moveTo(0, py);
          ctx.lineTo(this.minimapEl.width, py);
          ctx.stroke();
        }
      } else {
        for (const key of this.scene.state.chunks) {
          const [cx2, cy2] = key.split(",").map(Number);
          ctx.fillStyle = pal.chunk;
          ctx.fillRect((cx2 * 16 - x0) * s, (cy2 * 16 - y0) * s, 16 * s, 16 * s);
          ctx.strokeStyle = pal.border;
          ctx.strokeRect((cx2 * 16 - x0) * s, (cy2 * 16 - y0) * s, 16 * s, 16 * s);
        }
      }
      if (this.showGroups && this.groupBounds.length > 0) {
        for (const gb of this.groupBounds) {
          const rx = (gb.zx0 - x0) * s;
          const ry = (gb.zy0 - y0) * s;
          const rw = Math.max(4, (gb.zx1 - gb.zx0) * s);
          const rh = Math.max(4, (gb.zy1 - gb.zy0) * s);
          ctx.fillStyle = gb.group.color + "2e";
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = gb.group.color;
          ctx.lineWidth = gb.memberIds.every((id) => this.selectedIds.has(id)) ? 1.8 : 1;
          ctx.strokeRect(rx, ry, rw, rh);
        }
        ctx.lineWidth = 1;
      }
      for (const m of this.scene.state.nodes) {
        const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        const sMatch = this.renderer.searchMatchIds;
        ctx.fillStyle = m.id === this.selectedId || this.selectedIds.has(m.id) ? pal.sel : sMatch ? sMatch.has(m.id) ? pal.hit : pal.dim : m.status === "running" ? pal.run : m.status === "no-power" ? pal.pow : pal.idle;
        ctx.fillRect((m.x - x0) * s, (m.y - y0) * s, Math.max(2, sp.w * s), Math.max(2, sp.d * s));
      }
      const [cx, cy] = this.renderer.center;
      ctx.strokeStyle = pal.vp;
      const half = span / (2 * this.renderer.zoom);
      ctx.strokeRect((cx - half / 2 - x0) * s, (cy - half / 2 - y0) * s, half * s, half * s);
    }
    toast(text2, kind) {
      const toast = document.createElement("div");
      toast.className = `gt3d-toast ${kind}`;
      toast.textContent = text2;
      this.toastsEl.append(toast);
      if (this.toastsEl.childElementCount > 4) this.toastsEl.firstElementChild?.remove();
      window.setTimeout(() => toast.remove(), 3200);
    }
  }
  async function main() {
    const pw = getPageWindow();
    if (pw.__GTIDLE_3D_WIDGET__) return;
    const bridge = await waitForGtIdleBridge(2e4);
    if (!bridge) {
      console.warn("[GTIdle 3D] 未检测到 GTIdle 运行时（Game.state），插件未激活。");
      return;
    }
    const widget = new GtIdle3DWidget(bridge);
    pw.__GTIDLE_3D_WIDGET__ = widget;
    console.info("[GTIdle 3D] 已挂载 3D 工厂视图插件（按 F9 或点击 3D 视图打开）。");
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void main(), { once: true });
  } else {
    void main();
  }
})();
