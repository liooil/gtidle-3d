// ==UserScript==
// @name         放置格雷 GTIdle 合成中心
// @namespace    https://github.com/liooil/gtidle-3d/gtidle-craft
// @version      1.14.0
// @description  独立配方图鉴与合成清单，支持原版物品和配方收藏、同步搜索、批量合成与机器下单（Shift+C）。
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function() {
  "use strict";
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
    bridge.Game.setDimension?.(node.dim);
    bridge.ui.dim = node.dim;
    bridge.ui.tab = "factory";
    bridge.ui.factorySub = "连接";
    bridge.ui.boardExpanded = true;
    bridge.ui.selectedPort = null;
    bridge.render();
    const p = bridge.Game.state.positions?.[`connection:${node.dim}:${node.id}`];
    const frame = document.querySelector(".board-scroll");
    if (p && frame && bridge.camera && bridge.applyCamera) {
      const cam = bridge.camera();
      const z = Math.max(0.55, Math.min(1, (frame.clientWidth - 40) / (p.w || 300)));
      cam.z = z;
      const rect = frame.getBoundingClientRect();
      const overlay = document.querySelector(".gtag-panel.open")?.getBoundingClientRect();
      let left = rect.left, right = rect.right;
      if (overlay && overlay.left < right && overlay.right > left) {
        if (overlay.left - left > right - overlay.right) right = overlay.left;
        else left = overlay.right;
      }
      cam.x = frame.scrollLeft + (left + right) / 2 - rect.left - ((p.w || 300) / 2 + p.x) * z;
      cam.y = frame.scrollTop + (frame.clientHeight - (p.h || 480) * z) / 2 - p.y * z;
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
  function liveCraftRecipe(bridge, dim, id, batches2) {
    return runAction(bridge, dim, () => {
      if (!bridge.Game.craft) throw Error("当前版本不支持手动合成");
      bridge.Game.craft(id, batches2, dim);
    });
  }
  const stop = (reason, status = "blocked") => ({ status, reason, view: "none" });
  const cancelled = () => stop("已取消定位", "cancelled");
  const key = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
  function emit(name, data = {}) {
    return !document.dispatchEvent(new CustomEvent("gtidle:" + name + ":v1", {
      cancelable: true,
      detail: JSON.stringify({ ...data, v: 1 })
    }));
  }
  function listen(name, handle, signal) {
    document.addEventListener("gtidle:" + name + ":v1", (e) => {
      const text = e.detail;
      if (typeof text !== "string" || text.length > 2048) return;
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        return;
      }
      if (data?.v === 1) handle(data, e);
    }, { signal });
  }
  function isRequest(d) {
    return d.v === 1 && typeof d.source === "string" && typeof d.intent === "string" && ["agent", "craft", "3d", "gtos"].includes(String(d.source)) && ["auto", "scene3d", "board2d", "entity"].includes(String(d.intent)) && (d.focus === void 0 || d.focus === "center" || d.focus === "select") && [d.requestId, d.nodeId, d.dim ?? "_", d.expectedType ?? "_"].every((v) => typeof v === "string" && /^[\w.:-]{1,128}$/.test(v));
  }
  function racing(game) {
    const pw = getPageWindow();
    return !!pw.RaceRun?.active?.() || game.state?.run?.kind === "race";
  }
  function unavailable(game) {
    const g = game;
    if (racing(game)) return "竞速档已停用插件";
    if (!g.state || g.recoveryPending || g.saveBusy || document.hidden) return "请等待存档就绪并返回游戏";
    return "";
  }
  function occupied(allowStars = false) {
    return !!document.querySelector((allowStars ? "dialog[open]:not(#craft-stars)" : "dialog[open]") + ",.gt3d-shell.open .gt3d-confirm-mask.open,.gt3d-shell.open .gt3d-cl-mask.open,.gt3d-shell.open .ma-album:not([hidden]),.gtag-panel.open .gtag-approval-card button:not(:disabled)");
  }
  function check(b, r) {
    const reason = unavailable(b.Game);
    if (reason) return reason;
    if (document.querySelector(".gtag-approval-card button:not(:disabled)")) return "请先处理 AI 待确认命令";
    const n = b.Game.node(r.nodeId);
    if (!n || n.id !== r.nodeId || typeof n.dim !== "string" || r.dim && r.dim !== n.dim || r.expectedType && r.expectedType !== n.type) return "目标不存在或已变化";
    const game = b.Game;
    const mp = getPageWindow().__GTIDLE_MP_ADAPTER__ ?? window.__GTIDLE_MP_ADAPTER__;
    if (mp?.getVisitingBanner?.() || mp?.isRemoteNode?.(r.nodeId)) return "请先返回自己的工厂";
    if (game.canVisitDimension?.(n.dim) === false || game.unlocked?.(n.dim) === false || n.dim !== b.ui.dim && !game.dimensions?.().some((d) => d.id === n.dim))
      return "目标维度未解锁或不可达，请先抵达";
    return "";
  }
  function shellOpen() {
    return !!document.querySelector(".gt3d-shell.open");
  }
  function board(b, r, reason) {
    const invalid = check(b, r);
    if (invalid || shellOpen() || r.intent === "scene3d" || occupied()) return stop(invalid || "请先结束当前操作");
    const id = r.nodeId, n = b.Game.node(id);
    if (r.intent !== "entity" && n.deployed && focusBoard2D(b, id)) {
      const p = b.Game.state.positions?.["connection:" + n.dim + ":" + id];
      const el = document.querySelector(".board-scroll"), cam = b.camera?.();
      if (el && el.clientWidth && el.clientHeight && cam && p && b.applyCamera && b.ui.dim === n.dim) {
        const x = cam.x + (p.x + (p.w || 300) / 2) * cam.z, y = cam.y + (p.y + (p.h || 480) / 2) * cam.z;
        if (x >= el.scrollLeft && x <= el.clientWidth + el.scrollLeft && y >= el.scrollTop && y <= el.clientHeight + el.scrollTop) {
          el.scrollIntoView({ block: "nearest" });
          return { status: "fallback", view: "board2d", reason };
        }
      }
    }
    if (b.focusEntity) {
      b.focusEntity(id);
      const ui = b.ui;
      const escaped = CSS.escape(id);
      const target = document.querySelector('[data-entity-target="' + escaped + '"],[data-device="' + escaped + '"]');
      if (target?.getClientRects().length && ui.dim === n.dim && ui.focusTarget === id && (ui.tab === "factory" || ui.tab === "inventory"))
        return { status: "fallback", view: "entity", reason };
    }
    return stop("未能显示该设备或容器", "failed");
  }
  function message(text, action) {
    const host = document.querySelector("dialog[open]") || document.body;
    document.getElementById("gt-navigation-message")?.remove();
    const el = document.createElement("div");
    el.id = "gt-navigation-message";
    el.setAttribute("role", "status");
    el.style.cssText = "position:fixed;z-index:100060;left:50%;top:calc(56px + env(safe-area-inset-top));transform:translateX(-50%);max-width:90vw;width:max-content;background:#15202d;color:white;padding:8px 12px;border-radius:8px;box-shadow:0 2px 10px #0006";
    el.textContent = text;
    if (action) {
      const btn = document.createElement("button");
      btn.style.cssText = "margin-left:8px;min-height:44px";
      btn.textContent = "在 2D 查看";
      btn.onclick = () => {
        el.remove();
        action();
      };
      el.append(btn);
    }
    host.append(el);
    setTimeout(() => el.remove(), action ? 12e3 : 3e3);
  }
  function registerPanel(id, root, toggle, suspend, signal) {
    const instance = key();
    root.dataset.gtPanel = instance;
    const announce = () => emit("panel", { id, instance, active: root.classList.contains("open"), paused: root.hasAttribute("data-paused") });
    listen("probe", announce, signal);
    listen("panel-action", (d, e) => {
      if (e.defaultPrevented || d.instance !== instance || !root.isConnected || occupied()) return;
      if (d.action !== "toggle" && d.action !== "suspend") return;
      e.preventDefault();
      if (d.action === "toggle") toggle();
      else if (root.classList.contains("open")) suspend();
    }, signal);
    let active = false;
    const observer = new MutationObserver(() => {
      const next = root.classList.contains("open");
      if (active && !next && !root.hasAttribute("data-paused") && !document.querySelector("dialog[open]")) {
        const selector = shellOpen() ? '[data-gt-launch="' + id + '"],#gt3d-plugins' : "#gtidle-craft-launch";
        Array.from(document.querySelectorAll(selector)).find((el) => el.offsetWidth)?.focus({ preventScroll: true });
      }
      active = next;
      announce();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class", "data-paused"] });
    announce();
  }
  function yieldOthers(id) {
    for (const el of document.querySelectorAll("[data-gt-panel].open")) {
      if (el.matches(".gtag-panel") ? id === "agent" : id === "craft") continue;
      if (!el.dataset.gtPanel || !emit("panel-action", { instance: el.dataset.gtPanel, action: "suspend" }) || el.classList.contains("open")) return false;
    }
    return true;
  }
  async function locate(b, input, signal) {
    const r = { ...input, v: 1, requestId: key() };
    const state = b.Game.state;
    if (!isRequest(r)) return stop("无效的定位目标");
    const invalid = check(b, r);
    if (invalid || occupied()) return stop(invalid || "请先完成当前操作");
    document.getElementById?.("gt-navigation-message")?.remove();
    const controller = new AbortController();
    return new Promise((resolve) => {
      const finish = (result) => {
        clearTimeout(timer);
        controller.abort();
        resolve(b.Game.state === state ? result : cancelled());
      };
      const timer = setTimeout(() => {
        emit("locate-cancel", r);
        finish(stop("定位超时，请重试", "failed"));
      }, 12e3);
      listen("locate-result", (d) => {
        if (typeof d.view !== "string" || !["none", "board2d", "entity", "3d"].includes(d.view) || d.reason !== void 0 && typeof d.reason !== "string" || d.offer !== void 0 && d.offer !== "entity" && d.offer !== "board2d") return;
        if (d.requestId === r.requestId && d.nodeId === r.nodeId && typeof d.status === "string" && ["focused", "fallback", "failed", "blocked", "cancelled"].includes(d.status)) finish(d);
      }, controller.signal);
      if (!emit("locate", r)) {
        try {
          finish(shellOpen() ? stop("请升级 3D 插件或按 F9 返回后重试") : board(b, r, "3D 未安装或版本不支持"));
        } catch {
          finish(stop("当前无法显示目标", "failed"));
        }
      }
    });
  }
  async function fromPanel(b, source, nodeId, pause, resume, signal, intent = "auto") {
    const state = b.Game.state, n = b.Game.node(nodeId);
    const input = { source, nodeId, intent, dim: n?.dim, expectedType: n?.type };
    const why = check(b, { ...input, requestId: key() });
    if (why || occupied(source === "craft")) return message(why || "请先完成当前操作");
    pause();
    let result;
    try {
      result = await locate(b, input, signal);
    } catch {
      result = stop("无法完成定位", "failed");
    }
    if (state !== b.Game.state || unavailable(b.Game)) return;
    if (result.view === "none") {
      if (result.status === "cancelled") return;
      if (!document.querySelector("[data-gt-panel].open")) resume();
      message(result.reason || "无法定位", result.offer && (() => {
        if (state === b.Game.state && true && !check(b, { ...input, requestId: key() }))
          void fromPanel(b, source, nodeId, pause, resume, signal, result.offer);
        else message("目标不存在或已变化");
      }));
    } else if (result.status === "fallback") message((result.reason || "3D 暂不可用") + "，已打开" + (result.view === "entity" ? "设备/存储页" : "2D 画布"));
  }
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
    let rows = [];
    if (bridge.Catalog?.recipes) {
      rows = [...bridge.Catalog.recipes(normId, "makes")];
    } else {
      const all = bridge.RECIPES ?? Object.values(bridge.RECIPE_BY_ID ?? {});
      rows = all.filter((r) => {
        const outs = recipeOutputsMap(r);
        return (outs[normId] ?? 0) > 0;
      });
    }
    const strict = !!bridge.Game.state.settings?.strict;
    return rows.filter((r) => {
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
  function solveCraftingChecklist(bridge, plan, dim, watch) {
    watch?.total.clear();
    watch?.accessible.clear();
    const qtyReader = typeof bridge.Game.craftQuantityReader === "function" ? bridge.Game.craftQuantityReader(dim) : null;
    if (watch) watch.reader = qtyReader ?? void 0;
    const bookmarkIds = getBookmarkedRecipeIds(bridge);
    const stopSet = new Set(plan.stopItems);
    const checkedSet = new Set(plan.checkedSteps);
    const realStockCache = /* @__PURE__ */ new Map();
    const realStockOf = (id) => {
      let v = realStockCache.get(id);
      if (v === void 0) {
        v = readLiveStock(bridge, dim, id, qtyReader);
        realStockCache.set(id, v);
        watch?.total.set(id, v);
      }
      return v;
    };
    const virtualStock = /* @__PURE__ */ new Map();
    const getVirtual = (id) => {
      let v = virtualStock.get(id);
      if (v === void 0) {
        v = realStockOf(id);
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
      const remaining = Math.max(0, t.qty - beforeVirtual);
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
    for (const [key2, info] of rawNeeded.entries()) {
      if (info.isTool && info.toolKind) {
        const choices = bridge.Catalog?.toolChoices ? bridge.Catalog.toolChoices(info.toolKind) : [info.toolKind];
        const repId = choices[0] || info.toolKind;
        const owned = realStockCache.get(key2) ?? 0;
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
        const def = bridge.ITEMS[key2];
        const owned = realStockOf(key2);
        const machineOwned = Math.floor(readMachineBufferStock(bridge, dim, key2));
        const consumedFromStock = Math.max(0, owned - getVirtual(key2));
        const totalNeeded = info.needed + consumedFromStock;
        const missing = info.needed;
        materials.push({
          itemId: key2,
          isFluid: !!def?.fluid,
          isTool: false,
          needed: Math.ceil(totalNeeded),
          owned: Math.floor(owned),
          machineOwned,
          missing: Math.ceil(missing),
          expandable: info.candidates > 0,
          recipeCount: info.candidates,
          stopped: stopSet.has(key2),
          stockNodeIds: findStockNodeIds(bridge, dim, key2)
        });
      }
    }
    const producedOrTarget = new Set([...stepAcc.values()].map((s) => s.itemId));
    for (const t of plan.targets) producedOrTarget.add(t.itemId);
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
      if (watch && qtyReader && manual && !manualChecked) {
        for (const { itemId } of inputs)
          if (!watch.accessible.has(itemId)) watch.accessible.set(itemId, qtyReader.owned(itemId));
      }
      const status = manualChecked ? "done" : canCraftNow ? "ready" : !manual ? "machine" : "blocked";
      const machineLabel = manual ? "工作台 / 手工" : typeof bridge.Game.recipeMachineLabel === "function" ? bridge.Game.recipeMachineLabel(r) : r.machine ? bridge.ITEMS[r.machine]?.name || r.machine : "设备加工";
      return {
        recipeId: r.id,
        recipe: r,
        itemId: entry.itemId,
        batches: entry.batches,
        outputQty: outQty,
        ownedOutput: ownedOut,
        status,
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
      deductStock: true,
      targets: targetRows,
      materials,
      steps,
      byproducts,
      counts
    };
  }
  function manualIssue(b, dim, r, n) {
    const g = b.Game;
    if (!g.craft || !g.craftMax || !g.craftError) return "当前版本不支持安全合成";
    if (r.castingOnly || r.structure || !isManualCraftRecipe(b, r)) return "非手工配方";
    if (!Number.isSafeInteger(n) || n < 1 || n > 999) return "批数超出范围";
    const max2 = g.craftMax(r.id, dim);
    return g.craftError(r, n, dim) || (!(max2 >= n) ? "材料或空间不足" : "");
  }
  function makeManual(b, dim, r, n, visiting) {
    const msg = visiting ? "参观中，无法合成" : manualIssue(b, dim, r, n);
    return msg ? { ok: false, msg } : liveCraftRecipe(b, dim, r.id, n);
  }
  function validRecipe(b, id, r) {
    const strict = b.Game.state.settings?.strict;
    const live = b.RECIPE_BY_ID?.[r.id];
    return !!live && (!strict || !!live.audited) && !live.blocked && !live.buildingOnly && Number.isFinite(recipeOutputsMap(live)[id]) && recipeOutputsMap(live)[id] > 0 && getCandidateRecipes(b, id).some((c) => c.id === r.id) && JSON.stringify(live) === JSON.stringify(r);
  }
  function relation(plan, solved, id, r, material = false) {
    if (!plan.targets.length) return { text: "还没有目标" };
    const m = solved.materials.find((x) => !x.isTool && x.itemId === id);
    const raw = m && {
      text: (m.missing ? "清单缺 " + m.missing : "清单需 " + m.needed) + (m.isFluid ? " mB" : ""),
      row: { kind: "material", id }
    };
    if (material && raw) return raw;
    const step = solved.steps.find((x) => x.itemId === id && x.recipeId === r?.id && recipeOutputsMap(x.recipe)[id] > 0);
    const t = solved.targets.find((x) => x.itemId === id);
    if (t && t.recipeId !== r?.id) return { text: "也是目标 · 清单用方不同", row: { kind: "target", id }, different: true };
    if (step) return {
      text: "同配方共 " + step.batches + " 批" + (step.manualChecked ? " · 已手动勾选" : ""),
      row: { kind: "step", id: step.itemId, recipe: step.recipeId }
    };
    if (t) return { text: "目标 " + t.targetQty + " · 现有 " + t.owned, row: { kind: "target", id } };
    if (raw) return raw;
    const uses = solved.steps.find((x) => x.inputs.some((i) => i.itemId === id));
    if (uses) return { text: "直接用于工序", row: { kind: "step", id: uses.itemId, recipe: uses.recipeId } };
    if (solved.byproducts.some((x) => x.itemId === id)) return { text: "计划预计会产出它" };
    return { text: "当前清单没有对应行" };
  }
  function newOpportunities(before, after, produced, excluded) {
    if (before.dim !== after.dim || before.deductStock !== after.deductStock) return [];
    return after.targets.filter((t) => {
      if (!t.recipeId || t.itemId === excluded || t.done || !before.targets.some((x) => x.itemId === t.itemId && x.recipeId === t.recipeId && x.targetQty === t.targetQty)) return false;
      const prev = before.steps.find((s) => s.recipeId === t.recipeId);
      const step = after.steps.find((s) => s.recipeId === t.recipeId);
      return step && prev && step.status === "ready" && !step.manualChecked && step.isManual && step.canCraftNow && prev.status === "blocked" && !prev.manualChecked && !prev.canCraftNow && recipeOutputsMap(step.recipe)[t.itemId] > 0 && step.inputs.some((i) => produced.has(i.itemId) && prev.inputs.some((p) => p.itemId === i.itemId && p.owned < i.owned));
    });
  }
  const STALE = "计划已变，解锁后更新";
  function demandStep(solved, id, recipeId, uses = false) {
    if (uses) return;
    const matches = solved.steps.filter((s) => s.itemId === id && s.recipeId === recipeId && Number.isFinite(recipeOutputsMap(s.recipe)[id]) && recipeOutputsMap(s.recipe)[id] > 0 && Number.isSafeInteger(s.batches) && s.batches > 0);
    return matches.length === 1 ? matches[0] : void 0;
  }
  function demandOwned(solved, id) {
    return solved.targets.find((t) => t.itemId === id)?.owned ?? solved.materials.find((m) => m.itemId === id && !m.isTool)?.owned ?? solved.steps.find((s) => s.itemId === id)?.ownedOutput ?? solved.steps.find((s) => s.inputs.some((i) => i.itemId === id))?.inputs.find((i) => i.itemId === id)?.owned;
  }
  function receiptText(record) {
    return [record?.success, record?.failure].filter(Boolean).join(" · ");
  }
  function planRoute(b, plan) {
    const { id, targets, recipeOverrides, stopItems, deductStock } = plan;
    const state = b.Game.state;
    return JSON.stringify([
      id,
      targets,
      recipeOverrides,
      stopItems,
      deductStock,
      state.bookmarks,
      state.mode,
      !!state.settings?.strict
    ]);
  }
  function pinChecklist(b, solved, route, plan) {
    const saved = getBookmarkedRecipeIds(b);
    const snapshot = JSON.parse(JSON.stringify(solved));
    const intermediate = /* @__PURE__ */ new Map();
    for (const step of snapshot.steps) {
      if (pickRecipeForItem(b, step.itemId, plan, saved).recipe?.id === step.recipeId)
        intermediate.set(step.itemId, step.recipe);
    }
    return {
      pinned: true,
      plan: JSON.parse(JSON.stringify(plan)),
      saved,
      intermediate,
      solved: snapshot,
      route,
      source: b.Game.dimensions?.().find((d) => d.id === solved.dim)?.name || solved.dim,
      stale: false,
      receipts: /* @__PURE__ */ new Map()
    };
  }
  function routeChanged(b, plan, pin) {
    if (pin.stale || pin.route !== planRoute(b, plan)) return true;
    const saved = getBookmarkedRecipeIds(b);
    for (const t of pin.solved.targets) {
      const target = plan.targets.find((row) => row.itemId === t.itemId);
      if (pickRecipeForItem(b, t.itemId, plan, saved, target?.recipeId ?? "").recipe?.id !== t.recipeId) return true;
    }
    for (const [id, r] of pin.intermediate)
      if (pickRecipeForItem(b, id, plan, saved).recipe?.id !== r.id) return true;
    return pin.solved.steps.some((s) => !validRecipe(b, s.itemId, s.recipe) || isManualCraftRecipe(b, s.recipe) !== s.isManual);
  }
  function formatCount(n) {
    if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
    return String(Math.round(n));
  }
  const paths = {
    grid: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z",
    stock: "M3 7l9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4 M12 11v11 M8 5l9 4",
    locate: "M12 2v5m0 10v5M2 12h5m10 0h5 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M11 12h2",
    swap: "M3 7h17l-4-4M21 17H4l4 4",
    split: "M4 12h5q3 0 3-3V6h8m-3-3 3 3-3 3M9 12q3 0 3 3v3h8m-3-3 3 3-3 3",
    plan: "M4 4h12v7M4 4v16h7M8 8h4m-4 4h2m3 5h9m-4.5-4.5v9",
    machine: "M3 21V9l6 4V9l6 4 1-10h4l1 18H3z M7 17h2m4 0h2",
    down: "M5 9l7 7 7-7",
    remove: "M6 6l12 12M6 18 18 6",
    done: "M4 12l5 5L20 6",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
    tool: "M20 5l-4 4-2-2 4-4a6 6 0 0 0-8 7l-7 7a3 3 0 0 0 4 4l7-7a6 6 0 0 0 6-9z",
    lock: "M8 11V7a4 4 0 0 1 8 0v4M6 11h12v9H6z M12 15v2",
    unlock: "M8 11V7a4 4 0 0 1 7.5-2M6 11h12v9H6z M12 15v2"
  };
  function glyph(name) {
    return `<svg class="ca-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  }
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function hint(text, label = text) {
    return `data-craft-tip="${escapeHtml(text)}" aria-label="${escapeHtml(label)}"`;
  }
  function setHint(el, text) {
    el.dataset.craftTip = text;
    el.setAttribute("aria-label", text);
  }
  function craftIcon(html = "") {
    if (!html) return "";
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content.querySelectorAll("svg title").forEach((title) => title.remove());
    for (const el of template.content.querySelectorAll("[title],[data-tooltip]")) {
      el.removeAttribute("title");
      el.removeAttribute("data-tooltip");
    }
    return template.innerHTML;
  }
  function recipeFacts(r) {
    const facts = [];
    if (r.seconds) facts.push(`${r.seconds} 秒/批`);
    if (r.eut) facts.push(`${r.eut} EU/t`);
    if (r.heat) facts.push(`≥ ${r.heat} K`);
    if (r.circuit != null) facts.push(`电路 ${r.circuit}`);
    return facts;
  }
  function issueLabel(reason) {
    if (/材料或空间/.test(reason)) return "受限";
    if (/空间|已满|容量/.test(reason)) return "空间不足";
    if (/工具|耐久/.test(reason)) return "缺工具";
    if (/原料|材料|缺少/.test(reason)) return "缺料";
    return "受限";
  }
  function stockBar(owned, needed) {
    const percent = needed > 0 ? Math.max(0, Math.min(100, owned / needed * 100)) : 0;
    return `<span class="ca-meter" aria-hidden="true"><i style="width:${percent}%"></i></span>`;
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
  function inspectMachine(b, dim, id, r) {
    const g = b.Game;
    const dev = g.state.devices.find((d2) => d2.id === id && d2.dim === dim && d2.deployed);
    if (!dev) return;
    const d = dev;
    const context = orderContext(d, b);
    const list = [d.order, ...d.queue || []].filter((x) => !!x);
    const same = list.some((o) => o.recipe === r.id);
    const status = dev.paused ? "已暂停" : dev.status || "状态未知";
    const recipe = g.machineRecipes?.(dev.type)?.find((row) => row.id === r.id);
    const reason = typeof g.order !== "function" || typeof g.save !== "function" || !g.automaticOnlyMachine ? "请去原版下单" : dev.paused ? "已暂停，请先在设备恢复" : context.kind !== "manual" || !recipe || d.pendingOrder || !d.order && (d.active || list.length) ? context.kind === "group" ? "设备组，请去原版下单" : "特殊设备或正在换方，请去原版下单" : orderSlots(d, context.limit).full ? "订单槽已满" : list.some((o) => o.automatic || o.mode !== "finite") ? "自动或循环订单，请去原版处理" : /缺电|缺少电力|等待供电|电力不足|电量不足|供电不足|电压不足|能量不足/.test(status) ? "供电不足，请检查设备" : "";
    const number = g.containerNumber?.(dev) ?? id;
    const name = (dev.label?.trim() || b.ITEMS[dev.type]?.name || dev.type) + " #" + number;
    const fluids = readDeviceFluids(b, dev).filter((f) => (recipe?.input?.[f.fluidId] || r.catalogInput?.[f.fluidId] || 0) > 0).map((f) => "机内 " + (b.ITEMS[f.fluidId]?.name || f.fluidId) + " " + Math.floor(f.n) + " mB");
    const stamp = JSON.stringify([id, dev.type, dim, name, recipe, list.map((o) => [o.recipe, o.mode, o.batch, o.output]), d.output, d.config]);
    return {
      id,
      dev,
      list,
      name,
      reason,
      stamp,
      recipe,
      fluids,
      status: status + " · 订单 " + list.length + (same ? " · 已有同配方" : "")
    };
  }
  function submitOrder(b, dim, r, previous, batches2 = 1) {
    const g = b.Game;
    if (!Number.isSafeInteger(batches2) || batches2 < 1 || batches2 > 999) return "订单批数必须为 1–999";
    const next = inspectMachine(b, dim, previous.id, r);
    if (!next || next.dev !== previous.dev || !g.order || !g.save || next.reason || next.stamp !== previous.stamp || next.list.some((o, i) => previous.list[i] !== o))
      return next?.reason || "设备或队列已变化，请重新选择";
    const { id, list } = next;
    let accepted = false;
    try {
      g.order(id, r.id, "finite", batches2, "machine", false);
      accepted = true;
      const saved = g.save();
      b.render();
      const d = g.state.devices.find((x) => x.id === id && x.deployed && x.dim === dim);
      const queued = list.length > 0;
      const added = queued ? d?.queue?.[list.length - 1] : d?.order;
      if (saved !== true || !d || !added || added.recipe !== r.id || added.batch !== batches2 || added.mode !== "finite" || added.remaining !== batches2 || added.done !== 0 || added.automatic || (queued ? added.output : d.output) !== "machine" || list.includes(added) || (d.queue?.length ?? 0) !== list.length || list.some((o, i) => o !== (i ? d.queue?.[i - 1] : d.order)))
        return "写入或保存未确认，请核对设备，勿重复提交";
      return { text: queued ? "已排队 · 前有 " + list.length + " 单 · 定量 " + batches2 + " 批" : "已接单 · 定量 " + batches2 + " 批", id };
    } catch (err) {
      return accepted ? "保存或刷新未确认，请核对设备" : err instanceof Error ? err.message : "未确认，请核对设备";
    }
  }
  const BATCH_PRESETS = [1, 8, 16, 32, 64];
  const batches = (n) => Math.min(999, Math.max(1, Math.floor(n) || 1));
  class RecipeAction {
    constructor(bridge, host, item, recipe, card, draft, explore = false) {
      this.bridge = bridge;
      this.host = host;
      this.item = item;
      this.recipe = recipe;
      this.card = card;
      this.explore = explore;
      this.binding = host.demand();
      this.state = bridge.Game.state;
      this.fingerprint = JSON.stringify(recipe);
      this.world = host.dim();
      this.step = this.match(this.binding);
      this.raw = draft ?? String(batches(this.step ?? 1));
      this.edited = draft != null;
      this.choosing = !card;
      this.el.className = "ca-operation";
      this.el.oninput = (e) => {
        const input = e.target;
        if (input.dataset.batch) this.edit(input.value);
      };
      this.el.onchange = (e) => {
        const input = e.target;
        if (input.dataset.batch && this.raw !== String(this.count)) this.edit(String(this.count));
      };
      this.el.onclick = (e) => {
        const btn = e.target.closest("button");
        if (!btn || btn.disabled || !this.el.contains(btn)) return;
        const { n, machine, cs } = btn.dataset;
        if (!n && !machine && !cs) return;
        e.stopPropagation();
        if (this.busy || e.detail > 1) return;
        if (n) return this.edit(n);
        this.busy = true;
        try {
          if (machine) {
            this.choosing = !this.choosing || machine === "locate";
            this.confirm = "";
            this.update();
            this.el.querySelector(machine === "locate" ? "[data-cs=locate]" : "[data-cs=order]")?.focus();
          } else if (cs?.endsWith("-machine")) {
            const ids = this.ids();
            this.selected = ids[(ids.indexOf(this.selected) + (cs === "next-machine" ? 1 : -1) + ids.length) % ids.length];
            this.confirm = this.error = "";
            this.update();
          } else if (cs === "reopen") {
            this.binding = this.host.demand(true);
            this.step = this.match(this.binding);
            this.lost = this.edited = false;
            this.selected = this.confirm = this.error = "";
            this.update();
          } else if (cs) this.submit(cs);
        } finally {
          this.busy = false;
        }
      };
    }
    el = document.createElement("div");
    binding;
    step;
    lost = false;
    world;
    state;
    fingerprint;
    edited = false;
    raw = "";
    selected = "";
    choosing = false;
    choice;
    confirm = "";
    busy = false;
    previous = "";
    local = {};
    error = "";
    stock;
    beforeCraft;
    crafted;
    get count() {
      return batches(Number(this.raw));
    }
    get draft() {
      return this.edited ? this.raw : void 0;
    }
    get expired() {
      return this.lost;
    }
    get manual() {
      return isManualCraftRecipe(this.bridge, this.recipe) && !this.recipe.castingOnly;
    }
    get record() {
      return this.step ? this.binding.receipts.get(this.recipe.id) : this.local;
    }
    match(d) {
      return demandStep(d.solved, this.item, this.recipe.id, this.card?.uses)?.batches;
    }
    ids() {
      return findDeployedMachinesForRecipe(this.bridge, this.host.dim(), this.recipe);
    }
    edit(value) {
      this.edited = true;
      this.raw = value;
      this.error = this.confirm = "";
      this.update();
    }
    label(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    icon(id) {
      return craftIcon(this.bridge.itemImage?.(id));
    }
    owned(id) {
      return this.stock?.owned(id) ?? this.bridge.Game.count?.(id, this.host.dim()) ?? 0;
    }
    get issue() {
      const r = this.recipe;
      if (this.binding.stale) return STALE;
      if (this.lost) return "计划步骤已变化，请重新查看";
      if (this.host.visiting()) return "参观中，无法操作";
      if (!Number.isInteger(Number(this.raw)) || Number(this.raw) !== this.count) return "请输入 1–999 的整数批数";
      if (this.fingerprint !== JSON.stringify(r)) return "配方已变化，请重新查看";
      if (!validRecipe(this.bridge, this.card?.uses ? r.out : this.item, r) || r.structure || r.castingOnly || ["rocket", "launchPad"].includes(r.out)) return "此配方仅供查看";
      if (this.manual && typeof this.state.stats?.crafted !== "number") return "当前版本无法核对合成回执";
      return "";
    }
    sync(d) {
      const step = this.match(d);
      if (this.binding.receipts !== d.receipts || d.stale) this.confirm = "";
      if (this.binding.receipts !== d.receipts && this.step != null || this.state !== this.bridge.Game.state || this.step != null && step == null) this.lost = true;
      if (!this.lost) {
        this.binding = d;
        if (step !== this.step) this.confirm = "";
        this.step = step;
        if (!this.edited) this.raw = String(batches(step ?? 1));
      }
      if (this.world !== this.host.dim()) {
        this.world = this.host.dim();
        this.stock = void 0;
        this.choosing = false;
        this.selected = this.confirm = "";
        this.error = "世界已变化，请重新核对";
      }
    }
    update() {
      this.sync(this.host.demand());
      this.stock = this.bridge.Game.craftQuantityReader?.(this.world, this.stock);
      const html = this.render();
      if (html === this.previous) return;
      this.previous = html;
      const focused = this.el.querySelector(":focus");
      const key2 = focused?.getAttributeNames().find((k) => ["data-cs", "data-n", "data-batch", "data-facts", "data-machine", "data-plan", "data-bookmark-recipe"].includes(k));
      const template = document.createElement("template");
      template.innerHTML = html;
      const input = this.el.querySelector("[data-batch]");
      if (input) {
        if (input.value !== this.raw) input.value = this.raw;
        const footer = this.el.querySelector(".ca-footer");
        const next = template.content.querySelector(".ca-footer");
        for (const selector of [".ca-presets", ".ca-actions"])
          footer.querySelector(selector).replaceWith(next.querySelector(selector));
        for (const child of [...this.el.childNodes]) if (child !== footer) child.remove();
        while (next.previousSibling) this.el.prepend(next.previousSibling);
        while (next.nextSibling) this.el.append(next.nextSibling);
      } else this.el.replaceChildren(template.content);
      if (key2 && focused) this.el.querySelector(`[${key2}="${CSS.escape(focused.getAttribute(key2))}"]`)?.focus({ preventScroll: true });
    }
    submit(key2) {
      const n = this.count, dim = this.world, step = this.step, r = this.recipe, b = this.bridge;
      const device = this.choice;
      const d = this.host.demand(true);
      this.sync(d);
      const fail = (msg) => {
        this.error = msg;
        this.confirm = "";
        this.update();
      };
      if (this.issue || dim !== this.world || step !== this.step || document.hidden || !this.el.isConnected)
        return fail(this.issue || "预览已变化，请重新核对");
      if (!this.manual && (!device || !this.ids().includes(device.id) || inspectMachine(b, dim, device.id, r)?.stamp !== device.stamp)) return fail("设备或队列已变化，请重新选择");
      if (device && key2 === "locate") {
        this.confirm = "";
        this.host.locate(device.id);
        return;
      }
      if (device && key2 === "native" && b.factoryRecipePicker) {
        this.choosing = false;
        this.confirm = this.error = "";
        this.update();
        b.factoryRecipePicker(device.id, false, false, { recipe: r.id, batches: n });
        document.getElementById("dialog")?.addEventListener("close", () => this.host.refresh(), { once: true });
        return;
      }
      if (key2 !== (this.manual ? "make" : "order")) return;
      const blocked = this.manual ? manualIssue(b, dim, r, n) : device?.reason;
      if (blocked) return fail(blocked);
      const stamp = JSON.stringify([n, dim, device?.stamp, this.record]);
      if ((this.record?.success || this.record?.failure || device?.list.some((o) => o.recipe === r.id)) && this.confirm !== stamp) {
        this.confirm = stamp;
        this.update();
        return;
      }
      this.error = this.confirm = "";
      const world = b.Game.dimensions?.().find((w) => w.id === dim)?.name || dim;
      let failure = "", result = "";
      if (device) {
        const order = submitOrder(b, dim, r, device, n);
        if (typeof order === "string") failure = order;
        else result = device.name + (device.list.length ? " 已排队 " : " 已接单 ") + n + " 批，未确认交付";
      } else {
        const crafted = () => b.Game.state.stats.crafted;
        this.beforeCraft?.();
        const before = crafted();
        const made = makeManual(b, dim, r, n, this.host.visiting());
        if (!made.ok) failure = made.msg || "操作未确认，请核对库存";
        else if (crafted() !== before + n) failure = "合成结果未确认，请核对库存";
        else result = "已合成 " + n + " 批";
      }
      const record = failure ? { success: this.record?.success, failure: [world, device?.name, n + " 批", failure].filter(Boolean).join(" · ") } : { success: world + " · " + result };
      if (this.step) d.receipts.set(r.id, record);
      else this.local = record;
      this.host.refresh();
      if (!device && !failure && !d.pinned) this.crafted?.(d.solved, this.host.demand().solved);
      this.update();
    }
    unit(id) {
      return this.bridge.ITEMS[id]?.fluid ? " mB" : "";
    }
    slot(id, count, output) {
      const have = this.owned(id), unit = this.unit(id), label = this.label(id);
      const missing = !output && have < count && this.bridge.Game.state.mode !== "sandbox";
      const title = `${label} · ${output ? "产出" : "需要"} ${count}${unit} · 本地持有 ${have}${unit}`;
      const repeat = output && this.item === id;
      const tag = this.card ? "button" : "span";
      return `<${tag} class="ca-slot ${missing ? "ca-lack" : ""}" data-gt3d-item="${escapeHtml(id)}" ${hint(title)}>
      ${this.icon(id)}<span>${repeat ? "" : `<span class="ca-slot-name">${escapeHtml(label)}</span>`}
      <b>×${formatCount(count)}${unit}</b>${output ? "" : stockBar(have, count)}</span></${tag}>`;
    }
    render() {
      const r = this.recipe;
      const { Game, Catalog, ITEMS } = this.bridge, dim = this.host.dim();
      const rid = escapeHtml(r.id), n = this.count;
      const manual = this.manual;
      const max2 = manual ? Math.min(999, Game.craftMax?.(r.id, dim) || 0) : 0;
      const ids = manual ? [] : this.ids();
      const machines = ids.length;
      const reason = this.issue || (manual ? manualIssue(this.bridge, dim, r, n) : "");
      const status = manual ? reason ? issueLabel(reason) : `可做 ${max2}` : machines ? `${machines} 台` : "无设备";
      const machine = manual ? "手工" : Game.recipeMachineLabel?.(r) || r.machine || "机器";
      const icon = manual ? "bench" : r.machine;
      const facts = recipeFacts(r);
      const full = manual ? `可合成 ${max2} 批` : machines ? `${machines} 台设备可用` : "暂无可用设备";
      const tools = Object.entries(recipeToolsMap(r)).map(([id, wear]) => `${Catalog?.toolLabel?.(id) || id} · 耐久 ${wear * n}`);
      const inputs = Object.entries(recipeInputsMap(r, manual));
      const catalysts = Object.entries(r.catalysts ?? {});
      const outputs = Object.entries(recipeOutputsMap(r));
      const saved = this.card?.saved, open = this.card?.open;
      const presets = BATCH_PRESETS.map((count) => `<button data-n="${count}" aria-pressed="${n === count}" aria-label="${count} 批">${count}</button>`).join("");
      const details = [machine, full, ...facts, ...tools, reason].filter(Boolean).join(" · ");
      const amount = (id, count) => `${escapeHtml(this.label(id))} ${this.owned(id)}/${count}${this.unit(id)}`;
      const meta = !this.card ? "" : `
      <div class="ca-row ca-meta">
        <button data-facts aria-expanded="${open}" ${hint(open ? "收起配方详情" : "展开配方详情", "配方详情 · " + details)}>
          ${icon && ITEMS[icon] ? this.icon(icon) : glyph("machine")}<b>${escapeHtml(machine)}</b>
          ${r.seconds ? `<span class="ca-time">${glyph("clock")}${r.seconds}s</span>` : ""}
          ${tools.length ? glyph("tool") : ""}${catalysts.length ? "<span>催化</span>" : ""}
          <span class="ca-badge ${reason || !manual && !machines ? "ca-lack" : ""}">${status}</span>${glyph("down")}
        </button>
        <button data-bookmark-recipe="${rid}" ${hint(saved ? "取消配方收藏" : "收藏配方")} aria-pressed="${saved}">${saved ? "★" : "☆"}</button>
      </div>
      ${open ? `<div class="ca-facts">
        ${reason ? `<strong class="ca-lack">${escapeHtml(reason)}</strong>` : ""}
        <div>${escapeHtml([machine, full, ...facts].join(" · "))}</div>
        ${inputs.length ? `<div>持有 / 需要　${inputs.map(([id, count]) => amount(id, count * n)).join(" · ")}</div>` : ""}
        ${tools.length ? `<div>${escapeHtml(tools.join(" · "))}</div>` : ""}
        ${catalysts.map(([id, count]) => `<button data-gt3d-item="${escapeHtml(id)}" ${hint(`催化剂 · ${this.label(id)} × ${count}`)}>${this.icon(id)}催化剂 · ${amount(id, count)}</button>`).join("")}
      </div>` : ""}`;
      const old = this.choice;
      this.choice = void 0;
      let picker = "";
      if (!manual && this.choosing && !this.lost && !this.binding.stale) {
        if (!this.selected) this.selected = ids[0];
        const c = this.choice = ids.includes(this.selected) ? inspectMachine(this.bridge, dim, this.selected, r) : void 0;
        if (old && (!c || old.stamp !== c.stamp || old.dev !== c.dev)) this.confirm = "";
        const nav = (key2, text) => `<button data-cs="${key2}-machine" aria-label="${key2 === "next" ? "下一" : "上一"}台机器">${text}</button>`;
        if (!c && ids.length) picker = "设备已变化，请重新选择 " + nav("next", "›");
        if (c) picker = `<div class="cs-machine">${ids.length > 1 ? nav("prev", "‹") : ""}
        <span>${escapeHtml(c.name)}${ids.length > 1 ? " · " + (ids.indexOf(c.id) + 1) + "/" + ids.length : ""}</span>
        ${ids.length > 1 ? nav("next", "›") : ""}</div>
        <div>${escapeHtml([c.status, ...c.fluids, c.reason].filter(Boolean).join(" · "))}</div>
        <div>定量 ${n} 批 · 输出到机器</div>
        <div class="ca-row ca-actions"><button data-cs="locate">定位</button>
        ${this.bridge.factoryRecipePicker ? `<button data-cs="native" ${reason ? "disabled" : ""}>原版下单</button>` : ""}
        ${c.reason ? "" : `<button class="ca-primary" data-cs="order" ${reason ? "disabled" : ""}>${this.confirm ? "确认" : ""}${c.list.length ? "排队" : "下单"} ${n} 批</button>`}</div>`;
      }
      const buffered = readMachineBufferStock(this.bridge, dim, this.item);
      const context = this.explore ? (this.step ? "" : "自由制作 · ") + "本次 " + n + " 批" + (this.step && !this.edited ? this.binding.pinned ? " · 固定清单预填" : " · 清单预填" : "") : this.step ? (this.binding.pinned ? "固定时 · " : "") + (this.binding.plan.targets.length > 1 ? "整单" : "计划") + " " + this.step + " 批 · 本次 " + n + " 批" : "自由制作";
      const receipt = receiptText(this.record);
      const detail = [...!this.card ? facts : [], ...tools, ...catalysts.map(([id, q]) => "保留 " + this.label(id) + " ×" + q)];
      return `${meta}
      <div class="ca-context">${context}${manual ? " · 本地可做 " + max2 + " 批" : ""}</div>
      ${!this.card ? '<div class="ca-available">本地可用 ' + escapeHtml(this.label(this.item)) + " " + this.owned(this.item) + this.unit(this.item) + (buffered ? " · 机器内 " + buffered + this.unit(this.item) : "") + "</div>" : ""}
      <div class="ca-flow"><div>${inputs.map(([id, count]) => this.slot(id, count * n, false)).join("") || "免原料"}</div>
        <strong>→</strong><div>${outputs.map(([id, count]) => this.slot(id, count * n, true)).join("")}</div></div>
      ${detail.length && !open ? `<div>${escapeHtml(detail.join(" · "))}</div>` : ""}
      <div class="ca-row ca-footer">
        <div class="ca-row ca-controls"><label><input type="number" min="1" max="999" value="${escapeHtml(this.raw)}" data-batch="${rid}" aria-label="批次"> 批</label>
          <div class="ca-row ca-presets">${presets}${manual ? `<button data-n="${max2}" ${max2 ? "" : "disabled"}>最大</button>` : ""}</div>
        </div>
        <div class="ca-row ca-actions">${this.card ? `<button data-plan ${hint("加入清单")}>${glyph("plan")}加清单</button>` : ""}
          ${manual ? `<button class="ca-primary" data-make data-cs="make" ${reason ? "disabled" : ""}>${this.confirm ? "确认" : ""}合成 ${n} 批</button>` : machines && (this.card || !this.choosing) ? `<button data-machine="locate" ${hint("定位机器")}>${glyph("locate")}</button><button class="ca-primary" data-machine="order" aria-expanded="${this.choosing}">选机</button>` : ""}</div>
      </div>
      ${picker ? `<div class="ca-device">${picker}</div>` : ""}
      <div role="status" class="ca-result">
        ${receipt ? `<div class="ca-recent">${escapeHtml(receipt)}</div>` : ""}
        ${this.confirm ? "请核对上次操作，确认再次" + (manual ? "合成" : "下单") : ""}
        ${escapeHtml(this.error || reason || (!manual && !machines ? "本维度未部署匹配设备" : ""))}
        ${this.lost && this.card ? '<button data-cs="reopen">重新查看</button>' : ""}
      </div>`;
    }
  }
  function ensureBookmarks(state) {
    const marks = state.bookmarks ??= {};
    if (!Array.isArray(marks.items)) marks.items = [];
    if (!Array.isArray(marks.recipes)) marks.recipes = [];
    return marks;
  }
  function readBookmarks(bridge) {
    const { items, recipes } = ensureBookmarks(bridge.Game.state);
    const savedItems = new Set(items.map((id) => bridge.Catalog?.itemId?.(id) ?? id));
    const savedRecipes = new Set(getBookmarkedRecipeIds(bridge));
    return { savedItems, savedRecipes, signature: JSON.stringify([items, recipes]) };
  }
  function favoriteFirst(ids, saved) {
    const favorites = [], rest = [];
    for (const id of ids) (saved.has(id) ? favorites : rest).push(id);
    return favorites.concat(rest);
  }
  function orderRecipes(rows, saved, uses, isManual, isReady) {
    if (uses) return rows;
    const favorites = [], ready = [], manual = [], other = [];
    for (const row of rows) {
      if (saved.has(row.id)) favorites.push(row);
      else if (!isManual(row)) other.push(row);
      else if (isReady?.(row)) ready.push(row);
      else manual.push(row);
    }
    return favorites.concat(ready, manual, other);
  }
  function starNote(b, host, dialog, current, source, rootId, shine, go, locate2, refreshUsage) {
    const note = dialog.querySelector(".cs-note");
    const face = note.querySelector(".cs-face");
    const label = (id) => b.ITEMS[id]?.name || id;
    const game = b.Game;
    const btn = (key2, text) => '<button data-cs="' + key2 + '">' + escapeHtml(text) + "</button>";
    const unit = (id) => b.ITEMS[id]?.fluid ? " mB" : "";
    const title = () => "<strong>" + escapeHtml(label(current().id)) + "</strong>";
    const signature = () => JSON.stringify([
      host.dim(),
      host.plan(),
      readBookmarks(b).signature,
      game.state.mode,
      game.state.settings?.strict,
      current().recipe
    ]);
    let jump;
    let action;
    const drafts = /* @__PURE__ */ new WeakMap();
    let opener = "";
    function reset(restore = false) {
      if (restore && action?.draft && !action.expired) drafts.set(source(), action.draft);
      if (!restore && current()) drafts.delete(source());
      jump = action = void 0;
      face.hidden = true;
      face.replaceChildren();
      note.classList.remove("flipped");
      if (restore) refreshUsage();
      if (restore) note.querySelector('[data-cs="' + opener + '"]')?.focus({ preventScroll: true });
    }
    function show(lines, extra = "") {
      note.classList.add("flipped");
      face.hidden = false;
      face.innerHTML = title() + '<div class="cs-lines" role="status">' + lines.map((l) => "<div>" + escapeHtml(l) + "</div>").join("") + '</div><div class="cs-actions">' + btn("dismiss", "返回") + extra + "</div>";
      note.scrollTop = 0;
      const list = face.querySelector(".cs-lines");
      if (list.scrollHeight > list.clientHeight) list.tabIndex = 0;
      face.querySelector("[data-cs=dismiss]")?.focus({ preventScroll: true });
    }
    function onRoute(s) {
      if (s.planRecipe) return false;
      if (!host.entry || host.demand().pinned) return true;
      const plan = host.plan();
      const explicit = s.index ? void 0 : s.recipe?.id;
      return pickRecipeForItem(b, s.id, plan, [...readBookmarks(b).savedRecipes], explicit).recipe?.id === s.recipe?.id;
    }
    const ready = (s) => !!s?.recipe && s.stop !== "cycle" && onRoute(s) && validRecipe(b, s.id, s.recipe) && !manualIssue(b, host.dim(), s.recipe, 1);
    function tick() {
      action?.update();
    }
    function preview() {
      const s = current(), r = s.recipe;
      if (!r || s.planRecipe || s.stop === "cycle" || !validRecipe(b, s.id, r) || host.visiting())
        return show([host.demand().stale ? STALE : "当前无法操作，请重新查看"]);
      if (!onRoute(s)) return show(["清单选方已变化，请重新打开星图"]);
      const dim = host.dim();
      let wasReady = false, saved = "";
      note.classList.add("flipped");
      face.hidden = false;
      face.innerHTML = title() + '<div class="cs-actions">' + btn("dismiss", "返回") + btn("lookup", "查看配方") + '</div><div class="cs-outcome"></div>';
      const explore = dialog.dataset.display === "all";
      action = new RecipeAction(b, host, s.id, r, void 0, drafts.get(source()), explore);
      face.querySelector(".cs-actions").before(action.el);
      action.update();
      note.scrollTop = 0;
      action.el.querySelector("[data-batch]")?.focus({ preventScroll: true });
      action.beforeCraft = () => {
        saved = signature();
        wasReady = ready(s.parent);
      };
      const outcome = (lines, extra = "") => {
        const result = face.querySelector(".cs-outcome");
        result.innerHTML = lines.map(escapeHtml).join(" · ") + extra;
        result.setAttribute("role", "status");
      };
      action.crafted = (before, after) => {
        const reaches = !wasReady && ready(s.parent);
        shine(s, reaches);
        const lines = [];
        const outputs = new Set(Object.keys(recipeOutputsMap(r)).filter((k) => recipeOutputsMap(r)[k] > 0));
        outputs.forEach((id) => host.produced.add(id));
        if (explore || signature() !== saved) {
          if (reaches) lines.push(label(s.parent.id) + "现在可以做了");
          return outcome(lines);
        }
        const loss = after.targets.find((t) => !t.done && before.targets.some((x) => x.itemId === t.itemId && x.done));
        const enough = after.targets.find((t) => outputs.has(t.itemId) && t.done && before.targets.some((x) => x.itemId === t.itemId && !x.done));
        if (loss) lines.push(label(loss.itemId) + "已低于目标数量");
        else if (enough && enough.itemId !== s.id) lines.push(label(enough.itemId) + "现有 " + enough.owned + unit(enough.itemId));
        else if (reaches) lines.push(label(s.parent.id) + "现在可以做了");
        else {
          const opportunity = (now = host.solve()) => newOpportunities(before, now, outputs, rootId()).find((t2) => {
            const next = b.RECIPE_BY_ID?.[t2.recipeId];
            return next && validRecipe(b, t2.itemId, next) && !manualIssue(b, dim, next, 1);
          });
          const t = opportunity(after);
          if (t) {
            lines.push("《" + host.plan().name + "》的" + label(t.itemId) + "现在可以做了");
            jump = () => {
              if (saved !== signature() || opportunity()?.itemId !== t.itemId) return outcome(["计划或库存已变化，请重新查看"]);
              go({ kind: "target", id: t.itemId });
            };
            return outcome(lines, btn("jump", "去看 ›"));
          }
        }
        outcome(lines);
      };
    }
    function handle(key2) {
      if (key2 === "dismiss") reset(true);
      else if (key2 === "preview") {
        opener = key2;
        preview();
      } else if (key2 === "lookup") {
        const s = current();
        if (action && !action.expired) host.transfer(action);
        else if (s.recipe && drafts.has(source())) host.transfer({ item: s.id, recipe: s.recipe, draft: drafts.get(source()) });
        return false;
      } else if (key2 === "jump") jump?.();
      else if (key2 === "relation") {
        opener = key2;
        const s = current();
        const plan = host.plan();
        const fact = relation(plan, host.solve(), s.id, s.recipe, s.material);
        if (host.demand().pinned) {
          fact.text = "固定时 · " + fact.text.replace("现有", "持有").replace(" · 已手动勾选", "") + (s.recipe && host.checked(s.recipe.id) ? " · 已手动勾选" : "");
        }
        const target = plan.targets.find((t) => t.itemId === s.id);
        const row = fact.row;
        jump = () => row && locate2(row);
        show(
          [
            "《" + plan.name + "》",
            ...target && !fact.text.startsWith("目标 ") ? ["需求 " + target.qty + unit(s.id)] : [],
            fact.text + (row?.kind === "target" && !fact.different ? unit(s.id) : "") + (fact.text === "直接用于工序" && row ? " · " + label(row.id) : "")
          ],
          row ? btn("jump", "在清单中看") : ""
        );
      } else return false;
      return true;
    }
    return { reset, handle, tick, active: () => !face.hidden };
  }
  const STAR_LIMIT = 216;
  const rings = [0, 132, 222, 301, 371, 432, 488];
  const MAX_VISITS = 262144;
  const tau = Math.PI * 2;
  function starFavorites(star, marks) {
    return {
      item: marks.savedItems.has(star.id),
      recipe: !!star.recipe && marks.savedRecipes.has(star.recipe.id)
    };
  }
  function upstream(s, up) {
    while (up-- > 0 && s.parent) s = s.parent;
    return s;
  }
  function starTree(bridge, target, saved, route) {
    const strict = bridge.Game.state.settings?.strict;
    const manual = (r) => !r.castingOnly && isManualCraftRecipe(bridge, r);
    const norm = (id) => bridge.Catalog?.itemId?.(id) ?? id;
    const savedIds = [...saved];
    const inputCache = /* @__PURE__ */ new Map();
    function inputs(r) {
      let row = inputCache.get(r);
      if (!row) {
        row = Object.entries(recipeInputsMap(r, manual(r))).filter(([id, q]) => Number.isFinite(q) && q > 0 && !(route && bridge.ITEMS[id]?.tool));
        inputCache.set(r, row);
      }
      return row;
    }
    const catalysts = /* @__PURE__ */ new Map();
    function retained(r) {
      if (!route || !r.catalysts) return [];
      let row = catalysts.get(r);
      if (!row) {
        row = Object.entries(r.catalysts).filter(([key2, q]) => {
          const id = norm(key2), item = bridge.ITEMS[id];
          return q > 0 && !item?.device && !item?.container && !inputs(r).some(([k]) => norm(k) === id);
        });
        catalysts.set(r, row);
      }
      return row;
    }
    const cache2 = /* @__PURE__ */ new Map();
    function options(id, root2) {
      const cached = cache2.get(id);
      if (cached) return cached;
      const explicit = root2 ? route?.rootRecipe : void 0;
      const choice = route && pickRecipeForItem(bridge, id, route.plan, savedIds, explicit);
      const forced = explicit || route?.plan.recipeOverrides[id];
      const fixed = route?.pin ? root2 ? explicit ? route.pin.solved.steps.find((t) => t.itemId === id && t.recipeId === explicit)?.recipe : void 0 : route.pin.intermediate.get(id) : void 0;
      const preferred = fixed ?? choice?.recipe;
      const valid = (r) => (!strict || r.audited) && Number.isFinite(recipeOutputsMap(r)[id]);
      let result;
      if (!fixed && forced && preferred?.id !== (bridge.Catalog?.recipeId?.(forced) ?? forced)) {
        result = { rows: [], boundary: "清单指定配方已不可用" };
      } else if (!fixed && route && choice && !preferred) {
        result = { rows: [], material: true, boundary: route.plan.stopItems.includes(id) ? "清单到此为止" : choice.candidates.length ? "清单未选方" : "底层原料" };
      } else if (!fixed && preferred && !valid(preferred)) {
        result = { rows: [], boundary: "当前配方不可用" };
      } else {
        const rows = orderRecipes((choice?.candidates ?? getCandidateRecipes(bridge, id)).filter(valid), saved, false, manual);
        result = { rows: preferred ? [preferred, ...rows.filter((r) => r.id !== preferred.id)] : rows };
      }
      cache2.set(id, result);
      return result;
    }
    const chain = [];
    let budget = MAX_VISITS;
    function omit(s, id) {
      (s.omitted ??= []).push(id);
      s.stop ??= "limit";
    }
    function node(id, count = 1) {
      return {
        id,
        index: -1,
        parents: [],
        children: [],
        depth: chain.length,
        count,
        alternatives: 0,
        x: 0,
        y: 0,
        angle: 0,
        radius: 0,
        size: 0,
        weight: 0
      };
    }
    function resolve(id) {
      const opts = options(id, !chain.length);
      const depth = chain.length;
      if (!opts.rows.length) {
        const star = node(id);
        star.boundary = opts.boundary;
        star.material = opts.material;
        return { star, returns: Infinity, blocked: false };
      }
      let best, rank = Infinity, firstReturn = Infinity;
      const trials = /* @__PURE__ */ new Map();
      for (const r of opts.rows) {
        if (best && budget <= 0) break;
        if (best) {
          const repeats = ([key2]) => {
            const child = norm(key2);
            return child === id || chain.some((p) => p.id === child);
          };
          if (inputs(r).some(repeats) || retained(r).some(repeats)) continue;
          if (rank === 1 && depth < rings.length - 1 && inputs(r).some(([key2]) => {
            const first2 = options(norm(key2), false).rows[0];
            return first2 && (inputs(first2).some(repeats) || retained(first2).some(repeats));
          })) continue;
        }
        const star = node(id);
        star.recipe = r;
        star.alternatives = opts.rows.length - 1;
        if (route && r !== opts.rows[0]) star.planRecipe = opts.rows[0].id;
        chain.push(star);
        let returns = Infinity, blocked = false;
        const add = (key2, q, keep2) => {
          const child = norm(key2);
          const back = chain.findIndex((p) => p.id === child);
          if (back !== -1) {
            (star.backs ??= []).push({ id: child, up: depth - back });
            returns = Math.min(returns, back);
            blocked = true;
          } else if (depth >= rings.length - 1 || --budget < 0) {
            star.depthLimit = depth >= rings.length - 1;
            omit(star, child);
          } else if (keep2) {
            const leaf = node(child, q);
            leaf.boundary = "配方保留";
            star.children.push(leaf);
          } else {
            let next = trials.get(child);
            if (!next) {
              next = resolve(child);
              trials.set(child, next);
            }
            star.children.push(next.star);
            returns = Math.min(returns, next.returns);
            blocked ||= next.blocked;
          }
        };
        for (const [key2, q] of retained(r)) add(key2, q, true);
        for (const [key2, q] of inputs(r)) {
          if (blocked && best) break;
          add(key2, q, false);
        }
        chain.pop();
        if (!best) firstReturn = returns;
        const score = blocked ? 2 : returns <= depth ? 1 : 0;
        if (score < rank) {
          best = { star, returns: firstReturn, blocked };
          rank = score;
          if (!score) break;
        }
      }
      return best;
    }
    const visits = [resolve(norm(target)).star];
    for (const s of visits) {
      const r = s.recipe;
      if (r && s.children.length) {
        const batches2 = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
        const amounts = new Map(inputs(r).map(([key2, q]) => [norm(key2), q * batches2]));
        for (const c of s.children) {
          c.parent = s;
          c.count = amounts.get(c.id) ?? c.count;
        }
      }
      for (const back of s.backs ?? []) {
        let member = s;
        member.stop = "cycle";
        for (let i = 0; i < back.up; i++) {
          member = member.parent;
          member.stop = "cycle";
        }
      }
      visits.push(...s.children);
    }
    const intern = /* @__PURE__ */ new Map(), nodes = [];
    for (let i = visits.length - 1; i >= 0; i--) {
      const s = visits[i];
      s.children = [...new Set(s.children.map((c) => nodes[c.index]))];
      const key2 = JSON.stringify([
        s.id,
        s.recipe?.id,
        s.boundary,
        s.material,
        s.stop,
        s.planRecipe,
        s.backs,
        s.depthLimit,
        s.omitted,
        s.children.map((c) => c.index)
      ]);
      let node2 = intern.get(key2);
      if (!node2) {
        node2 = s;
        node2.index = nodes.length;
        intern.set(key2, node2);
        nodes.push(node2);
      }
      node2.count = s.count;
      s.index = node2.index;
    }
    const root = nodes[visits[0].index];
    const queue = [root], seen = new Set(queue);
    for (const s of queue) for (const c of s.children) if (!seen.has(c)) {
      seen.add(c);
      c.parent = s;
      c.depth = s.depth + 1;
      queue.push(c);
    }
    const keep = /* @__PURE__ */ new Set([root]), ids = /* @__PURE__ */ new Set([root.id]);
    function reserve(s) {
      const path = [];
      for (let p = s; p && !keep.has(p); p = p.parent) path.push(p);
      if (keep.size + path.length <= STAR_LIMIT) for (const p of path) {
        keep.add(p);
        ids.add(p.id);
      }
    }
    if (queue.length > STAR_LIMIT) {
      for (const c of root.children) if (route?.need?.has(c.id)) reserve(c);
      for (const c of root.children) reserve(c);
      for (const s of queue) if (!ids.has(s.id) && route?.need?.has(s.id)) reserve(s);
      for (const s of queue) if (!ids.has(s.id)) reserve(s);
    }
    for (const s of queue) reserve(s);
    const stars = queue.filter((s) => keep.has(s));
    stars.forEach((s, i) => {
      s.index = i;
      s.children = s.children.filter((c) => {
        if (!keep.has(c)) {
          omit(s, c.id);
          return false;
        }
        c.parents.push(s);
        return true;
      });
    });
    const primary = (s) => s.children.filter((c) => c.parent === s);
    const last = stars[stars.length - 1].depth;
    const sparse = stars.length < 24;
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i], d = s.depth;
      s.radius = d ? rings[d] * Math.min(2.25, 488 / rings[last]) : 0;
      s.size = d ? [0, 64, 48, 39, 33, 28, 23][d] * (sparse ? 1.25 : 1) : sparse ? 124 : 100;
      s.weight = Math.max((s.size + 9) / Math.max(1, s.radius), primary(s).reduce((n, c) => n + c.weight, 0));
    }
    function fan(s, center, span) {
      const children = primary(s);
      const total = children.reduce((n, c) => n + c.weight, 0);
      let a = center - span / 2;
      for (const c of children) {
        const arc = span * c.weight / total;
        c.size = Math.min(c.size, arc * c.radius * 0.82);
        const mid = a + arc / 2;
        c.angle = mid + 0.105 * (c.depth - 1);
        c.x = Math.cos(c.angle) * c.radius;
        c.y = Math.sin(c.angle) * c.radius;
        fan(c, mid, Math.min(arc, 2.35));
        a += arc;
      }
    }
    const first = root.children[0];
    if (first) {
      const total = root.children.reduce((n, c) => n + c.weight, 0);
      const leadingWeight = root.children.slice(0, Math.ceil(root.children.length / 3)).reduce((n, c) => n + c.weight, 0);
      fan(root, Math.PI / 2 - Math.PI * leadingWeight / total - 0.18, tau);
    }
    return stars;
  }
  let sky$1;
  let size = "";
  function paintSky(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio, 2, 3200 / Math.max(w, h));
    const key2 = [w, h, scale].join("/");
    if (!sky$1 || size !== key2) {
      sky$1 = document.createElement("canvas");
      sky$1.width = w * scale;
      sky$1.height = h * scale;
      drawSky(sky$1.getContext("2d"), w, h, scale);
      size = key2;
    }
    canvas.width = sky$1.width;
    canvas.height = sky$1.height;
    canvas.getContext("2d").drawImage(sky$1, 0, 0);
  }
  function drawSky(ctx, w, h, scale) {
    ctx.scale(scale, scale);
    let seed = 7812;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const cloud = document.createElement("canvas");
    cloud.width = Math.ceil(w / 3);
    cloud.height = Math.ceil(h / 3);
    const brush = cloud.getContext("2d");
    const pixels = brush.createImageData(cloud.width, cloud.height);
    const field2 = new Float32Array(65536);
    for (let i = 0; i < field2.length; i++) field2[i] = random();
    const at = (x, y) => field2[(x & 255) + ((y & 255) << 8)];
    const mix = (a, b, f) => a + (b - a) * f * f * (3 - 2 * f);
    function noise(x, y) {
      const i = Math.floor(x), j = Math.floor(y);
      return mix(mix(at(i, j), at(i + 1, j), x - i), mix(at(i, j + 1), at(i + 1, j + 1), x - i), y - j);
    }
    for (let y = 0, i = 0; y < cloud.height; y++) {
      for (let x = 0; x < cloud.width; x++) {
        const u = x / cloud.width, v = y / cloud.height;
        const a = 8 * u, b = 6 * v;
        const t = v - 0.8 + 0.64 * u + (noise(a, b) - 0.5) * 0.23;
        const mist = Math.pow(0.46 * noise(a, b) + 0.3 * noise(3 * a, 3 * b) + 0.16 * noise(9 * a, 9 * b) + 0.08 * noise(25 * a, 25 * b), 3) * Math.exp(-14 * t * t);
        pixels.data[i++] = mist * (170 - 125 * u);
        pixels.data[i++] = mist * (85 + 150 * u);
        pixels.data[i++] = mist * 320;
        pixels.data[i++] = 155;
      }
    }
    brush.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(cloud, 0, 0, w, h);
    for (let i = 0; i < w * h / 285; i++) {
      const x = random() * w, y = random() * h, r = random() ** 5;
      ctx.fillStyle = i % 6 ? "#c7eaff" : "#ffd995";
      ctx.globalAlpha = 0.13 + 0.64 * random();
      ctx.beginPath();
      ctx.arc(x, y, 0.35 + 0.8 * r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 0.954) {
        const size2 = 5 + random() * 13;
        const halo = ctx.createRadialGradient(x, y, 0, x, y, size2);
        halo.addColorStop(0, "#97ddffbb");
        halo.addColorStop(0.22, "#68baff38");
        halo.addColorStop(1, "#318fff00");
        ctx.fillStyle = halo;
        ctx.fillRect(x - size2, y - size2, 2 * size2, 2 * size2);
        ctx.fillStyle = "#c3eeff88";
        ctx.fillRect(x - size2 / 3, y, size2 * 2 / 3, 0.7);
        ctx.fillRect(x, y - size2 / 2, 0.7, size2);
      }
    }
  }
  function quantities(solved) {
    const need = /* @__PURE__ */ new Map();
    for (const step of solved?.steps ?? []) for (const i of step.inputs)
      need.set(i.itemId, (need.get(i.itemId) ?? 0) + i.needed);
    for (const m of solved?.materials ?? []) {
      if (m.isTool) need.delete(m.itemId);
      else need.set(m.itemId, m.needed);
    }
    for (const t of solved?.targets ?? []) need.set(t.itemId, t.targetQty);
    return need;
  }
  function starReading(owned, need) {
    const known = owned != null && Number.isFinite(owned) && owned >= 0;
    if (need != null && Number.isFinite(need) && need >= 0)
      return (known ? owned : "?") + "/" + need;
    return known && owned > 0 ? String(owned) : "";
  }
  function shortReading(text) {
    const [owned, need] = text.split("/");
    return Number(owned) < Number(need);
  }
  function readingMarkup(text) {
    if (!shortReading(text)) return text;
    const [owned, need] = text.split("/");
    return "<b>" + owned + "</b>/" + need;
  }
  function starCaption(b, host, dialog, icon, solved, unreadable, readingFor, locate2) {
    const panel = dialog.querySelector(".cs-caption");
    const label = (id) => escapeHtml(b.ITEMS[id]?.name || id);
    const unit = (id) => b.ITEMS[id]?.fluid ? " mB" : "";
    const button = (key2, text) => {
      const aria = key2 === "plus" ? ' aria-label="增加试算批数"' : key2 === "minus" ? ' aria-label="减少试算批数"' : "";
      return '<button class="cs-inline" data-cs="' + key2 + '"' + aria + ">" + text + "</button>";
    };
    let selected, previewing, stale = false;
    let uses = false, previous = "";
    const portrait = (s, value, pinned, explore) => {
      const stamp = pinned ? '<span class="cs-stamp"><svg viewBox="0 0 16 17" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 7V5a4 4 0 018 0v2"/><rect x="2" y="7" width="12" height="9" rx="2"/></svg>' + (value ? "固定时" : "已固定") + "</span>" : "";
      const count = explore ? unreadable.has(s.id) ? "" : ' <span class="cs-reading"><small>持有 </small>' + (value || "0") + unit(s.id) + "</span>" : value ? ' <span class="cs-reading">' + readingMarkup(value) + "</span>" + unit(s.id) : unit(s.id);
      const expanded = panel.parentElement.classList.contains("expanded");
      const fold = previewing ? "" : '<button data-cs="fold" aria-label="' + label(s.id) + ' 详情" aria-expanded="' + expanded + '"></button>';
      return '<div class="cs-portrait">' + icon(s.id) + "</div><strong" + (pinned ? ' class="snapshot"' : "") + '><span class="cs-name-line">' + label(s.id) + "</span>" + stamp + count + "</strong>" + fold;
    };
    function update() {
      const s = previewing ?? selected;
      const explore = dialog.dataset.display === "all";
      const plan = explore ? void 0 : solved(), r = s.recipe, id = s.id;
      const space = r && ["rocket", "launchPad"].includes(r.out);
      const manual = r && !space && !r.structure && !r.castingOnly && isManualCraftRecipe(b, r);
      const actionable = !previewing && r && !space && (manual || r.machine) && !host.visiting() && !stale && !s.planRecipe && s.stop !== "cycle" && !r.structure && !r.castingOnly;
      const demand = host.demand();
      const target = plan?.targets.find((t) => t.itemId === id);
      const material = plan?.materials.find((m) => m.itemId === id && !m.isTool);
      const step = r && plan && demandStep(plan, id, r.id);
      const value = readingFor(s);
      let html = portrait(s, value, !explore && demand.pinned, explore);
      const context = stale ? "选方已变，请重开" : !plan ? "" : (demand.pinned ? "固定时 · " : "") + escapeHtml(host.plan().name);
      const missing = target?.remaining ?? material?.missing;
      if (missing != null) {
        const [owned, need] = value.split("/").map(Number);
        html += '<div class="' + (missing === Math.max(0, need - owned) ? "cs-extra" : "") + '">' + (demand.pinned ? "固定时" : "清单") + "缺 " + missing + unit(id) + "</div>";
      }
      if (step) {
        html += '<div class="cs-extra">' + (host.plan().targets.length > 1 ? "整单" : "计划") + " " + step.batches + " 批</div>";
      }
      if (r && (step || explore)) {
        const receipt = demand.receipts.get(r.id);
        const result = receiptText(receipt);
        if (result) html += '<div class="' + (receipt?.failure || /未确认|未交付/.test(result) ? "cs-alert" : "") + '">' + escapeHtml(result) + "</div>";
      }
      if (context) html += '<div class="cs-context ' + (stale ? "cs-alert" : "cs-extra") + '">' + context + "</div>";
      if (unreadable.has(id)) html += '<div class="cs-alert">当前维度库存不可读</div>';
      if (s.planRecipe && !stale && s.stop !== "cycle") html += '<div class="cs-alert">与清单选方不同 · 仅试算</div>';
      if (s.stop === "cycle") {
        html += "<div>配方回环";
        s.backs?.forEach((back, i) => {
          const text = "回到 " + label(back.id);
          html += " · " + (previewing || !back.up ? text : button("backlink-" + i, text + " ›"));
        });
        html += "</div>";
      }
      if (r && s.stop !== "cycle") {
        const route = space ? "NASA 工作台 · 航天组装" : manual ? "手工" : escapeHtml(b.Game.recipeMachineLabel?.(r) || r.machine && b.ITEMS[r.machine]?.name || "加工");
        const output = recipeOutputsMap(r)[id];
        html += '<div class="cs-method">' + (actionable ? button("preview", route + (manual ? "合成 ›" : " · 下单 ›")) : route) + "</div>";
        const max2 = manual && !stale && b.Game.craftMax ? b.Game.craftMax(r.id, host.dim()) : 0;
        const known = manual && !stale && b.Game.craftMax && Number.isSafeInteger(max2) && max2 >= 0;
        if (known && (explore || !demand.pinned)) html += '<div class="cs-direct">本地可做 ' + max2 + " 批 · 产出 " + max2 * output + unit(id) + "</div>";
        const entries = (map, multiplier = 1) => Object.entries(map).filter(([, q]) => q > 0).map(([k, q]) => '<span aria-label="' + label(k) + " " + q * multiplier + unit(k) + '">' + icon(k) + q * multiplier + unit(k) + "</span>").join("");
        html += '<div class="cs-items cs-extra">' + entries(recipeInputsMap(r, !!manual)) + " → " + entries(recipeOutputsMap(r)) + "</div>";
        for (const [tool, wear] of Object.entries(recipeToolsMap(r)))
          html += "<div>" + escapeHtml(b.Catalog?.toolLabel?.(tool) || tool) + " 耐久 −" + wear + "</div>";
        const kept = r.catalysts && entries(r.catalysts, 1);
        if (kept) html += '<div class="cs-items">保留 ' + kept + "</div>";
        if (step && host.checked(step.recipeId)) html += "<div>清单已手动勾选</div>";
      }
      if (s.boundary) html += "<div>" + escapeHtml(s.boundary) + "</div>";
      if (s.omitted) html += "<div>" + (s.depthLimit ? "六层边界" : "星图容量边界") + " · 未展开 " + s.omitted.map(label).join("、") + "</div>";
      const machine = material?.machineOwned ?? (!explore && demand.pinned ? 0 : readMachineBufferStock(b, host.dim(), id));
      if (machine) html += "<div>" + (!explore && demand.pinned ? "固定时" : "") + "机器内 " + machine + unit(id) + "</div>";
      if (!previewing && plan && !stale) {
        const rows = plan.steps.flatMap((t) => t.inputs.filter((i) => i.itemId === id).map((i) => "<div>" + label(t.itemId) + "用 " + i.needed + unit(id) + "</div>"));
        if (rows.length) html += button("uses", "材料用途 " + (uses ? "⌃" : "›")) + (uses ? rows.join("") : "") + " ";
        else html += button("catalog-uses", "材料用途 ›") + " ";
      }
      if (!previewing && !plan) html += button("catalog-uses", "材料用途 ›") + " ";
      if (!previewing) html += button("relation", '<span class="cs-wide">看清单</span><span class="cs-plan">' + (plan ? escapeHtml(host.plan().name) : "看清单") + "</span> ›");
      if (html === previous) return;
      const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.cs : "";
      panel.innerHTML = previous = html;
      if (focused) panel.querySelector('[data-cs="' + focused + '"]')?.focus({ preventScroll: true });
    }
    return {
      show(s, changed) {
        selected = s;
        stale = changed;
        update();
      },
      reset() {
        previewing = void 0;
        uses = false;
        panel.parentElement.scrollTop = 0;
      },
      update,
      preview(s) {
        previewing = s;
        update();
      },
      restore() {
        previewing = void 0;
        update();
      },
      handle(key2) {
        if (key2.startsWith("backlink-")) {
          locate2(upstream(selected, selected.backs[Number(key2.slice(9))].up));
          return true;
        } else if (key2 === "uses") uses = !uses;
        else return false;
        update();
        return true;
      }
    };
  }
  function starView(full, readings, demand) {
    const source = demand ? full.filter((s) => !s.index || readings[s.index] !== "") : full;
    if (source.length === full.length) return { stars: full, source };
    const stars = source.map((s, index) => ({
      ...s,
      index,
      parent: void 0,
      parents: [],
      children: []
    }));
    const bySource = new Map(source.map((s, i) => [s, stars[i]]));
    const kept = (nodes) => nodes.flatMap((s) => bySource.get(s) ?? []);
    stars.forEach((s, i) => {
      s.parents = kept(source[i].parents);
      s.children = kept(source[i].children);
    });
    const queue = [stars[0]];
    for (const s of queue)
      for (const c of s.children)
        if (!c.parent) {
          c.parent = s;
          c.depth = s.depth + 1;
          queue.push(c);
        }
    for (const s of stars)
      if (s.backs) {
        s.backs = s.backs.map((back) => {
          const target = bySource.get(upstream(source[s.index], back.up));
          let up = 0;
          for (let p = s; p; p = p.parent, up++) if (p === target) return { ...back, up };
          return { ...back, up: 0 };
        });
      }
    return { stars, source };
  }
  const { min, max, abs, sqrt, sin, cos } = Math;
  const sq = (x) => x * x;
  const clamp = (a, x, b) => max(a, min(x, b));
  const dist = (a, b) => sqrt(sq(a.x - b.x) + sq(a.y - b.y));
  const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  function cluster(n, edges) {
    const target = max(1, Math.round(0.8 * sqrt(n))), cap = Math.ceil(n / target * 1.65);
    const groups = Array.from({ length: n }, (_, i) => [i]), group = groups.map((_, i) => i);
    const near = groups.map(() => []);
    for (const { a, b } of edges) {
      near[a].push(b);
      near[b].push(a);
    }
    const weights = edges.map(({ a, b }) => 1 / sqrt(near[a].length * near[b].length));
    const totals = new Float64Array(n * n);
    while (groups.length > target) {
      let best = 0, pair = -1;
      for (let k = 0; k < edges.length; k++) {
        const { a, b } = edges[k], i2 = group[a], j2 = group[b];
        if (i2 !== j2) totals[min(i2, j2) * n + max(i2, j2)] += weights[k];
      }
      for (const { a, b } of edges) {
        const i2 = group[a], j2 = group[b], key2 = min(i2, j2) * n + max(i2, j2);
        if (!totals[key2]) continue;
        const l = groups[i2].length, r = groups[j2].length;
        const score = totals[key2] / (l * r) ** 0.57 / max(1, ((l + r) / cap) ** 6);
        totals[key2] = 0;
        if (score > best || score === best && key2 < pair) {
          best = score;
          pair = key2;
        }
      }
      if (pair < 0) break;
      const i = Math.floor(pair / n), j = pair % n;
      groups[i].push(...groups[j]);
      groups.splice(j, 1);
      groups.forEach((row, k) => row.forEach((i2) => group[i2] = k));
    }
    return { groups, group, near };
  }
  function islands(stars, edges, W, H, desk) {
    const n = stars.length, { groups, group, near } = cluster(n, edges), K = groups.length;
    const X = W / 2, Y = H / 2, pitch = sqrt(W * H / n), unit = pitch * 0.59;
    const adj = groups.map(() => []);
    for (const { a, b } of edges)
      if (group[a] !== group[b]) {
        adj[group[a]].push(group[b]);
        adj[group[b]].push(group[a]);
      }
    function propose(seed) {
      const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
      const centers = groups.map((row) => ({
        r: pitch * (sqrt(row.length) * 0.35 + 0.57),
        x: (random() - 0.5) * W,
        y: (random() - 0.5) * H
      }));
      function cost(i) {
        const u = centers[i], r = u.r;
        let c = 20 * (sq(max(0, abs(u.x) + 0.8 * r - X)) + sq(max(0, abs(u.y) + 0.8 * r - Y)));
        for (let j = 0; j < K; j++) if (i !== j) c += 21 * sq(max(0, centers[j].r + r - dist(u, centers[j])));
        for (const j of adj[i]) c += sq(dist(u, centers[j])) * 1.3;
        return c + (i === 0 ? 1.35 : 0.038) * (sq(u.x) + sq(u.y)) + 0.07 * sq(u.x / X + u.y / Y) * r * r;
      }
      const rounds = K === 1 ? 0 : min(4e3, 385 * K);
      for (let t = 0; t < rounds; t++) {
        const i = Math.floor(random() * K), u = centers[i], x = u.x, y = u.y, was = cost(i), cool = (1 - t / rounds) ** 2;
        const step = (0.014 + cool * 2) * unit * sqrt(n / K);
        u.x = clamp(-X, x + (random() - 0.5) * step, X);
        u.y = clamp(-Y, y + (random() - 0.5) * step, Y);
        if (cost(i) - was > -Math.log(random()) * cool * cool * unit * unit * n / K * 2) {
          u.x = x;
          u.y = y;
        }
      }
      const pts2 = stars.map((_, i) => {
        const u = centers[group[i]];
        return { x: u.x + u.r * (random() - 0.5), y: u.y + u.r * (random() - 0.5), dx: 0, dy: 0 };
      });
      const axes = groups.map((_, i) => ({ x: cos(1.85 * i + 0.55), y: sin(1.85 * i + 0.55) }));
      const tall = !desk && !small;
      const passes = tall ? 88 : 55;
      for (let k = 0; k < passes; k++) {
        const step = 0.25 * (1 - k / (passes + 15));
        for (let i = 0; i < n; i++) {
          const p = pts2[i], u = centers[group[i]], axis = axes[group[i]], x = p.x - u.x, y = p.y - u.y, h = x * axis.x + y * axis.y;
          p.dx = -0.145 * (x - 0.6 * h * axis.x);
          p.dy = -0.145 * (y - 0.6 * h * axis.y);
          if (!i) {
            p.dx -= p.x * 0.2;
            p.dy -= p.y * 0.2;
          }
        }
        for (const { a, b } of edges) {
          const p = pts2[a], q = pts2[b], d = dist(p, q), w = group[a] !== group[b] ? 0.052 : 0.28;
          const force = w * (1 - unit * 0.96 / max(d, 1)), dx = (q.x - p.x) * force, dy = (q.y - p.y) * force;
          p.dx += dx;
          p.dy += dy;
          q.dx -= dx;
          q.dy -= dy;
        }
        for (let i = 1; i < n; i++) {
          const p = pts2[i];
          for (let j = 0; j < i; j++) {
            const q = pts2[j], x = p.x - q.x, y = p.y - q.y, d2 = x * x + y * y;
            if (d2 > 10 * unit * unit) continue;
            const d = sqrt(d2) || 0.01, L = unit * ((group[i] === group[j] ? 0.98 : 2.62) + (j === 0 ? 0.32 : 0));
            const force = (max(0, L - d) * (tall ? 1.22 : 1.55) + 0.038 * max(0, 2.2 * unit - d)) / d;
            p.dx += force * x;
            p.dy += force * y;
            q.dx -= force * x;
            q.dy -= force * y;
          }
        }
        for (const p of pts2) {
          p.x = clamp(-X, p.x + step * clamp(-unit, p.dx, unit), X);
          p.y = clamp(-Y, p.y + step * clamp(-unit, p.dy, unit), Y);
        }
      }
      for (const key2 of ["x", "y"]) {
        const lo = min(...pts2.map((p) => p[key2])), hi = max(...pts2.map((p) => p[key2]));
        const extent = (key2 === "x" ? W : H) * min(1, 0.79 + n / 460, sqrt(n / 26));
        const factor = min(1.55, extent / max(1, hi - lo));
        for (const p of pts2) p[key2] = (p[key2] - (hi + lo) / 2) * factor;
      }
      return pts2;
    }
    function score(pts2) {
      let value = dist(pts2[0], { x: 0, y: 0 }) / unit, closest = unit;
      for (let i = 0; i < n; i++) {
        const p = pts2[i], margin2 = unit * (i ? 0.4 : 0.65);
        value += 10 * (max(0, abs(p.x) + margin2 - X) + max(0, abs(p.y) + margin2 - Y)) / unit;
        for (let j = 0; j < i; j++) {
          const d = dist(p, pts2[j]);
          closest = min(closest, d);
          value += sq(max(0, 1 - d / unit)) * 5;
        }
      }
      for (let i = 0; i < edges.length; i++) {
        const { a, b } = edges[i], u = pts2[a], v = pts2[b];
        value += sq(dist(u, v) / unit) * (group[a] === group[b] ? 0.05 : 0.09);
        for (let j = 0; j < i; j++) {
          const t = edges[j];
          if (crosses(u, v, pts2[t.a], pts2[t.b])) value++;
        }
        const parent = stars[a].parent;
        if (parent) {
          const p = pts2[parent.index];
          if (dist(p, v) < max(dist(u, p), dist(u, v))) value += 2;
          for (let s = parent; s?.parent; s = s.parent)
            if (crosses(u, v, pts2[s.index], pts2[s.parent.index])) value += 8;
        }
      }
      return value + 12 * (1 - closest / unit);
    }
    function refine(pts2) {
      function energy(i, j, ceiling = Infinity) {
        let c = 0;
        for (const u of [i, j])
          for (const v of near[u]) {
            if (v === i || v === j) continue;
            const p = pts2[u], q = pts2[v], d = dist(p, q);
            c += d / unit * (v === 0 ? 1.7 : 1);
            for (let s = 0; s < edges.length; s++) {
              const e = edges[s];
              if (crosses(p, q, pts2[e.a], pts2[e.b])) c += small ? 2.4 : 1.16;
            }
            if (c >= ceiling) return c;
            for (let k = 0; k < n; k++) {
              const t = pts2[k];
              if ((t.x - p.x) * (t.x - q.x) + (t.y - p.y) * (t.y - q.y) < 0 && abs(side(p, q, t)) < d * unit * 0.34)
                c += 0.8;
            }
          }
        return c;
      }
      for (let pass = 0; pass < 2; pass++)
        for (let i = 1; i < n; i++)
          for (let j = i + 1; j < n; j++) {
            if (group[i] !== group[j] || dist(pts2[i], pts2[j]) > unit * 2.25) continue;
            const a = pts2[i], b = pts2[j], before = energy(i, j);
            pts2[i] = b;
            pts2[j] = a;
            if (energy(i, j, before - 0.01) >= before - 0.01) {
              pts2[i] = a;
              pts2[j] = b;
            }
          }
    }
    const small = n <= 64 && edges.length <= 100;
    let pts = propose(385 + K);
    if (small) refine(pts);
    let best = score(pts);
    for (let t = 1; t < (small ? 5 : 3); t++) {
      const other = propose(385 + K + t);
      if (small) refine(other);
      const s = score(other);
      if (s < best) {
        best = s;
        pts = other;
      }
    }
    if (!small) refine(pts);
    const base = clamp(desk ? 19 : 12, pitch * 0.405, desk ? 56 : 31);
    const font = desk ? clamp(12, pitch * 0.15, 15) : clamp(9, pitch * 0.16, 11);
    const pos = pts.map(({ x, y }, i) => {
      const degree = near[i].length;
      const size2 = i === 0 ? base * 1.72 : base * clamp(0.86, 0.82 + 0.06 * degree + (stars[i].depth === 1 ? 0.11 : 0), 1.19);
      return { x, y, size: size2, font, group: group[i], hub: degree >= 4 };
    });
    return { pos, groups, pitch };
  }
  const cache = /* @__PURE__ */ new Map();
  const length = (text, font) => font * (text.replace("/", "").length * 0.56 + (text.includes("/") ? 0.29 : 0)) + 0.45;
  const compactHeader = (n, width) => n > 68 || width < 1110;
  function field(stars, ratios, width, height, desk, inset = 0, demand = false) {
    const key2 = JSON.stringify([
      width,
      height,
      desk,
      inset,
      demand,
      stars.map((v, i) => [
        v.id,
        v.depth,
        v.parent?.index,
        v.parents.map((p) => p.index),
        ratios[i].length,
        ratios[i].includes("/")
      ])
    ]);
    const hit = cache.get(key2);
    if (hit) {
      cache.delete(key2);
      cache.set(key2, hit);
      return hit;
    }
    const result = distribute(stars, ratios, width, height, desk, inset);
    if (cache.size >= 6) cache.delete(cache.keys().next().value);
    cache.set(key2, result);
    return result;
  }
  function distribute(stars, ratios, width, height, desk, inset) {
    const available = height - inset, D = desk ? Math.round(width * (width <= 1160 ? 0.74 : 0.78)) : width;
    const cx = D / 2, cy = desk ? available / 2 : (available - 66) / 2;
    const limit = Math.max(36, cy - (desk ? 58 : 72));
    const W = Math.max(60, D - (desk ? 94 : 44)), H = Math.max(60, 2 * limit - (desk ? 60 : 30));
    const links = stars.flatMap((s) => s.parents.map((p) => ({ a: p.index, b: s.index })));
    const { pos: points, groups, pitch } = islands(stars, links, W, H, desk);
    const pos = points.map((p, i) => ({
      ...p,
      len: ratios[i] ? length(ratios[i], p.font) : 0,
      box: null,
      stretch: 1
    }));
    const pitchFloor = Math.min(desk ? 130 : 67, pitch * 0.74, desk ? pitch * 0.65 : Math.max(23.4, pitch * 0.59));
    const header = desk && !compactHeader(stars.length, width) ? { x: width * 0.033 + 181 - D / 2, y: height * 0.05 + 88 - cy } : void 0;
    separate(pos, pitchFloor, desk, D, limit, header);
    reserveInk(pos, D, limit, desk, pitch, header);
    for (const p of pos) if (p.len) fit(p, pos, D);
    const scale = desk ? 1.2 : 0.82;
    return { pos, groups, D, cx, cy, available, desk, scale, edges: wire(pos, links, D, available, desk, cy, scale) };
  }
  function separate(pos, floor, desk, D, limit, header) {
    for (let pass = 0; pass < 38; pass++) {
      let change = 0;
      for (let i = 0; i < pos.length; i++) {
        const p = pos[i];
        for (let j = 0; j < i; j++) {
          const q = pos[j], dx = q.x - p.x, dy = q.y - p.y;
          const gap = Math.max(floor, (p.size + q.size) * 0.5 + (desk ? 9 : 5) + (j === 0 ? q.size * 0.13 : 0));
          if (Math.abs(dx) >= gap || Math.abs(dy) >= gap) continue;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= gap) continue;
          change = Math.max(change, gap - d);
          const step = (gap - d) * 0.5 / (d || 1), x = (d ? dx : 1) * step, y = dy * step;
          p.x -= x;
          p.y -= y;
          q.x += x;
          q.y += y;
        }
        constrain(p, D, limit, desk, 0, header);
      }
      if (change < 0.05) break;
    }
  }
  function constrain(p, D, limit, desk, ink, header) {
    const r = p.size * 0.5, right = D / 2 - 6;
    p.x = Math.max(-right + r, Math.min(right - Math.max(r, 0.2 * r + ink), p.x));
    const bottom = desk && p.x < -D / 2 + 175 ? limit - 44 : limit;
    const top = header && p.x - r < header.x ? Math.max(-limit + 1.45 * r, header.y + r) : -limit + 1.45 * r;
    p.y = Math.max(top, Math.min(bottom - Math.max(1.35 * r, 0.4 * r + p.font), p.y));
  }
  function wire(pos, E, D, available, desk, cy, S) {
    const N = pos.length;
    const f = 1100 / D, pt = (x, y) => (x * f).toFixed(1) + " " + (y * f).toFixed(1);
    const offsets = [0, 6, -6, 13, -13, 23, -23, 36, -36, 53, -53, 74, -74];
    const seen = /* @__PURE__ */ new Set(), edges = [];
    const cell = Math.max(1, S), cols = Math.ceil(D / cell) + 2, rows = Math.ceil(available / cell) + 2;
    const grid = new Int16Array(cols * rows);
    const col = (x) => Math.floor((x + D / 2) / cell), row = (y) => Math.floor((y + cy) / cell);
    for (let i = 0; i < N; i++) {
      const p = pos[i], r = p.size * 0.5 + 2 * S, b = p.box;
      const left = col(p.x - r), right = col(p.x + Math.max(r, b ? b.w + p.size * 0.1 + 2 * S : 0));
      const last = row(p.y + Math.max(r, b ? p.font + p.size * 0.2 + 2 * S : 0));
      for (let j = row(p.y - r); j <= last; j++)
        for (let k = left; k <= right; k++) {
          const x = (k + 0.5) * cell - D / 2 - p.x, y = (j + 0.5) * cell - cy - p.y;
          if (x * x + y * y > r * r && (!b || x < p.size * 0.1 - 1.5 * S || x > p.size * 0.1 + b.w + 1.5 * S || y < p.size * 0.2 - 1.5 * S || y > p.size * 0.2 + p.font + 1.5 * S))
            continue;
          const at = j * cols + k;
          grid[at] = grid[at] ? -1 : i + 1;
        }
    }
    let queue, back;
    function detour(e) {
      const p = pos[e.a], q = pos[e.b];
      const start = row(p.y) * cols + col(p.x), end = row(q.y) * cols + col(q.x);
      const prev = back ??= new Int32Array(grid.length);
      const next = queue ??= new Int32Array(grid.length);
      prev.fill(-1);
      const clear = (k) => {
        const owner = grid[k];
        if (!owner || owner === e.a + 1 || owner === e.b + 1) return true;
        if (owner !== -1) return false;
        const x = (k % cols + 0.5) * cell - D / 2, y = (Math.floor(k / cols) + 0.5) * cell - cy;
        return !pos.some((z, i) => {
          if (i === e.a || i === e.b) return false;
          const b = z.box;
          return (x - z.x) ** 2 + (y - z.y) ** 2 < (z.size / 2 + cell) ** 2 || !!b && x > b.x - cell && x < b.x + b.w + cell && y > b.y - cell && y < b.y + b.h + cell;
        });
      };
      const buckets = new Int32Array(rows + cols).fill(-1);
      const tx = end % cols, ty = Math.floor(end / cols);
      let nearest = 0;
      buckets[0] = start;
      next[start] = -1;
      prev[start] = start;
      const offsets2 = [1, -1, cols, -cols, cols + 1, cols - 1, 1 - cols, -1 - cols];
      const bottom = row(available - cy - (desk ? 24 : 119)) * cols;
      while (prev[end] < 0) {
        while (nearest < buckets.length && buckets[nearest] < 0) nearest++;
        if (nearest === buckets.length) return;
        const k = buckets[nearest];
        buckets[nearest] = next[k];
        for (let j = 0; j < 8; j++) {
          const h = k + offsets2[j];
          if (h < cols * 2 || h >= bottom || h % cols < 2 || h % cols >= cols - 3 || prev[h] >= 0 || !clear(h)) continue;
          prev[h] = k;
          const rank = Math.abs(h % cols - tx) + Math.abs(Math.floor(h / cols) - ty);
          next[h] = buckets[rank];
          buckets[rank] = h;
          nearest = Math.min(nearest, rank);
        }
      }
      const points = [];
      for (let k = end; k !== start; k = prev[k]) points.push(k);
      points.push(start);
      const visible = (a, b) => {
        const x = a % cols, y = Math.floor(a / cols), dx = b % cols - x, dy = Math.floor(b / cols) - y;
        const steps = Math.max(Math.abs(dx), Math.abs(dy));
        for (let i = 1; i < steps; i++)
          if (!clear(Math.round(y + dy * i / steps) * cols + Math.round(x + dx * i / steps))) return false;
        return true;
      };
      const turns = [p];
      for (let i = points.length - 1; i > 0; ) {
        let j = i - 1;
        while (j > 0 && visible(points[i], points[j - 1])) j--;
        const k = points[j];
        if (j) turns.push({ x: (k % cols + 0.5) * cell - D / 2, y: (Math.floor(k / cols) + 0.5) * cell - cy });
        i = j;
      }
      turns.push(q);
      let path = "";
      for (let i = 1; i < turns.length - 1; i++) {
        const a = turns[i - 1], b = turns[i], c = turns[i + 1];
        let corner = "L" + pt(b.x, b.y);
        for (const t of [0.48, 0.25, 0.1]) {
          const dx = t * (a.x - b.x), dy = t * (a.y - b.y), ex = t * (c.x - b.x), ey = t * (c.y - b.y);
          const steps = Math.ceil(2 * (Math.hypot(dx, dy) + Math.hypot(ex, ey)) / cell);
          let safe = true;
          for (let k = 0; k <= steps; k++) {
            const u = k / steps, v = 1 - u;
            if (!clear(row(b.y + v * v * dy + u * u * ey) * cols + col(b.x + v * v * dx + u * u * ex))) {
              safe = false;
              break;
            }
          }
          if (safe) {
            corner = "L" + pt(b.x + dx, b.y + dy) + "Q" + pt(b.x, b.y) + " " + pt(b.x + ex, b.y + ey);
            break;
          }
        }
        path += corner;
      }
      return path + "L";
    }
    for (const e of E) {
      const p = pos[e.a], q = pos[e.b], x = p.x, y = p.y, dx = q.x - x, dy = q.y - y, L = Math.sqrt(dx * dx + dy * dy) || 1;
      let lo = 1e9, mx = 0, my = 0, bend = 0, swing = 0;
      const steps = Math.ceil(L / (2 * S));
      const turn = Math.min(35, L * 0.18 / S) * Math.max(0, 1 - N / 170) * (x * dy - y * dx > 0 ? -1 : 1);
      for (let trial = 0; trial < offsets.length * 3; trial++) {
        const k = turn && trial < 2 ? turn * (trial ? -1 : 1) : offsets[(trial - (turn ? 2 : 0)) % offsets.length], skew = trial < 13 ? 0 : trial < 26 ? 1 : -1;
        if (skew && lo < 10) break;
        if (Math.abs(k) * S > L * 0.8) continue;
        const h = k * S, X = x + dx / 2 - dy * h / L, Y = y + dy / 2 + dx * h / L;
        let cost = turn && trial < 2 ? trial * 1e-3 : (turn ? 0.01 : 0) + Math.abs(k) * 0.055 + (skew ? 1 : 0);
        for (let j = 1; j < steps && cost < lo; j++) {
          const t = j / steps, g = 2 * t * (1 - t), bump = g * h * (1 + skew * 2.8 * (2 * t - 1)), u = x + t * dx - bump * dy / L, v = y + t * dy + bump * dx / L;
          if (Math.abs(u) > D / 2 - 2 || v + cy < 8 || v + cy > available - (desk ? 30 : 124)) {
            cost += 200;
            break;
          }
          const owner = grid[row(v) * cols + col(u)];
          if (owner && owner !== e.a + 1 && owner !== e.b + 1) cost += 18;
        }
        if (cost < lo) {
          lo = cost;
          mx = X;
          my = Y;
          bend = h;
          swing = skew;
        }
        if (lo === 0) break;
      }
      const ctrl = (k, h) => pt(x + dx * k - dy * h / L, y + dy * k + dx * h / L);
      let curve = swing ? "C" + ctrl(1 / 3, bend * 2 / 3 * (1 - 2.8 * swing)) + " " + ctrl(2 / 3, bend * 2 / 3 * (1 + 2.8 * swing)) : "Q" + pt(mx, my);
      if (lo > 9) curve = detour(e) ?? curve;
      edges.push({ a: e.a, b: e.b, alt: seen.has(e.b), d: "M" + pt(x, y) + curve + " " + pt(q.x, q.y) });
      seen.add(e.b);
    }
    return edges;
  }
  function fit(p, pos, D) {
    const x = p.x + 0.1 * p.size, y = p.y + 0.2 * p.size;
    let w = D / 2 - x - 3;
    for (const q of pos)
      if (q !== p) {
        const r = q.size * 0.5 + 0.8;
        if (q.x > x && q.y + r > y && q.y - r < y + p.font) w = Math.min(w, q.x - x - r);
        if (q.x + q.size * 0.1 > x && q.len && Math.abs(y - q.y - q.size * 0.2) < p.font + 0.3)
          w = Math.min(w, q.x + q.size * 0.1 - x - 1);
      }
    p.stretch = Math.min(1, Math.max(0.01, w / p.len));
    p.box = { x, y, w: p.len * p.stretch, h: p.font };
  }
  function refit(f, ratios, apply) {
    const sizes = ratios.map((s, i) => s ? length(s, f.pos[i].font) : 0);
    const same = sizes.every((size2, i) => size2 === f.pos[i].len);
    const pos = same ? f.pos : f.pos.map((p, i) => ({ ...p, len: sizes[i], box: null, stretch: 1 }));
    if (!same) {
      for (const p of pos) if (p.len) fit(p, pos, f.D);
    }
    if (apply) {
      const grown = same ? [] : pos.filter((p, i) => (p.box?.w ?? 0) > (f.pos[i].box?.w ?? 0));
      const affected = grown.length ? f.edges.filter((e) => {
        const v = e.d.match(/[-.\d]+/g).map(Number);
        let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
        for (let i = 0; i < v.length; i += 2) {
          const x = v[i] * f.D / 1100, y = v[i + 1] * f.D / 1100;
          l = Math.min(l, x);
          r = Math.max(r, x);
          t = Math.min(t, y);
          b = Math.max(b, y);
        }
        return grown.some((p) => {
          if (p === pos[e.a] || p === pos[e.b]) return false;
          const m = p.box;
          return r > m.x - 2 && l < m.x + m.w + 2 && t < m.y + m.h + 2 && b > m.y - 2;
        });
      }) : [];
      const rerouted = affected.length ? wire(pos, affected, f.D, f.available, f.desk, f.cy, f.scale) : [];
      let j = 0;
      for (const e of f.edges) apply(e, e === affected[j] ? rerouted[j++].d : e.d);
    }
    return pos.map((p) => p.stretch);
  }
  function reserveInk(pos, D, limit, desk, pitch, header) {
    const widths = pos.map((p) => Math.min(Math.max(11, p.len * 0.58), 23, pitch * 0.62));
    const neighbors = pos.map(() => []);
    for (let pass = 0; pass < 58; pass++) {
      const scan = pass % 6 === 0 || pass === 57;
      if (scan)
        for (let i = 0; i < pos.length; i++) {
          const nearby = neighbors[i], p = pos[i];
          nearby.length = 0;
          for (let j = 0; j < pos.length; j++) {
            const q = pos[j], reach = (p.size + q.size) * 0.5 + 45;
            if (i !== j && Math.abs(q.x - p.x) < reach && Math.abs(q.y - p.y) < reach) nearby.push(j);
          }
        }
      const clearance = pass < 24 ? 1 : pass < 40 ? 0.86 : 0.72;
      let moved = false;
      for (let i = 0; i < pos.length; i++) {
        const p = pos[i], r = p.size * 0.5;
        for (const j of neighbors[i]) {
          const q = pos[j], dx = q.x - p.x, dy = q.y - p.y;
          if (i === j || Math.abs(dx) > r + q.size * 0.5 + 25 || Math.abs(dy) > r + q.size * 0.5 + 18) continue;
          const push = (x2, y2) => {
            if (Math.abs(x2) + Math.abs(y2) < 1e-3) return;
            const w = i === 0 ? 0.25 : j === 0 ? 0.75 : 0.5;
            p.x -= w * x2;
            p.y -= w * y2;
            q.x += (1 - w) * x2;
            q.y += (1 - w) * y2;
            moved = true;
          };
          const min2 = Math.max(Math.min(22.9, pitch * 0.72) * Math.max(0.92, clearance), r + q.size * 0.5 + 2), d2 = dx * dx + dy * dy;
          if (d2 < min2 * min2 - 0.01 && d2 > 0) {
            const a = min2 / Math.sqrt(d2) - 1;
            push(a * dx, a * dy);
          }
          const x0 = p.x + 0.1 * p.size, y0 = p.y + 0.2 * p.size;
          if (q.x + q.size * 0.5 + 1 <= x0) continue;
          const gap = q.size * 0.5 + 1.35;
          const x = x0 + widths[i] * clearance + gap - q.x, y = y0 + p.font + gap - q.y, t = q.y + gap - y0;
          if (x > 0 && y > 0 && t > 0) {
            if (q.x + gap - x0 < Math.min(x, y, t)) push(x0 - gap - q.x, 0);
            else if (x < Math.min(y, t) + 1) push(x, 0);
            else push(0, y < t ? y : -t);
          }
        }
        constrain(p, D, limit, desk, widths[i] * clearance, header);
      }
      if (!moved && scan) break;
    }
  }
  function switchCatalogMode(bridge, mode) {
    const view2 = bridge.craftView;
    if (!view2) return;
    view2.mode = mode;
    view2.recipePage = 0;
    view2.flowPage = 0;
    view2.flowStep = "";
    bridge.render();
  }
  function navigateCatalog(bridge, target) {
    const view2 = bridge.craftView;
    if (!view2 || !bridge.selectCatalogItem) return;
    if (typeof target !== "string") {
      bridge.selectCatalogItem(target.id, target.mode);
      return;
    }
    const { history, future, selected, mode, flowRoot } = view2;
    const from = target === "back" ? history : future;
    const to = target === "back" ? future : history;
    const next = from.pop();
    if (!next) return;
    to.push({ id: selected, mode, flowRoot });
    bridge.selectCatalogItem(next.id, next.mode, false, next.flowRoot);
  }
  function starGestures(dialog, stage, camera, start, paint, tap, home) {
    const layer = stage.parentElement;
    const reset = dialog.querySelector("[data-cs=reset]");
    const points = /* @__PURE__ */ new Map();
    const origin = { x: 0, y: 0 };
    let mode = "idle";
    let base = { x: 0, y: 0, dx: 0, dy: 0, d: 0, z: 1 };
    let target = -1, frame = 0, mouse = false, block = false, scaling = false, aim;
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          paint();
        });
    };
    const span = () => {
      const [p, q] = points.values();
      return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.hypot(p.x - q.x, p.y - q.y) };
    };
    function pair() {
      const { x, y, d } = span(), c = camera();
      base = { x, y, d, z: c.zoom, dx: (x - c.x) / c.zoom, dy: (y - c.y) / c.zoom };
      scaling = false;
      mode = "pair";
    }
    function cancel() {
      mode = "idle";
      aim = void 0;
      if (points.size) block = true;
      points.clear();
      cancelAnimationFrame(frame);
      frame = 0;
    }
    window.addEventListener("blur", cancel);
    dialog.addEventListener(
      "pointerdown",
      (e) => {
        if (!points.size) block = false;
        else if (!layer.contains(e.target)) {
          block = true;
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
    layer.onpointerdown = (e) => {
      if (e.button || points.size >= 2 || points.size && (e.pointerType !== "touch" || mouse)) return;
      if (!points.size) {
        if (!e.isPrimary) return;
        start();
        const r = stage.getBoundingClientRect();
        origin.x = r.left + r.width / 2;
        origin.y = r.top + r.height / 2;
        mouse = e.pointerType !== "touch";
      }
      e.preventDefault();
      const p = { x: e.clientX - origin.x, y: e.clientY - origin.y };
      points.set(e.pointerId, p);
      if (!mouse) layer.setPointerCapture(e.pointerId);
      if (points.size === 2) {
        block = true;
        pair();
        return;
      }
      const c = camera();
      base = { ...p, dx: c.x, dy: c.y, z: c.zoom, d: 0 };
      target = Number(e.target.closest("[data-star]")?.dataset.star ?? -1);
      mode = "tap";
    };
    layer.onpointermove = (e) => {
      if (!points.has(e.pointerId)) return;
      const p = { x: e.clientX - origin.x, y: e.clientY - origin.y };
      points.set(e.pointerId, p);
      const c = camera();
      if (points.size === 2) {
        const { x, y, d } = span();
        if (base.d < 20) {
          if (d >= 20) pair();
          return;
        }
        if (Math.abs(d - base.d) >= Math.max(4, base.d * 0.025)) scaling = true;
        const jitter = !scaling;
        if (jitter && Math.hypot(x - base.x, y - base.y) < 6) return;
        mode = "zoom";
        c.zoom = Math.min(Math.max(5, base.z), Math.max(1, base.z * (jitter ? 1 : d / base.d)));
        c.x = x - base.dx * c.zoom;
        c.y = y - base.dy * c.zoom;
      } else {
        const dx = p.x - base.x, dy = p.y - base.y;
        if (mode !== "drag" && Math.hypot(dx, dy) < (mode === "resume" ? 3 : 6)) return;
        if (mouse && mode !== "drag") layer.setPointerCapture(e.pointerId);
        mode = "drag";
        block = true;
        c.x = base.dx + dx;
        c.y = base.dy + dy;
      }
      schedule();
    };
    function release(e) {
      if (!points.delete(e.pointerId)) return;
      const c = camera();
      if (e.type !== "pointerup") block = true;
      if (points.size) {
        const p = points.values().next().value;
        base = { ...p, dx: c.x, dy: c.y, z: c.zoom, d: 0 };
        mode = "resume";
        return;
      }
      if (!mouse) {
        block = true;
        if (mode === "tap" && e.type === "pointerup" && Math.hypot(e.clientX - origin.x - base.x, e.clientY - origin.y - base.y) < 6)
          tap(target);
        if ((mode === "zoom" || mode === "resume") && c.zoom === 1) home();
      }
      mode = "idle";
    }
    layer.onpointerup = layer.onpointercancel = layer.onlostpointercapture = release;
    layer.onpointerleave = (e) => {
      if (mouse && mode === "tap") release(e);
    };
    reset.onpointerdown = (e) => {
      aim = e.pointerType === "touch" && e.isPrimary ? e : void 0;
    };
    reset.onpointercancel = () => {
      aim = void 0;
    };
    reset.onpointerup = (e) => {
      if (aim?.pointerId === e.pointerId && Math.hypot(e.clientX - aim.clientX, e.clientY - aim.clientY) < 6) home();
      aim = void 0;
    };
    dialog.addEventListener(
      "click",
      (e) => {
        if (block && e.detail) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true
    );
    return {
      cancel,
      busy: () => points.size > 0,
      destroy() {
        cancel();
        window.removeEventListener("blur", cancel);
      }
    };
  }
  const edge = (p, s) => p.index + "/" + s.index;
  function glow({ groups, pos, D }) {
    const clouds = groups.map((indices) => {
      const mean = (axis) => indices.reduce((s, i) => s + pos[i][axis], 0) / indices.length;
      const x = mean("x"), y = mean("y");
      const radius = (axis, c) => 2.15 * Math.sqrt(indices.reduce((s, i) => s + (pos[i][axis] - c) ** 2, 0) / indices.length) + D * 0.055;
      return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + radius("x", x) + '" ry="' + radius("y", y) + '"/>';
    });
    return '<defs><radialGradient id="cs-fog"><stop stop-color="#528dd3" stop-opacity=".29"/><stop offset="1" stop-color="#325fa4" stop-opacity="0"/></radialGradient></defs><g class="cs-islands" transform="scale(' + 1100 / D + ')" fill="url(#cs-fog)">' + clouds.join("") + "</g>";
  }
  function sky(stars, layout) {
    const rays = layout.edges.map((e) => `<path data-ray="${e.b}" data-from="${e.a}" class="${layout.pos[e.a].group !== layout.pos[e.b].group ? "bridge" : e.alt ? "other" : ""}" d="${e.d}" pathLength="1" style="--delay:${delay(stars[e.b]) - 260}ms"/>`).join("");
    return `<svg class="cs-sky" viewBox="-550 -550 1100 1100" aria-hidden="true" fill="none">
 ${glow(layout)}
 <g class="cs-rays">${rays}</g></svg>`;
  }
  const delay = (s) => s.depth ? 225 + s.depth * 242 + s.index % 8 * 17 : 0;
  const view = (id) => ({ id, selected: 0, zoom: 1, x: 0, y: 0 });
  function openStarMap(bridge, target, trigger, host, leave) {
    const dialog = document.createElement("dialog");
    dialog.id = "craft-stars";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "cs-title");
    dialog.setAttribute("aria-description", "左右逐星选择，上下沿枝移动，回车换中心，退格后退，Shift 加退格前进，Home 选星心。单指或 WASD 平移，双指捏合或滚轮缩放，0 复位。");
    const action = (key2, label2, text = label2) => `<button type="button" data-cs="${key2}" ${text === label2 ? "" : hint(label2)}>${text}</button>`;
    dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="cs-window"><div class="cs-stage"><div class="cs-world"></div></div></div>
    <div class="cs-title" id="cs-title">✧ 合成星图</div>
    <div class="cs-switch" role="group" aria-label="星图显示" hidden><button type="button" data-display="demand">按需</button><button type="button" data-display="all">自由探索</button></div>
    <div class="cs-exit">${action("skip", "跳过展开")}${action("close", "关闭星图", glyph("remove"))}</div>

    <div class="cs-note"><div class="cs-lock" role="status"></div><div class="cs-caption" aria-live="polite"></div>
      <div class="cs-face" hidden></div><div class="cs-pins">
        <button type="button" class="cs-crown"></button>
        <button type="button" class="cs-ribbon"></button>
      </div>
      <div class="cs-actions">${action("root", "以此为中心")}${action("lookup", "查看配方")}</div>
    </div>
    <nav class="cs-nav" aria-label="物品浏览">${action("back", "返回上一物品", "←")}${action("forward", "前进下一物品", "→")}</nav>
    <div class="cs-mode" role="status"></div>
    ${action("reset", "重置视角", glyph("locate"))}
`;
    const el = (selector) => dialog.querySelector(selector);
    const stage = el(".cs-stage"), world = el(".cs-world");
    const label = (id) => bridge.ITEMS[id]?.name || id;
    const icons = /* @__PURE__ */ new Map();
    const icon = (id) => {
      if (!icons.has(id)) icons.set(id, craftIcon(bridge.itemImage?.(id)) || "✦");
      return icons.get(id);
    };
    const unit = (id) => bridge.ITEMS[id]?.fluid ? " mB" : "";
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const phone = matchMedia("(max-width:890px), (max-aspect-ratio:6/5)");
    const modeName = { makes: "配方", uses: "用途", runs: "可运行", mineral: "矿物" };
    let changing = false, modeTimer = 0;
    function historyButtons() {
      const v = bridge.craftView;
      for (const key2 of ["back", "forward"]) {
        const b = el("[data-cs=" + key2 + "]");
        const next = (key2 === "back" ? v?.history : v?.future)?.at(-1);
        const canonical = next && (bridge.Catalog?.itemId?.(next.id) || next.id);
        b.disabled = !canonical || !bridge.selectCatalogItem || !bridge.ITEMS[canonical];
        const title = (key2 === "back" ? "返回上一物品" : "前进下一物品") + (next ? " · " + label(next.id) + " · " + modeName[next.mode] : "");
        b.setAttribute("aria-label", title);
        b.dataset.craftTip = title;
      }
    }
    function navigate(to) {
      const v = bridge.craftView;
      if (!v || !bridge.selectCatalogItem || changing) return;
      const next = typeof to === "string" ? (to === "back" ? v.history : v.future).at(-1) : void 0;
      const raw = typeof to === "string" ? next?.id : to.id;
      if (!raw) return;
      const id = bridge.Catalog?.itemId?.(raw) || raw;
      if (!bridge.ITEMS[id]) return;
      if (typeof to !== "string" && v.selected === id) return id;
      const saved = { ...v, history: v.history.slice(), future: v.future.slice() };
      changing = true;
      try {
        navigateCatalog(bridge, typeof to === "string" ? to : { id, mode: "makes" });
        if (v.selected === id && v.mode === (next?.mode ?? "makes")) return id;
      } catch {
      } finally {
        changing = false;
      }
      v.history.splice(0, v.history.length, ...saved.history);
      v.future.splice(0, v.future.length, ...saved.future);
      Object.assign(v, { ...saved, history: v.history, future: v.future });
    }
    let marks = readBookmarks(bridge);
    let state = view(navigate({ id: target }) ?? target);
    state.recipe = trigger.dataset.rid;
    const pin = host.pin;
    if (pin?.stale) {
      dialog.classList.add("stale");
      el(".cs-lock").textContent = STALE;
    }
    let stars = [], buttons;
    let full = [], source = [], readings = [];
    let preference, filtered = false, pending = false;
    let initialDemand = false;
    const chooser = el(".cs-switch");
    const cameras = /* @__PURE__ */ new Map();
    const initialDim = host.dim(), gameState = bridge.Game.state;
    const planId = host.plan().id;
    const planned = !!host.entry;
    const rootRecipe = () => state.recipe ?? pin?.solved.targets.find((t) => t.itemId === state.id)?.recipeId ?? host.plan().targets.find((t) => t.itemId === state.id)?.recipeId ?? "";
    const planStamp = JSON.stringify(host.plan());
    const recipeStamp = () => JSON.stringify([gameState.mode, gameState.settings?.strict, [...marks.savedRecipes]]);
    const routes = /* @__PURE__ */ new WeakMap();
    let solvedRoute = recipeStamp();
    function sameRoute() {
      const stamp = recipeStamp();
      if (routes.get(full) === stamp) return true;
      const plan = host.plan(), saved = [...marks.savedRecipes];
      const explicit = rootRecipe();
      for (const s of full) {
        if (!s.recipe && !s.material) continue;
        const choice = pickRecipeForItem(bridge, s.id, plan, saved, s.parent ? void 0 : explicit);
        if (choice.recipe?.id !== (s.planRecipe ?? s.recipe?.id)) return false;
      }
      routes.set(full, stamp);
      return true;
    }
    let latest = host.entry, nextPoll = 0;
    let ratios = [], stale = false;
    const unreadable = /* @__PURE__ */ new Set();
    let hovering;
    const caption = starCaption(
      bridge,
      host,
      dialog,
      icon,
      () => planned ? latest : void 0,
      unreadable,
      (s) => ratios[s.index],
      (s) => focusStar(s)
    );
    function updateCaption() {
      if (!face.active()) caption.show(stars[state.selected], stale);
    }
    function writeReading(s, text) {
      const button = buttons[s.index];
      const current = button.querySelector(".cs-ratio");
      if (!text) {
        current?.remove();
        return;
      }
      const span = current ?? document.createElement("span");
      span.innerHTML = readingMarkup(text);
      if (!current) {
        span.className = "cs-ratio";
        span.setAttribute("aria-hidden", "true");
        button.append(span);
      }
    }
    function refreshRatios(initial = false) {
      stale = !pin && planned && !sameRoute();
      const need = quantities(planned && !stale ? latest : void 0);
      const byItem = /* @__PURE__ */ new Map();
      readings = full.map(({ id }) => {
        if (!latest || !need.has(id)) return "";
        if (!byItem.has(id)) byItem.set(id, starReading(demandOwned(latest, id), need.get(id)));
        return byItem.get(id);
      });
      if (initial) return;
      pending = true;
      refreshVisible();
    }
    function visibleReadings() {
      unreadable.clear();
      if (filtered) return source.map((s) => {
        const ratio = readings[s.index];
        if (ratio.startsWith("?")) unreadable.add(s.id);
        return ratio;
      });
      const dim = host.dim();
      const reader = bridge.Game.craftQuantityReader?.(dim);
      const stock = /* @__PURE__ */ new Map();
      return source.map(({ id }) => {
        if (!stock.has(id)) {
          const n = reader?.owned(id) ?? bridge.Game.count?.(id, dim);
          if (n == null || !Number.isFinite(n) || n < 0) unreadable.add(id);
          stock.set(id, starReading(n, void 0));
        }
        return stock.get(id);
      });
    }
    function refreshVisible() {
      const previousUnreadable = new Set(unreadable);
      const next = visibleReadings();
      let resize2 = false;
      for (const s of stars) {
        const ratio = next[s.index];
        const changed = unreadable.has(s.id) !== previousUnreadable.has(s.id);
        const old = ratios[s.index];
        if (old === ratio && !changed) continue;
        ratios[s.index] = ratio;
        writeReading(s, ratio);
        markStar(s);
        resize2 ||= old.length !== ratio.length || old.includes("/") !== ratio.includes("/");
      }
      if (resize2) refit(scene, ratios, updateRay).forEach((value, i) => buttons[i].style.setProperty("--stretch", String(value)));
      updateCaption();
    }
    function solve() {
      latest = host.solve();
      solvedRoute = recipeStamp();
      if (planned) refreshRatios();
      return latest;
    }
    let growthFrame = 0, skyFrame = 0, skyTimer = 0, lightTimer = 0;
    function extinguish() {
      window.clearTimeout(lightTimer);
      world.querySelector(".cs-return")?.remove();
      world.querySelectorAll(".cs-glow").forEach((b) => b.classList.remove("cs-glow"));
    }
    function shine(s, reaches) {
      extinguish();
      buttons[s.index].classList.add("cs-glow");
      if (s.parent && reaches) buttons[s.parent.index].classList.add("cs-glow");
      const ray = s.parent && rays.get(edge(s.parent, s));
      if (ray && !motion.matches) {
        const path = ray.cloneNode(false);
        path.removeAttribute("data-ray");
        path.removeAttribute("data-from");
        path.setAttribute("class", "cs-return" + (reaches ? " reaches" : ""));
        ray.after(path);
      }
      lightTimer = window.setTimeout(extinguish, 980);
    }
    const face = starNote(
      bridge,
      { ...host, solve, demand: (fresh) => {
        if (fresh) solve();
        return host.demand();
      }, refresh: () => {
        if (!pin && planned) solve();
        else if (!filtered) refreshVisible();
      } },
      dialog,
      () => stars[state.selected],
      () => source[state.selected],
      () => state.id,
      shine,
      (o) => travel(stars[state.selected], o),
      (o) => close(void 0, o),
      updateCaption
    );
    function settle() {
      stopZoom();
      extinguish();
      cancelAnimationFrame(growthFrame);
      dialog.classList.remove("growing", "priming");
    }
    function growStars() {
      dialog.classList.add("growing", "priming");
      growthFrame = requestAnimationFrame(() => {
        growthFrame = requestAnimationFrame(play);
      });
    }
    function play() {
      dialog.classList.remove("priming");
      const tracks = dialog.getAnimations({ subtree: true }).flatMap((animation) => {
        if (!(animation instanceof CSSAnimation) || !animation.animationName.startsWith("cs-")) return [];
        animation.pause();
        const timing = animation.effect.getComputedTiming();
        return [{ animation, start: timing.delay ?? 0, end: Number(timing.endTime) }];
      });
      let elapsed = 0, last = 0;
      function advance(now) {
        if (last) elapsed += Math.min(34, now - last);
        last = now;
        for (let i = tracks.length - 1; i >= 0; i--) {
          const track = tracks[i];
          if (elapsed >= track.end) {
            track.animation.finish();
            tracks.splice(i, 1);
          } else if (elapsed >= track.start) track.animation.currentTime = elapsed;
        }
        growthFrame = requestAnimationFrame(tracks.length ? advance : settle);
      }
      growthFrame = requestAnimationFrame(advance);
    }
    function visibility() {
      if (paused) return;
      gestures.cancel();
      preview();
      settle();
      if (face.active()) face.reset(true);
      if (!document.hidden) {
        refreshBookmarks();
        if (planned) solve();
        else refreshRatios();
      }
    }
    function close(id, locate2, uses) {
      if (!dialog.isConnected) return;
      settle();
      sheetObserver.disconnect();
      gestures.destroy();
      clearTimeout(modeTimer);
      cancelAnimationFrame(resizeFrame);
      cancelAnimationFrame(skyFrame);
      window.clearTimeout(skyTimer);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", settle);
      dialog.close();
      dialog.remove();
      trigger.focus({ preventScroll: true });
      face.reset();
      leave(id, locate2, uses);
    }
    const layouts = /* @__PURE__ */ new Map();
    let disc = 0, scene, resizeFrame = 0;
    function updateRay(e, d) {
      const ray = rays.get(e.a + "/" + e.b);
      if (ray && ray.getAttribute("d") !== d) ray.setAttribute("d", d);
    }
    function layout() {
      const mobile = phone.matches;
      const nav = el(".cs-nav");
      if (mobile) el(".cs-note").append(nav);
      else dialog.append(nav);
      const safe = mobile ? parseFloat(getComputedStyle(dialog).paddingBottom) || 0 : 0;
      const mask = filtered ? readings.map((t) => t ? 1 : 0).join("") : "";
      const cached = layouts.get(filtered);
      if (cached?.mask === mask) scene = cached.scene;
      else {
        scene = field(stars, ratios, dialog.clientWidth, dialog.clientHeight, !mobile, safe, filtered);
        layouts.set(filtered, { mask, scene });
      }
      world.querySelector("svg.cs-sky")?.remove();
      world.insertAdjacentHTML("afterbegin", sky(stars, scene));
      rays.clear();
      lit.clear();
      for (const ray of world.querySelectorAll("[data-ray]")) rays.set(ray.dataset.from + "/" + ray.dataset.ray, ray);
      const stretches = refit(scene, ratios, updateRay);
      disc = scene.D;
      dialog.classList.toggle("wide-field", !mobile && compactHeader(stars.length, dialog.clientWidth));
      Object.assign(stage.style, { width: disc + "px", height: disc + "px", left: scene.cx + "px", top: scene.cy + "px" });
      world.style.width = world.style.height = disc + "px";
      buttons.forEach((b, i) => {
        const p = scene.pos[i];
        b.dataset.island = String(p.group);
        b.toggleAttribute("data-hub", p.hub);
        Object.assign(b.style, { left: 50 + p.x * 100 / disc + "%", top: 50 + p.y * 100 / disc + "%", width: p.size + "px", height: p.size + "px", fontSize: p.font + "px" });
        b.style.setProperty("--stretch", String(stretches[i]));
      });
    }
    function move() {
      const away = !!state.x || !!state.y || state.zoom > 1;
      dialog.classList.toggle("panned", away);
      el("[data-cs=reset]").hidden = !away;
      world.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px) scale(${state.zoom})`;
    }
    function resetView() {
      preview();
      settle();
      lifted = 0;
      Object.assign(state, { x: 0, y: 0, zoom: 1 });
      move();
      updateCaption();
    }
    function scheduleSky() {
      cancelAnimationFrame(skyFrame);
      window.clearTimeout(skyTimer);
      skyFrame = requestAnimationFrame(() => {
        skyTimer = window.setTimeout(() => paintSky(el("canvas")), 0);
      });
    }
    function resize() {
      if (paused) return;
      gestures.cancel();
      settle();
      preview();
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        releaseSheet();
        layouts.clear();
        cameras.clear();
        const before = disc;
        scheduleSky();
        layout();
        state.x *= disc / before;
        state.y *= disc / before;
        trace(stars[state.selected]);
        move();
        updateCaption();
      });
    }
    let wheelFrame = 0;
    let goal = { zoom: 1, x: 0, y: 0 };
    function stopZoom() {
      cancelAnimationFrame(wheelFrame);
      wheelFrame = 0;
    }
    function advanceZoom() {
      const done = motion.matches || Math.abs(goal.zoom - state.zoom) * disc < 1 && Math.abs(goal.x - state.x) < 1 && Math.abs(goal.y - state.y) < 1;
      for (const k of ["zoom", "x", "y"])
        state[k] = done ? goal[k] : state[k] + (goal[k] - state[k]) * 0.3;
      move();
      wheelFrame = done ? 0 : requestAnimationFrame(advanceZoom);
    }
    function zoom(factor, x, y) {
      if (!wheelFrame) {
        settle();
        goal = { zoom: state.zoom, x: state.x, y: state.y };
      }
      const z = Math.max(1, Math.min(Math.max(4, 3300 / disc), goal.zoom * factor));
      goal = z === 1 ? { zoom: 1, x: 0, y: 0 } : {
        zoom: z,
        x: x + (goal.x - x) * z / goal.zoom,
        y: y + (goal.y - y) * z / goal.zoom
      };
      if (!wheelFrame) {
        if (motion.matches) advanceZoom();
        else wheelFrame = requestAnimationFrame(advanceZoom);
      }
    }
    const rays = /* @__PURE__ */ new Map();
    let traced = /* @__PURE__ */ new Set(), lit = /* @__PURE__ */ new Set();
    function trace(s) {
      const next = /* @__PURE__ */ new Set(), links = /* @__PURE__ */ new Set();
      for (let p = s; p; p = p.parent) {
        next.add(p.index);
        if (p.parent) links.add(edge(p.parent, p));
      }
      for (const i of traced) if (!next.has(i)) buttons[i].classList.remove("along");
      for (const i of next) if (!traced.has(i)) buttons[i].classList.add("along");
      for (const k of lit) if (!links.has(k)) rays.get(k).classList.remove("lit");
      for (const k of links) if (!lit.has(k)) rays.get(k).classList.add("lit");
      traced = next;
      lit = links;
    }
    function preview(s) {
      if (s?.index === state.selected) s = void 0;
      if (s === hovering) return;
      if (s && el(".cs-note").contains(document.activeElement)) {
        if (document.activeElement?.matches(":focus-visible")) return;
        focusStar(stars[state.selected], true);
      }
      hovering = s;
      dialog.classList.toggle("preview", !!s);
      trace(s ?? stars[state.selected]);
      if (s) caption.preview(s);
      else caption.restore();
    }
    function markStar(s) {
      const b = buttons[s.index];
      const { item, recipe } = starFavorites(s, marks);
      b.toggleAttribute("data-favorite-item", item);
      b.toggleAttribute("data-favorite-recipe", recipe);
      const [owned, need] = ratios[s.index].split("/");
      const short = shortReading(ratios[s.index]);
      b.toggleAttribute("data-short", short);
      const status = (short ? "，低于需求" : "") + (item ? "，已收藏物品" : "") + (recipe ? "，已收藏配方" : "");
      const inventory = filtered && !need ? "计划外" : (filtered && pin ? "固定时" : "") + (unreadable.has(s.id) ? "库存不可读" : "拥有 " + (owned || "0") + unit(s.id));
      b.setAttribute("aria-label", label(s.id) + "，" + inventory + (need == null ? "" : "，需求 " + need + unit(s.id)) + status);
    }
    function showPins(s) {
      const { item, recipe } = starFavorites(s, marks);
      const pin2 = (button, kind, saved) => {
        button.textContent = (saved ? "已收藏" : "收藏") + kind;
        button.setAttribute("aria-pressed", String(saved));
        button.dataset.craftTip = saved ? "取消" + kind + "收藏" : "收藏" + kind;
      };
      const crown = el(".cs-pins .cs-crown"), ribbon = el(".cs-pins .cs-ribbon");
      crown.dataset.bookmarkItem = s.id;
      pin2(crown, "物品", item);
      ribbon.hidden = !s.recipe;
      if (s.recipe) {
        ribbon.dataset.bookmarkRecipe = s.recipe.id;
        pin2(ribbon, "配方", recipe);
      } else delete ribbon.dataset.bookmarkRecipe;
    }
    function refreshBookmarks() {
      const next = readBookmarks(bridge);
      if (marks.signature === next.signature) return;
      const previous = marks;
      marks = next;
      for (const s of stars) {
        const old = starFavorites(s, previous), now = starFavorites(s, marks);
        if (old.item !== now.item || old.recipe !== now.recipe) markStar(s);
      }
      showPins(stars[state.selected]);
      if (planned && solvedRoute !== recipeStamp()) solve();
    }
    function select(s, redisplay = false) {
      extinguish();
      if (!redisplay) face.reset();
      releaseSheet();
      el(".cs-note").classList.remove("expanded");
      el(".cs-lock").classList.remove("notice");
      if (pin && !pin.stale) el(".cs-lock").textContent = filtered ? "已固定 · 解锁后可修改计划" : "";
      const prev = buttons[state.selected];
      prev.tabIndex = -1;
      prev.setAttribute("aria-pressed", "false");
      state.selected = s.index;
      const b = buttons[s.index];
      b.tabIndex = 0;
      b.setAttribute("aria-pressed", "true");
      trace(s);
      hovering = void 0;
      dialog.classList.remove("preview");
      caption.reset();
      updateCaption();
      el("[data-cs=root]").hidden = s.id === stars[0].id;
      showPins(s);
    }
    let automatic = false;
    function center(s) {
      const p = scene.pos[s.index];
      lifted = 0;
      state.x = -p.x * state.zoom - Math.min(disc * 0.3, (p.box?.w ?? 0) * state.zoom / 2);
      state.y = -p.y * state.zoom;
    }
    function focusStar(s, silent = false) {
      automatic = silent;
      if (!silent && (state.zoom > 1 || state.x || state.y)) {
        center(s);
        move();
      }
      buttons[s.index].focus({ preventScroll: true });
      automatic = false;
    }
    function draw(grow) {
      settle();
      if (planned && (!latest || solvedRoute !== recipeStamp() || stars.length && host.stockChanged())) {
        latest = host.solve();
        solvedRoute = recipeStamp();
      }
      full = starTree(bridge, state.id, pin ? new Set(pin.saved) : marks.savedRecipes, planned ? {
        plan: host.plan(),
        pin,
        rootRecipe: rootRecipe(),
        need: quantities(latest)
      } : void 0);
      historyButtons();
      if (planned) routes.set(full, recipeStamp());
      layouts.clear();
      cameras.clear();
      refreshRatios(true);
      initialDemand = readings.some(Boolean);
      display(true, grow);
    }
    function display(initial = false, grow = false) {
      if (!initial && (face.active() || gestures.busy() || wheelFrame || world.querySelector(".cs-glow"))) return;
      pending = false;
      const available = planned && !!latest?.targets.length && !stale && !pin?.stale && ![...host.demand().receipts.values()].some((r) => /未确认|未交付/.test((r.failure ?? "") + (r.success ?? "")));
      const demand = available && (preference ?? initialDemand);
      chooser.hidden = !available;
      for (const b of chooser.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(demand === (b.dataset.display === "demand")));
      if (!initial && demand === filtered && (!demand || source.length === 1 + readings.slice(1).filter(Boolean).length && source.every((s) => !s.index || readings[s.index]))) return;
      const focused = world.contains(document.activeElement);
      let previous = initial ? full[0] : stars[state.selected];
      if (!initial && demand) while (previous.parent && !readings[source[previous.index].index]) previous = previous.parent;
      const selectedSource = initial ? full[0] : source[previous.index];
      if (!initial) {
        settle();
        releaseSheet();
        if (filtered !== demand) {
          cameras.set(filtered, { zoom: state.zoom, x: state.x, y: state.y });
          Object.assign(state, cameras.get(demand) ?? { zoom: 1, x: 0, y: 0 });
        }
      }
      filtered = demand;
      ({ stars, source } = starView(full, readings, demand));
      state.selected = Math.max(0, source.indexOf(selectedSource));
      ratios = visibleReadings();
      dialog.dataset.display = demand ? "demand" : "all";
      world.innerHTML = stars.map((s) => `<button type="button" data-star="${s.index}" data-depth="${s.depth}" tabindex="-1"
      style="--delay:${delay(s)}ms">${icon(s.id)}${ratios[s.index] ? '<span class="cs-ratio" aria-hidden="true">' + readingMarkup(ratios[s.index]) + "</span>" : ""}</button>`).join("");
      buttons = [...world.querySelectorAll("button")];
      traced.clear();
      layout();
      stars.forEach(markStar);
      select(stars[state.selected], !initial);
      move();
      if (!initial) {
        if (focused) focusStar(stars[state.selected], true);
        if (!motion.matches) world.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 160 });
      }
      if (grow && !motion.matches && !document.hidden) growStars();
    }
    function travel(s, destination) {
      if (!destination && stars[0].id === s.id) return;
      changeRoot({ id: destination?.id ?? s.id }, destination ? void 0 : s.recipe?.id);
    }
    const note = el(".cs-note");
    let lifted = 0;
    function releaseSheet() {
      if (!lifted) return;
      state.y += lifted;
      lifted = 0;
      move();
    }
    const sheetObserver = new ResizeObserver(() => {
      if (!dialog.isConnected || !scene) return;
      if (!phone.matches || !note.matches(".expanded,.flipped")) {
        releaseSheet();
        return;
      }
      const star = buttons[state.selected].getBoundingClientRect();
      const ink = buttons[state.selected].querySelector(".cs-ratio")?.getBoundingClientRect();
      const shift = Math.max(0, Math.max(star.bottom, ink?.bottom ?? 0) + lifted + 10 - note.getBoundingClientRect().top);
      if (Math.abs(shift - lifted) < 0.5) return;
      state.y += lifted - shift;
      lifted = shift;
      move();
    });
    sheetObserver.observe(note);
    function toggleSheet(expanded) {
      note.classList.toggle("expanded", expanded);
      note.scrollTop = 0;
      el("[data-cs=fold]")?.setAttribute("aria-expanded", String(expanded));
    }
    function changeRoot(to, recipe) {
      if (typeof to === "string" && face.active()) return;
      const id = navigate(to);
      if (!id) return;
      gestures.cancel();
      clearTimeout(modeTimer);
      el(".cs-mode").textContent = "";
      if (id !== state.id) {
        lifted = 0;
        state = { ...view(id), recipe };
        note.classList.remove("expanded");
        draw(true);
        focusStar(stars[0], true);
      } else {
        el(".cs-mode").textContent = modeName[bridge.craftView.mode];
        modeTimer = window.setTimeout(() => el(".cs-mode").textContent = "", 1700);
        historyButtons();
        focusStar(stars[state.selected], true);
      }
    }
    function escape() {
      if (face.active()) face.reset(true);
      else if (phone.matches && note.classList.contains("expanded")) {
        toggleSheet(false);
        el("[data-cs=fold]").focus();
      } else close();
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      escape();
    };
    let paused = false, pauseEvents = 0;
    dialog.onclose = () => {
      if (pauseEvents) {
        pauseEvents--;
        return;
      }
      close();
    };
    dialog.onkeydown = (e) => {
      e.stopPropagation();
      if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest("input,textarea,select,[contenteditable=true]") && !["Escape", "Tab"].includes(e.key)) return;
      preview();
      const key2 = e.key.toLowerCase(), s = stars[state.selected];
      if (e.repeat && (key2 === "enter" || key2 === " ")) {
        e.preventDefault();
        return;
      }
      if (key2 === "escape") escape();
      else if (face.active() && key2 !== "tab") return;
      else if (key2 === "backspace") {
        if (!e.repeat) changeRoot(e.shiftKey ? "forward" : "back");
      } else if (key2 === "home") {
        focusStar(stars[0]);
      } else if (key2 === "0") resetView();
      else if (["w", "a", "s", "d"].includes(key2)) {
        state.x += (Number(key2 === "a") - Number(key2 === "d")) * 60;
        state.y += (Number(key2 === "w") - Number(key2 === "s")) * 60;
        move();
      } else if (key2.startsWith("arrow") && e.target.closest(".cs-lines")) return;
      else if (key2.startsWith("arrow")) {
        settle();
        const step = key2 === "arrowleft" ? -1 : 1;
        focusStar(key2 === "arrowup" ? s.parent || s : key2 === "arrowdown" ? s.children[0] || s : stars[(s.index + step + stars.length) % stars.length]);
      } else if (key2 === "enter" && world.contains(document.activeElement)) {
        if (s.index) travel(s);
        else {
          settle();
          select(s);
        }
      } else if (key2 !== "tab") return;
      else {
        settle();
        const all = [...dialog.querySelectorAll("button:not(:disabled),input:not(:disabled),.cs-lines[tabindex]")].filter((b) => b.tabIndex >= 0 && b.getClientRects().length);
        const i = all.indexOf(document.activeElement);
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      }
      e.preventDefault();
      if (key2 !== "enter" && key2 !== "backspace") settle();
    };
    const starAt = (t) => t instanceof Element ? stars[Number(t.closest("[data-star]")?.dataset.star)] : void 0;
    world.addEventListener("focusin", (e) => {
      const s = starAt(e.target);
      if (s && !automatic) {
        settle();
        select(s);
      }
    });
    world.onpointermove = (e) => {
      const s = starAt(e.target);
      if (!s || e.buttons || e.pointerType !== "mouse" || face.active() || dialog.classList.contains("growing")) return;
      preview(s);
    };
    world.onpointerout = (e) => {
      if (hovering && !starAt(e.relatedTarget)) preview();
    };
    world.ondblclick = (e) => {
      const s = starAt(e.target);
      if (s) travel(s);
    };
    dialog.onwheel = (e) => {
      if (gestures.busy() || !e.deltaY || e.target.closest(".cs-note")) return;
      e.preventDefault();
      e.stopPropagation();
      preview();
      lifted = 0;
      const r = stage.getBoundingClientRect();
      zoom(Math.exp(-Math.sign(e.deltaY) * Math.min(1, Math.abs(e.deltaY) / (e.deltaMode ? 3 : 100)) * 0.168), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    function pick(index) {
      if (index < 0) {
        if (face.active()) face.reset(true);
        return;
      }
      const star = stars[index];
      if (face.active() || index !== state.selected) select(star);
      focusStar(star, true);
    }
    const gestures = starGestures(dialog, stage, () => state, () => {
      settle();
      preview();
    }, () => {
      lifted = 0;
      move();
    }, pick, resetView);
    dialog.onclick = (e) => {
      const b = e.target.closest("button");
      if (b?.matches("[data-bookmark-item],[data-bookmark-recipe]")) return;
      e.stopPropagation();
      if (!b) {
        if (face.active() && !e.target.closest(".cs-note")) face.reset(true);
        return;
      }
      if (dialog.classList.contains("growing") && (b.matches("[data-star]") || b.closest(".cs-note"))) settle();
      if (b.dataset.display) {
        if (!face.active() && !gestures.busy() && !world.querySelector(".cs-glow")) {
          preview();
          settle();
          preference = b.dataset.display === "demand";
          display();
        }
        return;
      }
      if (face.handle(b.dataset.cs || "")) {
        pending = true;
        return;
      }
      if (caption.handle(b.dataset.cs || "")) return;
      const s = stars[state.selected];
      if (b.dataset.star) pick(Number(b.dataset.star));
      switch (b.dataset.cs) {
        case "fold":
          toggleSheet(!note.classList.contains("expanded"));
          break;
        case "forward":
        case "back":
          changeRoot(b.dataset.cs);
          break;
        case "close":
          close();
          break;
        case "skip":
          settle();
          focusStar(s);
          break;
        case "root":
          travel(s);
          break;
        case "lookup":
          close(s.id);
          break;
        case "catalog-uses":
          close(s.id, void 0, true);
          break;
        case "reset":
          resetView();
          break;
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    scheduleSky();
    draw(true);
    focusStar(stars[0], true);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", visibility);
    motion.addEventListener("change", settle);
    return {
      close,
      pause() {
        if (paused || !dialog.open) return;
        paused = true;
        stopZoom();
        gestures.cancel();
        settle();
        sheetObserver.disconnect();
        cancelAnimationFrame(resizeFrame);
        cancelAnimationFrame(skyFrame);
        clearTimeout(skyTimer);
        pauseEvents++;
        dialog.close();
      },
      resume() {
        if (!paused || !dialog.isConnected) return;
        if (!pin && initialDim !== host.dim() || gameState !== bridge.Game.state || !host.bound() || planId !== host.plan().id || !pin && JSON.stringify(host.plan()) !== planStamp) return close();
        paused = false;
        automatic = true;
        try {
          dialog.showModal();
        } finally {
          automatic = false;
        }
        sheetObserver.observe(note);
        scheduleSky();
        resize();
        move();
      },
      tick(force) {
        if (paused) return;
        if (!pin && initialDim !== host.dim() || gameState !== bridge.Game.state || !host.bound() || planId !== host.plan().id) return close();
        if (pin?.stale) {
          dialog.classList.add("stale");
          if (el(".cs-lock").textContent !== STALE) el(".cs-lock").textContent = STALE;
        }
        if (force && !pin) refreshBookmarks();
        const wasActive = face.active();
        face.tick();
        if (wasActive && !face.active()) pending = true;
        if (!document.hidden && (pending || pin?.stale && !chooser.hidden)) display();
        if (document.hidden || dialog.classList.contains("growing") || performance.now() < nextPoll) return;
        nextPoll = performance.now() + 1400;
        if (!pin && JSON.stringify(host.plan()) !== planStamp) return close();
        if (!pin) refreshBookmarks();
        if (planned && !pin && (solvedRoute !== recipeStamp() || host.stockChanged())) solve();
        else if (!filtered) refreshVisible();
        else if (!face.active()) caption.update();
      }
    };
  }
  const planControlsHtml = `
  <div class="gt3d-plan-bar gt3d-chk-hide-mini">
    <button type="button" class="gt3d-chk-sel" id="gt3d-chk-plan-sel" aria-haspopup="menu"
      aria-expanded="false" aria-controls="gt3d-plan-actions">
      ${glyph("plan")}<strong></strong><span></span>${glyph("down")}
    </button>
    <button type="button" class="gt3d-btn" id="gt3d-chk-pin" aria-pressed="false" ${hint("固定此刻的清单需求")}>${glyph("unlock")}</button>
    <div id="gt3d-plan-actions" role="menu" aria-label="切换与管理计划" hidden>
      <div class="gt3d-plan-list" role="group" aria-label="合成计划"></div>
      <div class="gt3d-plan-commands" role="group" aria-label="计划操作">
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-new" aria-haspopup="dialog" ${hint("新建计划")}><b aria-hidden="true">＋</b>新建计划</button>
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-ren" aria-haspopup="dialog" ${hint("重命名当前计划")}>重命名</button>
        <button type="button" role="menuitem" tabindex="-1" id="gt3d-chk-del" aria-haspopup="dialog"></button>
      </div>
    </div>
  </div>
  <dialog id="gt3d-plan-dialog" class="gt3d-chk-pick-box" aria-modal="true"
    aria-labelledby="gt3d-plan-title" aria-describedby="gt3d-plan-description">
    <h2 id="gt3d-plan-title"></h2>
    <p id="gt3d-plan-description"></p>
    <input type="text" aria-label="计划名称" autocomplete="off" aria-describedby="gt3d-plan-description gt3d-plan-error">
    <div id="gt3d-plan-error" role="alert"></div>
    <footer>
      <button type="button" class="gt3d-btn" data-cancel>取消</button>
      <button type="button" class="gt3d-btn" data-accept></button>
    </footer>
  </dialog>`;
  class PlanControls {
    constructor(root, switchPlan, apply) {
      this.apply = apply;
      this.trigger = root.querySelector("#gt3d-chk-plan-sel");
      this.list = root.querySelector(".gt3d-plan-list");
      this.actions = root.querySelector("#gt3d-plan-actions");
      this.dialog = root.querySelector("#gt3d-plan-dialog");
      this.remove = root.querySelector("#gt3d-chk-del");
      this.dialog.addEventListener("compositionstart", () => {
        this.composing = true;
      });
      this.dialog.addEventListener("compositionend", () => {
        this.composing = false;
      });
      this.trigger.onclick = () => {
        if (!this.closeMenu(true)) this.openMenu();
      };
      this.trigger.onkeydown = (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        e.stopPropagation();
        this.openMenu(e.key === "ArrowUp");
      };
      this.list.onclick = (e) => {
        const item = e.target.closest("[role=menuitemradio]");
        if (!item) return;
        this.closeMenu(true);
        if (item.value !== this.current.id) switchPlan(item.value);
      };
      this.actions.onkeydown = (e) => {
        if (e.key === "Tab") {
          this.closeMenu(true);
          return;
        }
        const buttons = [...this.actions.querySelectorAll("button")];
        const i = buttons.indexOf(e.target);
        let next;
        switch (e.key) {
          case "Home":
            next = 0;
            break;
          case "End":
            next = buttons.length - 1;
            break;
          case "ArrowDown":
          case "ArrowRight":
            next = (i + 1) % buttons.length;
            break;
          case "ArrowUp":
          case "ArrowLeft":
            next = (i + buttons.length - 1) % buttons.length;
            break;
          default:
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        buttons[next].focus();
      };
      window.addEventListener("click", (e) => {
        const target = e.target;
        if (!this.actions.hidden && !this.trigger.contains(target) && !this.actions.contains(target)) this.closeMenu();
      }, true);
      root.querySelector("#gt3d-chk-new").onclick = () => this.edit("new");
      root.querySelector("#gt3d-chk-ren").onclick = () => this.edit("rename");
      this.remove.onclick = () => this.edit(this.plans.length === 1 ? "clear" : "delete");
    }
    trigger;
    list;
    actions;
    dialog;
    remove;
    plans = [];
    current;
    composing = false;
    sync(plans, active) {
      this.current = active;
      this.plans = plans;
      this.trigger.value = active.id;
      this.trigger.querySelector("strong").textContent = active.name;
      this.trigger.querySelector("span").textContent = `${active.targets.length} 项`;
      setHint(this.trigger, `${active.name} · ${active.targets.length} 项 · 切换或管理计划`);
      this.list.replaceChildren(...plans.map((p) => {
        const button = document.createElement("button");
        button.type = "button";
        button.tabIndex = -1;
        button.value = p.id;
        button.setAttribute("role", "menuitemradio");
        button.setAttribute("aria-checked", String(p === active));
        button.innerHTML = glyph("done") + "<strong></strong><span>" + p.targets.length + " 项</span>";
        button.querySelector("strong").textContent = p.name;
        return button;
      }));
      this.remove.textContent = plans.length === 1 ? "清空清单" : "删除计划";
      setHint(this.remove, plans.length === 1 ? "清空清单，保留计划" : "删除当前计划");
    }
    openMenu(last = false) {
      this.actions.hidden = false;
      this.trigger.setAttribute("aria-expanded", "true");
      const current = this.list.querySelector("[aria-checked=true]");
      (last ? this.remove : current).focus();
    }
    closeMenu(restore = false) {
      if (this.actions.hidden) return false;
      this.actions.hidden = true;
      this.trigger.setAttribute("aria-expanded", "false");
      if (restore) this.trigger.focus();
      return true;
    }
    close() {
      this.closeMenu();
      this.dialog.close();
    }
    edit(action) {
      this.closeMenu(true);
      const dialog = this.dialog;
      const input = dialog.querySelector("input");
      const error = dialog.querySelector("[role=alert]");
      const cancel = dialog.querySelector("[data-cancel]");
      const accept = dialog.querySelector("[data-accept]");
      const plan = this.current;
      const destructive = action === "delete" || action === "clear";
      const title = { new: "新建计划", rename: "重命名计划", delete: "删除计划", clear: "清空清单" }[action];
      dialog.querySelector("h2").textContent = title;
      dialog.querySelector("p").textContent = destructive ? `「${plan.name}」含 ${plan.targets.length} 个目标。` + (action === "clear" ? "将清空目标、配方设置和工序记录，保留计划名称。此操作无法撤销。" : "将删除整个计划及其工序记录。此操作无法撤销。") : "请输入 1–32 个字符，名称不能与其他计划重复。";
      accept.textContent = destructive ? title : action === "new" ? "创建" : "保存";
      accept.classList.toggle("danger", destructive);
      input.hidden = destructive;
      input.autofocus = !destructive;
      cancel.autofocus = destructive;
      const names = new Set(this.plans.filter((p) => action === "new" || p !== plan).map((p) => p.name.trim()));
      input.value = plan.name;
      if (action === "new") {
        let n = this.plans.length + 1;
        while (names.has(`计划 ${n}`)) n++;
        input.value = `计划 ${n}`;
      }
      const validate = () => {
        const name = input.value.trim();
        const message2 = destructive ? "" : !name ? "请输入计划名称" : [...name].length > 32 ? "计划名称最多 32 个字符" : names.has(name) ? "已有同名计划，请换个名称" : "";
        error.textContent = message2;
        input.setAttribute("aria-invalid", String(!!message2));
        accept.disabled = !!message2;
      };
      input.oninput = validate;
      validate();
      this.composing = false;
      cancel.onclick = () => dialog.close();
      accept.onclick = () => {
        if (this.composing || !dialog.open) return;
        validate();
        if (accept.disabled) return;
        dialog.close();
        this.apply(action, input.value.trim());
      };
      dialog.onclick = (e) => {
        if (e.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
      };
      const first = destructive ? cancel : input;
      dialog.onkeydown = (e) => {
        e.stopPropagation();
        if (e.isComposing || this.composing || e.keyCode === 229) return;
        if (e.key === "Enter" && e.target === input) {
          e.preventDefault();
          accept.click();
        } else if (e.key === "Tab") {
          const last = accept.disabled ? cancel : accept;
          if (e.target === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
          }
        }
      };
      dialog.showModal();
      first.focus();
      if (!destructive) input.select();
    }
  }
  class CatalogQuery {
    constructor(bridge, field2, catalog) {
      this.bridge = bridge;
      this.field = field2;
      this.catalog = catalog;
    }
    value = "";
    composing = false;
    fromCraft(composing) {
      this.composing = composing;
      if (composing) return false;
      const q = this.field.value;
      if (this.value === q) return false;
      this.value = q;
      const input = this.catalog();
      if (input && (input.value !== q || this.bridge.craftView?.query !== q)) {
        if (input.value !== q) input.value = q;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      this.commit(q);
      return true;
    }
    fromCatalog(q, composing) {
      if (composing || this.composing) return false;
      this.commit(q);
      return this.mirror(q);
    }
    pull() {
      if (this.composing) return false;
      return this.mirror(this.bridge.craftView?.query ?? this.catalog()?.value ?? this.value);
    }
    mirror(q) {
      if (this.field.value !== q) this.field.value = q;
      if (this.value === q) return false;
      this.value = q;
      return true;
    }
    commit(q) {
      const view2 = this.bridge.craftView;
      if (view2 && view2.query !== q) {
        view2.query = q;
        view2.itemPage = view2.recipePage = 0;
      }
    }
  }
  const representatives = new Map(Object.entries({
    物品: "iron",
    流体: "water",
    工具: "wrench",
    容器: "superTankLV",
    农业: "wheat",
    设备: "gardenPortal",
    资源: "leaves",
    材料: "book"
  }));
  function itemCategories(items) {
    const groups = /* @__PURE__ */ new Map([["", ""]]);
    for (const [id, item] of Object.entries(items)) {
      const group = String(item.group || "");
      if (group && (!groups.has(group) || representatives.get(group) === id)) groups.set(group, id);
    }
    return groups;
  }
  class CategoryPicker {
    trigger;
    list;
    options;
    rows;
    constructor(root, groups, icon, change) {
      root.innerHTML = `
      <button class="ca-group" aria-haspopup="listbox" aria-expanded="false" aria-controls="ca-groups"></button>
      <div id="ca-groups" role="listbox" aria-label="物品分类" hidden>${Array.from(groups, ([group, id]) => {
        const label = group || "全部分类";
        const image = id ? icon(id) || glyph("stock") : glyph("grid");
        return `<button role="option" tabindex="-1" value="${escapeHtml(group)}" ${hint("筛选 · " + label, label)}>
          <span aria-hidden="true">${image}</span>${escapeHtml(label)}${glyph("done")}</button>`;
      }).join("")}</div>`;
      this.trigger = root.querySelector(".ca-group");
      this.list = root.querySelector("[role=listbox]");
      this.options = Array.from(this.list.querySelectorAll("button"));
      this.rows = Math.ceil((groups.size - 1) / 2);
      this.list.style.gridTemplateRows = `repeat(${this.rows + 1}, auto)`;
      this.reset();
      this.trigger.onclick = () => {
        if (!this.close()) this.open();
      };
      this.options.forEach((option) => {
        option.onclick = () => {
          const changed = option.value !== this.value;
          if (changed) this.select(option);
          this.close(true);
          if (changed) change();
        };
      });
      root.onkeydown = (e) => {
        if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        const index = this.options.indexOf(e.target);
        let next;
        switch (e.key) {
          case "ArrowDown":
            next = index + 1;
            break;
          case "ArrowUp":
            next = index - 1;
            break;
          case "ArrowRight":
            next = index + this.rows;
            break;
          case "ArrowLeft":
            next = index - this.rows;
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = this.options.length - 1;
            break;
          default:
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (this.list.hidden) this.open();
        else this.options[next]?.focus();
      };
      root.addEventListener("focusout", (e) => {
        if (!root.contains(e.relatedTarget)) this.close();
      });
      window.addEventListener("pointerdown", (e) => {
        if (!this.list.hidden && !root.contains(e.target)) this.close();
      }, true);
    }
    get value() {
      return this.trigger.value;
    }
    reset() {
      this.select(this.options[0]);
    }
    select(option) {
      this.trigger.value = option.value;
      const label = option.value || "全部分类";
      setHint(this.trigger, "物品分类 · " + label);
      this.trigger.innerHTML = option.firstElementChild.outerHTML + escapeHtml(label) + glyph("down");
      for (const button of this.options) button.setAttribute("aria-selected", String(button === option));
    }
    open() {
      this.list.hidden = false;
      this.trigger.setAttribute("aria-expanded", "true");
      this.options.find((button) => button.value === this.value).focus();
    }
    close(restoreFocus = false) {
      if (this.list.hidden) return false;
      this.list.hidden = true;
      this.trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) this.trigger.focus();
      return true;
    }
  }
  const natural = (n) => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  function itemCapacity(height, columns, rowHeight, gap) {
    const cols = Math.max(1, natural(columns));
    if (!Number.isFinite(rowHeight) || rowHeight <= 0) return cols;
    const space = Number.isFinite(gap) ? Math.max(0, gap) : 0;
    return cols * Math.max(1, natural((height + space) / (rowHeight + space)));
  }
  function itemPage(total, capacity, anchor) {
    const size2 = Math.max(1, natural(capacity));
    const pages = Math.max(1, Math.ceil(natural(total) / size2));
    const page = Math.min(pages - 1, Math.floor(natural(anchor) / size2));
    return { page, pages, start: page * size2, end: (page + 1) * size2 };
  }
  const CARDS = 4;
  class CraftAtlas {
    constructor(root, bridge, host) {
      this.root = root;
      this.bridge = bridge;
      this.host = host;
      root.innerHTML = `
      <div class="ca-row ca-switch"><button data-pane="index">物品列表</button><button data-pane="detail">配方详情</button></div>
      <aside class="ca-index">
        <div class="ca-row"><input type="search" placeholder="搜索 · 拼音 / ID" aria-label="搜索物品" autocomplete="off"></div>
        <div class="ca-row ca-filters">
          <div class="ca-category"></div>
          <button data-filter="all" ${hint("全部物品", "全部")}>全部</button>
          <button data-filter="manual" ${hint("可手工合成", "手工")}>手工</button>
          <button data-filter="ready" ${hint("当前可合成", "可做")}>可做</button>
        </div>
        <div class="ca-row ca-pages"></div>
        <div class="ca-list"><div class="ca-grid"></div><div class="ca-empty" hidden></div></div>
        <div class="ca-tip">R 配方　 U 用途</div>
      </aside><div class="ca-detail"></div>`;
      this.query = root.querySelector("input");
      this.group = new CategoryPicker(root.querySelector(".ca-category"), itemCategories(bridge.ITEMS), (id) => this.icon(id), () => this.search());
      this.list = root.querySelector(".ca-list");
      this.detail = root.querySelector(".ca-detail");
      this.grid = this.list.querySelector(".ca-grid");
      this.empty = this.list.querySelector(".ca-empty");
      this.pagerEl = root.querySelector(".ca-index .ca-pages");
      this.setPane("detail");
      new ResizeObserver(() => {
        if (this.measure()) this.showList();
      }).observe(this.list);
      this.sync = new CatalogQuery(bridge, this.query, () => document.querySelector("#catalog-search"));
      const submit = (composing) => {
        if (!this.sync.fromCraft(composing)) return;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.search(), 140);
      };
      this.query.addEventListener("compositionstart", () => this.sync.fromCraft(true));
      this.query.addEventListener("compositionend", () => submit(false));
      this.query.addEventListener("input", (e) => submit(e.isComposing));
      const receive = (e) => {
        if (!(e.target instanceof HTMLInputElement) || e.target.id !== "catalog-search") return;
        if (this.sync.fromCatalog(e.target.value, !!e.isComposing)) {
          this.resetList();
          if (this.root.getClientRects().length) this.refresh(true);
        }
      };
      window.addEventListener("input", receive);
      window.addEventListener("compositionend", receive);
      this.query.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing) this.search();
      };
      root.addEventListener("click", (e) => this.click(e));
      root.addEventListener("contextmenu", (e) => {
        const id = e.target.closest("[data-gt3d-item]")?.dataset.gt3dItem;
        if (id) {
          e.preventDefault();
          this.lookup(id, true);
        }
      });
    }
    query;
    sync;
    group;
    list;
    detail;
    filter = "all";
    grid;
    pagerEl;
    empty;
    capacity = 1;
    anchor = 0;
    // 只缓存上次绘制的状态，导航始终读取原版 craftView。
    selected = { id: "", mode: "", flowRoot: "", back: 0, forward: 0 };
    recipePage = 0;
    expanded = /* @__PURE__ */ new Set();
    actions = /* @__PURE__ */ new Map();
    incoming;
    transfer(action) {
      this.incoming = action;
      this.actions.clear();
    }
    resetActions() {
      this.actions.clear();
      this.incoming = void 0;
    }
    manual = /* @__PURE__ */ new Map();
    stock;
    saved = /* @__PURE__ */ new Set();
    savedItems = /* @__PURE__ */ new Set();
    bookmarkSignature = "";
    results = [];
    timer = 0;
    rendered = /* @__PURE__ */ new WeakMap();
    // 500 ms 的库存刷新不应让内容未变的控件丢失焦点和悬浮提示。
    updateContent(el, html) {
      if (this.rendered.get(el) === html) return;
      const keepStarFocus = el === this.detail && el.querySelector("[data-starmap]:focus");
      el.innerHTML = html;
      this.rendered.set(el, html);
      if (keepStarFocus) el.querySelector("[data-starmap]")?.focus({ preventScroll: true });
    }
    setPane(pane) {
      if (pane === "detail") this.group.close();
      this.root.dataset.activePane = pane;
      this.root.querySelectorAll("button[data-pane]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.pane === pane)));
    }
    measure() {
      const height = this.list.getBoundingClientRect().height;
      if (!height) return false;
      const css = getComputedStyle(this.grid);
      const columns = css.gridTemplateColumns.split(" ").length;
      const capacity = itemCapacity(height, columns, parseFloat(css.gridAutoRows), parseFloat(css.rowGap));
      if (capacity === this.capacity) return false;
      this.capacity = capacity;
      return true;
    }
    initialize() {
      if (this.manual.size) return;
      for (const r of this.bridge.RECIPES ?? Object.values(this.bridge.RECIPE_BY_ID ?? {})) {
        if (!r.out || r.blocked || r.buildingOnly || r.castingOnly || !isManualCraftRecipe(this.bridge, r)) continue;
        if (!this.manual.has(r.out)) this.manual.set(r.out, []);
        this.manual.get(r.out).push(r);
      }
    }
    lookup(id, uses) {
      if (!this.bridge.ITEMS[id]) return;
      navigateCatalog(this.bridge, { id, mode: uses ? "uses" : "makes" });
      this.refresh(true, true);
    }
    resetList() {
      window.clearTimeout(this.timer);
      this.timer = 0;
      this.anchor = 0;
      this.setPane("index");
      this.list.scrollTop = 0;
    }
    search() {
      this.resetList();
      this.refresh(true);
    }
    refresh(force, navigate = false) {
      if (this.host.starsOpen()) return;
      if (this.sync.pull()) {
        this.resetList();
        force = true;
      }
      const view2 = this.bridge.craftView;
      if (view2) {
        const { selected: id, mode, flowRoot, history, future } = view2;
        const last = this.selected;
        navigate ||= last.id !== id || last.mode !== mode || last.flowRoot !== flowRoot;
        force ||= navigate || last.back !== history.length || last.forward !== future.length;
        this.selected = { id, mode, flowRoot, back: history.length, forward: future.length };
      }
      if (navigate) {
        window.clearTimeout(this.timer);
        this.timer = 0;
        this.recipePage = 0;
        this.detail.scrollTop = 0;
        this.setPane(this.selected.id ? "detail" : "index");
      }
      const warning = this.detail.querySelector(".ca-atlas-lock");
      if (warning && this.host.demand().stale && warning.textContent !== STALE) warning.textContent = STALE;
      if (!navigate) this.actions.forEach((a) => a.update());
      if (!force && (this.timer || this.root.matches(":active") || this.detail.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) return;
      this.initialize();
      const { Game, ITEMS, Catalog } = this.bridge;
      const stock = Game.craftQuantityReader?.(this.host.dim(), this.stock);
      const marks = readBookmarks(this.bridge);
      const changed = this.bookmarkSignature !== marks.signature;
      if (!force && !changed && stock && stock === this.stock) return;
      this.bookmarkSignature = marks.signature;
      const previousRecipes = this.saved;
      const pinChanged = this.savedItems.has(this.selected.id) !== marks.savedItems.has(this.selected.id);
      this.saved = marks.savedRecipes;
      this.savedItems = marks.savedItems;
      this.stock = stock;
      const q = this.sync.value, group = this.group.value;
      const ids = Catalog?.search?.(q, group) ?? Object.keys(ITEMS).filter((id) => (!group || ITEMS[id].group === group) && (id + this.label(id)).toLowerCase().includes(q.trim().toLowerCase()));
      const matches = this.filter === "all" ? ids : ids.filter((id) => this.manual.get(id)?.some((r) => {
        if (Game.state.settings?.strict && !r.audited) return false;
        if (this.filter !== "ready") return true;
        if (stock && Game.state.mode !== "sandbox" && Object.entries(r.input ?? {}).some(([key2, n]) => stock.owned(key2) < n)) return false;
        return this.max(r) > 0;
      }));
      this.results = favoriteFirst(matches, this.savedItems);
      this.measure();
      if (navigate || pinChanged) this.anchorSelection();
      this.showList();
      this.showRecipes(changed ? previousRecipes : void 0);
    }
    label(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    icon(id) {
      return craftIcon(this.bridge.itemImage?.(id));
    }
    owned(id) {
      return this.stock?.owned(id) ?? this.bridge.Game.count?.(id, this.host.dim()) ?? 0;
    }
    max(r) {
      return Math.min(999, this.bridge.Game.craftMax?.(r.id, this.host.dim()) || 0);
    }
    pager(kind, page, pages) {
      return `<button data-${kind}="-1" ${hint("上一页")} ${page ? "" : "disabled"}>‹</button> ${page + 1} / ${pages} <button data-${kind}="1" ${hint("下一页")} ${page + 1 < pages ? "" : "disabled"}>›</button>`;
    }
    // 查材料时若物品不在筛选结果中，仍保留此前浏览的位置。
    anchorSelection() {
      const index = this.results.indexOf(this.selected.id);
      if (index >= 0) this.anchor = index;
      else if (this.anchor >= this.results.length) this.anchor = Math.max(0, this.results.length - 1);
    }
    showList() {
      this.root.querySelectorAll("[data-filter]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.filter === this.filter)));
      const { page, pages, start, end } = itemPage(this.results.length, this.capacity, this.anchor);
      this.updateContent(this.pagerEl, `<span>${this.results.length} 种</span>${this.pager("items", page, pages)}`);
      this.updateContent(this.grid, this.results.slice(start, end).map((id) => {
        const name = this.label(id), owned = this.owned(id);
        const saved = this.savedItems.has(id);
        const label = `${name}${saved ? " · 已收藏" : ""} · 持有 ${owned}${this.unit(id)}`;
        return `<button data-gt3d-item="${escapeHtml(id)}" aria-pressed="${this.selected.id === id}" ${hint(label)}>${saved ? '<i aria-hidden="true">★</i>' : ""}${this.icon(id)}<span>${escapeHtml(name)}</span>${owned ? `<small>${formatCount(owned)}</small>` : ""}</button>`;
      }).join(""));
      this.list.scrollTop = 0;
      this.empty.hidden = !!this.results.length;
      if (!this.results.length) this.empty.innerHTML = "没有符合条件的物品<br><button data-reset>查看全部</button>";
    }
    showRecipes(previousRecipes) {
      const { id, mode, back, forward } = this.selected;
      const uses = mode === "uses";
      const saved = this.savedItems.has(id);
      if (!id) {
        this.updateContent(this.detail, '<div class="ca-empty">选择物品，查看配方和用途</div>');
        return;
      }
      const { Catalog, Game } = this.bridge;
      const strict = Game.state.settings?.strict;
      const candidates = (uses ? Catalog?.recipes?.(id, "uses") ?? [] : getCandidateRecipes(this.bridge, id)).filter((r) => !r.blocked && !r.buildingOnly && (!strict || r.audited));
      const rows = orderRecipes(
        candidates,
        this.saved,
        uses,
        (r) => !r.castingOnly && isManualCraftRecipe(this.bridge, r),
        this.filter === "ready" ? (r) => this.max(r) > 0 : void 0
      );
      if (!uses && previousRecipes && rows.some((r) => this.saved.has(r.id) && !previousRecipes.has(r.id))) {
        this.recipePage = 0;
        this.detail.scrollTop = 0;
      }
      const pages = Math.max(1, Math.ceil(rows.length / CARDS));
      const transfer = !uses && this.incoming?.item === id ? this.incoming : void 0;
      if (transfer) {
        this.incoming = void 0;
        this.recipePage = Math.max(0, Math.floor(rows.findIndex((r) => r.id === transfer.recipe.id) / CARDS));
      }
      const page = this.recipePage = Math.min(pages - 1, Math.max(0, this.recipePage));
      const shown = rows.slice(page * CARDS, (page + 1) * CARDS);
      const cards = shown.map((r) => '<article class="ca-card" data-rid="' + escapeHtml(r.id) + '"></article>').join("");
      this.updateContent(this.detail, `
      <div class="ca-row ca-heading"><button data-back ${back ? "" : "disabled"} ${hint("返回上一物品")}>←</button>
        <button data-forward ${forward ? "" : "disabled"} ${hint("前进下一物品")}>→</button>
        <b data-gt3d-item="${escapeHtml(id)}" ${hint(this.label(id))}>${this.icon(id)}${escapeHtml(this.label(id))}</b>
        <button data-bookmark-item="${escapeHtml(id)}" ${hint(saved ? "取消物品收藏" : "收藏物品")} aria-pressed="${saved}">${saved ? "★" : "☆"}</button>
        <span class="ca-stock" ${hint(`持有 ${this.owned(id)}${this.unit(id)}`)}>${glyph("stock")}${formatCount(this.owned(id))}${this.unit(id)}</span></div>
      <div class="ca-row ca-pages"><button data-mode="makes" aria-pressed="${!uses}">配方</button><button data-mode="uses" aria-pressed="${uses}">用途</button>
        <button data-starmap aria-haspopup="dialog" ${hint("展开合成星图")}>✧ 星图</button>
        <span>${rows.length} 条</span>${pages > 1 ? this.pager("recipes", page, pages) : ""}</div>
      ${this.host.demand().pinned ? '<div class="ca-atlas-lock" role="status">' + (this.host.demand().stale ? STALE : "固定时的计划需求 · 解锁后可编辑和收藏") + "</div>" : ""}
      ${cards || `<div class="ca-empty">${uses ? "暂无用途" : "暂无配方"}<br><button data-raw>＋ 加入清单</button></div>`}`);
      const previous = this.actions;
      this.actions = /* @__PURE__ */ new Map();
      this.detail.querySelectorAll("article").forEach((slot, i) => {
        const r = shown[i];
        const card = { saved: this.saved.has(r.id), open: this.expanded.has(r.id), uses };
        const old = previous.get(r.id);
        const action = old && old.item === id && old.card?.uses === uses ? old : new RecipeAction(this.bridge, this.host, id, r, card, transfer?.recipe.id === r.id ? transfer.draft : void 0);
        Object.assign(action.card, card);
        this.actions.set(r.id, action);
        if (slot.firstChild !== action.el) slot.replaceChildren(action.el);
        action.update();
      });
    }
    unit(id) {
      return this.bridge.ITEMS[id]?.fluid ? " mB" : "";
    }
    click(e) {
      const button = e.target.closest("button");
      if (!button) return;
      const d = button.dataset;
      if (button.disabled) return;
      if ("starmap" in d) {
        if (this.host.starsOpen()) return;
        window.clearTimeout(this.timer);
        this.timer = 0;
        this.group.close();
        this.host.openStars(this.selected.id, button);
      } else if (d.pane) this.setPane(d.pane === "detail" ? "detail" : "index");
      else if (d.filter) {
        this.filter = d.filter;
        this.search();
      } else if ("reset" in d) {
        this.filter = "all";
        this.group.reset();
        this.query.value = "";
        this.sync.fromCraft(false);
        this.search();
      } else if (d.items) {
        const { start } = itemPage(this.results.length, this.capacity, this.anchor);
        const next = start + Number(d.items) * this.capacity;
        if (!this.results[next]) return;
        this.anchor = next;
        this.showList();
      } else if (d.gt3dItem) this.lookup(d.gt3dItem, false);
      else if (d.mode === "makes" || d.mode === "uses") {
        switchCatalogMode(this.bridge, d.mode);
        this.refresh(true, true);
      } else if ("back" in d || "forward" in d) {
        navigateCatalog(this.bridge, "back" in d ? "back" : "forward");
        this.refresh(true, true);
      } else if (d.recipes) {
        this.recipePage += Number(d.recipes);
        this.showRecipes();
        this.detail.scrollTop = 0;
      } else if ("raw" in d) this.host.add(this.selected.id, 1);
      else if (!d.bookmarkItem && !d.bookmarkRecipe) {
        const rid = button.closest("[data-rid]")?.dataset.rid;
        const r = rid && this.bridge.RECIPE_BY_ID?.[rid];
        if (!r) return;
        const n = this.actions.get(r.id)?.count ?? 1;
        if ("facts" in d) {
          if (this.expanded.has(r.id)) this.expanded.delete(r.id);
          else this.expanded.add(r.id);
          this.showRecipes();
          this.actions.get(r.id)?.el.querySelector("[data-facts]")?.focus({ preventScroll: true });
        } else if ("plan" in d) {
          const id = this.selected.mode === "uses" ? r.out : this.selected.id;
          this.host.add(id, n * (recipeOutputsMap(r)[id] || r.n || 1), r.id);
        }
      }
    }
  }
  const SIZE_KEY = "gtidle.craft.atlasSize.v1";
  const STORAGE_KEY = "gtidle3d.checklists.v1";
  const UNPIN = "请先解除固定再编辑清单";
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
  class CraftingChecklistUI {
    constructor(bridge, visiting) {
      this.bridge = bridge;
      this.visiting = visiting;
      this.gameState = bridge.Game.state;
      ensureBookmarks(bridge.Game.state);
      this.store = this.loadStore();
      this.rootEl = document.createElement("section");
      this.rootEl.className = "gt3d-chk";
      this.rootEl.id = "gt3d-checklist";
      this.rootEl.innerHTML = this.buildShellHtml();
      document.body.appendChild(this.rootEl);
      registerPanel("craft", this.rootEl, () => this.toggle(), () => this.suspend());
      this.bodyEl = this.rootEl.querySelector("#gt3d-chk-body");
      this.controls = new PlanControls(this.rootEl, (id) => {
        this.store.activeId = id;
        this.saveStore();
        this.refresh(true);
      }, (action, name) => this.applyPlanAction(action, name));
      this.pinBtnEl = this.rootEl.querySelector("#gt3d-chk-pin");
      this.miniBtnEl = this.rootEl.querySelector("#gt3d-chk-mini");
      this.addSearchEl = this.rootEl.querySelector("#gt3d-chk-search");
      this.addQtyEl = this.rootEl.querySelector("#gt3d-chk-qty");
      this.addDropEl = this.rootEl.querySelector("#gt3d-chk-drop");
      this.pickerOverlayEl = this.rootEl.querySelector("#gt3d-chk-picker");
      this.atlas = new CraftAtlas(this.rootEl.querySelector(".gt3d-atlas"), bridge, {
        starsOpen: () => !!this.stars,
        openStars: (id, trigger) => this.openStars(id, trigger),
        ...this.actionHost,
        add: (id, n, recipe) => this.addTarget(id, n, recipe)
      });
      try {
        const size2 = JSON.parse(localStorage.getItem(SIZE_KEY) || "null");
        if (size2 && Number.isFinite(size2.width) && Number.isFinite(size2.height) && size2.width > 0 && size2.height > 0) {
          this.setSize(size2.width, size2.height);
        }
      } catch {
      }
      this.bindEvents();
      this.syncPlanSelector();
      this.install2DRecipeButtons();
      this.install2DMachineDialogEnhancer();
    }
    store;
    stars;
    atlas;
    view = "atlas";
    feedbackTimer = 0;
    rootEl;
    bodyEl;
    controls;
    pinBtnEl;
    pins = /* @__PURE__ */ new Map();
    gameState;
    renderedRoute = "";
    demand;
    rowAction;
    live = /* @__PURE__ */ new Map();
    watch = { total: /* @__PURE__ */ new Map(), accessible: /* @__PURE__ */ new Map() };
    stockChanged() {
      if (this.pin) return false;
      const dim = this.currentDim(), reader = this.bridge.Game.craftQuantityReader?.(dim);
      for (const [key2, value] of this.watch.accessible)
        if (!Object.is(reader?.owned(key2) ?? this.bridge.Game.count?.(key2, dim), value)) return true;
      for (const [key2, value] of this.watch.total)
        if (readLiveStock(this.bridge, dim, key2, reader) !== value) return true;
      return false;
    }
    actionHost = {
      locate: (id) => {
        void fromPanel(this.bridge, "craft", id, () => this.suspend(), () => this.toggle(true));
      },
      dim: () => this.currentDim(),
      visiting: () => this.visiting(),
      demand: (fresh) => fresh ? this.readDemand() : this.demand,
      refresh: () => this.refresh(false)
    };
    readDemand(reuse = false) {
      const plan = this.activePlan, pin = this.pin;
      if (pin) {
        pin.stale ||= routeChanged(this.bridge, plan, pin);
        return this.demand = pin;
      }
      const route = planRoute(this.bridge, plan);
      if (reuse && this.demand && !this.demand.pinned && this.demand.route === route && this.demand.solved.dim === this.currentDim() && !this.stockChanged()) return this.demand;
      let ledger = this.live.get(plan.id);
      if (ledger?.route !== route) {
        ledger = { route, receipts: /* @__PURE__ */ new Map() };
        this.live.set(plan.id, ledger);
      }
      return this.demand = {
        plan,
        route,
        saved: getBookmarkedRecipeIds(this.bridge),
        pinned: false,
        stale: false,
        solved: solveCraftingChecklist(this.bridge, plan, this.currentDim(), this.watch),
        receipts: ledger.receipts
      };
    }
    miniBtnEl;
    addSearchEl;
    addQtyEl;
    addDropEl;
    pickerOverlayEl;
    size = { width: 960, height: 670 };
    refreshTimer = 0;
    injectObserver = null;
    lastRenderSig = "";
    lastSolved = null;
    expandedStepFeeds = /* @__PURE__ */ new Set();
    sections = /* @__PURE__ */ new Map();
    showStock = false;
    showOkMats = false;
    open = false;
    mini = false;
    buildShellHtml() {
      return `
      <div class="gt3d-chk-head" id="gt3d-chk-head">
        <strong>合成中心</strong>
        <button type="button" class="gt3d-btn" data-view="atlas">配方</button>
        <button type="button" class="gt3d-btn" data-view="plan">清单 <span id="gt3d-target-count"></span></button>
        <span class="gt3d-feedback" role="status"></span>
        <button type="button" class="gt3d-btn" id="gt3d-chk-mini" ${hint("切换迷你模式")}>迷你</button>
        <button type="button" class="gt3d-btn" id="gt3d-chk-close" ${hint("关闭合成中心")}>×</button>
      </div>
      <div class="gt3d-atlas"></div>
      <button class="ca-resize" type="button" ${hint("拖动或按方向键调整大小", "调整窗口大小，方向键缩放")}></button>
      ${planControlsHtml}
      <div class="gt3d-chk-add" id="gt3d-chk-add">
        <div class="gt3d-chk-search-box">
          <input type="search" class="gt3d-search" id="gt3d-chk-search" placeholder="＋ 搜索目标" aria-label="搜索目标物品、机器名或拼音" autocomplete="off" />
          <div class="gt3d-chk-drop" id="gt3d-chk-drop"></div>
        </div>
        <input type="number" class="gt3d-num-input" id="gt3d-chk-qty" min="1" max="99999" value="1" ${hint("目标数量")} />
      </div>
      <strong class="ca-lack ca-pin-warning" role="alert" hidden>${STALE}</strong>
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
              p.deductStock = true;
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
      return this.bridge.ui?.dim || "overworld";
    }
    get pin() {
      return this.pins.get(this.activePlan.id);
    }
    resetOnImport() {
      if (this.gameState === this.bridge.Game.state) return false;
      this.gameState = this.bridge.Game.state;
      this.pins.clear();
      this.live.clear();
      this.rowAction = void 0;
      this.atlas.resetActions();
      this.lastSolved = null;
      this.lastRenderSig = "";
      this.closePicker();
      return true;
    }
    togglePin() {
      if (this.resetOnImport()) {
        this.refresh(true);
        return;
      }
      const plan = this.activePlan;
      if (this.pin) this.pins.delete(plan.id);
      else {
        const solved = this.lastSolved;
        if (!solved?.targets.length || solved.dim !== this.currentDim() || this.renderedRoute !== planRoute(this.bridge, plan)) {
          this.refresh(true);
          this.feedback(solved?.targets.length ? "清单已更新，请核对后再固定" : "先添加目标再固定", false);
          return;
        }
        this.live.delete(plan.id);
        this.pins.set(plan.id, pinChecklist(this.bridge, solved, this.renderedRoute, plan));
      }
      this.closePicker();
      this.addDropEl.classList.remove("open");
      this.rootEl.querySelector(".gt3d-feedback").textContent = "";
      this.refresh(true);
    }
    blockEdit() {
      if (this.resetOnImport() && this.open) this.refresh(true);
      if (!this.pin) return false;
      if (!this.open || this.view !== "plan" || this.mini) {
        this.setView("plan", false);
        this.toggle(true);
      }
      this.feedback(this.pin.stale ? STALE : UNPIN, false);
      this.pinBtnEl.focus();
      return true;
    }
    itemLabel(id) {
      return this.bridge.ITEMS[id]?.name || id;
    }
    itemIcon(id) {
      return craftIcon(this.bridge.itemImage?.(id));
    }
    lookup(itemId, uses) {
      if (this.rowAction?.item === itemId && !this.rowAction.expired && !uses) this.atlas.transfer(this.rowAction);
      this.setView("atlas");
      this.refresh(true);
      this.atlas.lookup(itemId, uses);
    }
    setView(view2, mini = this.mini) {
      this.stars?.close();
      this.controls.close();
      if (this.view !== view2) {
        this.rowAction = void 0;
        if (view2 === "plan") this.atlas.resetActions();
      }
      this.view = view2;
      this.mini = mini;
      this.rootEl.classList.toggle("mini", mini);
      this.miniBtnEl.textContent = mini ? "展开" : "迷你";
      this.rootEl.dataset.view = view2;
      this.rootEl.querySelectorAll("button[data-view]").forEach((b) => {
        b.classList.toggle("active", b.dataset.view === view2);
        b.setAttribute("aria-pressed", String(b.dataset.view === view2));
      });
      this.closePicker();
      this.addDropEl.classList.remove("open");
      this.clampPosition();
    }
    clampPosition() {
      const el = this.rootEl;
      if (!this.open || !el.style.left || matchMedia("(max-width: 820px)").matches) return;
      this.position(el.offsetLeft, el.offsetTop);
    }
    position(x, y) {
      const el = this.rootEl;
      el.style.right = "auto";
      el.style.left = `${Math.max(6, Math.min(x, innerWidth - el.offsetWidth - 6))}px`;
      el.style.top = `${Math.max(6, Math.min(y, innerHeight - el.offsetHeight - 6))}px`;
    }
    setSize(width, height) {
      this.size = { width: Math.max(760, Math.round(width)), height: Math.max(420, Math.round(height)) };
      this.rootEl.style.setProperty("--atlas-width", this.size.width + "px");
      this.rootEl.style.setProperty("--atlas-height", this.size.height + "px");
    }
    bindWindowControls(head) {
      const el = this.rootEl;
      const grip = el.querySelector(".ca-resize");
      const save = () => {
        try {
          localStorage.setItem(SIZE_KEY, JSON.stringify(this.size));
        } catch {
        }
      };
      const resize = (width, height, x, y) => {
        this.setSize(Math.min(width, innerWidth - 24), Math.min(height, innerHeight - 24));
        this.position(x, y);
      };
      for (const target of [head, grip]) {
        target.onpointerdown = (e) => {
          if (!e.isPrimary || e.button !== 0 || matchMedia("(max-width: 820px)").matches) return;
          if (target === head && e.target.closest("button,select,input")) return;
          const rect = el.getBoundingClientRect();
          target.setPointerCapture(e.pointerId);
          target.onpointermove = (move) => {
            if (move.pointerId !== e.pointerId) return;
            const dx = move.clientX - e.clientX, dy = move.clientY - e.clientY;
            if (target === grip) resize(rect.width + dx, rect.height + dy, rect.left, rect.top);
            else this.position(rect.left + dx, rect.top + dy);
          };
          target.onlostpointercapture = (lost) => {
            if (lost.pointerId !== e.pointerId) return;
            target.onpointermove = null;
            if (target === grip) save();
          };
          e.preventDefault();
        };
      }
      grip.onkeydown = (e) => {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        if (!dx && !dy) return;
        e.preventDefault();
        e.stopPropagation();
        resize(el.offsetWidth + dx * 20, el.offsetHeight + dy * 20, el.offsetLeft, el.offsetTop);
        save();
      };
      window.addEventListener("resize", () => this.clampPosition());
      new ResizeObserver(() => this.clampPosition()).observe(el);
    }
    feedback(message2, ok) {
      const el = this.rootEl.querySelector(".gt3d-feedback");
      el.textContent = message2;
      el.classList.toggle("ca-lack", !ok);
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = window.setTimeout(() => {
        el.textContent = "";
      }, 3500);
      this.bridge.notify?.(message2);
    }
    escape() {
      if (this.controls.closeMenu(true)) return;
      if (this.atlas.group.close(true)) return;
      if (this.pickerOverlayEl.classList.contains("open")) this.closePicker();
      else if (this.addDropEl.classList.contains("open")) this.addDropEl.classList.remove("open");
      else if (this.rowAction) this.toggleAction(this.rowAction.recipe.id);
      else this.toggle(false);
    }
    paused;
    suspend() {
      if (!this.open) return;
      this.paused = { focus: document.activeElement, state: this.bridge.Game.state };
      this.open = false;
      this.rootEl.dataset.paused = "true";
      this.stars?.pause();
      this.rootEl.classList.remove("open");
    }
    toggle(force) {
      if (force ?? !this.open) {
        if (unavailable(this.bridge.Game) || occupied() || !yieldOthers("craft")) return;
        if (this.paused) {
          const { focus, state } = this.paused;
          this.paused = void 0;
          delete this.rootEl.dataset.paused;
          this.open = true;
          this.rootEl.classList.add("open");
          if (state !== this.bridge.Game.state) this.stars?.close();
          else this.stars?.resume();
          this.refresh(false);
          if (focus?.isConnected) focus.focus({ preventScroll: true });
          return;
        }
      }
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
        this.rowAction = void 0;
        this.atlas.resetActions();
        this.stars?.close();
        this.controls.close();
        this.atlas.group.close();
        this.closePicker();
        this.addDropEl.classList.remove("open");
        if (this.refreshTimer) {
          clearInterval(this.refreshTimer);
          this.refreshTimer = 0;
        }
      }
    }
    /** 添加目标到当前计划（可由搜索框、2D 配方卡「+清单」按钮调用） */
    addTarget(itemId, qty = 1, recipeId) {
      if (this.blockEdit()) return;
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
      this.feedback(`＋ ${this.itemLabel(normId)} × ${count}`, true);
    }
    bindEvents() {
      const head = this.rootEl.querySelector("#gt3d-chk-head");
      this.bindWindowControls(head);
      this.rootEl.querySelector("#gt3d-chk-close").addEventListener("click", () => this.toggle(false));
      head.querySelectorAll("button[data-view]").forEach((button) => {
        button.onclick = () => {
          this.setView(button.dataset.view === "plan" ? "plan" : "atlas");
          this.refresh(true);
        };
      });
      this.miniBtnEl.onclick = () => {
        this.setView(this.view, !this.mini);
        this.refresh(true);
      };
      this.pinBtnEl.onclick = () => this.togglePin();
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
      window.addEventListener("storage", (e) => {
        if (e.key !== STORAGE_KEY || e.storageArea !== localStorage) return;
        const next = this.loadStore();
        for (const id of this.live.keys()) if (!next.plans.some((p) => p.id === id)) this.live.delete(id);
        for (const id of this.pins.keys()) if (!next.plans.some((p) => p.id === id)) this.pins.delete(id);
        if (next.plans.some((p) => p.id === this.activePlan.id)) next.activeId = this.activePlan.id;
        this.store = next;
        this.controls.close();
        this.closePicker();
        if (this.open) this.refresh(true);
      });
      document.addEventListener("pointerdown", (e) => {
        if (!e.target?.closest("#gt3d-chk-add")) {
          this.addDropEl.classList.remove("open");
        }
      });
      window.addEventListener("click", (e) => {
        if (!this.open || !this.pin || !(e.target instanceof Element)) return;
        const btn = e.target.closest("[data-bookmark-item],[data-bookmark-recipe]");
        if (!btn?.closest("#gt3d-checklist,#craft-stars")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        setHint(btn, UNPIN);
        const alert = document.querySelector("#craft-stars .cs-lock");
        if (alert) {
          alert.classList.add("notice");
          alert.textContent = this.pin.stale ? STALE : UNPIN;
        } else this.feedback(this.pin.stale ? STALE : UNPIN, false);
      }, true);
      window.addEventListener("click", (e) => {
        if (this.open && e.target instanceof Element && e.target.closest("[data-bookmark-item],[data-bookmark-recipe]")) {
          this.refresh(true);
        }
      });
      this.bodyEl.addEventListener("click", (e) => this.handleBodyClick(e));
      this.bodyEl.addEventListener("change", (e) => this.handleBodyChange(e));
      this.pickerOverlayEl.addEventListener("click", (e) => this.handlePickerClick(e));
    }
    syncPlanSelector() {
      this.controls.sync(this.store.plans, this.activePlan);
    }
    applyPlanAction(action, name) {
      if (action === "clear" && this.blockEdit()) return;
      const current = this.activePlan;
      const plans = this.store.plans;
      if (action === "new") {
        const plan = makeDefaultPlan(name);
        plans.push(plan);
        this.store.activeId = plan.id;
      } else if (action === "rename") {
        current.name = name;
      } else if (action === "clear") {
        current.targets = [];
        current.recipeOverrides = {};
        current.stopItems = [];
        current.checkedSteps = [];
      } else {
        const index = plans.indexOf(current);
        this.pins.delete(current.id);
        this.live.delete(current.id);
        plans.splice(index, 1);
        this.store.activeId = plans[Math.max(0, index - 1)].id;
      }
      this.saveStore();
      this.refresh(true);
      if (action === "clear") this.bridge.notify?.("已清空当前合成清单");
      if (action === "delete") this.bridge.notify?.("已删除该合成计划");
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
        return `<button type="button" class="gt3d-chk-drop-row" data-add-item="${escapeHtml(id)}" ${hint(`添加目标 · ${this.itemLabel(id)}`)} data-gt3d-item="${escapeHtml(id)}" data-recipe-item="${escapeHtml(id)}">
            ${this.itemIcon(id)}
            <span class="nm">${escapeHtml(this.itemLabel(id))}</span>
            <span class="sub">${cands ? `${cands} 配方` : "原料"}</span>
          </button>`;
      }).join("") : '<div class="gt3d-hint" style="margin:6px">无匹配物品</div>';
      this.addDropEl.querySelectorAll("[data-add-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qty = Math.max(1, Math.floor(Number(this.addQtyEl.value) || 1));
          this.addTarget(btn.dataset.addItem, qty);
          if (!this.pin) this.addSearchEl.value = "";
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
          setHint(btn, "按此配方加入合成清单");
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
          const parts = [];
          if (raw.label?.trim()) parts.push(`名称: ${raw.label.trim()}`);
          if (raw.config?.circuit !== void 0 && raw.config?.circuit !== null) parts.push(`电路 ${raw.config.circuit}`);
          if (fluids.length) {
            parts.push("流体: " + fluids.slice(0, 3).map((f) => `${this.itemLabel(f.fluidId)} ${formatCount(Math.round(f.n))} mB`).join(" · "));
          } else {
            parts.push("无流体");
          }
          const info = document.createElement("small");
          info.className = "gt3d-mach-fluids";
          info.textContent = parts.join(" · ");
          const span = btn.querySelector("span");
          (span || btn).appendChild(info);
        });
      };
      const dlg = document.getElementById("dialog") || document.body;
      const obs = new MutationObserver(() => decorateDialog());
      obs.observe(dlg, { childList: true, subtree: true });
    }
    openStars(id, trigger) {
      id = this.bridge.Catalog?.itemId?.(id) || id;
      if (this.stars || !this.bridge.ITEMS[id]) return;
      const body = this.bodyEl;
      const top = body.scrollTop;
      const rowKey = (b) => b.dataset.sky + ":" + (b.dataset.rid || b.dataset.item);
      const buttons = () => [...body.querySelectorAll("[data-sky]")];
      const rows = buttons();
      const start = rows.indexOf(trigger);
      const anchors = rows.map((b, i) => ({ key: rowKey(b), y: b.getBoundingClientRect().top, distance: Math.abs(start - i) })).sort((a, b) => a.distance - b.distance);
      const solve = () => this.readDemand().solved;
      const planId = this.activePlan.id;
      const snapshot = JSON.stringify(this.activePlan);
      const initial = this.readDemand();
      const entry = initial.solved.targets.length ? initial.solved : void 0;
      const produced = /* @__PURE__ */ new Set();
      this.stars = openStarMap(this.bridge, id, trigger, {
        ...this.actionHost,
        plan: () => initial.pinned ? initial.plan : this.activePlan,
        bound: () => this.activePlan.id === planId && (initial.pinned ? this.pin === initial : !this.pin),
        checked: (rid) => this.activePlan.checkedSteps.includes(rid),
        transfer: (action) => this.atlas.transfer(action),
        solve,
        produced,
        entry,
        pin: this.pin,
        stockChanged: () => this.stockChanged()
      }, (lookup, locate2, uses) => {
        this.stars = void 0;
        if (!this.open) return;
        if (lookup) {
          this.lookup(lookup, !!uses);
          this.rootEl.querySelector("[data-starmap]")?.focus({ preventScroll: true });
          return;
        }
        if (locate2) {
          if (this.view !== "plan") this.setView("plan");
          if (locate2.kind === "step" && locate2.recipe) this.expandedStepFeeds.add(locate2.recipe);
          if (locate2.kind === "material") {
            this.sections.set(this.mini + "materials", true);
            this.showStock = this.showOkMats = true;
          }
          if (locate2.kind === "target") this.sections.set(this.mini + "targets", true);
        }
        this.refresh(true);
        if (this.view !== "plan") {
          this.rootEl.querySelector("[data-starmap]")?.focus({ preventScroll: true });
          return;
        }
        let focus;
        if (locate2) {
          focus = buttons().find((b) => b.dataset.sky === locate2.kind && (locate2.kind === "step" ? b.dataset.rid === locate2.recipe : b.dataset.item === locate2.id));
          if (!focus && locate2.kind === "material") focus = body.querySelector("[data-section=materials]") ?? void 0;
          focus?.scrollIntoView({ block: "nearest" });
        } else if (planId === this.activePlan.id) {
          body.scrollTop = top;
          const byKey = new Map(buttons().map((b) => [rowKey(b), b]));
          for (const a of anchors) {
            focus = byKey.get(a.key);
            if (focus) {
              body.scrollTop += focus.getBoundingClientRect().top - a.y;
              break;
            }
          }
        }
        if (!this.pin && !locate2 && entry && this.lastSolved && produced.size && snapshot === JSON.stringify(this.activePlan)) {
          const now = this.lastSolved;
          const change = now.targets.find((t) => produced.has(t.itemId) && t.done && entry.targets.some((x) => x.itemId === t.itemId && !x.done)) || newOpportunities(entry, now, produced)[0];
          const mark = change && buttons().find((b) => b.dataset.sky === "target" && b.dataset.item === change.itemId);
          if (mark) {
            mark.classList.add("ca-echo");
            mark.addEventListener("animationend", () => mark.classList.remove("ca-echo"), { once: true });
            mark.addEventListener("pointerdown", () => mark.classList.remove("ca-echo"), { once: true });
          }
        }
        (focus || this.rootEl.querySelector("button[data-view=plan]"))?.focus({ preventScroll: true });
      });
    }
    refresh(force) {
      if (this.paused) return;
      if (this.resetOnImport()) force = true;
      if (this.stars) {
        if (this.pin) this.readDemand();
        this.stars.tick(force);
        return;
      }
      const previous = this.demand;
      const demand = this.readDemand(!force && this.view === "atlas");
      if (previous && (previous.plan.id !== demand.plan.id || previous.pinned !== demand.pinned)) {
        this.rowAction = void 0;
        this.atlas.resetActions();
      }
      const plan = this.activePlan;
      const pin = this.pin;
      this.rootEl.querySelector("#gt3d-target-count").textContent = String(pin?.solved.targets.length ?? plan.targets.length);
      if (this.view === "atlas") {
        this.atlas.refresh(force);
        return;
      }
      const dim = this.currentDim();
      const { solved, route } = demand;
      this.rowAction?.update();
      const sig = JSON.stringify([[...demand.receipts], this.mini, dim, route, plan.checkedSteps, pin ? [pin.stale] : [
        solved.targets,
        solved.materials,
        solved.byproducts,
        solved.steps.map((s) => [s.recipeId, s.batches, s.status, s.craftableBatches, s.ownedOutput, s.deployedMachineIds, s.inputs])
      ]]);
      if (!force && (sig === this.lastRenderSig || this.bodyEl.matches(":active") || !pin && this.bodyEl.querySelector("input[type=number]:focus"))) {
        if (pin && !pin.stale) this.updateLocalStock(dim);
        return;
      }
      this.lastRenderSig = sig;
      if (!pin) this.lastSolved = solved;
      this.renderedRoute = route;
      const then = pin ? "当时" : "";
      this.rootEl.querySelector(".ca-pin-warning").hidden = !pin?.stale;
      if (force) this.syncPlanSelector();
      const button = this.pinBtnEl;
      button.innerHTML = glyph(pin ? "lock" : "unlock");
      button.classList.toggle("active", !!pin);
      button.setAttribute("aria-pressed", String(!!pin));
      button.setAttribute("aria-disabled", String(!pin && !solved.targets.length));
      setHint(button, pin ? `已固定 · 来源：${pin.source} · 再点解除` : solved.targets.length ? "固定此刻的清单需求" : "先添加目标再固定");
      if (!solved.targets.length) {
        this.bodyEl.innerHTML = `<div class="gt3d-chk-empty">
        <p>还没有合成目标</p>
        <button class="gt3d-btn active" data-browse>从配方选择目标 →</button>
        <p class="gt3d-hint">优先使用收藏配方 · ${getBookmarkedRecipeIds(this.bridge).length} 条</p>
      </div>`;
        return;
      }
      const { targets, materials, steps, byproducts, counts } = solved;
      const finished = targets.filter((t) => t.done).length;
      const missing = materials.filter((m) => m.missing > 0);
      const stocked = materials.length - missing.length;
      const visible = this.showOkMats || !missing.length ? materials : missing;
      const targetOpen = this.isExpanded("targets");
      const matOpen = this.isExpanded("materials");
      const section = (key2, label, preview2 = "") => {
        const open = this.isExpanded(key2);
        return `<button class="ca-section" data-section="${key2}" aria-expanded="${open}">${label}${open ? "" : preview2}${glyph("down")}</button>`;
      };
      const preview = (rows) => `<span class="ca-preview">${rows.slice(0, 4).map((t) => `<span ${hint(this.itemLabel(t.itemId))}>${this.itemIcon(t.itemId)}</span>`).join("")}${rows.length > 4 ? "+" + (rows.length - 4) : ""}</span>`;
      const shortage = `<span class="ca-preview">${missing.slice(0, 3).map((m) => `<span ${hint(this.itemLabel(m.itemId))}>${this.itemIcon(m.itemId)}${formatCount(m.missing)}</span>`).join("")}</span>`;
      const focused = this.bodyEl.querySelector(":focus");
      const step = focused?.closest("[data-step-rid]")?.dataset.stepRid;
      const scope = step ? `[data-step-rid="${CSS.escape(step)}"]` : [".gt3d-chk-mat", ".gt3d-chk-target", ".gt3d-chk-byp"].find((s) => focused?.closest(s)) ?? "";
      const restore = focused?.getAttributeNames().filter((a) => a.startsWith("data-") && !["data-craft-tip"].includes(a)).map((a) => `[${a}="${CSS.escape(focused.getAttribute(a))}"]`).join("");
      this.bodyEl.innerHTML = `
      <section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h ${this.mini ? "gt3d-chk-mini-bar" : ""}">
          ${section("targets", `${then}目标 ${finished}/${targets.length}`, preview(targets))}
          <progress aria-label="${then}目标进度" max="${targets.length}" value="${finished}"></progress>
        </div>
        ${targetOpen ? `<div class="gt3d-chk-targets">${targets.map((t) => {
        const id = escapeHtml(t.itemId), name = this.itemLabel(t.itemId);
        const unit = this.bridge.ITEMS[t.itemId]?.fluid ? " mB" : "";
        return `<div class="gt3d-chk-target" data-gt3d-item="${id}" data-recipe-item="${id}">
            <button class="ca-link" data-lookup="${id}" ${hint(name + " · 查配方")}>${this.itemIcon(t.itemId)}<b>${escapeHtml(name)}</b></button>
            <button data-sky="target" data-item="${id}" aria-haspopup="dialog" ${hint("打开" + name + "的合成星图")}>✧</button>
            <span class="ca-owned" ${hint(`${then}持有 ${t.owned}${unit}` + (pin ? ` · 当时还需 ${t.remaining}${unit}` : ""))}>${t.done ? glyph("done") : glyph("stock")}${formatCount(t.owned)}${unit} /</span>
            <input type="number" class="gt3d-num-input" data-tqty="${id}" min="1" max="999999" value="${t.targetQty}" ${pin ? "readonly" : ""} ${hint(name + " · 目标数量" + unit + (pin ? " · " + UNPIN : ""))}>
            ${t.recipeId ? `<button data-pick-rec="${id}" ${hint(name + " · 换配方")}>${glyph("swap")}</button>` : ""}
            <button data-trem="${id}" ${hint("移除目标 · " + name)}>${glyph("remove")}</button>
          </div>`;
      }).join("")}</div>` : ""}
      </section>
      ${materials.length ? `<section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          ${section("materials", `原料 <span class="ca-badge ${missing.length ? "ca-lack" : ""}">${then}${missing.length ? "缺 " + missing.length : "齐备"}</span>`, missing.length ? shortage : preview(visible))}
          ${matOpen ? `<button class="ca-stock-toggle" data-stock aria-pressed="${this.showStock}" ${hint("原料库存与需求明细")}>${glyph("stock")}明细</button>` : ""}
          ${matOpen && missing.length && stocked ? `<button data-toggle-ok-mats="1" aria-expanded="${this.showOkMats}">${then}已齐 ${stocked} ${glyph("down")}</button>` : ""}
        </div>
        ${matOpen ? `<div class="gt3d-chk-mat-grid">${visible.map((m) => this.renderMaterialChip(m)).join("")}</div>` : ""}
      </section>` : ""}
      <section class="gt3d-chk-sec">
        <div class="gt3d-chk-sec-h">
          <span>工序　${pin ? "已标记 " + steps.filter((s) => plan.checkedSteps.includes(s.recipeId)).length : counts.doneSteps}/${steps.length}</span>
          ${!pin && counts.readyManualSteps ? `<button class="primary" data-craft-all-ready="1" ${hint("连续合成就绪的手工工序")}>合成就绪 · ${counts.readyManualSteps}</button>` : ""}
        </div>
        <div class="gt3d-chk-steps">${steps.map((s) => this.renderStepRow(s)).join("") || `<div class="gt3d-hint">${finished === targets.length ? then + "目标达成" : "直接备料"}</div>`}</div>
      </section>
      ${byproducts.length ? `<section class="gt3d-chk-sec">
        ${section("byproducts", "副产物 " + byproducts.length, preview(byproducts))}
        ${this.isExpanded("byproducts") ? `<div class="gt3d-chk-byp">${byproducts.map((b) => `<button data-lookup="${escapeHtml(b.itemId)}" data-gt3d-item="${escapeHtml(b.itemId)}" ${hint(this.itemLabel(b.itemId) + " × " + b.qty)}>${this.itemIcon(b.itemId)}${escapeHtml(this.itemLabel(b.itemId))} ×${formatCount(b.qty)}${b.isFluid ? " mB" : ""}</button>`).join("")}</div>` : ""}
      </section>` : ""}`;
      if (pin && !pin.stale) this.updateLocalStock(dim);
      if (this.rowAction && pin?.stale) this.rowAction = void 0;
      if (this.rowAction) {
        const slot = this.bodyEl.querySelector('[data-step-rid="' + CSS.escape(this.rowAction.recipe.id) + '"]') ?? this.bodyEl.querySelector(".gt3d-chk-steps");
        slot.append(this.rowAction.el);
      }
      if (restore) (this.bodyEl.querySelector(scope + " " + restore) ?? (step ? this.bodyEl.querySelector(scope + " [data-toggle-feed]") : null))?.focus({ preventScroll: true });
    }
    // Only open feeds read accessible stock. Changes to these numbers need no row replacement.
    updateLocalStock(dim) {
      const game = this.bridge.Game;
      if (!game.count || !this.expandedStepFeeds.size) return;
      for (const line of this.bodyEl.querySelectorAll(".ca-pin-stock")) {
        const inputs = line.closest(".gt3d-chk-feed").querySelectorAll("[data-find-item]");
        const stock = [...inputs].map((input) => {
          const id = input.dataset.findItem;
          return this.itemLabel(id) + " " + formatCount(game.count(id, dim)) + (this.bridge.ITEMS[id]?.fluid ? " mB" : "");
        });
        const text = stock.length ? "本地现有 · " + stock.join("、") : "本地";
        if (line.textContent !== text) line.textContent = text;
      }
    }
    // 迷你默认只预览图标。两种布局分别记忆用户展开的区域。
    isExpanded(key2) {
      return this.sections.get(this.mini + key2) ?? (!this.mini && key2 !== "byproducts");
    }
    renderMaterialChip(m) {
      const unit = m.isTool ? " 耐久" : m.isFluid ? " mB" : "";
      const id = escapeHtml(m.itemId);
      const label = m.isTool && m.toolKind ? this.bridge.Catalog?.toolLabel?.(m.toolKind) || this.itemLabel(m.itemId) : this.itemLabel(m.itemId);
      const locations = m.stockNodeIds.length;
      const then = this.pin ? "当时" : "";
      const info = `${label} · ${then}持有 ${m.owned}/需求 ${m.needed}${unit} · 机器缓存 ${m.machineOwned}${unit} · ${locations} 处库存`;
      return `<div class="gt3d-chk-mat" data-gt3d-item="${id}" data-recipe-item="${id}">
      <button class="ca-link" data-lookup="${id}" ${hint(`${label} · ${then}持有 ${m.owned}/需求 ${m.needed}${unit}`, info + " · 查配方")}>
        ${this.itemIcon(m.itemId)}<span class="ca-mat-info ${m.missing ? "ca-lack" : ""}">
          <b>${escapeHtml(label)}</b>
          <span>${then}${m.missing ? "缺 " + formatCount(m.missing) : (then ? "已齐 " : "✓ ") + formatCount(m.needed)}${unit}</span>
          ${stockBar(m.owned, m.needed)}
        </span>
      </button>
      ${locations || this.pin ? `<button data-find-item="${id}" ${hint(this.pin ? "查本地库存" : `查库存 · ${locations} 处`)}>${glyph("locate")}</button>` : ""}
      ${!m.isTool && m.expandable ? `<button data-pick-rec="${id}" ${hint(`${m.stopped ? "重展" : "展开"} · ${m.recipeCount} 条配方`)}>${m.stopped ? "重展" : glyph("split")}</button>` : ""}
      ${this.showStock && !m.isTool ? `<button data-sky="material" data-item="${id}" aria-haspopup="dialog">✧ 看来路</button>` : ""}
      ${this.showStock ? `<span class="ca-stock-info">${then}持有 / 需求　${m.owned}/${m.needed}${unit}${m.machineOwned ? ` · 机内 ${m.machineOwned}${unit}` : ""}${locations ? ` · ${locations} 处` : ""}</span>` : ""}
    </div>`;
    }
    renderStepRow(s) {
      const pin = this.pin;
      const then = pin ? "当时" : "";
      const receipt = receiptText(this.demand.receipts.get(s.recipeId));
      const checked = pin ? this.activePlan.checkedSteps.includes(s.recipeId) : s.manualChecked;
      const unit = this.bridge.ITEMS[s.itemId]?.fluid ? " mB" : "";
      const id = escapeHtml(s.itemId), rid = escapeHtml(s.recipeId), name = this.itemLabel(s.itemId);
      const feedOpen = this.expandedStepFeeds.has(s.recipeId);
      const devices = s.deployedMachineIds.length;
      const machine = !pin && s.status === "machine" && s.recipe.machine;
      const machineIcon = machine && this.bridge.ITEMS[machine] ? this.itemIcon(machine) : "";
      const state = pin ? `计划 ${formatCount(s.batches)}批` : { done: "完成", ready: "可做", blocked: "缺料", machine: devices ? "机器" : "无设备" }[s.status];
      const facts = [s.machineLabel, `${s.batches} 批`, ...recipeFacts(s.recipe), `${then}持有 ${s.ownedOutput}${unit}`];
      if (!pin && s.status === "blocked") {
        const reason = this.bridge.Game.craftError?.(s.recipe, 1, this.currentDim());
        if (reason) facts.push(reason);
      }
      if (s.isManual) facts.push(`${then}可做 ${s.craftableBatches}/${s.batches} 批`);
      else if (!pin) facts.push(`${devices} 台设备`);
      const expanded = this.rowAction?.recipe.id === s.recipeId;
      const repeat = receipt ? s.isManual ? "再做前请核对库存" : "再下单前请核对设备" : "";
      return `<div class="gt3d-chk-step st-${pin ? "pinned" : s.status}" data-step-rid="${rid}" data-gt3d-item="${id}" data-recipe-item="${id}">
      <div class="gt3d-chk-step-main">
        <input type="checkbox" data-step-check="${rid}" ${checked ? "checked" : ""} ${pin?.stale ? "disabled" : ""} ${hint((pin ? "手动记号（不代表交付）· " : "标记完成（仅记录进度，不消耗材料）· ") + name)}>
        <button data-toggle-feed="${rid}" aria-expanded="${feedOpen}" ${hint(`${name} · 喂料与详情`, `${name} ×${s.outputQty}${unit} · ${state} · 喂料与详情 · ${facts.join(" · ")}`)}>
          ${this.itemIcon(s.itemId)}<b>${escapeHtml(name)}</b><strong>×${formatCount(s.outputQty)}${unit}</strong>
          <span class="ca-badge">${machineIcon}${state}</span>${glyph("down")}
        </button>
        ${pin?.stale ? "" : `<button class="primary" ${s.isManual ? "data-craft-step" : "data-order-rec"}="${rid}" aria-expanded="${expanded}">${expanded ? "收起" : s.isManual ? "合成" : "选机"}</button>`}
      </div>
      ${receipt ? `<div class="ca-receipt" role="status">${escapeHtml(receipt)} · ${repeat}</div>` : ""}
      ${feedOpen ? `<div class="gt3d-chk-feed">
        <div class="ca-step-facts">${escapeHtml(facts.join(" · "))}</div>
        ${s.inputs.length ? `<b>${then}喂料</b>` : ""}${s.inputs.map((inp) => {
        const u = inp.isFluid ? " mB" : "";
        return `<button class="${inp.owned < inp.needed ? "ca-lack" : ""}" data-find-item="${escapeHtml(inp.itemId)}" data-gt3d-item="${escapeHtml(inp.itemId)}" ${hint(`查库存 · ${this.itemLabel(inp.itemId)} · ${then}持有 ${inp.owned}/需要 ${inp.needed}${u}`)}>
            ${this.itemIcon(inp.itemId)}${escapeHtml(this.itemLabel(inp.itemId))} ${formatCount(inp.owned)}/${formatCount(inp.needed)}${u}
          </button>`;
      }).join("")}
        ${pin && !pin.stale ? `<div class="ca-pin-live"><span class="ca-pin-stock">本地</span></div>` : ""}
        <div class="ca-step-actions">
          <button data-sky="step" data-item="${id}" data-rid="${rid}" aria-haspopup="dialog">✧ 星图</button>
          ${s.altRecipeCount > 1 ? `<button data-pick-rec="${id}">${glyph("swap")}换配方 ${s.altRecipeCount}</button>` : ""}
          <button data-stop-item="${id}" ${hint("停止拆解上游")}>视为原料</button>
        </div>
      </div>` : ""}
    </div>`;
    }
    handleBodyChange(e) {
      const t = e.target;
      if (!t) return;
      if (this.resetOnImport()) {
        this.refresh(true);
        return;
      }
      if (t.dataset.tqty) {
        if (this.blockEdit()) {
          t.value = t.defaultValue;
          return;
        }
        const itemId = t.dataset.tqty;
        const val = Math.max(1, Math.floor(Number(t.value) || 1));
        const target = this.activePlan.targets.find((x) => x.itemId === itemId);
        if (target) {
          target.qty = val;
          this.saveStore();
          this.refresh(true);
        }
      } else if (t.dataset.stepCheck) {
        if (this.pin && routeChanged(this.bridge, this.activePlan, this.pin)) {
          this.refresh(true);
          return;
        }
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
      if (this.resetOnImport()) {
        this.refresh(true);
        return;
      }
      if (e.target.closest("[data-tqty],[data-trem],[data-pick-rec],[data-stop-item]") && this.blockEdit()) return;
      const sky2 = e.target.closest("[data-sky]");
      if (sky2) {
        const id = sky2.dataset.item;
        this.openStars(id, sky2);
        return;
      }
      if (e.target.closest("[data-stock]")) {
        this.showStock = !this.showStock;
        this.refresh(true);
        return;
      }
      const key2 = e.target.closest("[data-section]")?.dataset.section;
      if (key2) {
        this.sections.set(this.mini + key2, !this.isExpanded(key2));
        this.refresh(true);
        this.bodyEl.querySelector('[data-section="' + key2 + '"]')?.focus({ preventScroll: true });
        return;
      }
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
      const el = e.target?.closest("[data-trem],[data-pick-rec],[data-stop-item],[data-find-item],[data-craft-step],[data-craft-all-ready],[data-order-rec],[data-toggle-feed],[data-toggle-ok-mats]");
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
        this.stopExpansion(id);
        this.saveStore();
        this.refresh(true);
        this.bridge.notify?.(`已将「${this.itemLabel(id)}」设为底层原料（可随时点「重展」恢复）`);
        return;
      }
      if (el.dataset.findItem) {
        const id = el.dataset.findItem;
        const name = this.itemLabel(id);
        this.bridge.ui.inventoryQuery = name;
        this.bridge.render();
        this.bridge.notify?.(`已将库存搜索同步为「${name}」`);
        return;
      }
      if (el.dataset.toggleFeed) {
        const rid2 = el.dataset.toggleFeed;
        if (this.expandedStepFeeds.has(rid2)) this.expandedStepFeeds.delete(rid2);
        else this.expandedStepFeeds.add(rid2);
        this.refresh(true);
        Array.from(this.bodyEl.querySelectorAll("[data-toggle-feed]")).find((button) => button.dataset.toggleFeed === rid2)?.focus({ preventScroll: true });
        return;
      }
      const rid = el.dataset.craftStep || el.dataset.orderRec;
      if (rid) this.toggleAction(rid);
      if (!this.pin && el.dataset.craftAllReady) this.executeAllReadyManualSteps();
    }
    toggleAction(rid) {
      const step = this.demand.solved.steps.find((s) => s.recipeId === rid);
      this.rowAction = this.rowAction?.recipe.id === rid || !step ? void 0 : new RecipeAction(this.bridge, this.actionHost, step.itemId, step.recipe);
      this.refresh(true);
      (this.rowAction?.el.querySelector("[data-batch]") ?? this.bodyEl.querySelector('[data-craft-step="' + CSS.escape(rid) + '"],[data-order-rec="' + CSS.escape(rid) + '"]'))?.focus();
    }
    /** 按自底向上拓扑顺序循环执行所有当前原料已齐的手工步骤（最多 16 轮，防死循环） */
    executeAllReadyManualSteps() {
      if (this.visiting()) return;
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
      }
      this.refresh(true);
      this.feedback(totalOps > 0 ? `✓ 完成 ${totalOps} 步` : "暂无就绪工序", totalOps > 0);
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
        return `<button type="button" class="gt3d-chk-pick-row ${isCur ? "active" : ""}" data-choose-item="${escapeHtml(itemId)}" data-choose-rid="${escapeHtml(r.id)}">
        <div class="meta">
          <b>${escapeHtml(mach)}</b>
          ${isBm ? '<span class="gt3d-recipe-pill">★ 已收藏</span>' : ""}
          ${r.circuit !== void 0 ? `<span class="gt3d-recipe-pill">电路 ${r.circuit}</span>` : ""}
          ${r.eut ? `<span class="gt3d-recipe-pill">${r.eut} EU/t</span>` : ""}
          ${r.seconds ? `<span class="gt3d-recipe-pill">${r.seconds}s</span>` : ""}
        </div>
        <div class="flow">
          ${ins.slice(0, 6).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${escapeHtml(k)}" data-recipe-item="${escapeHtml(k)}" ${hint(this.itemLabel(k) + " · R/U 查配方")}>${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join("")}
          <span class="gt3d-recipe-arrow">→</span>
          ${outs.slice(0, 3).map(([k, v]) => `<span class="p-chip" data-gt3d-item="${escapeHtml(k)}" data-recipe-item="${escapeHtml(k)}" ${hint(this.itemLabel(k) + " · R/U 查配方")}>${this.itemIcon(k)}<span>${formatCount(v)}</span></span>`).join("")}
        </div>
      </button>`;
      };
      this.pickerOverlayEl.innerHTML = `
      <div class="gt3d-chk-pick-box">
        <div class="gt3d-chk-pick-head">
          ${this.itemIcon(itemId)}
          <strong>${escapeHtml(this.itemLabel(itemId))} · 路线 ${candidates.length}</strong>
          <button type="button" class="gt3d-btn" data-pick-close="1" ${hint("关闭选择器")} style="margin-left:auto;padding:2px 7px;font-size:11px">×</button>
        </div>
        <div class="gt3d-chk-pick-list">
          <button type="button" class="gt3d-chk-pick-row ${isStopped ? "active" : ""}" data-choose-item="${escapeHtml(itemId)}" data-choose-stop="1">
            <div class="meta"><b>视为原料</b></div>
            <div class="sub">从库存取用，停止拆解</div>
          </button>
          ${candidates.slice(0, 30).map(rowHtml).join("")}
        </div>
      </div>
    `;
      this.pickerOverlayEl.classList.add("open");
    }
    /** 机器选择器（多台同类机器时，直观展示每台机器内的流体溶液、电路号、命名与运行状态，匹配所需流体的自动置顶标绿） */
    closePicker() {
      this.pickerOverlayEl.classList.remove("open");
    }
    stopExpansion(id) {
      const plan = this.activePlan;
      if (!plan.stopItems.includes(id)) plan.stopItems.push(id);
      delete plan.recipeOverrides[id];
      const target = plan.targets.find((t) => t.itemId === id);
      if (target) delete target.recipeId;
    }
    handlePickerClick(e) {
      if (this.resetOnImport()) {
        this.refresh(true);
        return;
      }
      const t = e.target;
      if (!t) return;
      if (t === this.pickerOverlayEl || t.closest("[data-pick-close]")) {
        this.closePicker();
        return;
      }
      const row = t.closest("[data-choose-item]");
      if (!row || this.blockEdit()) return;
      const itemId = row.dataset.chooseItem;
      const plan = this.activePlan;
      if (row.dataset.chooseStop) {
        this.stopExpansion(itemId);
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
      if (this.gameState !== this.bridge.Game.state) return null;
      return this.pin ? structuredClone(this.pin.solved) : this.lastSolved;
    }
  }
  const margin = 8;
  function tipPosition(x, top, bottom, width, height, viewportWidth, viewportHeight) {
    const clamp2 = (value, limit) => Math.max(margin, Math.min(value, limit - margin));
    const below = bottom + 12;
    return {
      left: clamp2(x, viewportWidth - width),
      top: clamp2(below + height + margin <= viewportHeight ? below : top - height - 12, viewportHeight - height)
    };
  }
  function installCraftTooltip() {
    const tip = document.createElement("div");
    tip.className = "gtidle-craft-tip";
    tip.setAttribute("role", "tooltip");
    let owner;
    let width = 0, height = 0;
    let pressing = false;
    const target = (el) => el instanceof Element ? el.closest("[data-craft-tip]") : null;
    const hide = () => {
      observer.disconnect();
      owner = void 0;
      tip.remove();
    };
    const observer = new MutationObserver(() => {
      if (!owner?.isConnected || !owner.getClientRects().length || getComputedStyle(owner).visibility !== "visible" || owner.dataset.craftTip !== tip.textContent) hide();
    });
    function show(el, pointer) {
      if (owner !== el) {
        hide();
        owner = el;
        tip.textContent = el.dataset.craftTip;
        (el.closest("#craft-stars") ?? document.body).append(tip);
        ({ width, height } = tip.getBoundingClientRect());
        for (let node = el; node; node = node.parentElement) {
          observer.observe(node, { childList: true, attributeFilter: ["class", "hidden", "data-view", "data-active-pane", "data-craft-tip"] });
        }
      }
      const menu = el.closest(".ca-category,.gt3d-plan-bar")?.querySelector(":is([role=listbox],#gt3d-plan-actions):not([hidden])");
      const rect = (menu?.closest(".gt3d-plan-bar") ?? menu ?? el.closest("#craft-stars .cs-note,#craft-stars [data-cs=reset]"))?.getBoundingClientRect() ?? (pointer ? { left: pointer.clientX + 12, top: pointer.clientY, bottom: pointer.clientY } : el.getBoundingClientRect());
      const pos = tipPosition(rect.left, rect.top, menu?.id === "gt3d-plan-actions" ? innerHeight : rect.bottom, width, height, innerWidth, innerHeight);
      tip.style.left = pos.left + "px";
      tip.style.top = pos.top + "px";
    }
    function hover(e) {
      if (e.pointerType === "touch" || e.buttons) return;
      const el = target(e.target);
      if (el) show(el, e);
      else if (owner) hide();
    }
    window.addEventListener("pointerover", hover, true);
    window.addEventListener("pointermove", hover, true);
    window.addEventListener("pointerout", (e) => {
      if (owner && target(e.relatedTarget) !== owner) hide();
    }, true);
    window.addEventListener("pointerdown", () => {
      pressing = true;
      hide();
    }, true);
    window.addEventListener("pointerup", () => {
      pressing = false;
    }, true);
    window.addEventListener("pointercancel", () => {
      pressing = false;
      hide();
    }, true);
    window.addEventListener("focusin", (e) => {
      const el = target(e.target);
      if (!pressing && el && !el.closest("#craft-stars")) show(el);
    }, true);
    window.addEventListener("focusout", (e) => {
      if (owner === e.target) hide();
    }, true);
    window.addEventListener("keydown", (e) => {
      pressing = false;
      if (e.key === "Escape") hide();
    }, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
  }
  const CRAFT_CSS = `
.gtidle-craft-tip {
  position: fixed; z-index: 100030; pointer-events: none; box-sizing: border-box;
  width: max-content; max-width: min(300px, calc(100vw - 16px)); padding: 5px 9px;
  font: 13px/1.45 system-ui, sans-serif; white-space: normal; overflow-wrap: anywhere;
  color: #f1f6fb; background: #19222c; border: 1px solid #63877e; border-radius: 5px;
  box-shadow: 0 3px 10px #0005;
}
html[data-ui-theme="ae"] .gtidle-craft-tip { background: #33394b; border-color: #25a4bc; border-radius: 0; }
html[data-ui-theme="endfield"] .gtidle-craft-tip { background: #161616; border-color: #fffa00; border-radius: 0; }
#app .topbar #gtidle-craft-launch {
  padding: 6px 11px; min-height: 34px; font: 700 14px/1.2 monospace; white-space: nowrap;
}
#app .topbar .gtos-launch { letter-spacing: normal; }
@media (max-width: 760px) {
  #app .topbar #gtidle-craft-launch { padding-inline: 6px; }
}
#gtidle-craft-launch.floating {
  position: fixed; bottom: 78px; right: 18px; z-index: 99990;
  padding: 8px 16px; background: #19222c; color: #83dcc5; border: 1px solid #47766c;
  border-radius: 6px; cursor: pointer;
}
.gt3d-chk .gt3d-btn {
  font: inherit;
  font-size: 12px;
  color: #d6dce6;
  background: #1b212a;
  border: 1px solid #2a3340;
  border-radius: 4px;
  padding: 4px 10px;
  cursor: pointer;
}
.gt3d-chk .gt3d-btn:hover { background: #242d39; border-color: #3f4e60; }
.gt3d-chk .gt3d-btn.active { background: #293848; border-color: #e0a13c; color: #fff; }
.gt3d-chk .gt3d-btn.ov-active { background: #233344; border-color: #4aa8d8; color: #e8f6ff; }
.gt3d-chk .gt3d-btn.danger { border-color: #633131; color: #f2a8a8; }
.gt3d-chk .gt3d-btn.danger:hover { background: #3b1c1c; }
.gt3d-chk .gt3d-hint { font-size: 11px; color: #6c7686; margin: 5px 0 10px; }
.gt3d-chk .gt3d-search {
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
.gt3d-chk .gt3d-search:focus { border-color: #e0a13c; }
.gt3d-chk .gt3d-search::placeholder { color: #677589; }
.gt3d-chk .gt3d-num-input {
  width: 64px;
  background: #0c1015;
  color: #eef3fa;
  border: 1px solid #2b3644;
  border-radius: 4px;
  padding: 2px 6px;
  font: 12px ui-monospace, Consolas, monospace;
}

.gt3d-chk .gt3d-recipe-pill {
  padding: 1px 5px;
  border-radius: 3px;
  background: #1a2430;
  border: 1px solid #304154;
  color: #e6c072;
  font-size: 10.5px;
}
.gt3d-chk .gt3d-recipe-arrow {
  color: #e0a13c;
  font-weight: 700;
  font-size: 14px;
  padding: 0 3px;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn {
  border-radius: 0;
  background: #9fa5bc;
  color: #22293d;
  border-color: #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f;
  text-shadow: 0 1px #ffffff55;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn:hover { background: #b5bbcf; border-color: #467b94; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.active,
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.ov-active {
  background: #bbcbd6;
  border-color: #007d97;
  color: #064d60;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5, inset 0 0 0 2px #25a3bd;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.danger { background: #c29ca4; border-color: #8c4c57; color: #52131d; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.danger:hover { background: #cfadb4; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-hint { color: #4d536a; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-search,
html[data-ui-theme="ae"] .gt3d-chk .gt3d-num-input,
html[data-ui-theme="ae"] .gt3d-chk input[type="number"] {
  border-radius: 0;
  background: #9299b0;
  color: #1c2235;
  border-color: #62697f;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-search::placeholder,
html[data-ui-theme="ae"] .gt3d-chk input[type="number"]::placeholder { color: #404860; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-recipe-pill { border-radius: 0; background: #a7adc2; border-color: #6c7288; color: #194d5e; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-recipe-arrow { color: #05677c; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn {
  border-radius: 0;
  background: #f0f0ec;
  color: #161616;
  border-color: #bdbdb7;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn:hover { background: #e3e3dd; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.active,
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.ov-active {
  background: #161616;
  color: #fffa00;
  border-color: #161616;
  font-weight: 600;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.danger { background: #fff0ef; border-color: #b3261e; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.danger:hover { background: #b3261e; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-hint { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-search,
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-num-input,
html[data-ui-theme="endfield"] .gt3d-chk input[type="number"] {
  border-radius: 0;
  background: #ffffff;
  color: #161616;
  border-color: #9e9e98;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-search:focus,
html[data-ui-theme="endfield"] .gt3d-chk input[type="number"]:focus { border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-recipe-pill { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-recipe-arrow { color: #161616; }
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
  background: #0f141b;
  color: #dbe3ef;
  border: 1px solid #3c4d62;
  border-radius: 8px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  font: 12.5px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  overflow: hidden;
}
.gt3d-chk.open { display: flex; }
.gt3d-chk.mini { width: 340px; max-height: min(480px, 100dvh - 68px); }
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
  min-height: 38px;
  position: relative;
  display: flex;
  gap: 8px;
  align-items: center;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #354457;
  border-radius: 4px;
  padding: 7px 10px;
  font-size: 13px;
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
.gt3d-chk .ca-pin-live { flex-basis: 100%; color: var(--ca-machine); }
.gt3d-chk .ca-receipt { color: var(--ca-accent); font-size: 12px; margin: 3px 2px 0; }
.gt3d-chk .ca-pin-warning { text-align: center; }
.gt3d-chk[data-view=atlas] .ca-pin-warning { display: none; }
.gt3d-chk .st-pinned .ca-badge { font-size: 11px; }
.gt3d-chk .st-pinned .gt3d-chk-step-main > button:not([data-toggle-feed]) { padding-inline: 4px; }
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
.gt3d-chk-body { font-variant-numeric: tabular-nums; scrollbar-width: thin; overflow-wrap: anywhere; }
.gt3d-chk-sec { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; }
.gt3d-chk-sec-h, .gt3d-chk-target, .gt3d-chk-mat, .gt3d-chk-step-main, .gt3d-chk-feed, .gt3d-chk-byp, .ca-step-actions {
  display: flex; align-items: center; gap: 5px;
}
.gt3d-chk-sec-h { justify-content: space-between; font-weight: 650; min-height: 30px; }
.gt3d-chk-sec-h progress { flex: 1; min-width: 34px; width: 0; height: 7px; accent-color: var(--ca-accent); }
.gt3d-chk-body button, .gt3d-chk-picker .gt3d-mini-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 5px 7px;
  max-width: 100%; min-width: 0; min-height: 30px !important; cursor: pointer; font: inherit; color: inherit;
  background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; text-shadow: none; box-shadow: none;
}
.gt3d-chk-body button:hover, .gt3d-chk-picker .gt3d-mini-btn:hover { border-color: var(--ca-accent); }
.gt3d-chk-body button.primary, .gt3d-chk-picker .gt3d-mini-btn.primary {
  background: var(--ca-accent); color: var(--ca-ink); border-color: var(--ca-accent); font-weight: 700; white-space: nowrap;
}
.gt3d-chk-body :is(.ca-section, .ca-link, [data-toggle-feed]) {
  padding: 2px; background: transparent; border-color: transparent; justify-content: start; text-align: left;
}
.gt3d-chk-body .ca-section { font-weight: 700; gap: 8px; }
.gt3d-chk-body .ca-link, .gt3d-chk-body [data-toggle-feed] { flex: 1; min-width: 0; }
.gt3d-chk-body img { width: 24px; height: 24px; flex: none; object-fit: contain; image-rendering: pixelated; }
.gt3d-chk-body .ca-preview > span { display: inline-flex; align-items: center; gap: 3px; color: var(--ca-low); }
.gt3d-chk-body .ca-preview, .gt3d-chk-body .ca-section { flex-wrap: wrap; }
.gt3d-chk-body .ca-stock-toggle { margin-left: auto; }
.gt3d-chk-body .ca-stock-toggle[aria-pressed=true] { color: var(--ca-accent); border-color: currentColor; }
.gt3d-chk-body .ca-stock-info { flex-basis: 100%; }
.gt3d-chk-body .gt3d-chk-mat { flex-wrap: wrap; }
.gt3d-chk-body .ca-preview { display: flex; align-items: center; gap: 4px; }
.gt3d-chk-body .ca-preview img { width: 21px; height: 21px; }
.gt3d-chk-targets, .gt3d-chk-mat-grid, .gt3d-chk-steps { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; }
.gt3d-chk-mat-grid { grid-template-columns: repeat(auto-fit,minmax(min(100%,215px),1fr)); }
.gt3d-chk-target, .gt3d-chk-mat, .gt3d-chk-step {
  padding: 5px 7px; border-radius: 5px; background: var(--ca-well); border: 1px solid var(--ca-edge);
}
.ca-owned { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.ca-mat-info { flex: 1; min-width: 0; }
.ca-mat-info b { display: block; color: var(--ca-text); }
.gt3d-chk-body button[data-trem] { color: var(--ca-low); }
.gt3d-chk-step { border-left: 3px solid var(--ca-accent); }
.gt3d-chk-step.st-machine { border-left-color: var(--ca-machine); }
.gt3d-chk .st-machine .ca-badge { color: var(--ca-machine); }
.gt3d-chk-step.st-blocked { border-left-color: var(--ca-low); }
.gt3d-chk .st-blocked .ca-badge { color: var(--ca-low); }
.gt3d-chk-step.st-done [data-toggle-feed] b { text-decoration: line-through; }
.gt3d-chk-step-main strong { margin-right: auto; }
.gt3d-chk-step-main input[type=checkbox] { width: 17px; height: 17px; accent-color: var(--ca-accent); }
.gt3d-chk-feed, .gt3d-chk-byp, .ca-step-actions { flex-wrap: wrap; }
.gt3d-chk-feed { margin-top: 6px; border-top: 1px dashed var(--ca-edge); padding: 8px 2px 2px; gap: 7px; }
.ca-step-facts, .ca-step-actions { flex-basis: 100%; }
.gt3d-chk-feed img { width: 20px; height: 20px; }
.gt3d-chk .gt3d-chk-feed button.ca-lack { color: var(--ca-low); }
.gt3d-chk-body :is([data-loc-step],[data-trem],[data-find-item],[data-pick-rec]) { flex: none; padding-inline: 6px; }
.gt3d-chk-step-main, .gt3d-chk-body [data-toggle-feed] { flex-wrap: nowrap; white-space: nowrap; }
.gt3d-chk-step-main > :not([data-toggle-feed]), .gt3d-chk-body [data-toggle-feed] > :not(b) { flex: none; }
.gt3d-chk-body [data-toggle-feed] b { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.gt3d-chk-body .ca-badge :is(img,svg) { width: 18px; height: 18px; flex: none; }
.gt3d-chk.mini[data-view=plan] { height: 480px; }
.gt3d-chk.mini .gt3d-chk-body { gap: 6px; }
.gt3d-chk.mini .gt3d-chk-sec { gap: 3px; }
.gt3d-chk.mini :is(.gt3d-chk-target,.gt3d-chk-mat,.gt3d-chk-step) { padding: 4px; }
.gt3d-chk.mini .gt3d-chk-step-main, .gt3d-chk.mini [data-toggle-feed] { gap: 3px; }
.gt3d-chk.mini .gt3d-chk-target { flex-wrap: wrap; }
.gt3d-chk .gt3d-chk-target .ca-link { min-width: 70px; }
.gt3d-chk .gt3d-chk-target input { width: 71px; padding-inline: 3px; }
.gt3d-chk .gt3d-chk-sec-h { flex-wrap: wrap; }
.gt3d-chk.mini .ca-badge { padding-inline: 4px; }
.gt3d-chk.mini .gt3d-chk-sec-h { gap: 4px; }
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
html[data-ui-theme="ae"] .gt3d-chk-pick-row { border-radius: 0; background: #b7bdce; border-color: #7d839b; color: #1e2538; }
html[data-ui-theme="ae"] .gt3d-chk-drop, html[data-ui-theme="ae"] .gt3d-chk-pick-box { border-radius: 0; background: #c6c8d3; border-color: #63677c; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row { color: #1c2235; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row:hover { background: #aeb6cc; }
html[data-ui-theme="ae"] .gt3d-add-chk-btn { border-radius: 0; background: #bbcbd6; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="endfield"] .gt3d-chk { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.24); }
html[data-ui-theme="endfield"] .gt3d-chk-head { background: #161616; color: #ededed; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-head .ca-lack { color: #ffab92; }
html[data-ui-theme="endfield"] .gt3d-chk-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-sel { border-radius: 0; background: #242424; color: #fff; border-color: #4f4f4b; }
html[data-ui-theme="endfield"] .gt3d-chk-add { background: #f2f2ee; border-bottom-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-row { border-radius: 0; background: #f4f4f0; border-color: #c8c8c2; color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop, html[data-ui-theme="endfield"] .gt3d-chk-pick-box { border-radius: 0; background: #ffffff; border: 2px solid #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-head { background: #161616; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row:hover { background: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-add-chk-btn { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }

@media (max-width: 820px) {
  .gt3d-chk {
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
.gt3d-chk { --ca-text: #dbe3ef; --ca-machine: #92caff; --ca-accent: #83dcc5; --ca-ink: #0f2429; --ca-low: #ffab92; --ca-edge: color-mix(in srgb,currentColor 18%,transparent); --ca-well: color-mix(in srgb,currentColor 5%,transparent); }
html[data-ui-theme="ae"] .gt3d-chk { --ca-text: #1b2236; --ca-machine: #102f73; --ca-accent: #003e51; --ca-ink: white; --ca-low: #72182b; }
html[data-ui-theme="endfield"] .gt3d-chk { --ca-text: #161616; --ca-machine: #124498; --ca-accent: #075c4f; --ca-ink: white; --ca-low: #982619; }
.gt3d-chk { box-sizing: border-box; }
.gt3d-chk[data-view="atlas"]:not(.mini) {
  width: var(--atlas-width,960px);
  height: var(--atlas-height,670px);
  max-height: calc(100dvh - 24px);
  top: clamp(12px, 100dvh - var(--atlas-height,670px) - 12px, 56px);
}
.gt3d-chk.mini[data-view="atlas"] { height: 480px; }
.gt3d-chk-head, .gt3d-chk .ca-resize { touch-action: none; }
.gt3d-chk .ca-resize {
  display: none; position: absolute; bottom: 0; right: 0; width: 24px; height: 24px;
  padding: 0; cursor: nwse-resize; border: none; box-shadow: none;
  color: var(--ca-accent); background: transparent;
}
.ca-resize::after {
  content: ""; position: absolute; inset: 4px; opacity: .8;
  background: repeating-linear-gradient(135deg,transparent 0 3px,currentColor 3px 5px);
  clip-path: polygon(100% 0,100% 100%,0 100%);
}
@media (width > 820px) {
  .gt3d-chk[data-view="atlas"]:not(.mini) .ca-resize { display: block; }
}
.gt3d-chk:not(.mini) .gt3d-chk-body { padding: 10px 12px; gap: 10px; font-size: 13px; }
.gt3d-chk .gt3d-chk-drop { max-height: min(250px, 100dvh - 175px); }
.gt3d-chk .gt3d-hint, .gt3d-chk .gt3d-chk-empty, .gt3d-chk .gt3d-chk-drop-row .sub { color: inherit; }
.gt3d-chk .gt3d-chk-pick-row { flex: none; }
.gt3d-chk .gt3d-chk-pick-box { overflow-wrap: anywhere; }
.gt3d-chk .gt3d-chk-pick-head, .gt3d-chk .gt3d-chk-pick-row .p-chip { background: var(--ca-well); color: inherit; border-color: var(--ca-edge); }
.gt3d-chk .gt3d-chk-pick-row .sub { color: inherit; }
.gt3d-chk .gt3d-chk-pick-row.active, .gt3d-chk .gt3d-chk-pick-row:hover { border-color: var(--ca-accent); }
.gt3d-chk .gt3d-step-st.ready { color: var(--ca-accent); }
.gt3d-chk .ca-row button:is([data-bookmark-item],[data-bookmark-recipe]) { font-size: 18px; line-height: 1; padding: 5px; }
.gt3d-chk .ca-row button:is([data-bookmark-item],[data-bookmark-recipe])[aria-pressed=true] { color: #f9bd42; background: #42331b; border-color: #ba8531; }
.gt3d-chk[data-view="atlas"] :is(.gt3d-plan-bar,.gt3d-chk-add,.gt3d-chk-body), .gt3d-chk[data-view="plan"] .gt3d-atlas { display: none; }
.gt3d-chk-head { flex: none; gap: 7px; padding: 9px 10px; }
.gt3d-chk-head .gt3d-btn { font-size: 12px; padding: 6px 10px; }
.gt3d-chk-head strong { margin-right: 6px; font-size: 14px; }
.gt3d-feedback { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-plan-bar {
  --plan-size: 40px;
  flex: none; display: grid; grid-template-columns: minmax(0,1fr) 44px;
  padding: 9px 8px; gap: 6px 8px; align-items: center;
}
.gt3d-plan-bar > button { height: var(--plan-size); cursor: pointer; }
.gt3d-plan-bar .gt3d-chk-sel { text-align: left; box-shadow: none; text-shadow: none; }
.gt3d-chk-sel > svg:first-child { width: 18px; height: 18px; }
.gt3d-chk-sel:hover, .gt3d-chk .gt3d-chk-sel[aria-expanded=true] { border-color: var(--ca-accent); }
.gt3d-chk-sel strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.gt3d-plan-bar span { margin-left: auto; white-space: nowrap; font-size: 12px; font-weight: 400; opacity: .85; }
.gt3d-plan-bar button:focus-visible, #gt3d-plan-dialog :focus-visible {
  outline: 2px solid var(--ca-accent); outline-offset: -2px;
}
#gt3d-plan-actions {
  grid-column: 1 / -1; min-width: 0; padding: 4px; border: 1px solid var(--ca-edge);
  border-radius: 5px; background: var(--ca-well); color: var(--ca-text);
}
.gt3d-plan-list { overflow-y: auto; max-height: clamp(48px, 100dvh - 320px, 200px); overscroll-behavior: contain; scrollbar-width: thin; }
#gt3d-plan-actions button {
  display: flex; align-items: center; gap: 6px; padding: 5px 9px; min-height: var(--plan-size) !important;
  text-shadow: none; box-shadow: none; background: transparent; border: 1px solid transparent; border-radius: 4px;
  cursor: pointer; font: inherit; font-size: 13px; color: inherit;
}
#gt3d-plan-actions button:hover { background: var(--ca-well); border-color: var(--ca-edge); }
#gt3d-plan-actions [role=menuitemradio] { width: 100%; text-align: left; }
.gt3d-plan-list strong { min-width: 0; overflow-wrap: anywhere; white-space: normal; }
.gt3d-plan-list [aria-checked=false] svg { visibility: hidden; }
.gt3d-plan-list [aria-checked=false] strong { font-weight: 400; }
#gt3d-plan-actions [aria-checked=true] { color: var(--ca-accent); background: color-mix(in srgb,currentColor 10%,transparent); }
.gt3d-plan-commands {
  display: flex; align-items: center; border-top: 1px solid var(--ca-edge); padding-top: 4px; margin-top: 4px;
}
#gt3d-plan-actions #gt3d-chk-new { color: var(--ca-accent); font-weight: 700; margin-right: auto; }
#gt3d-chk-new b { font-size: 17px; }
#gt3d-plan-actions #gt3d-chk-del { color: var(--ca-low); }
#gt3d-plan-dialog:not([open]), #gt3d-plan-dialog input[hidden] { display: none; }
#gt3d-plan-dialog .gt3d-btn { height: 40px; font-size: 13px; padding: 0 11px; }
#gt3d-plan-dialog [data-accept]:not(.danger) {
  background: var(--ca-accent); color: var(--ca-ink); border-color: var(--ca-accent); font-weight: 700;
}
#gt3d-plan-dialog [data-accept]:enabled:hover { filter: brightness(1.12); }
#gt3d-chk-pin { padding: 0; display: inline-flex; align-items: center; justify-content: center; }
#gt3d-chk-pin .ca-glyph { width: 21px; height: 21px; }
#gt3d-chk-pin[aria-disabled=true] { opacity: .55; cursor: help; }
.gt3d-chk { anchor-name: --gt3d-panel; }
#gt3d-plan-dialog {
  position: fixed; margin: auto; padding: 18px; gap: 10px; color: inherit; font: inherit;
  width: min(360px, 100vw - 32px); max-height: calc(100dvh - 32px); overflow: auto;
  box-shadow: 0 14px 38px #0006;
}
@supports (top: anchor(center)) {
  #gt3d-plan-dialog {
    position-anchor: --gt3d-panel; inset: clamp(8px, anchor(top) + 166px, 100dvh - 260px) auto auto anchor(center);
    transform: translateX(-50%); margin: 0;
  }
}
#gt3d-plan-dialog::backdrop { background: rgba(6,9,14,.68); }
#gt3d-plan-dialog h2 { margin: 0; font-size: 17px; color: inherit; }
#gt3d-plan-dialog p { margin: 0; font-size: 13px; color: inherit; }
#gt3d-plan-dialog input {
  width: 100%; height: 40px; padding: 8px; background: var(--ca-well); border: 1px solid var(--ca-edge);
  color: inherit; font: inherit; font-size: 16px;
}
#gt3d-plan-error { color: var(--ca-low); }
#gt3d-plan-error:empty { display: none; }
#gt3d-plan-dialog footer { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
#gt3d-plan-dialog button { min-width: 78px; }
#gt3d-plan-dialog button:disabled { opacity: .5; cursor: default; }
@media (max-width: 500px) {
  .gt3d-plan-bar { --plan-size: 44px; }
  #gt3d-plan-dialog .gt3d-btn { height: 44px; }
}
.gt3d-chk-body { min-height: 0; overscroll-behavior: contain; }
.gt3d-chk-body > * { flex: none; }
.gt3d-atlas { container-type: inline-size; display: grid; grid-template-columns: max(268px,35%) minmax(0,1fr); grid-template-rows: minmax(0,1fr); flex: 1; min-height: 0; font-variant-numeric: tabular-nums; }
.ca-index, .ca-detail { min-width: 0; min-height: 0; padding: 12px; overflow: hidden; overscroll-behavior: contain; scrollbar-width: thin; }
.ca-index { position: relative; display: flex; flex-direction: column; gap: 6px; border-right: 1px solid var(--ca-edge); }
.ca-detail { overflow: auto; overflow-wrap: anywhere; padding: 14px 18px 24px; background: var(--ca-well); }
.ca-row { display: flex; align-items: center; gap: 6px; }
.gt3d-atlas :is(input,select,button) { min-width: 0; padding: 6px 9px; font: inherit; color: inherit; background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; box-shadow: none; height: auto; }
.gt3d-atlas button { cursor: pointer; line-height: 1.25; }
.gt3d-atlas button:is(:hover,:focus-visible):enabled { border-color: var(--ca-accent); }
.gt3d-atlas button[aria-pressed=true] { border-color: var(--ca-accent); color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 12%,transparent); }
.gt3d-chk .ca-operation button.ca-primary { background: var(--ca-accent); color: var(--ca-ink); font-weight: 700; min-width: 74px; }
.gt3d-atlas button.ca-primary:hover:enabled { filter: brightness(1.12); }
.gt3d-atlas button:disabled { opacity: .46; cursor: default; }
.gt3d-atlas img { object-fit: contain; width: 28px; height: 28px; flex: none; image-rendering: pixelated; }
.ca-index input, .ca-row > b { flex: 1; }
.ca-index input { padding-block: 5px; }
.ca-pages { font-size: 12px; margin-bottom: 9px; }
.ca-pages > span { margin-right: auto; opacity: .8; }
.ca-pages button { padding: 4px 9px; }
.ca-index > .ca-row { flex: none; }
.ca-index .ca-pages { margin: 0; white-space: nowrap; }
.ca-grid { display: grid; grid-auto-rows: 54px; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 4px; }
.ca-grid button { display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative; padding: 3px 2px; font-size: 11px; text-align: center; }
.ca-grid button > span:last-of-type { max-width: 100%; display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 2px; }
.ca-grid small { position: absolute; right: 3px; top: 2px; font-size: 10px; padding: 1px 3px; color: white; background: #101821de; border-radius: 3px; }
.ca-grid button > i { position: absolute; left: 2px; top: 2px; font: 12px/1 sans-serif; color: #f9bd42; text-shadow: 0 0 2px #42331b; }
.ca-list { min-height: 0; overflow: clip; flex: 1; }
.ca-list .ca-empty { padding: 4px; line-height: 1.5; }
.ca-row.ca-switch { display: none; }
.ca-switch button { flex: 1; }
.ca-detail .ca-pages { flex-wrap: wrap; }
.ca-heading b, .ca-card b, .ca-slot span { min-width: 0; }
.ca-tip, .ca-empty { text-align: center; font-size: 12px; opacity: .8; }
.ca-empty { padding: 32px 4px; line-height: 2.4; }
.ca-heading { margin-bottom: 12px; }
.ca-heading button { flex: none; }
.ca-heading b { display: flex; align-items: center; gap: 8px; font-size: 16px; }
.ca-glyph { width: 16px; height: 16px; flex: none; vertical-align: middle; pointer-events: none; }
.ca-stock, .ca-time, .ca-actions button, .ca-facts button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
.ca-stock { margin-left: 6px; font-weight: 600; }
.ca-card { padding: 9px 12px 12px; margin-top: 10px; border: 1px solid var(--ca-edge); border-radius: 6px; background: var(--ca-well); display: grid; gap: 9px; grid-template-columns: minmax(0,1fr); }
.ca-meta button[data-facts] { display: flex; align-items: center; gap: 7px; text-align: left; flex: 1; padding: 3px; background: transparent; }
.ca-meta b { flex: 1; font-size: 14px; }
.ca-meta img, .ca-facts img { width: 22px; height: 22px; }
.ca-meta .ca-time { margin-right: 5px; }
.ca-meta button[data-facts]:not(:hover,:focus-visible,[aria-expanded=true]) { border-color: transparent; }
[aria-expanded=true] > .ca-glyph:last-child { transform: rotate(180deg); }
.gt3d-chk .ca-badge { display: inline-flex; gap: 4px; align-items: center; padding: 3px 7px; border-radius: 4px; font-weight: 650; color: var(--ca-accent); background: color-mix(in srgb,currentColor 10%,transparent); white-space: nowrap; }
.gt3d-chk .ca-lack { color: var(--ca-low); }
.ca-facts { display: grid; gap: 5px; padding: 8px; background: var(--ca-well); border-left: 3px solid var(--ca-edge); }
.ca-facts button { justify-self: start; }
.ca-flow { display: grid; grid-template-columns: minmax(0,1.65fr) 22px minmax(0,1fr); gap: 8px; align-items: center; }
.ca-flow strong { color: var(--ca-accent); font-size: 19px; }
.ca-flow > div { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,115px),1fr)); gap: 5px; }
.ca-operation .ca-slot { display: flex; gap: 8px; align-items: center; text-align: left; padding: 6px 9px; }
.ca-slot > span { flex: 1; }
.ca-slot-name { margin-right: 6px; }
.ca-slot b { font-size: 14px; display: inline-block; }
.ca-flow > div:last-child .ca-slot { color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 8%,transparent); }
.ca-flow > div:last-child .ca-slot > span { flex: initial; }
.ca-flow > div:last-child .ca-slot { justify-content: center; }
.ca-meter { display: block; height: 4px; margin-top: 4px; border-radius: 2px; background: var(--ca-edge); }
.ca-meter i { display: block; height: 100%; border-radius: inherit; background: var(--ca-accent); }
.ca-lack .ca-meter i { background: var(--ca-low); }
.ca-footer { justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.ca-controls, .ca-actions, .ca-presets { flex-wrap: wrap; gap: 4px; }
.ca-controls label { white-space: nowrap; margin-right: 4px; }
.ca-controls input { width: 58px; padding-inline: 4px; }
.ca-presets button { padding-inline: 6px; min-width: 28px; }
.ca-actions { margin-left: auto; }
.ca-actions button { min-height: 31px !important; }
.ca-filters { gap: 4px; font-size: 12px; }
.ca-filters button { white-space: nowrap; height: 30px; padding: 3px 6px; }
.ca-filters [data-filter] { flex: 0 0 clamp(36px,16%,56px); padding-inline: 0; }
.ca-category { flex: 1; margin-right: 3px; }
.ca-category button { display: flex; align-items: center; gap: 6px; width: 100%; }
.ca-category button > span { display: flex; pointer-events: none; }
.ca-category button > span :is(img,svg) { width: 20px; height: 20px; }
.ca-category button > svg { margin-left: auto; }
/* 以索引栏为定位边界；两列按从上到下的键盘顺序排列。 */
.ca-category [role=listbox]:not([hidden]) {
  position: absolute; z-index: 2; inset-inline: 8px; margin-top: 4px; max-height: calc(100% - 96px);
  display: grid; grid-auto-flow: column; grid-template-columns: repeat(2,minmax(0,1fr));
  gap: 3px; padding: 5px; overflow-y: auto; overscroll-behavior: contain;
  background: #141b24; border: 1px solid var(--ca-accent); border-radius: 6px; box-shadow: 0 5px 14px #0005;
}
html[data-ui-theme=ae] .ca-category [role=listbox] { background: #c6c8d3; border-radius: 0; }
html[data-ui-theme=endfield] .ca-category [role=listbox] { background: white; border-radius: 0; }
.ca-category [role=option] { height: 34px; border-color: transparent; }
.ca-category [role=option]:first-child { grid-column: 1 / -1; }
.ca-category [aria-selected=false] > svg { visibility: hidden; }
.ca-category [aria-selected=true], .ca-group[aria-expanded=true] { background: var(--ca-accent); color: var(--ca-ink); }
.ca-category [aria-selected=true]:focus-visible { outline-color: var(--ca-ink); outline-offset: -4px; }
.gt3d-chk :is(input,select,button):focus-visible { outline: 2px solid var(--ca-accent); outline-offset: -2px; }
.gt3d-chk input::placeholder { color: inherit; opacity: .78; }
@media (max-width: 820px) {
  .gt3d-chk.open { z-index: 100005 !important; }
  .gt3d-chk-head { padding: 8px; gap: 4px; }
  .gt3d-chk-head .gt3d-btn { padding: 7px; }
  .gt3d-atlas { grid-template-columns: 40% minmax(0,1fr); }
  .ca-index, .ca-detail, .ca-card { padding: 8px; }
  .ca-tip { display: none; }
}
@media (max-width: 650px) {
  .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: max(255px,40%) minmax(0,1fr); }
  .ca-index { border-right: none; border-bottom: 1px solid var(--ca-edge); gap: 6px; }
  .ca-grid { grid-template-columns: repeat(5,minmax(0,1fr)); }
  .gt3d-chk-mat-grid { grid-template-columns: 1fr; }
  .gt3d-chk-target { flex-wrap: wrap; }
  .gt3d-chk-head:has(.gt3d-feedback:not(:empty)) { flex-wrap: wrap; }
  .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
  #gt3d-chk-mini { margin-left: auto; }
}
.gt3d-chk.mini .gt3d-chk-head { padding: 7px; gap: 4px; flex-wrap: wrap; }
.gt3d-chk.mini .gt3d-chk-head .gt3d-btn { padding: 6px; }
.gt3d-chk.mini .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
.gt3d-chk.mini #gt3d-chk-mini { margin-left: auto; }
.gt3d-chk.mini .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); }
.mini .ca-row.ca-switch { display: flex; padding: 0 8px; margin-top: 6px; }
.mini .ca-index, .mini .ca-detail { grid-area: 2 / 1; border: 0; padding: 8px; }
.mini .ca-index { gap: 6px; }
.mini .ca-tip { display: none; }
.mini .ca-heading { margin-bottom: 6px; }
.mini .ca-meta b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini .ca-flow > div { grid-template-columns: repeat(auto-fit,minmax(min(100%,76px),1fr)); }
.mini .ca-flow .ca-slot-name { display: block; font-size: 12px; }
.mini .ca-slot img { width: 24px; height: 24px; }
.mini .ca-detail .ca-card { margin-top: 7px; }
.mini .gt3d-atlas[data-active-pane="index"] .ca-detail,
.mini .gt3d-atlas[data-active-pane="detail"] .ca-index { visibility: hidden; }
@media (max-width: 650px) and (max-height: 540px) {
  .gt3d-atlas { grid-template-rows: auto minmax(0,1fr); }
  .ca-row.ca-switch { display: flex; padding: 0 8px; margin-top: 6px; }
  .ca-index, .ca-detail { grid-area: 2 / 1; }
  .gt3d-atlas[data-active-pane="index"] .ca-detail, .gt3d-atlas[data-active-pane="detail"] .ca-index { visibility: hidden; }
}
@media (max-height: 480px) {
  .ca-index { padding: 5px; gap: 4px; }
  .ca-index :is(button:not([data-gt3d-item]),input,select) { padding-block: 3px; }
  .ca-tip { display: none; }
}
@container (max-width: 650px) {
  .ca-card { padding: 8px; }
  .ca-meta button[data-facts] { gap: 4px; flex-wrap: wrap; }
  .ca-meta .ca-time { display: none; }
  .ca-footer:has([data-plan]:only-child) .ca-actions button { padding-inline: 6px; }
  .ca-meta b { font-size: 13px; }
  .ca-controls, .ca-actions { width: 100%; }
  .ca-presets { flex: 1; }
  .ca-presets button { padding-inline: 3px; flex: 1 0 auto; }
  .ca-actions button:first-child { margin-right: auto; }
  .ca-actions button.ca-primary { flex: 1; }
  .ca-footer:has([data-plan]:only-child) .ca-actions { width: auto; }
  .ca-footer:has([data-plan]:only-child) .ca-controls { width: auto; flex: 1 0 212px; }
  .ca-footer:has([data-plan]:only-child) .ca-presets button { min-width: 24px; }
  .ca-footer:has([data-plan]:only-child) .ca-controls input { width: 47px; appearance: textfield; }
  .ca-footer:has([data-plan]:only-child) input::-webkit-inner-spin-button { appearance: none; }
  .gt3d-atlas .ca-slot { padding: 5px; gap: 5px; }
  .ca-card { gap: 7px; }
  .ca-flow { grid-template-columns: minmax(0,1.3fr) 18px minmax(0,1fr); gap: 4px; }
  .ca-heading b { font-size: 14px; }
  .ca-detail .ca-pages { gap: 4px; }
  .ca-detail .ca-pages button { padding-inline: 6px; }
}
.ca-operation { display:grid; grid-template-columns:minmax(0,1fr); gap:7px; min-width:0; overflow-wrap:anywhere; }
.gt3d-chk-step .ca-operation { margin:6px 0; padding:8px; border-top:1px solid var(--ca-edge); }
.ca-operation span.ca-slot { border:1px solid var(--ca-edge); border-radius:5px; }
.ca-operation .ca-slot { min-width:0; white-space:normal; }
.ca-operation .ca-slot img { max-width:26px; max-height:26px; }
.ca-context, .ca-result { color:var(--ca-accent); font-size:13px; }
.ca-result:empty, .gt3d-chk-step:has(.ca-receipt) .ca-recent { display:none; }
.ca-atlas-lock { font-size:13px; color:var(--ca-accent); }
.ca-device { display:grid; gap:4px; }
.ca-operation .cs-machine { display:flex; align-items:center; gap:6px; justify-content:center; }
.ca-operation .cs-machine span { min-width:0; }
`;
  const STAR_CSS = `
.gt3d-atlas .ca-pages [data-starmap] {
  background: linear-gradient(115deg,#103949,#272449); color:#aafff1; border-color:#538a98;
  font-weight:700; white-space:nowrap; flex:none;
}
#craft-stars {
  --light:#9ddfff; --ink:#e4efff; --less:#ffa160; --trace:#53efff; --pad:3.3vw; --disc:min(95vh,62vw);
  position:fixed; inset:0; width:100%; height:100%; padding:0; margin:0; max-width:none; max-height:none;
  border:0; border-radius:0; box-shadow:none; overflow:clip; overscroll-behavior:none; touch-action:auto;
  color:#e6f6ff; color-scheme:dark; font:14px/1.6 "Microsoft YaHei",system-ui,sans-serif;
  background:radial-gradient(ellipse at 50% 46%,#10344b 0,#0a1f36 32%,#060f21 65%,#020916);
  user-select:none; isolation:isolate;
}
#craft-stars::backdrop { background:#030916; }
#craft-stars * { box-sizing:border-box; }
#craft-stars [hidden], #craft-stars:not(.growing) [data-cs=skip] { display:none !important; }
#craft-stars canvas { position:absolute; inset:0; width:100%; height:100%; mix-blend-mode:screen; pointer-events:none; }
#craft-stars button {
  all:unset; box-sizing:border-box; text-align:center; cursor:pointer; color:inherit; font:inherit;
  touch-action:manipulation;
}
#craft-stars button:focus-visible { outline:2px solid #fff4b8; outline-offset:3px; }
#craft-stars button::before, #craft-stars button::after { content:none; }
#craft-stars :is(svg,img) { display:block; object-fit:contain; pointer-events:none; image-rendering:pixelated; }
#craft-stars :is(img,svg):not(.cs-sky) { width:100%; height:100%; max-width:none; max-height:none; margin:0; }
#craft-stars .cs-window { touch-action:none; position:absolute; inset:0; overflow:clip; }
#craft-stars .cs-stage {
  position:absolute; left:50%; top:49%; width:var(--disc); height:var(--disc);
  transform:translate(-50%,-50%); cursor:grab;
}
#craft-stars .cs-stage:active { cursor:grabbing; }
#craft-stars .cs-world { width:1100px; height:1100px; position:absolute; left:50%; top:50%; }
#craft-stars .cs-sky { width:100%; height:100%; overflow:visible; }
#craft-stars .cs-islands{pointer-events:none}
#craft-stars {background:radial-gradient(ellipse at 45% 48%,#08172c,#010715 75%)}
#craft-stars canvas{opacity:.5}
#craft-stars .cs-world [data-star="0"]:not([aria-pressed=true]):not(.along){box-shadow:0 0 30px #9ac8ff91,inset 0 0 12px #b5d6ff}
#craft-stars .cs-rays [data-ray] { stroke:#96b4de; opacity:.72; stroke-width:.96px; vector-effect:non-scaling-stroke; }
#craft-stars .cs-rays:has(.lit) [data-ray]:not(.lit) { opacity:.44; }
#craft-stars .cs-rays [data-ray].lit {
  stroke:var(--trace); opacity:1; stroke-width:1.95px;
  vector-effect:non-scaling-stroke; filter:drop-shadow(0 0 1.8px #45d8ff9c);
}
#craft-stars [data-star], #craft-stars .cs-portrait {
  display:grid; place-items:center; border-radius:50%; position:relative;
  border:1.4px solid #84a0c6;
  background:radial-gradient(ellipse at 42% 24%,#203558,#07132a 70%,#2c476b);
  box-shadow:0 0 0 1px #061027,0 0 7px #789cce38;
}
#craft-stars [data-star] {
  position:absolute; transform:translate(-50%,-50%); padding:0;
}
#craft-stars [data-star] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { width:73%; height:73%; }
#craft-stars [data-star="0"], #craft-stars .cs-portrait {
  background:radial-gradient(#284064,#0b1932 68%,#91aaca 97%);
  box-shadow:0 0 16px #8dbbf38a,inset 0 0 10px #accffb; border-color:#bad7f5;
}
#craft-stars [data-star="0"]::before, #craft-stars .cs-portrait::before,
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  content:""; position:absolute; inset:-10%; border:2px solid #c5deff; border-inline-color:transparent;
  border-radius:50%; transform:rotate(32deg); pointer-events:none;
}
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  inset:-16%; border-width:1px; transform:rotate(-63deg); opacity:.7;
}
#craft-stars [data-star].along:not([aria-pressed=true]) {
  border-color:var(--trace); box-shadow:0 0 0 1px var(--trace);
}
#craft-stars [data-star][aria-pressed=true] {
  z-index:1; border-color:white;
  box-shadow:0 0 0 1.5px #071226,0 0 0 3px white,0 0 9px #b9e6ff77;
}
#craft-stars.preview .cs-note > :is(.cs-actions,.cs-pins) { visibility:hidden; }
#craft-stars.preview .cs-portrait { border-color:var(--trace); }
@media (max-width:890px) {
  #craft-stars .cs-rays [data-ray]:not(.lit) { vector-effect:non-scaling-stroke; stroke-width:.84px; }
  #craft-stars .cs-rays [data-ray].lit { stroke-width:1.85px; filter:none; }
  #craft-stars [data-star][aria-pressed=true] { box-shadow:0 0 0 1px #071226,0 0 0 2px white; }
}
#craft-stars [data-star="0"]:focus-visible { outline:none; }
#craft-stars [data-star="0"] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { filter:brightness(1.25) drop-shadow(0 2px 5px #000b); }
/* 上缘的金色星冠与下缘的双弧。星注沿用星体上的同一对刻纹。 */
#craft-stars {
  --crown:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 30'><path fill='%23ffbe43' d='M1 25Q10 16 19 16L24 1L29 16Q38 16 47 25Q35 19 29 20L24 29L19 20Q13 19 1 25Z'/><path fill='%23fff6b5' d='M24 2L27 14L39 17L27 19L24 27L21 19L9 17L21 14Z'/></svg>");
  --ribbon:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 54 26'><path fill='%23ff83c2' d='M0 0Q27 28 54 0Q27 36 0 0Z'/><path fill='%23ffdfef' d='M6 0Q27 15 48 0Q27 22 6 0Z'/><path fill='%23ffb4df' d='M21 18L27 12L33 18L27 25L21 18M24 18L27 21L30 18L27 15Z'/></svg>");
}
#craft-stars [data-favorite-item]::before, #craft-stars [data-favorite-recipe]::after {
  content:""; position:absolute; inset:auto; left:50%; transform:translateX(-50%); border:0;
  border-radius:0; opacity:1; pointer-events:none; z-index:1;
  filter:drop-shadow(0 1px 1px #030b1f) drop-shadow(0 0 4px var(--glint));
}
#craft-stars .cs-crown, #craft-stars [data-favorite-item]::before { --glint:#ffc44d; --mark:var(--crown); }
#craft-stars .cs-ribbon, #craft-stars [data-favorite-recipe]::after { --glint:#ff91ce; --mark:var(--ribbon); }
#craft-stars [data-favorite-item]::before {
  width:min(82%,45px); aspect-ratio:48/30; bottom:89%; background:var(--mark) center/contain no-repeat;
}
#craft-stars [data-favorite-recipe]::after {
  width:min(99%,62px); aspect-ratio:54/26; top:83%; background:var(--mark) center/contain no-repeat;
}
#craft-stars .cs-pins { display:flex; align-items:center; justify-content:center; gap:16px; }
#craft-stars .cs-pins button { display:flex; align-items:center; gap:5px; white-space:nowrap; }
#craft-stars .cs-pins button::before {
  content:""; width:23px; height:17px; background:var(--mark) center/contain no-repeat;
  filter:drop-shadow(0 0 4px color-mix(in srgb,var(--glint) 56%,transparent)); pointer-events:none;
}
#craft-stars .cs-pins { margin-top:9px; gap:8px; }
#craft-stars .cs-pins button {
  min-height:34px; min-width:96px; justify-content:center; border-radius:18px; color:#c4d7e7;
}
#craft-stars .cs-pins button[aria-pressed=false]::before { filter:grayscale(1); opacity:.65; }
#craft-stars .cs-pins button[aria-pressed=true] { color:color-mix(in srgb,var(--glint) 72%,white); }
#craft-stars .cs-pins button:is(:hover,:focus-visible) { background:#194560; color:white; }
#craft-stars .cs-title, #craft-stars .cs-exit, #craft-stars [data-cs=reset],
#craft-stars .cs-note {
  position:absolute; text-shadow:0 2px 6px #020920;
}
#craft-stars .cs-title { left:var(--pad); top:5%; pointer-events:none; max-width:37%; }
#craft-stars .cs-exit, #craft-stars .cs-actions {
  display:flex; align-items:center; gap:10px;
}
#craft-stars .cs-exit { right:var(--pad); top:5%; }
#craft-stars [data-cs] {
  border:1px solid #89d9ed63; background:#0c2038aa; border-radius:20px; padding:7px 15px;
  font-size:13px; letter-spacing:1px; white-space:nowrap; min-height:38px;
}
#craft-stars [data-cs=reset], #craft-stars [data-cs=close] { padding:9px; width:40px; height:40px; font:20px/20px system-ui; }
#craft-stars [data-cs=root], #craft-stars [data-cs=root][hidden]+button { color:var(--light); border-color:var(--light); }
#craft-stars [data-cs]:is(:hover,:focus-visible) { background:#194560; border-color:#b2ffff; color:white; }
#craft-stars .cs-note {
  right:1.3%; top:49%; width:19%; transform:translateY(-50%); text-align:center;
  line-height:1.9; color:#b7cde2; overflow-wrap:anywhere; font-size:13px;
}
#craft-stars .cs-portrait { width:clamp(84px,8vw,130px); aspect-ratio:1; margin:25px auto 38px; }
#craft-stars .cs-caption strong { display:block; font-size:clamp(18px,1.6vw,26px); line-height:1.4; margin:9px 0; color:#f2fdff; }
#craft-stars .cs-stop { color:#efc68b; }
#craft-stars .cs-actions { justify-content:center; margin-top:18px; flex-wrap:wrap; }
#craft-stars .cs-actions button { padding-inline:11px; }
#craft-stars [data-cs=reset] { right:var(--pad); bottom:5%; }
#craft-stars .gtidle-craft-tip { color:#eaffff; background:#071627ed; border-color:#80d2e483; text-wrap:balance; }
@media (prefers-reduced-motion:no-preference) {
  #craft-stars.growing [data-star] { animation:cs-bloom .42s var(--delay) backwards; }
  #craft-stars.growing .cs-rays path { stroke-dasharray:1; animation:cs-beam .52s var(--delay) ease-out backwards; }
  #craft-stars.growing :is(.cs-note) { animation:cs-arrive .85s .65s backwards; }
  #craft-stars.growing .cs-islands { animation:cs-arrive .68s .22s backwards; }
  #craft-stars.priming .cs-sky, #craft-stars.priming [data-star]:not([data-star="0"]) { display:none; }
  #craft-stars.priming :is([data-star],.cs-note) { animation:none; opacity:0; }
}
@keyframes cs-bloom {
  from { opacity:0; transform:translate(-50%,-50%) scale(.18); }
  70% { opacity:1; transform:translate(-50%,-50%) scale(1.1); }
}
@keyframes cs-beam { from { stroke-dashoffset:1; opacity:0; } 60% { opacity:1; } to { stroke-dashoffset:0; } }
@keyframes cs-arrive { from { opacity:0; } }
@media (max-width:1160px) {
  #craft-stars { --disc:min(90vh,59vw); --pad:2.3vw; }
  #craft-stars .cs-note { width:20%; right:1%; }
  #craft-stars .cs-pins { gap:3px; font-size:12px; }
  #craft-stars .cs-pins button { min-width:86px; gap:2px; }
  #craft-stars .cs-actions { gap:5px; }
  #craft-stars .cs-actions button { padding:6px 8px; font-size:12px; }
}
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars { --disc:min(99vw,max(160px,100dvh - 430px)); --pad:5vw; }
  #craft-stars .cs-pins { gap:20px; margin-top:3px; }
  #craft-stars .cs-pins button { gap:5px; min-width:96px; }
  #craft-stars .cs-stage { top:calc(50% - 138px); }
  #craft-stars .cs-title { top:20px; max-width:calc(90% - 52px); }
  #craft-stars .cs-exit { top:22px; }
  #craft-stars [data-cs=skip] { position:absolute; top:46px; right:0; }
  #craft-stars [data-cs=reset] { bottom:14px; right:3%; }
  #craft-stars .cs-note {
    width:min(92%,450px); right:50%; transform:translateX(50%); top:auto; bottom:65px;
    background:linear-gradient(90deg,transparent,#02091999,transparent); font-size:12px; line-height:1.6;
  }
  #craft-stars .cs-caption { text-align:left; padding-left:85px; min-height:82px; }
  #craft-stars .cs-portrait { position:absolute; left:6px; top:14px; margin:0; width:64px; }
  #craft-stars .cs-caption strong { margin:3px 0; }
  #craft-stars .cs-actions { gap:15px; margin-top:6px; }
  #craft-stars .cs-actions button { padding:8px 17px; font-size:14px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars { --disc:min(88vh,49vw); --pad:2vw; }
  #craft-stars .cs-stage { top:50%; }
  #craft-stars .cs-title { top:4%; max-width:38%; }
  #craft-stars .cs-pins { flex-wrap:wrap; gap:0; margin-top:3px; }
  #craft-stars .cs-exit { top:3%; }
  #craft-stars .cs-note { right:1%; width:22%; transform:translateY(-50%); top:50%; bottom:auto; line-height:1.5; }
  #craft-stars .cs-caption { text-align:center; padding:0; }
  #craft-stars .cs-actions { gap:5px; margin-top:8px; }
  #craft-stars .cs-actions button { padding:4px; font-size:12px; }
}

.gt3d-chk-body .ca-echo { outline:1px solid var(--ca-accent); }
@media (prefers-reduced-motion:no-preference) {
  .gt3d-chk-body .ca-echo { animation:ca-echo .85s ease-out both; }
}
@keyframes ca-echo { 45% { box-shadow:0 0 10px var(--ca-accent); } to { outline-color:transparent; } }
.gt3d-chk-body [data-sky=target] { flex:none; color:var(--ca-accent); font-size:18px; padding:2px 6px; }
#craft-stars button.cs-inline { border:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; background:none; padding:0; min-height:0; font:inherit; letter-spacing:0; color:var(--light); }
@media (max-width:1160px) {
  #craft-stars button[data-cs=preview] { font-size:12px; }
}
#craft-stars .cs-inline:hover { text-decoration:underline; }
#craft-stars .flipped :is(.cs-pins,.cs-caption> :not(.cs-portrait)), #craft-stars .flipped>.cs-actions { display:none; }
#craft-stars .cs-machine { display:flex; align-items:center; justify-content:center; gap:6px; }
#craft-stars .cs-machine button { padding:2px; min-width:36px; font-size:21px; }
#craft-stars .cs-machine span { overflow-wrap:anywhere; }
#craft-stars .cs-face strong { font-size:17px; color:#effaff; }
#craft-stars .cs-lines { max-height:28dvh; overflow:auto; touch-action:pan-y; overscroll-behavior:contain; }
#craft-stars .cs-lines>div:first-child { color:var(--light); }
#craft-stars .cs-face .cs-actions button:last-child { border-color:var(--light); color:var(--light); }
#craft-stars .cs-glow { box-shadow:0 0 13px 4px var(--light),inset 0 0 9px white; }
#craft-stars .cs-return { stroke:#edffff; stroke-width:4; stroke-dasharray:.19 2; stroke-linecap:round; pointer-events:none;
  filter:drop-shadow(0 0 5px #aff); animation:cs-flow .66s ease-out both; --end:-.36; }
#craft-stars .cs-return.reaches { --end:.19; }
@keyframes cs-flow { from { stroke-dashoffset:-1; } 66% {opacity:1} to { stroke-dashoffset:var(--end); opacity:0; } }
@media (prefers-reduced-motion:no-preference) {
  #craft-stars .cs-glow { animation:cs-wake .42s ease-out forwards; }
  #craft-stars .cs-glow:not([aria-pressed=true]) { animation-delay:.48s; animation-fill-mode:both; }
}
@keyframes cs-wake { 0%,100% { box-shadow:none; } 45% { box-shadow:0 0 0 2px #efffff, 0 0 18px 6px var(--light), inset 0 0 8px #fff; } }
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .flipped .cs-caption { min-height:0; }
  #craft-stars .cs-face { text-align:left; }
  #craft-stars .cs-face .cs-machine { margin-left:100px; justify-content:flex-start; }
  #craft-stars .cs-face :is(strong,.cs-lines) { display:block; margin-left:100px; }
  #craft-stars .cs-lines { min-height:64px; max-height:100px; }
  #craft-stars .cs-face .cs-actions { margin-top:8px; }
  #craft-stars .cs-face:has(.cs-machine) .cs-lines { max-height:96px; }
  #craft-stars .cs-machine button { min-height:32px; font-size:17px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars .cs-face :is(strong,.cs-lines,.cs-machine) { margin:0; text-align:center; }
  #craft-stars .cs-note { max-height:70dvh; overflow:auto; touch-action:pan-y; }
  #craft-stars .cs-face .cs-machine { justify-content:center; gap:3px; }
  #craft-stars .cs-lines { max-height:27dvh; }
  #craft-stars .cs-machine button { min-width:30px; }
  #craft-stars .cs-face .cs-actions { margin-top:4px; }
}

#craft-stars .cs-title { font:20px/1.6 SimSun,serif; letter-spacing:5px; }
#craft-stars .cs-nav { position:absolute; bottom:5%; left:var(--pad); display:flex; gap:4px; }
#craft-stars.panned :is(.cs-title,.cs-note) {
  background:#041020eb; border-radius:14px; box-shadow:0 0 12px 5px #041020eb;
}
#craft-stars.panned [data-cs]:not(.cs-inline,[data-cs=fold],[data-cs=back],[data-cs=forward]) { background-color:#08182e; }
#craft-stars .cs-ratio {
  position:absolute; left:60%; top:70%; z-index:2; width:max-content;
  font:500 1em/1 Arial,sans-serif; font-variant-numeric:tabular-nums;
  white-space:nowrap; color:var(--ink);
  transform-origin:0 0; transform:scaleX(var(--stretch,1));
  text-shadow:0 1px 2px #000; background:#030b1bef;
  border-radius:.18em; box-shadow:0 0 2px 1px #030b1bcc;
}
#craft-stars .cs-ratio b, #craft-stars .cs-reading b { color:var(--less); font-weight:700; pointer-events:none; }
#craft-stars .cs-world [data-star] :is(img,svg) { width:68%; height:68%; }
#craft-stars .cs-note { max-height:76dvh; overflow:auto; touch-action:pan-y; scrollbar-width:thin; }
#craft-stars .cs-portrait { width:74px; margin:22px auto; }
#craft-stars .cs-reading small{font-size:12px;color:var(--light)}
#craft-stars .cs-reading { color:var(--ink); font:500 16px/1.3 "Segoe UI",sans-serif; }
#craft-stars .cs-direct { color:#effaff; }
#craft-stars button.cs-inline { min-height:30px; padding-inline:4px; }
#craft-stars .cs-items { display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:6px; color:white; }
#craft-stars .cs-items span { display:flex; align-items:center; gap:3px; }
#craft-stars .cs-items span :is(img,svg) { width:21px; height:21px; }
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .cs-title { letter-spacing:2px; font-size:17px; }
  #craft-stars .cs-nav { bottom:14px; left:3%; gap:1px; }
  #craft-stars .cs-nav button { padding:4px 8px; }
  #craft-stars .cs-nav button { min-width:30px; font-size:17px; }
  #craft-stars .cs-note { max-height:280px; }
  #craft-stars .cs-portrait { margin:0; width:58px; }
  #craft-stars .cs-items { justify-content:flex-start; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars .cs-portrait { display:none; }
  #craft-stars .cs-note { max-height:76dvh; width:26%; }
  #craft-stars [data-cs=reset] { bottom:2%; right:auto; left:2%; }
  #craft-stars .cs-nav { bottom:16%; }

  #craft-stars .cs-note button.cs-inline { min-height:24px; }
  #craft-stars .cs-pins button { min-width:75px; }
  #craft-stars .cs-items { justify-content:center; }
}
#craft-stars .cs-lock, #craft-stars .ca-context, #craft-stars .ca-result { color:var(--light); }
#craft-stars .flipped:has(.ca-operation) .cs-caption { display:none; }
#craft-stars .cs-note:has(.ca-operation) { overflow:auto; width:clamp(265px,26vw,380px); padding:12px; background:#061327ef; border:1px solid #9aeaff42; border-radius:14px; }
#craft-stars .ca-operation { font-size:13px; line-height:1.55; text-align:center; margin-top:8px; }
#craft-stars .ca-operation :is(button,input) { min-height:30px; padding:3px 7px; border:1px solid #a7e6ff55; border-radius:7px; color:#d5f3ff; background:#132d45; font:inherit; }
#craft-stars .ca-operation button:is([aria-pressed=true],.ca-primary) { color:#092331; background:var(--light); }
#craft-stars .ca-operation button:disabled { opacity:.55; }
#craft-stars .ca-operation .ca-row { display:flex; justify-content:center; gap:4px; flex-wrap:wrap; margin:auto; }
#craft-stars .ca-controls input { width:56px; }
#craft-stars .ca-flow > div { display:flex; flex-wrap:wrap; justify-content:center; gap:4px; }
#craft-stars .ca-flow { display:flex; flex-wrap:wrap; justify-content:center; }
#craft-stars .ca-operation .ca-slot { display:flex; align-items:center; gap:4px; font-size:12px; padding:3px 5px; border:1px solid #a7e6ff40; border-radius:6px; }
#craft-stars .ca-operation img { width:20px; height:20px; }
#craft-stars .ca-operation :is(strong,.cs-machine), #craft-stars .flipped:has(.ca-operation) .cs-face strong { margin:0; text-align:center; }
#craft-stars .ca-operation .ca-slot b { font-size:13px; }
#craft-stars .cs-outcome { color:var(--light); }
@media(max-width:700px) and (orientation:portrait) {
  #craft-stars .cs-note:has(.ca-operation) { width:94%; max-height:53dvh; left:3%; right:auto; transform:none; top:auto; bottom:55px; text-align:center; }
}
@media (max-height:570px) and (orientation:landscape) {
  #craft-stars .cs-note:has(.ca-operation) { width:min(64vw,480px); top:auto; bottom:2%; transform:none; max-height:83dvh; padding:6px; }
  #craft-stars .ca-operation { gap:3px; margin:0; font-size:12px; }
  #craft-stars .ca-operation .ca-row { gap:3px; }
  #craft-stars .ca-operation .ca-device { grid-template-columns:1fr 1fr; align-items:center; gap:0; }
  #craft-stars .ca-device .ca-actions { grid-column:1/-1; }
  #craft-stars .ca-operation .ca-slot { padding:1px 4px; }
  #craft-stars .ca-operation :is(button,input) { padding:2px 4px; min-height:25px; }
  #craft-stars .flipped:has(.ca-operation) .cs-actions { margin-top:0; }
  #craft-stars .flipped:has(.ca-operation) .cs-actions button { padding:2px 7px; height:27px; min-height:27px; }
}

#craft-stars .cs-rays [data-ray].other:not(.lit) {stroke-width:.82px;opacity:.58}
#craft-stars .cs-rays:has(.lit) [data-ray]:not(.lit){opacity:.44}
#craft-stars .cs-world [data-star]:not(.along,[aria-pressed=true],[data-star="0"]){
 border-color:#aaccff55;background:radial-gradient(circle,#2a3f5d 10%,#102039 61%,#08142b);box-shadow:0 0 7px #669cff28
}
#craft-stars .cs-world [data-star][data-hub]:not(.along,[aria-pressed=true]){
 border-color:#c0ddffa1;box-shadow:0 0 9px #9ad4ff8c,inset 0 0 4px #acd7ffa6
}
#craft-stars .cs-world [data-star]:not([data-star="0"]) :is(img,svg){width:76%;height:76%}
#craft-stars .cs-world [data-favorite-recipe]:not(.along,[aria-pressed=true])::after{filter:drop-shadow(0 0 1px #ffa1d3)}
#craft-stars .cs-rays [data-ray]:not(.lit,.bridge){stroke:#c3defd;opacity:.75}
#craft-stars .cs-rays [data-ray].bridge:not(.lit){stroke:#a7cafa;opacity:.4;stroke-width:.76px}
#craft-stars .cs-rays:has(.lit) [data-ray]:not(.lit,.bridge){opacity:.56}
#craft-stars :is([data-star],.cs-portrait){grid-template:100%/100%}
#craft-stars :is([data-star],.cs-portrait,.cs-items,.ca-slot) img {object-fit:cover;object-position:center top}
#craft-stars :is(.cs-items,.ca-slot) :is(img,svg):not(.cs-sky){width:21px;height:21px;flex:none}
#craft-stars :is(.cs-plan,.cs-stamp,[data-cs=fold]),#craft-stars:has(.flipped) .cs-nav{display:none}
#craft-stars .cs-nav button{border:0;padding:0;background:none;color:#c1def3;width:44px;height:46px;font:22px system-ui}
#craft-stars .cs-nav button:disabled{color:#68849d;opacity:.62;cursor:default;background:none}
#craft-stars .cs-mode{position:absolute;top:12px;left:30%;width:40%;text-align:center;pointer-events:none;text-shadow:0 1px 5px black}
#craft-stars [data-cs=reset],#craft-stars [data-cs=close]{width:44px;height:44px}
#craft-stars [data-cs=reset]{left:12px;top:12px;bottom:auto;right:auto}
#craft-stars.panned .cs-title{visibility:hidden}
#craft-stars .cs-face {overflow-wrap:anywhere}
@media (max-width:890px), (max-aspect-ratio:6/5) {
 #craft-stars{padding-bottom:env(safe-area-inset-bottom);--foot:max(18px,env(safe-area-inset-bottom));--summary:109px}
 #craft-stars .cs-title,#craft-stars .cs-extra,#craft-stars .cs-direct,#craft-stars .cs-wide,#craft-stars:not(.stale) .cs-lock{display:none}
 #craft-stars .cs-exit{right:12px;top:max(12px,env(safe-area-inset-top))}
 #craft-stars [data-cs=close],#craft-stars [data-cs=reset]{border:none;background:#04142788}
 #craft-stars .cs-note,#craft-stars .cs-note:has(.ca-operation){
   top:auto;bottom:0;right:auto;left:0;transform:none;width:100%;max-height:76dvh;overflow:auto;
   padding:0 12px var(--foot);border:0;border-radius:0;overscroll-behavior:contain;
   background:linear-gradient(0deg,#051123 5%,#051123f7 42%,#051123db 76%,transparent);
   color:#c4d9ef;text-align:center;font-size:14px;line-height:1.45;touch-action:pan-y;
 }
 #craft-stars .cs-note:is(.expanded,.flipped){background:linear-gradient(120deg,#102139fa,#071426fa);border-radius:22px 22px 0 0}
 #craft-stars .cs-note.flipped{padding-top:14px}
 #craft-stars .cs-note.flipped .cs-caption{display:none}
 #craft-stars .cs-face :is(strong,.cs-lines,.cs-machine){margin:0;text-align:center}
 #craft-stars .cs-face .cs-machine{justify-content:center}
 #craft-stars .cs-note .cs-caption{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;position:relative;min-height:0;padding:0;text-align:center}
 #craft-stars .cs-caption strong{width:100%;min-height:var(--summary);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;align-content:center;column-gap:7px;overflow-wrap:anywhere;font-size:16px;margin:0;padding:20px 4px 8px 148px}
 #craft-stars .cs-caption strong.snapshot{display:block;padding-top:34px;text-align:left}
 #craft-stars .cs-caption strong.snapshot:has(.cs-stamp) {padding-bottom:12px}
 #craft-stars .cs-portrait{display:grid;position:absolute;top:calc(var(--summary)/2 - 14px);width:40px;left:97px;margin:0}
 #craft-stars .cs-portrait::before,#craft-stars .cs-portrait::after{display:none}
 #craft-stars .cs-stamp{display:inline-block;font-weight:400;font-size:12px;color:#bad0e6;margin-right:5px}
 #craft-stars .cs-caption .snapshot .cs-name-line{display:block}
 #craft-stars .snapshot .cs-stamp svg:not(.cs-sky){display:inline;width:11px;height:12px;vertical-align:-2px;margin-right:4px}
 #craft-stars .cs-plan{display:inline}
 #craft-stars .cs-note .cs-nav{left:10px;top:calc(var(--summary)/2 - 18px);bottom:auto;gap:1px}
 #craft-stars .cs-nav button{min-width:44px}

 #craft-stars .cs-caption button[data-cs=fold]{display:block;position:absolute;inset:0 0 auto 0;height:var(--summary);border:0;border-radius:0;background:none;padding:0}
 #craft-stars .cs-caption button[data-cs=fold]::before{content:'';position:absolute;top:12px;left:63%;width:9px;height:9px;border:solid #96b4ce;border-width:1px 1px 0 0;transform:rotate(-45deg)}
 #craft-stars .expanded button[data-cs=fold]::before{transform:rotate(135deg)}
 #craft-stars .cs-note:not(.expanded):not(.flipped) :is(.cs-pins,.cs-actions),
 #craft-stars .cs-note:not(.expanded) .cs-caption>:not(.cs-portrait,strong,.cs-alert,[data-cs=fold]){display:none}

 #craft-stars .cs-caption>div:not(.cs-portrait){width:100%}
 #craft-stars .cs-caption .cs-alert{font-size:12px;color:#deedff}
 #craft-stars .cs-note .cs-inline{white-space:normal;overflow-wrap:anywhere;max-width:100%;min-height:40px;padding:5px 12px}
 #craft-stars .expanded{--summary:92px}
 #craft-stars .cs-note .cs-caption .cs-method:has(button){order:3;width:auto}
 #craft-stars .cs-method .cs-inline{color:#c1f2ff}
 #craft-stars .cs-note .cs-caption button[data-cs=fold]:is(:hover,:focus-visible){background:none}
 #craft-stars .cs-note .cs-actions button{flex:1;max-width:220px}
 #craft-stars .cs-note .cs-caption .cs-method button{padding-inline:7px}
 #craft-stars .cs-portrait{box-shadow:none}
 #craft-stars .cs-caption .snapshot .cs-name-line{line-height:1.2}
 #craft-stars .cs-note.expanded .cs-lock.notice{display:block}
 #craft-stars .cs-note .cs-lock{position:relative;order:3;padding-inline:12px}
 #craft-stars .cs-note .cs-caption strong{overflow-wrap:anywhere}
 /* Reserve the last line inside the tag for a warning without covering the lowest row of stars. */
 #craft-stars.stale .cs-note:not(.expanded,.flipped){display:flex;flex-direction:column}
 #craft-stars.stale .cs-note:not(.expanded,.flipped) .cs-lock{font-size:12px;line-height:18px}
 #craft-stars.stale .cs-note:not(.expanded,.flipped) strong,
 #craft-stars .cs-note:not(.expanded,.flipped) .cs-caption:has(.cs-alert) strong{
   min-height:calc(var(--summary) - 18px);padding-block:24px 3px;
 }
 #craft-stars .cs-note .cs-pins{gap:14px;margin:0;flex-wrap:wrap}
 #craft-stars .cs-note .cs-pins button{min-height:42px}
 #craft-stars .cs-note .cs-actions{gap:8px;margin-top:4px}
 #craft-stars .cs-note .cs-actions button{min-height:42px;padding:6px 14px}
 #craft-stars .cs-note .ca-operation button{min-height:36px}
}
@media(max-height:570px) and (orientation:landscape){
 #craft-stars .cs-note.flipped:has(.ca-operation){max-height:96dvh;padding:5px 12px}
 #craft-stars .cs-note .ca-operation button{min-height:26px}
}
@media(max-height:710px){#craft-stars{--summary:98px}}
#craft-stars .cs-switch{position:absolute;z-index:4;display:flex;gap:8px;left:var(--pad);top:calc(5% + 39px)}
#craft-stars.wide-field .cs-title{top:12px}
#craft-stars.wide-field .cs-switch{left:calc(var(--pad) + 162px);top:6px}
#craft-stars.wide-field .cs-mode{left:42%;width:27%}
#craft-stars .cs-switch button{cursor:pointer;position:relative;font:500 15px/44px system-ui;letter-spacing:.09em;color:#a5b8d0;min-width:52px;border:0;background:none;padding:0 8px;touch-action:manipulation}
#craft-stars .cs-switch button[aria-pressed=true]{color:#f3f8ff;text-shadow:0 0 10px #87c8ff}
#craft-stars .cs-switch button[aria-pressed=true]:after{content:"";height:1px;background:linear-gradient(90deg,transparent,#b3daff,transparent);position:absolute;bottom:3px;left:1%;width:98%}
#craft-stars .cs-switch button[aria-pressed=true]:before{content:"";position:absolute;width:5px;height:5px;background:#d9ebff;box-shadow:0 0 8px #a8cfff;transform:rotate(45deg);bottom:1px;left:calc(50% - 2.5px)}
#craft-stars .cs-switch button:focus-visible{outline:1px solid white;outline-offset:2px}
#craft-stars:has(.cs-note.flipped) .cs-switch{display:none}
#craft-stars.panned .cs-switch{text-shadow:0 1px 4px #020916;background:#030918b3}
@media(max-width:890px),(max-aspect-ratio:6/5){
 #craft-stars .cs-switch{left:50%;transform:translateX(-50%);top:17px}
 #craft-stars .cs-switch button{font-size:14px}
}
`;
  function mountLauncher(ui) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "gtidle-craft-launch";
    button.textContent = "合成";
    setHint(button, "合成中心（Shift+C）");
    button.setAttribute("aria-keyshortcuts", "Shift+C");
    let gtos;
    const place = () => {
      gtos = document.querySelector("#app .topbar .gtos-launch");
      button.classList.toggle("floating", !gtos);
      if (gtos) {
        if (button.parentElement !== gtos.parentElement) gtos.before(button);
      } else if (button.parentElement !== document.body) document.body.append(button);
    };
    place();
    const app = document.getElementById("app");
    new MutationObserver(() => {
      if (!button.isConnected || !gtos?.isConnected) place();
    }).observe(app ?? document.body, { childList: true, subtree: true });
    window.addEventListener("click", (e) => {
      if (e.target !== button) return;
      e.stopImmediatePropagation();
      ui.toggle();
    }, true);
  }
  function bindKeys(ui) {
    let pointer;
    window.addEventListener("pointermove", (e) => {
      pointer = { x: e.clientX, y: e.clientY };
    }, true);
    window.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.key === "Escape" && document.querySelector("#gt3d-popover:not([hidden])") || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open]")) return;
      const key2 = e.key.toLowerCase();
      const editing = e.target instanceof HTMLElement && (e.target.matches("input,select,textarea") || e.target.isContentEditable);
      if (ui.open && key2 === "escape") ui.escape();
      else if (editing) return;
      else if (e.shiftKey && key2 === "c") {
        if (!e.repeat) ui.toggle();
      } else if (ui.open && pointer && (key2 === "r" || key2 === "u")) {
        const target = document.elementFromPoint(pointer.x, pointer.y);
        if (!target?.closest("#gt3d-checklist")) return;
        const id = target.closest("[data-gt3d-item]")?.dataset.gt3dItem;
        if (id) ui.lookup(id, key2 === "u");
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  async function main() {
    const bridge = await waitForGtIdleBridge();
    if (!bridge || racing(bridge.Game) || document.getElementById("gt3d-checklist")) return;
    const style = document.createElement("style");
    style.textContent = CRAFT_CSS + STAR_CSS;
    document.head.append(style);
    const page = getPageWindow();
    const ui = new CraftingChecklistUI(bridge, () => !!page.__GTIDLE_MP_ADAPTER__?.getVisitingBanner?.());
    installCraftTooltip();
    mountLauncher(ui);
    bindKeys(ui);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", main, { once: true });
  else void main();
})();
