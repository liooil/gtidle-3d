// ==UserScript==
// @name         放置格雷 GTIdle 3D 工厂视图 & 交互编辑器
// @namespace    https://github.com/liooil/gtidle-3d
// @version      0.2.1
// @description  为《放置格雷 GTIdle》提供实时 3D 等距工厂渲染、真 3D 体积立交布线、夹层透视、移动排布、双击详情弹窗与连线编辑（零内联图片，直接复用页面同源贴图）
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function() {
  "use strict";
  function probeGtIdleBridge() {
    if (window.__GTIDLE_3D_BRIDGE__?.Game?.state) {
      return window.__GTIDLE_3D_BRIDGE__;
    }
    try {
      const s = document.createElement("script");
      s.textContent = `(function(){
      try {
        if (typeof Game !== 'undefined' && Game && Game.state && typeof ITEMS !== 'undefined') {
          window.__GTIDLE_3D_BRIDGE__ = {
            Game: Game,
            ui: typeof ui !== 'undefined' ? ui : { dim: 'overworld' },
            ITEMS: ITEMS,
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
            itemImage: typeof itemImage === 'function' ? itemImage : undefined,
            assetURL: typeof assetURL === 'function' ? assetURL : (typeof nativeAssetURL === 'function' ? nativeAssetURL : undefined),
          };
        }
      } catch (e) {}
    })();`;
      (document.head || document.documentElement).appendChild(s);
      s.remove();
    } catch {
    }
    return window.__GTIDLE_3D_BRIDGE__?.Game?.state ? window.__GTIDLE_3D_BRIDGE__ : null;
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
  function liveTogglePause(bridge, deviceId) {
    const dev = bridge.Game.state.devices.find((d) => d.id === deviceId);
    if (!dev) return false;
    bridge.attempt(() => {
      dev.paused = !dev.paused;
    });
    return !!dev.paused;
  }
  const M = (m) => m;
  const MACHINES = [
    // ── 蒸汽时代（Bronze Tier） ─────────────────────────
    M({
      id: "miner",
      name: "燃煤采矿机",
      kind: "miner",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "coal",
      speed: 1,
      desc: "本作简化：GTNH 的采矿机是 LV 机械，这里前置为燃煤版（烧煤或焦炭）以支撑蒸汽开局"
    }),
    M({
      id: "water_pump",
      name: "水泵",
      kind: "pump",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "none",
      speed: 1,
      desc: "本作简化：GT 的 Pump 需要 EU，这里免费抽水 200 mB/t 以支撑蒸汽开局"
    }),
    M({
      id: "rubber_extractor",
      name: "橡胶提取机",
      kind: "rubber",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "none",
      speed: 1,
      desc: "本作自有：绑定橡胶林节点抽取黏性树脂（使用 GT Extractor 外观）"
    }),
    M({
      id: "stone_furnace",
      name: "熔炉",
      kind: "furnace",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "none",
      speed: 0.4,
      desc: "原版熔炉：GTNH 前期起手设备，慢但无需蒸汽或电力"
    }),
    M({
      id: "steam_boiler",
      name: "小型燃煤锅炉",
      kind: "boiler",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "none",
      speed: 1,
      desc: "GT Small Coal Boiler（青铜砖壳）：煤/焦炭 + 水 → 蒸汽 120 mB/t"
    }),
    M({
      id: "steam_furnace",
      name: "蒸汽熔炉",
      kind: "furnace",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "steam",
      speed: 1,
      desc: "GT Steam Furnace（青铜机壳）"
    }),
    M({
      id: "steam_macerator",
      name: "蒸汽研磨机",
      kind: "macerator",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "steam",
      speed: 1,
      desc: "GT Steam Macerator（青铜机壳）：矿石 → 双倍粉"
    }),
    M({
      id: "steam_compressor",
      name: "蒸汽压缩机",
      kind: "compressor",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "steam",
      speed: 1,
      desc: "GT Steam Compressor（青铜机壳）：压橡胶片、耐火砖"
    }),
    M({
      id: "steam_alloy_furnace",
      name: "蒸汽合金炉",
      kind: "alloy",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "steam",
      speed: 1,
      desc: "GT Steam Alloy Smelter（青铜机壳）：青铜、红合金"
    }),
    // ── 多方块 ──────────────────────────────────────────
    M({
      id: "coke_oven",
      name: "焦炉",
      kind: "coke",
      w: 3,
      d: 3,
      h: 3,
      tier: 1,
      power: "none",
      speed: 1,
      desc: "GT Coke Oven，3×3×3 多方块：煤炭 → 焦炭（双倍燃烧时长，砖高炉炼钢更快）"
    }),
    M({
      id: "brick_blast_furnace",
      name: "砖高炉",
      kind: "blast",
      w: 3,
      d: 3,
      h: 4,
      tier: 2,
      power: "none",
      speed: 1,
      desc: "GT Bricked Blast Furnace，3×3×4 多方块：铁锭 + 煤/焦炭 → 钢锭"
    }),
    // ── LV 时代（32V） ──────────────────────────────────
    M({
      id: "steam_turbine",
      name: "LV 蒸汽涡轮",
      kind: "turbine",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "none",
      speed: 1,
      desc: "GT Basic Steam Turbine（LV）：64 mB/t 蒸汽 → 32 EU/t（1A @ 32V）"
    }),
    M({
      id: "battery_buffer",
      name: "LV 电池缓冲",
      kind: "battery",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "none",
      speed: 1,
      desc: "GT Battery Buffer 4×LV：4000 EU 缓冲，最大充放 4A @ 32V"
    }),
    M({
      id: "chest",
      name: "储物箱",
      kind: "chest",
      w: 1,
      d: 1,
      h: 1,
      tier: 1,
      power: "none",
      speed: 1,
      desc: "原版木箱：每格 4000 容量，可作产线中枢与缓冲；手搓/建造自动汇总所有箱子库存"
    }),
    M({
      id: "lv_macerator",
      name: "LV 研磨机",
      kind: "macerator",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1.5,
      desc: "GT Basic Macerator（LV 机壳），速度 1.5×"
    }),
    M({
      id: "lv_alloy_furnace",
      name: "LV 合金炉",
      kind: "alloy",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1.5,
      desc: "GT Basic Alloy Smelter（LV 机壳），速度 1.5×"
    }),
    M({
      id: "lv_bender",
      name: "LV 卷板机",
      kind: "bender",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1,
      desc: "GT Basic Bending Machine：1 锭 → 1 板"
    }),
    M({
      id: "lv_wiremill",
      name: "LV 线材轧机",
      kind: "wiremill",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1,
      desc: "GT Basic Wiremill：1 锭 → 2 线"
    }),
    M({
      id: "lv_assembler",
      name: "LV 组装机",
      kind: "assembler",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1,
      desc: "GT Basic Assembling Machine：自动化电阻/真空管/电路板/基础电子电路"
    }),
    M({
      id: "lv_miner",
      name: "LV 采矿机",
      kind: "miner",
      w: 1,
      d: 1,
      h: 1,
      tier: 2,
      power: "eu",
      speed: 1,
      euIdle: 16,
      desc: "GT Basic Miner（LV）：16 EU/t，速度 2.5×"
    })
  ];
  const MACHINE_BY_ID = Object.fromEntries(MACHINES.map((m) => [m.id, m]));
  MACHINES.map((m) => m.id);
  const D = (id, name, kind, desc, extra) => ({ id, name, kind, desc, ...extra });
  const ITEMS = [
    // ── 天然原料 ──────────────────────────────────────────
    D("cobblestone", "圆石", "raw", "最基础的石料，平台与石炉的原料"),
    D("gravel", "沙砾", "raw", "粉碎后的石料"),
    D("sand", "沙子", "raw", "烧制玻璃"),
    D("clay", "黏土", "raw", "耐火砖与砖块的原料"),
    D("flint", "燧石", "raw", "研磨机的研磨介质"),
    D("stone", "石头", "raw", "圆石烧制"),
    D("glass", "玻璃", "raw", "真空管外壳"),
    D("brick", "砖", "raw", "黏土烧制"),
    D("brick_block", "砖块", "raw"),
    D("iron_ore", "铁矿石", "raw", "采矿机从铁矿脉抽取"),
    D("copper_ore", "铜矿石", "raw"),
    D("tin_ore", "锡矿石", "raw"),
    D("coal_ore", "煤炭", "raw", "燃料，也是碳粉来源"),
    D("coal_coke", "焦炭", "raw", "焦炉产物，比煤更耐烧"),
    D("redstone_ore", "红石矿", "raw", "红石粉的矿石形态"),
    D("resin", "黏性树脂", "raw", "橡胶采集器从橡胶矿脉抽取"),
    // 流体
    D("water", "水", "fluid", "水泵抽取", { fluid: true }),
    D("steam", "蒸汽", "fluid", "锅炉产出", { fluid: true }),
    // ── 粉 ────────────────────────────────────────────────
    D("iron_dust", "铁粉", "dust"),
    D("copper_dust", "铜粉", "dust"),
    D("tin_dust", "锡粉", "dust"),
    D("coal_dust", "煤粉", "dust"),
    D("redstone_dust", "红石粉", "dust"),
    D("bronze_dust", "青铜粉", "dust"),
    D("steel_dust", "钢粉", "dust"),
    // ── 锭 ────────────────────────────────────────────────
    D("iron_ingot", "铁锭", "ingot"),
    D("copper_ingot", "铜锭", "ingot"),
    D("tin_ingot", "锡锭", "ingot"),
    D("bronze_ingot", "青铜锭", "ingot", "蒸汽时代的骨架"),
    D("steel_ingot", "钢锭", "ingot", "只有砖高炉能炼"),
    D("red_alloy_ingot", "红合金锭", "ingot"),
    // ── 板 ────────────────────────────────────────────────
    D("iron_plate", "铁板", "plate"),
    D("copper_plate", "铜板", "plate"),
    D("tin_plate", "锡板", "plate"),
    D("bronze_plate", "青铜板", "plate"),
    D("steel_plate", "钢板", "plate"),
    D("red_alloy_plate", "红合金板", "plate"),
    // ── 线 / 棒 / 橡胶 ────────────────────────────────────
    D("copper_wire", "铜线", "wire"),
    D("tin_wire", "锡线", "wire"),
    D("red_alloy_wire", "红合金线", "wire"),
    D("iron_rod", "铁棒", "wire"),
    D("copper_rod", "铜棒", "wire"),
    D("insulated_copper_wire", "绝缘铜线", "wire", "电路的基础"),
    D("rubber_sheet", "橡胶片", "wire", "绝缘材料"),
    // ── 元件 ──────────────────────────────────────────────
    D("resistor", "电阻", "component"),
    D("capacitor", "电容", "component"),
    D("vacuum_tube", "真空管", "component"),
    D("circuit_board", "电路板", "component"),
    D("basic_circuit", "基础电子电路", "component", "LV 机器的核心元件"),
    D("motor", "电动机", "component"),
    D("iron_gear", "铁齿轮", "component"),
    D("bronze_gear", "青铜齿轮", "component"),
    D("steel_gear", "钢齿轮", "component"),
    // ── 机壳 / 耐火 ───────────────────────────────────────
    D("bronze_casing", "青铜机壳", "casing"),
    D("steel_casing", "钢机壳", "casing"),
    D("lv_casing", "LV 机壳", "casing", "钢 + 电路，LV 机器外壳"),
    D("firebrick", "耐火砖", "casing"),
    D("firebrick_block", "耐火砖块", "casing"),
    // ── 管道 / 电缆 ───────────────────────────────────────
    D("item_pipe", "物品管道", "cable"),
    D("steam_pipe", "蒸汽管道", "cable"),
    D("tin_cable_1x", "锡电缆·1x", "cable", "1A / 32V"),
    D("tin_cable_2x", "锡电缆·2x", "cable", "2A / 32V"),
    D("tin_cable_4x", "锡电缆·4x", "cable", "4A / 32V"),
    // ── 工具 ──────────────────────────────────────────────
    D("hammer", "锤子", "tool", "把锭敲成板"),
    D("wrench", "扳手", "tool", "拆装与调整"),
    D("mortar", "研钵", "tool", "手磨矿石"),
    D("file", "锉刀", "tool", "手工拉线"),
    D("bronze_prospector", "青铜地质锤", "tool", "持有即可勘探浅层矿脉（锡/红石/橡胶）"),
    D("steel_prospector", "钢制勘探锤", "tool", "持有即可勘探湿地林区（高产橡胶与黏土）"),
    D("lv_scanner", "LV 矿脉扫描仪", "tool", "持有即可勘探深层岩层（高储量矿脉）"),
    // ── 机器（可部署物） ──────────────────────────────────
    D("miner", "燃煤采矿机", "machine", "烧煤挖矿，绑定已探明矿脉"),
    D("lv_miner", "LV 采矿机", "machine", "吃电，更快"),
    D("water_pump", "水泵", "machine", "从水层抽水"),
    D("rubber_extractor", "橡胶提取机", "machine", "从橡胶矿脉抽树脂"),
    D("stone_furnace", "熔炉", "machine", "最原始的手烧炉"),
    D("steam_boiler", "小型燃煤锅炉", "machine", "煤 + 水 → 蒸汽"),
    D("steam_furnace", "蒸汽熔炉", "machine"),
    D("steam_macerator", "蒸汽研磨机", "machine"),
    D("steam_compressor", "蒸汽压缩机", "machine"),
    D("steam_alloy_furnace", "蒸汽合金炉", "machine"),
    D("steam_turbine", "LV 蒸汽涡轮", "machine", "蒸汽 → LV 电力"),
    D("battery_buffer", "LV 电池缓冲", "machine", "削峰填谷"),
    D("chest", "储物箱", "machine", "额外缓冲"),
    D("brick_blast_furnace", "砖高炉", "machine", "3×3×4 多方块，唯一钢源"),
    D("coke_oven", "焦炉", "machine", "3×3×3 多方块，煤 → 焦炭"),
    D("lv_bender", "LV 卷板机", "machine", "1 锭 → 1 板"),
    D("lv_wiremill", "LV 线材轧机", "machine", "1 锭 → 2 线"),
    D("lv_alloy_furnace", "LV 合金炉", "machine"),
    D("lv_assembler", "LV 组装机", "machine", "电路产线的最后一环"),
    D("lv_macerator", "LV 研磨机", "machine"),
    D("platform_tile", "平台板块", "special", "认领一个 16×16 区块")
  ];
  Object.fromEntries(ITEMS.map((i) => [i.id, i]));
  const VEIN_TYPES = [
    { id: "stone", name: "石料矿脉", item: "cobblestone", infinite: true, reserve: 0, weights: [6, 3, 2, 1], color: [0.55, 0.55, 0.58] },
    { id: "iron", name: "铁矿脉", item: "iron_ore", reserve: 6e3, weights: [5, 5, 4, 3], color: [0.8, 0.72, 0.66] },
    { id: "copper", name: "铜矿脉", item: "copper_ore", reserve: 6e3, weights: [5, 5, 4, 3], color: [0.85, 0.48, 0.28] },
    { id: "tin", name: "锡矿脉", item: "tin_ore", reserve: 4500, weights: [4, 4, 3, 3], color: [0.82, 0.84, 0.88] },
    { id: "coal", name: "煤矿脉", item: "coal_ore", reserve: 9e3, weights: [5, 4, 3, 2], color: [0.22, 0.22, 0.24] },
    { id: "redstone", name: "红石矿脉", item: "redstone_ore", reserve: 3e3, weights: [0, 2, 3, 4], color: [0.8, 0.15, 0.15] },
    { id: "rubber", name: "橡胶矿脉", item: "resin", reserve: 4e3, weights: [0, 2, 3, 3], color: [0.42, 0.3, 0.16] },
    { id: "clay", name: "黏土矿脉", item: "clay", reserve: 2500, weights: [3, 3, 2, 2], color: [0.62, 0.55, 0.6] },
    { id: "sand", name: "沙矿脉", item: "sand", reserve: 2500, weights: [3, 3, 2, 2], color: [0.86, 0.8, 0.6] }
  ];
  Object.fromEntries(VEIN_TYPES.map((v) => [v.id, v]));
  const SAVE_VERSION = 2;
  function newMachine(id, type, x, y, rot = 0) {
    return {
      id,
      type,
      x,
      y,
      rot,
      recipe: null,
      auto: true,
      progress: 0,
      inBuf: {},
      outBuf: {},
      vein: null,
      tripped: false,
      tripReason: null,
      status: "idle",
      burn: 0,
      counter: 0,
      throughput: 0
    };
  }
  function chunkKey(cx, cy) {
    return `${cx},${cy}`;
  }
  const CHUNK = 16;
  function chunkOf(v) {
    return Math.floor(v / CHUNK);
  }
  const S = (name, tileKey, tier, category, w = 1, d = 1, h = 1, extra) => ({ name, tileKey, tier, category, w, d, h, ...extra });
  const GTIDLE_SPECS = {
    // ── 石器 / 匠魂 / 基础（使用 MC 原版 & 非 GT 模组材质）──
    bench: S("工作台", "mc_bench", 0, "misc"),
    furnace: S("熔炉", "stone_furnace", 0, "machine"),
    stencilTable: S("模具加工台", "mc_tinker_table", 0, "misc"),
    partBuilder: S("部件制造台", "mc_tinker_table", 0, "misc"),
    toolStation: S("工具装配台", "mc_tinker_table", 0, "misc"),
    cauldron: S("炼药锅", "mc_cauldron", 0, "misc"),
    smeltery: S("匠魂冶炼炉", "mc_smeltery", 1, "multiblock", 3, 3, 3, { multiblock: true }),
    portal: S("下界传送门", "mc_nether_portal", 1, "misc", 2, 1, 3),
    gardenPortal: S("花园传送门", "mc_garden_portal", 2, "misc", 2, 1, 3),
    trashItem: S("物品垃圾桶", "mc_trash_item", 1, "container"),
    trashFluid: S("流体垃圾桶", "mc_trash_fluid", 1, "container"),
    trashGas: S("气体排放口", "mc_trash_fluid", 2, "container"),
    forestry_beehouse: S("蜂箱", "mc_beehouse", 1, "misc"),
    forestry_carpenter: S("木工机", "mc_tinker_table", 2, "machine"),
    // ── 蒸汽时代 ──
    boiler: S("小型燃煤锅炉", "steam_boiler", 1, "generator"),
    hpSolarBoiler: S("高压太阳能锅炉", "gt_hp_solar", 1, "generator"),
    smelter: S("蒸汽合金炉", "steam_alloy_furnace", 1, "machine"),
    macerator: S("蒸汽研磨机", "steam_macerator", 1, "machine"),
    compressor: S("蒸汽压缩机", "steam_compressor", 1, "machine"),
    extractor: S("蒸汽提取机", "rubber_extractor", 1, "machine"),
    collector: S("RC 集水器", "gt_rc_tank", 1, "multiblock", 3, 3, 3, { multiblock: true }),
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
    glassTank: S("玻璃储罐", "mc_glass_tank", 1, "container"),
    mod_IronTanks_goldTank_0: S("金质储罐", "mc_gold_tank", 2, "container"),
    rcTank_iron_3x4: S("RC 铁质蓄水器", "gt_rc_tank", 2, "multiblock", 3, 3, 4, { multiblock: true })
  };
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
  const DIM_LABELS = {
    overworld: "主世界",
    garden1: "花园 1",
    nether: "下界",
    end: "末地",
    moon: "月球"
  };
  function mapStatus(raw) {
    const s = (raw.status ?? "").trim();
    if ("paused" in raw && raw.paused) return "off";
    if ("active" in raw && raw.active) return "running";
    if (/运行|工作|发电|产汽|产出|采矿|冶炼|加工|抽水/.test(s)) return "running";
    if (/缺电|无电|电压|跳闸|过载/.test(s)) return "no-power";
    if (/等待|缺料|缺少|输入/.test(s)) return "no-input";
    if (/满|堵/.test(s)) return "output-full";
    if (/空转|待机|就绪/.test(s)) return "idle";
    return "idle";
  }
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
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({
      id,
      label: DIM_LABELS[id] ?? id,
      count,
      edges: edgeCounts.get(id) ?? 0
    }));
  }
  function resolveGridOverlap(nodes, margin = 1) {
    const occupied = /* @__PURE__ */ new Set();
    const softBlocked = /* @__PURE__ */ new Set();
    const order = [...nodes].sort((a, b) => {
      const areaA = a.meta.spec.w * a.meta.spec.d;
      const areaB = b.meta.spec.w * b.meta.spec.d;
      if (areaA !== areaB) return areaB - areaA;
      return a.id.localeCompare(b.id);
    });
    const fits = (x, y, w, d, respectMargin) => {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          const k = `${x + dx},${y + dy}`;
          if (occupied.has(k)) return false;
          if (respectMargin && softBlocked.has(k)) return false;
        }
      }
      return true;
    };
    const mark = (x, y, w, d) => {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) occupied.add(`${x + dx},${y + dy}`);
      }
      for (let dx = -margin; dx < w + margin; dx++) {
        for (let dy = -margin; dy < d + margin; dy++) softBlocked.add(`${x + dx},${y + dy}`);
      }
    };
    for (const n of order) {
      const { w, d } = n.meta.spec;
      const bx = Math.round(n.tx);
      const by = Math.round(n.ty);
      let placed = false;
      outer:
        for (const respectMargin of [true, false]) {
          for (let r = 0; r <= 48; r++) {
            for (let dx = -r; dx <= r; dx++) {
              for (let dy = -r; dy <= r; dy++) {
                if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
                const cx = bx + dx;
                const cy = by + dy;
                if (fits(cx, cy, w, d, respectMargin)) {
                  n.x = cx;
                  n.y = cy;
                  mark(cx, cy, w, d);
                  placed = true;
                  break outer;
                }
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
  function layoutByTopology(nodes, edges) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const adj = /* @__PURE__ */ new Map();
    const outAdj = /* @__PURE__ */ new Map();
    const inDeg = /* @__PURE__ */ new Map();
    for (const n of nodes) {
      adj.set(n.id, /* @__PURE__ */ new Set());
      outAdj.set(n.id, /* @__PURE__ */ new Set());
      inDeg.set(n.id, 0);
    }
    const activeEdges = [];
    for (const e of edges) {
      if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to) continue;
      adj.get(e.from).add(e.to);
      adj.get(e.to).add(e.from);
      if (!outAdj.get(e.from).has(e.to)) {
        outAdj.get(e.from).add(e.to);
        inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
      }
      activeEdges.push([e.from, e.to]);
    }
    const seen = /* @__PURE__ */ new Set();
    const comps = [];
    const isolated = [];
    for (const n of nodes) {
      if (seen.has(n.id)) continue;
      const comp = [];
      const q = [n.id];
      seen.add(n.id);
      while (q.length) {
        const u = q.shift();
        comp.push(byId.get(u));
        for (const v of adj.get(u)) {
          if (!seen.has(v)) {
            seen.add(v);
            q.push(v);
          }
        }
      }
      if (comp.length === 1) isolated.push(comp[0]);
      else comps.push(comp);
    }
    comps.sort((a, b) => b.length - a.length);
    let cursorY = 2;
    for (const comp of comps) {
      const compSet = new Set(comp.map((n) => n.id));
      const layer = /* @__PURE__ */ new Map();
      const roots = comp.filter((n) => (inDeg.get(n.id) ?? 0) === 0 || n.meta.spec.category === "generator");
      const q = [];
      for (const r of roots.length ? roots : [comp[0]]) {
        layer.set(r.id, 0);
        q.push(r.id);
      }
      while (q.length) {
        const u = q.shift();
        const lu = layer.get(u);
        for (const v of outAdj.get(u)) {
          if (!compSet.has(v)) continue;
          if (!layer.has(v)) {
            layer.set(v, Math.min(lu + 1, 10));
            q.push(v);
          }
        }
        for (const v of adj.get(u)) {
          if (!compSet.has(v)) continue;
          if (!layer.has(v)) {
            layer.set(v, Math.min(lu + 1, 10));
            q.push(v);
          }
        }
      }
      for (const n of comp) if (!layer.has(n.id)) layer.set(n.id, 0);
      const byLayer = /* @__PURE__ */ new Map();
      for (const n of comp) {
        const l = layer.get(n.id);
        (byLayer.get(l) ?? byLayer.set(l, []).get(l)).push(n);
      }
      const layers = [...byLayer.keys()].sort((a, b) => a - b);
      const posX = /* @__PURE__ */ new Map();
      const posY = /* @__PURE__ */ new Map();
      let maxRowH = 0;
      for (let li = 0; li < layers.length; li++) {
        const arr = byLayer.get(layers[li]);
        if (li === 0) {
          arr.sort((a, b) => adj.get(b.id).size - adj.get(a.id).size || a.id.localeCompare(b.id));
        } else {
          arr.sort((a, b) => {
            const avg = (id) => {
              const ns = [...adj.get(id)].filter((v) => posX.has(v));
              return ns.length ? ns.reduce((s, v) => s + posX.get(v), 0) / ns.length : 0;
            };
            return avg(a.id) - avg(b.id);
          });
        }
        const perRow = Math.max(8, Math.min(14, Math.ceil(Math.sqrt(comp.length) * 1.4)));
        for (let i = 0; i < arr.length; i++) {
          const row = Math.floor(i / perRow);
          const col = i % perRow;
          const n = arr[i];
          posX.set(n.id, 2 + col * 3.2);
          posY.set(n.id, cursorY + li * 4.2 + row * 3);
          maxRowH = Math.max(maxRowH, li * 4.2 + row * 3 + n.meta.spec.d + 2);
        }
      }
      const compEdges = activeEdges.filter(([u, v]) => compSet.has(u) && compSet.has(v));
      for (let iter = 0; iter < 35; iter++) {
        const fx = /* @__PURE__ */ new Map();
        const fy = /* @__PURE__ */ new Map();
        for (const n of comp) {
          fx.set(n.id, 0);
          fy.set(n.id, 0);
        }
        for (const [u, v] of compEdges) {
          const dx = posX.get(v) - posX.get(u);
          const dy = posY.get(v) - posY.get(u);
          const dist = Math.hypot(dx, dy) || 0.01;
          const ideal = 2.6 + (byId.get(u).meta.spec.w + byId.get(v).meta.spec.w) * 0.4;
          const pull = (dist - ideal) * 0.14;
          const ux = dx / dist * pull, uy = dy / dist * pull;
          fx.set(u, fx.get(u) + ux);
          fy.set(u, fy.get(u) + uy);
          fx.set(v, fx.get(v) - ux);
          fy.set(v, fy.get(v) - uy);
        }
        for (let i = 0; i < comp.length; i++) {
          const a = comp[i];
          for (let j = i + 1; j < comp.length; j++) {
            const b = comp[j];
            const dx = posX.get(b.id) - posX.get(a.id);
            const dy = posY.get(b.id) - posY.get(a.id);
            const dist = Math.hypot(dx, dy) || 0.01;
            const minSep = Math.max(a.meta.spec.w, a.meta.spec.d) * 0.65 + Math.max(b.meta.spec.w, b.meta.spec.d) * 0.65 + 1.5;
            if (dist < minSep * 1.4) {
              const push = (minSep * 1.4 - dist) / dist * 0.45;
              const rx = dx * push, ry = dy * push;
              fx.set(a.id, fx.get(a.id) - rx);
              fy.set(a.id, fy.get(a.id) - ry);
              fx.set(b.id, fx.get(b.id) + rx);
              fy.set(b.id, fy.get(b.id) + ry);
            }
          }
        }
        const step = 0.5 * (1 - iter / 40);
        for (const n of comp) {
          posX.set(n.id, posX.get(n.id) + Math.max(-2.5, Math.min(2.5, fx.get(n.id) * step)));
          posY.set(n.id, posY.get(n.id) + Math.max(-2.5, Math.min(2.5, fy.get(n.id) * step)));
        }
      }
      let minX = Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of comp) {
        minX = Math.min(minX, posX.get(n.id));
        minY = Math.min(minY, posY.get(n.id));
      }
      for (const n of comp) {
        n.tx = posX.get(n.id) - minX + 2;
        n.ty = posY.get(n.id) - minY + cursorY;
        maxY = Math.max(maxY, n.ty + n.meta.spec.d);
      }
      cursorY = Math.ceil(maxY) + 4;
    }
    if (isolated.length) {
      let x = 2;
      for (const n of isolated) {
        n.tx = x;
        n.ty = cursorY;
        x += n.meta.spec.w + 2;
        if (x > 34) {
          x = 2;
          cursorY += 4;
        }
      }
    }
  }
  function buildGtIdleScene(raw, dim, layout = "preserve") {
    const dims = listGtIdleDims(raw);
    const chosenDim = dim && dims.some((d) => d.id === dim) ? dim : dims[0]?.id ?? "overworld";
    const meta = /* @__PURE__ */ new Map();
    const placed = [];
    for (const d of raw.devices) {
      if (!d.deployed || d.dim !== chosenDim) continue;
      const spec = specForGtIdle(d.type, d.origin);
      const pos = raw.positions?.[`connection:${chosenDim}:${d.id}`];
      const items = {
        ...nonZero(d.itemBuffer?.in),
        ...nonZero(d.itemBuffer?.out)
      };
      const fluids = {
        ...nonZero(d.buffer),
        ...nonZero(d.fluids)
      };
      const m = {
        id: d.id,
        gtType: d.type,
        entityKind: "device",
        spec,
        statusText: d.status || (d.paused ? "已暂停" : "运行/待机"),
        lastRecipe: d.active?.recipe ?? d.lastRecipe ?? null,
        dim: chosenDim,
        origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : void 0,
        items,
        fluids,
        energy: d.energy ?? 0
      };
      meta.set(d.id, m);
      placed.push({ id: d.id, meta: m, tx: 0, ty: 0, x: 0, y: 0 });
    }
    for (const c of raw.containers) {
      if (!c.deployed || c.dim !== chosenDim) continue;
      const spec = specForGtIdle(c.type, c.origin);
      const pos = raw.positions?.[`connection:${chosenDim}:${c.id}`];
      const m = {
        id: c.id,
        gtType: c.type,
        entityKind: "container",
        spec,
        statusText: c.status || "储物",
        lastRecipe: null,
        dim: chosenDim,
        origPos: pos ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h } : void 0,
        items: nonZero(c.inventory),
        fluids: nonZero(c.fluids),
        energy: 0
      };
      meta.set(c.id, m);
      placed.push({ id: c.id, meta: m, tx: 0, ty: 0, x: 0, y: 0 });
    }
    const dimEdges = raw.edges.filter((e) => meta.has(e.from) && meta.has(e.to));
    const positioned = placed.filter((p) => p.meta.origPos);
    let minPxX = Infinity, minPxY = Infinity, maxPxX = -Infinity, maxPxY = -Infinity;
    for (const p of positioned) {
      minPxX = Math.min(minPxX, p.meta.origPos.x);
      minPxY = Math.min(minPxY, p.meta.origPos.y);
      maxPxX = Math.max(maxPxX, p.meta.origPos.x);
      maxPxY = Math.max(maxPxY, p.meta.origPos.y);
    }
    if (!isFinite(minPxX)) {
      minPxX = 0;
      minPxY = 0;
      maxPxX = 1e3;
      maxPxY = 1e3;
    }
    const spanX = Math.max(260, maxPxX - minPxX);
    const spanY = Math.max(320, maxPxY - minPxY);
    const pxPerCellX = Math.max(90, Math.min(240, spanX / Math.max(20, Math.min(48, Math.sqrt(placed.length) * 4.5))));
    const pxPerCellY = Math.max(120, Math.min(280, spanY / Math.max(20, Math.min(48, Math.sqrt(placed.length) * 4.5))));
    const scale = { originX: minPxX, originY: minPxY, pxPerCellX, pxPerCellY };
    if (layout === "topology") {
      layoutByTopology(placed, dimEdges);
    } else {
      const maxY = positioned.length ? (maxPxY - minPxY) / pxPerCellY : 0;
      let unposX = 2;
      const unposY = Math.ceil(maxY) + 4;
      for (const p of placed) {
        if (p.meta.origPos) {
          p.tx = (p.meta.origPos.x - minPxX) / pxPerCellX + 2;
          p.ty = (p.meta.origPos.y - minPxY) / pxPerCellY + 2;
        } else {
          p.tx = unposX;
          p.ty = unposY;
          unposX += p.meta.spec.w + 2;
        }
      }
    }
    resolveGridOverlap(placed, 1);
    let minGX = Infinity, minGY = Infinity;
    for (const p of placed) {
      minGX = Math.min(minGX, p.x);
      minGY = Math.min(minGY, p.y);
    }
    const shiftX = isFinite(minGX) ? 2 - minGX : 0;
    const shiftY = isFinite(minGY) ? 2 - minGY : 0;
    for (const p of placed) {
      p.x += shiftX;
      p.y += shiftY;
    }
    let maxCX = 0, maxCY = 0;
    for (const p of placed) {
      maxCX = Math.max(maxCX, chunkOf(p.x + p.meta.spec.w));
      maxCY = Math.max(maxCY, chunkOf(p.y + p.meta.spec.d));
    }
    const chunks = [];
    for (let cx = 0; cx <= maxCX; cx++) {
      for (let cy = 0; cy <= maxCY; cy++) chunks.push(chunkKey(cx, cy));
    }
    const rawDevMap = new Map(raw.devices.map((d) => [d.id, d]));
    const rawContMap = new Map(raw.containers.map((c) => [c.id, c]));
    const machines = placed.map((p) => {
      const rawEntity = rawDevMap.get(p.id) ?? rawContMap.get(p.id);
      const m = newMachine(p.id, p.meta.gtType, p.x, p.y, 0);
      m.status = mapStatus(rawEntity);
      m.progress = "progress" in rawEntity && typeof rawEntity.progress === "number" ? rawEntity.progress : 0;
      m.inBuf = p.meta.items;
      m.outBuf = p.meta.fluids;
      return m;
    });
    const wireSeen = /* @__PURE__ */ new Set();
    const wires = [];
    for (const e of dimEdges) {
      const medium = mapMedium(e.kind);
      const key = medium === "power" ? `p:${[e.from, e.to].sort().join("|")}` : `${medium}:${e.from}->${e.to}`;
      if (wireSeen.has(key)) continue;
      wireSeen.add(key);
      wires.push({
        id: e.id,
        a: e.from,
        b: e.to,
        medium,
        material: e.material || (medium === "power" ? "tin_cable_4x" : medium === "fluid" ? "steam_pipe" : "item_pipe"),
        level: 0
      });
    }
    const state = {
      version: SAVE_VERSION,
      tick: 0,
      chunks,
      machines,
      wires,
      inventory: {},
      veins: [],
      regions: [],
      quests: {},
      stats: { everOwned: {}, produced: {}, powerGenerated: 0, prospects: 0, wired: wires.length, maxSteam: 0 },
      nextId: 1e4
    };
    const stats = computeSceneStats(state, meta);
    return { raw, dim: chosenDim, dims, layout, state, meta, scale, stats };
  }
  function computeSceneStats(state, meta) {
    const byId = new Map(state.machines.map((m) => [m.id, m]));
    let totalWireLen = 0;
    for (const w of state.wires) {
      const a = byId.get(w.a), b = byId.get(w.b);
      if (a && b) totalWireLen += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
    const multiblocks = state.machines.filter((m) => {
      const s = meta.get(m.id)?.spec;
      return !!s && (s.w > 1 || s.d > 1);
    }).length;
    return {
      nodes: state.machines.length,
      wires: state.wires.length,
      chunks: state.chunks.length,
      totalWireLen,
      avgWireLen: state.wires.length ? +(totalWireLen / state.wires.length).toFixed(1) : 0,
      multiblocks
    };
  }
  function moveGtIdleMachine(scene, machineId, newX, newY) {
    const m = scene.state.machines.find((x) => x.id === machineId);
    const nm = scene.meta.get(machineId);
    if (!m || !nm) return { ok: false, msg: "未找到机器" };
    const { w, d } = nm.spec;
    for (const other of scene.state.machines) {
      if (other.id === machineId) continue;
      const os = scene.meta.get(other.id)?.spec ?? { w: 1, d: 1 };
      const overlapX = newX < other.x + os.w && newX + w > other.x;
      const overlapY = newY < other.y + os.d && newY + d > other.y;
      if (overlapX && overlapY) return { ok: false, msg: `与 ${scene.meta.get(other.id)?.spec.name ?? other.id} 重叠` };
    }
    m.x = newX;
    m.y = newY;
    const cxs = [chunkOf(newX), chunkOf(newX + w - 1)];
    const cys = [chunkOf(newY), chunkOf(newY + d - 1)];
    for (const cx of cxs) {
      for (const cy of cys) {
        const k = chunkKey(cx, cy);
        if (!scene.state.chunks.includes(k)) scene.state.chunks.push(k);
      }
    }
    scene.stats = computeSceneStats(scene.state, scene.meta);
    return { ok: true };
  }
  const MATERIAL_COLOR = {
    iron: "#d8d8d8",
    copper: "#e0732b",
    tin: "#dfe6ee",
    bronze: "#c87b37",
    steel: "#8a97a5",
    red_alloy: "#bf3b34",
    redstone: "#cc2222",
    coal: "#37373a",
    rubber: "#3b3b3b",
    clay: "#9c8e94",
    sand: "#dcc893",
    stone: "#7e7e82",
    glass: "#b0d6e0",
    flint: "#6a6a6e",
    resin: "#c48c36",
    water: "#3a74be",
    steam: "#ced6de"
  };
  const PREFIXES = ["red_alloy", "redstone", "rubber", "bronze", "steel", "copper", "iron", "tin", "coal", "clay", "sand", "stone", "glass", "flint", "resin"];
  function materialOf(id) {
    for (const p of PREFIXES) if (id.startsWith(p)) return MATERIAL_COLOR[p];
    return "#b9c3d1";
  }
  function gtIcon(item) {
    const id = item.id;
    if (item.kind === "machine") return null;
    if (item.kind === "tool") return null;
    if (id.endsWith("_ingot")) return { shape: "ingot", color: materialOf(id) };
    if (id.endsWith("_dust")) return { shape: "dust", color: materialOf(id) };
    if (id.endsWith("_plate")) return { shape: "plate", color: materialOf(id) };
    if (id.endsWith("_gear")) return { shape: "gear", color: materialOf(id) };
    if (id.endsWith("_wire")) return { shape: "stick", color: materialOf(id) };
    if (id.endsWith("_rod")) return { shape: "stick", color: materialOf(id) };
    if (id.endsWith("_ore")) return { shape: "oreRaw", color: materialOf(id) };
    switch (id) {
      case "copper_wire":
      case "tin_wire":
      case "red_alloy_wire":
      case "iron_rod":
        return { shape: "stick", color: materialOf(id) };
      case "insulated_copper_wire":
        return { shape: "stick", color: "#c85a2a" };
      case "cobblestone":
        return { shape: "oreRaw", color: "#6c6c72" };
      case "stone":
        return { shape: "oreRaw", color: "#84848a" };
      case "gravel":
        return { shape: "dust", color: "#7e7a76" };
      case "sand":
        return { shape: "dust", color: "#dcc893" };
      case "clay":
        return { shape: "dust", color: "#9c8e94" };
      case "flint":
        return { shape: "gem", color: "#6a6a6e" };
      case "glass":
        return { shape: "gem", color: "#b0d6e0" };
      case "resin":
        return { shape: "nugget", color: "#c48c36" };
      case "rubber_sheet":
        return { shape: "plate", color: "#4a4a4a" };
      case "firebrick":
        return { shape: "plate", color: "#a05a44" };
      case "firebrick_block":
        return { shape: "plate", color: "#8f4f3c" };
      case "brick":
        return { shape: "ingot", color: "#a6543e" };
      case "brick_block":
        return { shape: "plate", color: "#9c4e3a" };
      case "bronze_casing":
      case "steel_casing":
      case "lv_casing":
        return { shape: "plate", color: materialOf(id) };
      default:
        return null;
    }
  }
  const TILE = 16;
  const COLS = 32;
  function hash$1(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rng$1(seed) {
    let a = seed;
    return () => {
      a |= 0;
      a = a + 1831565813 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const rgb = (c, k = 1) => `rgb(${clamp(c[0] * k)},${clamp(c[1] * k)},${clamp(c[2] * k)})`;
  function px(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  }
  function rect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function drawTileFrame(ctx, img, frame = 0) {
    const sw = img.naturalWidth || TILE;
    const sh = img.naturalHeight || TILE;
    if (sh > sw && sw > 0) {
      const frames = Math.max(1, Math.floor(sh / sw));
      const sy = frame % frames * sw;
      ctx.drawImage(img, 0, sy, sw, sw, 0, 0, TILE, TILE);
    } else {
      ctx.drawImage(img, 0, 0, TILE, TILE);
    }
  }
  function paintPlatform(ctx) {
    const r = rng$1(hash$1("platform_tile"));
    rect(ctx, 0, 0, 16, 16, "#242a33");
    for (let i = 0; i < 26; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? "#2c3340" : "#1d222a");
    rect(ctx, 0, 0, 16, 1, "#39414f");
    rect(ctx, 0, 0, 1, 16, "#333b48");
    rect(ctx, 15, 0, 1, 16, "#191d24");
    rect(ctx, 0, 15, 16, 1, "#161a20");
    px(ctx, 2, 2, "#454e5e");
    px(ctx, 13, 2, "#3a4250");
  }
  function paintStoneFurnace(ctx, active) {
    rect(ctx, 0, 0, 16, 16, "#6b6b70");
    const r = rng$1(4242);
    for (let i = 0; i < 24; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? "#7a7a80" : "#5c5c62");
    rect(ctx, 3, 5, 10, 8, "#2a2a2e");
    rect(ctx, 4, 6, 8, 6, "#181a1c");
    if (active) {
      rect(ctx, 4, 8, 8, 4, "#c84e18");
      rect(ctx, 5, 9, 6, 3, "#f09428");
      rect(ctx, 6, 10, 4, 2, "#ffe066");
    } else {
      rect(ctx, 4, 9, 8, 3, "#3c2c24");
    }
    rect(ctx, 2, 2, 12, 1, "#8a8a90");
    rect(ctx, 2, 13, 12, 1, "#4e4e54");
  }
  function paintStoneFurnaceSide(ctx) {
    rect(ctx, 0, 0, 16, 16, "#6b6b70");
    const r = rng$1(4243);
    for (let i = 0; i < 36; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? "#7a7a80" : "#58585e");
    rect(ctx, 0, 0, 16, 1, "#8a8a90");
    rect(ctx, 0, 15, 16, 1, "#4e4e54");
    rect(ctx, 1, 7, 14, 1, "#505056");
  }
  function paintComponent(ctx, c, r) {
    rect(ctx, 1, 4, 14, 8, rgb(c, 0.42));
    rect(ctx, 2, 5, 12, 6, rgb(c, 0.95));
    rect(ctx, 2, 5, 12, 1, rgb(c, 1.2));
    for (let i = 0; i < 4; i++) rect(ctx, 3 + i * 3, 7, 2, 2, "#28282c");
    for (let i = 0; i < 3; i++) px(ctx, 3 + Math.floor(r() * 10), 11, rgb(c, 0.7));
  }
  function paintTool(ctx, kind) {
    const steel = [196, 200, 208];
    rect(ctx, 6, 6, 2, 9, "#966e42");
    rect(ctx, 6, 6, 1, 9, "#aa8252");
    if (kind === "hammer" || kind === "bronze_prospector" || kind === "steel_prospector") {
      const head = kind === "bronze_prospector" ? [204, 128, 60] : kind === "steel_prospector" ? [146, 162, 180] : steel;
      rect(ctx, 3, 2, 10, 5, rgb(head, 1));
      rect(ctx, 3, 2, 10, 1, rgb(head, 1.3));
      rect(ctx, 3, 6, 10, 1, rgb(head, 0.7));
      if (kind !== "hammer") {
        rect(ctx, 13, 3, 2, 2, rgb(head, 1.15));
        if (kind === "steel_prospector") rect(ctx, 7, 3, 2, 2, "#d83838");
      }
    } else if (kind === "wrench") {
      rect(ctx, 4, 2, 8, 3, rgb(steel, 1));
      rect(ctx, 3, 2, 2, 5, rgb(steel, 1));
      rect(ctx, 11, 2, 2, 5, rgb(steel, 1));
    } else if (kind === "file") {
      rect(ctx, 5, 2, 5, 8, rgb(steel, 1));
      for (let i = 0; i < 4; i++) px(ctx, 6 + i, 4, rgb(steel, 0.6));
    } else {
      rect(ctx, 3, 3, 10, 7, rgb([150, 140, 128], 0.9));
      rect(ctx, 4, 4, 8, 5, rgb([110, 100, 92], 1));
    }
  }
  class Atlas {
    canvas;
    size;
    tileSize = TILE;
    cols = COLS;
    ctx;
    manifest = null;
    uv = /* @__PURE__ */ new Map();
    slot = 0;
    images = /* @__PURE__ */ new Map();
    tmp = document.createElement("canvas");
    constructor() {
      this.canvas = document.createElement("canvas");
      this.canvas.width = TILE * COLS;
      this.canvas.height = TILE * COLS;
      const ctx = this.canvas.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      this.ctx = ctx;
      this.size = TILE * COLS;
      this.tmp.width = TILE;
      this.tmp.height = TILE;
    }
    /** 创建空白动态图集（供油猴脚本在运行时直接载入 GTIdle 宿主同源贴图，零内联图片） */
    static createDynamic(tileSize = 32, cols = 32) {
      const atlas = new Atlas();
      atlas.tileSize = tileSize;
      atlas.cols = cols;
      atlas.size = tileSize * cols;
      atlas.canvas.width = atlas.size;
      atlas.canvas.height = atlas.size;
      atlas.ctx.imageSmoothingEnabled = false;
      return atlas;
    }
    /** 向动态图集写入一个瓦片（自动计算防渗色 UV） */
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
    /** 为已有瓦片添加别名键 */
    alias(key, targetKey) {
      const uv = this.uv.get(targetKey);
      if (uv) this.uv.set(key, uv);
    }
    /** 从预烘焙的 PNG Data URL + UV 表直接构建图集 */
    static async fromBaked(baked) {
      const atlas = new Atlas();
      atlas.canvas.width = baked.size;
      atlas.canvas.height = baked.size;
      const img = await atlas.loadImage(baked.dataUrl);
      if (img) {
        atlas.ctx.imageSmoothingEnabled = false;
        atlas.ctx.clearRect(0, 0, baked.size, baked.size);
        atlas.ctx.drawImage(img, 0, 0, baked.size, baked.size);
      }
      for (const [k, v] of Object.entries(baked.uv)) {
        atlas.uv.set(k, v);
      }
      return atlas;
    }
    /** 载入 GT5U 素材并合成图集；素材缺失时退化为纯程序化图集 */
    static async load(base = "/assets/gt5u/") {
      const atlas = new Atlas();
      try {
        const res = await fetch(base + "manifest.json");
        if (!res.ok) throw new Error("manifest " + res.status);
        const manifest = await res.json();
        atlas.manifest = manifest;
        await atlas.preload(base, manifest);
      } catch (e) {
        console.warn("[atlas] GT5U 素材不可用，使用程序化贴图：", e);
        atlas.manifest = null;
      }
      atlas.build();
      return atlas;
    }
    async preload(base, m) {
      const names = /* @__PURE__ */ new Set();
      const walk = (v) => {
        if (typeof v === "string") {
          if (v.endsWith(".png")) names.add(v);
          return;
        }
        if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
      };
      walk(m);
      await Promise.all([...names].map(async (n) => {
        const img = await this.loadImage(base + n);
        if (img) this.images.set(n, img);
      }));
    }
    loadImage(url) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
    }
    img(name) {
      if (!name) return null;
      return this.images.get(name) ?? null;
    }
    place(key, draw) {
      if (this.slot >= COLS * COLS) return;
      const col = this.slot % COLS;
      const row = Math.floor(this.slot / COLS);
      this.ctx.save();
      this.ctx.translate(col * TILE, row * TILE);
      this.ctx.clearRect(0, 0, TILE, TILE);
      draw(this.ctx);
      this.ctx.restore();
      const S2 = this.size;
      const inset = 0.5;
      this.uv.set(key, [
        (col * TILE + inset) / S2,
        (row * TILE + inset) / S2,
        ((col + 1) * TILE - inset) / S2,
        ((row + 1) * TILE - inset) / S2
      ]);
      this.slot++;
    }
    placeImage(key, img) {
      if (!img) return;
      this.place(key, (ctx) => drawTileFrame(ctx, img));
    }
    /** 先画机壳底图，再叠透明覆盖层（支持指定竖向动画条的帧号） */
    placeLayered(key, base, overlay, fallbackColor, frame = 0) {
      this.place(key, (ctx) => {
        if (base) drawTileFrame(ctx, base, 0);
        else rect(ctx, 0, 0, TILE, TILE, fallbackColor);
        if (overlay) drawTileFrame(ctx, overlay, frame);
      });
    }
    /** 用 GT 的灰度形状 + 材质色合成物品图标 */
    placeShape(key, shape, color, overlay) {
      const mask = this.img(shape);
      if (!mask) return;
      const t = this.tmp.getContext("2d");
      t.imageSmoothingEnabled = false;
      t.clearRect(0, 0, TILE, TILE);
      t.globalCompositeOperation = "source-over";
      drawTileFrame(t, mask);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = color;
      t.fillRect(0, 0, TILE, TILE);
      const ov = this.img(overlay);
      if (ov) {
        t.globalCompositeOperation = "lighter";
        drawTileFrame(t, ov);
      }
      t.globalCompositeOperation = "source-over";
      this.place(key, (ctx) => ctx.drawImage(this.tmp, 0, 0));
    }
    build() {
      this.place("__white", (c) => rect(c, 0, 0, 16, 16, "#ffffff"));
      this.place("platform_tile", paintPlatform);
      this.place("platform_furnace", (c) => paintStoneFurnace(c, false));
      this.place("platform_furnace_active", (c) => paintStoneFurnace(c, true));
      this.place("platform_furnace_side", paintStoneFurnaceSide);
      this.place("bbf_chimney", (c) => {
        rect(c, 0, 0, 16, 16, "#2a201c");
        rect(c, 2, 2, 12, 12, "#120d0b");
        rect(c, 4, 4, 8, 8, "#080605");
      });
      this.place("bbf_chimney_active", (c) => {
        rect(c, 0, 0, 16, 16, "#3a2218");
        rect(c, 2, 2, 12, 12, "#9a3610");
        rect(c, 4, 4, 8, 8, "#e87820");
        rect(c, 6, 6, 4, 4, "#ffd058");
      });
      const m = this.manifest;
      if (m) {
        for (const [id, c] of Object.entries(m.casings)) {
          const bg = id === "tank" ? "#2c3948" : null;
          if (bg) {
            this.placeLayered(`casing:${id}:side`, null, this.img(c.side), bg);
            this.placeLayered(`casing:${id}:top`, null, this.img(c.top), bg);
          } else {
            this.placeImage(`casing:${id}:side`, this.img(c.side));
            this.placeImage(`casing:${id}:top`, this.img(c.top));
          }
        }
        for (const [id, mg] of Object.entries(m.machines)) {
          const casingSide = this.img(m.casings[mg.casing]?.side);
          const casingTop = this.img(m.casings[mg.casing]?.top);
          const front = this.img(mg.front);
          const frontActive = this.img(mg.frontActive);
          const top = this.img(mg.top);
          const topActive = this.img(mg.topActive);
          const tankBg = mg.casing === "tank" ? "#2c3948" : null;
          if (tankBg) {
            this.place(`m:${id}:side`, (ctx) => {
              rect(ctx, 0, 0, TILE, TILE, tankBg);
              if (casingSide) drawTileFrame(ctx, casingSide, 0);
            });
            this.place(`m:${id}:front`, (ctx) => {
              rect(ctx, 0, 0, TILE, TILE, tankBg);
              if (casingSide) drawTileFrame(ctx, casingSide, 0);
              if (front) drawTileFrame(ctx, front, 0);
            });
          } else {
            this.placeLayered(`m:${id}:side`, casingSide, null, "#6b6b72");
            this.placeLayered(`m:${id}:front`, casingSide, front, "#6b6b72");
          }
          if (frontActive) {
            const frames = Math.min(4, Math.max(1, Math.floor((frontActive.naturalHeight || TILE) / (frontActive.naturalWidth || TILE))));
            this.placeLayered(`m:${id}:front:active`, casingSide, frontActive, "#6b6b72", 0);
            if (frames > 1) {
              for (let f = 0; f < frames; f++) {
                this.placeLayered(`m:${id}:front:active:${f}`, casingSide, frontActive, "#6b6b72", f);
              }
            }
          }
          this.placeLayered(`m:${id}:top`, casingTop, top, "#7a7a82");
          if (topActive) {
            const frames = Math.min(4, Math.max(1, Math.floor((topActive.naturalHeight || TILE) / (topActive.naturalWidth || TILE))));
            this.placeLayered(`m:${id}:top:active`, casingTop, topActive, "#7a7a82", 0);
            if (frames > 1) {
              for (let f = 0; f < frames; f++) {
                this.placeLayered(`m:${id}:top:active:${f}`, casingTop, topActive, "#7a7a82", f);
              }
            }
          }
          this.uv.set(`m:${id}:item`, this.uv.get(`m:${id}:front`));
        }
        for (const [id, mb] of Object.entries(m.multiblocks)) {
          const all = this.img(mb.all);
          const ov = this.img(mb.overlay ?? null);
          const active = this.img(mb.active ?? null);
          const body = this.img(mb.body ?? null);
          const coil = this.img(mb.coil ?? null);
          if (id === "gt_rc_tank") {
            this.placeLayered(`mb:${id}:body`, null, body ?? all, "#2b3846");
          } else {
            this.placeLayered(`mb:${id}:body`, body ?? all, null, "#8a5a44");
          }
          if (id === "gt_rc_tank") {
            this.place(`mb:${id}:ctrl`, (ctx) => {
              rect(ctx, 0, 0, TILE, TILE, "#2b3846");
              if (all) drawTileFrame(ctx, all, 0);
              if (ov) drawTileFrame(ctx, ov, 0);
            });
          } else {
            this.placeLayered(`mb:${id}:ctrl`, all ?? body, ov, "#8a5a44");
          }
          if (active) {
            this.placeLayered(`mb:${id}:ctrl:active`, all ?? body, active, "#a84e24");
          }
          if (coil) {
            this.placeImage(`mb:${id}:coil`, coil);
          }
        }
        for (const [k, v] of Object.entries(m.items ?? {})) {
          if (typeof v === "string") this.placeImage(k, this.img(v));
        }
        for (const [k, v] of Object.entries(m.vanilla ?? {})) {
          if (typeof v === "string") this.placeImage(`vanilla:${k}`, this.img(v));
        }
        for (const [k, v] of Object.entries(m.pipes)) {
          const img = this.img(v);
          if (!img) continue;
          this.place(`pipe:${k}`, (c) => {
            drawTileFrame(c, img);
            c.fillStyle = "rgba(255,255,255,0.22)";
            c.fillRect(0, 0, TILE, TILE);
          });
        }
      }
      for (const item of ITEMS) {
        if (this.uv.has(item.id)) continue;
        if (item.id === "bronze_casing" && this.uv.has("casing:bronze:side")) {
          this.uv.set(item.id, this.uv.get("casing:bronze:side"));
          continue;
        }
        if (item.id === "steel_casing" && this.uv.has("casing:steel:side")) {
          this.uv.set(item.id, this.uv.get("casing:steel:side"));
          continue;
        }
        if (item.id === "lv_casing" && this.uv.has("casing:lv:side")) {
          this.uv.set(item.id, this.uv.get("casing:lv:side"));
          continue;
        }
        if (item.id === "firebrick_block" && this.uv.has("mb:brick_blast_furnace:body")) {
          this.uv.set(item.id, this.uv.get("mb:brick_blast_furnace:body"));
          continue;
        }
        const icon = m ? gtIcon(item) : null;
        if (icon && m && m.shapes[icon.shape]) {
          this.placeShape(item.id, m.shapes[icon.shape], icon.color, m.shapes[icon.shape + "Overlay"]);
          continue;
        }
        if (item.kind === "machine") {
          const tile = item.id === "brick_blast_furnace" ? "mb:brick_blast_furnace:ctrl" : item.id === "coke_oven" ? "mb:coke_oven:ctrl" : item.id === "stone_furnace" ? this.uv.has("m:stone_furnace:item") ? "m:stone_furnace:item" : "platform_furnace" : `m:${item.id}:item`;
          const uv = this.uv.get(tile);
          if (uv) {
            this.uv.set(item.id, uv);
            continue;
          }
        }
        if (item.id === "item_pipe" && this.uv.has("pipe:item")) {
          this.uv.set(item.id, this.uv.get("pipe:item"));
          continue;
        }
        if (item.id === "steam_pipe" && this.uv.has("pipe:fluid")) {
          this.uv.set(item.id, this.uv.get("pipe:fluid"));
          continue;
        }
        if (item.id.startsWith("tin_cable_") && this.uv.has("pipe:power")) {
          this.uv.set(item.id, this.uv.get("pipe:power"));
          continue;
        }
        const r = rng$1(hash$1(item.id));
        if (item.kind === "tool") this.place(item.id, (c) => paintTool(c, item.id));
        else if (item.id === "brick") this.place(item.id, (c) => rect(c, 0, 0, 16, 16, "#a6543e"));
        else if (item.kind === "component") this.place(item.id, (c) => paintComponent(c, [190, 150, 90], r));
        else this.place(item.id, (c) => paintComponent(c, [140, 150, 165], r));
      }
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
  class Renderer {
    constructor(canvas, atlas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true });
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
      this.chunkTex = this.bakeChunkTexture();
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0.043, 0.051, 0.063, 1);
    }
    gl;
    atlas;
    prog;
    tex;
    chunkTex;
    uVP;
    uTex;
    uAlpha;
    ground = null;
    groundSig = "";
    groundQuads = 0;
    shadows = null;
    shadowSig = "";
    shadowQuads = 0;
    structures = null;
    pipes = null;
    highlightPipes = null;
    markers = null;
    ghostBuf = null;
    cursorBuf = null;
    mezzanine = false;
    overlay = "normal";
    highlightedWire = null;
    selectedId = null;
    animFrame = 0;
    flowPhase = 0;
    zoom = 0.5;
    center = [8, 8];
    dpr = 1;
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
    bakeChunkTexture() {
      const gl = this.gl;
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      const uv = this.atlas.uvOf("platform_tile");
      const S2 = this.atlas.size;
      const sx = Math.floor(uv[0] * S2);
      const sy = Math.floor(uv[1] * S2);
      const sw = Math.max(1, Math.round((uv[2] - uv[0]) * S2));
      const sh = Math.max(1, Math.round((uv[3] - uv[1]) * S2));
      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = 16;
      tileCanvas.height = 16;
      const tctx = tileCanvas.getContext("2d");
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(this.atlas.canvas, sx, sy, sw, sh, 0, 0, 16, 16);
      const srcImg = tctx.getImageData(0, 0, 16, 16).data;
      const dstImg = ctx.createImageData(256, 256);
      const dst = dstImg.data;
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const n = (gx * 73856093 ^ gy * 19349663) & 255;
          let shade = 0.92 + n / 255 * 0.16;
          let tr = 1, tg = 1, tb = 1;
          if (gx === 0 || gy === 0) {
            shade *= 1.35;
            tr = 0.95;
            tg = 1;
            tb = 1.06;
          }
          for (let py = 0; py < 16; py++) {
            for (let px2 = 0; px2 < 16; px2++) {
              const si = (py * 16 + px2) * 4;
              const di = ((gy * 16 + py) * 256 + (gx * 16 + px2)) * 4;
              dst[di] = Math.min(255, Math.round(srcImg[si] * tr * shade));
              dst[di + 1] = Math.min(255, Math.round(srcImg[si + 1] * tg * shade));
              dst[di + 2] = Math.min(255, Math.round(srcImg[si + 2] * tb * shade));
              dst[di + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(dstImg, 0, 0);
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
    resize() {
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
      const def = MACHINE_BY_ID[m.type];
      if (!def) return null;
      return {
        w: def.w,
        d: def.d,
        h: def.h,
        tier: def.tier,
        tileKey: m.type,
        multiblock: m.type === "brick_blast_furnace" || m.type === "coke_oven",
        isPowerNode: def.power === "eu" || def.kind === "turbine" || def.kind === "battery",
        isFluidNode: def.power === "steam" || def.kind === "pump" || def.kind === "boiler" || def.kind === "turbine",
        isChest: def.kind === "chest"
      };
    }
    build(game, ghostIds) {
      this.buildScene(game.state, game.getPaths(), ghostIds, (m) => this.defaultVisual(m));
    }
    buildScene(s, paths, ghostIds, resolveVisual) {
      this.quadCount = 0;
      const gSig = s.chunks.join("|");
      if (gSig !== this.groundSig || !this.ground) {
        this.groundSig = gSig;
        const gb = new MeshBuilder();
        const claimed = new Set(s.chunks);
        for (const key of s.chunks) {
          const [cx, cy] = key.split(",").map(Number);
          const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
          gb.quad([x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 1, 1, 0], [1, 1, 1], 1);
          if (!claimed.has(`${cx + 1},${cy}`)) {
            gb.quad([x1, y0, 0], [x1, y1, 0], [x1, y1, -1.6], [x1, y0, -1.6], [0, 0.0625, 1, 0.1625], [0.62, 0.66, 0.74], 1);
          }
          if (!claimed.has(`${cx},${cy + 1}`)) {
            gb.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, -1.6], [x0, y1, -1.6], [0, 0.0625, 1, 0.1625], [0.44, 0.48, 0.56], 1);
          }
        }
        this.ground = this.upload(this.ground, gb.data, gb.count);
        this.groundQuads = gb.count / 6;
      }
      this.quadCount += this.groundQuads;
      const shSig = s.machines.map((m) => `${m.id}:${m.x},${m.y}`).join(";");
      if (shSig !== this.shadowSig || !this.shadows) {
        this.shadowSig = shSig;
        const shb = new MeshBuilder();
        for (const m of s.machines) {
          const def = resolveVisual(m);
          if (!def) continue;
          const pad = 0.1;
          shb.quad(
            [m.x - pad, m.y - pad, 0.012],
            [m.x + def.w + pad, m.y - pad, 0.012],
            [m.x + def.w + pad, m.y + def.d + pad, 0.012],
            [m.x - pad, m.y + def.d + pad, 0.012],
            this.atlas.uvOf("__white"),
            [0.03, 0.035, 0.045],
            1
          );
        }
        this.shadows = this.upload(this.shadows, shb.data, shb.count);
        this.shadowQuads = shb.count / 6;
      }
      this.quadCount += this.shadowQuads;
      const connectedPeers = /* @__PURE__ */ new Set();
      const hasSelection = !!this.selectedId;
      if (this.selectedId) {
        for (const w of s.wires) {
          if (w.a === this.selectedId) connectedPeers.add(w.b);
          else if (w.b === this.selectedId) connectedPeers.add(w.a);
        }
      }
      const sb = new MeshBuilder();
      const ghostB = new MeshBuilder();
      for (const m of s.machines) {
        const def = resolveVisual(m);
        if (!def) continue;
        const active = m.status === "running";
        const key = def.tileKey;
        const tiles = this.tilesFor(key, active, this.animFrame, def.tier);
        const isMulti = !!def.multiblock;
        const rot = isMulti ? 0 : m.rot;
        if (ghostIds.has(m.id)) {
          ghostB.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, [0.16, 0.2, 0.26], 0, rot);
          continue;
        }
        let tint = m.id === this.selectedId ? [1.26, 1.24, 1.05] : connectedPeers.has(m.id) ? [1.1, 1.13, 1.18] : [1, 1, 1];
        if (this.overlay === "power") {
          tint = def.isPowerNode ? m.status === "no-power" ? [1.1, 0.55, 0.55] : [1.05, 1.12, 1.2] : [0.42, 0.45, 0.5];
        } else if (this.overlay === "fluid") {
          tint = def.isFluidNode ? [0.95, 1.1, 1.2] : [0.42, 0.45, 0.5];
        } else if (this.overlay === "item") {
          tint = def.isChest ? [1.15, 1.12, 0.9] : [0.65, 0.68, 0.72];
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
        if (isMulti) {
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
        const col = STATUS_COLOR[m.status] ?? [0.6, 0.6, 0.6];
        const z = def.h + 0.018;
        const pad = 0.18;
        sb.quad(
          [m.x + pad, m.y + def.d - 0.22, z],
          [m.x + def.w - pad, m.y + def.d - 0.22, z],
          [m.x + def.w - pad, m.y + def.d - 0.13, z],
          [m.x + pad, m.y + def.d - 0.13, z],
          this.atlas.uvOf("__white"),
          col,
          1
        );
      }
      this.structures = this.upload(this.structures, sb.data, sb.count);
      this.ghostBuf = this.upload(this.ghostBuf, ghostB.data, ghostB.count);
      this.quadCount += (sb.count + ghostB.count) / 6;
      const pb = new MeshBuilder();
      const hpb = new MeshBuilder();
      const pipeHalfOf = (medium) => medium === "power" ? 0.085 : medium === "fluid" ? 0.135 : 0.12;
      const HIGHLIGHT_COLOR = {
        item: [1, 0.84, 0.32],
        fluid: [0.42, 0.9, 1],
        power: [1, 0.48, 0.96]
      };
      for (const w of s.wires) {
        const path = paths[w.id] ?? [];
        if (!path.length) continue;
        const isTripped = !!w.tripped;
        const isHoverWire = w.id === this.highlightedWire;
        const isSelectedWire = hasSelection && (w.a === this.selectedId || w.b === this.selectedId);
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
        const targetBuf = isEmphasized ? hpb : pb;
        const showUnderground = this.mezzanine || isEmphasized;
        const drawSeg = (x0, y0, z0, x1, y1, z1) => {
          if (!showUnderground && z0 < 0 && z1 < 0) return;
          const cz0 = !showUnderground && z0 < 0 ? 0.02 : z0 + 0.5;
          const cz1 = !showUnderground && z1 < 0 ? 0.02 : z1 + 0.5;
          const minX = Math.min(x0, x1) + 0.5 - r;
          const maxX = Math.max(x0, x1) + 0.5 + r;
          const minY = Math.min(y0, y1) + 0.5 - r;
          const maxY = Math.max(y0, y1) + 0.5 + r;
          const minZ = Math.min(cz0, cz1) - r;
          const maxZ = Math.max(cz0, cz1) + r;
          targetBuf.prism(minX, minY, minZ, maxX, maxY, maxZ, uv, col);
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
          targetBuf.prism(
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
        const aM = s.machines.find((m) => m.id === w.a);
        const bM = s.machines.find((m) => m.id === w.b);
        const drawPortStub = (m, cell) => {
          if (!m || !cell) return;
          const def = resolveVisual(m);
          if (!def) return;
          const [cx, cy, cz] = cell;
          if (!showUnderground && cz < 0) return;
          const px2 = cx + 0.5, py = cy + 0.5, pz = cz + 0.5;
          const tx = Math.max(m.x, Math.min(m.x + def.w, px2));
          const ty = Math.max(m.y, Math.min(m.y + def.d, py));
          const tz = Math.max(0, Math.min(def.h, pz));
          const minX = Math.min(px2, tx) - r, maxX = Math.max(px2, tx) + r;
          const minY = Math.min(py, ty) - r, maxY = Math.max(py, ty) + r;
          const minZ = Math.min(pz, tz) - r, maxZ = Math.max(pz, tz) + r;
          targetBuf.prism(minX, minY, minZ, maxX, maxY, maxZ, uv, col);
        };
        drawPortStub(aM, path[0]);
        drawPortStub(bM, path[path.length - 1]);
        if ((w.medium !== "power" || isEmphasized) && (ovMatch || isEmphasized) && path.length >= 2) {
          const pulseCol = isEmphasized ? [1, 1, 1] : w.medium === "fluid" ? [0.78, 0.96, 1] : [1, 0.92, 0.55];
          const pr = r * (isEmphasized ? 0.65 : 0.55);
          for (let i = 0; i < path.length - 1; i++) {
            const [x0, y0, z0] = path[i];
            const [x1, y1, z1] = path[i + 1];
            if (!showUnderground && z0 < 0 && z1 < 0) continue;
            const segLen = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
            if (segLen < 0.8) continue;
            const step = isEmphasized ? 2.5 : 3.5;
            for (let d = this.flowPhase * step % step; d < segLen; d += step) {
              const t = d / segLen;
              const px2 = x0 + 0.5 + (x1 - x0) * t;
              const py = y0 + 0.5 + (y1 - y0) * t;
              const pz = z0 + 0.5 + (z1 - z0) * t + r + 0.025;
              targetBuf.quad(
                [px2 - pr, py - pr, pz],
                [px2 + pr, py - pr, pz],
                [px2 + pr, py + pr, pz],
                [px2 - pr, py + pr, pz],
                this.atlas.uvOf("__white"),
                pulseCol,
                1
              );
            }
          }
        }
      }
      this.pipes = this.upload(this.pipes, pb.data, pb.count);
      this.highlightPipes = this.upload(this.highlightPipes, hpb.data, hpb.count);
      this.quadCount += (pb.count + hpb.count) / 6;
      const mb = new MeshBuilder();
      for (const m of s.machines) {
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
    tilesFor(type, active = false, frame = 0, tierHint) {
      const a = this.atlas;
      if (a.has(`mb:${type}:body`)) {
        const body = `mb:${type}:body`;
        return { top: body, side: body, front: body };
      }
      if (type === "stone_furnace" && !a.has("m:stone_furnace:front")) {
        return {
          top: "platform_furnace_side",
          side: "platform_furnace_side",
          front: active ? "platform_furnace_active" : "platform_furnace"
        };
      }
      const tier = tierHint ?? MACHINE_BY_ID[type]?.tier ?? 1;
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
    render(game) {
      const gl = this.gl;
      this.resize();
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
        if (this.ground) this.draw(this.ground);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.uniform1f(this.uAlpha, 0.34);
        if (this.structures) this.draw(this.structures);
        gl.depthMask(true);
        gl.uniform1f(this.uAlpha, 1);
        if (this.pipes) this.draw(this.pipes);
        if (this.highlightPipes && this.highlightPipes.count > 0) this.draw(this.highlightPipes);
        if (this.markers) this.draw(this.markers);
      } else {
        gl.uniform1f(this.uAlpha, 1);
        gl.bindTexture(gl.TEXTURE_2D, this.chunkTex);
        if (this.ground) this.draw(this.ground);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        if (this.shadows) this.draw(this.shadows);
        if (this.structures) this.draw(this.structures);
        if (this.pipes) this.draw(this.pipes);
        if (this.highlightPipes && this.highlightPipes.count > 0) {
          this.draw(this.highlightPipes);
          gl.depthMask(false);
          gl.depthFunc(gl.GREATER);
          gl.uniform1f(this.uAlpha, 0.42);
          this.draw(this.highlightPipes);
          gl.depthFunc(gl.LESS);
          gl.uniform1f(this.uAlpha, 1);
          gl.depthMask(true);
        }
        if (this.markers) this.draw(this.markers);
      }
      const cursor = this.cursorBuf;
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
    }
    draw(b) {
      const gl = this.gl;
      gl.bindVertexArray(b.vao);
      gl.drawArrays(gl.TRIANGLES, 0, b.count);
    }
    // ── 拾取 ─────────────────────────────────────────────
    rayAt(px2, py) {
      const rect2 = this.canvas.getBoundingClientRect();
      const ndcX = (px2 - rect2.left) / rect2.width * 2 - 1;
      const ndcY = 1 - (py - rect2.top) / rect2.height * 2;
      const near = transformPoint(this.invVP, [ndcX, ndcY, -1]);
      const far = transformPoint(this.invVP, [ndcX, ndcY, 1]);
      const dir = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      return { origin: near, dir: [dir[0] / len, dir[1] / len, dir[2] / len] };
    }
    pickMachine(state, px2, py, resolveVisual) {
      const ray = this.rayAt(px2, py);
      const getVis = resolveVisual ?? ((m) => this.defaultVisual(m));
      let best = null;
      for (const m of state.machines) {
        const def = getVis(m);
        if (!def) continue;
        const t = rayAABB(ray, [m.x, m.y, 0], [m.x + def.w, m.y + def.d, def.h]);
        if (t !== null && (!best || t < best.t)) best = { m, t };
      }
      return best?.m ?? null;
    }
    pickCell(px2, py) {
      const ray = this.rayAt(px2, py);
      const hit = rayPlaneZ(ray, 0);
      if (!hit) return null;
      return { x: Math.floor(hit[0]), y: Math.floor(hit[1]) };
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
      for (const m of state.machines) {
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
      const rect2 = this.canvas.getBoundingClientRect();
      const cx = rect2.left + rect2.width / 2;
      const cy = rect2.top + rect2.height / 2;
      const p0 = rayPlaneZ(this.rayAt(cx, cy), 0);
      const p1 = rayPlaneZ(this.rayAt(cx + dx, cy + dy), 0);
      if (!p0 || !p1) return [0, 0];
      return [p1[0] - p0[0], p1[1] - p0[1]];
    }
    worldToScreen(x, y, z) {
      const p = transformPoint(this.vp, [x, y, z]);
      const rect2 = this.canvas.getBoundingClientRect();
      return {
        x: rect2.left + (p[0] + 1) / 2 * rect2.width,
        y: rect2.top + (1 - p[1]) / 2 * rect2.height
      };
    }
  }
  const DIRS = [
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1]
  ];
  const OPP = [2, 3, 0, 1, 5, 4];
  const MIN_Z = -3;
  const MAX_Z = 2;
  class MinHeap {
    a = [];
    push(n) {
      this.a.push(n);
      let i = this.a.length - 1;
      while (i > 0) {
        const p = i - 1 >> 1;
        if (this.a[p].f <= this.a[i].f) break;
        [this.a[p], this.a[i]] = [this.a[i], this.a[p]];
        i = p;
      }
    }
    pop() {
      if (!this.a.length) return void 0;
      const top = this.a[0];
      const last = this.a.pop();
      if (this.a.length) {
        this.a[0] = last;
        let i = 0;
        for (; ; ) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < this.a.length && this.a[l].f < this.a[m].f) m = l;
          if (r < this.a.length && this.a[r].f < this.a[m].f) m = r;
          if (m === i) break;
          [this.a[m], this.a[i]] = [this.a[i], this.a[m]];
          i = m;
        }
      }
      return top;
    }
    get size() {
      return this.a.length;
    }
  }
  function defaultSize(m) {
    const def = MACHINE_BY_ID[m.type];
    return { w: def?.w ?? 1, d: def?.d ?? 1, h: def?.h ?? 1 };
  }
  function vkey(x, y, z) {
    return `${x},${y},${z}`;
  }
  function stateKey(x, y, z, d) {
    const xi = x + 256;
    const yi = y + 256;
    const zi = z + 4;
    return ((xi * 1024 + yi) * 16 + zi) * 6 + d;
  }
  function canShareVoxel(occ, w, powerNet) {
    if (occ.medium !== w.medium) return false;
    if (w.medium === "power") return !!powerNet && occ.powerNet === powerNet;
    return occ.endpoints.has(w.a) || occ.endpoints.has(w.b);
  }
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
  function portCandidates(m, sizeOf, machineOcc, preferUnderground, box) {
    const s = sizeOf(m);
    const w = s.w, d = s.d, h = s.h ?? 1;
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const pushIfFree = (x, y, z, dir, bias) => {
      if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY || z < box.minZ || z > box.maxZ) return;
      const k = vkey(x, y, z);
      if (machineOcc.has(k) || seen.has(k)) return;
      seen.add(k);
      out.push({ cell: [x, y, z], dir, bias });
    };
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        pushIfFree(m.x + dx, m.y + dy, -1, 5, preferUnderground ? 0 : 0.7);
      }
    }
    const maxSideZ = Math.min(h - 1, box.maxZ);
    for (let dz = 0; dz <= maxSideZ; dz++) {
      const zBias = preferUnderground ? 1.4 + dz * 0.6 : dz * 0.65;
      for (let dy = 0; dy < d; dy++) {
        pushIfFree(m.x + w, m.y + dy, dz, 0, zBias);
        pushIfFree(m.x - 1, m.y + dy, dz, 2, zBias);
      }
      for (let dx = 0; dx < w; dx++) {
        pushIfFree(m.x + dx, m.y + d, dz, 1, zBias + 0.25);
        pushIfFree(m.x + dx, m.y - 1, dz, 3, zBias);
      }
    }
    if (h <= box.maxZ) {
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          pushIfFree(m.x + dx, m.y + dy, h, 4, preferUnderground ? 2.2 : 0.9);
        }
      }
    }
    return out;
  }
  function routeWire3D(a, b, w, powerNet, preferUnderground, machineOcc, pipeOcc, sizeOf, box, strict) {
    const starts = portCandidates(a, sizeOf, machineOcc, preferUnderground, box);
    const goalList = portCandidates(b, sizeOf, machineOcc, preferUnderground, box);
    if (!starts.length || !goalList.length) return null;
    const goalSet = new Set(goalList.map((g) => vkey(g.cell[0], g.cell[1], g.cell[2])));
    const sb = sizeOf(b);
    const gcx = b.x + (sb.w - 1) / 2;
    const gcy = b.y + (sb.d - 1) / 2;
    const gcz = preferUnderground ? -1 : 0;
    const heur = (x, y, z) => Math.abs(x - gcx) + Math.abs(y - gcy) + Math.abs(z - gcz) * 1.1;
    const distAB = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const maxCost = Math.max(2.6 * distAB + 30, 24);
    const gScore = /* @__PURE__ */ new Map();
    const came = /* @__PURE__ */ new Map();
    const nodePos = /* @__PURE__ */ new Map();
    const heap = new MinHeap();
    for (const st of starts) {
      const [sx, sy, sz] = st.cell;
      const occ = pipeOcc.get(vkey(sx, sy, sz));
      const blockedByPipe = occ && !canShareVoxel(occ, w, powerNet);
      if (blockedByPipe && strict) continue;
      const initG = st.bias + (blockedByPipe ? 14 : 0);
      const sk = stateKey(sx, sy, sz, st.dir);
      if (initG < (gScore.get(sk) ?? Infinity)) {
        gScore.set(sk, initG);
        nodePos.set(sk, [sx, sy, sz]);
        heap.push({ x: sx, y: sy, z: sz, d: st.dir, g: initG, f: initG + heur(sx, sy, sz) });
      }
    }
    let endKey = -1;
    let expansions = 0;
    const maxExpansions = strict ? 8e3 : 4e3;
    while (heap.size && expansions++ < maxExpansions) {
      const cur2 = heap.pop();
      const ck = stateKey(cur2.x, cur2.y, cur2.z, cur2.d);
      if (cur2.g > (gScore.get(ck) ?? Infinity)) continue;
      if (goalSet.has(vkey(cur2.x, cur2.y, cur2.z))) {
        endKey = ck;
        break;
      }
      if (cur2.g > maxCost) continue;
      for (let d = 0; d < 6; d++) {
        if (d === OPP[cur2.d]) continue;
        const [dx, dy, dz] = DIRS[d];
        const nx = cur2.x + dx, ny = cur2.y + dy, nz = cur2.z + dz;
        if (nx < box.minX || nx > box.maxX || ny < box.minY || ny > box.maxY || nz < box.minZ || nz > box.maxZ) continue;
        const vk = vkey(nx, ny, nz);
        if (machineOcc.has(vk)) continue;
        const occ = pipeOcc.get(vk);
        let collisionCost = 0;
        if (occ) {
          if (canShareVoxel(occ, w, powerNet)) {
            collisionCost = -0.35;
          } else {
            if (strict) continue;
            collisionCost = 18;
          }
        }
        const turnCost = d === cur2.d ? 0 : d >= 4 || cur2.d >= 4 ? 0.85 : 0.45;
        let zBias = 0;
        if (preferUnderground) {
          zBias = nz === -1 ? 0 : nz === -2 ? 0.25 : nz === -3 ? 0.55 : 1.5 + nz * 0.6;
        } else {
          if (nz === 0) zBias = 0;
          else if (nz === 1) zBias = w.medium === "power" ? 0.35 : 0.55;
          else if (nz === -1) zBias = w.medium === "fluid" ? 0.28 : 0.4;
          else if (nz === -2) zBias = 0.65;
          else if (nz === 2) zBias = 1.15;
          else zBias = 1.1;
        }
        const nextG = cur2.g + 1 + turnCost + zBias + collisionCost;
        const nk = stateKey(nx, ny, nz, d);
        if (nextG < (gScore.get(nk) ?? Infinity)) {
          gScore.set(nk, nextG);
          came.set(nk, ck);
          nodePos.set(nk, [nx, ny, nz]);
          heap.push({ x: nx, y: ny, z: nz, d, g: nextG, f: nextG + heur(nx, ny, nz) });
        }
      }
    }
    if (endKey < 0) return null;
    const cells = [];
    let cur = endKey;
    while (cur !== void 0) {
      const p = nodePos.get(cur);
      if (p) cells.push(p);
      cur = came.get(cur);
    }
    cells.reverse();
    return simplify3D(cells);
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
    const byId = /* @__PURE__ */ new Map();
    const machineOcc = /* @__PURE__ */ new Set();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const m of state.machines) {
      byId.set(m.id, m);
      const s = sizeOf(m);
      const w = s.w, d = s.d, h = s.h ?? 1;
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < d; dy++) {
          for (let dz = 0; dz < h; dz++) {
            machineOcc.add(vkey(m.x + dx, m.y + dy, dz));
          }
        }
      }
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + w);
      maxY = Math.max(maxY, m.y + d);
    }
    if (!isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 16;
      maxY = 16;
    }
    const box = {
      minX: minX - 5,
      maxX: maxX + 5,
      minY: minY - 5,
      maxY: maxY + 5,
      minZ: MIN_Z,
      maxZ: MAX_Z
    };
    const powerNets = buildPowerNets(state.wires);
    const pipeOcc = /* @__PURE__ */ new Map();
    const paths = {};
    const sorted = [...state.wires].sort((p, q) => {
      const ap = byId.get(p.a), bp = byId.get(p.b);
      const aq = byId.get(q.a), bq = byId.get(q.b);
      const dp = ap && bp ? Math.abs(ap.x - bp.x) + Math.abs(ap.y - bp.y) : 0;
      const dq = aq && bq ? Math.abs(aq.x - bq.x) + Math.abs(aq.y - bq.y) : 0;
      if (dp !== dq) return dp - dq;
      return p.id.localeCompare(q.id);
    });
    let totalVoxels = 0;
    let elevatedWires = 0;
    let collisions = 0;
    let fallbackWires = 0;
    for (const w of sorted) {
      const a = byId.get(w.a), b = byId.get(w.b);
      if (!a || !b) {
        paths[w.id] = [];
        continue;
      }
      const pNet = powerNets.get(w.id);
      const preferUnderground = (w.level ?? 0) < 0;
      let path = routeWire3D(a, b, w, pNet, preferUnderground, machineOcc, pipeOcc, sizeOf, box, true);
      if (!path) {
        path = routeWire3D(a, b, w, pNet, preferUnderground, machineOcc, pipeOcc, sizeOf, box, false);
        fallbackWires++;
      }
      if (!path) {
        const sa = sizeOf(a), sb = sizeOf(b);
        const ax = a.x + Math.floor(sa.w / 2), ay = a.y + Math.floor(sa.d / 2);
        const bx = b.x + Math.floor(sb.w / 2), by = b.y + Math.floor(sb.d / 2);
        path = simplify3D([[ax, ay, -1], [ax, ay, MIN_Z], [bx, ay, MIN_Z], [bx, by, MIN_Z], [bx, by, -1]]);
      }
      paths[w.id] = path;
      let isElevated = false;
      walkVoxels(path, (x, y, z) => {
        totalVoxels++;
        if (z !== 0) isElevated = true;
        const vk = vkey(x, y, z);
        const prev = pipeOcc.get(vk);
        if (prev) {
          if (canShareVoxel(prev, w, pNet)) {
            prev.endpoints.add(w.a);
            prev.endpoints.add(w.b);
          } else {
            collisions++;
          }
        } else {
          pipeOcc.set(vk, { medium: w.medium, powerNet: pNet, endpoints: /* @__PURE__ */ new Set([w.a, w.b]) });
        }
      });
      if (isElevated) elevatedWires++;
    }
    return {
      paths,
      metrics: { totalVoxels, elevatedWires, collisions, fallbackWires }
    };
  }
  function loadImg(url) {
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
  function itemTexUrl(bridge, itemId) {
    const icon = bridge.ITEMS[itemId]?.icon;
    if (!icon || !bridge.assetURL) return "";
    return bridge.assetURL(icon) || "";
  }
  function drawHostTile(ctx, img, T, half = "left") {
    const w = img.naturalWidth || 16;
    const h = img.naturalHeight || 16;
    if (h > w && w <= 64 && h % w === 0) {
      ctx.drawImage(img, 0, 0, w, w, 0, 0, T, T);
    } else if (w === 2 * h && h <= 64) {
      const sx = half === "right" ? h : 0;
      ctx.drawImage(img, sx, 0, h, h, 0, 0, T, T);
    } else {
      ctx.drawImage(img, 0, 0, w, h, 0, 0, T, T);
    }
  }
  function isUsableBlockFace(img) {
    if (!img) return false;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (w <= 0 || h <= 0) return false;
    if (w === h && w <= 64) return true;
    if (w <= 32 && h > w && h % w === 0) return true;
    if (w === 2 * h && h <= 32) return true;
    return false;
  }
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed;
    return () => {
      a |= 0;
      a = a + 1831565813 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const BASE_HOST_ITEMS = [
    "bronzeHull",
    "bronzeBrickHull",
    "bronzeCasing",
    "bronzeFirebox",
    "steelHull",
    "steelCasing",
    "steelMultiCasing",
    "ulvHull",
    "lvHull",
    "lvCasing",
    "mvHull",
    "mvCasing",
    "hvAssembler",
    // 仅取其 HV 机壳色调兜底
    "cokeCasing",
    "firebrickCasing",
    "searedCasing",
    "smeltery",
    "blockPlascrete",
    "cleanroom",
    "casingHeatProof",
    "casingCoilCupronickel",
    "casingCoilKanthal",
    "casingCoilNichrome",
    "rcTank_iron_3x4",
    "rcTank_steel_3x4",
    "rcTank_aluminium_3x4",
    "rcTank_stainless_3x4",
    "chest",
    "plank",
    "obsidian",
    "portal",
    "stonebrick",
    "glassTank",
    "mod_IronTanks_goldTank_0",
    "bronzePipeMedium",
    "itemPipe",
    "tinWire4",
    "copperWire2"
  ];
  class HostAtlasManager {
    constructor(bridge) {
      this.bridge = bridge;
      this.atlas = Atlas.createDynamic(32, 32);
      this.paintProceduralBasics();
    }
    atlas;
    imgCache = /* @__PURE__ */ new Map();
    registeredTypes = /* @__PURE__ */ new Set();
    paintProceduralBasics() {
      const a = this.atlas;
      a.putTile("__white", (c, T) => {
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, T, T);
      });
      a.putTile("platform_tile", (c, T) => {
        const s = T / 16;
        const r = rng(hash("platform_tile"));
        c.fillStyle = "#242a33";
        c.fillRect(0, 0, T, T);
        for (let i = 0; i < 26; i++) {
          c.fillStyle = r() > 0.5 ? "#2c3340" : "#1d222a";
          c.fillRect(Math.floor(r() * 16) * s, Math.floor(r() * 16) * s, s, s);
        }
        c.fillStyle = "#39414f";
        c.fillRect(0, 0, T, s);
        c.fillStyle = "#333b48";
        c.fillRect(0, 0, s, T);
        c.fillStyle = "#191d24";
        c.fillRect(T - s, 0, s, T);
        c.fillStyle = "#161a20";
        c.fillRect(0, T - s, T, s);
        c.fillStyle = "#454e5e";
        c.fillRect(2 * s, 2 * s, s, s);
        c.fillStyle = "#3a4250";
        c.fillRect(13 * s, 2 * s, s, s);
      });
      a.putTile("bbf_chimney", (c, T) => {
        const s = T / 16;
        c.fillStyle = "#2a201c";
        c.fillRect(0, 0, T, T);
        c.fillStyle = "#120d0b";
        c.fillRect(2 * s, 2 * s, 12 * s, 12 * s);
        c.fillStyle = "#080605";
        c.fillRect(4 * s, 4 * s, 8 * s, 8 * s);
      });
      a.putTile("bbf_chimney_active", (c, T) => {
        const s = T / 16;
        c.fillStyle = "#3a2218";
        c.fillRect(0, 0, T, T);
        c.fillStyle = "#9a3610";
        c.fillRect(2 * s, 2 * s, 12 * s, 12 * s);
        c.fillStyle = "#e87820";
        c.fillRect(4 * s, 4 * s, 8 * s, 8 * s);
        c.fillStyle = "#ffd058";
        c.fillRect(6 * s, 6 * s, 4 * s, 4 * s);
      });
    }
    async fetchItemImg(itemId) {
      if (this.imgCache.has(itemId)) return this.imgCache.get(itemId) ?? null;
      const url = itemTexUrl(this.bridge, itemId);
      const img = url ? await loadImg(url) : null;
      this.imgCache.set(itemId, img);
      return img;
    }
    putFromItem(tileKey, itemId, fallbackColor, half = "left") {
      const img = this.imgCache.get(itemId) ?? null;
      this.atlas.putTile(tileKey, (c, T) => {
        c.fillStyle = fallbackColor;
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(img)) drawHostTile(c, img, T, half);
      });
    }
    /** 初始化基础机壳、多方块建材与管道贴图（全部来自 GTIdle 同源） */
    async initBase() {
      await Promise.all(BASE_HOST_ITEMS.map((id) => this.fetchItemImg(id)));
      const a = this.atlas;
      this.putFromItem("casing:ulv:side", "ulvHull", "#7e7e86");
      this.putFromItem("casing:bronze:side", "bronzeHull", "#c27a36");
      this.putFromItem("casing:bronze_bricks:side", "bronzeBrickHull", "#b46e32");
      this.putFromItem("casing:steel:side", "steelHull", "#84909e");
      this.putFromItem("casing:lv:side", "lvHull", "#a8b0bc");
      this.putFromItem("casing:mv:side", "mvHull", "#c8803c");
      a.putTile("casing:hv:side", (c, T) => {
        const steel = this.imgCache.get("steelHull");
        c.fillStyle = "#c8a84a";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(steel)) {
          drawHostTile(c, steel, T);
          c.fillStyle = "rgba(225, 195, 78, 0.35)";
          c.fillRect(0, 0, T, T);
        }
      });
      for (const tier of ["ulv", "bronze", "bronze_bricks", "steel", "lv", "mv", "hv"]) {
        a.alias(`casing:${tier}:top`, `casing:${tier}:side`);
      }
      const pipeSpecs = [
        ["pipe:item", "bronzePipeMedium", "#c89b44"],
        ["pipe:fluid", "steelCasing", "#8ea6b8"],
        ["pipe:power", "obsidian", "#383842"]
      ];
      for (const [k, itemId, fb] of pipeSpecs) {
        const img = this.imgCache.get(itemId) ?? null;
        a.putTile(k, (c, T) => {
          c.fillStyle = fb;
          c.fillRect(0, 0, T, T);
          if (isUsableBlockFace(img)) {
            drawHostTile(c, img, T);
            c.fillStyle = "rgba(255,255,255,0.22)";
            c.fillRect(0, 0, T, T);
          }
        });
      }
      this.putFromItem("mb:brickBlast:body", "firebrickCasing", "#9a6648");
      a.putTile("mb:brickBlast:ctrl", (c, T) => {
        const brick = this.imgCache.get("firebrickCasing");
        c.fillStyle = "#9a6648";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
        const s = T / 16;
        c.fillStyle = "#2a221e";
        c.fillRect(3 * s, 4 * s, 10 * s, 9 * s);
        c.fillStyle = "#181412";
        c.fillRect(4 * s, 5 * s, 8 * s, 7 * s);
      });
      a.putTile("mb:brickBlast:ctrl:active", (c, T) => {
        const brick = this.imgCache.get("firebrickCasing");
        c.fillStyle = "#9a6648";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
        const s = T / 16;
        c.fillStyle = "#2a221e";
        c.fillRect(3 * s, 4 * s, 10 * s, 9 * s);
        c.fillStyle = "#d45a1e";
        c.fillRect(4 * s, 6 * s, 8 * s, 6 * s);
        c.fillStyle = "#ffd258";
        c.fillRect(5 * s, 8 * s, 6 * s, 3 * s);
      });
      this.putFromItem("mb:cokeOven:body", "cokeCasing", "#7a523c");
      a.putTile("mb:cokeOven:ctrl", (c, T) => {
        const brick = this.imgCache.get("cokeCasing");
        c.fillStyle = "#7a523c";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
        const s = T / 16;
        c.fillStyle = "#261e1a";
        c.fillRect(4 * s, 4 * s, 8 * s, 9 * s);
        c.fillStyle = "#403430";
        c.fillRect(5 * s, 5 * s, 6 * s, 7 * s);
      });
      a.putTile("mb:cokeOven:ctrl:active", (c, T) => {
        const brick = this.imgCache.get("cokeCasing");
        c.fillStyle = "#7a523c";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
        const s = T / 16;
        c.fillStyle = "#261e1a";
        c.fillRect(4 * s, 4 * s, 8 * s, 9 * s);
        c.fillStyle = "#e06424";
        c.fillRect(5 * s, 6 * s, 6 * s, 6 * s);
      });
      this.putFromItem("mb:smeltery:body", "searedCasing", "#404248");
      this.putFromItem("mb:smeltery:ctrl", "smeltery", "#504a46");
      this.putFromItem("mb:ebf_cupronickel:body", "casingHeatProof", "#666b74");
      this.putFromItem("mb:ebf_cupronickel:coil", "casingCoilCupronickel", "#b06438");
      this.putFromItem("mb:ebf_cupronickel:ctrl", "lvElectricFurnace", "#788290");
      this.putFromItem("mb:ebf_kanthal:body", "casingHeatProof", "#666b74");
      this.putFromItem("mb:ebf_kanthal:coil", "casingCoilKanthal", "#c8a858");
      this.putFromItem("mb:ebf_kanthal:ctrl", "mvElectricFurnace", "#c8803c");
      this.putFromItem("mb:ebf_nichrome:body", "casingHeatProof", "#666b74");
      this.putFromItem("mb:ebf_nichrome:coil", "casingCoilNichrome", "#96a8be");
      this.putFromItem("mb:ebf_nichrome:ctrl", "casingHeatProof", "#c8a84a");
      this.putFromItem("mb:cleanroom:body", "blockPlascrete", "#dce2ea");
      this.putFromItem("mb:cleanroom:ctrl", "cleanroom", "#cfd8e4");
      this.putFromItem("mb:hpSteamGrinder:body", "bronzeCasing", "#c27a36");
      this.putFromItem("mb:hpSteamGrinder:ctrl", "bronzeFirebox", "#b46228");
      for (const [key, itemId, fb] of [
        ["rcTank_iron", "rcTank_iron_3x4", "#9aa2ac"],
        ["rcTank_steel", "rcTank_steel_3x4", "#5c6672"],
        ["rcTank_aluminium", "rcTank_aluminium_3x4", "#a4c2d8"],
        ["rcTank_stainless", "rcTank_stainless_3x4", "#c8d2dc"]
      ]) {
        this.putFromItem(`mb:${key}:body`, itemId, fb, "left");
        this.putFromItem(`mb:${key}:ctrl`, itemId, fb, "right");
      }
      this.putFromItem("mb:collector:body", "plank", "#9a7446");
      this.putFromItem("mb:collector:ctrl", "bronzeHull", "#b47438");
      this.putFromItem("m:portal:side", "obsidian", "#1c1428");
      this.putFromItem("m:portal:top", "obsidian", "#1c1428");
      a.putTile("m:portal:front", (c, T) => {
        const ob = this.imgCache.get("obsidian");
        const pt = this.imgCache.get("portal");
        c.fillStyle = "#1c1428";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(ob)) drawHostTile(c, ob, T);
        const pad = Math.round(T * 0.18);
        if (isUsableBlockFace(pt)) {
          c.drawImage(pt, 0, 0, pt.naturalWidth, pt.naturalWidth, pad, pad, T - pad * 2, T - pad * 2);
        } else {
          c.fillStyle = "#8b32d8";
          c.fillRect(pad, pad, T - pad * 2, T - pad * 2);
        }
      });
      this.putFromItem("m:gardenPortal:side", "obsidian", "#1c1428");
      this.putFromItem("m:gardenPortal:top", "obsidian", "#1c1428");
      a.putTile("m:gardenPortal:front", (c, T) => {
        const ob = this.imgCache.get("obsidian");
        c.fillStyle = "#1c1428";
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(ob)) drawHostTile(c, ob, T);
        const pad = Math.round(T * 0.16);
        c.fillStyle = "#288a4c";
        c.fillRect(pad, pad, T - pad * 2, T - pad * 2);
        c.fillStyle = "#4ad07e";
        c.fillRect(pad + 3, pad + 3, T - (pad + 3) * 2, T - (pad + 3) * 2);
      });
    }
    /** 按需为当前维度出现的所有 GTIdle 设备/容器类型动态注册贴图（返回是否有新增瓦片需要同步 GPU） */
    async ensureTypes(gtTypes) {
      const fresh = gtTypes.filter((t) => !this.registeredTypes.has(t));
      if (!fresh.length) return false;
      await Promise.all(fresh.map((t) => this.fetchItemImg(t)));
      const a = this.atlas;
      let added = false;
      for (const type of fresh) {
        this.registeredTypes.add(type);
        if (type === "portal" || type === "gardenPortal") continue;
        const img = this.imgCache.get(type) ?? null;
        const itemDef = this.bridge.ITEMS[type];
        const sideKey = this.pickSideCasingKey(type, itemDef);
        if (isUsableBlockFace(img)) {
          a.putTile(`m:${type}:front`, (c, T) => {
            const isGlass = /tank|glass/i.test(type);
            c.fillStyle = isGlass ? "#263442" : "#4a4f58";
            c.fillRect(0, 0, T, T);
            drawHostTile(c, img, T);
          });
          if (/chest/i.test(type)) {
            a.putTile(`m:${type}:side`, (c, T) => {
              drawHostTile(c, img, T);
              const s = T / 16;
              c.fillStyle = "#9c6e2c";
              c.fillRect(7 * s, 5 * s, 2 * s, 3 * s);
            });
            a.putTile(`m:${type}:top`, (c, T) => {
              const pl = this.imgCache.get("plank");
              c.fillStyle = "#a4722e";
              c.fillRect(0, 0, T, T);
              if (isUsableBlockFace(pl)) {
                drawHostTile(c, pl, T);
                c.fillStyle = "rgba(130, 82, 24, 0.28)";
                c.fillRect(0, 0, T, T);
              }
              const s = T / 16;
              c.strokeStyle = "#3c2a14";
              c.lineWidth = s * 1.5;
              c.strokeRect(s * 0.75, s * 0.75, T - s * 1.5, T - s * 1.5);
            });
          } else if (/drawer/i.test(type)) {
            this.putFromItem(`m:${type}:side`, "plank", "#9a7446");
            a.alias(`m:${type}:top`, `m:${type}:side`);
          } else if (/tank|glass/i.test(type)) {
            a.alias(`m:${type}:side`, `m:${type}:front`);
            a.alias(`m:${type}:top`, `m:${type}:front`);
          } else {
            a.alias(`m:${type}:side`, sideKey);
            a.alias(`m:${type}:top`, sideKey);
          }
          added = true;
        }
      }
      return added;
    }
    pickSideCasingKey(type, def) {
      const low = type.toLowerCase();
      const v = def?.voltage ?? 0;
      if (v >= 512 || low.startsWith("hv")) return "casing:hv:side";
      if (v >= 128 || low.startsWith("mv")) return "casing:mv:side";
      if (v >= 32 || low.startsWith("lv") || low === "assembler" || low === "turbine") return "casing:lv:side";
      if (/boiler|smelter|macerator|compressor|extractor|bronze/i.test(low)) return "casing:bronze:side";
      if (/steel/i.test(low)) return "casing:steel:side";
      if (/furnace|stone|cauldron/i.test(low)) return "casing:ulv:side";
      return "casing:lv:side";
    }
  }
  function hostTileKeyFor(gtType) {
    if (gtType === "brickBlast") return { tileKey: "brickBlast", multiblock: true };
    if (gtType === "cokeOven") return { tileKey: "cokeOven", multiblock: true };
    if (gtType === "smeltery") return { tileKey: "smeltery", multiblock: true };
    if (gtType === "cleanroom") return { tileKey: "cleanroom", multiblock: true };
    if (gtType === "hpSteamGrinder" || gtType === "steamGrinder") return { tileKey: "hpSteamGrinder", multiblock: true };
    if (gtType === "collector") return { tileKey: "collector", multiblock: true };
    if (gtType === "mvBlastFurnace") return { tileKey: "ebf_cupronickel", multiblock: true, coilKey: "mb:ebf_cupronickel:coil" };
    if (gtType === "mvKanthalBlastFurnace" || gtType === "hvKanthalBlastFurnace") {
      return { tileKey: "ebf_kanthal", multiblock: true, coilKey: "mb:ebf_kanthal:coil" };
    }
    if (gtType === "hvBlastFurnace") return { tileKey: "ebf_nichrome", multiblock: true, coilKey: "mb:ebf_nichrome:coil" };
    if (gtType.startsWith("rcTank_steel")) return { tileKey: "rcTank_steel", multiblock: true };
    if (gtType.startsWith("rcTank_aluminium")) return { tileKey: "rcTank_aluminium", multiblock: true };
    if (gtType.startsWith("rcTank_stainless")) return { tileKey: "rcTank_stainless", multiblock: true };
    if (gtType.startsWith("rcTank_")) return { tileKey: "rcTank_iron", multiblock: true };
    return { tileKey: gtType };
  }
  const USERSCRIPT_CSS = `
.gt3d-fab {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 99990;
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
.gt3d-fab b { color: #e0a13c; }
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
  grid-template-columns: 230px 1fr 310px;
  grid-template-rows: 44px 1fr 56px;
  grid-template-areas:
    "top top top"
    "left stage right"
    "bottom bottom bottom";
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

.gt3d-left, .gt3d-right {
  background: #14181e;
  border-right: 1px solid #262d38;
  overflow-y: auto;
  padding: 10px;
}
.gt3d-right { border-right: none; border-left: 1px solid #262d38; }
.gt3d-title {
  font-size: 10.5px;
  letter-spacing: 0.16em;
  color: #7e8798;
  text-transform: uppercase;
  margin: 4px 0 7px;
}
.gt3d-minimap {
  width: 100%;
  height: auto;
  border: 1px solid #262d38;
  border-radius: 4px;
  background: #080a0d;
  cursor: pointer;
}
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
}
.gt3d-gl { display: block; width: 100%; height: 100%; }
.gt3d-badge {
  position: absolute;
  left: 12px;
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

.gt3d-modal-back {
  position: fixed;
  inset: 0;
  z-index: 99998;
  background: rgba(5, 8, 12, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
}
.gt3d-modal {
  width: min(560px, 92vw);
  max-height: 82vh;
  background: #141920;
  border: 1px solid #303d4d;
  border-radius: 8px;
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #dbe3ee;
}
.gt3d-modal-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  background: linear-gradient(180deg, #1b222c, #141920);
  border-bottom: 1px solid #26303d;
}
.gt3d-modal-head img { width: 28px; height: 28px; image-rendering: pixelated; }
.gt3d-modal-title { font-size: 15px; font-weight: 650; }
.gt3d-modal-body { padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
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
`;
  const ZOOMS = [0.25, 0.5, 1, 2];
  const LAYOUT_STORAGE_PREFIX = "gtidle3d.pos3d.v1.";
  class GtIdle3DWidget {
    constructor(bridge) {
      this.bridge = bridge;
      this.mountStyles();
      this.mountDOM();
      this.bindEvents();
      this.currentDim = bridge.ui?.dim || "overworld";
    }
    hostAtlas = null;
    renderer = null;
    scene = null;
    paths = {};
    routeMetrics = { totalVoxels: 0, elevatedWires: 0, collisions: 0, fallbackWires: 0 };
    routeMs = 0;
    rootEl;
    fabEl;
    canvasEl;
    minimapEl;
    inspectorEl;
    hubsEl;
    statPowerEl;
    statMetaEl;
    badgeEl;
    toastsEl;
    dimsEl;
    zoomLabelEl;
    open = false;
    mode = "select";
    wireKind = "item";
    layoutMode = "preserve";
    currentDim = "overworld";
    selectedId = null;
    movingId = null;
    wireSourceId = null;
    modalNodeId = null;
    modalEl = null;
    hoverCell = null;
    ghost = /* @__PURE__ */ new Set();
    needsRebuild = true;
    pathsDirty = true;
    lastBuild = 0;
    lastSync = 0;
    lastTopologySig = "";
    lastInspectorSig = "";
    lastHubsSig = "";
    modalBuiltForId = null;
    lastModalItemsSig = "";
    raf = 0;
    dragging = false;
    moved = false;
    dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
    toasts = [];
    mountStyles() {
      if (document.getElementById("gt3d-style")) return;
      const style = document.createElement("style");
      style.id = "gt3d-style";
      style.textContent = USERSCRIPT_CSS;
      document.head.appendChild(style);
    }
    mountDOM() {
      const fab = document.createElement("button");
      fab.className = "gt3d-fab";
      fab.id = "gt3d-fab";
      fab.innerHTML = "<b>3D</b> 工厂视图 <kbd>F9</kbd>";
      fab.addEventListener("click", () => void this.toggle());
      document.body.appendChild(fab);
      this.fabEl = fab;
      const shell = document.createElement("div");
      shell.className = "gt3d-shell";
      shell.id = "gt3d-shell";
      shell.innerHTML = `
      <header class="gt3d-top">
        <div class="gt3d-brand">GT<span>IDLE</span> 3D <em>OVERLAY</em></div>
        <div class="gt3d-stat" id="gt3d-stat-power">加载中…</div>
        <div class="gt3d-stat" id="gt3d-stat-meta">—</div>
        <div class="gt3d-spacer"></div>
        <button class="gt3d-btn" id="gt3d-btn-sync" title="强制重新同步 GTIdle 状态">同步</button>
        <button class="gt3d-btn danger" id="gt3d-btn-close">返回 2D <kbd>F9</kbd></button>
      </header>

      <aside class="gt3d-left">
        <div class="gt3d-title">区块小地图</div>
        <canvas class="gt3d-minimap" id="gt3d-minimap" width="210" height="210"></canvas>
        <div class="gt3d-hint">左键拖拽平移 · 滚轮缩放 · 双击机器开详情窗 · U 键透视夹层</div>
        <div class="gt3d-title">高扇出枢纽 / 异常</div>
        <div class="gt3d-list" id="gt3d-hubs"></div>
      </aside>

      <main class="gt3d-stage">
        <canvas class="gt3d-gl" id="gt3d-gl"></canvas>
        <div class="gt3d-badge" id="gt3d-badge">选择模式</div>
        <div class="gt3d-toasts" id="gt3d-toasts"></div>
      </main>

      <aside class="gt3d-right" id="gt3d-inspector">
        <div class="gt3d-hint">点击任意机器查看实时缓冲与连线，或按 4 移动机器、按 3 拉线</div>
      </aside>

      <footer class="gt3d-bottom">
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-mode="select">选择 <kbd>1</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="wire">连线 <kbd>3</kbd></button>
          <button class="gt3d-btn" data-gt3d-mode="move">移动 <kbd>4</kbd></button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group" id="gt3d-wire-kinds" style="display:none">
          <button class="gt3d-btn active" data-gt3d-wkind="item">物品管</button>
          <button class="gt3d-btn" data-gt3d-wkind="pipe">流体管</button>
          <button class="gt3d-btn" data-gt3d-wkind="wire">电缆</button>
        </div>
        <div class="gt3d-group" id="gt3d-dims"></div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn active" data-gt3d-layout="preserve" title="按原版 2D 卡片方位映射，并保留手动移动坐标">保形</button>
          <button class="gt3d-btn" data-gt3d-layout="topology" title="按拓扑分层 + 弹簧松弛重排并覆盖当前维度 3D 坐标">拓扑重排</button>
          <button class="gt3d-btn" id="gt3d-btn-reset-pos" title="清除本维度保存的 3D 手动位置">重置位置</button>
        </div>
        <div class="gt3d-spacer"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn ov-active" data-gt3d-ov="normal">常规</button>
          <button class="gt3d-btn" data-gt3d-ov="power">电力</button>
          <button class="gt3d-btn" data-gt3d-ov="fluid">流体</button>
          <button class="gt3d-btn" data-gt3d-ov="item">物流</button>
        </div>
        <div class="gt3d-sep"></div>
        <div class="gt3d-group">
          <button class="gt3d-btn" id="gt3d-zout">−</button>
          <span class="gt3d-sub" id="gt3d-zlabel" style="width:36px;text-align:center">0.5×</span>
          <button class="gt3d-btn" id="gt3d-zin">+</button>
        </div>
      </footer>
    `;
      document.body.appendChild(shell);
      this.rootEl = shell;
      this.canvasEl = shell.querySelector("#gt3d-gl");
      this.minimapEl = shell.querySelector("#gt3d-minimap");
      this.inspectorEl = shell.querySelector("#gt3d-inspector");
      this.hubsEl = shell.querySelector("#gt3d-hubs");
      this.statPowerEl = shell.querySelector("#gt3d-stat-power");
      this.statMetaEl = shell.querySelector("#gt3d-stat-meta");
      this.badgeEl = shell.querySelector("#gt3d-badge");
      this.toastsEl = shell.querySelector("#gt3d-toasts");
      this.dimsEl = shell.querySelector("#gt3d-dims");
      this.zoomLabelEl = shell.querySelector("#gt3d-zlabel");
    }
    bindEvents() {
      this.rootEl.querySelector("#gt3d-btn-close").addEventListener("click", () => this.close());
      this.rootEl.querySelector("#gt3d-btn-sync").addEventListener("click", () => {
        this.rebuildFromLive(false);
        this.toast("已从 GTIdle 实时同步", "ok");
      });
      this.rootEl.querySelector("#gt3d-btn-reset-pos").addEventListener("click", () => {
        localStorage.removeItem(LAYOUT_STORAGE_PREFIX + this.currentDim);
        this.rebuildFromLive(true);
        this.toast("已重置本维度 3D 坐标", "info");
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
      this.rootEl.querySelectorAll("[data-gt3d-layout]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.layoutMode = btn.dataset.gt3dLayout;
          this.rootEl.querySelectorAll("[data-gt3d-layout]").forEach((b) => b.classList.toggle("active", b === btn));
          localStorage.removeItem(LAYOUT_STORAGE_PREFIX + this.currentDim);
          this.rebuildFromLive(true);
          this.savePositions3D();
          this.toast(this.layoutMode === "topology" ? "已按拓扑重排缩短管线" : "已切换为保形 2D 方位", "ok");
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
      this.canvasEl.addEventListener("pointerdown", (e) => this.onDown(e));
      this.canvasEl.addEventListener("dblclick", (e) => this.onDblClick(e));
      this.canvasEl.addEventListener("pointermove", (e) => this.onMove(e));
      window.addEventListener("pointerup", (e) => this.onUp(e));
      this.canvasEl.addEventListener("contextmenu", (e) => e.preventDefault());
      this.canvasEl.addEventListener("wheel", (e) => {
        if (!this.open || !this.renderer) return;
        e.preventDefault();
        const i = ZOOMS.indexOf(this.renderer.zoom);
        const next = e.deltaY < 0 ? Math.min(ZOOMS.length - 1, i + 1) : Math.max(0, i - 1);
        const z = ZOOMS[next === -1 ? 1 : next];
        const before = this.renderer.pickCell(e.clientX, e.clientY);
        this.renderer.zoom = z;
        this.renderer.resize();
        this.renderer.updateCamera();
        const after = this.renderer.pickCell(e.clientX, e.clientY);
        if (before && after) {
          this.renderer.center[0] += before.x - after.x;
          this.renderer.center[1] += before.y - after.y;
        }
        this.zoomLabelEl.textContent = `${z}×`;
        this.needsRebuild = true;
      }, { passive: false });
      this.minimapEl.addEventListener("pointerdown", (e) => {
        if (!this.renderer || !this.scene) return;
        const rect2 = this.minimapEl.getBoundingClientRect();
        const { x0, y0, span } = this.mapBounds();
        this.renderer.center = [
          x0 + (e.clientX - rect2.left) / rect2.width * span,
          y0 + (e.clientY - rect2.top) / rect2.height * span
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
        if (!this.open) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
        if (e.key === "1") this.setMode("select");
        else if (e.key === "3") this.setMode("wire");
        else if (e.key === "4") this.setMode("move");
        else if (e.key === "u" || e.key === "U") {
          if (!this.renderer) return;
          this.renderer.mezzanine = !this.renderer.mezzanine;
          this.needsRebuild = true;
          this.toast(this.renderer.mezzanine ? "夹层透视：开（查看地下 3 层管网）" : "夹层透视：关", "info");
        } else if (e.key === "Escape") {
          if (this.modalNodeId) {
            this.closeNodeModal();
          } else if (this.movingId || this.wireSourceId) {
            this.movingId = null;
            this.wireSourceId = null;
            this.renderer?.setCursor(null);
            this.refreshInspector(true);
            this.needsRebuild = true;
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
      if (this.open) this.close();
      else await this.show();
    }
    async show() {
      this.open = true;
      this.rootEl.classList.add("open");
      this.fabEl.style.display = "none";
      if (!this.hostAtlas) {
        this.hostAtlas = new HostAtlasManager(this.bridge);
        await this.hostAtlas.initBase();
      }
      if (!this.renderer) {
        this.renderer = new Renderer(this.canvasEl, this.hostAtlas.atlas);
      }
      this.currentDim = this.bridge.ui?.dim || this.currentDim || "overworld";
      this.rebuildFromLive(true);
      await this.syncHostTextures();
      this.startLoop();
    }
    close() {
      this.closeNodeModal();
      this.open = false;
      this.rootEl.classList.remove("open");
      this.fabEl.style.display = "";
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    }
    loadSavedPositions(dim) {
      try {
        const raw = localStorage.getItem(LAYOUT_STORAGE_PREFIX + dim);
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    }
    savePositions3D() {
      if (!this.scene) return;
      const out = {};
      for (const m of this.scene.state.machines) {
        out[m.id] = { x: m.x, y: m.y, rot: m.rot };
      }
      try {
        localStorage.setItem(LAYOUT_STORAGE_PREFIX + this.scene.dim, JSON.stringify(out));
      } catch {
      }
    }
    /** 从活体 GTIdle Game.state 重建场景并合并已保存的 3D 坐标 */
    rebuildFromLive(recenter) {
      const raw = this.bridge.Game.state;
      const scene = buildGtIdleScene(raw, this.currentDim, this.layoutMode);
      this.currentDim = scene.dim;
      const saved = this.loadSavedPositions(scene.dim);
      const savedKeys = Object.keys(saved);
      if (savedKeys.length) {
        const occupied = /* @__PURE__ */ new Set();
        for (const m of scene.state.machines) {
          const sp = scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
          const pos = saved[m.id];
          if (!pos) continue;
          let ok = true;
          for (let dx = 0; dx < sp.w && ok; dx++) {
            for (let dy = 0; dy < sp.d && ok; dy++) {
              if (occupied.has(`${pos.x + dx},${pos.y + dy}`)) ok = false;
            }
          }
          if (ok) {
            m.x = pos.x;
            m.y = pos.y;
            if (pos.rot !== void 0) m.rot = pos.rot;
            for (let dx = 0; dx < sp.w; dx++) {
              for (let dy = 0; dy < sp.d; dy++) occupied.add(`${m.x + dx},${m.y + dy}`);
            }
          }
        }
        for (const m of scene.state.machines) {
          const sp = scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
          for (const cx of [chunkOf(m.x), chunkOf(m.x + sp.w - 1)]) {
            for (const cy of [chunkOf(m.y), chunkOf(m.y + sp.d - 1)]) {
              const k = chunkKey(cx, cy);
              if (!scene.state.chunks.includes(k)) scene.state.chunks.push(k);
            }
          }
        }
        scene.stats = computeSceneStats(scene.state, scene.meta);
      }
      this.scene = scene;
      this.pathsDirty = true;
      this.lastTopologySig = this.topologySignature();
      this.computeRoutes();
      this.renderDimButtons();
      if (recenter) this.centerOnChunks();
      this.refreshHUD();
      this.refreshInspector(true);
      this.needsRebuild = true;
      void this.syncHostTextures();
    }
    /** 为当前维度出现的全部 GTIdle 类型动态加载同源贴图并上传到 GPU */
    async syncHostTextures() {
      if (!this.hostAtlas || !this.scene) return;
      const types = [...new Set(this.scene.state.machines.map((m) => m.type))];
      const changed = await this.hostAtlas.ensureTypes(types);
      if (changed && this.renderer) {
        this.renderer.syncTexture();
        this.needsRebuild = true;
      }
    }
    topologySignature() {
      const raw = this.bridge.Game.state;
      const dim = this.currentDim;
      const devs = raw.devices.filter((d) => d.deployed && d.dim === dim).map((d) => d.id).join(",");
      const conts = raw.containers.filter((c) => c.deployed && c.dim === dim).map((c) => c.id).join(",");
      const edges = raw.edges.map((e) => `${e.id}:${e.from}>${e.to}`).join(",");
      return `${dim}|${devs}|${conts}|${edges}`;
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
      for (const m of this.scene.state.machines) {
        const nm = this.scene.meta.get(m.id);
        if (!nm) continue;
        const d = devMap.get(m.id);
        if (d) {
          const s = (d.status ?? "").trim();
          m.status = d.paused ? "off" : d.active ? "running" : /运行|工作|发电|产汽|产出|采矿|冶炼|加工|抽水/.test(s) ? "running" : /缺电|无电|电压|跳闸|过载/.test(s) ? "no-power" : /等待|缺料|缺少|输入/.test(s) ? "no-input" : /满|堵/.test(s) ? "output-full" : "idle";
          m.progress = typeof d.progress === "number" ? d.progress : 0;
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
            nm.statusText = c.status || "储物";
            nm.items = {};
            for (const [k, v] of Object.entries(c.inventory ?? {})) if (v > 0) nm.items[k] = v;
            nm.fluids = {};
            for (const [k, v] of Object.entries(c.fluids ?? {})) if (v > 0) nm.fluids[k] = v;
          }
        }
      }
      this.refreshHUD();
      this.refreshInspector(false);
      if (this.modalNodeId) this.renderNodeModal();
    }
    resolveVisual(m) {
      if (!this.scene) return null;
      const nm = this.scene.meta.get(m.id);
      if (!nm) return null;
      const sp = nm.spec;
      const tk = hostTileKeyFor(nm.gtType);
      return {
        w: sp.w,
        d: sp.d,
        h: sp.h,
        tier: sp.tier,
        tileKey: tk.tileKey,
        multiblock: tk.multiblock ?? sp.multiblock,
        coilKey: tk.coilKey ?? sp.coilKey,
        isPowerNode: sp.category === "generator" || sp.tier >= 2,
        isFluidNode: /tank|boiler|turbine|pump|collector|fluid/i.test(nm.gtType),
        isChest: sp.category === "container"
      };
    }
    computeRoutes() {
      if (!this.scene || !this.pathsDirty) return;
      const t0 = performance.now();
      const sc = this.scene;
      const res = computePaths3D(sc.state, (m) => {
        const sp = sc.meta.get(m.id)?.spec;
        return { w: sp?.w ?? 1, d: sp?.d ?? 1, h: sp?.h ?? 1 };
      });
      this.paths = res.paths;
      this.routeMetrics = res.metrics;
      this.routeMs = +(performance.now() - t0).toFixed(1);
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
        }
        if (this.renderer && this.scene) {
          if (this.needsRebuild || now - this.lastBuild > 200) {
            this.computeRoutes();
            this.renderer.animFrame = Math.floor(now / 260) % 4;
            this.renderer.flowPhase = now / 900 % 1;
            this.renderer.selectedId = this.movingId ?? this.wireSourceId ?? this.selectedId;
            this.renderer.buildScene(this.scene.state, this.paths, this.ghost, (m) => this.resolveVisual(m));
            this.lastBuild = now;
            this.needsRebuild = false;
          }
          this.renderer.render(null);
          this.drawMinimap();
        }
      };
      this.raf = requestAnimationFrame(tick);
    }
    setMode(m) {
      this.mode = m;
      if (m !== "move") this.movingId = null;
      if (m !== "wire") this.wireSourceId = null;
      this.renderer?.setCursor(null);
      this.rootEl.querySelectorAll("[data-gt3d-mode]").forEach((b) => {
        b.classList.toggle("active", b.dataset.gt3dMode === m);
      });
      const wk = this.rootEl.querySelector("#gt3d-wire-kinds");
      wk.style.display = m === "wire" ? "flex" : "none";
      const labels = {
        select: "选择模式",
        move: "移动模式（点机器抓起，再点空地放下）",
        wire: "连线模式（点出口机器 → 点入口机器，调用原版 Game.connect）"
      };
      this.badgeEl.textContent = labels[m];
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
    stepZoom(dir) {
      if (!this.renderer) return;
      const i = ZOOMS.indexOf(this.renderer.zoom);
      const next = Math.max(0, Math.min(ZOOMS.length - 1, (i === -1 ? 1 : i) + dir));
      this.renderer.zoom = ZOOMS[next];
      this.zoomLabelEl.textContent = `${this.renderer.zoom}×`;
      this.needsRebuild = true;
    }
    centerOnChunks() {
      if (!this.renderer || !this.scene) return;
      let sx = 0, sy = 0, n = 0;
      for (const m of this.scene.state.machines) {
        const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        sx += m.x + sp.w / 2;
        sy += m.y + sp.d / 2;
        n++;
      }
      if (n > 0) this.renderer.center = [sx / n, sy / n];
      this.renderer.zoom = 0.5;
      this.zoomLabelEl.textContent = "0.5×";
      this.renderer.resize();
      this.renderer.updateCamera();
    }
    onDown(e) {
      if (!this.renderer) return;
      this.canvasEl.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.moved = false;
      this.dragStart = { x: e.clientX, y: e.clientY, cx: this.renderer.center[0], cy: this.renderer.center[1] };
      if (e.button === 2) {
        this.movingId = null;
        this.wireSourceId = null;
        this.renderer.setCursor(null);
        this.refreshInspector(true);
        this.needsRebuild = true;
      }
    }
    onMove(e) {
      if (!this.renderer || !this.scene) return;
      if (this.dragging) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.moved = true;
        if (this.moved && (e.buttons & 1 || e.buttons & 4)) {
          const [wdx, wdy] = this.renderer.screenDeltaToWorld(dx, dy);
          this.renderer.center = [this.dragStart.cx - wdx, this.dragStart.cy - wdy];
          this.renderer.updateCamera();
          this.needsRebuild = true;
          return;
        }
      }
      const cell = this.renderer.pickCell(e.clientX, e.clientY);
      const changed = !cell || !this.hoverCell || cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
      this.hoverCell = cell;
      if (!cell || !changed) return;
      this.updateCursor();
      if (this.mode !== "select") this.needsRebuild = true;
    }
    onUp(e) {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.moved || e.button !== 0 || !this.open) return;
      this.handleClick(e.clientX, e.clientY);
    }
    canMoveTo(id, x, y, w, d) {
      if (!this.scene) return false;
      for (const o of this.scene.state.machines) {
        if (o.id === id) continue;
        const ov = this.scene.meta.get(o.id)?.spec ?? { w: 1, d: 1 };
        if (x < o.x + ov.w && x + w > o.x && y < o.y + ov.d && y + d > o.y) return false;
      }
      return true;
    }
    updateCursor() {
      if (!this.renderer || !this.scene || !this.hoverCell) return;
      if (this.mode === "move" && this.movingId) {
        const m = this.scene.state.machines.find((x) => x.id === this.movingId);
        const sp = m ? this.scene.meta.get(m.id)?.spec : null;
        if (!m || !sp) return;
        const nx = this.hoverCell.x - Math.floor((sp.w - 1) / 2);
        const ny = this.hoverCell.y - Math.floor((sp.d - 1) / 2);
        const ok = this.canMoveTo(m.id, nx, ny, sp.w, sp.d);
        this.renderer.setCursor({ x: nx, y: ny, w: sp.w, d: sp.d, ok, color: ok ? [0.3, 0.88, 0.62] : [0.95, 0.3, 0.3] });
      } else if (this.mode === "wire") {
        this.renderer.setCursor({ x: this.hoverCell.x, y: this.hoverCell.y, w: 1, d: 1, ok: true, color: [0.35, 0.72, 0.96] });
      } else {
        this.renderer.setCursor(null);
      }
    }
    handleClick(px2, py) {
      if (!this.renderer || !this.scene) return;
      const hit = this.renderer.pickMachine(this.scene.state, px2, py, (m) => this.resolveVisual(m));
      if (this.mode === "move") {
        if (!this.movingId) {
          if (!hit) {
            this.toast("请点击一台要移动的机器", "info");
            return;
          }
          this.movingId = hit.id;
          this.selectedId = hit.id;
          this.updateCursor();
          this.refreshInspector(true);
          this.needsRebuild = true;
          this.toast("已抓起，点击目标空地放下", "info");
          return;
        }
        const cell = this.renderer.pickCell(px2, py);
        if (!cell) return;
        const sp = this.scene.meta.get(this.movingId)?.spec ?? { w: 1, d: 1 };
        const nx = cell.x - Math.floor((sp.w - 1) / 2);
        const ny = cell.y - Math.floor((sp.d - 1) / 2);
        const res = moveGtIdleMachine(this.scene, this.movingId, nx, ny);
        if (!res.ok) {
          this.toast(res.msg ?? "此处被占用", "err");
          return;
        }
        this.savePositions3D();
        this.pathsDirty = true;
        this.computeRoutes();
        this.movingId = null;
        this.renderer.setCursor(null);
        this.refreshHUD();
        this.refreshInspector(true);
        this.needsRebuild = true;
        this.toast(`已移至 (${nx}, ${ny}) · 3D 路由 ${this.routeMs}ms`, "ok");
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
        const res = liveConnect(this.bridge, this.wireSourceId, hit.id, this.wireKind);
        this.wireSourceId = null;
        if (!res.ok) {
          this.toast(res.msg ?? "连接失败", "err");
        } else {
          this.rebuildFromLive(false);
          this.toast("连接成功（已同步至 GTIdle）", "ok");
        }
        return;
      }
      this.selectedId = hit?.id ?? null;
      this.refreshInspector(true);
      this.needsRebuild = true;
    }
    onDblClick(e) {
      if (!this.open || !this.renderer || !this.scene) return;
      const hit = this.renderer.pickMachine(this.scene.state, e.clientX, e.clientY, (m) => this.resolveVisual(m));
      if (!hit) return;
      this.selectedId = hit.id;
      this.refreshInspector(true);
      this.needsRebuild = true;
      this.openNodeModal(hit.id);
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
          if (this.modalNodeId) this.renderNodeModal();
        }, { once: true });
      }
    }
    openNodeModal(nodeId) {
      this.modalNodeId = nodeId;
      this.modalBuiltForId = null;
      this.lastModalItemsSig = "";
      if (!this.modalEl) {
        const back = document.createElement("div");
        back.className = "gt3d-modal-back";
        back.id = "gt3d-node-modal";
        back.addEventListener("click", (e) => {
          if (e.target === back) this.closeNodeModal();
        });
        this.rootEl.appendChild(back);
        this.modalEl = back;
      }
      this.renderNodeModal();
    }
    closeNodeModal() {
      this.modalNodeId = null;
      this.modalBuiltForId = null;
      this.lastModalItemsSig = "";
      if (this.modalEl) {
        this.modalEl.remove();
        this.modalEl = null;
      }
    }
    /**
     * 弹窗采用「首次构建 DOM 骨架 + 后续 250ms 仅原地更新文本/进度条/变动槽位」：
     * 绝不重刷整个 modalEl.innerHTML，彻底消除按钮点不下去、输入框失焦和画面闪烁。
     */
    renderNodeModal() {
      if (!this.modalNodeId || !this.modalEl || !this.scene) return;
      const id = this.modalNodeId;
      const sc = this.scene;
      const m = sc.state.machines.find((x) => x.id === id);
      const nm = sc.meta.get(id);
      if (!m || !nm) {
        this.closeNodeModal();
        return;
      }
      const rawNode = this.bridge.Game.node(id);
      const isDevice = nm.entityKind === "device";
      const itemDef = this.bridge.ITEMS[nm.gtType] ?? {};
      const title = (itemDef.name || nm.spec.name) + (this.bridge.Game.containerNumber && rawNode ? ` #${this.bridge.Game.containerNumber(rawNode)}` : "");
      const iconHtml = this.bridge.itemImage ? this.bridge.itemImage(nm.gtType) : "";
      if (this.modalBuiltForId !== id) {
        this.modalBuiltForId = id;
        this.lastModalItemsSig = "";
        const ports = this.bridge.Game.ports ? this.bridge.Game.ports(id) : [];
        const filterablePorts = ports.filter((p) => p.kind === "item" || p.kind === "pipe");
        const isDrawer = /^oakDrawer/.test(nm.gtType);
        const hasCircuit = isDevice && rawNode?.config && typeof rawNode.config.circuit === "number";
        this.modalEl.innerHTML = `
        <div class="gt3d-modal">
          <div class="gt3d-modal-head">
            ${iconHtml}
            <div style="flex:1;min-width:0">
              <div class="gt3d-modal-title">${title}</div>
              <div class="gt3d-sub" id="gt3d-m-sub"></div>
            </div>
            <button class="gt3d-btn" id="gt3d-m-close">关闭</button>
          </div>
          <div class="gt3d-modal-body">
            ${isDevice ? `
              <div>
                <div class="gt3d-row"><span>当前进度</span><span id="gt3d-m-pct">0%</span></div>
                <div class="gt3d-meter"><i id="gt3d-m-pct-bar" style="width:0%"></i></div>
                <div id="gt3d-m-eu-wrap" style="display:none">
                  <div class="gt3d-row" style="margin-top:6px"><span>内部电量</span><span id="gt3d-m-eu"></span></div>
                  <div class="gt3d-meter energy"><i id="gt3d-m-eu-bar" style="width:0%"></i></div>
                </div>
                <div class="gt3d-sub" id="gt3d-m-recipe-txt" style="margin-top:6px;display:none"></div>
              </div>
            ` : ""}

            <div class="gt3d-actions" style="grid-template-columns:repeat(3, 1fr)">
              ${isDevice ? '<button class="gt3d-btn" id="gt3d-m-pause">暂停机器</button>' : ""}
              ${isDevice && this.bridge.machineInputDialog ? '<button class="gt3d-btn" id="gt3d-m-input">放入物品</button>' : ""}
              ${isDevice && (this.bridge.factoryRecipePicker || this.bridge.recipeDialog) ? '<button class="gt3d-btn" id="gt3d-m-recipe">配方 / 下单</button>' : ""}
              ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-m-cfg">端口与配置</button>' : ""}
              ${isDrawer && this.bridge.drawerUpgradeDialog ? '<button class="gt3d-btn" id="gt3d-m-drawer">抽屉升级</button>' : ""}
              <button class="gt3d-btn" id="gt3d-m-board2d">2D连接画布</button>
              ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-m-2d">设备/存储页</button>' : ""}
            </div>

            ${hasCircuit ? `
              <div class="gt3d-row" style="align-items:center">
                <span>编程电路编号</span>
                <span style="display:flex;gap:6px;align-items:center">
                  <input id="gt3d-m-circuit" type="number" min="0" max="24" value="${rawNode.config.circuit}" style="width:68px;background:#0c1015;color:#eef3fa;border:1px solid #2b3644;border-radius:4px;padding:3px 6px" />
                  <button class="gt3d-btn" id="gt3d-m-circuit-apply">应用</button>
                </span>
              </div>
            ` : ""}

            <div class="gt3d-sec" id="gt3d-m-fluids-sec" style="margin-top:0;display:none">
              <h4>流体缓冲</h4>
              <div id="gt3d-m-fluids"></div>
            </div>

            <div class="gt3d-sec" style="margin-top:0">
              <h4 id="gt3d-m-items-title">物品缓冲</h4>
              <div id="gt3d-m-items"></div>
            </div>

            ${filterablePorts.length && this.bridge.filterDialog ? `
              <div class="gt3d-sec" style="margin-top:0">
                <h4>端口过滤（点击打开原版过滤弹窗）</h4>
                <div class="gt3d-port-list">${filterablePorts.slice(0, 12).map((p) => `
                  <button class="gt3d-port-chip" data-pkey="${p.key}">${p.kind === "item" ? "物品" : p.fluid ? this.itemLabel(p.fluid) : "流体"} · ${p.direction === "in" ? "入口" : "出口"} (${p.key})</button>
                `).join("")}</div>
              </div>
            ` : ""}
          </div>
        </div>
      `;
        this.modalEl.querySelector("#gt3d-m-close")?.addEventListener("click", () => this.closeNodeModal());
        this.modalEl.querySelector("#gt3d-m-pause")?.addEventListener("click", () => {
          const paused = liveTogglePause(this.bridge, id);
          this.syncLiveState();
          this.renderNodeModal();
          this.toast(paused ? "已暂停" : "已启动", "info");
        });
        this.modalEl.querySelector("#gt3d-m-input")?.addEventListener("click", () => {
          this.openNativeDialog(() => this.bridge.machineInputDialog?.(id));
        });
        this.modalEl.querySelector("#gt3d-m-recipe")?.addEventListener("click", () => {
          this.openNativeDialog(() => {
            if (this.bridge.factoryRecipePicker) this.bridge.factoryRecipePicker(id, false, false);
            else this.bridge.recipeDialog?.(id);
          });
        });
        this.modalEl.querySelector("#gt3d-m-cfg")?.addEventListener("click", () => {
          this.openNativeDialog(() => this.bridge.configDialog?.(id));
        });
        this.modalEl.querySelector("#gt3d-m-drawer")?.addEventListener("click", () => {
          this.openNativeDialog(() => this.bridge.drawerUpgradeDialog?.(id));
        });
        this.modalEl.querySelector("#gt3d-m-board2d")?.addEventListener("click", () => {
          this.close();
          focusBoard2D(this.bridge, id);
        });
        this.modalEl.querySelector("#gt3d-m-2d")?.addEventListener("click", () => {
          this.close();
          this.bridge.focusEntity?.(id);
        });
        this.modalEl.querySelector("#gt3d-m-circuit-apply")?.addEventListener("click", () => {
          const inp = this.modalEl?.querySelector("#gt3d-m-circuit");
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
          this.renderNodeModal();
        });
        this.modalEl.querySelectorAll("[data-pkey]").forEach((btn) => {
          btn.addEventListener("click", () => {
            this.openNativeDialog(() => this.bridge.filterDialog?.(id, btn.dataset.pkey));
          });
        });
      }
      const subEl = this.modalEl.querySelector("#gt3d-m-sub");
      if (subEl) subEl.textContent = `${id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · 状态：${nm.statusText}`;
      if (isDevice) {
        let progressPct = 0;
        if (rawNode?.active && rawNode.active.total > 0) {
          progressPct = Math.max(0, Math.min(100, (1 - rawNode.active.remaining / rawNode.active.total) * 100));
        } else if (typeof rawNode?.progress === "number") {
          progressPct = Math.max(0, Math.min(100, rawNode.progress * 100));
        }
        const pctEl = this.modalEl.querySelector("#gt3d-m-pct");
        const pctBar = this.modalEl.querySelector("#gt3d-m-pct-bar");
        if (pctEl) pctEl.textContent = `${progressPct.toFixed(0)}%`;
        if (pctBar) pctBar.style.width = `${progressPct}%`;
        const maxEu = this.bridge.Game.energyCapacity && rawNode && itemDef.voltage ? this.bridge.Game.energyCapacity(rawNode) : 0;
        const euWrap = this.modalEl.querySelector("#gt3d-m-eu-wrap");
        if (euWrap) {
          if (maxEu > 0) {
            euWrap.style.display = "";
            const euPct = Math.max(0, Math.min(100, (nm.energy || 0) / maxEu * 100));
            const euEl = this.modalEl.querySelector("#gt3d-m-eu");
            const euBar = this.modalEl.querySelector("#gt3d-m-eu-bar");
            if (euEl) euEl.textContent = `${Math.round(nm.energy)} / ${Math.round(maxEu)} EU`;
            if (euBar) euBar.style.width = `${euPct}%`;
          } else {
            euWrap.style.display = "none";
          }
        }
        const recEl = this.modalEl.querySelector("#gt3d-m-recipe-txt");
        if (recEl) {
          if (nm.lastRecipe) {
            recEl.style.display = "";
            recEl.textContent = `当前/最近配方：${nm.lastRecipe}`;
          } else {
            recEl.style.display = "none";
          }
        }
        const pauseBtn = this.modalEl.querySelector("#gt3d-m-pause");
        if (pauseBtn) pauseBtn.textContent = rawNode?.paused ? "启动机器" : "暂停机器";
      }
      const itemSlots = Object.entries(nm.items).slice(0, 24);
      const fluidSlots = Object.entries(nm.fluids).slice(0, 12);
      const contentSig = JSON.stringify([
        itemSlots.map(([k, v]) => [k, Math.round(v)]),
        fluidSlots.map(([k, v]) => [k, Math.round(v)])
      ]);
      if (contentSig !== this.lastModalItemsSig) {
        this.lastModalItemsSig = contentSig;
        const fSec = this.modalEl.querySelector("#gt3d-m-fluids-sec");
        const fEl = this.modalEl.querySelector("#gt3d-m-fluids");
        if (fSec && fEl) {
          if (fluidSlots.length) {
            fSec.style.display = "";
            fEl.innerHTML = fluidSlots.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)} mB</span></div>`).join("");
          } else {
            fSec.style.display = "none";
          }
        }
        const iTitle = this.modalEl.querySelector("#gt3d-m-items-title");
        const iEl = this.modalEl.querySelector("#gt3d-m-items");
        if (iTitle) iTitle.textContent = `物品缓冲（${itemSlots.length} 种）`;
        if (iEl) {
          iEl.innerHTML = itemSlots.length ? `<div class="gt3d-slot-grid">${itemSlots.map(([k, v]) => `
              <div class="gt3d-slot" title="${this.itemLabel(k)}">
                ${this.bridge.itemImage ? this.bridge.itemImage(k) : ""}
                <span class="sn">${this.itemLabel(k)}</span>
                <span class="sq">${Math.round(v)}</span>
              </div>
            `).join("")}</div>` : '<div class="gt3d-hint" style="margin:0">空</div>';
        }
      }
    }
    renderDimButtons() {
      if (!this.scene) return;
      this.dimsEl.innerHTML = this.scene.dims.map(
        (d) => `<button class="gt3d-btn ${d.id === this.currentDim ? "active" : ""}" data-dim="${d.id}">${d.label} (${d.count})</button>`
      ).join("");
      this.dimsEl.querySelectorAll("[data-dim]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.currentDim = btn.dataset.dim;
          this.bridge.ui.dim = this.currentDim;
          this.bridge.Game.setDimension?.(this.currentDim);
          this.selectedId = null;
          this.movingId = null;
          this.wireSourceId = null;
          this.rebuildFromLive(true);
        });
      });
    }
    refreshHUD() {
      if (!this.scene) return;
      const sc = this.scene;
      const rm = this.routeMetrics;
      const dimLabel = sc.dims.find((d) => d.id === sc.dim)?.label ?? sc.dim;
      this.statPowerEl.innerHTML = `维度 <b>${dimLabel}</b> · 节点 <b>${sc.stats.nodes}</b> · 管线 <b>${sc.stats.wires}</b>`;
      this.statMetaEl.innerHTML = `立交 <b>${rm.elevatedWires}</b> · 3D碰撞 <b style="color:${rm.collisions ? "#e05a5a" : "#4fc98a"}">${rm.collisions}</b> · 路由 <b>${this.routeMs}ms</b>`;
      const deg = /* @__PURE__ */ new Map();
      for (const w of sc.state.wires) {
        deg.set(w.a, (deg.get(w.a) ?? 0) + 1);
        deg.set(w.b, (deg.get(w.b) ?? 0) + 1);
      }
      const items = [...deg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
      const hubsSig = items.map(([id, cnt]) => {
        const m = sc.state.machines.find((x) => x.id === id);
        return `${id}:${cnt}:${m?.status ?? ""}`;
      }).join("|");
      if (hubsSig === this.lastHubsSig) return;
      this.lastHubsSig = hubsSig;
      this.hubsEl.innerHTML = items.map(([id, cnt]) => {
        const m = sc.state.machines.find((x) => x.id === id);
        const nm = sc.meta.get(id);
        const warn = m && (m.status === "no-power" || m.status === "no-input");
        return `<div class="gt3d-item ${warn ? "warn" : ""}" data-mid="${id}">
        <span>${nm?.spec.name ?? id}</span>
        <span class="cnt">${cnt} 线</span>
      </div>`;
      }).join("") || '<div class="gt3d-hint">当前维度暂无连线</div>';
      this.hubsEl.querySelectorAll("[data-mid]").forEach((el) => {
        el.addEventListener("click", () => {
          const m = sc.state.machines.find((x) => x.id === el.dataset.mid);
          if (m && this.renderer) {
            const sp = sc.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
            this.selectedId = m.id;
            this.renderer.center = [m.x + sp.w / 2, m.y + sp.d / 2];
            this.renderer.updateCamera();
            this.refreshInspector(true);
            this.needsRebuild = true;
          }
        });
      });
    }
    itemLabel(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    refreshInspector(force) {
      if (!this.scene) return;
      const sc = this.scene;
      const m = this.selectedId ? sc.state.machines.find((x) => x.id === this.selectedId) ?? null : null;
      if (!m) {
        if (this.lastInspectorSig !== "empty" || force) {
          this.lastInspectorSig = "empty";
          this.inspectorEl.innerHTML = '<div class="gt3d-hint">点击任意机器查看实时缓冲与连线，按 4 移动机器、按 3 拉线</div>';
        }
        return;
      }
      const nm = sc.meta.get(m.id);
      const wires = sc.state.wires.filter((w) => w.a === m.id || w.b === m.id);
      const sig = JSON.stringify([
        m.id,
        m.x,
        m.y,
        m.status,
        nm.statusText,
        Math.round(nm.energy),
        Object.entries(nm.items).map(([k, v]) => [k, Math.round(v)]),
        Object.entries(nm.fluids).map(([k, v]) => [k, Math.round(v)]),
        wires.length,
        this.movingId === m.id
      ]);
      if (!force && (sig === this.lastInspectorSig || this.inspectorEl.matches(":active"))) return;
      this.lastInspectorSig = sig;
      const tierName = ["石器", "蒸汽", "LV", "MV", "HV"][nm.spec.tier] ?? `T${nm.spec.tier}`;
      const isDevice = nm.entityKind === "device";
      const rawDev = isDevice ? this.bridge.Game.state.devices.find((d) => d.id === m.id) : null;
      const itemRows = Object.entries(nm.items).slice(0, 10);
      const fluidRows = Object.entries(nm.fluids).slice(0, 8);
      const medText = { item: "物品", fluid: "流体", power: "电力" };
      this.inspectorEl.innerHTML = `
      <div style="font-size:15px;font-weight:650">${this.itemLabel(nm.gtType) || nm.spec.name}</div>
      <div class="gt3d-sub">${m.id} · ${nm.gtType} · ${nm.spec.w}×${nm.spec.d}×${nm.spec.h} · ${tierName}</div>
      <div class="gt3d-sec">
        <div class="gt3d-row"><span>状态</span><span>${nm.statusText}</span></div>
        <div class="gt3d-row"><span>3D 格坐标</span><span>(${m.x}, ${m.y})</span></div>
        ${nm.energy > 0 ? `<div class="gt3d-row"><span>电量</span><span>${Math.round(nm.energy)} EU</span></div>` : ""}
        ${nm.lastRecipe ? `<div class="gt3d-sub" style="margin-top:4px;word-break:break-all">配方：${nm.lastRecipe}</div>` : ""}
      </div>
      <div class="gt3d-actions">
        <button class="gt3d-btn" id="gt3d-act-modal">打开详情窗</button>
        <button class="gt3d-btn" id="gt3d-act-move">${this.movingId === m.id ? "点地图放下…" : "移动"}</button>
        ${isDevice ? `<button class="gt3d-btn" id="gt3d-act-pause">${rawDev?.paused ? "启动" : "暂停"}</button>` : ""}
        ${this.bridge.configDialog ? '<button class="gt3d-btn" id="gt3d-act-cfg">原版配置</button>' : ""}
        <button class="gt3d-btn" id="gt3d-act-board2d" title="切换到 工厂/连接 2D 画布并居中选中该卡片">2D连接画布</button>
        ${this.bridge.focusEntity ? '<button class="gt3d-btn" id="gt3d-act-2d" title="切换到 工厂/设备 或 库存/容器 列表定位">设备/存储页</button>' : ""}
      </div>
      ${itemRows.length ? `<div class="gt3d-sec"><h4>物品</h4>${itemRows.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)}</span></div>`).join("")}</div>` : ""}
      ${fluidRows.length ? `<div class="gt3d-sec"><h4>流体</h4>${fluidRows.map(([k, v]) => `<div class="gt3d-row"><span>${this.itemLabel(k)}</span><span>${Math.round(v)} mB</span></div>`).join("")}</div>` : ""}
      <div class="gt3d-sec"><h4>连线（${wires.length}）</h4>
        <div class="gt3d-list">${wires.slice(0, 18).map((w) => {
        const isOut = w.a === m.id;
        const oid = isOut ? w.b : w.a;
        const on = sc.meta.get(oid);
        const arrow = w.medium === "power" ? "⚡" : isOut ? "→" : "←";
        return `<div class="gt3d-wire" data-wid="${w.id}" data-oid="${oid}">
            <div class="gt3d-wire-meta">
              <div>${arrow} ${on ? this.itemLabel(on.gtType) || on.spec.name : oid}</div>
              <div class="gt3d-sub">${medText[w.medium]} · ${this.itemLabel(w.material)}</div>
            </div>
            <button class="gt3d-btn danger" data-dis="${w.id}" style="padding:2px 6px;font-size:11px">断</button>
          </div>`;
      }).join("") || '<div class="gt3d-hint">暂无连线</div>'}</div>
      </div>
    `;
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
      this.inspectorEl.querySelector("#gt3d-act-modal")?.addEventListener("click", () => {
        this.openNodeModal(m.id);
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
          const target = sc.state.machines.find((x) => x.id === row.dataset.oid);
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
          const res = liveDisconnect(this.bridge, btn.dataset.dis);
          if (!res.ok) this.toast(res.msg ?? "断开失败", "err");
          else {
            this.rebuildFromLive(false);
            this.toast("已断开连线（同步至 GTIdle）", "ok");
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
      ctx.fillStyle = "#080a0d";
      ctx.fillRect(0, 0, this.minimapEl.width, this.minimapEl.height);
      for (const key of this.scene.state.chunks) {
        const [cx2, cy2] = key.split(",").map(Number);
        ctx.fillStyle = "#1b2430";
        ctx.fillRect((cx2 * 16 - x0) * s, (cy2 * 16 - y0) * s, 16 * s, 16 * s);
        ctx.strokeStyle = "#2b3746";
        ctx.strokeRect((cx2 * 16 - x0) * s, (cy2 * 16 - y0) * s, 16 * s, 16 * s);
      }
      for (const m of this.scene.state.machines) {
        const sp = this.scene.meta.get(m.id)?.spec ?? { w: 1, d: 1 };
        ctx.fillStyle = m.id === this.selectedId ? "#ffffff" : m.status === "running" ? "#4fc98a" : m.status === "no-power" ? "#5aa0e0" : "#e0a13c";
        ctx.fillRect((m.x - x0) * s, (m.y - y0) * s, Math.max(2, sp.w * s), Math.max(2, sp.d * s));
      }
      const [cx, cy] = this.renderer.center;
      ctx.strokeStyle = "rgba(224,161,60,0.85)";
      const half = span / (2 * this.renderer.zoom);
      ctx.strokeRect((cx - half / 2 - x0) * s, (cy - half / 2 - y0) * s, half * s, half * s);
    }
    toast(text, kind) {
      this.toasts.push({ text, kind, until: performance.now() + 3200 });
      if (this.toasts.length > 4) this.toasts.shift();
      const paint = () => {
        this.toastsEl.innerHTML = this.toasts.map((t) => `<div class="gt3d-toast ${t.kind}">${t.text}</div>`).join("");
      };
      paint();
      window.setTimeout(() => {
        this.toasts = this.toasts.filter((t) => t.until > performance.now());
        paint();
      }, 3400);
    }
  }
  async function main() {
    if (window.__GTIDLE_3D_WIDGET__) return;
    const bridge = await waitForGtIdleBridge(2e4);
    if (!bridge) {
      console.warn("[GTIdle 3D] 未检测到 GTIdle 运行时（Game.state），插件未激活。");
      return;
    }
    const widget = new GtIdle3DWidget(bridge);
    window.__GTIDLE_3D_WIDGET__ = widget;
    console.info("[GTIdle 3D] 已挂载 3D 工厂视图插件（按 F9 或点击右下角按钮打开）。");
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void main(), { once: true });
  } else {
    void main();
  }
})();
