// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/liooil/gtidle-3d
// @version      0.19.0
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（通过 @resource 离线缓存完整 GT5U+MC 原版三面贴图，未知新机器自动复用页面贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @resource     atlas https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.55a964a22a.png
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
    // ── MV（128V）──
    mvSteamTurbine: S("MV 蒸汽涡轮", "gt_steam_turbine_mv", 3, "generator"),
    mvCombustionGenerator: S("MV 内燃发电机", "gt_diesel_mv", 3, "generator"),
    mvGasTurbine: S("MV 燃气轮机", "gt_gas_turbine_mv", 3, "generator"),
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
    patternChest: S("模具箱", "mc_pattern_chest", 1, "container"),
    largeChest: S("大箱子", "chest", 2, "container", 2, 1, 1),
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
    if (pw.__GTIDLE_3D_BRIDGE__?.Game?.state && pw.__GTIDLE_3D_BRIDGE__.__agentPatched) {
      return pw.__GTIDLE_3D_BRIDGE__;
    }
    try {
      const s = document.createElement("script");
      s.textContent = `(function(){
      try {
        if (typeof Game !== 'undefined' && Game && Game.state && typeof ITEMS !== 'undefined') {
          var prev = window.__GTIDLE_3D_BRIDGE__ || {};
          window.__GTIDLE_3D_BRIDGE__ = Object.assign(prev, {
            Game: Game,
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
  function runAction(bridge, dim, action, preview = false) {
    try {
      bridge.Game.setDimension?.(dim);
      bridge.ui.dim = dim;
      if (preview) return { ok: true, value: action() };
      let result = { ok: false, msg: "操作未执行" };
      const status2 = bridge.attempt(() => {
        try {
          result = { ok: true, value: action() };
        } catch (e) {
          result = { ok: false, msg: e instanceof Error ? e.message : String(e) };
          throw e;
        }
      });
      if (status2 === false && result.ok) return { ok: false, msg: "操作失败，请检查存档状态" };
      return result;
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
  function liveCraftRecipe(bridge, dim, id, batches2) {
    return runAction(bridge, dim, () => {
      if (!bridge.Game.craft) throw Error("当前版本不支持手动合成");
      bridge.Game.craft(id, batches2, dim);
    });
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
  const cache = /* @__PURE__ */ new WeakMap();
  function visibleBlocks(b, rot, mode = "full", layer = 0) {
    const facing = rot === 1 && b.w === b.d ? 1 : 0;
    const key = `${mode}:${mode === "layer" ? layer : 0}:${facing}`;
    let views = cache.get(b);
    if (!views) cache.set(b, views = /* @__PURE__ */ new Map());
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
  function formatCount(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
    return String(Math.round(n));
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
  const colors = {
    V: "#94bdcc",
    D: "#73899c",
    d: "#617687",
    u: "#df702b",
    H: "#b4e5f0",
    k: "#b38450",
    I: "#d0d4d8",
    A: "#b59862",
    s: "#f0b550",
    h: "#f27a43",
    m: "#8f8ba1",
    e: "#ffe273",
    P: "#59aeac",
    v: "#78d8eb",
    t: "#94cd9e",
    a: "#a2b3c0",
    b: "#bf6952",
    i: "#80ce90",
    o: "#e697b4",
    f: "#659cec",
    g: "#a98bef",
    r: "#caaf97",
    j: "#89dbe7",
    q: "#eea355",
    N: "#a865e7",
    G: "#63d8a3",
    l: "#a3ecfa"
  };
  function blockColor(part, type) {
    const key = part;
    if (key === "w") {
      if (type.includes("steel")) return "#72869d";
      if (type.includes("stainless")) return "#92b9cd";
      if (type.includes("aluminium")) return "#d0def5";
      return "#c4cbd0";
    }
    if (key === "F") return type === "gardenPortal" ? "#73664c" : "#53476b";
    if (key === "c" && /brick|coke|smeltery/i.test(type)) return "#ad7663";
    return colors[key] ?? "#94a9bb";
  }
  function tile(ctx, part, color, shade) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 1, 1);
    if (part === "N" || part === "G") return;
    ctx.strokeStyle = "#101b2b99";
    ctx.lineWidth = 0.035;
    ctx.strokeRect(0, 0, 1, 1);
    ctx.fillStyle = "#ffffff55";
    ctx.fillRect(0.07, 0.06, 0.86, 0.04);
    if ("ljv".includes(part)) {
      ctx.fillRect(0.18, 0.2, 0.1, 0.36);
      ctx.fillRect(0.33, 0.2, 0.12, 0.12);
    } else if ("sqiogefrtHkduD".includes(part)) {
      ctx.fillStyle = "#263342";
      ctx.fillRect(0.15, 0.18, 0.7, 0.64);
      ctx.fillStyle = part === "s" ? "#8df7df" : color;
      ctx.fillRect(0.27, 0.3, 0.46, part === "s" ? 0.22 : 0.4);
    } else if ("hPmbVA".includes(part)) {
      ctx.fillStyle = "#00162788";
      for (let i = 0; i < 3; i++) ctx.fillRect(0.12, 0.2 + 0.25 * i, 0.76, 0.1);
    } else {
      ctx.fillStyle = "#09192755";
      ctx.fillRect(0.11, 0.14, 0.08, 0.08);
      ctx.fillRect(0.81, 0.79, 0.08, 0.08);
    }
  }
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const initialPitch = Math.atan(Math.SQRT1_2);
  class GuideCanvas {
    constructor(canvas) {
      this.canvas = canvas;
      new ResizeObserver(() => this.requestDraw()).observe(canvas);
      canvas.onwheel = (e) => {
        e.preventDefault();
        this.scale(Math.exp(-e.deltaY * 15e-4));
      };
      canvas.onpointerdown = (e) => {
        if (e.button !== 0 || this.pointers.size >= 2) return;
        canvas.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, e);
      };
      canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = (e) => {
        this.pointers.delete(e.pointerId);
      };
      canvas.onpointermove = (e) => {
        const prev = this.pointers.get(e.pointerId);
        if (!prev) return;
        const other = [...this.pointers.values()].find((p) => p !== prev);
        this.pointers.set(e.pointerId, e);
        if (other) {
          const distance = (p) => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
          this.scale(distance(e) / distance(prev));
        } else {
          this.yaw -= (e.clientX - prev.clientX) * 0.012;
          this.pitch = clamp(this.pitch + (e.clientY - prev.clientY) * 8e-3, 0.08, 1.49);
          this.requestDraw();
        }
      };
    }
    yaw = Math.PI / 4;
    pitch = initialPitch;
    zoom = 1;
    frame = 0;
    pointers = /* @__PURE__ */ new Map();
    model;
    type = "";
    mode = "full";
    layer = 0;
    show(type, model, mode, layer) {
      this.type = type;
      this.model = model;
      this.mode = mode;
      this.layer = layer;
      this.requestDraw();
    }
    reset() {
      this.yaw = Math.PI / 4;
      this.pitch = initialPitch;
      this.zoom = 1;
      this.requestDraw();
    }
    turn(step) {
      this.yaw += step * Math.PI / 2;
      this.requestDraw();
    }
    scale(factor) {
      this.zoom = clamp(this.zoom * factor, 0.45, 3);
      this.requestDraw();
    }
    requestDraw() {
      if (!this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
    }
    draw() {
      const { canvas, model: b, mode, layer } = this;
      const ctx = canvas.getContext("2d");
      if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.resetTransform();
      ctx.clearRect(0, 0, width, height);
      if (!b) return;
      const u = Math.cos(this.yaw), v = Math.sin(this.yaw);
      const s = Math.sin(this.pitch), c = Math.cos(this.pitch);
      const dx = Math.sign(u), dy = Math.sign(v);
      const gap = mode === "explode" ? layerPitch : 1;
      const h = mode === "layer" ? 1 : 1 + (b.h - 1) * gap;
      const scale = 0.89 * this.zoom * Math.min(
        width / (Math.abs(v) * b.w + Math.abs(u) * b.d),
        height / (s * (Math.abs(u) * b.w + Math.abs(v) * b.d) + c * h)
      );
      const visible = (b.renderBlocks ?? b.blocks).filter((p) => {
        if (mode === "layer") return p.z === layer;
        if (mode !== "section" || !p.z) return true;
        return dx * (p.x + 0.5 - b.w / 2) < 0 || dy * (p.y + 0.5 - b.d / 2) < 0;
      });
      const depth = (x, y, z) => (x * u + y * v) * c + z * gap * s;
      visible.sort((a, b2) => depth(a.x, a.y, a.z) - depth(b2.x, b2.y, b2.z));
      const occupied = new Set(visible.map((p) => `${p.x},${p.y},${p.z}`));
      const has = (x, y, z) => occupied.has(`${x},${y},${z}`);
      for (const p of visible) {
        const x = p.x - b.w / 2, y = p.y - b.d / 2, z = (mode === "layer" ? 0 : p.z * gap) - h / 2;
        const color = blockColor(p.part, this.type);
        const face = (x2, y2, ax, ay, bx, by, shade) => {
          ctx.setTransform(
            scale * ax,
            scale * ay,
            scale * bx,
            scale * by,
            width / 2 + scale * (v * x2 - u * y2),
            height / 2 + scale * ((u * x2 + v * y2) * s - (z + 1) * c)
          );
          tile(ctx, p.part, color, shade);
        };
        if (Math.abs(u) > 1e-3 && !has(p.x + dx, p.y, p.z))
          face(x + Number(u > 0), y, -u, v * s, 0, c, "#06152755");
        if (Math.abs(v) > 1e-3 && !has(p.x, p.y + dy, p.z))
          face(x, y + Number(v > 0), v, u * s, 0, c, "#06152724");
        if (gap > 1 || !has(p.x, p.y, p.z + 1)) face(x, y, v, u * s, -u, v * s, "#ffffff24");
      }
      if (b.openBasin && mode !== "section" && !(mode === "layer" && layer === 0)) {
        const z = (mode === "layer" ? 0 : gap) - h / 2 + 1;
        ctx.save();
        ctx.setTransform(scale * v, scale * u * s, -scale * u, scale * v * s, width / 2, height / 2 - scale * z * c);
        ctx.beginPath();
        ctx.rect(-1, -1, 2, 2);
        ctx.clip();
        ctx.fillStyle = "#bb9663";
        ctx.fillRect(-1, -1, 2, 2);
        const half = 1 - rimWidth;
        ctx.beginPath();
        ctx.rect(-half, -half, 2 * half, 2 * half);
        ctx.clip();
        ctx.fillStyle = "#493327";
        ctx.fillRect(-half, -half, 2 * half, 2 * half);
        const drop = (1 - collectorSurface(0.68)) * c / s;
        ctx.fillStyle = "#3598c6";
        ctx.fillRect(-half + u * drop, -half + v * drop, 2 * half, 2 * half);
        ctx.fillStyle = "#9cdff3";
        ctx.fillRect(-0.42 + u * drop, -0.26 + v * drop, 0.48, 0.04);
        ctx.fillRect(0.2 + u * drop, 0.26 + v * drop, 0.29, 0.04);
        ctx.restore();
      }
    }
  }
  const guideStyle = `
.gt3d-guide {
  --bg:#121b25; --panel:#1b2937; --line:#394b5f; --fg:#eff6ff; --muted:#adc0d3;
  --accent:#73e1ce; --ink:#112c30; --lack:#ffc46c; --radius:6px;
  position:absolute; inset:0; z-index:10000; background:#070b12ba; display:grid; place-items:center;
  color:var(--fg); font:13px/1.5 system-ui,'Microsoft YaHei',sans-serif; font-variant-numeric:tabular-nums;
}
html[data-ui-theme=ae] .gt3d-guide {
  --bg:#e5e7f1; --panel:#cbd0e1; --line:#878da6; --fg:#21243a; --muted:#424966;
  --accent:#45589c; --ink:#fff; --lack:#982f24; --radius:1px;
}
html[data-ui-theme=endfield] .gt3d-guide {
  --bg:#f2f2ed; --panel:#e0e0db; --line:#a4a49f; --fg:#161616; --muted:#51514f;
  --accent:#202020; --ink:#fffa00; --lack:#a13218; --radius:0px;
}
.gt3d-guide[hidden], .gt3d-guide [hidden] { display:none !important; }
.gt3d-guide .sg-box {
  display:grid; grid-template-rows:auto minmax(0,1fr); width:min(96vw,1150px); height:min(92%,770px);
  background:var(--bg); border:1px solid var(--line); border-radius:var(--radius); overflow:hidden; box-shadow:0 18px 60px #0006;
}
.gt3d-guide :is(button,input,select) {
  font:inherit; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:var(--radius);
  padding:6px 10px; min-height:34px; min-width:34px; box-shadow:none; cursor:pointer; letter-spacing:normal;
}
.gt3d-guide button:hover { border-color:var(--accent); }
.gt3d-guide button:is([aria-pressed=true],.sg-go) { background:var(--accent); color:var(--ink); border-color:var(--accent); font-weight:700; }
.gt3d-guide .sg-head, .gt3d-guide .sg-row { display:flex; align-items:center; gap:8px; justify-content:space-between; }
.gt3d-guide .sg-head { padding:10px 14px; border-bottom:1px solid var(--line); }
.gt3d-guide .sg-head strong { font-size:16px; white-space:nowrap; }
.gt3d-guide .sg-head input { cursor:text; flex:1; max-width:420px; user-select:text; }
.gt3d-guide input::placeholder,.gt3d-guide .sg-sub { color:var(--muted); font-size:12px; }
.gt3d-guide .sg-body { display:grid; grid-template-columns:22% minmax(0,1fr); min-height:0; }
.gt3d-guide .sg-list,.gt3d-guide .sg-info,.gt3d-guide .sg-content { overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; }
.gt3d-guide .sg-list { padding:8px; border-right:1px solid var(--line); }
.gt3d-guide .sg-list button { display:block; text-align:left; width:100%; margin-bottom:5px; overflow-wrap:anywhere; }
.gt3d-guide .sg-list small { opacity:.82; display:block; font-size:11px; font-weight:400; }
.gt3d-guide .sg-content { display:grid; grid-template-columns:minmax(0,1fr) 36%; grid-template-rows:auto minmax(0,1fr); }
.gt3d-guide .sg-title { grid-column:1/-1; padding:12px; border-bottom:1px solid var(--line); overflow-wrap:anywhere; }
.gt3d-guide .sg-title strong { font-size:16px; }
.gt3d-guide .sg-title button { flex:none; }
.gt3d-guide .sg-view { min-height:0; min-width:0; display:flex; flex-direction:column; padding:12px; gap:8px;
  background:radial-gradient(circle, color-mix(in srgb,var(--line) 58%,transparent) 1px,transparent 1.25px) center/20px 20px; }
.gt3d-guide .sg-view canvas { display:block; flex:1; min-height:0; height:0; width:100%; cursor:grab; touch-action:none; }
.gt3d-guide .sg-view canvas:active { cursor:grabbing; }
.gt3d-guide .sg-view .sg-row { justify-content:center; gap:5px; flex-wrap:wrap; }
.gt3d-guide .sg-view select { width:100%; }
.gt3d-guide .sg-view .sg-sub { text-align:center; }
.gt3d-guide .sg-info { padding:14px; border-left:1px solid var(--line); overflow-wrap:anywhere; }
.gt3d-guide .sg-info .sg-row { padding:5px 0; }
.gt3d-guide .sg-info .sg-row b { flex:none; }
.gt3d-guide .sg-info .sg-sub { margin:6px 0; }
.gt3d-guide .sg-info .sg-lack { color:var(--lack); }
.gt3d-guide .sg-rule { border-top:1px solid var(--line); margin:12px 0 6px; padding-top:10px; font-weight:bold; }
.gt3d-guide .sg-key { display:inline-flex; align-items:center; margin:2px 10px 2px 0; gap:5px; }
.gt3d-guide .sg-key i { width:12px; height:12px; border:1px solid #0003; }
.gt3d-guide .sg-layer { margin:4px 0; text-align:left; width:100%; }
@media (max-width:900px), (max-height:450px) {
  .gt3d-guide .sg-box { width:100%; height:100%; }
  .gt3d-guide .sg-body { grid-template-columns:27% minmax(0,1fr); }
  .gt3d-guide .sg-content { display:block; }
  .gt3d-guide .sg-view { height:clamp(350px,56dvh,500px); }
  .gt3d-guide .sg-info { border-left:0; border-top:1px solid var(--line); }
}
@media (max-width:620px) {
  .gt3d-guide .sg-head { padding:7px; gap:6px; }
  .gt3d-guide .sg-head strong { font-size:14px; }
  .gt3d-guide .sg-head input { font-size:16px; }
  .gt3d-guide .sg-body { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
  .gt3d-guide .sg-list { display:flex; gap:5px; padding:5px; border-right:0; border-bottom:1px solid var(--line); }
  .gt3d-guide .sg-list button { width:auto; margin:0; flex:none; }
  .gt3d-guide .sg-view,.gt3d-guide .sg-title { padding:8px; }
  .gt3d-guide .sg-view button { min-height:38px; min-width:40px; }
}
`;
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
    const groups2 = /* @__PURE__ */ new Map();
    for (const row of rows2) {
      const family = familyOf(row);
      const key = family?.key ?? `single:${row.id}`;
      let group = groups2.get(key);
      if (!group) groups2.set(key, group = { family, rows: [], hits: [] });
      group.rows.push(row);
      if (matches(row)) group.hits.push(row);
    }
    return [...groups2.values()].filter((g) => g.hits.length);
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
  const portals$1 = /* @__PURE__ */ new Set(["portal", "gardenPortal"]);
  const passive = /* @__PURE__ */ new Set(["itemJunction", "junction", "fluidJunction", "pipeWater", "pipeSteam"]);
  function equipment(id, item) {
    return !excluded.has(id) && (item?.device || item?.container || item?.connector);
  }
  function singleBlock(game, id, item) {
    if (game && "isSingleBlockMachine" in game && typeof game.isSingleBlockMachine === "function") {
      return game.isSingleBlockMachine({ type: id });
    }
    return item.device && !item.container && !item.connector && !passive.has(id);
  }
  function machineRoster(bridge) {
    const structures = /* @__PURE__ */ new Map();
    for (const row of bridge.STRUCTURES ?? []) if (row.out) structures.set(row.out, row);
    const groups2 = { 多方块: [], 单方块: [], 配套: [] };
    for (const [id, item] of Object.entries(bridge.ITEMS ?? {})) {
      const row = structures.get(id);
      if (!row && !equipment(id, item)) continue;
      const group = row || portals$1.has(id) || item.multiblock || item.cleanroom ? "多方块" : singleBlock(bridge.Game, id, item) ? "单方块" : "配套";
      const name = item.name || row?.name || id;
      const search = [
        id,
        name,
        group,
        item.searchAliases,
        item.group,
        item.machineType,
        item.voltage,
        item.tier,
        item.container && "容器",
        item.connector && "连接器",
        row && variantText(row)
      ].filter(Boolean).join(" ");
      groups2[group].push({ id, name, group, search });
    }
    return [...groups2.多方块, ...groups2.单方块, ...groups2.配套];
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
  const albumStyle = `
.gt3d-guide .ma-album { display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0; }
.gt3d-guide .ma-bar,.gt3d-guide .ma-count { display:flex;align-items:center;gap:10px;flex-wrap:wrap; }
.gt3d-guide .ma-bar { padding:10px 14px;background:var(--panel);border-bottom:1px solid var(--line); }
.gt3d-guide .ma-count { flex:1;white-space:nowrap; }
.gt3d-guide .ma-count b { font-weight:600;color:var(--accent); }
.gt3d-guide .ma-count progress { width:100px;height:8px;accent-color:var(--accent); }
.gt3d-guide .ma-hint { color:var(--muted);font-size:12px; }
.gt3d-guide .ma-grid { display:grid;grid-template-columns:repeat(auto-fill,minmax(116px,1fr));align-content:start;
  gap:9px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:10px 14px 24px;
  background:linear-gradient(#143851,transparent 230px),#101e2e;color:#f5f9ff; }
.gt3d-guide .ma-grid h3 { grid-column:1/-1;margin:3px 0 0;font-weight:600;font-size:14px;line-height:1.8;color:#a4e3ed;letter-spacing:1px; }
.gt3d-guide .ma-grid button { position:relative;display:grid;grid-template-rows:100px 34px 15px;align-items:center;
  box-sizing:border-box;height:170px;min-height:170px;max-height:none;grid-template-columns:minmax(0,1fr);
  gap:3px;min-width:0;padding:5px 6px 7px;cursor:pointer;color:#eef6ff;border:1px solid #435b71;
  background:linear-gradient(180deg,#426075 0,#587485 50%,#253b50 58%,#1b2c40 59%); }
.gt3d-guide .ma-grid button[data-owned=true] { border-color:#62c8b7;background:linear-gradient(180deg,#326277,#45868a 50%,#235060 58%,#162f3c 59%); }
.gt3d-guide .ma-grid button[data-owned=true]::after { content:'✓';position:absolute;top:3px;right:6px;color:#9bffe3;font-weight:800; }
.gt3d-guide .ma-grid button:is(:hover,:focus-visible) { outline:2px solid #ffd287;outline-offset:0; }
.gt3d-guide .ma-grid canvas { grid-row:1;display:block;margin:auto;width:100%;height:96px;object-fit:contain;image-rendering:pixelated; }
.gt3d-guide .ma-grid [data-owned=false] canvas { filter:brightness(0); }
.gt3d-guide .ma-grid button span { grid-row:2;white-space:normal;line-height:1.3;font-size:12px;overflow:hidden;overflow-wrap:anywhere; }
.gt3d-guide .ma-grid small { grid-row:3;font:10px/1.3 Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#b0c6da; }
.gt3d-guide .sg-head input { min-width:0; }
.gt3d-guide .sg-head { justify-content:flex-start; }
.gt3d-guide .sg-head input { margin-left:auto; }
@media(max-width:800px) {
  .gt3d-guide .ma-count {flex-basis:100%} .gt3d-guide .ma-count progress {flex:1;min-width:40px}
  .gt3d-guide .ma-bar {padding:6px 9px;gap:6px} .gt3d-guide .ma-hint {flex:1;min-width:90px}
  .gt3d-guide .ma-grid {grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;padding:6px 8px}
  .gt3d-guide .sg-head {flex-wrap:wrap} .gt3d-guide .sg-head input {order:4;flex-basis:100%;max-width:none}
  .gt3d-guide .sg-head [data-close] {margin-left:auto}
}
`;
  const normalize$2 = (s) => s.toLowerCase().replaceAll("×", "x");
  const groups = ["多方块", "单方块", "配套"];
  class MachineAlbum {
    constructor(bridge, hooks, showStructure) {
      this.bridge = bridge;
      this.hooks = hooks;
      this.root.className = "ma-album";
      this.root.hidden = true;
      this.root.innerHTML = `<style>${albumStyle}</style>
      <div class="ma-bar">
        <div class="ma-count"><strong>工厂全家福</strong><b></b><progress aria-label="持有进度"></progress></div>
        <span class="ma-hint">黑色为未拥有 · 统计各维度已放置及库存</span>
        <select aria-label="设备类型"><option value="">全部类型</option>${groups.map((g) => `<option>${g}</option>`).join("")}</select>
        <select aria-label="拥有状态"><option value="">全部状态</option><option value="owned">已拥有</option><option value="missing">未拥有</option></select>
      </div>
      <div class="ma-grid"></div>`;
      this.grid = this.root.querySelector(".ma-grid");
      [this.category, this.filter] = this.root.querySelectorAll("select");
      this.category.onchange = this.filter.onchange = () => this.layout();
      this.observer = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const tile2 = e.target;
          if (e.isIntersecting && !this.root.hidden && tile2.isConnected) this.queued.add(tile2);
          else this.queued.delete(tile2);
        }
        this.schedule();
      }, { root: this.grid, rootMargin: "100px" });
      this.grid.onclick = (e) => {
        const tile2 = e.target.closest("[data-machine]");
        if (!tile2) return;
        const id = tile2.dataset.machine;
        if (tile2.dataset.group === "多方块") showStructure(id);
        else this.hooks.recipe(id);
      };
    }
    root = document.createElement("section");
    grid;
    filter;
    category;
    observer;
    queued = /* @__PURE__ */ new Set();
    tiles = /* @__PURE__ */ new Map();
    rows = [];
    owned = /* @__PURE__ */ new Set();
    frame = 0;
    timer;
    query = "";
    show() {
      this.root.hidden = false;
      if (!this.rows.length) this.rows = machineRoster(this.bridge);
      this.refresh(true);
      this.timer ??= window.setInterval(() => this.refresh(false), 800);
    }
    hide() {
      this.root.hidden = true;
      clearInterval(this.timer);
      this.timer = void 0;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.observer.disconnect();
      this.queued.clear();
    }
    search(text2) {
      this.query = text2;
      this.layout();
    }
    refresh(force) {
      const next = ownedMachineIds(this.bridge);
      if (!force && this.rows.every((r) => this.owned.has(r.id) === next.has(r.id))) return;
      this.owned = next;
      const n = this.rows.filter((r) => next.has(r.id)).length;
      this.root.querySelector("b").textContent = `已拥有 ${n} / ${this.rows.length}`;
      const meter = this.root.querySelector("progress");
      meter.max = this.rows.length || 1;
      meter.value = n;
      if (force || this.filter.value) this.layout(false);
      else for (const row of this.rows) {
        const tile2 = this.tiles.get(row.id);
        if (tile2) this.mark(tile2, row);
      }
    }
    mark(tile2, row) {
      const have = this.owned.has(row.id);
      if (have && tile2.dataset.owned === "false" && !GTIDLE_SPECS[row.id] && !this.prepared.has(row.id)) {
        tile2.querySelector("canvas")?.remove();
        this.observer.observe(tile2);
      }
      tile2.dataset.owned = String(have);
      const state = have ? "已拥有" : "未拥有";
      const action = row.group === "多方块" ? "查看结构" : "查看配方";
      tile2.title = `${row.name} · ${state} · ${action}
${row.id}`;
      tile2.setAttribute("aria-label", `${row.name}，${state}，${action}`);
    }
    layout(reset = true) {
      const scroll = reset ? 0 : this.grid.scrollTop;
      const terms = normalize$2(this.query.trim()).split(/\s+/);
      this.observer.disconnect();
      this.queued.clear();
      const frag = document.createDocumentFragment();
      for (const group of groups) {
        if (this.category.value && this.category.value !== group) continue;
        const matches = this.rows.filter((row) => row.group === group && (!this.filter.value || this.owned.has(row.id) === (this.filter.value === "owned")) && terms.every((t) => normalize$2(row.search).includes(t)));
        if (!matches.length) continue;
        const head = document.createElement("h3");
        head.textContent = `${group}  ·  ${matches.length}`;
        frag.append(head);
        for (const row of matches) {
          let tile2 = this.tiles.get(row.id);
          if (!tile2) {
            tile2 = document.createElement("button");
            tile2.type = "button";
            tile2.dataset.machine = row.id;
            tile2.dataset.group = group;
            const label = document.createElement("span");
            label.textContent = row.name;
            const id = document.createElement("small");
            id.textContent = row.id;
            tile2.append(label, id);
            this.tiles.set(row.id, tile2);
          }
          this.mark(tile2, row);
          frag.append(tile2);
          if (!tile2.querySelector("canvas")) this.observer.observe(tile2);
        }
      }
      this.grid.replaceChildren(frag);
      if (!this.grid.childElementCount) this.grid.textContent = "没有符合条件的设备";
      this.grid.scrollTop = scroll;
    }
    prepared = /* @__PURE__ */ new Set();
    preparing = false;
    async prepare(atlas, renderer, ids) {
      this.preparing = true;
      try {
        if (await atlas.ensureUnknownTypes(ids)) renderer.syncTexture();
      } catch (error) {
        console.warn("[GTIdle 3D] 图鉴贴图不可用，使用默认机壳", error);
      } finally {
        for (const id of ids) this.prepared.add(id);
        this.preparing = false;
        this.schedule();
      }
    }
    // Only draw visible models; never rebuild the factory scene for a thumbnail.
    schedule() {
      if (this.frame || !this.queued.size || this.root.hidden) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        const graphics = this.hooks.graphics();
        if (!graphics) return this.schedule();
        const { renderer, atlas } = graphics;
        const pending = [...this.queued].map((tile2) => tile2.dataset.machine).filter((id) => this.owned.has(id) && !GTIDLE_SPECS[id] && !this.prepared.has(id));
        if (pending.length && !this.preparing) void this.prepare(atlas, renderer, pending);
        const start = performance.now();
        for (const tile2 of this.queued) {
          if (pending.includes(tile2.dataset.machine)) continue;
          this.queued.delete(tile2);
          if (!tile2.isConnected || tile2.querySelector("canvas")) continue;
          const id = tile2.dataset.machine;
          const sp = specForGtIdle(id);
          const key = sp.modelKey ?? atlas.tileKeyFor(id, sp.tileKey);
          const tank = key.startsWith("rcTank_");
          const def = {
            ...sp,
            tileKey: key,
            textureKey: sp.tileKey,
            gauges: tank ? (sp.w - 2) * (sp.h - 2) : sp.gauges,
            liquid: tank || id === "collector" || key === "power_reactor" ? { level: 0.65, color: [0.16, 0.56, 0.91] } : void 0
          };
          const canvas = document.createElement("canvas");
          canvas.width = 224;
          canvas.height = 184;
          renderer.drawPortrait(canvas, def);
          tile2.prepend(canvas);
          this.observer.unobserve(tile2);
          if (performance.now() - start > 5) break;
        }
        if (!this.preparing) this.schedule();
      });
    }
  }
  const portals = ["portal", "gardenPortal"];
  const modes = { full: "完整", section: "剖视", layer: "分层", explode: "展开" };
  const typeOf = (s) => s.out || s.id;
  const isTank = (s) => typeOf(s).startsWith("rcTank_");
  const status = (s) => s.retiredStructure ? "已退役" : s.blocked || s.disabled ? "已禁用" : !s.out || portals.includes(typeOf(s)) ? "仅展示" : "";
  const esc$3 = (text2) => text2.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const normalize$1 = (text2) => text2.toLowerCase().replaceAll("×", "x");
  class StructureGuide {
    constructor(bridge, host, onPreview, hooks) {
      this.bridge = bridge;
      this.onPreview = onPreview;
      const root = this.root;
      root.className = "gt3d-guide";
      root.hidden = true;
      root.innerHTML = `<style>${guideStyle}</style>
      <div class="sg-box" role="dialog" aria-modal="true" aria-label="机器图鉴">
        <div class="sg-head">
          <button type="button" data-page="album">全家福</button>
          <button type="button" data-page="structure">结构图鉴</button>
          <input type="search" placeholder="搜索结构、材料或 ID" aria-label="搜索结构、材料或 ID">
          <button type="button" data-close>关闭</button></div>
        <div class="sg-body"><div class="sg-list"></div>
          <div class="sg-content">
            <div class="sg-title sg-row"></div>
            <div class="sg-view">
              <div class="sg-row">${Object.entries(modes).map(([key, name]) => `<button type="button" data-mode="${key}">${name}</button>`).join("")}</div>
              <select aria-label="查看层数"></select>
              <canvas aria-label="结构等距模型"></canvas>
              <div class="sg-row">
                <button type="button" data-turn="-1" aria-label="左转">↶</button>
                <button type="button" data-turn="1" aria-label="右转">↷</button>
                <button type="button" data-reset>复位</button>
                <button type="button" data-scale="0.8" aria-label="缩小">−</button>
                <button type="button" data-scale="1.25" aria-label="放大">＋</button>
              </div><div class="sg-sub">拖动旋转 · 滚轮或双指缩放</div>
            </div>
            <div class="sg-info"></div>
          </div>
        </div>
      </div>`;
      host.append(root);
      this.search = root.querySelector("input");
      this.list = root.querySelector(".sg-list");
      this.info = root.querySelector(".sg-info");
      this.content = root.querySelector(".sg-content");
      this.layers = root.querySelector("select");
      this.canvas = new GuideCanvas(root.querySelector("canvas"));
      this.album = new MachineAlbum(bridge, hooks, (id) => {
        this.page(false, id);
        this.list.querySelector("[aria-pressed=true]")?.focus();
      });
      root.querySelector(".sg-box").append(this.album.root);
      this.search.oninput = () => {
        if (this.album.root.hidden) this.filter();
        else this.album.search(this.albumQuery = this.search.value);
      };
      this.layers.onchange = () => this.view("layer", this.layers.selectedIndex);
      root.onkeydown = (e) => {
        if (e.key !== "Escape" && e.key !== "F9") e.stopPropagation();
        if (e.key !== "Tab") return;
        const controls = [...root.querySelectorAll("button,input,select")].filter((el) => el.getClientRects().length);
        const end = controls.at(-1);
        if (e.shiftKey && e.target === controls[0]) {
          e.preventDefault();
          end?.focus();
        }
        if (!e.shiftKey && e.target === end) {
          e.preventDefault();
          controls[0]?.focus();
        }
      };
      root.onclick = (e) => {
        if (e.target === root) return this.close();
        const btn = e.target.closest("button");
        if (!btn) return;
        const d = btn.dataset;
        if ("close" in d) this.close();
        else if (d.page) this.page(d.page === "album");
        else if (d.row) this.select(this.rows[Number(d.row)]);
        else if (d.mode) this.view(d.mode);
        else if (d.turn) this.canvas.turn(Number(d.turn));
        else if (d.scale) this.canvas.scale(Number(d.scale));
        else if ("reset" in d) this.canvas.reset();
        else if (d.layer) {
          this.view("layer", Number(d.layer));
          this.content.scrollTop = 0;
        } else if ("preview" in d && this.current && !status(this.current)) {
          const id = this.current.id;
          this.close();
          this.onPreview(id);
        }
      };
    }
    root = document.createElement("div");
    search;
    list;
    content;
    info;
    layers;
    canvas;
    rows = [];
    current;
    model;
    mode = "full";
    layer = 0;
    returnFocus;
    album;
    albumQuery = "";
    get isOpen() {
      return !this.root.hidden;
    }
    page(album, id) {
      this.root.querySelector(".sg-body").hidden = album;
      this.root.querySelectorAll("[data-page]").forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.page === "album" === album));
      });
      this.search.placeholder = album ? "搜索机器、名称或 ID" : "搜索结构、材料或 ID";
      this.search.setAttribute("aria-label", this.search.placeholder);
      if (album) {
        this.search.value = this.albumQuery;
        this.album.show();
      } else {
        this.album.hide();
        this.search.value = "";
        this.filter(id);
      }
    }
    toggle() {
      if (this.isOpen) return this.close();
      if (document.activeElement instanceof HTMLElement) this.returnFocus = document.activeElement;
      this.root.hidden = false;
      this.page(true);
      if (window.matchMedia("(pointer:fine)").matches) this.search.focus();
      else this.root.querySelector("[data-close]").focus();
    }
    close() {
      if (!this.isOpen) return;
      this.album.hide();
      this.root.hidden = true;
      this.returnFocus?.focus({ preventScroll: true });
      this.returnFocus = void 0;
    }
    name(s) {
      return s.name || this.bridge.ITEMS[typeOf(s)]?.name || specForGtIdle(typeOf(s)).name || s.id;
    }
    filter(selectedId) {
      const all = [...this.bridge.STRUCTURES ?? []];
      for (const id of portals) if (!all.some((s) => typeOf(s) === id)) all.push({ id });
      const terms = normalize$1(this.search.value.trim()).split(/\s+/);
      const tanks = all.filter(isTank);
      let tankShown = false;
      this.rows = all.filter((s) => {
        if (selectedId?.startsWith("rcTank_") && isTank(s) && typeOf(s) !== selectedId) return false;
        if (tankShown && isTank(s)) return false;
        const materials = Object.keys(s.input ?? {}).map((id) => `${id} ${this.bridge.ITEMS[id]?.name ?? ""}`);
        const text2 = normalize$1([s.id, s.out, this.name(s), status(s), isTank(s) ? "RC 储罐 蓄水器" : "", ...materials].join(" "));
        if (!terms.every((t) => text2.includes(t))) return false;
        if (isTank(s)) tankShown = true;
        return true;
      });
      this.list.innerHTML = this.rows.map((s, i) => {
        const spec = specForGtIdle(typeOf(s));
        const title = isTank(s) ? "RC 储罐" : this.name(s);
        const detail = isTank(s) ? `${tanks.length} 种规格` : `${spec.w} × ${spec.d} × ${spec.h}`;
        return `<button type="button" data-row="${i}">${esc$3(title)}<small>${detail} ${status(s)}</small></button>`;
      }).join("") || "未找到匹配的结构";
      this.list.scrollTo(0, 0);
      this.content.hidden = !this.rows.length;
      if (this.rows.length) this.select(this.rows.find((s) => typeOf(s) === selectedId) ?? this.rows[0]);
    }
    select(s) {
      this.current = s;
      this.list.querySelectorAll("button").forEach((btn, i) => btn.setAttribute("aria-pressed", String(this.rows[i] === s)));
      const type = typeOf(s), spec = specForGtIdle(type);
      const b = this.model = modelFor(spec);
      const label = status(s);
      const detail = b ? `${b.w} × ${b.d} × ${b.h} · ${b.blocks.length} 方块${"schematic" in b && b.schematic ? " · 示意模型" : ""}` : "未提供模型";
      const action = label ? `<strong>${label}</strong>` : `<button class="sg-go" type="button" data-preview>${isTank(s) ? "选择规格" : "预览选址"}</button>`;
      this.root.querySelector(".sg-title").innerHTML = `<div><strong>${esc$3(this.name(s))}</strong>
      <div class="sg-sub">${detail}</div></div>${action}`;
      const { Game, ITEMS, ui } = this.bridge;
      const input = !label && Game.structureInputs?.(s.id) || s.input || {};
      const stock = Game.craftQuantityReader?.(ui.dim);
      const materials = Object.entries(input).map(([id, need]) => {
        const have = stock?.owned(id) ?? Game.count?.(id, ui.dim);
        const lack = have !== void 0 && have < need;
        return `<div class="sg-row"><span>${esc$3(ITEMS[id]?.name || id)}</span>
        <b class="${lack ? "sg-lack" : ""}">${have ?? "—"} / ${need}</b></div>`;
      }).join("");
      const levels = b?.layers.map((name, z) => `第 ${z + 1} 层 · ${esc$3(name)} · ${b.blocks.filter((p) => p.z === z).length} 块`) ?? [];
      this.layers.innerHTML = levels.map((name) => `<option>${name}</option>`).join("");
      this.info.innerHTML = `<strong>建造材料</strong> <span class="sg-sub">库存 / 需要</span>
      ${materials || '<div class="sg-sub">无建造配方</div>'}
      <div class="sg-sub">${label ? `${label} · 不可建造` : "缺料也可预览选址，不消耗材料"}</div>
      <div>${esc$3(s.note ?? "")}</div>
      ${b ? `<div class="sg-rule">模型部件</div><div class="sg-legend"></div>
      <div class="sg-sub">${esc$3(b.note)}</div><div class="sg-rule">分层查看 · 共 ${b.h} 层</div>
      ${levels.map((name, z) => `<button type="button" class="sg-layer" data-layer="${z}">${name}</button>`).join("")}` : ""}`;
      this.info.scrollTop = this.content.scrollTop = 0;
      this.canvas.reset();
      this.view("full", 0);
    }
    view(mode, layer = this.layer) {
      this.mode = mode;
      this.layer = layer;
      this.layers.hidden = mode !== "layer" || !this.model;
      this.layers.selectedIndex = layer;
      this.root.querySelectorAll("[data-mode],[data-layer]").forEach((btn) => {
        const active = btn.dataset.mode === mode || mode === "layer" && Number(btn.dataset.layer) === layer;
        btn.setAttribute("aria-pressed", String(active));
      });
      const type = typeOf(this.current);
      this.canvas.show(type, this.model, this.mode, layer);
      if (!this.model) return;
      const counts = /* @__PURE__ */ new Map();
      for (const { part, z } of this.model.blocks) {
        if (mode !== "layer" || z === layer) counts.set(part, (counts.get(part) ?? 0) + 1);
      }
      this.info.querySelector(".sg-legend").innerHTML = [...counts].map(([part, n]) => `<span class="sg-key"><i style="background:${blockColor(part, type)}"></i>${parts[part]} ×${n}</span>`).join("");
    }
  }
  const TILE = 16;
  const COLS = 32;
  class Atlas {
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
  function rayAABB(ray, min, max) {
    let tmin = -Infinity, tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      const o = ray.origin[i], d = ray.dir[i];
      if (Math.abs(d) < 1e-9) {
        if (o < min[i] || o > max[i]) return null;
      } else {
        let t1 = (min[i] - o) / d;
        let t2 = (max[i] - o) / d;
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
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV);
  float a = t.a * uAlpha;
  if (a < 0.02) discard;
  outColor = vec4(t.rgb * vColor * vShade, a);
}`;
  class MeshBuilder {
    data = [];
    count = 0;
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
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.chunkTex = this.bakeChunkTexture("classic", "overworld");
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
    }
    gl;
    atlas;
    prog;
    tex;
    chunkTex;
    decalTex = null;
    decals = null;
    uVP;
    uTex;
    uAlpha;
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
    animFrame = 0;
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
      const oldTex = this.chunkTex;
      this.chunkTex = this.bakeChunkTexture(this.theme, this.dimBiome);
      if (oldTex) gl.deleteTexture(oldTex);
      this.groundSig = "";
      this.shadowSig = "";
    }
    bakeChunkTexture(theme, biome) {
      const gl = this.gl;
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      if (theme === "ae") {
        const tint = biome === "nether" ? [1.08, 0.92, 0.92] : biome === "garden" ? [0.92, 1.06, 0.95] : [1, 1, 1];
        for (let gx = 0; gx < 16; gx++) {
          for (let gy = 0; gy < 16; gy++) {
            const ox = gx * 16, oy = gy * 16;
            const n = ((gx * 73856093 ^ gy * 19349663) & 15) - 7;
            const isBorder = gx === 0 || gy === 0;
            const baseR = Math.min(255, Math.round(((isBorder ? 174 : 158) + n) * tint[0]));
            const baseG = Math.min(255, Math.round(((isBorder ? 190 : 162) + n) * tint[1]));
            const baseB = Math.min(255, Math.round(((isBorder ? 204 : 182) + n) * tint[2]));
            ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
            ctx.fillRect(ox, oy, 16, 16);
            ctx.fillStyle = isBorder ? "#32a9c2" : "#cfd3e2";
            ctx.fillRect(ox, oy, 16, 1);
            ctx.fillRect(ox, oy, 1, 16);
            ctx.fillStyle = isBorder ? "#1d768c" : "#7a7f96";
            ctx.fillRect(ox + 15, oy, 1, 16);
            ctx.fillRect(ox, oy + 15, 16, 1);
            ctx.fillStyle = isBorder ? "#d6f7ff" : "#e4e7f2";
            ctx.fillRect(ox + 2, oy + 2, 1, 1);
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
            ctx.fillStyle = `rgb(${Math.min(255, v + tr)},${Math.min(255, v + tg)},${Math.min(255, v + tb)})`;
            ctx.fillRect(ox, oy, 16, 16);
            ctx.fillStyle = isBorder ? "#9a9a94" : "#d8d8d3";
            ctx.fillRect(ox, oy, 16, 1);
            ctx.fillRect(ox, oy, 1, 16);
            ctx.fillStyle = isBorder ? "#242424" : "#b2b2ab";
            ctx.fillRect(ox, oy, 2, 2);
          }
        }
      } else {
        const dstImg = ctx.createImageData(256, 256);
        const dst = dstImg.data;
        const hash2 = (x, y, seed = 0) => {
          let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed + 1, 3266489917);
          h = Math.imul(h ^ h >>> 13, 1274126177);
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
                dst[di] = Math.max(0, Math.min(255, Math.round(r)));
                dst[di + 1] = Math.max(0, Math.min(255, Math.round(g)));
                dst[di + 2] = Math.max(0, Math.min(255, Math.round(b)));
                dst[di + 3] = 255;
              }
            }
          }
        }
        ctx.putImageData(dstImg, 0, 0);
      }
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
      const shSig = this.theme + "|" + s.nodes.map((m) => `${m.id}:${m.x},${m.y}`).join(";");
      if (shSig !== this.shadowSig || !this.shadows) {
        this.shadowSig = shSig;
        const shb = new MeshBuilder();
        const shCol = this.theme === "endfield" ? [0.68, 0.68, 0.66] : this.theme === "ae" ? [0.42, 0.44, 0.52] : [0.03, 0.035, 0.045];
        for (const m of s.nodes) {
          const def = resolveVisual(m);
          if (!def) continue;
          const pad = 0.1;
          shb.quad(
            [m.x - pad, m.y - pad, 0.012],
            [m.x + def.w + pad, m.y - pad, 0.012],
            [m.x + def.w + pad, m.y + def.d + pad, 0.012],
            [m.x - pad, m.y + def.d + pad, 0.012],
            this.atlas.uvOf("__white"),
            shCol,
            1
          );
        }
        this.shadows = this.upload(this.shadows, shb.data, shb.count);
        this.shadowQuads = shb.count / 6;
      }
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
      this.effectTick = -1;
      const db = new MeshBuilder();
      for (const m of s.nodes) {
        const def = resolveVisual(m);
        if (!def) continue;
        const model = this.machineModel(def, m);
        const { tiles, isMulti, plan, rot } = model;
        if (ghostIds.has(m.id)) {
          ghostB.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, [0.16, 0.2, 0.26], 0, rot);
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
          } else {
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
          const zBg = def.h + 0.016;
          const zFg = def.h + 0.022;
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
    /** 机器三面贴图：优先 GT 合成面（含 4 帧 ACTIVE 动画），其次机壳，最后兜底 */
    /** 独立 60fps 轻量流向箭头层：每帧只重建活跃/高亮管线的极少顶点，实现丝滑方向流动 */
    updateFlowPulses(nowSec) {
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
      const hash01 = (n) => {
        const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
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
          const sway = Math.sin(nowSec * (1.4 + h3 * 1.2) + i) * 0.45;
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
          const prog = phase - Math.floor(phase);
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
      const b = new MeshBuilder(), white = this.atlas.uvOf("__white");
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
      this.effectBuf = this.upload(this.effectBuf, b.data, b.count);
    }
    /** 用独立的颜色、深度缓冲绘制透明图鉴，不切换游戏相机或重建场景。 */
    drawPortrait(canvas, def) {
      const { width, height } = canvas;
      const ctx = canvas.getContext("2d");
      const gl = this.gl;
      if (!ctx || !width || !height || gl.isContextLost()) return;
      const mesh = new MeshBuilder();
      const m = { id: "", type: def.tileKey, x: 0, y: 0, rot: 0, status: "running", progress: 0 };
      this.drawMachine(mesh, def, m, [1, 1, 1], this.machineModel(def, m), "portrait");
      const { w, d, h } = def;
      const span = (w + d) * Math.SQRT1_2;
      const ppu = 0.92 * Math.min(width / span, height / (span / 2 + h * Math.sqrt(0.75)));
      const halfW = width / (2 * ppu), halfH = height / (2 * ppu);
      const offset = h * Math.sqrt(0.375);
      const view = mat4IsoView([w / 2 - offset, d / 2 - offset, 0]);
      const vp = mat4Multiply(mat4Ortho(-halfW, halfW, halfH, -halfH, 0.1, 1e3), view);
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
        gl.viewport(0, 0, width, height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.BLEND);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniformMatrix4fv(this.uVP, false, vp);
        gl.uniform1f(this.uAlpha, 1);
        buf = this.upload(null, mesh.data, mesh.count);
        this.draw(buf);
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
    machineModel(def, m) {
      const active = m.status === "running";
      const key = def.tileKey;
      const tiles = this.tilesFor(key, active, this.animFrame, def.tier);
      const isMulti = !!def.multiblock || key === "portal" || key === "gardenPortal";
      const plan = isMulti ? modelFor(def) : void 0;
      const rot = isMulti ? 0 : m.rot;
      return { key, active, tiles, isMulti, plan, rot };
    }
    /** 只画机器本体；图鉴与实景共用贴图、箱子拼接和控制器，图鉴不加入装配裁切或动态效果。 */
    drawMachine(sb, def, m, tint, model, mode) {
      const { key, active, tiles, isMulti, plan, rot } = model;
      if (plan) {
        const preview = mode === "portrait";
        this.drawBlueprint(sb, plan, def, m, m.x, m.y, tint, preview ? void 0 : def.inspection, preview);
        return;
      }
      if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, 0);
        sb.box(m.x, m.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, tint, 1, 0);
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, def.h - 1, 0);
      } else if (key === "chest" && def.w === 2 && def.d === 1 && this.atlas.has("vanilla:dchest_front_l")) {
        sb.box(m.x, m.y, 1, 1, def.h, "vanilla:dchest_top_l", "vanilla:chest_side", "vanilla:dchest_front_l", this.atlas, tint, 0, 0);
        sb.box(m.x + 1, m.y, 1, 1, def.h, "vanilla:dchest_top_r", "vanilla:chest_side", "vanilla:dchest_front_r", this.atlas, tint, 0, 0);
      } else {
        sb.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, rot);
      }
      if (!isMulti && steamRotors.has(key) && (rot === 0 || rot === 1)) {
        this.rotorWindow(sb, m.x, m.y, 0, rot === 1, active && mode === "scene");
      }
      if (!isMulti) return;
      const activeCtrl = `mb:${key}:ctrl:active`;
      const ctrl = active && this.atlas.has(activeCtrl) ? activeCtrl : `mb:${key}:ctrl`;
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
    drawPortal(mesh, plan, garden, x, y, tint, view) {
      const frame = this.atlas.uvOf(garden ? "casing:mc_garden_portal:side" : "casing:mc_obsidian:side");
      const surface = this.atlas.uvOf(garden ? "field:gardenPortal" : "field:portal");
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
        this.drawPortal(mesh, plan, key === "gardenPortal", ox, oy, tint, view);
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
      const ctrl = atlas.uvOf(atlas.has(face) ? face + (active && atlas.has(face + ":active") ? ":active" : "") : this.tilesFor(control, active && !def.residualHeat, this.animFrame).front);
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
          mesh.quad([left, back, depth], [right, back, depth], [right, front, depth], [left, front, depth], white, water, 1);
          continue;
        }
        if (p.part === "w" || p.part === "j" || p.part === "q" && key.startsWith("rcTank_")) {
          const mat = key.split("_")[1];
          const tile2 = `rc:${mat}:${p.part}`;
          const panel = atlas.uvOf(atlas.has(tile2) ? tile2 : "casing:solid_steel:side");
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
    tilesFor(type, active = false, frame = 0, tierHint) {
      const a = this.atlas;
      if (a.has(`mb:${type}:body`)) {
        const body = `mb:${type}:body`;
        const top2 = a.has(`mb:${type}:top`) ? `mb:${type}:top` : body;
        return { top: top2, side: body, front: body };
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
      const side = a.has(`m:${type}:side`) ? `m:${type}:side` : `${fb}:side`;
      const topAnim = `m:${type}:top:active:${frame % 4}`;
      const topActive = `m:${type}:top:active`;
      const frontAnim = `m:${type}:front:active:${frame % 4}`;
      const frontActive = `m:${type}:front:active`;
      const top = active && a.has(topAnim) ? topAnim : active && a.has(topActive) ? topActive : a.has(`m:${type}:top`) ? `m:${type}:top` : `${fb}:top`;
      const front = active && a.has(frontAnim) ? frontAnim : active && a.has(frontActive) ? frontActive : a.has(`m:${type}:front`) ? `m:${type}:front` : side;
      return { top, side, front };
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
        if (this.shadows) this.draw(this.shadows);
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
        tbl[zi] = nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.6 + Math.max(0, nz) * 0.6;
      } else if (w.medium === "power") {
        tbl[zi] = nz === -2 ? 0.22 : nz === -3 ? 0.5 : nz === 0 ? 1.15 : 1.8 + nz * 0.5;
      } else if (w.medium === "fluid") {
        tbl[zi] = nz === 2 ? 0.45 : nz === 0 ? 1.85 : nz === -1 ? 1.1 : 1.5 + Math.abs(nz - 1) * 0.3;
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
      const d1x = Math.sign(x1 - x0), d1y = Math.sign(y1 - y0), d1z = Math.sign(z1 - z0);
      const d2x = Math.sign(x2 - x1), d2y = Math.sign(y2 - y1), d2z = Math.sign(z2 - z1);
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
      const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0), dz = Math.sign(z1 - z0);
      const steps = Math.abs(x1 - x0) + Math.abs(y1 - y0) + Math.abs(z1 - z0);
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
      const maxDz = Math.min(h - 1, MAX_Z);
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
      const maxSideZ = Math.min(hZ - 1, MAX_Z);
      for (let dz = 0; dz <= maxSideZ; dz++) {
        const zBias = w.medium === "fluid" ? dz === 1 ? 0 : dz === 0 ? 0.5 : 0.75 : Math.abs(dz - prefZ) * 0.45;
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
      const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const hWeight = distAB > 18 ? 1.25 : 1.08;
      const maxCost = strict ? Math.max(4.5 * distAB + 56, 48) : Math.max(6 * distAB + 240, 220);
      const maxExpansions = strict ? Math.min(12e3, Math.max(3e3, distAB * 240)) : Math.min(4500, Math.max(1500, distAB * 100));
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
          const h = (Math.abs(sx - gcx) + Math.abs(sy - gcy)) * hWeight + Math.abs(sz - prefZ) * 0.6;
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
            const h = (Math.abs(nx - gcx) + Math.abs(ny - gcy)) * hWeight + Math.abs(nz - prefZ) * 0.6;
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
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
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
  const PLUGIN_VERSION = "0.19.0";
  const PLUGIN_CHANGELOG = [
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
  function isManualCraftRecipe(bridge, r) {
    if (!r) return false;
    if (typeof bridge.Game.isAutoCraftRecipe === "function") {
      return !!bridge.Game.isAutoCraftRecipe(r);
    }
    return !r.buildingOnly && !r.machine && !r.eu && !r.steam && !r.fuelTicks && !r.cauldronCraft && !r.structure && !["rocket", "launchPad"].includes(r.out);
  }
  function recipeOutputsMap(r) {
    if (r.outputs && Object.keys(r.outputs).length > 0) return r.outputs;
    return r.out ? { [r.out]: r.n || 1 } : {};
  }
  function recipeInputsMap(r, manual) {
    return (manual ? r.input : r.catalogInput || r.input) ?? {};
  }
  function recipeToolsMap(r) {
    const out = {};
    if (r.tool) out[r.tool] = (out[r.tool] ?? 0) + (r.wear || 1);
    for (const [k, v] of Object.entries(r.tools ?? {})) {
      if (v > 0) out[k] = (out[k] ?? 0) + v;
    }
    return out;
  }
  function getCandidateRecipes(bridge, itemId) {
    const normId = bridge.Catalog?.itemId ? bridge.Catalog.itemId(itemId) : itemId;
    let rows2 = [];
    if (bridge.Catalog?.recipes) {
      rows2 = [...bridge.Catalog.recipes(normId, "makes")];
    } else {
      const all = bridge.RECIPES ?? Object.values(bridge.RECIPE_BY_ID ?? {});
      rows2 = all.filter((r) => {
        const outs = recipeOutputsMap(r);
        return (outs[normId] ?? 0) > 0;
      });
    }
    const strict = !!bridge.Game.state.settings?.strict;
    return rows2.filter((r) => {
      if (!r || r.blocked || r.buildingOnly) return false;
      if (strict && r.audited === false) return false;
      const outs = recipeOutputsMap(r);
      return (outs[normId] ?? 0) > 0;
    });
  }
  function getBookmarkedRecipeIds(bridge) {
    const bm = bridge.Game.state.bookmarks?.recipes ?? [];
    return bm.map((id) => bridge.Catalog?.recipeId ? bridge.Catalog.recipeId(id) : id);
  }
  function readMachineBufferStock(bridge, dim, itemId) {
    const def = bridge.ITEMS[itemId];
    if (!def || def.tool) return 0;
    let total = 0;
    for (const d of bridge.Game.state.devices) {
      if (!d.deployed || d.dim !== dim) continue;
      if (def.fluid) {
        total += (d.buffer?.[itemId] ?? 0) + (d.fluids?.[itemId] ?? 0);
      } else {
        total += d.itemBuffer?.out?.[itemId] ?? 0;
      }
    }
    return Math.max(0, total);
  }
  function readLiveStock(bridge, dim, itemId, qtyReader) {
    const def = bridge.ITEMS[itemId];
    if (!def) return 0;
    if (def.tool) {
      if (qtyReader) return Math.max(0, qtyReader.wear(itemId) || 0);
      const tools = bridge.Game.state.tools;
      return Math.max(0, tools?.[itemId] ?? 0);
    }
    let base = 0;
    if (qtyReader) {
      base = Math.max(0, qtyReader.owned(itemId) || 0);
    } else if (typeof bridge.Game.count === "function") {
      try {
        base = Math.max(0, bridge.Game.count(itemId, dim) || 0);
      } catch {
      }
    } else {
      const st = bridge.Game.state;
      base = def.fluid ? st.fluids?.[itemId] ?? 0 : st.inventory?.[itemId] ?? 0;
      for (const c of bridge.Game.state.containers) {
        if (!c.deployed || c.dim !== dim) continue;
        if (def.fluid) base += c.fluids?.[itemId] ?? 0;
        else base += c.inventory?.[itemId] ?? 0;
      }
    }
    return Math.max(0, base + readMachineBufferStock(bridge, dim, itemId));
  }
  function findStockNodeIds(bridge, dim, itemId) {
    const isFluid = !!bridge.ITEMS[itemId]?.fluid;
    const hits = [];
    for (const c of bridge.Game.state.containers) {
      if (!c.deployed || c.dim !== dim) continue;
      const n = isFluid ? c.fluids?.[itemId] ?? 0 : c.inventory?.[itemId] ?? 0;
      if (n > 0) hits.push({ id: c.id, n });
    }
    for (const d of bridge.Game.state.devices) {
      if (!d.deployed || d.dim !== dim) continue;
      const n = isFluid ? (d.buffer?.[itemId] ?? 0) + (d.fluids?.[itemId] ?? 0) : (d.itemBuffer?.out?.[itemId] ?? 0) + (d.itemBuffer?.in?.[itemId] ?? 0);
      if (n > 0) hits.push({ id: d.id, n });
    }
    hits.sort((a, b) => b.n - a.n);
    return hits.map((x) => x.id);
  }
  function readDeviceFluids(bridge, dev) {
    const map = /* @__PURE__ */ new Map();
    for (const [k, v] of Object.entries(dev.buffer ?? {})) {
      if (v > 0.5 && bridge.ITEMS[k]?.fluid) map.set(k, (map.get(k) ?? 0) + v);
    }
    for (const [k, v] of Object.entries(dev.fluids ?? {})) {
      if (v > 0.5 && bridge.ITEMS[k]?.fluid) map.set(k, (map.get(k) ?? 0) + v);
    }
    return [...map.entries()].map(([fluidId, n]) => ({ fluidId, n })).sort((a, b) => b.n - a.n);
  }
  function findDeployedMachinesForRecipe(bridge, dim, r) {
    if (!r.machine || r.structure) return [];
    let types;
    if (typeof bridge.Game.recipeMachineTypes === "function") {
      types = new Set(bridge.Game.recipeMachineTypes(r));
    } else {
      types = /* @__PURE__ */ new Set([r.machine]);
    }
    const reqFluids = Object.entries(recipeInputsMap(r, false)).filter(([k, v]) => v > 0 && bridge.ITEMS[k]?.fluid).map(([k]) => k);
    const scored = [];
    for (const d of bridge.Game.state.devices) {
      if (!d.deployed || d.dim !== dim || !types.has(d.type)) continue;
      const devExt = d;
      const curRec = d.active?.recipe ?? d.lastRecipe;
      let score = 0;
      if (reqFluids.length > 0) {
        const matched = reqFluids.filter((f) => (d.buffer?.[f] ?? 0) + (d.fluids?.[f] ?? 0) > 0.5).length;
        score += matched * 100;
      }
      if (r.circuit !== void 0 && devExt.config?.circuit === r.circuit) score += 20;
      if (curRec === r.id) score += 10;
      if (!d.active && !d.paused) score += 4;
      else if (!d.paused) score += 2;
      scored.push({ id: d.id, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((x) => x.id);
  }
  function pickRecipeForItem(bridge, itemId, plan, bookmarkIds, explicitRecipeId) {
    const candidates = getCandidateRecipes(bridge, itemId);
    if (!candidates.length) return { recipe: null, candidates };
    const byId = new Map(candidates.map((r) => [r.id, r]));
    const normRid = (id) => id && bridge.Catalog?.recipeId ? bridge.Catalog.recipeId(id) : id;
    const forcedId = normRid(explicitRecipeId || plan.recipeOverrides[itemId]);
    if (forcedId && byId.has(forcedId)) {
      return { recipe: byId.get(forcedId), candidates };
    }
    if (!explicitRecipeId && plan.stopItems.includes(itemId)) {
      return { recipe: null, candidates };
    }
    for (const bmId of bookmarkIds) {
      const hit = byId.get(bmId);
      if (hit) return { recipe: hit, candidates };
    }
    if (explicitRecipeId === "") {
      return { recipe: candidates[0], candidates };
    }
    if (candidates.length === 1 && isManualCraftRecipe(bridge, candidates[0])) {
      return { recipe: candidates[0], candidates };
    }
    return { recipe: null, candidates };
  }
  function solveCraftingChecklist(bridge, plan, dim) {
    const qtyReader = typeof bridge.Game.craftQuantityReader === "function" ? bridge.Game.craftQuantityReader(dim) : null;
    const bookmarkIds = getBookmarkedRecipeIds(bridge);
    const stopSet = new Set(plan.stopItems);
    const checkedSet = new Set(plan.checkedSteps);
    const realStockCache = /* @__PURE__ */ new Map();
    const realStockOf = (id) => {
      let v = realStockCache.get(id);
      if (v === void 0) {
        v = readLiveStock(bridge, dim, id, qtyReader);
        realStockCache.set(id, v);
      }
      return v;
    };
    const virtualStock = /* @__PURE__ */ new Map();
    const getVirtual = (id) => {
      let v = virtualStock.get(id);
      if (v === void 0) {
        v = plan.deductStock ? realStockOf(id) : 0;
        virtualStock.set(id, v);
      }
      return v;
    };
    const addVirtual = (id, delta) => {
      virtualStock.set(id, getVirtual(id) + delta);
    };
    const rawNeeded = /* @__PURE__ */ new Map();
    const stepAcc = /* @__PURE__ */ new Map();
    const stepOrder = [];
    const byproductsMap = /* @__PURE__ */ new Map();
    let ops = 0;
    const MAX_OPS = 600;
    const recordRaw = (id, amount, opts) => {
      const prev = rawNeeded.get(id);
      if (prev) {
        prev.needed += amount;
      } else {
        rawNeeded.set(id, {
          needed: amount,
          isTool: !!opts?.isTool,
          toolKind: opts?.toolKind,
          candidates: opts?.candidates ?? getCandidateRecipes(bridge, id).length
        });
      }
    };
    const ensureTool = (kind, wear) => {
      const choices = bridge.Catalog?.toolChoices ? bridge.Catalog.toolChoices(kind) : [kind];
      const avail = choices.reduce((s, id) => s + realStockOf(id), 0);
      const repId = choices[0] || kind;
      const prev = rawNeeded.get(`tool:${kind}`);
      if (prev) {
        prev.needed += wear;
      } else {
        rawNeeded.set(`tool:${kind}`, {
          needed: wear,
          isTool: true,
          toolKind: kind,
          candidates: getCandidateRecipes(bridge, repId).length
        });
        realStockCache.set(`tool:${kind}`, avail);
      }
    };
    const ensureItem = (itemId, amount, stack, explicitRecipeId) => {
      if (amount <= 0 || ++ops > MAX_OPS) return 0;
      const avail = getVirtual(itemId);
      const take = Math.min(avail, amount);
      if (take > 0) addVirtual(itemId, -take);
      const shortage = amount - take;
      if (shortage <= 1e-9) return 0;
      const { recipe, candidates } = pickRecipeForItem(bridge, itemId, plan, bookmarkIds, explicitRecipeId);
      if (!recipe || stack.includes(recipe.id)) {
        recordRaw(itemId, shortage, { candidates: candidates.length });
        return 0;
      }
      const manual = isManualCraftRecipe(bridge, recipe);
      const outs = recipeOutputsMap(recipe);
      const perBatch = outs[itemId] || recipe.n || 1;
      const batches2 = Math.ceil(shortage / perBatch);
      const nextStack = [...stack, recipe.id];
      let maxChildDepth = -1;
      const inputs = recipeInputsMap(recipe, manual);
      for (const [inId, inAmt] of Object.entries(inputs)) {
        if (!(inAmt > 0) || bridge.ITEMS[inId]?.tool) continue;
        const d = ensureItem(inId, inAmt * batches2, nextStack);
        if (d > maxChildDepth) maxChildDepth = d;
      }
      for (const [tk, wear] of Object.entries(recipeToolsMap(recipe))) {
        if (wear > 0) ensureTool(tk, wear * batches2);
      }
      for (const [catId, catAmt] of Object.entries(recipe.catalysts ?? {})) {
        if (!(catAmt > 0)) continue;
        const cDef = bridge.ITEMS[catId];
        if (cDef?.device || cDef?.container) continue;
        if (realStockOf(catId) < catAmt) {
          recordRaw(catId, catAmt - realStockOf(catId));
        }
      }
      const myDepth = maxChildDepth + 1;
      const existing = stepAcc.get(recipe.id);
      if (existing) {
        existing.batches += batches2;
        if (myDepth > existing.depth) existing.depth = myDepth;
      } else {
        stepAcc.set(recipe.id, { recipe, itemId, batches: batches2, depth: myDepth, altCount: candidates.length });
        stepOrder.push(recipe.id);
      }
      for (const [outId, outAmt] of Object.entries(outs)) {
        const produced = outAmt * batches2;
        if (outId === itemId) {
          const surplus = produced - shortage;
          if (surplus > 1e-9) addVirtual(outId, surplus);
        } else {
          addVirtual(outId, produced);
          byproductsMap.set(outId, (byproductsMap.get(outId) ?? 0) + produced);
        }
      }
      return myDepth;
    };
    const targetRows = [];
    for (const t of plan.targets) {
      if (!t.itemId || !(t.qty > 0)) continue;
      const owned = realStockOf(t.itemId);
      const beforeVirtual = getVirtual(t.itemId);
      const remaining = plan.deductStock ? Math.max(0, t.qty - beforeVirtual) : t.qty;
      const chosen = pickRecipeForItem(bridge, t.itemId, plan, bookmarkIds, t.recipeId ?? "");
      targetRows.push({
        itemId: t.itemId,
        targetQty: t.qty,
        owned,
        remaining,
        done: owned >= t.qty,
        recipeId: chosen.recipe?.id
      });
      ensureItem(t.itemId, t.qty, [], t.recipeId ?? "");
    }
    const materials = [];
    for (const [key, info] of rawNeeded.entries()) {
      if (info.isTool && info.toolKind) {
        const choices = bridge.Catalog?.toolChoices ? bridge.Catalog.toolChoices(info.toolKind) : [info.toolKind];
        const repId = choices[0] || info.toolKind;
        const owned = realStockCache.get(key) ?? 0;
        const missing = Math.max(0, info.needed - owned);
        materials.push({
          itemId: repId,
          isFluid: false,
          isTool: true,
          toolKind: info.toolKind,
          needed: info.needed,
          owned,
          machineOwned: 0,
          missing,
          expandable: info.candidates > 0,
          recipeCount: info.candidates,
          stopped: false,
          stockNodeIds: []
        });
      } else {
        const def = bridge.ITEMS[key];
        const owned = realStockOf(key);
        const machineOwned = Math.floor(readMachineBufferStock(bridge, dim, key));
        const consumedFromStock = plan.deductStock ? Math.max(0, owned - getVirtual(key)) : 0;
        const totalNeeded = plan.deductStock ? info.needed + consumedFromStock : info.needed;
        const missing = plan.deductStock ? info.needed : Math.max(0, info.needed - owned);
        materials.push({
          itemId: key,
          isFluid: !!def?.fluid,
          isTool: false,
          needed: Math.ceil(totalNeeded),
          owned: Math.floor(owned),
          machineOwned,
          missing: Math.ceil(missing),
          expandable: info.candidates > 0,
          recipeCount: info.candidates,
          stopped: stopSet.has(key),
          stockNodeIds: findStockNodeIds(bridge, dim, key)
        });
      }
    }
    const producedOrTarget = new Set([...stepAcc.values()].map((s) => s.itemId));
    for (const t of plan.targets) producedOrTarget.add(t.itemId);
    if (plan.deductStock) {
      for (const [id, vLeft] of virtualStock.entries()) {
        if (rawNeeded.has(id) || producedOrTarget.has(id)) continue;
        const real = realStockOf(id);
        const used = real - vLeft;
        if (used <= 1e-6) continue;
        const def = bridge.ITEMS[id];
        const cands = getCandidateRecipes(bridge, id).length;
        materials.push({
          itemId: id,
          isFluid: !!def?.fluid,
          isTool: false,
          needed: Math.ceil(used),
          owned: Math.floor(real),
          machineOwned: Math.floor(readMachineBufferStock(bridge, dim, id)),
          missing: 0,
          expandable: cands > 0,
          recipeCount: cands,
          stopped: stopSet.has(id),
          stockNodeIds: findStockNodeIds(bridge, dim, id)
        });
      }
    }
    materials.sort((a, b) => {
      if (a.missing > 0 !== b.missing > 0) return a.missing > 0 ? -1 : 1;
      return b.missing - a.missing || b.needed - a.needed;
    });
    const producerOf = /* @__PURE__ */ new Map();
    for (const [rid, entry] of stepAcc.entries()) {
      for (const outId of Object.keys(recipeOutputsMap(entry.recipe))) {
        if (!producerOf.has(outId)) producerOf.set(outId, rid);
      }
    }
    const memoDepth = /* @__PURE__ */ new Map();
    const visiting = /* @__PURE__ */ new Set();
    const calcTopoDepth = (rid) => {
      const cached = memoDepth.get(rid);
      if (cached !== void 0) return cached;
      if (visiting.has(rid)) return 0;
      visiting.add(rid);
      const entry = stepAcc.get(rid);
      const manual = isManualCraftRecipe(bridge, entry.recipe);
      let maxParent = -1;
      for (const [inId, amt] of Object.entries(recipeInputsMap(entry.recipe, manual))) {
        if (!(amt > 0)) continue;
        const prod = producerOf.get(inId);
        if (prod && prod !== rid) {
          const d = calcTopoDepth(prod);
          if (d > maxParent) maxParent = d;
        }
      }
      visiting.delete(rid);
      const res = maxParent + 1;
      memoDepth.set(rid, res);
      entry.depth = res;
      return res;
    };
    for (const rid of stepOrder) calcTopoDepth(rid);
    const orderedIds = [...stepOrder].sort((a, b) => stepAcc.get(a).depth - stepAcc.get(b).depth);
    const steps = orderedIds.map((rid) => {
      const entry = stepAcc.get(rid);
      const r = entry.recipe;
      const manual = isManualCraftRecipe(bridge, r);
      const outs = recipeOutputsMap(r);
      const outQty = (outs[entry.itemId] || r.n || 1) * entry.batches;
      const ownedOut = realStockOf(entry.itemId);
      const rawIns = recipeInputsMap(r, manual);
      const inputs = Object.entries(rawIns).filter(([k, v]) => v > 0 && !bridge.ITEMS[k]?.tool).map(([k, v]) => ({
        itemId: k,
        needed: v * entry.batches,
        owned: realStockOf(k),
        isFluid: !!bridge.ITEMS[k]?.fluid
      }));
      const inputsAllMet = inputs.every((inp) => inp.owned >= inp.needed);
      const craftMax = manual && typeof bridge.Game.craftMax === "function" ? Math.max(0, bridge.Game.craftMax(r.id, dim) || 0) : manual && inputsAllMet ? entry.batches : 0;
      const canCraftNow = manual && craftMax >= 1;
      const manualChecked = checkedSet.has(r.id);
      const status2 = manualChecked ? "done" : canCraftNow ? "ready" : !manual ? "machine" : "blocked";
      const machineLabel = manual ? "工作台 / 手工" : typeof bridge.Game.recipeMachineLabel === "function" ? bridge.Game.recipeMachineLabel(r) : r.machine ? bridge.ITEMS[r.machine]?.name || r.machine : "设备加工";
      return {
        recipeId: r.id,
        recipe: r,
        itemId: entry.itemId,
        batches: entry.batches,
        outputQty: outQty,
        ownedOutput: ownedOut,
        status: status2,
        isManual: manual,
        canCraftNow,
        craftableBatches: Math.min(entry.batches, craftMax),
        inputs,
        machineLabel,
        deployedMachineIds: manual ? [] : findDeployedMachinesForRecipe(bridge, dim, r),
        altRecipeCount: entry.altCount,
        depth: entry.depth,
        manualChecked
      };
    });
    const byproducts = [...byproductsMap.entries()].filter(([, n]) => n > 0).map(([id, qty]) => ({ itemId: id, qty, isFluid: !!bridge.ITEMS[id]?.fluid }));
    const counts = {
      totalSteps: steps.length,
      doneSteps: steps.filter((s) => s.status === "done").length,
      readyManualSteps: steps.filter((s) => s.status === "ready").length,
      machineSteps: steps.filter((s) => s.status === "machine").length,
      missingMaterials: materials.filter((m) => m.missing > 0).length
    };
    return {
      dim,
      deductStock: plan.deductStock,
      targets: targetRows,
      materials,
      steps,
      byproducts,
      counts
    };
  }
  const PAGE$1 = 32, CARDS = 4;
  const esc$2 = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const batches = (value) => Math.min(999, Math.max(1, Math.floor(Number(value)) || 1));
  class CraftAtlas {
    constructor(root, bridge, host) {
      this.root = root;
      this.bridge = bridge;
      this.host = host;
      root.innerHTML = `
      <aside class="ca-index">
        <div class="ca-row"><input type="search" placeholder="物品名 / 拼音 / ID" aria-label="搜索物品" autocomplete="off"><select aria-label="物品分类"></select></div>
        <div class="ca-row ca-filters"><button data-filter="all">全部</button><button data-filter="manual">手工</button><button data-filter="ready">可合成</button><button data-filter="saved">★ 收藏</button></div>
        <div class="ca-list"></div>
        <div class="ca-tip">点击 / R 查配方 · 右键 / U 查用途</div>
      </aside><div class="ca-detail"></div>`;
      this.query = root.querySelector("input");
      this.group = root.querySelector("select");
      this.list = root.querySelector(".ca-list");
      this.detail = root.querySelector(".ca-detail");
      this.query.oninput = () => {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.search(), 140);
      };
      this.query.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing) this.search();
      };
      this.group.onchange = () => this.search();
      root.addEventListener("click", (e) => this.click(e));
      root.addEventListener("contextmenu", (e) => {
        const id = e.target.closest("[data-gt3d-item]")?.dataset.gt3dItem;
        if (id) {
          e.preventDefault();
          this.lookup(id, true);
        }
      });
      this.detail.oninput = (e) => {
        const input = e.target;
        const id = input.dataset.batch;
        if (!id) return;
        this.drafts.set(id, batches(input.value));
        const card = input.closest("[data-rid]");
        const recipe = this.bridge.RECIPE_BY_ID?.[id];
        if (!card || !recipe) return;
        const next = document.createElement("template");
        next.innerHTML = this.card(recipe);
        for (const selector of [".ca-flow", ".ca-tools", ".ca-controls span", ".ca-actions"]) {
          const replacement = next.content.querySelector(selector);
          if (replacement) card.querySelector(selector)?.replaceWith(replacement);
        }
      };
      this.detail.onchange = (e) => {
        const input = e.target;
        if (input.dataset.batch) input.value = String(batches(input.value));
      };
    }
    query;
    group;
    list;
    detail;
    filter = "all";
    page = 0;
    selected = { id: "", uses: false, page: 0 };
    history = [];
    drafts = /* @__PURE__ */ new Map();
    manual = /* @__PURE__ */ new Map();
    stock;
    saved = /* @__PURE__ */ new Set();
    results = [];
    timer = 0;
    initialize() {
      if (this.group.options.length) return;
      const groups2 = new Set(Object.values(this.bridge.ITEMS).map((i) => String(i.group || "")).filter(Boolean));
      this.group.add(new Option("全部分类", ""));
      for (const group of groups2) this.group.add(new Option(group, group));
      for (const r of this.bridge.RECIPES ?? Object.values(this.bridge.RECIPE_BY_ID ?? {})) {
        if (!r.out || r.blocked || r.buildingOnly || r.castingOnly || !isManualCraftRecipe(this.bridge, r)) continue;
        if (!this.manual.has(r.out)) this.manual.set(r.out, []);
        this.manual.get(r.out).push(r);
      }
    }
    openBench() {
      this.filter = "manual";
      this.query.value = this.group.value = "";
      this.history = [];
      this.search();
    }
    lookup(id, uses) {
      if (!this.bridge.ITEMS[id]) return;
      if (this.selected.id && (this.selected.id !== id || this.selected.uses !== uses)) {
        this.history.push(this.selected);
        if (this.history.length > 40) this.history.shift();
      }
      this.selected = { id, uses, page: 0 };
      this.showList();
      this.showRecipes();
      this.detail.scrollTop = 0;
    }
    search() {
      window.clearTimeout(this.timer);
      this.timer = 0;
      this.page = 0;
      this.selected = { id: "", uses: false, page: 0 };
      this.refresh(true);
      this.detail.scrollTop = 0;
      this.list.scrollTop = 0;
    }
    refresh(force) {
      if (!force && (this.timer || this.root.matches(":active") || this.detail.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) return;
      this.initialize();
      const { Game, ITEMS, Catalog, RECIPE_BY_ID } = this.bridge;
      const stock = Game.craftQuantityReader?.(this.host.dim(), this.stock);
      if (!force && stock && stock === this.stock) return;
      this.stock = stock;
      this.saved = new Set(getBookmarkedRecipeIds(this.bridge));
      const q = this.query.value.trim().toLowerCase(), group = this.group.value;
      const ids = q || group ? Catalog?.search?.(q, group) ?? Object.keys(ITEMS).filter((id) => (!group || ITEMS[id].group === group) && (id + this.label(id)).toLowerCase().includes(q)) : null;
      const matches = ids && new Set(ids);
      if (this.filter === "saved") {
        this.results = [...new Set([...this.saved].map((rid) => RECIPE_BY_ID?.[rid]?.out).filter((id) => !!id && (!matches || matches.has(id))))];
      } else if (this.filter === "all") {
        this.results = ids ?? [.../* @__PURE__ */ new Set([...this.manual.keys(), ...Object.keys(ITEMS)])];
      } else {
        this.results = (ids ?? [...this.manual.keys()]).filter((id) => this.manual.get(id)?.some((r) => {
          if (Game.state.settings?.strict && !r.audited) return false;
          if (this.filter !== "ready") return true;
          if (stock && Game.state.mode !== "sandbox" && Object.entries(r.input ?? {}).some(([key, n]) => stock.owned(key) < n)) return false;
          return this.max(r) > 0;
        }));
      }
      if (!this.selected.id) this.selected.id = (!q && !group && this.results.includes("bench") ? "bench" : this.results[0]) || "";
      this.showList();
      this.showRecipes();
    }
    label(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    icon(id) {
      return this.bridge.itemImage?.(id) || "";
    }
    owned(id) {
      return this.stock?.owned(id) ?? this.bridge.Game.count?.(id, this.host.dim()) ?? 0;
    }
    max(r) {
      return Math.min(999, this.bridge.Game.craftMax?.(r.id, this.host.dim()) || 0);
    }
    pager(kind, page, pages) {
      return `<button data-${kind}="-1" aria-label="上一页" ${page ? "" : "disabled"}>‹</button> ${page + 1} / ${pages} <button data-${kind}="1" aria-label="下一页" ${page + 1 < pages ? "" : "disabled"}>›</button>`;
    }
    showList() {
      this.root.querySelectorAll("[data-filter]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.filter === this.filter)));
      const pages = Math.max(1, Math.ceil(this.results.length / PAGE$1));
      this.page = Math.min(pages - 1, Math.max(0, this.page));
      const grid = this.results.slice(this.page * PAGE$1, (this.page + 1) * PAGE$1).map((id) => {
        const name = esc$2(this.label(id)), owned = this.owned(id);
        return `<button data-gt3d-item="${esc$2(id)}" aria-pressed="${this.selected.id === id}" title="${name} · 持有 ${owned}">${this.icon(id)}<span>${name}</span>${owned ? `<small>${formatCount(owned)}</small>` : ""}</button>`;
      }).join("");
      this.list.innerHTML = `<div class="ca-row ca-pages"><span>${this.results.length} 种物品</span>${this.pager("items", this.page, pages)}</div>
      ${grid ? `<div class="ca-grid">${grid}</div>` : `<div class="ca-empty">${this.filter === "saved" ? "暂无匹配的收藏。点配方上的 ☆ 即可收藏。" : "没有符合条件的物品"}<br><button data-reset>查看全部</button></div>`}`;
    }
    showRecipes() {
      const { id, uses } = this.selected;
      if (!id) {
        this.detail.innerHTML = '<div class="ca-empty">选择物品，查看配方和用途</div>';
        return;
      }
      const { Catalog, Game } = this.bridge;
      const strict = Game.state.settings?.strict;
      const rows2 = (uses ? Catalog?.recipes?.(id, "uses") ?? [] : getCandidateRecipes(this.bridge, id)).filter((r) => !r.blocked && !r.buildingOnly && (!strict || r.audited));
      const rank = (r) => {
        const manual = !r.castingOnly && isManualCraftRecipe(this.bridge, r);
        if (this.filter === "ready" && manual && this.max(r)) return 0;
        if (this.filter === "manual" && manual) return 1;
        return this.saved.has(r.id) ? 2 : manual ? 3 : 4;
      };
      if (!uses) rows2.sort((a, b) => rank(a) - rank(b));
      const pages = Math.max(1, Math.ceil(rows2.length / CARDS));
      const page = this.selected.page = Math.min(pages - 1, Math.max(0, this.selected.page));
      const cards = rows2.slice(page * CARDS, (page + 1) * CARDS).map((r) => this.card(r)).join("");
      this.detail.innerHTML = `
      <div class="ca-row ca-heading"><button data-back ${this.history.length ? "" : "disabled"} aria-label="返回上一物品">←</button>
        <b data-gt3d-item="${esc$2(id)}">${this.icon(id)}${esc$2(this.label(id))}</b><span>持有 ${formatCount(this.owned(id))}${this.unit(id)}</span></div>
      <div class="ca-row ca-pages"><button data-mode="makes" aria-pressed="${!uses}">合成配方</button><button data-mode="uses" aria-pressed="${uses}">用途</button>
        <span>${rows2.length} 条</span>${pages > 1 ? this.pager("recipes", page, pages) : ""}</div>
      ${cards || `<div class="ca-empty">${uses ? "暂无已收录的用途" : "没有可用配方，可作为原料加入清单"}<br><button data-raw>＋ 加入清单</button></div>`}`;
    }
    unit(id) {
      return this.bridge.ITEMS[id]?.fluid ? " mB" : "";
    }
    slot(id, count, output) {
      const have = this.owned(id);
      const missing = !output && have < count && this.bridge.Game.state.mode !== "sandbox";
      return `<button class="ca-slot ${missing ? "ca-lack" : ""}" data-gt3d-item="${esc$2(id)}">${this.icon(id)}<span>${esc$2(this.label(id))}
      <small>${output ? "× " : formatCount(have) + "/"}${formatCount(count)}${this.unit(id)}</small></span></button>`;
    }
    card(r) {
      const { Game, Catalog } = this.bridge, dim = this.host.dim();
      const rid = esc$2(r.id), n = this.drafts.get(r.id) ?? 1;
      const manual = isManualCraftRecipe(this.bridge, r) && !r.castingOnly;
      const max = manual ? this.max(r) : 0;
      const machines = manual ? 0 : findDeployedMachinesForRecipe(this.bridge, dim, r).length;
      const reason = manual ? Game.craftError?.(r, n, dim) || (max < n ? "当前材料或空间不足" : "") : "";
      const status2 = manual ? [max ? `可合成 ${max} 批` : "", reason].filter(Boolean).join(" · ") : machines ? `${machines} 台设备可用` : "暂无可用设备";
      const meta = [manual ? "手工合成" : Game.recipeMachineLabel?.(r) || r.machine || "机器加工", r.seconds && `${r.seconds} 秒/批`, r.eut && `${r.eut} EU/t`, r.heat && `≥ ${r.heat} K`, r.circuit && `电路 ${r.circuit}`].filter(Boolean).join(" · ");
      const tools = Object.entries(recipeToolsMap(r)).map(([id, wear]) => `${Catalog?.toolLabel?.(id) || id} · 耐久 ${wear * n}`);
      const inputs = Object.entries(recipeInputsMap(r, manual)).map(([id, count]) => this.slot(id, count * n, false));
      const catalysts = Object.entries(r.catalysts ?? {}).map(([id, count]) => this.slot(id, count, false));
      const outputs = Object.entries(recipeOutputsMap(r)).map(([id, count]) => this.slot(id, count * n, true));
      const saved = this.saved.has(r.id);
      return `<article class="ca-card" data-rid="${rid}">
      <div class="ca-row"><b>${esc$2(meta)}</b><button data-bookmark-recipe="${rid}" aria-label="${saved ? "取消收藏" : "收藏配方"}" aria-pressed="${saved}">${saved ? "★" : "☆"}</button></div>
      <div class="ca-flow"><div>${inputs.join("") || "无需原料"}</div><strong>→</strong><div>${outputs.join("")}</div></div>
      ${tools.length ? `<div class="ca-tools">${esc$2(tools.join("、"))}</div>` : ""}${catalysts.length ? `<div>催化剂 ${catalysts.join("")}</div>` : ""}
      <div class="ca-row ca-controls"><label>批次 <input type="number" min="1" max="999" value="${n}" data-batch="${rid}"></label>
        <button data-n="1">1</button><button data-n="10">10</button>${manual ? `<button data-n="${max}" ${max ? "" : "disabled"}>最大</button>` : ""}
        <span class="${reason ? "ca-lack" : ""}">${esc$2(status2)}</span></div>
      <div class="ca-row ca-actions"><button data-plan>＋ 加入清单</button>
        ${manual ? `<button class="ca-primary" data-make ${reason ? "disabled" : ""}>合成 ${n} 批</button>` : machines ? `<button data-machine="locate">定位机器</button><button class="ca-primary" data-machine="order">下单 ${n} 批</button>` : ""}</div>
    </article>`;
    }
    click(e) {
      const button = e.target.closest("button");
      if (!button) return;
      const d = button.dataset;
      if (d.filter || "reset" in d) {
        this.filter = d.filter || "all";
        if (!d.filter) this.group.value = this.query.value = "";
        this.search();
      } else if (d.items) {
        this.page += Number(d.items);
        this.showList();
        this.list.scrollTop = 0;
      } else if (d.gt3dItem) this.lookup(d.gt3dItem, false);
      else if (d.mode) this.lookup(this.selected.id, d.mode === "uses");
      else if ("back" in d || d.recipes) {
        if (d.recipes) this.selected.page += Number(d.recipes);
        else this.selected = this.history.pop() ?? this.selected;
        this.showList();
        this.showRecipes();
        this.detail.scrollTop = 0;
      } else if ("raw" in d) this.host.add(this.selected.id, 1);
      else if (d.bookmarkRecipe) {
        window.setTimeout(() => this.refresh(true), 0);
      } else {
        const rid = button.closest("[data-rid]")?.dataset.rid;
        const r = rid && this.bridge.RECIPE_BY_ID?.[rid];
        if (!r) return;
        const n = this.drafts.get(r.id) ?? 1;
        if (d.n) {
          this.drafts.set(r.id, batches(d.n));
          this.showRecipes();
        } else if ("make" in d) this.host.make(r.id, n);
        else if ("plan" in d) {
          const id = this.selected.uses ? r.out : this.selected.id;
          this.host.add(id, n * (recipeOutputsMap(r)[id] || r.n || 1), r.id);
        } else if (d.machine === "order" || d.machine === "locate") this.host.machine(r.id, d.machine, n);
      }
    }
  }
  const STORAGE_KEY = "gtidle3d.checklists.v1";
  function makeDefaultPlan(name = "默认清单") {
    return {
      id: "pl_" + Math.random().toString(36).slice(2, 8),
      name,
      targets: [],
      recipeOverrides: {},
      stopItems: [],
      checkedSteps: [],
      deductStock: true
    };
  }
  function esc$1(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  class CraftingChecklistUI {
    constructor(bridge, host) {
      this.bridge = bridge;
      this.host = host;
      this.store = this.loadStore();
      this.rootEl = document.createElement("section");
      this.rootEl.className = "gt3d-chk";
      this.rootEl.id = "gt3d-checklist";
      this.rootEl.innerHTML = this.buildShellHtml();
      document.body.appendChild(this.rootEl);
      this.bodyEl = this.rootEl.querySelector("#gt3d-chk-body");
      this.planSelectEl = this.rootEl.querySelector("#gt3d-chk-plan-sel");
      this.deductBtnEl = this.rootEl.querySelector("#gt3d-chk-deduct");
      this.miniBtnEl = this.rootEl.querySelector("#gt3d-chk-mini");
      this.addSearchEl = this.rootEl.querySelector("#gt3d-chk-search");
      this.addQtyEl = this.rootEl.querySelector("#gt3d-chk-qty");
      this.addDropEl = this.rootEl.querySelector("#gt3d-chk-drop");
      this.pickerOverlayEl = this.rootEl.querySelector("#gt3d-chk-picker");
      this.atlas = new CraftAtlas(this.rootEl.querySelector(".gt3d-atlas"), bridge, {
        dim: () => this.currentDim(),
        add: (id, n, recipe) => this.addTarget(id, n, recipe),
        make: (rid, n) => this.executeCraftStep(rid, n),
        machine: (rid, action, n) => this.openMachineChooser(rid, action, n)
      });
      this.bindEvents();
      this.syncPlanSelector();
      this.install2DRecipeButtons();
      this.install2DMachineDialogEnhancer();
    }
    store;
    atlas;
    view = "atlas";
    bench = "";
    feedbackTimer = 0;
    rootEl;
    bodyEl;
    planSelectEl;
    deductBtnEl;
    miniBtnEl;
    addSearchEl;
    addQtyEl;
    addDropEl;
    pickerOverlayEl;
    drag = null;
    refreshTimer = 0;
    injectObserver = null;
    lastRenderSig = "";
    lastSolved = null;
    expandedStepFeeds = /* @__PURE__ */ new Set();
    showOkMats = false;
    open = false;
    mini = false;
    buildShellHtml() {
      return `
      <div class="gt3d-chk-head" id="gt3d-chk-head">
        <strong>合成中心</strong>
        <button class="gt3d-btn gt3d-chk-hide-mini" data-view="atlas">配方</button>
        <button class="gt3d-btn" data-view="plan">清单 <span id="gt3d-target-count"></span></button>
        <span class="gt3d-feedback" role="status"></span>
        <button type="button" class="gt3d-btn" id="gt3d-chk-mini" title="切换迷你悬浮清单模式">迷你</button>
        <button type="button" class="gt3d-btn" id="gt3d-chk-close">×</button>
      </div>
      <div class="gt3d-atlas"></div>
      <div class="gt3d-plan-bar gt3d-chk-hide-mini">
        <select class="gt3d-chk-sel" id="gt3d-chk-plan-sel" title="切换合成计划"></select>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-new" title="新建一份合成计划">+</button>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-ren" title="重命名当前计划">改名</button>
        <button type="button" class="gt3d-btn danger gt3d-chk-hide-mini" id="gt3d-chk-del" title="删除当前计划">删</button>
        <span style="flex:1"></span>
        <button type="button" class="gt3d-btn gt3d-chk-hide-mini" id="gt3d-chk-deduct" title="开关是否扣除当前维度已有库存（关闭可查看完整总原料表）">扣库存</button>
      </div>
      <div class="gt3d-chk-add" id="gt3d-chk-add">
        <div class="gt3d-chk-search-box">
          <input type="search" class="gt3d-search" id="gt3d-chk-search" placeholder="添加目标：搜物品 / 机器名 / 拼音首字母…" autocomplete="off" />
          <div class="gt3d-chk-drop" id="gt3d-chk-drop"></div>
        </div>
        <input type="number" class="gt3d-num-input" id="gt3d-chk-qty" min="1" max="99999" value="1" title="目标数量" style="width:58px" />
      </div>
      <div class="gt3d-chk-body" id="gt3d-chk-body"></div>
      <div class="gt3d-chk-picker" id="gt3d-chk-picker"></div>
    `;
    }
    loadStore() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.plans) && parsed.plans.length > 0) {
            for (const p of parsed.plans) {
              p.targets ??= [];
              p.recipeOverrides ??= {};
              p.stopItems ??= [];
              p.checkedSteps ??= [];
              if (typeof p.deductStock !== "boolean") p.deductStock = true;
            }
            const activeOk = parsed.plans.some((p) => p.id === parsed.activeId);
            return { activeId: activeOk ? parsed.activeId : parsed.plans[0].id, plans: parsed.plans };
          }
        }
      } catch {
      }
      const def = makeDefaultPlan("默认清单");
      return { activeId: def.id, plans: [def] };
    }
    saveStore() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.store));
      } catch {
      }
    }
    get activePlan() {
      return this.store.plans.find((p) => p.id === this.store.activeId) ?? this.store.plans[0];
    }
    currentDim() {
      return this.host.is3DOpen() ? this.host.dim() : this.bridge.ui?.dim || "overworld";
    }
    itemLabel(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    itemIcon(id) {
      return this.bridge.itemImage ? this.bridge.itemImage(id) : "";
    }
    openBench(id) {
      this.bench = id;
      this.setView("atlas");
      this.atlas.openBench();
      this.toggle(true);
    }
    lookup(itemId, uses) {
      this.setView("atlas");
      this.refresh(true);
      this.atlas.lookup(itemId, uses);
    }
    setView(view, mini = false) {
      this.view = view;
      this.mini = mini;
      this.rootEl.classList.toggle("mini", mini);
      this.miniBtnEl.textContent = mini ? "展开" : "迷你";
      this.rootEl.dataset.view = view;
      this.rootEl.querySelectorAll("button[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
      this.pickerOverlayEl.classList.remove("open");
      this.addDropEl.classList.remove("open");
      if (this.rootEl.style.left) {
        this.rootEl.style.left = `${Math.max(0, Math.min(this.rootEl.offsetLeft, innerWidth - this.rootEl.offsetWidth))}px`;
        this.rootEl.style.top = `${Math.max(0, Math.min(this.rootEl.offsetTop, innerHeight - this.rootEl.offsetHeight))}px`;
      }
    }
    validBench() {
      if (!this.bench) return true;
      const node = this.bridge.Game.node(this.bench);
      if (this.host.is3DOpen() && !this.host.visiting() && node?.deployed && node.type === "bench" && node.dim === this.currentDim()) return true;
      this.toggle(false);
      return false;
    }
    feedback(message, ok) {
      const el = this.rootEl.querySelector(".gt3d-feedback");
      el.textContent = el.title = message;
      el.classList.toggle("ca-lack", !ok);
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = window.setTimeout(() => {
        el.textContent = el.title = "";
      }, 3500);
      this.host.notify(message, ok ? "ok" : "err");
    }
    toggle(force) {
      this.open = force !== void 0 ? force : !this.open;
      this.rootEl.classList.toggle("open", this.open);
      if (this.open) {
        this.setView(this.view, this.mini);
        this.refresh(true);
        if (!this.open) return;
        if (!this.refreshTimer) {
          this.refreshTimer = window.setInterval(() => {
            if (this.open) this.refresh(false);
          }, 500);
        }
      } else {
        this.bench = "";
        this.pickerOverlayEl.classList.remove("open");
        this.addDropEl.classList.remove("open");
        if (this.refreshTimer) {
          clearInterval(this.refreshTimer);
          this.refreshTimer = 0;
        }
      }
    }
    /** 添加目标到当前计划（可由搜索框、2D 配方卡「+清单」按钮或 3D 快捷键调用） */
    addTarget(itemId, qty = 1, recipeId) {
      const normId = this.bridge.Catalog?.itemId ? this.bridge.Catalog.itemId(itemId) : itemId;
      if (!this.bridge.ITEMS[normId]) return;
      const count = Math.max(1, Math.floor(qty) || 1);
      const plan = this.activePlan;
      const existing = plan.targets.find((t) => t.itemId === normId);
      if (existing) {
        existing.qty += count;
        if (recipeId) existing.recipeId = recipeId;
      } else {
        plan.targets.push({ itemId: normId, qty: count, ...recipeId ? { recipeId } : {} });
      }
      if (recipeId) {
        plan.recipeOverrides[normId] = recipeId;
      }
      plan.stopItems = plan.stopItems.filter((x) => x !== normId);
      this.saveStore();
      this.setView("plan");
      if (!this.open) this.toggle(true);
      else this.refresh(true);
      this.feedback(`已加入合成清单：${this.itemLabel(normId)} × ${count}`, true);
    }
    bindEvents() {
      const head = this.rootEl.querySelector("#gt3d-chk-head");
      head.addEventListener("pointerdown", (e) => {
        const pe = e;
        if (pe.button !== 0 || pe.target.closest("button,select,input")) return;
        const r = this.rootEl.getBoundingClientRect();
        this.rootEl.style.left = `${r.left}px`;
        this.rootEl.style.top = `${r.top}px`;
        this.rootEl.style.right = "auto";
        this.rootEl.style.bottom = "auto";
        this.drag = { startX: pe.clientX, startY: pe.clientY, left: r.left, top: r.top };
        pe.preventDefault();
      });
      window.addEventListener("pointermove", (e) => {
        if (!this.drag) return;
        const nx = Math.max(6, Math.min(window.innerWidth - this.rootEl.offsetWidth - 6, this.drag.left + e.clientX - this.drag.startX));
        const ny = Math.max(6, Math.min(window.innerHeight - this.rootEl.offsetHeight - 6, this.drag.top + e.clientY - this.drag.startY));
        this.rootEl.style.left = `${nx}px`;
        this.rootEl.style.top = `${ny}px`;
      });
      window.addEventListener("pointerup", () => {
        this.drag = null;
      });
      this.rootEl.querySelector("#gt3d-chk-close").addEventListener("click", () => this.toggle(false));
      head.querySelectorAll("button[data-view]").forEach((button) => {
        button.onclick = () => {
          this.setView(button.dataset.view === "plan" ? "plan" : "atlas");
          this.refresh(true);
        };
      });
      this.miniBtnEl.onclick = () => {
        this.setView("plan", !this.mini);
        this.refresh(true);
      };
      this.deductBtnEl.addEventListener("click", () => {
        this.activePlan.deductStock = !this.activePlan.deductStock;
        this.saveStore();
        this.refresh(true);
      });
      this.planSelectEl.addEventListener("change", () => {
        this.store.activeId = this.planSelectEl.value;
        this.saveStore();
        this.refresh(true);
      });
      this.rootEl.querySelector("#gt3d-chk-new").addEventListener("click", () => {
        const name = window.prompt("新合成计划名称：", `计划 ${this.store.plans.length + 1}`);
        if (!name || !name.trim()) return;
        const p = makeDefaultPlan(name.trim().slice(0, 32));
        this.store.plans.push(p);
        this.store.activeId = p.id;
        this.saveStore();
        this.syncPlanSelector();
        this.refresh(true);
      });
      this.rootEl.querySelector("#gt3d-chk-ren").addEventListener("click", () => {
        const cur = this.activePlan;
        const name = window.prompt("重命名当前合成计划：", cur.name);
        if (!name || !name.trim()) return;
        cur.name = name.trim().slice(0, 32);
        this.saveStore();
        this.syncPlanSelector();
      });
      this.rootEl.querySelector("#gt3d-chk-del").addEventListener("click", () => {
        if (this.store.plans.length <= 1) {
          this.activePlan.targets = [];
          this.activePlan.recipeOverrides = {};
          this.activePlan.stopItems = [];
          this.activePlan.checkedSteps = [];
          this.saveStore();
          this.refresh(true);
          this.host.notify("已清空当前合成清单", "info");
          return;
        }
        const idx = this.store.plans.findIndex((p) => p.id === this.store.activeId);
        this.store.plans.splice(idx, 1);
        this.store.activeId = this.store.plans[Math.max(0, idx - 1)].id;
        this.saveStore();
        this.syncPlanSelector();
        this.refresh(true);
        this.host.notify("已删除该合成计划", "info");
      });
      this.addSearchEl.addEventListener("input", () => this.renderAddDropdown());
      this.addSearchEl.addEventListener("focus", () => {
        if (this.addSearchEl.value.trim()) this.renderAddDropdown();
      });
      this.addSearchEl.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          this.addDropEl.classList.remove("open");
        } else if (e.key === "Enter") {
          const first = this.addDropEl.querySelector("[data-add-item]");
          if (first) {
            e.preventDefault();
            first.click();
          }
        }
      });
      this.addQtyEl.addEventListener("keydown", (e) => e.stopPropagation());
      document.addEventListener("pointerdown", (e) => {
        if (!e.target?.closest("#gt3d-chk-add")) {
          this.addDropEl.classList.remove("open");
        }
      });
      this.bodyEl.addEventListener("click", (e) => this.handleBodyClick(e));
      this.bodyEl.addEventListener("change", (e) => this.handleBodyChange(e));
      this.pickerOverlayEl.addEventListener("click", (e) => this.handlePickerClick(e));
    }
    syncPlanSelector() {
      this.planSelectEl.innerHTML = this.store.plans.map((p) => `<option value="${esc$1(p.id)}" ${p.id === this.store.activeId ? "selected" : ""}>${esc$1(p.name)} (${p.targets.length})</option>`).join("");
    }
    renderAddDropdown() {
      const q = this.addSearchEl.value.trim();
      if (!q) {
        this.addDropEl.classList.remove("open");
        return;
      }
      let ids = [];
      if (this.bridge.Catalog?.search) {
        ids = this.bridge.Catalog.search(q).slice(0, 18);
      } else {
        const low = q.toLowerCase();
        ids = Object.entries(this.bridge.ITEMS).filter(([id, def]) => id.toLowerCase().includes(low) || (def.name || "").toLowerCase().includes(low)).slice(0, 18).map(([id]) => id);
      }
      this.addDropEl.innerHTML = ids.length ? ids.map((id) => {
        const cands = getCandidateRecipes(this.bridge, id).length;
        return `<button type="button" class="gt3d-chk-drop-row" data-add-item="${esc$1(id)}" data-gt3d-item="${esc$1(id)}" data-recipe-item="${esc$1(id)}">
            ${this.itemIcon(id)}
            <span class="nm">${esc$1(this.itemLabel(id))}</span>
            <span class="sub">${cands ? `${cands} 配方` : "原料"}</span>
          </button>`;
      }).join("") : '<div class="gt3d-hint" style="margin:6px">无匹配物品</div>';
      this.addDropEl.querySelectorAll("[data-add-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qty = Math.max(1, Math.floor(Number(this.addQtyEl.value) || 1));
          this.addTarget(btn.dataset.addItem, qty);
          this.addSearchEl.value = "";
          this.addDropEl.classList.remove("open");
          this.syncPlanSelector();
        });
      });
      this.addDropEl.classList.add("open");
    }
    /** 在原版 2D「制造-配方」页的每张配方卡片上无侵入注入「+ 清单」快捷按钮 */
    install2DRecipeButtons() {
      const decorate = () => {
        const cards = document.querySelectorAll("#catalog-recipes [data-recipe]");
        cards.forEach((card) => {
          if (card.querySelector(".gt3d-add-chk-btn")) return;
          const rid = card.dataset.recipe;
          if (!rid) return;
          const head = card.querySelector(".recipe-head");
          if (!head) return;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "gt3d-add-chk-btn";
          btn.textContent = "+ 清单";
          btn.title = "将该配方产物加入全局 AE2 合成清单（使用此配方展开）";
          btn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const r = this.bridge.RECIPE_BY_ID?.[rid];
            if (!r) return;
            const qtyInput = document.getElementById("qty-" + rid);
            const batches2 = Math.max(1, Math.floor(Number(qtyInput?.value) || 1));
            this.addTarget(r.out, batches2 * (r.n || 1), rid);
            this.syncPlanSelector();
          });
          head.appendChild(btn);
        });
      };
      decorate();
      const app = document.getElementById("app") || document.body;
      this.injectObserver = new MutationObserver(() => decorate());
      this.injectObserver.observe(app, { childList: true, subtree: true });
    }
    /** 增强原版 2D「选择加工设备」弹窗：在每台候选机器下方自动补齐自定义名、电路号与内部流体储量 */
    install2DMachineDialogEnhancer() {
      const decorateDialog = () => {
        const box = document.getElementById("catalog-machine-targets");
        if (!box) return;
        box.querySelectorAll("[data-catalog-machine]").forEach((btn) => {
          if (btn.querySelector(".gt3d-mach-fluids")) return;
          const id = btn.dataset.catalogMachine;
          if (!id) return;
          const raw = this.bridge.Game.node(id);
          if (!raw) return;
          const fluids = readDeviceFluids(this.bridge, raw);
          const parts2 = [];
          if (raw.label?.trim()) parts2.push(`名称: ${raw.label.trim()}`);
          if (raw.config?.circuit !== void 0 && raw.config?.circuit !== null) parts2.push(`电路 ${raw.config.circuit}`);
          if (fluids.length) {
            parts2.push("流体: " + fluids.slice(0, 3).map((f) => `${this.itemLabel(f.fluidId)} ${formatCount(Math.round(f.n))} mB`).join(" · "));
          } else {
            parts2.push("无流体");
          }
          const info = document.createElement("small");
          info.className = "gt3d-mach-fluids";
          info.textContent = parts2.join(" · ");
          const span = btn.querySelector("span");
          (span || btn).appendChild(info);
        });
      };
      const dlg = document.getElementById("dialog") || document.body;
      const obs = new MutationObserver(() => decorateDialog());
      obs.observe(dlg, { childList: true, subtree: true });
    }
    refresh(force) {
      const plan = this.activePlan;
      if (!this.validBench()) return;
      this.rootEl.querySelector("#gt3d-target-count").textContent = String(plan.targets.length);
      if (this.view === "atlas") {
        this.atlas.refresh(force);
        return;
      }
      const dim = this.currentDim();
      this.deductBtnEl.classList.toggle("active", plan.deductStock);
      this.deductBtnEl.textContent = plan.deductStock ? "扣库存：开" : "扣库存：关";
      if (force) this.syncPlanSelector();
      const solved = solveCraftingChecklist(this.bridge, plan, dim);
      this.lastSolved = solved;
      const sig = JSON.stringify([
        this.mini,
        this.showOkMats,
        dim,
        plan.id,
        plan.deductStock,
        [...this.expandedStepFeeds],
        solved.targets.map((t) => [t.itemId, t.targetQty, t.owned]),
        solved.materials.map((m) => [m.itemId, m.needed, m.owned, m.missing, m.stopped]),
        solved.steps.map((s) => [s.recipeId, s.batches, s.status, s.craftableBatches, s.ownedOutput, s.deployedMachineIds.length])
      ]);
      if (!force && (sig === this.lastRenderSig || this.bodyEl.matches(":active") || this.bodyEl.querySelector("input[type=number]:focus"))) return;
      this.lastRenderSig = sig;
      if (plan.targets.length === 0) {
        this.bodyEl.innerHTML = `<div class="gt3d-chk-empty">
        <p>还没有合成目标</p>
        <button class="gt3d-btn active" data-browse>从配方选择目标 →</button>
        <p class="gt3d-hint">默认优先按你的 <b>原版收藏配方（${getBookmarkedRecipeIds(this.bridge).length} 条）</b> 自动展开整棵合成树。</p>
      </div>`;
        return;
      }
      if (this.mini) {
        this.bodyEl.innerHTML = this.renderMiniHtml(solved);
        return;
      }
      const targetsHtml = solved.targets.map((t) => {
        const unit = this.bridge.ITEMS[t.itemId]?.fluid ? " mB" : "";
        return `<div class="gt3d-chk-target ${t.done ? "done" : ""}" data-gt3d-item="${esc$1(t.itemId)}" data-recipe-item="${esc$1(t.itemId)}">
        ${this.itemIcon(t.itemId)}
        <button class="nm ca-link" data-lookup="${esc$1(t.itemId)}" title="${esc$1(this.itemLabel(t.itemId))}">${esc$1(this.itemLabel(t.itemId))}</button>
        <span class="own">已有 ${formatCount(t.owned)}${unit}</span>
        <input type="number" class="gt3d-num-input" data-tqty="${esc$1(t.itemId)}" min="1" max="999999" value="${t.targetQty}" style="width:58px" />
        ${t.recipeId ? `<button type="button" class="gt3d-btn" data-pick-rec="${esc$1(t.itemId)}" title="切换该目标所用配方" style="padding:1px 6px;font-size:10.5px">换配方</button>` : ""}
        <button type="button" class="gt3d-btn danger" data-trem="${esc$1(t.itemId)}" title="移除目标" style="padding:1px 6px;font-size:10.5px">×</button>
      </div>`;
      }).join("");
      const missMats = solved.materials.filter((m) => m.missing > 0);
      const okMats = solved.materials.filter((m) => m.missing <= 0);
      const visibleMats = this.showOkMats || missMats.length === 0 ? solved.materials : missMats;
      const matsHtml = visibleMats.length ? `<div class="gt3d-chk-mat-grid">${visibleMats.map((m) => this.renderMaterialChip(m)).join("")}</div>` : '<div class="gt3d-hint">目标已全部拥有，无需额外原料！</div>';
      const stepsHtml = solved.steps.length ? solved.steps.map((s) => this.renderStepRow(s)).join("") : '<div class="gt3d-hint">当前库存已满足全部目标（关闭「扣库存」可查看完整理论步骤）。</div>';
      const bypHtml = solved.byproducts.length ? `<div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>副产物（${solved.byproducts.length}）</span></div>
          <div class="gt3d-chk-byp">${solved.byproducts.map((b) => `<span class="gt3d-chk-byp-pill" data-gt3d-item="${esc$1(b.itemId)}" data-recipe-item="${esc$1(b.itemId)}">${this.itemIcon(b.itemId)}${esc$1(this.itemLabel(b.itemId))} × ${formatCount(b.qty)}${b.isFluid ? " mB" : ""}</span>`).join("")}</div>
        </div>` : "";
      const readyCount = solved.counts.readyManualSteps;
      const finished = solved.targets.filter((t) => t.done).length;
      this.bodyEl.innerHTML = `
      <div class="ca-progress">
        <div class="ca-row"><b>已达成 ${finished} / ${solved.targets.length} 个目标</b><span>${plan.deductStock ? `缺 ${missMats.length} 种原料 · ${readyCount} 步可合成` : "理论用量 · 仅可逐步合成"}</span></div>
        <progress max="${solved.targets.length}" value="${finished}"></progress>
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>目标（${solved.targets.length}）</span>
          <span class="gt3d-hint">持有 / 目标数量</span>
        </div>
        <div class="gt3d-chk-targets">${targetsHtml}</div>
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>原料总览（缺 ${missMats.length} · 已齐 ${okMats.length}）</span>
          ${missMats.length > 0 && okMats.length > 0 ? `<button type="button" class="gt3d-mini-btn" data-toggle-ok-mats="1">${this.showOkMats ? "收起已备齐" : `展开已备齐 (${okMats.length})`}</button>` : '<span class="gt3d-hint" style="margin:0;font-size:10.5px">点原料查配方 · 展开拆解</span>'}
        </div>
        ${matsHtml}
      </div>
      <div class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>合成顺序（${solved.steps.length}）</span>
          ${plan.deductStock && readyCount > 0 ? `<button type="button" class="gt3d-btn active" data-craft-all-ready="1" style="padding:2px 8px;font-size:11px">合成就绪步骤 (${readyCount})</button>` : ""}
        </div>
        <div class="gt3d-chk-steps">${stepsHtml}</div>
      </div>
      ${bypHtml}
    `;
    }
    renderMiniHtml(solved) {
      const missing = solved.materials.filter((m) => m.missing > 0).slice(0, 6);
      const nextSteps = solved.steps.filter((s) => s.status !== "done").slice(0, 5);
      return `
      <div class="gt3d-chk-mini-bar">
        <span>缺料 <b>${solved.counts.missingMaterials}</b></span>
        <span>工序 <b>${solved.counts.doneSteps}/${solved.counts.totalSteps}</b></span>
        ${this.activePlan.deductStock && solved.counts.readyManualSteps > 0 ? `<button type="button" class="gt3d-btn active" data-craft-all-ready="1" style="margin-left:auto;padding:1px 7px;font-size:11px">合成就绪 (${solved.counts.readyManualSteps})</button>` : ""}
      </div>
      ${missing.length ? `<div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>当前缺料</span></div>
        <div class="gt3d-chk-mat-grid compact">${missing.map((m) => this.renderMaterialChip(m)).join("")}</div></div>` : ""}
      <div class="gt3d-chk-sec"><div class="gt3d-chk-sec-h"><span>下一步工序</span></div>
        <div class="gt3d-chk-steps">${nextSteps.length ? nextSteps.map((s) => this.renderStepRow(s)).join("") : '<div class="gt3d-hint" style="color:#7ee2a8">全部目标已完成！</div>'}</div>
      </div>
    `;
    }
    renderMaterialChip(m) {
      const unit = m.isTool ? "耐久" : m.isFluid ? "mB" : "";
      const label = m.isTool && m.toolKind && this.bridge.Catalog?.toolLabel ? this.bridge.Catalog.toolLabel(m.toolKind) : this.itemLabel(m.itemId);
      const stateCls = m.missing > 0 ? "miss" : "ok";
      const hasBox = m.stockNodeIds.length > 0;
      const machTag = m.machineOwned > 0 ? ` <span class="gt3d-mach-tag" title="其中 ${formatCount(m.machineOwned)}${unit} 位于本维度机器内部缓存">含机缓</span>` : "";
      return `<div class="gt3d-chk-mat ${stateCls}" data-gt3d-item="${esc$1(m.itemId)}" data-recipe-item="${esc$1(m.itemId)}">
      <div class="gt3d-chk-mat-top" data-lookup="${esc$1(m.itemId)}" title="${esc$1(label)}${m.machineOwned > 0 ? `（含机器缓存 ${formatCount(m.machineOwned)}${unit}）` : ""}${hasBox ? ` · 本维度 ${m.stockNodeIds.length} 处库存位置` : ""}">
        ${this.itemIcon(m.itemId)}
        <div class="gt3d-chk-mat-info">
          <div class="nm">${esc$1(label)}</div>
          <div class="qty">
            <b class="${stateCls}-txt">${formatCount(m.owned)}/${formatCount(m.needed)}${unit}</b>${machTag}
          </div>
        </div>
      </div>
      <div class="gt3d-chk-mat-acts">
        ${hasBox ? `<button type="button" class="gt3d-mini-btn" data-find-item="${esc$1(m.itemId)}" title="在地图中高亮本维度 ${m.stockNodeIds.length} 处含该原料的箱子">找(${m.stockNodeIds.length})</button>` : ""}
        ${!m.isTool && m.expandable ? `<button type="button" class="gt3d-mini-btn" data-pick-rec="${esc$1(m.itemId)}" title="${m.stopped ? "取消停展并选择配方继续拆解" : "选择配方展开该原料的下游工序"}">${m.stopped ? "重展" : `展开(${m.recipeCount})`}</button>` : ""}
      </div>
    </div>`;
    }
    renderStepRow(s) {
      const unit = this.bridge.ITEMS[s.itemId]?.fluid ? " mB" : "";
      const statusBadge = s.status === "done" ? '<span class="gt3d-step-st done">✓ 已完成</span>' : s.status === "ready" ? `<span class="gt3d-step-st ready">可合成 (${s.craftableBatches}/${s.batches}批)</span>` : s.status === "machine" ? '<span class="gt3d-step-st mach">机器加工</span>' : '<span class="gt3d-step-st wait">缺前置料</span>';
      const feedOpen = this.expandedStepFeeds.has(s.recipeId);
      const circuitPill = s.recipe.circuit !== void 0 ? `<span class="gt3d-recipe-pill">电路 ${s.recipe.circuit}</span>` : "";
      const heatPill = s.recipe.heat ? `<span class="gt3d-recipe-pill">${s.recipe.heat}K</span>` : "";
      return `<div class="gt3d-chk-step st-${s.status}" data-step-rid="${esc$1(s.recipeId)}" data-gt3d-item="${esc$1(s.itemId)}" data-recipe-item="${esc$1(s.itemId)}">
      <div class="gt3d-chk-step-main">
        <input type="checkbox" data-step-check="${esc$1(s.recipeId)}" ${s.manualChecked ? "checked" : ""} title="手动标记此步完成" />
        ${this.itemIcon(s.itemId)}
        <div class="gt3d-chk-step-info">
          <div class="top">
            <b class="nm">${esc$1(this.itemLabel(s.itemId))} × ${formatCount(s.outputQty)}${unit}</b>
            ${statusBadge}
          </div>
          <div class="sub">
            <span>${esc$1(s.machineLabel)} · ${s.batches} 批</span>
            ${circuitPill}${heatPill}
            <span>现有 ${formatCount(s.ownedOutput)}${unit}</span>
          </div>
        </div>
      </div>
      <div class="gt3d-chk-step-acts">
        ${s.isManual && s.canCraftNow ? `<button type="button" class="gt3d-mini-btn primary" data-craft-step="${esc$1(s.recipeId)}" data-craft-n="${s.craftableBatches}">合成 ×${s.craftableBatches}批</button>` : ""}
        ${!s.isManual && s.deployedMachineIds.length > 0 ? `<button type="button" class="gt3d-mini-btn primary" data-loc-step="${esc$1(s.recipeId)}" title="定位到本维度可运行此配方的机器（共 ${s.deployedMachineIds.length} 台；多台时展开带流体详情的选择列表）">定位机器(${s.deployedMachineIds.length})</button>` : ""}
        ${!s.isManual && (this.bridge.factoryRecipePicker || this.bridge.openCatalogOrder) && s.deployedMachineIds.length > 0 ? `<button type="button" class="gt3d-mini-btn" data-order-rec="${esc$1(s.recipeId)}" data-order-batches="${s.batches}" title="选择具体机器（显示内部溶液、电路与订单）并下单">下单</button>` : ""}
        <button type="button" class="gt3d-mini-btn" data-toggle-feed="${esc$1(s.recipeId)}" title="查看本步所需原料与库存去向">${feedOpen ? "收起料单" : "喂料清单"}</button>
        ${s.altRecipeCount > 1 ? `<button type="button" class="gt3d-mini-btn" data-pick-rec="${esc$1(s.itemId)}" title="原地切换该物品的配方路线">换配方(${s.altRecipeCount})</button>` : ""}
        <button type="button" class="gt3d-mini-btn" data-stop-item="${esc$1(s.itemId)}" title="将此中间品视为底层原料（不再继续展开上游）">视为原料</button>
      </div>
      ${feedOpen ? `<div class="gt3d-chk-feed">${s.inputs.map((inp) => {
        const ok = inp.owned >= inp.needed;
        const u = inp.isFluid ? " mB" : "";
        return `<button type="button" class="gt3d-chk-feed-pill ${ok ? "ok" : "miss"}" data-find-item="${esc$1(inp.itemId)}" data-gt3d-item="${esc$1(inp.itemId)}" data-recipe-item="${esc$1(inp.itemId)}" title="点击高亮含该原料的箱子/机器 · R/U 查配方">
          ${this.itemIcon(inp.itemId)}
          <span>${esc$1(this.itemLabel(inp.itemId))}</span>
          <b>${formatCount(inp.owned)}/${formatCount(inp.needed)}${u}</b>
        </button>`;
      }).join("")}</div>` : ""}
    </div>`;
    }
    handleBodyChange(e) {
      const t = e.target;
      if (!t) return;
      if (t.dataset.tqty) {
        const itemId = t.dataset.tqty;
        const val = Math.max(1, Math.floor(Number(t.value) || 1));
        const target = this.activePlan.targets.find((x) => x.itemId === itemId);
        if (target) {
          target.qty = val;
          this.saveStore();
          this.refresh(true);
        }
      } else if (t.dataset.stepCheck) {
        const rid = t.dataset.stepCheck;
        const list = this.activePlan.checkedSteps;
        if (t.checked) {
          if (!list.includes(rid)) list.push(rid);
        } else {
          this.activePlan.checkedSteps = list.filter((x) => x !== rid);
        }
        this.saveStore();
        this.refresh(true);
      }
    }
    handleBodyClick(e) {
      const item = e.target.closest("[data-lookup]")?.dataset.lookup;
      if (item) {
        this.lookup(item, false);
        return;
      }
      if (e.target.closest("[data-browse]")) {
        this.setView("atlas");
        this.refresh(true);
        return;
      }
      const el = e.target?.closest("[data-trem],[data-pick-rec],[data-stop-item],[data-find-item],[data-craft-step],[data-craft-all-ready],[data-loc-step],[data-order-rec],[data-toggle-feed],[data-toggle-ok-mats]");
      if (!el) return;
      if (el.dataset.toggleOkMats) {
        this.showOkMats = !this.showOkMats;
        this.refresh(true);
        return;
      }
      if (el.dataset.trem) {
        const id = el.dataset.trem;
        this.activePlan.targets = this.activePlan.targets.filter((t) => t.itemId !== id);
        this.saveStore();
        this.refresh(true);
        return;
      }
      if (el.dataset.pickRec) {
        this.openRecipePicker(el.dataset.pickRec);
        return;
      }
      if (el.dataset.stopItem) {
        const id = el.dataset.stopItem;
        if (!this.activePlan.stopItems.includes(id)) this.activePlan.stopItems.push(id);
        delete this.activePlan.recipeOverrides[id];
        this.saveStore();
        this.refresh(true);
        this.host.notify(`已将「${this.itemLabel(id)}」设为底层原料（可随时点「重展」恢复）`, "info");
        return;
      }
      if (el.dataset.findItem) {
        const id = el.dataset.findItem;
        this.host.highlightItemIn3D(id);
        return;
      }
      if (el.dataset.toggleFeed) {
        const rid = el.dataset.toggleFeed;
        if (this.expandedStepFeeds.has(rid)) this.expandedStepFeeds.delete(rid);
        else this.expandedStepFeeds.add(rid);
        this.refresh(true);
        return;
      }
      if (el.dataset.craftStep) {
        const rid = el.dataset.craftStep;
        const n = Math.max(1, Math.floor(Number(el.dataset.craftN) || 1));
        this.executeCraftStep(rid, n);
        return;
      }
      if (el.dataset.craftAllReady) {
        this.executeAllReadyManualSteps();
        return;
      }
      if (el.dataset.locStep) {
        this.openMachineChooser(el.dataset.locStep, "locate", 1);
        return;
      }
      if (el.dataset.orderRec) {
        const rid = el.dataset.orderRec;
        const batches2 = Math.max(1, Math.floor(Number(el.dataset.orderBatches) || 1));
        this.openMachineChooser(rid, "order", batches2);
        return;
      }
    }
    executeCraftStep(rid, batches2) {
      if (!this.activePlan.deductStock || !this.validBench() || this.host.visiting()) return;
      const r = this.bridge.RECIPE_BY_ID?.[rid];
      if (!r || typeof this.bridge.Game.craft !== "function") {
        this.host.notify("当前版本未暴露 Game.craft 接口", "err");
        return;
      }
      const dim = this.currentDim();
      const max = typeof this.bridge.Game.craftMax === "function" ? Math.max(0, this.bridge.Game.craftMax(rid, dim) || 0) : batches2;
      if (!isManualCraftRecipe(this.bridge, r) || batches2 < 1 || batches2 > Math.min(999, max)) {
        this.feedback(this.bridge.Game.craftError?.(r, batches2, dim) || "库存已变化，请重新选择批次", false);
        this.refresh(true);
        return;
      }
      const result = liveCraftRecipe(this.bridge, dim, rid, batches2);
      if (result.ok) this.host.onStateMutated();
      this.refresh(true);
      this.feedback(result.ok ? `已合成 ${this.itemLabel(r.out)} × ${batches2 * (recipeOutputsMap(r)[r.out] || r.n || 1)}` : result.msg || "合成失败", result.ok);
    }
    /** 按自底向上拓扑顺序循环执行所有当前原料已齐的手工步骤（最多 16 轮，防死循环） */
    executeAllReadyManualSteps() {
      if (!this.validBench() || this.host.visiting()) return;
      if (typeof this.bridge.Game.craft !== "function") return;
      const dim = this.currentDim();
      let totalOps = 0;
      for (let round = 0; round < 16; round++) {
        const solved = solveCraftingChecklist(this.bridge, this.activePlan, dim);
        const next = solved.steps.find((s) => s.isManual && s.canCraftNow && s.craftableBatches > 0 && s.status !== "done");
        if (!next) break;
        const runN = Math.min(next.craftableBatches, 999);
        const result = liveCraftRecipe(this.bridge, dim, next.recipeId, runN);
        if (!result.ok) {
          this.feedback(result.msg || "合成失败", false);
          this.refresh(true);
          return;
        }
        totalOps++;
        if (!this.activePlan.deductStock) break;
      }
      this.host.onStateMutated();
      this.refresh(true);
      this.feedback(totalOps > 0 ? `已连续完成 ${totalOps} 道就绪手工工序` : "当前没有可直接合成的就绪步骤", totalOps > 0);
    }
    openRecipePicker(itemId) {
      const candidates = getCandidateRecipes(this.bridge, itemId);
      const bmSet = new Set(getBookmarkedRecipeIds(this.bridge));
      const curOverride = this.activePlan.recipeOverrides[itemId];
      const isStopped = this.activePlan.stopItems.includes(itemId);
      const rowHtml = (r) => {
        const manual = isManualCraftRecipe(this.bridge, r);
        const mach = manual ? "工作台 / 手工" : this.bridge.Game.recipeMachineLabel?.(r) || r.machine || "机器";
        const ins = Object.entries(recipeInputsMap(r, manual)).filter(([, n]) => n > 0);
        const outs = Object.entries(recipeOutputsMap(r)).filter(([, n]) => n > 0);
        const isBm = bmSet.has(r.id);
        const isCur = curOverride === r.id;
        return `<button type="button" class="gt3d-chk-pick-row ${isCur ? "active" : ""}" data-choose-item="${esc$1(itemId)}" data-choose-rid="${esc$1(r.id)}">
        <div class="meta">
          <b>${esc$1(mach)}</b>
          ${isBm ? '<span class="gt3d-recipe-pill">★ 已收藏</span>' : ""}
          ${r.circuit !== void 0 ? `<span class="gt3d-recipe-pill">电路 ${r.circuit}</span>` : ""}
          ${r.eut ? `<span class="gt3d-recipe-pill">${r.eut} EU/t</span>` : ""}
          ${r.seconds ? `<span class="gt3d-recipe-pill">${r.seconds}s</span>` : ""}
        </div>
        <div class="flow">
          ${ins.slice(0, 6).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc$1(k)}" data-recipe-item="${esc$1(k)}" title="${esc$1(this.itemLabel(k))} · R/U 查配方">${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join("")}
          <span class="gt3d-recipe-arrow">→</span>
          ${outs.slice(0, 3).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${esc$1(k)}" data-recipe-item="${esc$1(k)}" title="${esc$1(this.itemLabel(k))} · R/U 查配方">${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join("")}
        </div>
      </button>`;
      };
      this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(itemId)}
          <strong>选择「${esc$1(this.itemLabel(itemId))}」配方路线（${candidates.length}）</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" style="margin-left:auto;padding:2px 7px;font-size:11px">×</button>
        </div>
        <div class="gt3d-chk-pick-list">
          <button type="button" class="gt3d-chk-pick-row ${isStopped ? "active" : ""}" data-choose-item="${esc$1(itemId)}" data-choose-stop="1">
            <div class="meta"><b>视为底层原料（不再继续展开）</b></div>
            <div class="sub">适合已有自动化产线或准备直接从库存取用的中间品</div>
          </button>
          ${candidates.slice(0, 30).map(rowHtml).join("")}
        </div>
      </div>
    `;
      this.pickerOverlayEl.classList.add("open");
    }
    /** 机器选择器（多台同类机器时，直观展示每台机器内的流体溶液、电路号、命名与运行状态，匹配所需流体的自动置顶标绿） */
    openMachineChooser(recipeId, action, batches2) {
      if (!this.validBench() || this.host.visiting()) return;
      const r = this.bridge.RECIPE_BY_ID?.[recipeId];
      if (!r) return;
      const dim = this.currentDim();
      const ids = findDeployedMachinesForRecipe(this.bridge, dim, r);
      if (!ids.length) {
        this.host.notify("当前维度没有已部署且可运行此配方的机器", "info");
        return;
      }
      if (ids.length === 1) {
        this.dispatchMachineAction(ids[0], recipeId, action, batches2);
        return;
      }
      const reqFluids = new Set(
        Object.entries(recipeInputsMap(r, false)).filter(([k, v]) => v > 0 && this.bridge.ITEMS[k]?.fluid).map(([k]) => k)
      );
      const rowsHtml = ids.map((id) => {
        const dev = this.bridge.Game.state.devices.find((d) => d.id === id);
        if (!dev) return "";
        const base = this.itemLabel(dev.type);
        const num = this.bridge.Game.containerNumber ? this.bridge.Game.containerNumber(dev) : id.slice(1);
        const title = dev.label?.trim() ? `${dev.label.trim()} (${base} #${num})` : `${base} #${num}`;
        const fluids = readDeviceFluids(this.bridge, dev);
        const matchedFluid = fluids.some((f) => reqFluids.has(f.fluidId));
        const circuit = dev.config?.circuit;
        const circuitMatch = r.circuit !== void 0 && circuit === r.circuit;
        const orderCnt = (dev.queue?.length ?? 0) + (dev.order ? 1 : 0);
        const fluidChips = fluids.length ? fluids.slice(0, 4).map((f) => {
          const hit = reqFluids.has(f.fluidId);
          return `<span class="gt3d-mfluid-pill ${hit ? "hit" : ""}" data-gt3d-item="${esc$1(f.fluidId)}" data-recipe-item="${esc$1(f.fluidId)}" title="${esc$1(this.itemLabel(f.fluidId))} · R/U 查配方">${this.itemIcon(f.fluidId)}<span>${esc$1(this.itemLabel(f.fluidId))}</span><b>${formatCount(Math.round(f.n))} mB</b></span>`;
        }).join("") : '<span class="sub">内部无流体</span>';
        return `<div class="gt3d-chk-pick-row ${matchedFluid ? "active" : ""}" data-gt3d-item="${esc$1(dev.type)}" data-recipe-item="${esc$1(dev.type)}" data-mchoose-id="${esc$1(id)}" data-mchoose-rid="${esc$1(recipeId)}" data-mchoose-act="${action}" data-mchoose-n="${batches2}">
        <div class="meta">
          ${this.itemIcon(dev.type)}
          <b>${esc$1(title)}</b>
          ${matchedFluid ? '<span class="gt3d-step-st ready">含所需流体</span>' : ""}
          ${circuit !== void 0 && circuit !== null ? `<span class="gt3d-recipe-pill" style="${circuitMatch ? "border-color:#4fc98a;color:#7ef0b1" : ""}">电路 ${circuit}</span>` : ""}
          <span class="sub" style="margin-left:auto">${dev.paused ? "已暂停" : dev.status || "待机"} · 订单 ${orderCnt}</span>
        </div>
        <div class="flow">${fluidChips}</div>
        <div class="gt3d-chk-mat-acts" style="margin-top:2px">
          <button type="button" class="gt3d-mini-btn ${action === "order" ? "primary" : ""}" data-mbtn-act="order">在此机下单</button>
          <button type="button" class="gt3d-mini-btn ${action === "locate" ? "primary" : ""}" data-mbtn-act="locate">定位此机</button>
        </div>
      </div>`;
      }).join("");
      const reqDesc = reqFluids.size ? ` · 配方需要：${[...reqFluids].map((f) => this.itemLabel(f)).join("、")}` : "";
      this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(r.out)}
          <strong>选择机器（${ids.length} 台${esc$1(reqDesc)}）</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" style="margin-left:auto">×</button>
        </div>
        <div class="gt3d-chk-pick-list">${rowsHtml}</div>
      </div>
    `;
      this.pickerOverlayEl.classList.add("open");
    }
    dispatchMachineAction(nodeId, recipeId, action, batches2) {
      if (action === "locate") {
        if (this.host.is3DOpen()) this.host.flyToNodeIn3D(nodeId);
        else focusBoard2D(this.bridge, nodeId);
        return;
      }
      if (typeof this.bridge.factoryRecipePicker === "function") {
        this.bridge.factoryRecipePicker(nodeId, false, false, { recipe: recipeId, batches: Math.min(999, Math.max(1, batches2)) });
        const dlg = document.getElementById("dialog");
        if (dlg) {
          dlg.addEventListener("close", () => {
            this.host.onStateMutated();
            this.refresh(true);
          }, { once: true });
        }
      } else {
        this.bridge.openCatalogOrder?.(recipeId);
      }
    }
    handlePickerClick(e) {
      const t = e.target;
      if (!t) return;
      if (t === this.pickerOverlayEl || t.closest("[data-pick-close]")) {
        this.pickerOverlayEl.classList.remove("open");
        return;
      }
      const mRow = t.closest("[data-mchoose-id]");
      if (mRow) {
        const btnAct = t.closest("[data-mbtn-act]")?.dataset.mbtnAct;
        const act = btnAct || mRow.dataset.mchooseAct || "order";
        const id = mRow.dataset.mchooseId;
        const rid = mRow.dataset.mchooseRid;
        const n = Math.max(1, Math.floor(Number(mRow.dataset.mchooseN) || 1));
        this.pickerOverlayEl.classList.remove("open");
        this.dispatchMachineAction(id, rid, act, n);
        return;
      }
      const row = t.closest("[data-choose-item]");
      if (!row) return;
      const itemId = row.dataset.chooseItem;
      const plan = this.activePlan;
      if (row.dataset.chooseStop) {
        if (!plan.stopItems.includes(itemId)) plan.stopItems.push(itemId);
        delete plan.recipeOverrides[itemId];
      } else if (row.dataset.chooseRid) {
        plan.stopItems = plan.stopItems.filter((x) => x !== itemId);
        plan.recipeOverrides[itemId] = row.dataset.chooseRid;
        const tgt = plan.targets.find((x) => x.itemId === itemId);
        if (tgt) tgt.recipeId = row.dataset.chooseRid;
      }
      this.saveStore();
      this.pickerOverlayEl.classList.remove("open");
      this.refresh(true);
    }
    /** 供外部测试或诊断读取最近一次求解结果 */
    getSolvedSnapshot() {
      return this.lastSolved;
    }
  }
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
      const { gauges, input, max } = tankPlan(this.bridge.Game, tank, this.gauge.valueAsNumber);
      if (normalize2 || this.gauge.value && this.gauge.valueAsNumber !== gauges) this.gauge.value = String(gauges);
      const capacity = tank.volume ? ` · ${tank.volume.toLocaleString()} mB` : "";
      const status2 = max ? `可建 ${max} 座` : "暂不可建 · 仍可预览";
      this.summary.classList.toggle("ready", max > 0);
      this.summary.innerHTML = `
      <strong>${tank.width} × ${tank.width} × ${tank.height}${capacity}</strong>
      <div>仪表玻璃可替换 0–${tank.limit} 块非框架壁板，保留底部阀门。</div>
      <div>${status2} · 材料（可用/需要）</div>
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
      const max = retired ? 0 : Game.buildMax?.(row.id) ?? 0;
      const cost = (retired ? void 0 : Game.structureInputs?.(row.id)) ?? row.input ?? {};
      const [title, note, status2, chips] = this.summary.children;
      title.textContent = row.name || ITEMS[row.out]?.name || row.id;
      note.textContent = row.note || "";
      status2.textContent = (retired ? "旧版已停用 · 仅供预览" : max ? `可建 ${max} 座` : "暂不可建 · 仍可预览") + " · 材料（可用/需要）";
      this.summary.classList.toggle("ready", max > 0);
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
        <label class="gt3d-chk-toggle"><input id="gt3d-build-only-ready" type="checkbox" />仅看可用</label>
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
        const groups2 = groupStructures(candidates, (s) => matches(s.out, variantText(s)) || q.split(/\s+/).every((term) => variantText(s).toLowerCase().includes(term)));
        for (const group of groups2) {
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
          const max = ready ? Game.buildMax?.(s.id) ?? 0 : 0;
          const status2 = inactive(s) ? "已停用 · 仅供预览" : max ? `可建 ${max}` : "暂不可建";
          rows2.push({ ready: max > 0, html: () => card(
            s.out,
            s.name || label(s.out),
            `${status2} · ${s.note || s.id}`,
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
    let itemRatio = 0;
    if (nm.entityKind === "container" || typeof itemDef.slots === "number" && itemDef.slots > 0) {
      if (!(typeof itemDef.volume === "number" && itemDef.volume > 0)) {
        hasItem = true;
        if (itemDef.drawer) {
          const slotsTotal = rawEntity && bridge.Game.containerSlots ? Number(bridge.Game.containerSlots(rawEntity)) || 0 : Number(itemDef.slots) || 0;
          const totalCap = slotsTotal * 64;
          const totalItems = Object.values(nm.items).reduce((s, n) => s + (n > 0 ? n : 0), 0);
          itemRatio = totalCap > 0 ? clamp01(totalItems / totalCap) : 0;
        } else {
          const st = rawEntity && bridge.Game.storage ? bridge.Game.storage(nm.id, dim) : null;
          const cap = (rawEntity && bridge.Game.containerSlots ? Number(bridge.Game.containerSlots(rawEntity)) : 0) || st?.capacity || (Number(itemDef.slots) || 0);
          const used = st?.used ?? Object.keys(nm.items).length;
          itemRatio = cap > 0 ? clamp01(used / cap) : 0;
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
        primaryRatio: itemRatio,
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
  function resolveTopMeter(data, status2, overlay, fluidColorOf) {
    if (!data) return null;
    if (overlay === "power") {
      if (data.hasEnergy) {
        const col = status2 === "no-power" || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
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
        const col = status2 === "no-power" || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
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
        const col = PROGRESS_COLOR[status2] ?? PROGRESS_COLOR.idle;
        const isAlert = status2 === "no-power" || status2 === "no-input" || status2 === "output-full" || status2 === "depleted";
        if (isAlert && data.primaryRatio <= 0.02) {
          return { ratio: 1, color: col };
        }
        const ratio = status2 === "running" ? Math.max(0.12, data.primaryRatio) : data.primaryRatio;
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
  function computeGroupBounds3D(scene, groups2, previewMap, pad = 0.45) {
    const nodeMap = new Map(scene.state.nodes.map((n) => [n.id, n]));
    const out = [];
    for (const g of groups2) {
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
  function findExactGroupForSelection(groups2, selectedIds) {
    if (selectedIds.size === 0) return null;
    for (const g of groups2) {
      if (g.members.length === selectedIds.size && g.members.every((id) => selectedIds.has(id))) {
        return g;
      }
    }
    return null;
  }
  const ATLAS_UV = {
    hash: "55a964a22a",
    size: 512,
    tileSize: 16,
    cols: 32,
    usedSlots: 504,
    uv: { "__white": [977e-6, 977e-6, 0.030273, 0.030273], "platform_tile": [0.032227, 977e-6, 0.061523, 0.030273], "bbf_chimney": [0.063477, 977e-6, 0.092773, 0.030273], "bbf_chimney_active": [0.094727, 977e-6, 0.124023, 0.030273], "casing:ulv:side": [0.125977, 977e-6, 0.155273, 0.030273], "casing:ulv:top": [0.157227, 977e-6, 0.186523, 0.030273], "casing:bronze:side": [0.188477, 977e-6, 0.217773, 0.030273], "casing:bronze:top": [0.219727, 977e-6, 0.249023, 0.030273], "casing:bronze_bricks:side": [0.250977, 977e-6, 0.280273, 0.030273], "casing:bronze_bricks:top": [0.282227, 977e-6, 0.311523, 0.030273], "casing:steel:side": [0.313477, 977e-6, 0.342773, 0.030273], "casing:steel:top": [0.344727, 977e-6, 0.374023, 0.030273], "casing:lv:side": [0.375977, 977e-6, 0.405273, 0.030273], "casing:lv:top": [0.407227, 977e-6, 0.436523, 0.030273], "casing:mv:side": [0.438477, 977e-6, 0.467773, 0.030273], "casing:mv:top": [0.469727, 977e-6, 0.499023, 0.030273], "casing:hv:side": [0.500977, 977e-6, 0.530273, 0.030273], "casing:hv:top": [0.532227, 977e-6, 0.561523, 0.030273], "casing:solid_steel:side": [0.563477, 977e-6, 0.592773, 0.030273], "casing:solid_steel:top": [0.594727, 977e-6, 0.624023, 0.030273], "casing:tank:side": [0.625977, 977e-6, 0.655273, 0.030273], "casing:tank:top": [0.657227, 977e-6, 0.686523, 0.030273], "casing:plascrete:side": [0.688477, 977e-6, 0.717773, 0.030273], "casing:plascrete:top": [0.719727, 977e-6, 0.749023, 0.030273], "casing:bronze_plated:side": [0.750977, 977e-6, 0.780273, 0.030273], "casing:bronze_plated:top": [0.782227, 977e-6, 0.811523, 0.030273], "casing:mc_chest:side": [0.813477, 977e-6, 0.842773, 0.030273], "casing:mc_chest:top": [0.844727, 977e-6, 0.874023, 0.030273], "casing:mc_furnace:side": [0.875977, 977e-6, 0.905273, 0.030273], "casing:mc_furnace:top": [0.907227, 977e-6, 0.936523, 0.030273], "casing:mc_bench:side": [0.938477, 977e-6, 0.967773, 0.030273], "casing:mc_bench:top": [0.969727, 977e-6, 0.999023, 0.030273], "casing:mc_obsidian:side": [977e-6, 0.032227, 0.030273, 0.061523], "casing:mc_obsidian:top": [0.032227, 0.032227, 0.061523, 0.061523], "casing:mc_garden_portal:side": [0.063477, 0.032227, 0.092773, 0.061523], "casing:mc_garden_portal:top": [0.094727, 0.032227, 0.124023, 0.061523], "casing:mc_drawer:side": [0.125977, 0.032227, 0.155273, 0.061523], "casing:mc_drawer:top": [0.157227, 0.032227, 0.186523, 0.061523], "casing:mc_gold_tank:side": [0.188477, 0.032227, 0.217773, 0.061523], "casing:mc_gold_tank:top": [0.219727, 0.032227, 0.249023, 0.061523], "casing:mc_glass_tank:side": [0.250977, 0.032227, 0.280273, 0.061523], "casing:mc_glass_tank:top": [0.282227, 0.032227, 0.311523, 0.061523], "casing:mc_cauldron:side": [0.313477, 0.032227, 0.342773, 0.061523], "casing:mc_cauldron:top": [0.344727, 0.032227, 0.374023, 0.061523], "casing:mc_trash_item:side": [0.375977, 0.032227, 0.405273, 0.061523], "casing:mc_trash_item:top": [0.407227, 0.032227, 0.436523, 0.061523], "casing:mc_trash_fluid:side": [0.438477, 0.032227, 0.467773, 0.061523], "casing:mc_trash_fluid:top": [0.469727, 0.032227, 0.499023, 0.061523], "casing:mc_beehouse:side": [0.500977, 0.032227, 0.530273, 0.061523], "casing:mc_beehouse:top": [0.532227, 0.032227, 0.561523, 0.061523], "casing:mc_oak:side": [0.563477, 0.032227, 0.592773, 0.061523], "casing:mc_oak:top": [0.594727, 0.032227, 0.624023, 0.061523], "casing:mc_stencil_table:side": [0.625977, 0.032227, 0.655273, 0.061523], "casing:mc_stencil_table:top": [0.657227, 0.032227, 0.686523, 0.061523], "casing:mc_part_builder:side": [0.688477, 0.032227, 0.717773, 0.061523], "casing:mc_part_builder:top": [0.719727, 0.032227, 0.749023, 0.061523], "casing:mc_tool_station:side": [0.750977, 0.032227, 0.780273, 0.061523], "casing:mc_tool_station:top": [0.782227, 0.032227, 0.811523, 0.061523], "casing:mc_carpenter:side": [0.813477, 0.032227, 0.842773, 0.061523], "casing:mc_carpenter:top": [0.844727, 0.032227, 0.874023, 0.061523], "m:steam_furnace:side": [0.875977, 0.032227, 0.905273, 0.061523], "m:steam_furnace:front": [0.907227, 0.032227, 0.936523, 0.061523], "m:steam_furnace:front:active": [0.938477, 0.032227, 0.967773, 0.061523], "m:steam_furnace:top": [0.969727, 0.032227, 0.999023, 0.061523], "m:steam_furnace:item": [0.907227, 0.032227, 0.936523, 0.061523], "m:steam_macerator:side": [977e-6, 0.063477, 0.030273, 0.092773], "m:steam_macerator:front": [0.032227, 0.063477, 0.061523, 0.092773], "m:steam_macerator:front:active": [0.063477, 0.063477, 0.092773, 0.092773], "m:steam_macerator:top": [0.094727, 0.063477, 0.124023, 0.092773], "m:steam_macerator:top:active": [0.125977, 0.063477, 0.155273, 0.092773], "m:steam_macerator:top:active:0": [0.157227, 0.063477, 0.186523, 0.092773], "m:steam_macerator:top:active:1": [0.188477, 0.063477, 0.217773, 0.092773], "m:steam_macerator:top:active:2": [0.219727, 0.063477, 0.249023, 0.092773], "m:steam_macerator:top:active:3": [0.250977, 0.063477, 0.280273, 0.092773], "m:steam_macerator:item": [0.032227, 0.063477, 0.061523, 0.092773], "m:steam_compressor:side": [0.282227, 0.063477, 0.311523, 0.092773], "m:steam_compressor:front": [0.313477, 0.063477, 0.342773, 0.092773], "m:steam_compressor:front:active": [0.344727, 0.063477, 0.374023, 0.092773], "m:steam_compressor:top": [0.375977, 0.063477, 0.405273, 0.092773], "m:steam_compressor:top:active": [0.407227, 0.063477, 0.436523, 0.092773], "m:steam_compressor:item": [0.313477, 0.063477, 0.342773, 0.092773], "m:steam_alloy_furnace:side": [0.438477, 0.063477, 0.467773, 0.092773], "m:steam_alloy_furnace:front": [0.469727, 0.063477, 0.499023, 0.092773], "m:steam_alloy_furnace:front:active": [0.500977, 0.063477, 0.530273, 0.092773], "m:steam_alloy_furnace:top": [0.532227, 0.063477, 0.561523, 0.092773], "m:steam_alloy_furnace:item": [0.469727, 0.063477, 0.499023, 0.092773], "m:rubber_extractor:side": [0.563477, 0.063477, 0.592773, 0.092773], "m:rubber_extractor:front": [0.594727, 0.063477, 0.624023, 0.092773], "m:rubber_extractor:front:active": [0.625977, 0.063477, 0.655273, 0.092773], "m:rubber_extractor:top": [0.657227, 0.063477, 0.686523, 0.092773], "m:rubber_extractor:top:active": [0.688477, 0.063477, 0.717773, 0.092773], "m:rubber_extractor:item": [0.594727, 0.063477, 0.624023, 0.092773], "m:miner:side": [0.719727, 0.063477, 0.749023, 0.092773], "m:miner:front": [0.750977, 0.063477, 0.780273, 0.092773], "m:miner:front:active": [0.782227, 0.063477, 0.811523, 0.092773], "m:miner:top": [0.813477, 0.063477, 0.842773, 0.092773], "m:miner:top:active": [0.844727, 0.063477, 0.874023, 0.092773], "m:miner:top:active:0": [0.875977, 0.063477, 0.905273, 0.092773], "m:miner:top:active:1": [0.907227, 0.063477, 0.936523, 0.092773], "m:miner:top:active:2": [0.938477, 0.063477, 0.967773, 0.092773], "m:miner:top:active:3": [0.969727, 0.063477, 0.999023, 0.092773], "m:miner:item": [0.750977, 0.063477, 0.780273, 0.092773], "m:lv_macerator:side": [977e-6, 0.094727, 0.030273, 0.124023], "m:lv_macerator:front": [0.032227, 0.094727, 0.061523, 0.124023], "m:lv_macerator:front:active": [0.063477, 0.094727, 0.092773, 0.124023], "m:lv_macerator:top": [0.094727, 0.094727, 0.124023, 0.124023], "m:lv_macerator:top:active": [0.125977, 0.094727, 0.155273, 0.124023], "m:lv_macerator:top:active:0": [0.157227, 0.094727, 0.186523, 0.124023], "m:lv_macerator:top:active:1": [0.188477, 0.094727, 0.217773, 0.124023], "m:lv_macerator:top:active:2": [0.219727, 0.094727, 0.249023, 0.124023], "m:lv_macerator:top:active:3": [0.250977, 0.094727, 0.280273, 0.124023], "m:lv_macerator:item": [0.032227, 0.094727, 0.061523, 0.124023], "m:lv_alloy_furnace:side": [0.282227, 0.094727, 0.311523, 0.124023], "m:lv_alloy_furnace:front": [0.313477, 0.094727, 0.342773, 0.124023], "m:lv_alloy_furnace:front:active": [0.344727, 0.094727, 0.374023, 0.124023], "m:lv_alloy_furnace:top": [0.375977, 0.094727, 0.405273, 0.124023], "m:lv_alloy_furnace:item": [0.313477, 0.094727, 0.342773, 0.124023], "m:lv_bender:side": [0.407227, 0.094727, 0.436523, 0.124023], "m:lv_bender:front": [0.438477, 0.094727, 0.467773, 0.124023], "m:lv_bender:front:active": [0.469727, 0.094727, 0.499023, 0.124023], "m:lv_bender:top": [0.500977, 0.094727, 0.530273, 0.124023], "m:lv_bender:item": [0.438477, 0.094727, 0.467773, 0.124023], "m:lv_wiremill:side": [0.532227, 0.094727, 0.561523, 0.124023], "m:lv_wiremill:front": [0.563477, 0.094727, 0.592773, 0.124023], "m:lv_wiremill:front:active": [0.594727, 0.094727, 0.624023, 0.124023], "m:lv_wiremill:top": [0.625977, 0.094727, 0.655273, 0.124023], "m:lv_wiremill:top:active": [0.657227, 0.094727, 0.686523, 0.124023], "m:lv_wiremill:item": [0.563477, 0.094727, 0.592773, 0.124023], "m:lv_assembler:side": [0.688477, 0.094727, 0.717773, 0.124023], "m:lv_assembler:front": [0.719727, 0.094727, 0.749023, 0.124023], "m:lv_assembler:front:active": [0.750977, 0.094727, 0.780273, 0.124023], "m:lv_assembler:top": [0.782227, 0.094727, 0.811523, 0.124023], "m:lv_assembler:top:active": [0.813477, 0.094727, 0.842773, 0.124023], "m:lv_assembler:item": [0.719727, 0.094727, 0.749023, 0.124023], "m:lv_miner:side": [0.844727, 0.094727, 0.874023, 0.124023], "m:lv_miner:front": [0.875977, 0.094727, 0.905273, 0.124023], "m:lv_miner:front:active": [0.907227, 0.094727, 0.936523, 0.124023], "m:lv_miner:top": [0.938477, 0.094727, 0.967773, 0.124023], "m:lv_miner:top:active": [0.969727, 0.094727, 0.999023, 0.124023], "m:lv_miner:top:active:0": [977e-6, 0.125977, 0.030273, 0.155273], "m:lv_miner:top:active:1": [0.032227, 0.125977, 0.061523, 0.155273], "m:lv_miner:top:active:2": [0.063477, 0.125977, 0.092773, 0.155273], "m:lv_miner:top:active:3": [0.094727, 0.125977, 0.124023, 0.155273], "m:lv_miner:item": [0.875977, 0.094727, 0.905273, 0.124023], "m:water_pump:side": [0.125977, 0.125977, 0.155273, 0.155273], "m:water_pump:front": [0.157227, 0.125977, 0.186523, 0.155273], "m:water_pump:front:active": [0.188477, 0.125977, 0.217773, 0.155273], "m:water_pump:top": [0.219727, 0.125977, 0.249023, 0.155273], "m:water_pump:top:active": [0.250977, 0.125977, 0.280273, 0.155273], "m:water_pump:item": [0.157227, 0.125977, 0.186523, 0.155273], "m:gt_centrifuge_lv:side": [0.282227, 0.125977, 0.311523, 0.155273], "m:gt_centrifuge_lv:front": [0.313477, 0.125977, 0.342773, 0.155273], "m:gt_centrifuge_lv:front:active": [0.344727, 0.125977, 0.374023, 0.155273], "m:gt_centrifuge_lv:front:active:0": [0.375977, 0.125977, 0.405273, 0.155273], "m:gt_centrifuge_lv:front:active:1": [0.407227, 0.125977, 0.436523, 0.155273], "m:gt_centrifuge_lv:front:active:2": [0.438477, 0.125977, 0.467773, 0.155273], "m:gt_centrifuge_lv:front:active:3": [0.469727, 0.125977, 0.499023, 0.155273], "m:gt_centrifuge_lv:top": [0.500977, 0.125977, 0.530273, 0.155273], "m:gt_centrifuge_lv:top:active": [0.532227, 0.125977, 0.561523, 0.155273], "m:gt_centrifuge_lv:top:active:0": [0.563477, 0.125977, 0.592773, 0.155273], "m:gt_centrifuge_lv:top:active:1": [0.594727, 0.125977, 0.624023, 0.155273], "m:gt_centrifuge_lv:top:active:2": [0.625977, 0.125977, 0.655273, 0.155273], "m:gt_centrifuge_lv:top:active:3": [0.657227, 0.125977, 0.686523, 0.155273], "m:gt_centrifuge_lv:item": [0.313477, 0.125977, 0.342773, 0.155273], "m:gt_centrifuge_mv:side": [0.688477, 0.125977, 0.717773, 0.155273], "m:gt_centrifuge_mv:front": [0.719727, 0.125977, 0.749023, 0.155273], "m:gt_centrifuge_mv:front:active": [0.750977, 0.125977, 0.780273, 0.155273], "m:gt_centrifuge_mv:front:active:0": [0.782227, 0.125977, 0.811523, 0.155273], "m:gt_centrifuge_mv:front:active:1": [0.813477, 0.125977, 0.842773, 0.155273], "m:gt_centrifuge_mv:front:active:2": [0.844727, 0.125977, 0.874023, 0.155273], "m:gt_centrifuge_mv:front:active:3": [0.875977, 0.125977, 0.905273, 0.155273], "m:gt_centrifuge_mv:top": [0.907227, 0.125977, 0.936523, 0.155273], "m:gt_centrifuge_mv:top:active": [0.938477, 0.125977, 0.967773, 0.155273], "m:gt_centrifuge_mv:top:active:0": [0.969727, 0.125977, 0.999023, 0.155273], "m:gt_centrifuge_mv:top:active:1": [977e-6, 0.157227, 0.030273, 0.186523], "m:gt_centrifuge_mv:top:active:2": [0.032227, 0.157227, 0.061523, 0.186523], "m:gt_centrifuge_mv:top:active:3": [0.063477, 0.157227, 0.092773, 0.186523], "m:gt_centrifuge_mv:item": [0.719727, 0.125977, 0.749023, 0.155273], "m:gt_electrolyzer_lv:side": [0.094727, 0.157227, 0.124023, 0.186523], "m:gt_electrolyzer_lv:front": [0.125977, 0.157227, 0.155273, 0.186523], "m:gt_electrolyzer_lv:front:active": [0.157227, 0.157227, 0.186523, 0.186523], "m:gt_electrolyzer_lv:top": [0.188477, 0.157227, 0.217773, 0.186523], "m:gt_electrolyzer_lv:item": [0.125977, 0.157227, 0.155273, 0.186523], "m:gt_electrolyzer_mv:side": [0.219727, 0.157227, 0.249023, 0.186523], "m:gt_electrolyzer_mv:front": [0.250977, 0.157227, 0.280273, 0.186523], "m:gt_electrolyzer_mv:front:active": [0.282227, 0.157227, 0.311523, 0.186523], "m:gt_electrolyzer_mv:top": [0.313477, 0.157227, 0.342773, 0.186523], "m:gt_electrolyzer_mv:item": [0.250977, 0.157227, 0.280273, 0.186523], "m:gt_chemical_reactor_lv:side": [0.344727, 0.157227, 0.374023, 0.186523], "m:gt_chemical_reactor_lv:front": [0.375977, 0.157227, 0.405273, 0.186523], "m:gt_chemical_reactor_lv:front:active": [0.407227, 0.157227, 0.436523, 0.186523], "m:gt_chemical_reactor_lv:top": [0.438477, 0.157227, 0.467773, 0.186523], "m:gt_chemical_reactor_lv:item": [0.375977, 0.157227, 0.405273, 0.186523], "m:gt_chemical_reactor_mv:side": [0.469727, 0.157227, 0.499023, 0.186523], "m:gt_chemical_reactor_mv:front": [0.500977, 0.157227, 0.530273, 0.186523], "m:gt_chemical_reactor_mv:front:active": [0.532227, 0.157227, 0.561523, 0.186523], "m:gt_chemical_reactor_mv:top": [0.563477, 0.157227, 0.592773, 0.186523], "m:gt_chemical_reactor_mv:item": [0.500977, 0.157227, 0.530273, 0.186523], "m:gt_fluid_extractor_lv:side": [0.594727, 0.157227, 0.624023, 0.186523], "m:gt_fluid_extractor_lv:front": [0.625977, 0.157227, 0.655273, 0.186523], "m:gt_fluid_extractor_lv:front:active": [0.657227, 0.157227, 0.686523, 0.186523], "m:gt_fluid_extractor_lv:top": [0.688477, 0.157227, 0.717773, 0.186523], "m:gt_fluid_extractor_lv:top:active": [0.719727, 0.157227, 0.749023, 0.186523], "m:gt_fluid_extractor_lv:item": [0.625977, 0.157227, 0.655273, 0.186523], "m:gt_brewery_lv:side": [0.750977, 0.157227, 0.780273, 0.186523], "m:gt_brewery_lv:front": [0.782227, 0.157227, 0.811523, 0.186523], "m:gt_brewery_lv:front:active": [0.813477, 0.157227, 0.842773, 0.186523], "m:gt_brewery_lv:top": [0.844727, 0.157227, 0.874023, 0.186523], "m:gt_brewery_lv:item": [0.782227, 0.157227, 0.811523, 0.186523], "m:gt_electric_furnace_lv:side": [0.875977, 0.157227, 0.905273, 0.186523], "m:gt_electric_furnace_lv:front": [0.907227, 0.157227, 0.936523, 0.186523], "m:gt_electric_furnace_lv:front:active": [0.938477, 0.157227, 0.967773, 0.186523], "m:gt_electric_furnace_lv:top": [0.969727, 0.157227, 0.999023, 0.186523], "m:gt_electric_furnace_lv:item": [0.907227, 0.157227, 0.936523, 0.186523], "m:gt_distillery_lv:side": [977e-6, 0.188477, 0.030273, 0.217773], "m:gt_distillery_lv:front": [0.032227, 0.188477, 0.061523, 0.217773], "m:gt_distillery_lv:front:active": [0.063477, 0.188477, 0.092773, 0.217773], "m:gt_distillery_lv:top": [0.094727, 0.188477, 0.124023, 0.217773], "m:gt_distillery_lv:item": [0.032227, 0.188477, 0.061523, 0.217773], "m:gt_fluid_canner_lv:side": [0.125977, 0.188477, 0.155273, 0.217773], "m:gt_fluid_canner_lv:front": [0.157227, 0.188477, 0.186523, 0.217773], "m:gt_fluid_canner_lv:front:active": [0.188477, 0.188477, 0.217773, 0.217773], "m:gt_fluid_canner_lv:top": [0.219727, 0.188477, 0.249023, 0.217773], "m:gt_fluid_canner_lv:item": [0.157227, 0.188477, 0.186523, 0.217773], "m:gt_canner_lv:side": [0.250977, 0.188477, 0.280273, 0.217773], "m:gt_canner_lv:front": [0.282227, 0.188477, 0.311523, 0.217773], "m:gt_canner_lv:front:active": [0.313477, 0.188477, 0.342773, 0.217773], "m:gt_canner_lv:top": [0.344727, 0.188477, 0.374023, 0.217773], "m:gt_canner_lv:item": [0.282227, 0.188477, 0.311523, 0.217773], "m:gt_pump_lv:side": [0.375977, 0.188477, 0.405273, 0.217773], "m:gt_pump_lv:front": [0.407227, 0.188477, 0.436523, 0.217773], "m:gt_pump_lv:front:active": [0.438477, 0.188477, 0.467773, 0.217773], "m:gt_pump_lv:top": [0.469727, 0.188477, 0.499023, 0.217773], "m:gt_pump_lv:top:active": [0.500977, 0.188477, 0.530273, 0.217773], "m:gt_pump_lv:item": [0.407227, 0.188477, 0.436523, 0.217773], "m:gt_circuit_assembler_lv:side": [0.532227, 0.188477, 0.561523, 0.217773], "m:gt_circuit_assembler_lv:front": [0.563477, 0.188477, 0.592773, 0.217773], "m:gt_circuit_assembler_lv:front:active": [0.594727, 0.188477, 0.624023, 0.217773], "m:gt_circuit_assembler_lv:top": [0.625977, 0.188477, 0.655273, 0.217773], "m:gt_circuit_assembler_lv:top:active": [0.657227, 0.188477, 0.686523, 0.217773], "m:gt_circuit_assembler_lv:item": [0.563477, 0.188477, 0.592773, 0.217773], "m:gt_polarizer_lv:side": [0.688477, 0.188477, 0.717773, 0.217773], "m:gt_polarizer_lv:front": [0.719727, 0.188477, 0.749023, 0.217773], "m:gt_polarizer_lv:front:active": [0.750977, 0.188477, 0.780273, 0.217773], "m:gt_polarizer_lv:top": [0.782227, 0.188477, 0.811523, 0.217773], "m:gt_polarizer_lv:top:active": [0.813477, 0.188477, 0.842773, 0.217773], "m:gt_polarizer_lv:item": [0.719727, 0.188477, 0.749023, 0.217773], "m:gt_extruder_mv:side": [0.844727, 0.188477, 0.874023, 0.217773], "m:gt_extruder_mv:front": [0.875977, 0.188477, 0.905273, 0.217773], "m:gt_extruder_mv:front:active": [0.907227, 0.188477, 0.936523, 0.217773], "m:gt_extruder_mv:top": [0.938477, 0.188477, 0.967773, 0.217773], "m:gt_extruder_mv:top:active": [0.969727, 0.188477, 0.999023, 0.217773], "m:gt_extruder_mv:item": [0.875977, 0.188477, 0.905273, 0.217773], "m:gt_lathe_lv:side": [977e-6, 0.219727, 0.030273, 0.249023], "m:gt_lathe_lv:front": [0.032227, 0.219727, 0.061523, 0.249023], "m:gt_lathe_lv:front:active": [0.063477, 0.219727, 0.092773, 0.249023], "m:gt_lathe_lv:top": [0.094727, 0.219727, 0.124023, 0.249023], "m:gt_lathe_lv:item": [0.032227, 0.219727, 0.061523, 0.249023], "m:gt_ore_washer_lv:side": [0.125977, 0.219727, 0.155273, 0.249023], "m:gt_ore_washer_lv:front": [0.157227, 0.219727, 0.186523, 0.249023], "m:gt_ore_washer_lv:front:active": [0.188477, 0.219727, 0.217773, 0.249023], "m:gt_ore_washer_lv:top": [0.219727, 0.219727, 0.249023, 0.249023], "m:gt_ore_washer_lv:item": [0.157227, 0.219727, 0.186523, 0.249023], "m:gt_forge_hammer_lv:side": [0.250977, 0.219727, 0.280273, 0.249023], "m:gt_forge_hammer_lv:front": [0.282227, 0.219727, 0.311523, 0.249023], "m:gt_forge_hammer_lv:front:active": [0.313477, 0.219727, 0.342773, 0.249023], "m:gt_forge_hammer_lv:top": [0.344727, 0.219727, 0.374023, 0.249023], "m:gt_forge_hammer_lv:item": [0.282227, 0.219727, 0.311523, 0.249023], "m:gt_assembler_mv:side": [0.375977, 0.219727, 0.405273, 0.249023], "m:gt_assembler_mv:front": [0.407227, 0.219727, 0.436523, 0.249023], "m:gt_assembler_mv:front:active": [0.438477, 0.219727, 0.467773, 0.249023], "m:gt_assembler_mv:top": [0.469727, 0.219727, 0.499023, 0.249023], "m:gt_assembler_mv:top:active": [0.500977, 0.219727, 0.530273, 0.249023], "m:gt_assembler_mv:item": [0.407227, 0.219727, 0.436523, 0.249023], "m:gt_assembler_hv:side": [0.532227, 0.219727, 0.561523, 0.249023], "m:gt_assembler_hv:front": [0.563477, 0.219727, 0.592773, 0.249023], "m:gt_assembler_hv:front:active": [0.594727, 0.219727, 0.624023, 0.249023], "m:gt_assembler_hv:top": [0.625977, 0.219727, 0.655273, 0.249023], "m:gt_assembler_hv:top:active": [0.657227, 0.219727, 0.686523, 0.249023], "m:gt_assembler_hv:item": [0.563477, 0.219727, 0.592773, 0.249023], "m:gt_mixer_lv:side": [0.688477, 0.219727, 0.717773, 0.249023], "m:gt_mixer_lv:front": [0.719727, 0.219727, 0.749023, 0.249023], "m:gt_mixer_lv:front:active": [0.750977, 0.219727, 0.780273, 0.249023], "m:gt_mixer_lv:front:active:0": [0.782227, 0.219727, 0.811523, 0.249023], "m:gt_mixer_lv:front:active:1": [0.813477, 0.219727, 0.842773, 0.249023], "m:gt_mixer_lv:front:active:2": [0.844727, 0.219727, 0.874023, 0.249023], "m:gt_mixer_lv:front:active:3": [0.875977, 0.219727, 0.905273, 0.249023], "m:gt_mixer_lv:top": [0.907227, 0.219727, 0.936523, 0.249023], "m:gt_mixer_lv:top:active": [0.938477, 0.219727, 0.967773, 0.249023], "m:gt_mixer_lv:top:active:0": [0.969727, 0.219727, 0.999023, 0.249023], "m:gt_mixer_lv:top:active:1": [977e-6, 0.250977, 0.030273, 0.280273], "m:gt_mixer_lv:top:active:2": [0.032227, 0.250977, 0.061523, 0.280273], "m:gt_mixer_lv:top:active:3": [0.063477, 0.250977, 0.092773, 0.280273], "m:gt_mixer_lv:item": [0.719727, 0.219727, 0.749023, 0.249023], "m:gt_mixer_mv:side": [0.094727, 0.250977, 0.124023, 0.280273], "m:gt_mixer_mv:front": [0.125977, 0.250977, 0.155273, 0.280273], "m:gt_mixer_mv:front:active": [0.157227, 0.250977, 0.186523, 0.280273], "m:gt_mixer_mv:front:active:0": [0.188477, 0.250977, 0.217773, 0.280273], "m:gt_mixer_mv:front:active:1": [0.219727, 0.250977, 0.249023, 0.280273], "m:gt_mixer_mv:front:active:2": [0.250977, 0.250977, 0.280273, 0.280273], "m:gt_mixer_mv:front:active:3": [0.282227, 0.250977, 0.311523, 0.280273], "m:gt_mixer_mv:top": [0.313477, 0.250977, 0.342773, 0.280273], "m:gt_mixer_mv:top:active": [0.344727, 0.250977, 0.374023, 0.280273], "m:gt_mixer_mv:top:active:0": [0.375977, 0.250977, 0.405273, 0.280273], "m:gt_mixer_mv:top:active:1": [0.407227, 0.250977, 0.436523, 0.280273], "m:gt_mixer_mv:top:active:2": [0.438477, 0.250977, 0.467773, 0.280273], "m:gt_mixer_mv:top:active:3": [0.469727, 0.250977, 0.499023, 0.280273], "m:gt_mixer_mv:item": [0.125977, 0.250977, 0.155273, 0.280273], "m:gt_sifter_lv:side": [0.500977, 0.250977, 0.530273, 0.280273], "m:gt_sifter_lv:front": [0.532227, 0.250977, 0.561523, 0.280273], "m:gt_sifter_lv:front:active": [0.563477, 0.250977, 0.592773, 0.280273], "m:gt_sifter_lv:front:active:0": [0.594727, 0.250977, 0.624023, 0.280273], "m:gt_sifter_lv:front:active:1": [0.625977, 0.250977, 0.655273, 0.280273], "m:gt_sifter_lv:front:active:2": [0.657227, 0.250977, 0.686523, 0.280273], "m:gt_sifter_lv:front:active:3": [0.688477, 0.250977, 0.717773, 0.280273], "m:gt_sifter_lv:top": [0.719727, 0.250977, 0.749023, 0.280273], "m:gt_sifter_lv:top:active": [0.750977, 0.250977, 0.780273, 0.280273], "m:gt_sifter_lv:item": [0.532227, 0.250977, 0.561523, 0.280273], "m:gt_cutter_lv:side": [0.782227, 0.250977, 0.811523, 0.280273], "m:gt_cutter_lv:front": [0.813477, 0.250977, 0.842773, 0.280273], "m:gt_cutter_lv:front:active": [0.844727, 0.250977, 0.874023, 0.280273], "m:gt_cutter_lv:top": [0.875977, 0.250977, 0.905273, 0.280273], "m:gt_cutter_lv:item": [0.813477, 0.250977, 0.842773, 0.280273], "m:gt_cutter_mv:side": [0.907227, 0.250977, 0.936523, 0.280273], "m:gt_cutter_mv:front": [0.938477, 0.250977, 0.967773, 0.280273], "m:gt_cutter_mv:front:active": [0.969727, 0.250977, 0.999023, 0.280273], "m:gt_cutter_mv:top": [977e-6, 0.282227, 0.030273, 0.311523], "m:gt_cutter_mv:item": [0.938477, 0.250977, 0.967773, 0.280273], "m:gt_laser_engraver_lv:side": [0.032227, 0.282227, 0.061523, 0.311523], "m:gt_laser_engraver_lv:front": [0.063477, 0.282227, 0.092773, 0.311523], "m:gt_laser_engraver_lv:front:active": [0.094727, 0.282227, 0.124023, 0.311523], "m:gt_laser_engraver_lv:front:active:0": [0.125977, 0.282227, 0.155273, 0.311523], "m:gt_laser_engraver_lv:front:active:1": [0.157227, 0.282227, 0.186523, 0.311523], "m:gt_laser_engraver_lv:front:active:2": [0.188477, 0.282227, 0.217773, 0.311523], "m:gt_laser_engraver_lv:front:active:3": [0.219727, 0.282227, 0.249023, 0.311523], "m:gt_laser_engraver_lv:top": [0.250977, 0.282227, 0.280273, 0.311523], "m:gt_laser_engraver_lv:item": [0.063477, 0.282227, 0.092773, 0.311523], "m:gt_laser_engraver_mv:side": [0.282227, 0.282227, 0.311523, 0.311523], "m:gt_laser_engraver_mv:front": [0.313477, 0.282227, 0.342773, 0.311523], "m:gt_laser_engraver_mv:front:active": [0.344727, 0.282227, 0.374023, 0.311523], "m:gt_laser_engraver_mv:front:active:0": [0.375977, 0.282227, 0.405273, 0.311523], "m:gt_laser_engraver_mv:front:active:1": [0.407227, 0.282227, 0.436523, 0.311523], "m:gt_laser_engraver_mv:front:active:2": [0.438477, 0.282227, 0.467773, 0.311523], "m:gt_laser_engraver_mv:front:active:3": [0.469727, 0.282227, 0.499023, 0.311523], "m:gt_laser_engraver_mv:top": [0.500977, 0.282227, 0.530273, 0.311523], "m:gt_laser_engraver_mv:item": [0.313477, 0.282227, 0.342773, 0.311523], "m:gt_chemical_bath_mv:side": [0.532227, 0.282227, 0.561523, 0.311523], "m:gt_chemical_bath_mv:front": [0.563477, 0.282227, 0.592773, 0.311523], "m:gt_chemical_bath_mv:front:active": [0.594727, 0.282227, 0.624023, 0.311523], "m:gt_chemical_bath_mv:top": [0.625977, 0.282227, 0.655273, 0.311523], "m:gt_chemical_bath_mv:item": [0.563477, 0.282227, 0.592773, 0.311523], "m:gt_compressor_lv:side": [0.657227, 0.282227, 0.686523, 0.311523], "m:gt_compressor_lv:front": [0.688477, 0.282227, 0.717773, 0.311523], "m:gt_compressor_lv:front:active": [0.719727, 0.282227, 0.749023, 0.311523], "m:gt_compressor_lv:top": [0.750977, 0.282227, 0.780273, 0.311523], "m:gt_compressor_lv:top:active": [0.782227, 0.282227, 0.811523, 0.311523], "m:gt_compressor_lv:item": [0.688477, 0.282227, 0.717773, 0.311523], "m:gt_fluid_solidifier_lv:side": [0.813477, 0.282227, 0.842773, 0.311523], "m:gt_fluid_solidifier_lv:front": [0.844727, 0.282227, 0.874023, 0.311523], "m:gt_fluid_solidifier_lv:front:active": [0.875977, 0.282227, 0.905273, 0.311523], "m:gt_fluid_solidifier_lv:top": [0.907227, 0.282227, 0.936523, 0.311523], "m:gt_fluid_solidifier_lv:item": [0.844727, 0.282227, 0.874023, 0.311523], "m:gt_forming_press_lv:side": [0.938477, 0.282227, 0.967773, 0.311523], "m:gt_forming_press_lv:front": [0.969727, 0.282227, 0.999023, 0.311523], "m:gt_forming_press_lv:front:active": [977e-6, 0.313477, 0.030273, 0.342773], "m:gt_forming_press_lv:top": [0.032227, 0.313477, 0.061523, 0.342773], "m:gt_forming_press_lv:top:active": [0.063477, 0.313477, 0.092773, 0.342773], "m:gt_forming_press_lv:item": [0.969727, 0.282227, 0.999023, 0.311523], "m:steam_boiler:side": [0.094727, 0.313477, 0.124023, 0.342773], "m:steam_boiler:front": [0.125977, 0.313477, 0.155273, 0.342773], "m:steam_boiler:front:active": [0.157227, 0.313477, 0.186523, 0.342773], "m:steam_boiler:front:active:0": [0.188477, 0.313477, 0.217773, 0.342773], "m:steam_boiler:front:active:1": [0.219727, 0.313477, 0.249023, 0.342773], "m:steam_boiler:front:active:2": [0.250977, 0.313477, 0.280273, 0.342773], "m:steam_boiler:front:active:3": [0.282227, 0.313477, 0.311523, 0.342773], "m:steam_boiler:top": [0.313477, 0.313477, 0.342773, 0.342773], "m:steam_boiler:item": [0.125977, 0.313477, 0.155273, 0.342773], "m:gt_hp_solar:side": [0.344727, 0.313477, 0.374023, 0.342773], "m:gt_hp_solar:front": [0.375977, 0.313477, 0.405273, 0.342773], "m:gt_hp_solar:top": [0.407227, 0.313477, 0.436523, 0.342773], "m:gt_hp_solar:item": [0.375977, 0.313477, 0.405273, 0.342773], "m:steam_turbine:side": [0.438477, 0.313477, 0.467773, 0.342773], "m:steam_turbine:front": [0.469727, 0.313477, 0.499023, 0.342773], "m:steam_turbine:front:active": [0.500977, 0.313477, 0.530273, 0.342773], "m:steam_turbine:front:active:0": [0.532227, 0.313477, 0.561523, 0.342773], "m:steam_turbine:front:active:1": [0.563477, 0.313477, 0.592773, 0.342773], "m:steam_turbine:front:active:2": [0.594727, 0.313477, 0.624023, 0.342773], "m:steam_turbine:front:active:3": [0.625977, 0.313477, 0.655273, 0.342773], "m:steam_turbine:top": [0.657227, 0.313477, 0.686523, 0.342773], "m:steam_turbine:item": [0.469727, 0.313477, 0.499023, 0.342773], "m:gt_steam_turbine_mv:side": [0.688477, 0.313477, 0.717773, 0.342773], "m:gt_steam_turbine_mv:front": [0.719727, 0.313477, 0.749023, 0.342773], "m:gt_steam_turbine_mv:front:active": [0.750977, 0.313477, 0.780273, 0.342773], "m:gt_steam_turbine_mv:front:active:0": [0.782227, 0.313477, 0.811523, 0.342773], "m:gt_steam_turbine_mv:front:active:1": [0.813477, 0.313477, 0.842773, 0.342773], "m:gt_steam_turbine_mv:front:active:2": [0.844727, 0.313477, 0.874023, 0.342773], "m:gt_steam_turbine_mv:front:active:3": [0.875977, 0.313477, 0.905273, 0.342773], "m:gt_steam_turbine_mv:top": [0.907227, 0.313477, 0.936523, 0.342773], "m:gt_steam_turbine_mv:item": [0.719727, 0.313477, 0.749023, 0.342773], "m:gt_diesel_lv:side": [0.938477, 0.313477, 0.967773, 0.342773], "m:gt_diesel_lv:front": [0.969727, 0.313477, 0.999023, 0.342773], "m:gt_diesel_lv:front:active": [977e-6, 0.344727, 0.030273, 0.374023], "m:gt_diesel_lv:front:active:0": [0.032227, 0.344727, 0.061523, 0.374023], "m:gt_diesel_lv:front:active:1": [0.063477, 0.344727, 0.092773, 0.374023], "m:gt_diesel_lv:front:active:2": [0.094727, 0.344727, 0.124023, 0.374023], "m:gt_diesel_lv:front:active:3": [0.125977, 0.344727, 0.155273, 0.374023], "m:gt_diesel_lv:top": [0.157227, 0.344727, 0.186523, 0.374023], "m:gt_diesel_lv:top:active": [0.188477, 0.344727, 0.217773, 0.374023], "m:gt_diesel_lv:top:active:0": [0.219727, 0.344727, 0.249023, 0.374023], "m:gt_diesel_lv:top:active:1": [0.250977, 0.344727, 0.280273, 0.374023], "m:gt_diesel_lv:top:active:2": [0.282227, 0.344727, 0.311523, 0.374023], "m:gt_diesel_lv:top:active:3": [0.313477, 0.344727, 0.342773, 0.374023], "m:gt_diesel_lv:item": [0.969727, 0.313477, 0.999023, 0.342773], "m:gt_diesel_mv:side": [0.344727, 0.344727, 0.374023, 0.374023], "m:gt_diesel_mv:front": [0.375977, 0.344727, 0.405273, 0.374023], "m:gt_diesel_mv:front:active": [0.407227, 0.344727, 0.436523, 0.374023], "m:gt_diesel_mv:front:active:0": [0.438477, 0.344727, 0.467773, 0.374023], "m:gt_diesel_mv:front:active:1": [0.469727, 0.344727, 0.499023, 0.374023], "m:gt_diesel_mv:front:active:2": [0.500977, 0.344727, 0.530273, 0.374023], "m:gt_diesel_mv:front:active:3": [0.532227, 0.344727, 0.561523, 0.374023], "m:gt_diesel_mv:top": [0.563477, 0.344727, 0.592773, 0.374023], "m:gt_diesel_mv:top:active": [0.594727, 0.344727, 0.624023, 0.374023], "m:gt_diesel_mv:top:active:0": [0.625977, 0.344727, 0.655273, 0.374023], "m:gt_diesel_mv:top:active:1": [0.657227, 0.344727, 0.686523, 0.374023], "m:gt_diesel_mv:top:active:2": [0.688477, 0.344727, 0.717773, 0.374023], "m:gt_diesel_mv:top:active:3": [0.719727, 0.344727, 0.749023, 0.374023], "m:gt_diesel_mv:item": [0.375977, 0.344727, 0.405273, 0.374023], "m:gt_diesel_hv:side": [0.750977, 0.344727, 0.780273, 0.374023], "m:gt_diesel_hv:front": [0.782227, 0.344727, 0.811523, 0.374023], "m:gt_diesel_hv:front:active": [0.813477, 0.344727, 0.842773, 0.374023], "m:gt_diesel_hv:front:active:0": [0.844727, 0.344727, 0.874023, 0.374023], "m:gt_diesel_hv:front:active:1": [0.875977, 0.344727, 0.905273, 0.374023], "m:gt_diesel_hv:front:active:2": [0.907227, 0.344727, 0.936523, 0.374023], "m:gt_diesel_hv:front:active:3": [0.938477, 0.344727, 0.967773, 0.374023], "m:gt_diesel_hv:top": [0.969727, 0.344727, 0.999023, 0.374023], "m:gt_diesel_hv:top:active": [977e-6, 0.375977, 0.030273, 0.405273], "m:gt_diesel_hv:top:active:0": [0.032227, 0.375977, 0.061523, 0.405273], "m:gt_diesel_hv:top:active:1": [0.063477, 0.375977, 0.092773, 0.405273], "m:gt_diesel_hv:top:active:2": [0.094727, 0.375977, 0.124023, 0.405273], "m:gt_diesel_hv:top:active:3": [0.125977, 0.375977, 0.155273, 0.405273], "m:gt_diesel_hv:item": [0.782227, 0.344727, 0.811523, 0.374023], "m:gt_gas_turbine_mv:side": [0.157227, 0.375977, 0.186523, 0.405273], "m:gt_gas_turbine_mv:front": [0.188477, 0.375977, 0.217773, 0.405273], "m:gt_gas_turbine_mv:front:active": [0.219727, 0.375977, 0.249023, 0.405273], "m:gt_gas_turbine_mv:front:active:0": [0.250977, 0.375977, 0.280273, 0.405273], "m:gt_gas_turbine_mv:front:active:1": [0.282227, 0.375977, 0.311523, 0.405273], "m:gt_gas_turbine_mv:front:active:2": [0.313477, 0.375977, 0.342773, 0.405273], "m:gt_gas_turbine_mv:front:active:3": [0.344727, 0.375977, 0.374023, 0.405273], "m:gt_gas_turbine_mv:top": [0.375977, 0.375977, 0.405273, 0.405273], "m:gt_gas_turbine_mv:item": [0.188477, 0.375977, 0.217773, 0.405273], "m:chest:side": [0.407227, 0.375977, 0.436523, 0.405273], "m:chest:front": [0.438477, 0.375977, 0.467773, 0.405273], "m:chest:top": [0.469727, 0.375977, 0.499023, 0.405273], "m:chest:item": [0.438477, 0.375977, 0.467773, 0.405273], "m:battery_buffer:side": [0.500977, 0.375977, 0.530273, 0.405273], "m:battery_buffer:front": [0.532227, 0.375977, 0.561523, 0.405273], "m:battery_buffer:top": [0.563477, 0.375977, 0.592773, 0.405273], "m:battery_buffer:item": [0.532227, 0.375977, 0.561523, 0.405273], "m:gt_battery_mv:side": [0.594727, 0.375977, 0.624023, 0.405273], "m:gt_battery_mv:front": [0.625977, 0.375977, 0.655273, 0.405273], "m:gt_battery_mv:top": [0.657227, 0.375977, 0.686523, 0.405273], "m:gt_battery_mv:item": [0.625977, 0.375977, 0.655273, 0.405273], "m:gt_transformer_mvlv:side": [0.688477, 0.375977, 0.717773, 0.405273], "m:gt_transformer_mvlv:front": [0.719727, 0.375977, 0.749023, 0.405273], "m:gt_transformer_mvlv:top": [0.750977, 0.375977, 0.780273, 0.405273], "m:gt_transformer_mvlv:item": [0.719727, 0.375977, 0.749023, 0.405273], "m:gt_tank:side": [0.782227, 0.375977, 0.811523, 0.405273], "m:gt_tank:front": [0.813477, 0.375977, 0.842773, 0.405273], "m:gt_tank:top": [0.844727, 0.375977, 0.874023, 0.405273], "m:gt_tank:item": [0.813477, 0.375977, 0.842773, 0.405273], "m:gt_drawer:side": [0.875977, 0.375977, 0.905273, 0.405273], "m:gt_drawer:front": [0.907227, 0.375977, 0.936523, 0.405273], "m:gt_drawer:top": [0.938477, 0.375977, 0.967773, 0.405273], "m:gt_drawer:item": [0.907227, 0.375977, 0.936523, 0.405273], "m:stone_furnace:side": [0.969727, 0.375977, 0.999023, 0.405273], "m:stone_furnace:front": [977e-6, 0.407227, 0.030273, 0.436523], "m:stone_furnace:front:active": [0.032227, 0.407227, 0.061523, 0.436523], "m:stone_furnace:top": [0.063477, 0.407227, 0.092773, 0.436523], "m:stone_furnace:item": [977e-6, 0.407227, 0.030273, 0.436523], "m:mc_bench:side": [0.094727, 0.407227, 0.124023, 0.436523], "m:mc_bench:front": [0.125977, 0.407227, 0.155273, 0.436523], "m:mc_bench:top": [0.157227, 0.407227, 0.186523, 0.436523], "m:mc_bench:item": [0.125977, 0.407227, 0.155273, 0.436523], "m:mc_nether_portal:side": [0.188477, 0.407227, 0.217773, 0.436523], "m:mc_nether_portal:front": [0.219727, 0.407227, 0.249023, 0.436523], "m:mc_nether_portal:top": [0.250977, 0.407227, 0.280273, 0.436523], "m:mc_nether_portal:item": [0.219727, 0.407227, 0.249023, 0.436523], "m:mc_garden_portal:side": [0.282227, 0.407227, 0.311523, 0.436523], "m:mc_garden_portal:front": [0.313477, 0.407227, 0.342773, 0.436523], "m:mc_garden_portal:top": [0.344727, 0.407227, 0.374023, 0.436523], "m:mc_garden_portal:item": [0.313477, 0.407227, 0.342773, 0.436523], "m:mc_drawer_1:side": [0.375977, 0.407227, 0.405273, 0.436523], "m:mc_drawer_1:front": [0.407227, 0.407227, 0.436523, 0.436523], "m:mc_drawer_1:top": [0.438477, 0.407227, 0.467773, 0.436523], "m:mc_drawer_1:item": [0.407227, 0.407227, 0.436523, 0.436523], "m:mc_drawer_2:side": [0.469727, 0.407227, 0.499023, 0.436523], "m:mc_drawer_2:front": [0.500977, 0.407227, 0.530273, 0.436523], "m:mc_drawer_2:top": [0.532227, 0.407227, 0.561523, 0.436523], "m:mc_drawer_2:item": [0.500977, 0.407227, 0.530273, 0.436523], "m:mc_drawer_4:side": [0.563477, 0.407227, 0.592773, 0.436523], "m:mc_drawer_4:front": [0.594727, 0.407227, 0.624023, 0.436523], "m:mc_drawer_4:top": [0.625977, 0.407227, 0.655273, 0.436523], "m:mc_drawer_4:item": [0.594727, 0.407227, 0.624023, 0.436523], "m:mc_gold_tank:side": [0.657227, 0.407227, 0.686523, 0.436523], "m:mc_gold_tank:front": [0.688477, 0.407227, 0.717773, 0.436523], "m:mc_gold_tank:top": [0.719727, 0.407227, 0.749023, 0.436523], "m:mc_gold_tank:item": [0.688477, 0.407227, 0.717773, 0.436523], "m:mc_glass_tank:side": [0.750977, 0.407227, 0.780273, 0.436523], "m:mc_glass_tank:front": [0.782227, 0.407227, 0.811523, 0.436523], "m:mc_glass_tank:top": [0.813477, 0.407227, 0.842773, 0.436523], "m:mc_glass_tank:item": [0.782227, 0.407227, 0.811523, 0.436523], "m:mc_cauldron:side": [0.844727, 0.407227, 0.874023, 0.436523], "m:mc_cauldron:front": [0.875977, 0.407227, 0.905273, 0.436523], "m:mc_cauldron:top": [0.907227, 0.407227, 0.936523, 0.436523], "m:mc_cauldron:item": [0.875977, 0.407227, 0.905273, 0.436523], "m:mc_trash_item:side": [0.938477, 0.407227, 0.967773, 0.436523], "m:mc_trash_item:front": [0.969727, 0.407227, 0.999023, 0.436523], "m:mc_trash_item:top": [977e-6, 0.438477, 0.030273, 0.467773], "m:mc_trash_item:item": [0.969727, 0.407227, 0.999023, 0.436523], "m:mc_trash_fluid:side": [0.032227, 0.438477, 0.061523, 0.467773], "m:mc_trash_fluid:front": [0.063477, 0.438477, 0.092773, 0.467773], "m:mc_trash_fluid:top": [0.094727, 0.438477, 0.124023, 0.467773], "m:mc_trash_fluid:item": [0.063477, 0.438477, 0.092773, 0.467773], "m:mc_beehouse:side": [0.125977, 0.438477, 0.155273, 0.467773], "m:mc_beehouse:front": [0.157227, 0.438477, 0.186523, 0.467773], "m:mc_beehouse:top": [0.188477, 0.438477, 0.217773, 0.467773], "m:mc_beehouse:item": [0.157227, 0.438477, 0.186523, 0.467773], "m:mc_pattern_chest:side": [0.219727, 0.438477, 0.249023, 0.467773], "m:mc_pattern_chest:front": [0.250977, 0.438477, 0.280273, 0.467773], "m:mc_pattern_chest:top": [0.282227, 0.438477, 0.311523, 0.467773], "m:mc_pattern_chest:item": [0.250977, 0.438477, 0.280273, 0.467773], "m:mc_tinker_table:side": [0.313477, 0.438477, 0.342773, 0.467773], "m:mc_tinker_table:front": [0.344727, 0.438477, 0.374023, 0.467773], "m:mc_tinker_table:top": [0.375977, 0.438477, 0.405273, 0.467773], "m:mc_tinker_table:item": [0.344727, 0.438477, 0.374023, 0.467773], "m:mc_stencil_table:side": [0.407227, 0.438477, 0.436523, 0.467773], "m:mc_stencil_table:front": [0.438477, 0.438477, 0.467773, 0.467773], "m:mc_stencil_table:top": [0.469727, 0.438477, 0.499023, 0.467773], "m:mc_stencil_table:item": [0.438477, 0.438477, 0.467773, 0.467773], "m:mc_part_builder:side": [0.500977, 0.438477, 0.530273, 0.467773], "m:mc_part_builder:front": [0.532227, 0.438477, 0.561523, 0.467773], "m:mc_part_builder:top": [0.563477, 0.438477, 0.592773, 0.467773], "m:mc_part_builder:item": [0.532227, 0.438477, 0.561523, 0.467773], "m:mc_tool_station:side": [0.594727, 0.438477, 0.624023, 0.467773], "m:mc_tool_station:front": [0.625977, 0.438477, 0.655273, 0.467773], "m:mc_tool_station:top": [0.657227, 0.438477, 0.686523, 0.467773], "m:mc_tool_station:item": [0.625977, 0.438477, 0.655273, 0.467773], "m:mc_carpenter:side": [0.688477, 0.438477, 0.717773, 0.467773], "m:mc_carpenter:front": [0.719727, 0.438477, 0.749023, 0.467773], "m:mc_carpenter:top": [0.750977, 0.438477, 0.780273, 0.467773], "m:mc_carpenter:item": [0.719727, 0.438477, 0.749023, 0.467773], "mb:brick_blast_furnace:body": [0.782227, 0.438477, 0.811523, 0.467773], "mb:brick_blast_furnace:ctrl": [0.813477, 0.438477, 0.842773, 0.467773], "mb:brick_blast_furnace:ctrl:active": [0.844727, 0.438477, 0.874023, 0.467773], "mb:coke_oven:body": [0.875977, 0.438477, 0.905273, 0.467773], "mb:coke_oven:ctrl": [0.907227, 0.438477, 0.936523, 0.467773], "mb:coke_oven:ctrl:active": [0.938477, 0.438477, 0.967773, 0.467773], "mb:gt_ebf:body": [0.969727, 0.438477, 0.999023, 0.467773], "mb:gt_ebf:ctrl": [977e-6, 0.469727, 0.030273, 0.499023], "mb:gt_ebf:ctrl:active": [0.032227, 0.469727, 0.061523, 0.499023], "mb:gt_ebf:coil": [0.063477, 0.469727, 0.092773, 0.499023], "mb:gt_cleanroom:body": [0.094727, 0.469727, 0.124023, 0.499023], "mb:gt_cleanroom:ctrl": [0.125977, 0.469727, 0.155273, 0.499023], "mb:gt_steam_grinder:body": [0.157227, 0.469727, 0.186523, 0.499023], "mb:gt_steam_grinder:ctrl": [0.188477, 0.469727, 0.217773, 0.499023], "mb:gt_steam_grinder:ctrl:active": [0.219727, 0.469727, 0.249023, 0.499023], "mb:gt_rc_tank:body": [0.250977, 0.469727, 0.280273, 0.499023], "mb:gt_rc_tank:ctrl": [0.282227, 0.469727, 0.311523, 0.499023], "mb:mc_smeltery:body": [0.313477, 0.469727, 0.342773, 0.499023], "mb:mc_smeltery:ctrl": [0.344727, 0.469727, 0.374023, 0.499023], "mb:mc_smeltery:ctrl:active": [0.375977, 0.469727, 0.405273, 0.499023], "mb:mc_rc_water_tank:body": [0.407227, 0.469727, 0.436523, 0.499023], "mb:mc_rc_water_tank:ctrl": [0.438477, 0.469727, 0.467773, 0.499023], "mb:mc_rc_water_tank:top": [0.469727, 0.469727, 0.499023, 0.499023], "vanilla:dchest_front_l": [0.500977, 0.469727, 0.530273, 0.499023], "vanilla:dchest_front_r": [0.532227, 0.469727, 0.561523, 0.499023], "vanilla:dchest_top_l": [0.563477, 0.469727, 0.592773, 0.499023], "vanilla:dchest_top_r": [0.594727, 0.469727, 0.624023, 0.499023], "vanilla:chest_side": [0.625977, 0.469727, 0.655273, 0.499023], "pipe:item": [0.657227, 0.469727, 0.686523, 0.499023], "pipe:fluid": [0.688477, 0.469727, 0.717773, 0.499023], "pipe:power": [0.719727, 0.469727, 0.749023, 0.499023] }
  };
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
    /** 自检图集最后一个槽位（pipe:power）是否不透明，防止旧版缓存图集导致管道透明/箱子错位 */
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
#app .topbar .gt3d-actions { display: flex; align-items: center; gap: inherit; }
#app .topbar .gt3d-actions button {
  padding: 6px 11px; min-height: 34px; font: 700 14px/1.2 monospace; letter-spacing: .06em;
}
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
.gt3d-chk-toggle {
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
.gt3d-port-list { display: flex; flex-wrap: wrap; gap: 6px; }
.gt3d-port-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid #2c3846;
  background: #10161d;
  color: #b7c4d4;
  cursor: pointer;
}
.gt3d-port-chip:hover { border-color: #e0a13c; color: #fff; }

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
html[data-ui-theme="ae"] .gt3d-port-chip { border-radius: 0; background: #a7adc2; color: #20263a; border-color: #6c7288; }
html[data-ui-theme="ae"] .gt3d-port-chip:hover { border-color: #087f96; color: #054d5f; }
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
html[data-ui-theme="endfield"] .gt3d-port-chip { border-radius: 0; background: #f0f0ec; color: #161616; border-color: #a8a8a0; }
html[data-ui-theme="endfield"] .gt3d-port-chip:hover { background: #161616; color: #fffa00; border-color: #161616; }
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

/* ═══════════════════════════════════════════════════════════
   全局 AE2 风格手工合成 Checklist 悬浮窗（2D / 3D 全程可用）
   ═══════════════════════════════════════════════════════════ */
.gt3d-chk {
  position: fixed;
  right: 18px;
  top: 56px;
  width: 520px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 90px);
  z-index: 100005;
  display: none;
  flex-direction: column;
  background: rgba(15, 20, 27, 0.97);
  color: #dbe3ef;
  border: 1px solid #3c4d62;
  border-radius: 8px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  font: 12.5px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  overflow: hidden;
}
.gt3d-chk.open { display: flex; }
.gt3d-chk.mini { width: 340px; max-height: 480px; }
.gt3d-chk.mini .gt3d-chk-add { display: none; }
.gt3d-chk.mini .gt3d-chk-hide-mini { display: none !important; }
.gt3d-chk * { box-sizing: border-box; }
/* 屏蔽 GTIdle 全局 button/input/select { min-height: 43px; padding: 8px 13px } 对紧凑悬浮窗的撑高污染 */
.gt3d-chk button, .gt3d-chk input, .gt3d-chk select {
  min-height: 0 !important;
  line-height: 1.2;
  margin: 0;
}
.gt3d-chk .gt3d-btn { padding: 3px 7px; font-size: 11px; white-space: nowrap; flex: none; }
.gt3d-chk .gt3d-search, .gt3d-chk .gt3d-num-input { padding: 4px 7px; font-size: 12px; height: 26px; }
.gt3d-chk input[type="checkbox"] { width: 14px; height: 14px; padding: 0; flex: none; cursor: pointer; }
.gt3d-chk-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  background: linear-gradient(180deg, #1b232e, #131922);
  border-bottom: 1px solid #2a3545;
  cursor: move;
  user-select: none;
}
.gt3d-chk-head strong { font-size: 12.5px; color: #f2f6fc; white-space: nowrap; flex: none; }
.gt3d-chk-sel {
  min-width: 0;
  max-width: 130px;
  height: 24px;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #354457;
  border-radius: 4px;
  padding: 1px 4px;
  font: 11.5px system-ui, "Microsoft YaHei", sans-serif;
}
.gt3d-chk-add {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: #10151d;
  border-bottom: 1px solid #222c38;
}
.gt3d-chk-search-box { position: relative; flex: 1; min-width: 0; }
.gt3d-chk-search-box .gt3d-search { width: 100%; }
.gt3d-chk-drop {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 4px);
  z-index: 20;
  display: none;
  flex-direction: column;
  max-height: 250px;
  overflow-y: auto;
  background: #121821;
  border: 1px solid #44576d;
  border-radius: 6px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.72);
  padding: 4px;
}
.gt3d-chk-drop.open { display: flex; }
.gt3d-chk-drop-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #e2eaf6;
  text-align: left;
  cursor: pointer;
  font: inherit;
}
.gt3d-chk-drop-row:hover { background: #1e2a38; }
.gt3d-chk-drop-row img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-drop-row .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-drop-row .sub { font: 11px ui-monospace, Consolas, monospace; color: #8c9bb0; }
.gt3d-chk-body {
  padding: 7px 8px 9px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gt3d-chk-empty { padding: 18px 10px; text-align: center; color: #9eb0c6; }
.gt3d-chk-sec { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-sec-h {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 650;
  color: #9bb0c9;
  padding-bottom: 2px;
  border-bottom: 1px solid #222c39;
}
.gt3d-chk-stat b { color: #f5b951; }
.gt3d-chk-targets { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-target {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #141b25;
  border: 1px solid #283444;
}
.gt3d-chk-target.done { border-color: #2f7d57; background: rgba(47, 125, 87, 0.16); }
.gt3d-chk-target img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-target .nm { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-target .own { font: 11px ui-monospace, Consolas, monospace; color: #8ea1b8; white-space: nowrap; }
.gt3d-chk-mat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}
.gt3d-chk-mat-grid.compact { grid-template-columns: 1fr; }
.gt3d-chk-mat {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #121821;
  border: 1px solid #263140;
}
.gt3d-chk-mat.miss { border-color: rgba(235, 96, 86, 0.72); background: rgba(235, 96, 86, 0.1); }
.gt3d-chk-mat.ok { border-color: rgba(79, 201, 138, 0.48); background: rgba(79, 201, 138, 0.08); }
.gt3d-chk-mat-top { display: flex; align-items: center; gap: 5px; cursor: pointer; flex: 1; min-width: 0; }
.gt3d-chk-mat-top img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-chk-mat-info { flex: 1; min-width: 0; }
.gt3d-chk-mat-info .nm { font-size: 11.5px; line-height: 1.2; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-mat-info .qty { font: 10.5px/1.2 ui-monospace, Consolas, monospace; color: #95a7be; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-chk-mat-info .miss-txt { color: #ff8078; }
.gt3d-chk-mat-info .ok-txt { color: #67e09c; }
.gt3d-chk-mat-acts { display: flex; align-items: center; gap: 3px; flex: none; }
.gt3d-mini-btn {
  font: 10.5px/1.15 system-ui, "Microsoft YaHei", sans-serif;
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid #354558;
  background: #18212d;
  color: #cfe0f2;
  cursor: pointer;
  white-space: nowrap;
}
.gt3d-mini-btn:hover { border-color: #e0a13c; color: #fff; }
.gt3d-mini-btn.primary { border-color: #4fc98a; background: #163327; color: #b7f7d4; font-weight: 600; }
.gt3d-mini-btn.primary:hover { background: #1f4837; }
.gt3d-chk-steps { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-step {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 7px;
  border-radius: 5px;
  background: #121821;
  border: 1px solid #263140;
  border-left: 3px solid #52647c;
}
.gt3d-chk-step.st-ready { border-left-color: #4fc98a; background: rgba(79, 201, 138, 0.09); }
.gt3d-chk-step.st-machine { border-left-color: #5ea8f0; }
.gt3d-chk-step.st-blocked { border-left-color: #e0a13c; }
.gt3d-chk-step.st-done { border-left-color: #3d6b52; opacity: 0.62; }
.gt3d-chk-step.st-done .nm { text-decoration: line-through; }
.gt3d-chk-step-main { display: flex; align-items: center; gap: 6px; }
.gt3d-chk-step-main img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-step-info { flex: 1; min-width: 0; }
.gt3d-chk-step-info .top { display: flex; align-items: center; gap: 6px; }
.gt3d-chk-step-info .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: #eef4fc; }
.gt3d-chk-step-info .sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 10.5px; color: #8c9eb4; margin-top: 1px; }
.gt3d-step-st { font: 600 10px/1.1 system-ui, sans-serif; padding: 1.5px 5px; border-radius: 999px; white-space: nowrap; }
.gt3d-step-st.ready { background: rgba(79,201,138,0.2); color: #7ef0b1; border: 1px solid #4fc98a; }
.gt3d-step-st.mach { background: rgba(94,168,240,0.18); color: #90c9ff; border: 1px solid #5ea8f0; }
.gt3d-step-st.wait { background: rgba(224,161,60,0.16); color: #f6c970; border: 1px solid #e0a13c; }
.gt3d-step-st.done { background: rgba(79,201,138,0.14); color: #7ee2a8; }
.gt3d-chk-step-acts { display: flex; flex-wrap: wrap; gap: 3px; padding-left: 20px; }
.gt3d-chk-feed { display: flex; flex-wrap: wrap; gap: 3px; padding: 4px 5px 1px 20px; border-top: 1px dashed #243040; }
.gt3d-chk-feed-pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px;
  border: 1px solid #303f52; background: #0e141c; color: #d6e2f0; font-size: 11px; cursor: pointer;
}
.gt3d-chk-feed-pill.ok { border-color: rgba(79,201,138,0.55); }
.gt3d-chk-feed-pill.miss { border-color: rgba(235,96,86,0.7); color: #ffb3ad; }
.gt3d-chk-feed-pill img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-byp { display: flex; flex-wrap: wrap; gap: 5px; }
.gt3d-chk-byp-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px; background: #141c26; border: 1px solid #2b3849; font-size: 11px; }
.gt3d-chk-byp-pill img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-mini-bar { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #a7b8ce; }
.gt3d-chk-picker {
  position: absolute; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center;
  background: rgba(6, 9, 14, 0.72); padding: 14px;
}
.gt3d-chk-picker.open { display: flex; }
.gt3d-chk-pick-box {
  width: 100%; max-height: 100%; display: flex; flex-direction: column;
  background: #141b24; border: 1px solid #44576d; border-radius: 7px; overflow: hidden;
}
.gt3d-chk-pick-head { display: flex; align-items: center; gap: 7px; padding: 8px 10px; background: #1a2330; border-bottom: 1px solid #2a3646; }
.gt3d-chk-pick-head img { width: 20px; height: 20px; image-rendering: pixelated; }
.gt3d-chk-pick-list { padding: 8px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.gt3d-chk-pick-row {
  display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; text-align: left;
  border-radius: 5px; border: 1px solid #2c394a; background: #10161e; color: #e2eaf6; cursor: pointer;
}
.gt3d-chk-pick-row:hover { border-color: #e0a13c; background: #182230; }
.gt3d-chk-pick-row.active { border-color: #4fc98a; background: rgba(79,201,138,0.14); }
.gt3d-chk-pick-row .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 11.5px; }
.gt3d-chk-pick-row .sub { font-size: 11px; color: #8c9eb4; }
.gt3d-chk-pick-row .flow { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.gt3d-chk-pick-row .p-chip { display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px; border-radius: 3px; background: #18222e; font: 10.5px ui-monospace, Consolas, monospace; }
.gt3d-chk-pick-row .p-chip img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-pick-row .meta > img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-mfluid-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 3px;
  background: #172230;
  border: 1px solid #304258;
  font: 11px/1.25 ui-monospace, Consolas, monospace;
  color: #cfe0f2;
}
.gt3d-mfluid-pill img { width: 14px; height: 14px; image-rendering: pixelated; }
.gt3d-mfluid-pill.hit { background: rgba(79, 201, 138, 0.2); border-color: #4fc98a; color: #b8fbd4; font-weight: 600; }
.gt3d-mach-tag {
  display: inline-block;
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(94, 168, 240, 0.18);
  border: 1px solid rgba(94, 168, 240, 0.48);
  color: #8cc8ff;
  font-size: 9.5px;
  vertical-align: middle;
}
.gt3d-mach-fluids {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: #93d6c8;
  opacity: 0.92;
}
.gt3d-add-chk-btn {
  margin-left: 6px;
  padding: 2px 7px;
  font: 600 11px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  border-radius: 4px;
  border: 1px solid #4fc98a;
  background: rgba(22, 54, 40, 0.88);
  color: #bdf7d7;
  cursor: pointer;
  white-space: nowrap;
}
.gt3d-add-chk-btn:hover { filter: brightness(1.15); }
html[data-ui-theme="ae"] .gt3d-chk { border-radius: 0; background: #c6c8d3; color: #252c40; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 14px 32px rgba(0,0,0,0.45); }
html[data-ui-theme="ae"] .gt3d-chk-head { background: #aeb3c6; border-bottom-color: #777c94; }
html[data-ui-theme="ae"] .gt3d-chk-head strong { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-chk-add { background: #b9bece; border-bottom-color: #8489a0; }
html[data-ui-theme="ae"] .gt3d-chk-sel { border-radius: 0; background: #9299b0; color: #1b2236; border-color: #62697f; }
html[data-ui-theme="ae"] .gt3d-chk-target, html[data-ui-theme="ae"] .gt3d-chk-mat, html[data-ui-theme="ae"] .gt3d-chk-step, html[data-ui-theme="ae"] .gt3d-chk-pick-row { border-radius: 0; background: #b7bdce; border-color: #7d839b; color: #1e2538; }
html[data-ui-theme="ae"] .gt3d-chk-step-info .nm { color: #171e30; }
html[data-ui-theme="ae"] .gt3d-chk-step-info .sub, html[data-ui-theme="ae"] .gt3d-chk-mat-info .qty, html[data-ui-theme="ae"] .gt3d-chk-sec-h { color: #434b63; }
html[data-ui-theme="ae"] .gt3d-chk-mat.miss { background: #d6b6bd; border-color: #a63d4a; }
html[data-ui-theme="ae"] .gt3d-chk-mat-info .miss-txt { color: #8c1926; }
html[data-ui-theme="ae"] .gt3d-chk-mat.ok { background: #b5cfc4; border-color: #217a56; }
html[data-ui-theme="ae"] .gt3d-chk-mat-info .ok-txt { color: #0e5c3d; }
html[data-ui-theme="ae"] .gt3d-mini-btn { border-radius: 0; background: #9fa5bc; color: #1d2438; border-color: #61677e; }
html[data-ui-theme="ae"] .gt3d-mini-btn.primary { background: #a8c7d1; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-chk-drop, html[data-ui-theme="ae"] .gt3d-chk-pick-box { border-radius: 0; background: #c6c8d3; border-color: #63677c; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row { color: #1c2235; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row:hover { background: #aeb6cc; }
html[data-ui-theme="ae"] .gt3d-add-chk-btn { border-radius: 0; background: #bbcbd6; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-bag-trash { border-radius: 0; border-color: #9e4b56; background: #ccb3b8; color: #611520; }
html[data-ui-theme="ae"] .gt3d-bag-trash.drop-over { border-color: #b3261e; background: #d98d96; color: #36070d; }
html[data-ui-theme="ae"] .gt3d-confirm-box { border-radius: 0; background: #c6c8d3; color: #1f263a; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 16px 36px rgba(0,0,0,0.48); }
html[data-ui-theme="ae"] .gt3d-confirm-box h3 { color: #161d30; }
html[data-ui-theme="ae"] .gt3d-confirm-box p { color: #3a4259; }
html[data-ui-theme="endfield"] .gt3d-chk { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.24); }
html[data-ui-theme="endfield"] .gt3d-chk-head { background: #161616; color: #ededed; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-sel { border-radius: 0; background: #242424; color: #fff; border-color: #4f4f4b; }
html[data-ui-theme="endfield"] .gt3d-chk-add { background: #f2f2ee; border-bottom-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-chk-target, html[data-ui-theme="endfield"] .gt3d-chk-mat, html[data-ui-theme="endfield"] .gt3d-chk-step, html[data-ui-theme="endfield"] .gt3d-chk-pick-row { border-radius: 0; background: #f4f4f0; border-color: #c8c8c2; color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-step-info .nm { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-step-info .sub, html[data-ui-theme="endfield"] .gt3d-chk-mat-info .qty, html[data-ui-theme="endfield"] .gt3d-chk-sec-h { color: #555550; }
html[data-ui-theme="endfield"] .gt3d-chk-mat.miss { background: #fff0ef; border-color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk-mat-info .miss-txt { color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk-mat.ok { background: #eef9f2; border-color: #1c7c48; }
html[data-ui-theme="endfield"] .gt3d-chk-mat-info .ok-txt { color: #1c7c48; }
html[data-ui-theme="endfield"] .gt3d-mini-btn { border-radius: 0; background: #ecece6; color: #161616; border-color: #9e9e96; }
html[data-ui-theme="endfield"] .gt3d-mini-btn.primary { background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop, html[data-ui-theme="endfield"] .gt3d-chk-pick-box { border-radius: 0; background: #ffffff; border: 2px solid #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-head { background: #161616; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row:hover { background: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-add-chk-btn { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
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
  /* 移动端随身背包、诊断面板、合成清单同步全屏，顶栏关闭按钮永远固定可见不超屏 */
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
  .gt3d-diag, .gt3d-chk, .gt3d-build {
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
}

/* 配方图鉴与计划共用窗口，复用宿主主题的文字色。 */
.gt3d-chk { --ca-accent: #83dcc5; --ca-ink: #0f2429; --ca-low: #ffab92; --ca-edge: color-mix(in srgb,currentColor 18%,transparent); --ca-well: color-mix(in srgb,currentColor 5%,transparent); }
html:is([data-ui-theme="ae"],[data-ui-theme="endfield"]) .gt3d-chk { --ca-accent: #146557; --ca-ink: white; --ca-low: #a43519; }
.gt3d-chk[data-view="atlas"] { width: 960px; height: 670px; }
.ca-progress { padding: 10px; background: var(--ca-well); border-radius: 5px; }
.ca-progress progress { display: block; width: 100%; height: 6px; margin-top: 7px; accent-color: var(--ca-accent); }
.gt3d-chk .ca-link { color: inherit; text-align: left; background: none; border: none; padding: 4px 0; font-size: 13px; }
.gt3d-chk :is(.ca-link,.gt3d-chk-mat-top):hover { color: var(--ca-accent); text-decoration: underline; }
.gt3d-chk:not(.mini) .gt3d-chk-body { padding: 12px; gap: 14px; }
.gt3d-chk:not(.mini) .gt3d-chk-sec-h { font-size: 13px; }
.gt3d-chk:not(.mini) :is(.gt3d-chk-mat,.gt3d-chk-target,.gt3d-chk-step) { padding: 8px; }
.gt3d-chk:not(.mini) .gt3d-mini-btn { font-size: 12px; padding: 5px 7px; }
.gt3d-chk .ca-row button[data-bookmark-recipe] { font-size: 18px; line-height: 1; padding: 5px; }
.gt3d-chk .ca-row button[data-bookmark-recipe][aria-pressed=true] { color: #f9bd42; background: #42331b; border-color: #ba8531; }
.gt3d-chk[data-view="atlas"] :is(.gt3d-plan-bar,.gt3d-chk-add,.gt3d-chk-body), .gt3d-chk[data-view="plan"] .gt3d-atlas { display: none; }
.gt3d-chk-head { flex: none; gap: 7px; padding: 9px 10px; }
.gt3d-chk-head .gt3d-btn { font-size: 12px; padding: 6px 10px; }
.gt3d-chk-head strong { margin-right: 6px; font-size: 14px; }
.gt3d-feedback { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-plan-bar { display: flex; padding: 8px; gap: 6px; align-items: center; }
.gt3d-chk-body { min-height: 0; overscroll-behavior: contain; }
.gt3d-chk-body > * { flex: none; }
.gt3d-atlas { display: grid; grid-template-columns: 35% minmax(0,1fr); flex: 1; min-height: 0; font-variant-numeric: tabular-nums; }
.ca-index, .ca-detail { min-width: 0; min-height: 0; padding: 12px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.ca-index { display: flex; flex-direction: column; gap: 9px; border-right: 1px solid var(--ca-edge); }
.ca-detail { padding: 14px 18px; background: var(--ca-well); }
.ca-row { display: flex; align-items: center; gap: 6px; }
.gt3d-atlas :is(input,select,button) { min-width: 0; padding: 6px 9px; font: inherit; color: inherit; background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; box-shadow: none; height: auto; }
.gt3d-atlas button { cursor: pointer; line-height: 1.25; }
.gt3d-atlas button:is(:hover,:focus-visible):enabled { border-color: var(--ca-accent); }
.gt3d-atlas button[aria-pressed=true] { border-color: var(--ca-accent); color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 12%,transparent); }
.gt3d-atlas button.ca-primary { background: var(--ca-accent); color: var(--ca-ink); font-weight: 700; min-width: 110px; }
.gt3d-atlas button.ca-primary:hover:enabled { filter: brightness(1.12); }
.gt3d-atlas button:disabled { opacity: .46; cursor: default; }
.gt3d-atlas img { object-fit: contain; width: 28px; height: 28px; flex: none; image-rendering: pixelated; }
.ca-index input, .ca-filters button, .ca-row > b { flex: 1; }
.ca-index select { max-width: 40%; }
.ca-index option { background: Canvas; color: CanvasText; }
.ca-pages { font-size: 12px; margin-bottom: 9px; }
.ca-pages > span { margin-right: auto; opacity: .8; }
.ca-pages button { padding: 4px 9px; }
.ca-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 5px; }
.ca-grid button { position: relative; padding: 6px 2px; font-size: 11px; text-align: center; }
.ca-grid button > span:last-of-type { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 4px; }
.ca-grid small { position: absolute; right: 3px; top: 2px; font-size: 10px; padding: 1px 3px; color: white; background: #101821de; border-radius: 3px; }
.ca-list { min-height: 0; overflow-y: auto; flex: 1; scrollbar-width: thin; }
.ca-tip, .ca-empty { text-align: center; font-size: 12px; opacity: .8; }
.ca-empty { padding: 32px 4px; line-height: 2.4; }
.ca-heading { margin-bottom: 12px; }
.ca-heading b { display: flex; align-items: center; gap: 8px; font-size: 16px; }
.ca-card { padding: 10px 14px 14px; margin-top: 12px; border: 1px solid var(--ca-edge); border-radius: 6px; background: var(--ca-well); display: grid; gap: 10px; grid-template-columns: minmax(0,1fr); }
.ca-flow { display: grid; grid-template-columns: minmax(0, 1.75fr) 22px minmax(0, 1fr); gap: 8px; align-items: center; }
.ca-flow strong { color: var(--ca-accent); font-size: 19px; }
.ca-flow > div { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,128px),1fr)); gap: 5px; }
.gt3d-atlas .ca-slot { display: flex; gap: 6px; align-items: center; text-align: left; overflow-wrap: anywhere; padding: 7px; }
.ca-slot small { display: block; font-size: 11px; margin-top: 3px; font-weight: 600; }
.ca-flow > div:last-child small, .ca-controls > span { color: var(--ca-accent); }
.gt3d-chk .ca-lack { color: var(--ca-low); }
.ca-controls, .ca-actions { flex-wrap: wrap; }
.ca-controls input { width: 66px; }
.ca-controls > span { margin-left: auto; font-size: 12px; }
.ca-actions { border-top: 1px solid var(--ca-edge); padding-top: 10px; justify-content: flex-end; }
.ca-actions button:first-child { margin-right: auto; }
@media (max-width: 820px) {
  .gt3d-chk.open { z-index: 100005 !important; }
  .gt3d-chk-head { padding: 8px; gap: 4px; }
  .gt3d-chk-head .gt3d-btn { padding: 7px; }
  .gt3d-plan-bar { flex-wrap: wrap; }
  .gt3d-atlas { grid-template-columns: 40% minmax(0,1fr); }
  .ca-index, .ca-detail, .ca-card { padding: 8px; }
  .ca-filters button { padding-inline: 2px; }
  .ca-grid { grid-template-columns: repeat(4,minmax(0,1fr)); }
  .ca-tip { display: none; }
}
@media (max-width: 650px) {
  .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); }
  .ca-index { border-right: none; border-bottom: 1px solid var(--ca-edge); gap: 6px; max-height: 39dvh; }
  .ca-index .ca-list { flex: auto; }
  .ca-list .ca-pages { position: absolute; right: 10px; margin-top: -35px; }
  .ca-list .ca-pages span { display: none; }
  .ca-filters { margin-right: 115px; gap: 3px; }
  .ca-filters button { font-size: 11px; flex: auto; }
  .ca-grid { grid-template-columns: repeat(5,minmax(0,1fr)); max-height: 128px; }
  .ca-controls > span { flex-basis: 100%; }
  .ca-flow { grid-template-columns: minmax(0,1.3fr) 18px minmax(0,1fr); gap: 4px; }
  .ca-heading b { font-size: 14px; }
  .gt3d-chk-mat-grid { grid-template-columns: 1fr; }
  .gt3d-chk-target { flex-wrap: wrap; }
  .gt3d-chk-target .nm { min-width: 65px; }
  .gt3d-chk-head:has(.gt3d-feedback:not(:empty)) { flex-wrap: wrap; }
  .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
  #gt3d-chk-mini { margin-left: auto; }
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
      this.checklist = new CraftingChecklistUI(bridge, {
        is3DOpen: () => this.open,
        dim: () => this.currentDim,
        visiting: () => !!this.getMpAdapter()?.getVisitingBanner?.(),
        highlightItemIn3D: (itemId) => {
          const name = this.itemLabel(itemId);
          this.bridge.ui.inventoryQuery = name;
          this.lastItemQuery = name;
          this.bagSearchEl.value = name;
          if (this.open) {
            this.applySyncedSearches(true);
            this.toast(`已在 3D 地图高亮含「${name}」的箱子/机器`, "ok");
          } else {
            this.bridge.render();
            this.bridge.notify?.(`已将库存搜索同步为「${name}」`);
          }
        },
        flyToNodeIn3D: (nodeId) => {
          this.flyToNode(nodeId);
        },
        onStateMutated: () => {
          if (this.open) {
            this.syncLiveState();
            this.refreshBagPanel(true);
          }
        },
        notify: (msg, kind = "info") => {
          if (this.open) this.toast(msg, kind);
          else this.bridge.notify?.(msg);
        }
      });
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
    checklist;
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
    guide;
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
    chkTopBtnEl;
    themeBtnEl;
    currentTheme = "classic";
    bagSearchEl;
    bagSearchBadgeEl;
    machineSearchEl;
    machineSearchBadgeEl;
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
      const chkFab = document.createElement("button");
      chkFab.className = "gt3d-fab";
      chkFab.id = "gt3d-chk-fab";
      chkFab.type = "button";
      chkFab.title = "打开/关闭合成面板（2D / 3D 全程可用，快捷键 Shift+C）";
      chkFab.textContent = "合成";
      const fab = document.createElement("button");
      fab.className = "gt3d-fab";
      fab.id = "gt3d-fab";
      fab.type = "button";
      fab.title = "打开 3D 工厂视图（F9）";
      fab.setAttribute("aria-keyshortcuts", "F9");
      chkFab.setAttribute("aria-keyshortcuts", "Shift+C");
      fab.innerHTML = "<b>3D</b> 工厂视图 <kbd>F9</kbd>";
      this.fabEl = fab;
      window.addEventListener("click", (e) => {
        const t = e.target;
        if (t?.closest("#gt3d-chk-fab")) {
          e.stopImmediatePropagation();
          e.preventDefault();
          this.checklist.toggle();
        } else if (t?.closest("#gt3d-fab")) {
          e.stopImmediatePropagation();
          e.preventDefault();
          void this.toggle();
        }
      }, { capture: true });
      this.dockEl = dock;
      if (this.getMpAdapter()?.onWidgetReady) {
        dock.append(chkFab, fab);
        document.body.appendChild(dock);
      } else {
        const app = document.getElementById("app");
        const placeDock = () => {
          const gtos = app?.querySelector(".topbar .gtos-launch");
          for (const btn of [fab, chkFab]) btn.classList.toggle("gt3d-fab", !gtos);
          if (gtos) {
            dock.className = "gt3d-actions";
            gtos.before(dock);
          } else {
            dock.className = "gt3d-dock";
            document.body.appendChild(dock);
          }
        };
        fab.textContent = "3D 视图";
        dock.append(fab, chkFab);
        placeDock();
        if (app) new MutationObserver(placeDock).observe(app, { childList: true });
      }
      const shell = document.createElement("div");
      shell.className = "gt3d-shell";
      shell.id = "gt3d-shell";
      shell.innerHTML = `
      <header class="gt3d-top">
        <div class="gt3d-brand">GT<span>IDLE</span> 3D</div>
        <button type="button" class="gt3d-ver-btn" id="gt3d-btn-ver" title="查看更新日志（Changelog）">v${PLUGIN_VERSION}</button>
        <div class="gt3d-stat" id="gt3d-stat-power"><b>加载中…</b><span></span></div>
        <div class="gt3d-top-search" id="gt3d-top-search">
          <input type="search" class="gt3d-search" id="gt3d-machine-search" placeholder="搜机器 / 命名 / ID（与2D同步）" />
          <span class="gt3d-search-badge" id="gt3d-machine-search-cnt"></span>
          <div class="gt3d-search-drop" id="gt3d-search-drop"></div>
        </div>
        <div class="gt3d-spacer"></div>
        <button type="button" class="gt3d-btn" id="gt3d-btn-build" title="摆放设备或建造多方块">建造 <kbd>G</kbd></button>
        <button type="button" class="gt3d-btn" id="gt3d-btn-guide" title="机器全家福与多方块结构图鉴">机器图鉴</button>
        <button class="gt3d-btn" id="gt3d-btn-chk" title="打开/关闭合成面板（快捷键 Shift+C）">合成</button>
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
              <input type="search" class="gt3d-search" id="gt3d-bag-search" placeholder="搜物品名 / 拼音（与 2D 库存搜索同步，同时高亮 3D 箱子）" />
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
      this.chkTopBtnEl = shell.querySelector("#gt3d-btn-chk");
      this.themeBtnEl = shell.querySelector("#gt3d-btn-theme");
      this.bagSearchEl = shell.querySelector("#gt3d-bag-search");
      this.bagSearchBadgeEl = shell.querySelector("#gt3d-bag-search-cnt");
      this.machineSearchEl = shell.querySelector("#gt3d-machine-search");
      this.machineSearchBadgeEl = shell.querySelector("#gt3d-machine-search-cnt");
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
      this.guide = new StructureGuide(this.bridge, shell, (id) => {
        const row = this.bridge.STRUCTURES?.find((s) => s.id === id);
        if (row?.out && this.bridge.ITEMS[row.out]?.rcTank) this.workshop.openTankPicker(id);
        else this.previewStructure(id);
      }, {
        graphics: () => this.renderer && this.hybridAtlas ? { renderer: this.renderer, atlas: this.hybridAtlas } : void 0,
        recipe: (id) => {
          this.guide.close();
          this.checklist.toggle(true);
          this.checklist.lookup(id, false);
        }
      });
      shell.querySelector("#gt3d-btn-guide").addEventListener("click", () => {
        this.workshop.close();
        this.clearHologram();
        this.guide.toggle();
      });
    }
    bindEvents() {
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
      this.chkTopBtnEl.addEventListener("click", () => this.checklist.toggle());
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
      this.bagSearchEl.addEventListener("input", () => {
        const q = this.bagSearchEl.value;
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
      this.machineSearchEl.addEventListener("input", () => {
        const q = this.machineSearchEl.value;
        this.bridge.ui.factoryQuery = q;
        this.lastMachineQuery = q;
        this.applySyncedSearches(true);
        this.renderSearchDropdown(!!q.trim());
      });
      this.machineSearchEl.addEventListener("focus", () => {
        if (this.machineSearchEl.value.trim()) this.renderSearchDropdown(true);
      });
      this.rootEl.addEventListener("pointerdown", (e) => {
        if (!e.target?.closest("#gt3d-top-search")) {
          this.searchDropEl.classList.remove("open");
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
        if (!this.checklist.open || !this.pointerPos || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        const key = e.key.toLowerCase();
        if (key !== "r" && key !== "u") return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLElement && e.target.isContentEditable) return;
        const { x, y } = this.pointerPos;
        const item = document.elementFromPoint(x, y)?.closest("#gt3d-checklist [data-gt3d-item]");
        const id = item?.dataset.gt3dItem;
        if (!id) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.checklist.lookup(id, key === "u");
      }, { capture: true });
      window.addEventListener("keydown", (e) => {
        if (e.key === "F9") {
          e.preventDefault();
          void this.toggle();
          return;
        }
        if (this.guide.isOpen) {
          if (e.key === "Escape") {
            e.preventDefault();
            this.guide.close();
          }
          return;
        }
        if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === "C" || e.key === "c")) {
          if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement)) {
            e.preventDefault();
            this.checklist.toggle();
            return;
          }
        }
        if (!this.open && e.key === "Escape" && this.checklist.open) {
          this.checklist.toggle(false);
          return;
        }
        if (!this.open) return;
        if (this.hologram && e.key === "Escape") {
          e.preventDefault();
          this.clearHologram();
          return;
        }
        if (e.key === "Escape" && this.workshop.isOpen && !this.confirmOpen && !this.checklist.open) {
          e.preventDefault();
          this.workshop.close();
          return;
        }
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !this.confirmOpen && !this.checklist.open && !this.changelogOpen) {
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
          if (this.confirmOpen) {
            this.closeConfirmDialog();
          } else if (this.checklist.open) {
            this.checklist.toggle(false);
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
      this.guide.close();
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
        this.nodeMeters.set(m.id, computeNodeMeterData(nm, rawEntity, this.bridge, this.currentDim));
      }
    }
    resolveVisual(m) {
      if (!this.scene) return null;
      const nm = this.scene.meta.get(m.id);
      if (!nm) return null;
      const sp = nm.spec;
      const tileKey = sp.modelKey ?? (this.hybridAtlas ? this.hybridAtlas.tileKeyFor(nm.gtType, sp.tileKey) : sp.tileKey);
      const overlay = this.renderer?.overlay ?? "normal";
      const meterData = this.nodeMeters.get(m.id);
      const topMeter = resolveTopMeter(
        meterData,
        m.status,
        overlay,
        (fid) => this.fluidColors.colorOf(fid)
      );
      return {
        w: sp.w,
        d: sp.d,
        h: sp.h,
        tier: sp.tier,
        tileKey,
        gauges: sp.gauges,
        textureKey: sp.tileKey,
        multiblock: sp.multiblock,
        inspection: this.inspection?.id === m.id && this.selectedId === m.id ? this.inspection : void 0,
        coilKey: sp.coilKey,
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
    startLoop() {
      if (this.raf) return;
      const tick = (now) => {
        if (!this.open) {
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
            this.renderer.animFrame = Math.floor(now / 260) % 4;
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
      const groups2 = visiting ? [] : getLiveBoardGroups(this.bridge, effectiveDim);
      const previewMap = /* @__PURE__ */ new Map();
      const mp = this.renderer?.movePreview;
      if (mp) {
        if (mp.nodes?.length) {
          for (const n of mp.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
        } else {
          previewMap.set(mp.id, { x: mp.x, y: mp.y });
        }
      }
      this.groupBounds = computeGroupBounds3D(this.scene, groups2, previewMap.size ? previewMap : void 0);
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
      if (nm?.gtType === "bench") this.openBench(hit.id);
      else this.openNodeModal(hit.id);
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
    openBench(id) {
      const mp = this.getMpAdapter();
      const bench = this.bridge.Game.node(id);
      if (mp?.getVisitingBanner?.() || mp?.isRemoteNode(id) || !bench?.deployed || bench.type !== "bench" || bench.dim !== this.currentDim) {
        this.toast("仅可操作当前维度的己方设备", "err");
        return;
      }
      this.workshop.close();
      if (window.innerWidth <= 820) {
        this.setMobileSheetOpen(false);
        this.toggleBag(false);
      }
      this.checklist.openBench(id);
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
        this.bagEl.style.zIndex = String(++this.winZTop);
        this.refreshBagPanel(true);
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
    renderRecipeBarHtml(recipeId) {
      if (!recipeId) return "";
      const r = this.bridge.RECIPE_BY_ID?.[recipeId];
      if (!r) return `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${this.esc(recipeId)}</div>`;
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
      if (r.eut) pills.push(`${r.eut} EU/t`);
      if (r.seconds) pills.push(`${r.seconds}s`);
      if (r.circuit !== void 0) pills.push(`电路 ${r.circuit}`);
      if (r.heat) pills.push(`${r.heat}K`);
      return `<div class="gt3d-recipe-box">
      <div class="gt3d-recipe-meta">
        <span>当前配方</span>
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
          ${nm.gtType === "bench" ? '<button type="button" class="gt3d-btn active" data-role="bench">工作台合成</button>' : isDevice && (this.bridge.factoryRecipePicker || this.bridge.recipeDialog) ? '<button type="button" class="gt3d-btn" data-role="recipe">配方/下单</button>' : ""}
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

        ${filterablePorts.length && this.bridge.filterDialog ? `
          <div class="gt3d-sec" style="margin-top:0">
            <h4>端口过滤</h4>
            <div class="gt3d-port-list">${filterablePorts.slice(0, 12).map((p) => `
              <button type="button" class="gt3d-port-chip" data-pkey="${p.key}">${p.kind === "item" ? "物品" : p.fluid ? this.itemLabel(p.fluid) : "流体"} · ${p.direction === "in" ? "入" : "出"} (${p.key})</button>
            `).join("")}</div>
          </div>
        ` : ""}
      </div>
    `;
      const q = (role) => win.el.querySelector(`[data-role="${role}"]`);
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
      q("bench")?.addEventListener("click", () => this.openBench(id));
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
          this.openNativeDialog(() => this.bridge.filterDialog?.(id, btn.dataset.pkey));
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
        if (rawNode?.active && rawNode.active.total > 0) {
          progressPct = Math.max(0, Math.min(100, (1 - rawNode.active.remaining / rawNode.active.total) * 100));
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
        if (recEl) this.syncRecipe(recEl, nm.lastRecipe);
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
      const isTank2 = !isDevice && !!itemDef.volume;
      const tankCap = isTank2 && rawNode && this.bridge.Game.fluidStorageInfo ? this.bridge.Game.fluidStorageInfo(rawNode).capacity : itemDef.volume || 16e3;
      if (fSec && fEl) {
        const fluids = mFluidSlots.length ? mFluidSlots.map((s, slot) => ({ ...s, slot })) : isTank2 && !fluidRows.length ? [{ fluid: "", n: 0, capacity: tankCap }] : fluidRows.map(([fluid, n]) => ({ fluid, n, capacity: tankCap }));
        fSec.style.display = fluids.length ? "" : "none";
        syncFluids(fEl, this.bridge, id, fluids, false, isTank2);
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
        });
      });
      this.searchDropEl.querySelectorAll("[data-sdrop]").forEach((el) => {
        el.addEventListener("click", () => {
          this.flyToNode(el.dataset.sdrop);
          this.searchDropEl.classList.remove("open");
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
      const groups2 = [
        { title: "缺电 / 过载跳闸", cls: "err", ids: [] },
        { title: "输出满 / 流体槽满", cls: "warn", ids: [] },
        { title: "缺料 / 等待输入", cls: "warn", ids: [] },
        { title: "已暂停", cls: "paused", ids: [] }
      ];
      for (const m of sc.state.nodes) {
        const nm = sc.meta.get(m.id);
        if (nm?.entityKind !== "device") continue;
        if (m.status === "no-power") groups2[0].ids.push(m.id);
        else if (m.status === "output-full") groups2[1].ids.push(m.id);
        else if (m.status === "no-input") groups2[2].ids.push(m.id);
        else if (m.status === "off") groups2[3].ids.push(m.id);
      }
      const sig = "issues|" + groups2.map((g) => g.ids.map((id) => `${id}:${sc.meta.get(id)?.statusText}`).join(",")).join(";");
      if (!force && sig === this.lastDiagSig) return;
      this.lastDiagSig = sig;
      const nonEmpty = groups2.filter((g) => g.ids.length > 0);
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
    mountInspector(signature, markup) {
      for (const child of Array.from(this.inspectorEl.childNodes)) {
        if (!(child instanceof Element && child.classList.contains("gt3d-mob-sheet-bar"))) child.remove();
      }
      this.inspectorEl.insertAdjacentHTML("beforeend", markup);
      this.lastInspectorSig = signature;
    }
    updateInspectorReadings(status2, energy, recipe) {
      text(this.inspectorEl.querySelector("[data-reading=status]"), status2);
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
      const modes2 = [["full", "完整"], ["section", "剖视"], ["layer", "分层"], ["explode", "展开"]];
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
      for (const [mode, label] of modes2) {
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
          ${nm.gtType === "bench" ? '<button class="gt3d-btn active" id="gt3d-act-bench">工作台合成</button>' : ""}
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
        this.inspectorEl.querySelector("#gt3d-act-bench")?.addEventListener("click", () => this.openBench(m.id));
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
      const groups2 = getLiveBoardGroups(this.bridge, this.currentDim);
      const sig = "empty|" + groups2.map((g) => `${g.id}:${g.name}:${g.color}:${g.members.length}`).join(",");
      if (sig === this.lastInspectorSig) return;
      const listHtml = groups2.length ? `<div class="gt3d-sec">
          <h4>本维度产线编组（${groups2.length}）</h4>
          <div class="gt3d-list">${groups2.map((g) => `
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
      const groups2 = getLiveBoardGroups(this.bridge, this.currentDim);
      const exactGroup = findExactGroupForSelection(groups2, this.selectedIds);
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
      const touchedGroups = groups2.filter((g) => g.members.some((mid) => this.selectedIds.has(mid)));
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
          const status2 = nodes.find((n) => n.id === row.dataset.mnode)?.status;
          row.classList.toggle("warn", status2 === "no-power" || status2 === "output-full" || status2 === "no-input");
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
      ${!exactGroup && this.creatingGroup ? renderColorForm("gt3d-new-g", "新编组", GROUP_COLOR_PRESETS[groups2.length % GROUP_COLOR_PRESETS.length], "创建编组") : ""}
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
