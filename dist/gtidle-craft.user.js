// ==UserScript==
// @name         放置格雷 GTIdle 合成中心
// @namespace    https://github.com/liooil/gtidle-3d/gtidle-craft
// @version      1.10.0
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
  function liveCraftRecipe(bridge, dim, id, batches2) {
    return runAction(bridge, dim, () => {
      if (!bridge.Game.craft) throw Error("当前版本不支持手动合成");
      bridge.Game.craft(id, batches2, dim);
    });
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
        const consumedFromStock = Math.max(0, owned - getVirtual(key));
        const totalNeeded = info.needed + consumedFromStock;
        const missing = info.needed;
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
    const max = g.craftMax(r.id, dim);
    return g.craftError(r, n, dim) || (!(max >= n) ? "材料或空间不足" : "");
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
    constructor(bridge, host, item, recipe, card, draft) {
      this.bridge = bridge;
      this.host = host;
      this.item = item;
      this.recipe = recipe;
      this.card = card;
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
      const key = focused?.getAttributeNames().find((k) => ["data-cs", "data-n", "data-batch", "data-facts", "data-machine", "data-plan", "data-bookmark-recipe"].includes(k));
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
      if (key && focused) this.el.querySelector(`[${key}="${CSS.escape(focused.getAttribute(key))}"]`)?.focus({ preventScroll: true });
    }
    submit(key) {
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
      if (device && key === "locate") {
        focusBoard2D(b, device.id);
        return;
      }
      if (device && key === "native" && b.factoryRecipePicker) {
        this.choosing = false;
        this.confirm = this.error = "";
        this.update();
        b.factoryRecipePicker(device.id, false, false, { recipe: r.id, batches: n });
        document.getElementById("dialog")?.addEventListener("close", () => this.host.refresh(), { once: true });
        return;
      }
      if (key !== (this.manual ? "make" : "order")) return;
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
      const max = manual ? Math.min(999, Game.craftMax?.(r.id, dim) || 0) : 0;
      const ids = manual ? [] : this.ids();
      const machines = ids.length;
      const reason = this.issue || (manual ? manualIssue(this.bridge, dim, r, n) : "");
      const status = manual ? reason ? issueLabel(reason) : `可做 ${max}` : machines ? `${machines} 台` : "无设备";
      const machine = manual ? "手工" : Game.recipeMachineLabel?.(r) || r.machine || "机器";
      const icon = manual ? "bench" : r.machine;
      const facts = recipeFacts(r);
      const full = manual ? `可合成 ${max} 批` : machines ? `${machines} 台设备可用` : "暂无可用设备";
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
        const nav = (key, text) => `<button data-cs="${key}-machine" aria-label="${key === "next" ? "下一" : "上一"}台机器">${text}</button>`;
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
      const context = this.step ? (this.binding.pinned ? "固定时 · " : "") + (this.binding.plan.targets.length > 1 ? "整单" : "计划") + " " + this.step + " 批 · 本次 " + n + " 批" : "自由制作";
      const receipt = receiptText(this.record);
      const detail = [...!this.card ? facts : [], ...tools, ...catalysts.map(([id, q]) => "保留 " + this.label(id) + " ×" + q)];
      return `${meta}
      <div class="ca-context">${context}${manual ? " · 本地可做 " + max + " 批" : ""}</div>
      ${!this.card ? '<div class="ca-available">本地可用 ' + escapeHtml(this.label(this.item)) + " " + this.owned(this.item) + this.unit(this.item) + (buffered ? " · 机器内 " + buffered + this.unit(this.item) : "") + "</div>" : ""}
      <div class="ca-flow"><div>${inputs.map(([id, count]) => this.slot(id, count * n, false)).join("") || "免原料"}</div>
        <strong>→</strong><div>${outputs.map(([id, count]) => this.slot(id, count * n, true)).join("")}</div></div>
      ${detail.length && !open ? `<div>${escapeHtml(detail.join(" · "))}</div>` : ""}
      <div class="ca-row ca-footer">
        <div class="ca-row ca-controls"><label><input type="number" min="1" max="999" value="${escapeHtml(this.raw)}" data-batch="${rid}" aria-label="批次"> 批</label>
          <div class="ca-row ca-presets">${presets}${manual ? `<button data-n="${max}" ${max ? "" : "disabled"}>最大</button>` : ""}</div>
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
  function starNote(b, host, dialog, current, shine, go, locate, refreshUsage) {
    const note = dialog.querySelector(".cs-note");
    const face = note.querySelector(".cs-face");
    const label = (id) => b.ITEMS[id]?.name || id;
    const game = b.Game;
    const btn = (key, text) => '<button data-cs="' + key + '">' + escapeHtml(text) + "</button>";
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
    let informed = false;
    let jump;
    let action;
    const drafts = /* @__PURE__ */ new WeakMap();
    let opener = "";
    function reset(restore = false) {
      if (restore && action?.draft && !action.expired) drafts.set(current(), action.draft);
      if (!restore && current()) drafts.delete(current());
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
      if (!host.entry || host.demand().pinned) return true;
      const plan = host.plan();
      const explicit = s.parent ? void 0 : s.recipe?.id;
      return pickRecipeForItem(b, s.id, plan, [...readBookmarks(b).savedRecipes], explicit).recipe?.id === s.recipe?.id;
    }
    const ready = (s) => !!s?.recipe && s.stop !== "cycle" && onRoute(s) && validRecipe(b, s.id, s.recipe) && !manualIssue(b, host.dim(), s.recipe, 1);
    function tick() {
      action?.update();
    }
    function preview() {
      const s = current(), r = s.recipe;
      if (!r || s.stop === "cycle" || !validRecipe(b, s.id, r) || host.visiting())
        return show([host.demand().stale ? STALE : "当前无法操作，请重新查看"]);
      if (!onRoute(s)) return show(["清单选方已变化，请重新打开星图"]);
      const dim = host.dim();
      let wasReady = false, saved = "";
      note.classList.add("flipped");
      face.hidden = false;
      face.innerHTML = title() + '<div class="cs-actions">' + btn("dismiss", "返回") + btn("lookup", "查看配方") + '</div><div class="cs-outcome"></div>';
      action = new RecipeAction(b, host, s.id, r, void 0, drafts.get(s));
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
        if (!host.entry && !informed || signature() !== saved) {
          if (reaches) lines.push(label(s.parent.id) + "现在可以做了");
          return outcome(lines);
        }
        const loss = after.targets.find((t) => !t.done && before.targets.some((x) => x.itemId === t.itemId && x.done));
        const enough = after.targets.find((t) => outputs.has(t.itemId) && t.done && before.targets.some((x) => x.itemId === t.itemId && !x.done));
        if (loss) lines.push(label(loss.itemId) + "已低于目标数量");
        else if (enough && enough.itemId !== s.id) lines.push(label(enough.itemId) + "现有 " + enough.owned + unit(enough.itemId));
        else if (reaches) lines.push(label(s.parent.id) + "现在可以做了");
        else {
          let root = s;
          while (root.parent) root = root.parent;
          const opportunity = (now = host.solve()) => newOpportunities(before, now, outputs, root.id).find((t2) => {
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
    function handle(key) {
      if (key === "dismiss") reset(true);
      else if (key === "preview") {
        opener = key;
        preview();
      } else if (key === "lookup") {
        const s = current();
        if (action && !action.expired) host.transfer(action);
        else if (s.recipe && drafts.has(s)) host.transfer({ item: s.id, recipe: s.recipe, draft: drafts.get(s) });
        return false;
      } else if (key === "jump") jump?.();
      else if (key === "relation") {
        opener = key;
        const s = current();
        informed = true;
        const plan = host.plan();
        const fact = relation(plan, host.solve(), s.id, s.recipe, s.material);
        if (host.demand().pinned) {
          fact.text = "固定时 · " + fact.text.replace("现有", "持有").replace(" · 已手动勾选", "") + (s.recipe && host.checked(s.recipe.id) ? " · 已手动勾选" : "");
        }
        const target = plan.targets.find((t) => t.itemId === s.id);
        const row = fact.row;
        jump = () => row && locate(row);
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
  const MAX_VISITS = 32768;
  const tau = Math.PI * 2;
  function starFavorites(star, marks) {
    return {
      item: marks.savedItems.has(star.id),
      recipe: !!star.recipe && marks.savedRecipes.has(star.recipe.id)
    };
  }
  function starPaths(s) {
    return s.parents.length ? s.parents.flatMap((p) => starPaths(p).map((path) => [...path, s])) : [[s]];
  }
  function choosePath(path) {
    for (let i = 1; i < path.length; i++) path[i].parent = path[i - 1];
  }
  function upstream(s, up) {
    while (up-- > 0 && s.parent) s = s.parent;
    return s;
  }
  function starTree(bridge, target, saved, route) {
    const strict = bridge.Game.state.settings?.strict;
    const manual = (r) => !r.castingOnly && isManualCraftRecipe(bridge, r);
    const cache = /* @__PURE__ */ new Map();
    const norm = (id) => bridge.Catalog?.itemId?.(id) ?? id;
    const savedIds = [...saved];
    const choices = /* @__PURE__ */ new Map();
    const inputCache = /* @__PURE__ */ new Map();
    function inputs(r) {
      let row = inputCache.get(r);
      if (!row) {
        row = Object.entries(recipeInputsMap(r, manual(r))).filter(([id, q]) => Number.isFinite(q) && q > 0 && !(route && bridge.ITEMS[id]?.tool));
        inputCache.set(r, row);
      }
      return row;
    }
    function choose(s, ancestors) {
      if (route) {
        const plan = route.plan;
        const explicit = s.parent ? void 0 : route.rootRecipe;
        const forced = explicit || plan.recipeOverrides[s.id];
        const choice = !explicit && choices.get(s.id) || pickRecipeForItem(bridge, s.id, plan, savedIds, explicit);
        if (!explicit) choices.set(s.id, choice);
        const fixed = explicit ? route.pin?.solved.steps.find((t) => t.recipeId === explicit && t.itemId === s.id)?.recipe : route.pin?.intermediate.get(s.id);
        const r2 = fixed ?? choice.recipe;
        if (!fixed && forced && r2?.id !== (bridge.Catalog?.recipeId?.(forced) ?? forced)) {
          s.boundary = "清单指定配方已不可用";
          return [];
        }
        if (!r2) {
          s.material = true;
          s.boundary = plan.stopItems.includes(s.id) ? "清单到此为止" : choice.candidates.length ? "清单未选方" : "底层原料";
          return [];
        }
        if (!fixed && strict && !r2.audited || !Number.isFinite(recipeOutputsMap(r2)[s.id])) {
          s.boundary = "当前配方不可用";
          return [];
        }
        s.recipe = r2;
        s.alternatives = Math.max(0, choice.candidates.length - 1);
        const n = Math.ceil(s.count / recipeOutputsMap(r2)[s.id]);
        return inputs(r2).map(([id, q]) => ({ id: norm(id), count: q * n }));
      }
      let rows = cache.get(s.id);
      if (!rows) {
        rows = orderRecipes(getCandidateRecipes(bridge, s.id).filter((r2) => (!strict || r2.audited) && Number.isFinite(recipeOutputsMap(r2)[s.id])), saved, false, manual);
        cache.set(s.id, rows);
      }
      ancestors.add(s.id);
      const r = s.recipe = rows.find((row) => !inputs(row).some(([id]) => ancestors.has(norm(id)))) ?? rows[0];
      if (!r) return [];
      s.alternatives = rows.length - 1;
      const batches2 = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
      return inputs(r).map(([id, n]) => ({ id: norm(id), count: batches2 * n }));
    }
    const visits = [];
    function visit(id, count, parent) {
      const depth = parent ? parent.depth + 1 : 0;
      const s = {
        id,
        index: -1,
        parent,
        parents: [],
        children: [],
        depth,
        count,
        alternatives: 0,
        x: 0,
        y: 0,
        angle: 0,
        radius: 0,
        size: 0,
        weight: 0
      };
      visits.push(s);
      return s;
    }
    function omit(s, id) {
      (s.omitted ??= []).push(id);
      s.stop ??= "limit";
    }
    function depthCut(s, id) {
      if (s.depth < rings.length - 1 && visits.length < MAX_VISITS) return false;
      s.depthLimit = s.depth >= rings.length - 1;
      omit(s, id);
      return true;
    }
    visit(norm(target), 1);
    for (const s of visits) {
      if (s.boundary) continue;
      const chain = [];
      for (let p = s.parent; p; p = p.parent) chain.push(p);
      const same = chain.find((p) => p.id === s.id);
      const children = same && !route ? [] : choose(s, new Set(chain.map((p) => p.id)));
      const loop = s.recipe && chain.find((p) => p.recipe?.id === s.recipe.id) || (same && !s.recipe ? same : void 0);
      if (loop && s.parent) {
        const up = chain.indexOf(loop);
        (s.parent.backs ??= []).push({ id: loop.id, up });
        for (const member of chain.slice(0, up + 1)) member.stop = "cycle";
        continue;
      }
      if (s.depth >= rings.length && s.parent) {
        s.parent.depthLimit = true;
        omit(s.parent, s.id);
        continue;
      }
      if (same) s.revisit = chain.indexOf(same) + 1;
      s.parent?.children.push(s);
      if (route && s.recipe?.catalysts) {
        for (const [key, amount] of Object.entries(s.recipe.catalysts)) {
          const id = norm(key), item = bridge.ITEMS[id];
          if (!(amount > 0) || item?.device || item?.container || children.some((c) => c.id === id)) continue;
          if (depthCut(s, id)) continue;
          const retained = visit(id, amount, s);
          retained.boundary = "配方保留";
          s.children.push(retained);
        }
      }
      for (const input of children) {
        const returning = s.depth >= rings.length - 1 && [s, ...chain].some((p) => p.id === input.id);
        if (returning && visits.length < MAX_VISITS || !depthCut(s, input.id))
          visit(input.id, input.count, s);
      }
    }
    const intern = /* @__PURE__ */ new Map(), nodes = [];
    for (let i = visits.length - 1; i >= 0; i--) {
      const s = visits[i];
      if (s.depth >= rings.length) continue;
      s.children = [...new Set(s.children.map((c) => nodes[c.index]))];
      const key = JSON.stringify([
        s.id,
        s.recipe?.id,
        s.boundary,
        s.material,
        s.stop,
        s.revisit,
        s.backs,
        s.depthLimit,
        s.omitted,
        s.children.map((c) => c.index)
      ]);
      let node = intern.get(key);
      if (!node) {
        node = s;
        node.index = nodes.length;
        intern.set(key, node);
        nodes.push(node);
      }
      node.count = s.count;
      s.index = node.index;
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
  let sky;
  let size = "";
  function paintSky(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio, 2, 3200 / Math.max(w, h));
    const key = [w, h, scale].join("/");
    if (!sky || size !== key) {
      sky = document.createElement("canvas");
      sky.width = w * scale;
      sky.height = h * scale;
      drawSky(sky.getContext("2d"), w, h, scale);
      size = key;
    }
    canvas.width = sky.width;
    canvas.height = sky.height;
    canvas.getContext("2d").drawImage(sky, 0, 0);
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
    const field = new Float32Array(65536);
    for (let i = 0; i < field.length; i++) field[i] = random();
    const at = (x, y) => field[(x & 255) + ((y & 255) << 8)];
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
  const footprint = (text = "") => Math.max(1.18, Math.min(1.88, 0.52 + text.length * 0.19));
  function arrangeStars(stars, readings = []) {
    const rings2 = [];
    for (const s of stars) (rings2[s.depth] ??= []).push(s);
    const tau2 = Math.PI * 2;
    if (stars.length <= 10) {
      const n = stars[0].children.length;
      for (const s of stars.slice(1)) {
        s.radius = s.depth === 1 ? 360 : 397;
        s.angle = -Math.PI / 2 + (s.index - 1 - (n === 3 ? 0.5 : 0)) * tau2 / n;
        if (s.depth > 1) {
          let best = -1;
          for (let k = 0; k <= 36; k++) for (const sign of [-1, 1]) {
            const angle = s.parent.angle + sign * k * tau2 / 72;
            const dist = Math.min(...stars.slice(0, s.index).map((p) => Math.hypot(Math.cos(angle) * s.radius - p.x, Math.sin(angle) * s.radius - p.y)));
            const score = Math.min(372, dist) - k * 0.8;
            if (score > best) {
              best = score;
              s.angle = angle;
            }
          }
        }
        s.x = Math.cos(s.angle) * s.radius;
        s.y = Math.sin(s.angle) * s.radius;
      }
      return;
    }
    for (const row of rings2.slice(1)) {
      const n = row.length;
      const central = row[0].depth === 1;
      const radius = central ? Math.max(150, row[0].radius) : row[0].radius;
      if (central) {
        for (const s of row) s.angle = 0.7 + ((s.angle - 0.7) % tau2 + tau2) % tau2;
        row.sort((a, b) => a.angle - b.angle);
        const spacing = Math.min(0.62, 4.5 / Math.max(1, n - 1));
        let next = 1.5;
        for (const [i, s] of row.entries()) {
          s.angle = Math.min(6 - (n - i - 1) * spacing, Math.max(next, s.angle));
          next = s.angle + spacing;
          s.radius = radius;
          s.x = Math.cos(s.angle) * radius;
          s.y = Math.sin(s.angle) * radius;
        }
        continue;
      }
      const gap = Math.min(tau2 / n, 2 * Math.asin(Math.min(1, 42 / radius)));
      row.sort((a, b) => a.angle - b.angle);
      const angles = row.map((s) => s.angle);
      let last = -Infinity;
      for (let i = -n; i < n; i++) {
        const j = (i + n) % n;
        last = Math.max(angles[j] + (i < 0 ? -tau2 : 0), last + gap);
        if (i < 0) continue;
        const s = row[j];
        s.angle = last;
        s.radius = radius;
        s.x = Math.cos(s.angle) * radius;
        s.y = Math.sin(s.angle) * radius;
      }
    }
    const pitch = Math.min(102, 818 / Math.sqrt(stars.length));
    const aspect = stars.map((_, i) => footprint(readings[i]));
    for (let pass = 0; pass < 48; pass++) {
      let moved = false;
      for (let i = 1; i < stars.length; i++) {
        const a = stars[i];
        for (let j = 0; j < i; j++) {
          const b = stars[j], dx = a.x - b.x, dy = a.y - b.y;
          const distance = Math.max(Math.abs(dx) / aspect[dx > 0 ? j : i], Math.abs(dy), 0.01);
          const gap = pitch * (j ? 1 : 1.85);
          if (distance >= gap - 0.05) continue;
          const push = (gap / distance - 1) * (j ? 0.51 : 1);
          a.x += dx * push;
          a.y += dy * push;
          if (j) {
            b.x -= dx * push;
            b.y -= dy * push;
          }
          moved = true;
        }
        const radius = Math.sqrt(a.x * a.x + a.y * a.y);
        if (radius > 516) {
          a.x *= 516 / radius;
          a.y *= 516 / radius;
        }
        a.x = Math.min(543 - pitch * (aspect[i] - 0.33), a.x);
        a.y = Math.min(505, a.y);
      }
      if (!moved) break;
    }
    for (const s of stars.slice(1)) {
      s.radius = Math.hypot(s.x, s.y);
      s.angle = Math.atan2(s.y, s.x);
    }
  }
  function starLayout(stars, readings = []) {
    const small = stars.length <= 10;
    const aspect = stars.map((_, i) => small ? 1.34 : footprint(readings[i]));
    const slots = stars.map((s) => ({
      icon: small ? s.depth ? 158 : 210 : Math.max(s.size, 35),
      right: 548 - s.x,
      bottom: 548 - s.y
    }));
    for (let i = 1; i < stars.length; i++) for (let j = 0; j < i; j++) {
      const dx = stars[i].x - stars[j].x, dy = stars[i].y - stars[j].y;
      const span = Math.max(Math.abs(dx) / aspect[dx > 0 ? j : i], Math.abs(dy));
      for (const k of [i, j]) slots[k].icon = Math.min(slots[k].icon, span * (small ? 0.86 : 0.59));
    }
    for (let i = 1; i < stars.length; i++) for (let j = 0; j < i; j++) {
      const dx = stars[i].x - stars[j].x, dy = stars[i].y - stars[j].y;
      if (Math.abs(dx) > Math.abs(dy) * aspect[dx > 0 ? j : i]) {
        const l = slots[dx > 0 ? j : i], r = slots[dx > 0 ? i : j];
        l.right = Math.min(l.right, Math.abs(dx) - r.icon * 0.51);
      } else {
        const t = slots[dy > 0 ? j : i], b = slots[dy > 0 ? i : j];
        t.bottom = Math.min(t.bottom, Math.abs(dy) - b.icon * 0.51);
      }
    }
    return slots;
  }
  function starInk(slot, scale, cap, font, length) {
    const size2 = Math.min(cap, slot.icon * scale);
    const height = Math.min(font, (slot.bottom * scale - size2 * 0.2) * 0.97);
    const width = (slot.right * scale - size2 * 0.1) * 0.94;
    return { size: size2, height, stretch: Math.min(1, width / (Math.max(1, length) * height * 0.58)) };
  }
  function starCaption(b, host, dialog, icon, solved, unreadable, readingFor, choose, locate) {
    const panel = dialog.querySelector(".cs-caption");
    const label = (id) => escapeHtml(b.ITEMS[id]?.name || id);
    const unit = (id) => b.ITEMS[id]?.fluid ? " mB" : "";
    const button = (key, text) => {
      const aria = key === "paths" ? ' aria-expanded="' + expanded + '"' : "";
      return '<button class="cs-inline" data-cs="' + key + '"' + aria + ">" + text + "</button>";
    };
    let selected, previewing, stale = false;
    let uses = false, previous = "";
    let paths2 = [], expanded = false;
    const portrait = (s, reading) => '<div class="cs-portrait">' + icon(s.id) + "</div><strong>" + label(s.id) + (reading ? ' <span class="cs-reading">' + readingMarkup(reading) + "</span>" : "") + unit(s.id) + "</strong>";
    function update() {
      const s = previewing ?? selected;
      const plan = solved(), r = s.recipe, id = s.id;
      const space = r && ["rocket", "launchPad"].includes(r.out);
      const manual = r && !space && !r.structure && !r.castingOnly && isManualCraftRecipe(b, r);
      const actionable = !previewing && r && !space && (manual || r.machine) && !host.visiting() && !stale && s.stop !== "cycle" && !r.structure && !r.castingOnly;
      const demand = host.demand();
      const target = plan?.targets.find((t) => t.itemId === id);
      const material = plan?.materials.find((m) => m.itemId === id && !m.isTool);
      const step = r && plan && demandStep(plan, id, r.id);
      let html = portrait(s, readingFor(s));
      const context = !plan ? "" : stale ? "选方已变，请重开" : (demand.pinned ? "固定时 · " : "") + escapeHtml(host.plan().name);
      const missing = target?.remaining ?? material?.missing;
      if (missing != null) html += "<div>" + (demand.pinned ? "固定时" : "清单") + "缺 " + missing + unit(id) + "</div>";
      if (step) {
        html += "<div>" + (host.plan().targets.length > 1 ? "整单" : "计划") + " " + step.batches + " 批</div>";
        const result = receiptText(demand.receipts.get(step.recipeId));
        if (result) html += "<div>" + escapeHtml(result) + "</div>";
      }
      if (context) html += '<div class="cs-context">' + context + "</div>";
      if (unreadable.has(id)) html += "<div>当前维度库存不可读</div>";
      if (s.revisit) html += "<div>回到 " + label(id) + "（换了配方）</div>";
      if (s.stop === "cycle") {
        html += "<div>配方回环";
        s.backs?.forEach((back, i) => {
          const text = "回到 " + label(back.id);
          html += " · " + (previewing || !back.up ? text : button("backlink-" + i, text + " ›"));
        });
        html += "</div>";
      }
      if (!previewing && paths2.length > 1) {
        const current = paths2.findIndex((path) => path.every((p, i) => !i || p.parent === path[i - 1]));
        html += "<div>" + button("paths", "来路 " + (current + 1) + "/" + paths2.length + (expanded ? " ⌃" : " ›")) + "</div>";
        if (expanded) html += '<div class="cs-paths" role="group" aria-label="切换来路">' + paths2.map((path, i) => '<button class="cs-inline" data-cs="via-' + i + '" aria-pressed="' + (i === current) + '">' + (i + 1) + " · " + path.slice(0, -1).map((p) => label(p.id)).join(" → ") + "</button>").join("") + "</div>";
      }
      if (r && s.stop !== "cycle") {
        const route = space ? "NASA 工作台 · 航天组装" : manual ? "手工" : escapeHtml(b.Game.recipeMachineLabel?.(r) || r.machine && b.ITEMS[r.machine]?.name || "加工");
        const output = recipeOutputsMap(r)[id];
        html += "<div>" + (actionable ? button("preview", route + (manual ? "合成 ›" : " · 下单 ›")) : route) + "</div>";
        const max = manual && !stale && b.Game.craftMax ? b.Game.craftMax(r.id, host.dim()) : 0;
        const known = manual && !stale && b.Game.craftMax && Number.isSafeInteger(max) && max >= 0;
        if (known && !demand.pinned) html += '<div class="cs-direct">本地可做 ' + max + " 批 · 产出 " + max * output + unit(id) + "</div>";
        const entries = (map, multiplier = 1) => Object.entries(map).filter(([, q]) => q > 0).map(([k, q]) => '<span aria-label="' + label(k) + " " + q * multiplier + unit(k) + '">' + icon(k) + q * multiplier + unit(k) + "</span>").join("");
        html += '<div class="cs-items">' + entries(recipeInputsMap(r, !!manual)) + " → " + entries(recipeOutputsMap(r)) + "</div>";
        for (const [tool, wear] of Object.entries(recipeToolsMap(r)))
          html += "<div>" + escapeHtml(b.Catalog?.toolLabel?.(tool) || tool) + " 耐久 −" + wear + "</div>";
        if (r.catalysts) html += '<div class="cs-items">保留 ' + entries(r.catalysts, 1) + "</div>";
        if (step && host.checked(step.recipeId)) html += "<div>清单已手动勾选</div>";
      }
      if (s.boundary) html += "<div>" + escapeHtml(s.boundary) + "</div>";
      if (s.omitted) html += "<div>" + (s.depthLimit ? "六层边界" : "星图容量边界") + " · 未展开 " + s.omitted.map(label).join("、") + "</div>";
      const machine = material?.machineOwned ?? (demand.pinned ? 0 : readMachineBufferStock(b, host.dim(), id));
      if (machine) html += "<div>" + (demand.pinned ? "固定时" : "") + "机器内 " + machine + unit(id) + "</div>";
      if (!previewing && plan && !stale) {
        const rows = plan.steps.flatMap((t) => t.inputs.filter((i) => i.itemId === id).map((i) => "<div>" + label(t.itemId) + "用 " + i.needed + unit(id) + "</div>"));
        if (rows.length) html += button("uses", "材料用途 " + (uses ? "⌃" : "›")) + (uses ? rows.join("") : "") + " ";
        else html += button("catalog-uses", "材料用途 ›") + " ";
      }
      if (!previewing && !plan) html += button("catalog-uses", "材料用途 ›") + " ";
      if (!previewing) html += button("relation", "看清单 ›");
      if (html === previous) return;
      const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.cs : "";
      const scroll = panel.querySelector(".cs-paths")?.scrollTop;
      panel.innerHTML = previous = html;
      if (scroll) panel.querySelector(".cs-paths")?.scrollTo(0, scroll);
      if (focused) panel.querySelector('[data-cs="' + focused + '"]')?.focus({ preventScroll: true });
    }
    return {
      show(s, changed) {
        if (selected !== s) paths2 = starPaths(s);
        selected = s;
        stale = changed;
        update();
      },
      reset() {
        previewing = void 0;
        uses = false;
        expanded = false;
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
      handle(key) {
        if (key === "paths") expanded = !expanded;
        else if (key.startsWith("via-")) choose(paths2[Number(key.slice(4))]);
        else if (key.startsWith("backlink-")) {
          locate(upstream(selected, selected.backs[Number(key.slice(9))].up));
          return true;
        } else if (key === "uses") uses = !uses;
        else return false;
        update();
        return true;
      }
    };
  }
  const round = Math.round;
  const turn = Math.PI * 2;
  const point = (r, a) => round(Math.cos(a) * r) + " " + round(Math.sin(a) * r);
  const edge = (p, s) => p.index + "/" + s.index;
  function orbits(stars) {
    let ticks = "";
    for (let i = 0; i < 360; i++) {
      const a = i * turn / 360;
      ticks += "M" + point(i % 15 ? i % 5 ? 532 : 527 : 520, a) + "L" + point(535, a);
    }
    const paths2 = stars.slice(1).flatMap((s) => s.parents.map((p) => {
      const gap = s.radius - p.radius;
      const d = p !== s.parents[0] ? "M" + point(p.radius, p.angle) + "Q" + point(
        Math.max(p.radius, s.radius) * 0.82,
        p.angle + Math.atan2(Math.sin(s.angle - p.angle), Math.cos(s.angle - p.angle)) / 2
      ) + " " + point(s.radius, s.angle) : "M" + point(p.radius, p.angle) + "C" + point(p.radius + gap * 0.6, p.depth ? p.angle : s.angle - 0.48) + " " + point(s.radius - gap * 0.48, s.angle - 0.07) + " " + point(s.radius, s.angle);
      return `<path data-ray="${s.index}" data-from="${p.index}" d="${d}" pathLength="1" stroke-width="${s.depth < 3 ? 2 : 1.5}" style="--delay:${delay(s) - 260}ms"/>`;
    })).join("");
    const rings2 = [...new Map(stars.map((s) => [s.depth, round(s.radius)])).values()].filter(Boolean);
    return `<svg class="cs-sky" viewBox="-550 -550 1100 1100" aria-hidden="true" fill="none">
    <g class="cs-orbits" stroke="#a9c1df">
      <circle r="94" opacity=".42" stroke-dasharray="1 5"/>
      <circle r="74" stroke="#d1e3ff" stroke-width="2" stroke-dasharray="41 8 4 8 8 86" opacity=".8"/>
      <circle r="80" stroke="#d1e3ff" stroke-dasharray="2 3 16 65"/>
      <path d="${ticks}" opacity=".49"/><circle r="518" opacity=".23"/>
      <circle r="540" opacity=".14"/><circle r="513" stroke-dasharray="2 10" opacity=".5"/>
      ${[.../* @__PURE__ */ new Set([...rings2, 86, 222, 371])].map((r) => `<circle r="${r}" opacity=".15"/>`).join("")}
      ${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${45 * i})">
        <path d="M-7 -517L0 -528L7 -517L0 -506Z" fill="#0a2034" stroke="#9acbd7"/>
        <path d="M0 -521V-513 M-3 -517H3" stroke="#fff"/>
        <path d="M0 -495V-65" opacity=".12" stroke-dasharray="2 9"/>
      </g>`).join("")}
      ${stars[0].children.map((s) => `<g stroke="#9fbde7" opacity=".62" transform="rotate(${s.angle * 360 / turn})">
        <circle r="518" stroke-width="3" stroke-dasharray="104 4000" stroke-dashoffset="52"/>
        <circle cx="518" r="4" fill="white"/>
      </g>`).join("")}
    </g><g class="cs-rays">${paths2}</g>
    <g class="cs-dust">${stars.slice(1).map((s) => {
      const r = s.radius + s.size / 2 + 6;
      return `<path stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 5 0.1 7" d="M${point(r, s.angle)}L${point(r + 15, s.angle + 0.012)}"/>`;
    }).join("")}</g>
  </svg>`;
  }
  const delay = (s) => s.depth ? 225 + s.depth * 242 + s.index % 8 * 17 : 0;
  const view = (id) => ({ id, selected: 0, zoom: 1, x: 0, y: 0 });
  function openStarMap(bridge, target, trigger, host, leave) {
    const dialog = document.createElement("dialog");
    dialog.id = "craft-stars";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "cs-title");
    dialog.setAttribute("aria-description", "左右逐星选择，上下沿枝移动，共享星可在星注切换来路，回车换中心，退格返回。WASD 平移，滚轮缩放，0 复位。");
    const action = (key, label2, text = label2) => `<button type="button" data-cs="${key}" ${text === label2 ? "" : hint(label2)}>${text}</button>`;
    dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="cs-window"><div class="cs-stage"><div class="cs-world"></div></div></div>
    <div class="cs-title" id="cs-title">✧ 合成星图</div>
    <div class="cs-trail">${action("back", "上一颗", "← 上一颗")}${action("home", "回到原目标", "起点")}</div>
    <div class="cs-exit">${action("skip", "跳过展开")}${action("close", "关闭星图", glyph("remove"))}</div>

    <div class="cs-note"><div class="cs-lock" role="status"></div><div class="cs-caption" aria-live="polite"></div>
      <div class="cs-face" hidden></div><div class="cs-pins">
        <button type="button" class="cs-crown"></button>
        <button type="button" class="cs-ribbon"></button>
      </div>
      <div class="cs-actions">${action("root", "以此为中心")}${action("lookup", "查看配方")}</div>
    </div>
    <div class="cs-nav">${action("prev", "上一星", "‹")}${action("next", "下一星", "›")}</div>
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
    const trail = [];
    let marks = readBookmarks(bridge);
    let state = view(target);
    state.recipe = trigger.dataset.rid;
    const pin = host.pin;
    if (pin) el(".cs-lock").textContent = pin.stale ? STALE : "已固定 · 解锁后可修改计划";
    let stars = [], buttons;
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
      if (routes.get(stars) === stamp) return true;
      const plan = host.plan(), saved = [...marks.savedRecipes];
      const explicit = rootRecipe();
      for (const s of stars) {
        if (!s.recipe && !s.material) continue;
        const choice = pickRecipeForItem(bridge, s.id, plan, saved, s.parent ? void 0 : explicit);
        if (choice.recipe?.id !== s.recipe?.id) return false;
      }
      routes.set(stars, stamp);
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
      (path) => {
        choosePath(path);
        trace(stars[state.selected]);
      },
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
      const reader = planned ? void 0 : bridge.Game.craftQuantityReader?.(host.dim());
      const cache = /* @__PURE__ */ new Map();
      const previousUnreadable = new Set(unreadable);
      unreadable.clear();
      let resize2 = false;
      for (const s of stars) {
        if (!cache.has(s.id)) cache.set(s.id, planned ? demandOwned(latest, s.id) : reader?.owned(s.id) ?? bridge.Game.count?.(s.id, host.dim()));
        const value = cache.get(s.id);
        const unknown = (!planned || need.has(s.id)) && (value == null || !Number.isFinite(value) || value < 0);
        const changed = unknown !== previousUnreadable.has(s.id);
        if (unknown) unreadable.add(s.id);
        const ratio = planned && !need.has(s.id) ? "" : starReading(value, need.get(s.id));
        const old = ratios[s.index];
        if (old === ratio && !changed) continue;
        ratios[s.index] = ratio;
        if (!initial) {
          writeReading(s, ratio);
          markStar(s);
          resize2 ||= old.length !== ratio.length;
        }
      }
      if (resize2) {
        const previous = diameter;
        layout();
        state.x *= diameter / previous;
        state.y *= diameter / previous;
        move();
      }
      if (!initial) updateCaption();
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
        if (!pin) {
          if (planned) solve();
          else refreshRatios();
        }
      } },
      dialog,
      () => stars[state.selected],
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
      preview();
      settle();
      if (face.active()) face.reset(true);
      if (!document.hidden) {
        refreshBookmarks();
        if (planned) solve();
        else refreshRatios();
      }
    }
    function close(id, locate, uses) {
      if (!dialog.isConnected) return;
      settle();
      cancelAnimationFrame(skyFrame);
      window.clearTimeout(skyTimer);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", settle);
      dialog.close();
      dialog.remove();
      trigger.focus({ preventScroll: true });
      face.reset();
      leave(id, locate, uses);
    }
    let disc = 0, diameter = 0, slots;
    function layout() {
      const small = stars.length <= 10;
      diameter = disc * state.zoom;
      const font = small ? disc >= 600 ? 19 : 16 : Math.min(15, Math.max(9, diameter * 0.018));
      world.style.width = world.style.height = diameter + "px";
      buttons.forEach((b, i) => {
        const s = stars[i];
        const cap = small ? s.depth ? 96 : 124 : Math.max(38, Math.min(90, s.size));
        const { size: size2, height, stretch } = starInk(slots[i], diameter / 1100, cap, font, ratios[i].length);
        const px = size2 + "px";
        if (b.style.width !== px) b.style.width = b.style.height = px;
        if (ratios[i]) {
          b.style.fontSize = height + "px";
          b.style.setProperty("--stretch", String(stretch));
        }
      });
      dialog.classList.toggle("dense", diameter > 1100);
    }
    function move() {
      const away = !!state.x || !!state.y || state.zoom > 1;
      dialog.classList.toggle("panned", away);
      world.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px)`;
    }
    function resetView() {
      preview();
      settle();
      Object.assign(state, { x: 0, y: 0, zoom: 1 });
      layout();
      move();
      updateCaption();
    }
    function scheduleSky() {
      disc = stage.clientWidth;
      cancelAnimationFrame(skyFrame);
      window.clearTimeout(skyTimer);
      skyFrame = requestAnimationFrame(() => {
        skyTimer = window.setTimeout(() => paintSky(el("canvas")), 0);
      });
    }
    function resize() {
      preview();
      stopZoom();
      const previous = diameter;
      scheduleSky();
      layout();
      state.x *= diameter / previous;
      state.y *= diameter / previous;
      move();
      updateCaption();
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
      layout();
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
      const inventory = planned && !need ? "计划外" : (pin ? "固定时" : "") + (unreadable.has(s.id) ? "库存不可读" : "拥有 " + (owned || "0") + unit(s.id));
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
    function select(s) {
      extinguish();
      face.reset();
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
      el("[data-cs=root]").hidden = !s.parent || s.id === stars[0].id;
      showPins(s);
    }
    let automatic = false;
    function center(s) {
      const width = ratios[s.index].length * (stars.length <= 10 ? 13 : 10);
      state.x = -s.x * diameter / 1100 - Math.max(0, width + 16 - disc * 0.43);
      state.y = -s.y * diameter / 1100;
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
    function draw(grow, previous) {
      settle();
      if (planned && (!latest || solvedRoute !== recipeStamp() || (previous || trail.length) && host.stockChanged())) {
        latest = host.solve();
        solvedRoute = recipeStamp();
      }
      stars = previous ?? starTree(bridge, state.id, pin ? new Set(pin.saved) : marks.savedRecipes, planned ? {
        plan: host.plan(),
        pin,
        rootRecipe: rootRecipe(),
        need: quantities(latest)
      } : void 0);
      for (const k of ["prev", "next"]) el("[data-cs=" + k + "]").hidden = stars.length <= 1;
      if (planned && !previous) routes.set(stars, recipeStamp());
      ratios = [];
      refreshRatios(true);
      if (!previous) arrangeStars(stars, ratios);
      slots = starLayout(stars, ratios);
      el(".cs-trail").hidden = !trail.length;
      world.innerHTML = orbits(stars) + stars.map((s) => `<button type="button" data-star="${s.index}" data-depth="${s.depth}" tabindex="-1"
      style="--delay:${delay(s)}ms;left:${50 + s.x / 11}%;top:${50 + s.y / 11}%">${icon(s.id)}${ratios[s.index] ? '<span class="cs-ratio" aria-hidden="true">' + readingMarkup(ratios[s.index]) + "</span>" : ""}</button>`).join("");
      buttons = [...world.querySelectorAll("button")];
      rays.clear();
      lit.clear();
      for (const ray of world.querySelectorAll("[data-ray]"))
        rays.set(ray.dataset.from + "/" + ray.dataset.ray, ray);
      traced.clear();
      layout();
      stars.forEach(markStar);
      select(stars[state.selected]);
      move();
      if (grow && !motion.matches && !document.hidden) growStars();
    }
    function travel(s, destination) {
      if (!destination && stars[0].id === s.id) return;
      trail.push({ view: state, stars });
      state = view(destination?.id ?? s.id);
      if (!destination) state.recipe = s.recipe?.id;
      draw(true);
      focusStar(stars[0], true);
    }
    function back(home = false) {
      if (!trail.length) return;
      const previous = home ? trail[0] : trail[trail.length - 1];
      state = previous.view;
      trail.length = home ? 0 : trail.length - 1;
      draw(false, previous.stars);
      focusStar(stars[state.selected], true);
    }
    dialog.oncancel = (e) => {
      e.preventDefault();
      if (face.active()) face.reset(true);
      else close();
    };
    dialog.onclose = () => close();
    dialog.onkeydown = (e) => {
      e.stopPropagation();
      if (e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLInputElement && e.key !== "Escape") return;
      preview();
      const key = e.key.toLowerCase(), s = stars[state.selected];
      if (e.repeat && (key === "enter" || key === " ")) {
        e.preventDefault();
        return;
      }
      if (key === "escape") {
        if (face.active()) face.reset(true);
        else close();
      } else if (key === "backspace") back();
      else if (key === "0") resetView();
      else if (["w", "a", "s", "d"].includes(key)) {
        state.x += (Number(key === "a") - Number(key === "d")) * 60;
        state.y += (Number(key === "w") - Number(key === "s")) * 60;
        move();
      } else if (key.startsWith("arrow") && e.target.closest(".cs-lines")) return;
      else if (key.startsWith("arrow")) {
        settle();
        const step = key === "arrowleft" ? -1 : 1;
        if (key === "arrowdown" && s.children.length) s.children[0].parent = s;
        focusStar(key === "arrowup" ? s.parent || s : key === "arrowdown" ? s.children[0] || s : stars[(s.index + step + stars.length) % stars.length]);
      } else if (key === "enter" && world.contains(document.activeElement)) {
        if (s.parent) travel(s);
        else {
          settle();
          select(s);
        }
      } else if (key !== "tab") return;
      else {
        settle();
        const all = [...dialog.querySelectorAll("button:not(:disabled),.cs-lines[tabindex]")].filter((b) => b.tabIndex >= 0 && b.getClientRects().length);
        const i = all.indexOf(document.activeElement);
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      }
      e.preventDefault();
      if (key !== "enter") settle();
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
      if (!e.deltaY || e.target.closest(".cs-note")) return;
      e.preventDefault();
      e.stopPropagation();
      preview();
      const r = stage.getBoundingClientRect();
      zoom(Math.exp(-Math.sign(e.deltaY) * Math.min(1, Math.abs(e.deltaY) / (e.deltaMode ? 3 : 100)) * 0.168), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    let drag;
    let moved = false;
    dialog.onpointerdown = (e) => {
      moved = false;
      if (e.button || !e.isPrimary || e.target.closest("button:not([data-star]),.cs-note")) return;
      settle();
      if (starAt(e.target)) e.preventDefault();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: state.x, oy: state.y };
    };
    dialog.onpointermove = (e) => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      preview();
      moved = true;
      dialog.setPointerCapture(e.pointerId);
      state.x = drag.ox + dx;
      state.y = drag.oy + dy;
      move();
    };
    dialog.onpointerup = dialog.onpointercancel = () => {
      drag = void 0;
    };
    dialog.onclick = (e) => {
      const b = e.target.closest("button");
      if (b?.matches("[data-bookmark-item],[data-bookmark-recipe]")) return;
      e.stopPropagation();
      if (moved && e.detail) return;
      if (!b) {
        if (face.active() && !e.target.closest(".cs-note")) face.reset(true);
        return;
      }
      if (dialog.classList.contains("growing") && (b.matches("[data-star]") || b.closest(".cs-note"))) settle();
      if (face.handle(b.dataset.cs || "")) return;
      if (caption.handle(b.dataset.cs || "")) return;
      const s = stars[state.selected];
      if (b.dataset.star) {
        const target2 = stars[Number(b.dataset.star)];
        if (face.active() || target2 !== s) select(target2);
        focusStar(target2, true);
      }
      switch (b.dataset.cs) {
        case "prev":
        case "next":
          settle();
          focusStar(stars[(state.selected + (b.dataset.cs === "next" ? 1 : -1) + stars.length) % stars.length]);
          break;
        case "close":
          close();
          break;
        case "skip":
          settle();
          focusStar(s);
          break;
        case "back":
          back();
          break;
        case "home":
          back(true);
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
    return { close, tick(force) {
      if (!pin && initialDim !== host.dim() || gameState !== bridge.Game.state || !host.bound() || planId !== host.plan().id) return close();
      if (pin?.stale && el(".cs-lock").textContent !== STALE) el(".cs-lock").textContent = STALE;
      if (force && !pin) refreshBookmarks();
      face.tick();
      if (document.hidden || dialog.classList.contains("growing") || performance.now() < nextPoll) return;
      nextPoll = performance.now() + 1400;
      if (!pin && JSON.stringify(host.plan()) !== planStamp) return close();
      if (!pin) refreshBookmarks();
      if (!planned) refreshRatios();
      else if (!pin && (solvedRoute !== recipeStamp() || host.stockChanged())) solve();
      else if (!face.active()) caption.update();
    } };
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
        const message = destructive ? "" : !name ? "请输入计划名称" : [...name].length > 32 ? "计划名称最多 32 个字符" : names.has(name) ? "已有同名计划，请换个名称" : "";
        error.textContent = message;
        input.setAttribute("aria-invalid", String(!!message));
        accept.disabled = !!message;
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
    constructor(bridge, field, catalog) {
      this.bridge = bridge;
      this.field = field;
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
        if (stock && Game.state.mode !== "sandbox" && Object.entries(r.input ?? {}).some(([key, n]) => stock.owned(key) < n)) return false;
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
      for (const [key, value] of this.watch.accessible)
        if (!Object.is(reader?.owned(key) ?? this.bridge.Game.count?.(key, dim), value)) return true;
      for (const [key, value] of this.watch.total)
        if (readLiveStock(this.bridge, dim, key, reader) !== value) return true;
      return false;
    }
    actionHost = {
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
    feedback(message, ok) {
      const el = this.rootEl.querySelector(".gt3d-feedback");
      el.textContent = message;
      el.classList.toggle("ca-lack", !ok);
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = window.setTimeout(() => {
        el.textContent = "";
      }, 3500);
      this.bridge.notify?.(message);
    }
    escape() {
      if (this.controls.closeMenu(true)) return;
      if (this.atlas.group.close(true)) return;
      if (this.pickerOverlayEl.classList.contains("open")) this.closePicker();
      else if (this.addDropEl.classList.contains("open")) this.addDropEl.classList.remove("open");
      else if (this.rowAction) this.toggleAction(this.rowAction.recipe.id);
      else this.toggle(false);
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
        if (alert) alert.textContent = this.pin.stale ? STALE : UNPIN;
        else this.feedback(this.pin.stale ? STALE : UNPIN, false);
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
      if (this.stars) return;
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
      }, (lookup, locate, uses) => {
        this.stars = void 0;
        if (!this.open) return;
        if (lookup) {
          this.lookup(lookup, !!uses);
          this.rootEl.querySelector("[data-starmap]")?.focus({ preventScroll: true });
          return;
        }
        if (locate) {
          if (this.view !== "plan") this.setView("plan");
          if (locate.kind === "step" && locate.recipe) this.expandedStepFeeds.add(locate.recipe);
          if (locate.kind === "material") {
            this.sections.set(this.mini + "materials", true);
            this.showStock = this.showOkMats = true;
          }
          if (locate.kind === "target") this.sections.set(this.mini + "targets", true);
        }
        this.refresh(true);
        if (this.view !== "plan") return;
        let focus;
        if (locate) {
          focus = buttons().find((b) => b.dataset.sky === locate.kind && (locate.kind === "step" ? b.dataset.rid === locate.recipe : b.dataset.item === locate.id));
          if (!focus && locate.kind === "material") focus = body.querySelector("[data-section=materials]") ?? void 0;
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
        if (!this.pin && !locate && entry && this.lastSolved && produced.size && snapshot === JSON.stringify(this.activePlan)) {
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
      const section = (key, label, preview2 = "") => {
        const open = this.isExpanded(key);
        return `<button class="ca-section" data-section="${key}" aria-expanded="${open}">${label}${open ? "" : preview2}${glyph("down")}</button>`;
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
    isExpanded(key) {
      return this.sections.get(this.mini + key) ?? (!this.mini && key !== "byproducts");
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
      const key = e.target.closest("[data-section]")?.dataset.section;
      if (key) {
        this.sections.set(this.mini + key, !this.isExpanded(key));
        this.refresh(true);
        this.bodyEl.querySelector('[data-section="' + key + '"]')?.focus({ preventScroll: true });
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
      for (let round2 = 0; round2 < 16; round2++) {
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
    const clamp = (value, limit) => Math.max(margin, Math.min(value, limit - margin));
    const below = bottom + 12;
    return {
      left: clamp(x, viewportWidth - width),
      top: clamp(below + height + margin <= viewportHeight ? below : top - height - 12, viewportHeight - height)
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
  border:0; border-radius:0; box-shadow:none; overflow:clip; overscroll-behavior:none; touch-action:none;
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
#craft-stars .cs-window { position:absolute; inset:0; overflow:clip; }
#craft-stars .cs-stage {
  position:absolute; left:50%; top:49%; width:var(--disc); height:var(--disc);
  transform:translate(-50%,-50%); cursor:grab;
}
#craft-stars .cs-stage:active { cursor:grabbing; }
#craft-stars .cs-world { width:1100px; height:1100px; position:absolute; left:50%; top:50%; }
#craft-stars .cs-sky { width:100%; height:100%; overflow:visible; }
#craft-stars .cs-dust { opacity:.6; stroke:#97afd5; }
#craft-stars .cs-rays [data-ray] { stroke:#96b4de; opacity:.76; }
#craft-stars .cs-rays:has(.lit) [data-ray]:not(.lit) { opacity:.56; }
#craft-stars .cs-rays [data-ray].lit {
  stroke:var(--trace); opacity:1; stroke-width:2.35px;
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
#craft-stars .cs-title, #craft-stars .cs-trail, #craft-stars .cs-exit, #craft-stars [data-cs=reset],
#craft-stars .cs-note {
  position:absolute; text-shadow:0 2px 6px #020920;
}
#craft-stars .cs-title { left:var(--pad); top:5%; pointer-events:none; max-width:37%; }
#craft-stars .cs-trail, #craft-stars .cs-exit, #craft-stars .cs-actions {
  display:flex; align-items:center; gap:10px;
}
#craft-stars .cs-trail { top:17%; left:var(--pad); }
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
  #craft-stars.growing .cs-orbits { animation:cs-orbit 1.55s ease-out backwards; transform-origin:center; }
  #craft-stars.growing .cs-rays path { stroke-dasharray:1; animation:cs-beam .52s var(--delay) ease-out backwards; }
  #craft-stars.growing :is(.cs-note) { animation:cs-arrive .85s .65s backwards; }
  #craft-stars.growing .cs-dust { animation:cs-arrive .52s 1.62s backwards; }
  #craft-stars.priming .cs-sky, #craft-stars.priming [data-star]:not([data-star="0"]) { display:none; }
  #craft-stars.priming :is([data-star],.cs-note) { animation:none; opacity:0; }
}
@keyframes cs-bloom {
  from { opacity:0; transform:translate(-50%,-50%) scale(.18); }
  70% { opacity:1; transform:translate(-50%,-50%) scale(1.1); }
}
@keyframes cs-orbit { from { opacity:0; transform:rotate(-18deg) scale(.55); } }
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
  #craft-stars .cs-trail { top:16px; left:36%; gap:3px; }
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
  #craft-stars .cs-trail { top:20%; left:var(--pad); display:grid; }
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
#craft-stars .cs-paths { max-height:min(24vh,185px); overflow:auto; overscroll-behavior:contain; }
#craft-stars .cs-paths button.cs-inline { display:block; width:100%; text-align:left; border-radius:3px; padding:6px; line-height:1.45; }
#craft-stars .cs-paths button[aria-pressed=true] { color:#53efff; box-shadow:inset 2px 0 currentColor; }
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
#craft-stars.panned [data-cs]:not(.cs-inline) { background-color:#08182e; }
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
#craft-stars.dense .cs-sky :is(path,circle) { vector-effect:non-scaling-stroke; }
#craft-stars .cs-note { max-height:76dvh; overflow:auto; touch-action:pan-y; scrollbar-width:thin; }
#craft-stars .cs-portrait { width:74px; margin:22px auto; }
#craft-stars .cs-reading { color:var(--ink); font:500 16px/1.3 "Segoe UI",sans-serif; }
#craft-stars .cs-direct { color:#effaff; }
#craft-stars button.cs-inline { min-height:30px; padding-inline:4px; }
#craft-stars .cs-items { display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:6px; color:white; }
#craft-stars .cs-items span { display:flex; align-items:center; gap:3px; }
#craft-stars .cs-items span :is(img,svg) { width:21px; height:21px; }
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .cs-title { letter-spacing:2px; font-size:17px; }
  #craft-stars .cs-nav { bottom:14px; left:3%; gap:1px; }
  #craft-stars .cs-nav button, #craft-stars .cs-trail button { padding:4px 8px; }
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
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || document.querySelector("dialog[open]")) return;
      const key = e.key.toLowerCase();
      const editing = e.target instanceof HTMLElement && (e.target.matches("input,select,textarea") || e.target.isContentEditable);
      if (ui.open && key === "escape") ui.escape();
      else if (editing) return;
      else if (e.shiftKey && key === "c") {
        if (!e.repeat) ui.toggle();
      } else if (ui.open && pointer && (key === "r" || key === "u")) {
        const target = document.elementFromPoint(pointer.x, pointer.y);
        if (!target?.closest("#gt3d-checklist")) return;
        const id = target.closest("[data-gt3d-item]")?.dataset.gt3dItem;
        if (id) ui.lookup(id, key === "u");
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  async function main() {
    const bridge = await waitForGtIdleBridge();
    if (!bridge || document.getElementById("gt3d-checklist")) return;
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
