import type { GtIdleLiveBridge, GtIdleRecipe } from '../userscript/bridge';
import type { OpenAIToolDef } from './llm';

type Args = Record<string, unknown>;
type Amounts = Record<string, number>;
const dimParam = { type: 'string', description: '维度 ID，默认当前维度' };
const recipeParam = { type: 'string', description: '精确配方 ID' };

export const engineeringTools: OpenAIToolDef[] = [
  { type: 'function', function: {
    name: 'game_plan_materials',
    description: '递归拆解目标物品/流体，按批次扣库存、复用余料，列出基础缺口和未决分支。多配方不猜，按 candidates 补 recipeChoices 后重算。',
    parameters: { type: 'object', required: ['itemId'], properties: {
      itemId: { type: 'string', description: '目标精确物品 ID' },
      quantity: { type: 'integer', minimum: 1, description: '目标总量（件或 mB），默认 1' },
      recipeId: recipeParam, dim: dimParam,
      recipeChoices: { type: 'object', additionalProperties: { type: 'string' }, description: '物品 ID 到配方 ID 的映射' },
      useInventory: { type: 'boolean', description: '默认 true，扣除可用物资（含成品），不动存档' },
      maxDepth: { type: 'integer', minimum: 1, maximum: 20, description: '默认 8' },
    } },
  } },
  { type: 'function', function: {
    name: 'save_analyze_power',
    description: '分析维度或节点所在电线连通区域的发电、用电、线损、储能和缺电/过载状态。无采样时实测值未知，不能当作零。瞬时净值不代表峰值余量。',
    parameters: { type: 'object', properties: {
      dim: dimParam, nodeId: { type: 'string', description: '可选已部署设备 ID，默认取该设备的维度' },
    } },
  } },
  { type: 'function', function: {
    name: 'game_analyze_line',
    description: '按配方和并行台数计算满负荷理论产线的每秒进出、净流量、中间品瓶颈和 EU/t。指定机器类型时检查可运行性和输出槽截断。',
    parameters: { type: 'object', required: ['steps'], properties: {
      steps: { type: 'array', minItems: 1, maxItems: 24, items: {
        type: 'object', required: ['recipeId'], properties: {
          recipeId: recipeParam, machineType: { type: 'string' },
          count: { type: 'integer', minimum: 1, description: '并行台数，默认 1' },
        },
      } },
    } },
  } },
];

function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function integer(n: unknown, key: string, max = Number.MAX_SAFE_INTEGER): number {
  if (!positive(n) || !Number.isSafeInteger(n) || n > max) throw Error(`${key} 必须为 1 到 ${max} 的整数`);
  return n;
}

function recipes(b: GtIdleLiveBridge) {
  return b.RECIPES?.length ? b.RECIPES : Object.values(b.RECIPE_BY_ID ?? {});
}

// Game.recipeOutputs uses outputs *instead of* out/n; chanceOutputs are separate rolls.
function guaranteed(r: GtIdleRecipe): Amounts {
  return r.outputs ?? { [r.out]: r.n };
}

function amounts(): Amounts {
  return Object.create(null);
}

function add(map: Amounts, id: string, n: number) {
  if (!n) return;
  const total = (map[id] ?? 0) + n;
  if (!Number.isFinite(total) || Math.abs(total) > Number.MAX_SAFE_INTEGER) throw Error('数量超出安全范围，请拆分计算');
  map[id] = total;
}

function stock(b: GtIdleLiveBridge, dim: string) {
  const game = b.Game as typeof b.Game & { inventory?(dim: string): Amounts; allFluid?(dim: string): Amounts };
  const solids = game.inventory?.(dim);
  const fluids = game.allFluid?.(dim);
  const available = amounts();
  function merge(map?: Amounts) {
    for (const [id, n] of Object.entries(map ?? {})) if (positive(n)) add(available, id, n);
  }
  merge(solids ?? game.state.inventory as Amounts);
  merge(fluids);
  for (const c of game.state.containers ?? []) {
    if (!c.deployed || (c.dim !== dim && !b.ITEMS[c.type]?.global)) continue;
    if (!solids) merge((c as { inv?: Amounts }).inv ?? c.inventory);
    if (!fluids) merge(c.fluids);
  }
  return available;
}

function plan(args: Args, b: GtIdleLiveBridge) {
  const itemId = String(args.itemId ?? '').trim();
  const quantity = integer(args.quantity ?? 1, 'quantity');
  const maxDepth = integer(args.maxDepth ?? 8, 'maxDepth', 20);
  const dim = String(args.dim || b.ui?.dim || 'overworld');
  const choices = new Map(Object.entries(args.recipeChoices ?? {}));
  if (args.recipeId) choices.set(itemId, args.recipeId);
  const producers = new Map<string, GtIdleRecipe[]>();
  for (const r of recipes(b)) {
    if (r.blocked || r.retiredStructure) continue;
    for (const [id, n] of Object.entries(guaranteed(r))) {
      if (!positive(n) || n <= (r.input?.[id] ?? 0)) continue;
      if (!producers.has(id)) producers.set(id, []);
      producers.get(id)!.push(r);
    }
  }
  if (!itemId || (!Object.hasOwn(b.ITEMS, itemId) && !producers.has(itemId))) return { error: '请用 game_search_items 核实 itemId' };
  const useInventory = args.useInventory !== false;
  const available = useInventory ? stock(b, dim) : amounts();
  const used = amounts(), surplus = amounts(), missing = amounts();
  const steps: Args[] = [], unresolved: Args[] = [];
  let visits = 0;

  function need(id: string, wanted: number, path: string[]) {
    if (++visits > 180) throw Error('配方图过大，请降低 maxDepth 或分段计算');
    const reused = Math.min(wanted, surplus[id] ?? 0);
    if (reused && !(surplus[id] -= reused)) delete surplus[id];
    const take = Math.min(wanted - reused, available[id] ?? 0);
    if (take) { available[id] -= take; add(used, id, take); }
    const remaining = wanted - reused - take;
    if (remaining <= 0) return;
    const options = producers.get(id) ?? [];
    const choice = choices.get(id);
    const r = choices.has(id) ? options.find(x => x.id === choice) : options.length === 1 ? options[0] : undefined;
    const branch = { itemId: id, quantity: remaining, path: [...path, id] };
    if (path.includes(id)) return void unresolved.push({ ...branch, reason: 'cycle' });
    if (!options.length && !choices.has(id)) return add(missing, id, remaining);
    if (path.length >= maxDepth) return void unresolved.push({ ...branch, reason: 'depth' });
    if (!r) {
      unresolved.push({ ...branch, reason: choices.has(id) ? 'invalidChoice' : 'ambiguous',
        total: options.length, candidates: options.slice(0, 8).map(x => ({ recipeId: x.id, machine: x.machine, output: guaranteed(x)[id] })) });
      return;
    }
    const outputs = guaranteed(r);
    // An autocatalytic recipe can start with stock just reserved for this target.
    const seed = r.input?.[id] ?? 0;
    const seedShortage = Math.max(0, seed - reused - take);
    if (seedShortage) unresolved.push({ ...branch, quantity: seedShortage, reason: 'seed' });
    const batches = integer(Math.max(1, Math.ceil((remaining - seedShortage) / (outputs[id] - seed))), 'batches');
    const inputs = amounts(), returns = amounts();
    // Serial batches can reuse a returned reagent after the first batch, never before it.
    for (const [key, n] of Object.entries(r.input ?? {})) {
      if (!positive(n)) continue;
      const recycle = Math.min(n, outputs[key] ?? 0);
      add(inputs, key, n + (batches - 1) * (n - recycle));
      if (key !== id) need(key, inputs[key], branch.path);
    }
    for (const [key, n] of Object.entries(outputs)) {
      if (!positive(n)) continue;
      add(returns, key, n + (batches - 1) * Math.max(0, n - (r.input?.[key] ?? 0)));
      add(surplus, key, returns[key] - (key === id ? remaining + seed - seedShortage : 0));
    }
    steps.push({ recipeId: r.id, itemId: id, batches, machine: r.machine, inputs, returns,
      catalysts: r.catalysts, tools: r.tools, tool: r.tool, wear: r.wear, circuit: r.circuit });
  }
  need(itemId, quantity, []);
  return { itemId, quantity, dim, useInventory, inventoryUsed: used, missing, surplus, unresolved, steps,
    note: '按步骤串行，inputs/returns 已扣批间回流；missing 为无确定来源的外采量。未决分支假设外供，不是完整清单。库存按背包及可用物品/流体仓储估算，压缩抽屉多形态可能重叠；不计实体、工具损耗、概率产物和机器槽位限制。催化剂另备。' };
}

function line(args: Args, b: GtIdleLiveBridge) {
  if (!Array.isArray(args.steps) || !args.steps.length || args.steps.length > 24) return { error: '请提供 1–24 个 steps' };
  const index = new Map(recipes(b).map(r => [r.id, r]));
  const supply = amounts(), demand = amounts();
  let totalEut = 0;
  const steps = args.steps.map(({ recipeId, machineType, count = 1 }) => {
    integer(count, 'count');
    let r = index.get(recipeId);
    if (!r || r.blocked) throw Error(`无有效配方 ${recipeId}`);
    if (machineType) {
      const runnable = b.Game.machineRecipes?.(machineType)?.some(x => x.id === recipeId) ?? (r.machine === machineType);
      if (!runnable) throw Error(`不能确认 ${machineType} 能运行 ${recipeId}`);
      r = b.Game.recipeForMachine?.(r, machineType) ?? r;
    }
    if (!positive(r.seconds)) throw Error(`${recipeId} 无有效时长，无法估算`);
    const batchesPerSecond = count / r.seconds;
    const eut = count * (r.eut ?? ((r.eu ?? 0) / r.seconds / 20));
    totalEut += eut;
    function rates(map: Amounts, pool: Amounts) {
      const result = amounts();
      for (const [id, n] of Object.entries(map)) if (positive(n)) {
        add(result, id, n * batchesPerSecond);
        add(pool, id, result[id]);
      }
      return result;
    }
    return { recipeId, machineType: machineType || r.machine, count, batchesPerSecond, eut,
      inputPerSecond: rates(r.input ?? {}, demand), outputPerSecond: rates(guaranteed(r), supply),
      catalystsPerMachine: r.catalysts, circuit: r.circuit };
  });
  const balance = [...new Set([...Object.keys(demand), ...Object.keys(supply)])].map(id => {
    const produced = supply[id] ?? 0, consumed = demand[id] ?? 0;
    const net = Math.abs(produced - consumed) < 1e-10 ? 0 : produced - consumed;
    return { id, unit: b.ITEMS[id]?.fluid ? 'mB/s' : '件/s', produced, consumed, net };
  });
  const bottlenecks = balance.filter(row => row.net < 0 && row.produced > 0);
  return { steps, totalEut, euPerSecond: totalEut * 20, balance, bottlenecks,
    note: '按基础配方时长与满负荷计算。负净值需外供；瓶颈为内部产量不足的中间品。未计超频、运输、燃料/蒸汽、概率产物及停机。' };
}

function power(args: Args, b: GtIdleLiveBridge) {
  const game = b.Game as typeof b.Game & { electricCableInfo?(e: unknown): { current: number; amps: number } | null };
  const state = game.state;
  const nodeId = String(args.nodeId ?? '').trim();
  const dim = String(args.dim || state.devices.find(d => d.id === nodeId)?.dim || b.ui?.dim || 'overworld');
  const devices = new Map(state.devices.filter(d => d.deployed && d.dim === dim).map(d => [d.id, d]));
  if (nodeId && !devices.has(nodeId)) return { error: `未找到已部署设备 ${nodeId} @ ${dim}` };
  const wires = state.edges.filter(e => e.kind === 'wire' && devices.has(e.from) && devices.has(e.to));
  const peers = new Map<string, string[]>();
  for (const { from, to } of wires) {
    if (!peers.has(from)) peers.set(from, []);
    if (!peers.has(to)) peers.set(to, []);
    peers.get(from)!.push(to);
    peers.get(to)!.push(from);
  }
  const ids = new Set(nodeId ? [nodeId] : devices.keys());
  if (nodeId) for (const id of ids) for (const peer of peers.get(id) ?? []) ids.add(peer);

  let generation = 0, consumption = 0, wireLoss = 0, storedEU = 0, capacityEU = 0, ratedGenerationEut = 0;
  let wireCount = 0, sampled = 0;
  const loads: { id: string; type: string; eut: number }[] = [];
  const alerts: Args[] = [];
  for (const id of ids) {
    const d = devices.get(id)!;
    const def = b.ITEMS[d.type];
    // Boilers reuse generatedRate for steam. energyCapacity also defaults to 10000 on non-electric devices.
    if (!peers.has(id) && !def?.voltage && !def?.generatorKind && !def?.energyStorage && def?.trashKind !== 'energy') continue;
    const { generatedRate, consumedRate } = d as typeof d & { generatedRate?: number; consumedRate?: number };
    if (Number.isFinite(generatedRate) || Number.isFinite(consumedRate)) sampled++;
    if (positive(generatedRate)) generation += generatedRate;
    if (positive(consumedRate)) {
      consumption += consumedRate;
      loads.push({ id, type: d.type, eut: consumedRate / 20 });
    }
    if (positive(def?.generatorEut) && !d.paused) ratedGenerationEut += def.generatorEut;
    storedEU += d.energy ?? 0;
    capacityEU += game.energyCapacity?.(d) ?? 0;
    if (!d.paused && /缺电|电力不足|低功率|停电|无电|过压|烧毁|过载/.test(d.status ?? '')) alerts.push({ id, status: d.status });
  }
  for (const e of wires) {
    if (!ids.has(e.from)) continue;
    wireCount++;
    const info = game.electricCableInfo?.(e);
    const loss = (e as typeof e & { loss?: number }).loss;
    if (positive(loss)) wireLoss += loss;
    if (e.blocked || (info && info.current > info.amps)) alerts.push({ id: e.id, from: e.from, to: e.to,
      status: e.blocked || '过流', current: info?.current, amps: info?.amps });
  }
  return { dim, nodeId, wireCount, sampled, storedEU, capacityEU: game.energyCapacity ? capacityEU : null, ratedGenerationEut,
    measuredEut: sampled ? { generation: generation / 20, consumption: consumption / 20, wireLoss: wireLoss / 20,
      net: (generation - consumption - wireLoss) / 20 } : null,
    topLoads: loads.sort((a, b) => b.eut - a.eut).slice(0, 12), alertsCount: alerts.length, alerts: alerts.slice(0, 30),
    note: '维度汇总或按电线无向连通，不跨维度或区分变压器两侧。实测为瞬时读数，净值不是可用余量；额定发电仅统计未暂停且有 generatorEut 的设备。' };
}

export function runEngineering(name: string, args: Record<string, unknown>, bridge: GtIdleLiveBridge): unknown {
  try {
    switch (name) {
      case 'game_plan_materials': return plan(args, bridge);
      case 'game_analyze_line': return line(args, bridge);
      case 'save_analyze_power': return power(args, bridge);
      default: return undefined;
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
