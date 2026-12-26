import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';

export interface PlanTarget {
  itemId: string;
  qty: number;
  /** 可选：显式指定该目标的首选配方 ID（如从 2D 配方卡点击「+清单」带入） */
  recipeId?: string;
}

/** 一份命名合成计划（持久化在 localStorage，数据结构预留给阶段 2 速率规划器） */
export interface CraftingPlanSpec {
  id: string;
  name: string;
  targets: PlanTarget[];
  /** 玩家在本计划里为特定物品手动选定的配方 ID */
  recipeOverrides: Record<string, string>;
  /** 视为底层原料（不再继续展开）的物品 ID 列表 */
  stopItems: string[];
  /** 手动勾选完成的步骤（按 recipeId 记录，辅助追踪非库存型工序） */
  checkedSteps: string[];
  /** 是否扣除当前维度已有库存（默认 true） */
  deductStock: boolean;
}

export interface MaterialSummaryRow {
  itemId: string;
  isFluid: boolean;
  isTool: boolean;
  /** 若 isTool=true，记录工具类别（如 hammer / wrench） */
  toolKind?: string;
  /** 计划总共需要数量（或耐久） */
  needed: number;
  /** 当前维度已拥有可用数量（含背包/容器 + 机器内部缓存） */
  owned: number;
  /** 其中存放在机器内部缓存（fluid buffer / itemBuffer.out）中的数量 */
  machineOwned: number;
  /** 扣除库存后还缺多少（0 表示已备齐） */
  missing: number;
  /** 该物品是否有可选配方可以继续展开 */
  expandable: boolean;
  /** 可选配方数 */
  recipeCount: number;
  /** 是否被玩家显式标记为“视为底层原料” */
  stopped: boolean;
  /** 存放该物品/流体的本维度建筑 ID 列表（用于查找库存） */
  stockNodeIds: string[];
}

export interface ChecklistStep {
  recipeId: string;
  recipe: GtIdleRecipe;
  itemId: string;
  /** 本计划中该工序需要执行的总批数 */
  batches: number;
  /** 本工序总产出数量 */
  outputQty: number;
  /** 产物在当前维度的实时已有库存（便于直观看到进度） */
  ownedOutput: number;
  /** 本步骤的实时状态 */
  status: 'done' | 'ready' | 'machine' | 'blocked';
  /** 是否是可直接一键手搓的配方（Game.isAutoCraftRecipe） */
  isManual: boolean;
  /** 是否可立即点击手搓（isManual 且当前可直接 craftMax >= 1） */
  canCraftNow: boolean;
  /** 当前立即可手搓的最大批数 */
  craftableBatches: number;
  /** 所需原料明细（按本步总批数展开） */
  inputs: { itemId: string; needed: number; owned: number; isFluid: boolean }[];
  /** 机器名称（手工配方显示“工作台 / 手工”） */
  machineLabel: string;
  /** 本维度已部署且可运行该配方的机器 ID 列表（按同配方在运行 / 空闲优先） */
  deployedMachineIds: string[];
  /** 该产物全部可用配方数（用于展示“换配方”按钮） */
  altRecipeCount: number;
  /** 拓扑层级（0 = 最底层，越高越接近最终目标） */
  depth: number;
  /** 是否被玩家手动勾选 */
  manualChecked: boolean;
}

export interface SolvedChecklist {
  dim: string;
  deductStock: boolean;
  /** 目标完成进度摘要 */
  targets: { itemId: string; targetQty: number; owned: number; remaining: number; done: boolean; recipeId?: string }[];
  /** 底层原料汇总（缺料排前，已备齐排后） */
  materials: MaterialSummaryRow[];
  /** 自底向上拓扑排序的工序列表 */
  steps: ChecklistStep[];
  /** 副产物汇总 */
  byproducts: { itemId: string; qty: number; isFluid: boolean }[];
  /** 汇总计数 */
  counts: { totalSteps: number; doneSteps: number; readyManualSteps: number; machineSteps: number; missingMaterials: number };
}

export function isManualCraftRecipe(bridge: Pick<GtIdleLiveBridge, 'Game'>, r: GtIdleRecipe | undefined): boolean {
  if (!r) return false;
  if (typeof bridge.Game.isAutoCraftRecipe === 'function') {
    return !!bridge.Game.isAutoCraftRecipe(r);
  }
  return !r.buildingOnly && !r.machine && !r.eu && !r.steam && !r.fuelTicks && !r.cauldronCraft && !r.structure && !['rocket', 'launchPad'].includes(r.out);
}

export function recipeOutputsMap(r: GtIdleRecipe): Record<string, number> {
  if (r.outputs && Object.keys(r.outputs).length > 0) return r.outputs;
  return r.out ? { [r.out]: r.n || 1 } : {};
}

export function recipeInputsMap(r: GtIdleRecipe, manual: boolean): Record<string, number> {
  return (manual ? r.input : (r.catalogInput || r.input)) ?? {};
}

export function recipeToolsMap(r: GtIdleRecipe): Record<string, number> {
  const out: Record<string, number> = {};
  if (r.tool) out[r.tool] = (out[r.tool] ?? 0) + (r.wear || 1);
  for (const [k, v] of Object.entries(r.tools ?? {})) {
    if (v > 0) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

/** 获取合法产出配方，保留原版 Catalog 或后备配方表的候选顺序。 */
export function getCandidateRecipes(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID' | 'RECIPES' | 'Catalog'>,
  itemId: string,
): GtIdleRecipe[] {
  const normId = bridge.Catalog?.itemId ? bridge.Catalog.itemId(itemId) : itemId;
  let rows: GtIdleRecipe[] = [];
  if (bridge.Catalog?.recipes) {
    rows = [...bridge.Catalog.recipes(normId, 'makes')];
  } else {
    const all = bridge.RECIPES ?? Object.values(bridge.RECIPE_BY_ID ?? {});
    rows = all.filter(r => {
      const outs = recipeOutputsMap(r);
      return (outs[normId] ?? 0) > 0;
    });
  }
  const strict = !!(bridge.Game.state as { settings?: { strict?: boolean } }).settings?.strict;
  return rows.filter(r => {
    if (!r || r.blocked || r.buildingOnly) return false;
    if (strict && r.audited === false) return false;
    const outs = recipeOutputsMap(r);
    return (outs[normId] ?? 0) > 0;
  });
}

/** 读取原版已收藏的配方 ID 列表（规范化别名） */
export function getBookmarkedRecipeIds(bridge: Pick<GtIdleLiveBridge, 'Game' | 'Catalog'>): string[] {
  const bm = (bridge.Game.state as { bookmarks?: { recipes?: string[] } }).bookmarks?.recipes ?? [];
  return bm.map(id => (bridge.Catalog?.recipeId ? bridge.Catalog.recipeId(id) : id));
}

/** 统计当前维度已部署机器内部缓存里的某物品/流体总量（流体统计 buffer+fluids；物品统计输出格 itemBuffer.out） */
export function readMachineBufferStock(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>,
  dim: string,
  itemId: string,
): number {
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

/** 读取本维度某物品的当前可用库存（含背包 + 本维度箱子/抽屉/储罐 + 机器内部缓存；工具读耐久） */
export function readLiveStock(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'Catalog'>,
  dim: string,
  itemId: string,
  qtyReader?: { owned: (id: string) => number; wear: (id: string) => number } | null,
): number {
  const def = bridge.ITEMS[itemId];
  if (!def) return 0;
  if (def.tool) {
    if (qtyReader) return Math.max(0, qtyReader.wear(itemId) || 0);
    const tools = (bridge.Game.state as { tools?: Record<string, number> }).tools;
    return Math.max(0, tools?.[itemId] ?? 0);
  }
  let base = 0;
  if (qtyReader) {
    base = Math.max(0, qtyReader.owned(itemId) || 0);
  } else if (typeof bridge.Game.count === 'function') {
    try { base = Math.max(0, bridge.Game.count(itemId, dim) || 0); } catch {}
  } else {
    const st = bridge.Game.state as { inventory?: Record<string, number>; fluids?: Record<string, number> };
    base = def.fluid ? (st.fluids?.[itemId] ?? 0) : (st.inventory?.[itemId] ?? 0);
    for (const c of bridge.Game.state.containers) {
      if (!c.deployed || c.dim !== dim) continue;
      if (def.fluid) base += c.fluids?.[itemId] ?? 0;
      else base += c.inventory?.[itemId] ?? 0;
    }
  }
  // 原版 count / owned 只计背包与容器储罐，不计机器内直连缓存；此处把本维度机器缓存一并计入
  return Math.max(0, base + readMachineBufferStock(bridge, dim, itemId));
}

/** 统计当前维度中存放着该物品或流体的建筑 ID（容器 + 带缓冲机器） */
export function findStockNodeIds(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>,
  dim: string,
  itemId: string,
): string[] {
  const isFluid = !!bridge.ITEMS[itemId]?.fluid;
  const hits: { id: string; n: number }[] = [];
  for (const c of bridge.Game.state.containers) {
    if (!c.deployed || c.dim !== dim) continue;
    const n = isFluid ? (c.fluids?.[itemId] ?? 0) : (c.inventory?.[itemId] ?? 0);
    if (n > 0) hits.push({ id: c.id, n });
  }
  for (const d of bridge.Game.state.devices) {
    if (!d.deployed || d.dim !== dim) continue;
    const n = isFluid
      ? ((d.buffer?.[itemId] ?? 0) + (d.fluids?.[itemId] ?? 0))
      : ((d.itemBuffer?.out?.[itemId] ?? 0) + (d.itemBuffer?.in?.[itemId] ?? 0));
    if (n > 0) hits.push({ id: d.id, n });
  }
  hits.sort((a, b) => b.n - a.n);
  return hits.map(x => x.id);
}

/** 提取设备内部当前非零流体列表（按存量从多到少排序） */
export function readDeviceFluids(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>,
  dev: { buffer?: Record<string, number>; fluids?: Record<string, number> },
): { fluidId: string; n: number }[] {
  const map = new Map<string, number>();
  for (const [k, v] of Object.entries(dev.buffer ?? {})) {
    if (v > 0.5 && bridge.ITEMS[k]?.fluid) map.set(k, (map.get(k) ?? 0) + v);
  }
  for (const [k, v] of Object.entries(dev.fluids ?? {})) {
    if (v > 0.5 && bridge.ITEMS[k]?.fluid) map.set(k, (map.get(k) ?? 0) + v);
  }
  return [...map.entries()].map(([fluidId, n]) => ({ fluidId, n })).sort((a, b) => b.n - a.n);
}

/** 查找当前维度已部署且能运行配方 r 的机器 ID（优先：已装配方所需流体 > 电路一致 > 同配方运行中 > 空闲） */
export function findDeployedMachinesForRecipe(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>,
  dim: string,
  r: GtIdleRecipe,
): string[] {
  if (!r.machine || r.structure) return [];
  let types: Set<string>;
  if (typeof bridge.Game.recipeMachineTypes === 'function') {
    types = new Set(bridge.Game.recipeMachineTypes(r));
  } else {
    types = new Set([r.machine]);
  }
  const reqFluids = Object.entries(recipeInputsMap(r, false))
    .filter(([k, v]) => v > 0 && bridge.ITEMS[k]?.fluid)
    .map(([k]) => k);
  const scored: { id: string; score: number }[] = [];
  for (const d of bridge.Game.state.devices) {
    if (!d.deployed || d.dim !== dim || !types.has(d.type)) continue;
    const devExt = d as typeof d & { config?: { circuit?: number | null } };
    const curRec = d.active?.recipe ?? d.lastRecipe;
    let score = 0;
    if (reqFluids.length > 0) {
      const matched = reqFluids.filter(f => ((d.buffer?.[f] ?? 0) + (d.fluids?.[f] ?? 0)) > 0.5).length;
      score += matched * 100;
    }
    if (r.circuit !== undefined && devExt.config?.circuit === r.circuit) score += 20;
    if (curRec === r.id) score += 10;
    if (!d.active && !d.paused) score += 4;
    else if (!d.paused) score += 2;
    scored.push({ id: d.id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map(x => x.id);
}

/** 为指定物品挑选默认展开配方：优先计划内手动覆盖 > 原版收藏书签 > 仅当只有唯一手工配方时自动展开，否则折叠为底层料等待玩家按需展开 */
export function pickRecipeForItem(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID' | 'RECIPES' | 'Catalog'>,
  itemId: string,
  plan: CraftingPlanSpec,
  bookmarkIds: string[],
  explicitRecipeId?: string,
): { recipe: GtIdleRecipe | null; candidates: GtIdleRecipe[] } {
  const candidates = getCandidateRecipes(bridge, itemId);
  if (!candidates.length) return { recipe: null, candidates };

  const byId = new Map(candidates.map(r => [r.id, r]));
  const normRid = (id?: string) => (id && bridge.Catalog?.recipeId ? bridge.Catalog.recipeId(id) : id);

  // 1. 顶层目标自带配方或计划内手动覆写
  const forcedId = normRid(explicitRecipeId || plan.recipeOverrides[itemId]);
  if (forcedId && byId.has(forcedId)) {
    return { recipe: byId.get(forcedId)!, candidates };
  }

  // 2. 如果该物品被显式设为「视为底层原料」，不展开（除非它是顶层目标且指定了配方）
  if (!explicitRecipeId && plan.stopItems.includes(itemId)) {
    return { recipe: null, candidates };
  }

  // 3. 优先命中原版书签 Game.state.bookmarks.recipes（严格按较早收藏优先，与原版 autoCraftPlan 一致）
  for (const bmId of bookmarkIds) {
    const hit = byId.get(bmId);
    if (hit) return { recipe: hit, candidates };
  }

  // 4. 若是顶层目标且未收藏，默认选第一条排序最优配方方便立刻看到材料树
  if (explicitRecipeId === '') {
    return { recipe: candidates[0], candidates };
  }

  // 5. 未收藏中间品：若只有 1 条合法手工配方则自动展开，否则保持折叠为叶子（旁边显示「展开」按钮避免把铁锭展开到 10 层矿洗）
  if (candidates.length === 1 && isManualCraftRecipe(bridge, candidates[0])) {
    return { recipe: candidates[0], candidates };
  }
  return { recipe: null, candidates };
}

/** 核心求解器：根据计划与当前维度活体库存，生成 AE2 风格底层原料汇总 + 自底向上拓扑工序 Checklist */
export function solveCraftingChecklist(
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID' | 'RECIPES' | 'Catalog'>,
  plan: CraftingPlanSpec,
  dim: string,
  watch?: { reader?: {owned(id: string): number}; total: Map<string, number>; accessible: Map<string, number> },
): SolvedChecklist {
  watch?.total.clear();
  watch?.accessible.clear();
  const qtyReader = typeof bridge.Game.craftQuantityReader === 'function'
    ? bridge.Game.craftQuantityReader(dim)
    : null;
  if (watch) watch.reader = qtyReader ?? undefined;
  const bookmarkIds = getBookmarkedRecipeIds(bridge);
  const stopSet = new Set(plan.stopItems);
  const checkedSet = new Set(plan.checkedSteps);

  // 虚拟账本：用于按需扣除已有库存与复用副产物（仅在 deductStock=true 时初始化为当前真实库存）
  const realStockCache = new Map<string, number>();
  const realStockOf = (id: string): number => {
    let v = realStockCache.get(id);
    if (v === undefined) {
      v = readLiveStock(bridge, dim, id, qtyReader);
      realStockCache.set(id, v);
      watch?.total.set(id, v);
    }
    return v;
  };

  const virtualStock = new Map<string, number>();
  const getVirtual = (id: string): number => {
    let v = virtualStock.get(id);
    if (v === undefined) {
      v = plan.deductStock ? realStockOf(id) : 0;
      virtualStock.set(id, v);
    }
    return v;
  };
  const addVirtual = (id: string, delta: number): void => {
    virtualStock.set(id, getVirtual(id) + delta);
  };

  // 汇总结构
  const rawNeeded = new Map<string, { needed: number; isTool: boolean; toolKind?: string; candidates: number }>();
  const stepAcc = new Map<string, { recipe: GtIdleRecipe; itemId: string; batches: number; depth: number; altCount: number }>();
  const stepOrder: string[] = []; // 后序遍历自然形成自底向上拓扑顺序
  const byproductsMap = new Map<string, number>();
  let ops = 0;
  const MAX_OPS = 600;

  const recordRaw = (id: string, amount: number, opts?: { isTool?: boolean; toolKind?: string; candidates?: number }) => {
    const prev = rawNeeded.get(id);
    if (prev) {
      prev.needed += amount;
    } else {
      rawNeeded.set(id, {
        needed: amount,
        isTool: !!opts?.isTool,
        toolKind: opts?.toolKind,
        candidates: opts?.candidates ?? getCandidateRecipes(bridge, id).length,
      });
    }
  };

  const ensureTool = (kind: string, wear: number) => {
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
        candidates: getCandidateRecipes(bridge, repId).length,
      });
      // 把同类工具合计耐久缓存进 realStockCache 以便统一计算缺口
      realStockCache.set(`tool:${kind}`, avail);
    }
  };

  const ensureItem = (itemId: string, amount: number, stack: string[], explicitRecipeId?: string): number => {
    if (amount <= 0 || ++ops > MAX_OPS) return 0;
    const avail = getVirtual(itemId);
    const take = Math.min(avail, amount);
    if (take > 0) addVirtual(itemId, -take);
    const shortage = amount - take;
    if (shortage <= 1e-9) return 0;

    // 顶层目标传入 explicitRecipeId（空串表示允许自动选最优配方）；中间品传 undefined
    const { recipe, candidates } = pickRecipeForItem(bridge, itemId, plan, bookmarkIds, explicitRecipeId);
    if (!recipe || stack.includes(recipe.id)) {
      recordRaw(itemId, shortage, { candidates: candidates.length });
      return 0;
    }

    const manual = isManualCraftRecipe(bridge, recipe);
    const outs = recipeOutputsMap(recipe);
    const perBatch = outs[itemId] || recipe.n || 1;
    const batches = Math.ceil(shortage / perBatch);
    const nextStack = [...stack, recipe.id];

    // 1. 展开输入原料
    let maxChildDepth = -1;
    const inputs = recipeInputsMap(recipe, manual);
    for (const [inId, inAmt] of Object.entries(inputs)) {
      if (!(inAmt > 0) || bridge.ITEMS[inId]?.tool) continue;
      const d = ensureItem(inId, inAmt * batches, nextStack);
      if (d > maxChildDepth) maxChildDepth = d;
    }

    // 2. 工具耐久需求
    for (const [tk, wear] of Object.entries(recipeToolsMap(recipe))) {
      if (wear > 0) ensureTool(tk, wear * batches);
    }

    // 3. 催化剂（非机器设备、需要保留 1 份，如模具/电路）
    for (const [catId, catAmt] of Object.entries(recipe.catalysts ?? {})) {
      if (!(catAmt > 0)) continue;
      const cDef = bridge.ITEMS[catId];
      if (cDef?.device || cDef?.container) continue;
      if (realStockOf(catId) < catAmt) {
        recordRaw(catId, catAmt - realStockOf(catId));
      }
    }

    // 4. 记入本工序与所有产出（含多余余量与副产物，可供同计划内后续步骤复用！）
    const myDepth = maxChildDepth + 1;
    const existing = stepAcc.get(recipe.id);
    if (existing) {
      existing.batches += batches;
      if (myDepth > existing.depth) existing.depth = myDepth;
    } else {
      stepAcc.set(recipe.id, { recipe, itemId, batches, depth: myDepth, altCount: candidates.length });
      stepOrder.push(recipe.id);
    }

    for (const [outId, outAmt] of Object.entries(outs)) {
      const produced = outAmt * batches;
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

  // 求解全部目标
  const targetRows: SolvedChecklist['targets'] = [];
  for (const t of plan.targets) {
    if (!t.itemId || !(t.qty > 0)) continue;
    const owned = realStockOf(t.itemId);
    const beforeVirtual = getVirtual(t.itemId);
    const remaining = plan.deductStock ? Math.max(0, t.qty - beforeVirtual) : t.qty;
    const chosen = pickRecipeForItem(bridge, t.itemId, plan, bookmarkIds, t.recipeId ?? '');
    targetRows.push({
      itemId: t.itemId,
      targetQty: t.qty,
      owned,
      remaining,
      done: owned >= t.qty,
      recipeId: chosen.recipe?.id,
    });
    ensureItem(t.itemId, t.qty, [], t.recipeId ?? '');
  }

  // 组装底层原料清单（缺料排前，已备齐排后）
  const materials: MaterialSummaryRow[] = [];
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
        stockNodeIds: [],
      });
    } else {
      const def = bridge.ITEMS[key];
      const owned = realStockOf(key);
      const machineOwned = Math.floor(readMachineBufferStock(bridge, dim, key));
      // 在 deductStock=true 时，info.needed 已经是扣完虚拟库存后的缺口；为了给玩家同时展示“总需 / 已有 / 缺少”，反推总需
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
        stockNodeIds: findStockNodeIds(bridge, dim, key),
      });
    }
  }
  // 同时把计划中直接从库存扣掉、没有产生缺口的底层被消耗物品也展示出来（仅限未被作为目标或工序产物的叶子）
  const producedOrTarget = new Set<string>([...stepAcc.values()].map(s => s.itemId));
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
        stockNodeIds: findStockNodeIds(bridge, dim, id),
      });
    }
  }
  materials.sort((a, b) => {
    if ((a.missing > 0) !== (b.missing > 0)) return a.missing > 0 ? -1 : 1;
    return b.missing - a.missing || b.needed - a.needed;
  });

  // 基于实际工序间的产物→原料依赖关系计算严格自底向上拓扑层级（避免先消耗库存的分支排在生产同种原料的工序之前）
  const producerOf = new Map<string, string>();
  for (const [rid, entry] of stepAcc.entries()) {
    for (const outId of Object.keys(recipeOutputsMap(entry.recipe))) {
      if (!producerOf.has(outId)) producerOf.set(outId, rid);
    }
  }
  const memoDepth = new Map<string, number>();
  const visiting = new Set<string>();
  const calcTopoDepth = (rid: string): number => {
    const cached = memoDepth.get(rid);
    if (cached !== undefined) return cached;
    if (visiting.has(rid)) return 0;
    visiting.add(rid);
    const entry = stepAcc.get(rid)!;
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
  const orderedIds = [...stepOrder].sort((a, b) => (stepAcc.get(a)!.depth - stepAcc.get(b)!.depth));
  const steps: ChecklistStep[] = orderedIds.map(rid => {
    const entry = stepAcc.get(rid)!;
    const r = entry.recipe;
    const manual = isManualCraftRecipe(bridge, r);
    const outs = recipeOutputsMap(r);
    const outQty = (outs[entry.itemId] || r.n || 1) * entry.batches;
    const ownedOut = realStockOf(entry.itemId);
    const rawIns = recipeInputsMap(r, manual);
    const inputs = Object.entries(rawIns)
      .filter(([k, v]) => v > 0 && !bridge.ITEMS[k]?.tool)
      .map(([k, v]) => ({
        itemId: k,
        needed: v * entry.batches,
        owned: realStockOf(k),
        isFluid: !!bridge.ITEMS[k]?.fluid,
      }));
    const inputsAllMet = inputs.every(inp => inp.owned >= inp.needed);
    const craftMax = manual && typeof bridge.Game.craftMax === 'function'
      ? Math.max(0, bridge.Game.craftMax(r.id, dim) || 0)
      : (manual && inputsAllMet ? entry.batches : 0);
    const canCraftNow = manual && craftMax >= 1;
    const manualChecked = checkedSet.has(r.id);
    // Machine output transferred to the bag can enable crafting at unchanged total stock.
    if (watch && qtyReader && manual && !manualChecked) {
      for (const {itemId} of inputs)
        if (!watch.accessible.has(itemId)) watch.accessible.set(itemId,qtyReader.owned(itemId));
    }
    const status: ChecklistStep['status'] = manualChecked
      ? 'done'
      : canCraftNow
        ? 'ready'
        : !manual
          ? 'machine'
          : 'blocked';
    const machineLabel = manual
      ? '工作台 / 手工'
      : (typeof bridge.Game.recipeMachineLabel === 'function'
          ? bridge.Game.recipeMachineLabel(r)
          : (r.machine ? (bridge.ITEMS[r.machine]?.name || r.machine) : '设备加工'));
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
      manualChecked,
    };
  });

  const byproducts = [...byproductsMap.entries()]
    .filter(([, n]) => n > 0)
    .map(([id, qty]) => ({ itemId: id, qty, isFluid: !!bridge.ITEMS[id]?.fluid }));

  const counts = {
    totalSteps: steps.length,
    doneSteps: steps.filter(s => s.status === 'done').length,
    readyManualSteps: steps.filter(s => s.status === 'ready').length,
    machineSteps: steps.filter(s => s.status === 'machine').length,
    missingMaterials: materials.filter(m => m.missing > 0).length,
  };

  return {
    dim,
    deductStock: plan.deductStock,
    targets: targetRows,
    materials,
    steps,
    byproducts,
    counts,
  };
}
