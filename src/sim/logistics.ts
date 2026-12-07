import { MACHINE_BY_ID } from '../data/machines';
import { RECIPE_BY_ID, RECIPES_BY_MACHINE } from '../data/recipes';
import type { RecipeDef } from '../data/types';
import { capFor, isFluidItem } from './state';
import type { GameState, Machine } from './state';

export const ITEM_PIPE_RATE = 8;    // 件/秒
export const FLUID_PIPE_RATE = 400; // mB/t

/** 该机器可能跑的配方（已按 tier 过滤） */
export function candidateRecipes(m: Machine): RecipeDef[] {
  const def = MACHINE_BY_ID[m.type];
  if (!def) return [];
  return (RECIPES_BY_MACHINE[def.kind] ?? []).filter(r => r.tier <= def.tier);
}

/** 机器想接收的物品（按当前/自动选中的配方） */
export function desiredInputs(_state: GameState, m: Machine): Record<string, number> {
  const def = MACHINE_BY_ID[m.type];
  if (!def) return {};
  if (def.kind === 'hub' || def.kind === 'chest' || def.kind === 'pump' || def.kind === 'battery') return {};
  if (def.kind === 'boiler') return { water: 2000, coal_coke: 16, coal_ore: 16 };
  if (def.kind === 'turbine') return { steam: 2400 };
  if (def.kind === 'miner') return def.power === 'coal' ? { coal_coke: 8, coal_ore: 8 } : {};
  if (def.kind === 'rubber') return {};

  let base: Record<string, number>;
  if (!m.recipe) {
    // 自动模式尚未选配方：按候选配方的并集小批量进货，避免"没原料就选不了配方"的死锁
    if (!m.auto) return {};
    base = {};
    for (const r of candidateRecipes(m).slice(0, 6)) {
      for (const k of Object.keys(r.input)) base[k] = Math.min(base[k] ?? 16, 16);
    }
  } else {
    const r = RECIPE_BY_ID[m.recipe];
    if (!r) return {};
    base = {};
    for (const [k, n] of Object.entries(r.input)) base[k] = Math.min(n * 8, 64);
  }
  if (def.power === 'steam') {
    const rate = (m.recipe ? RECIPE_BY_ID[m.recipe]?.steam : undefined) ?? 20;
    base['steam'] = Math.max(600, rate * 40);
  }
  return base;
}

/** 如果配方能开始，返回所需输入是否齐备 */
export function hasInputs(m: Machine, recipe: RecipeDef): boolean {
  for (const [id, n] of Object.entries(recipe.input)) {
    if ((m.inBuf[id] ?? 0) < n) return false;
  }
  if (recipe.tool) {
    // 工具不在机器里，由全局库存持有（见 game.craft）
  }
  return true;
}

export function outSpaceFor(_state: GameState, m: Machine, item: string): number {
  const cap = capFor(m.type, item);
  return cap - (m.outBuf[item] ?? 0);
}

/** 拿一个物品/流体容器（hub 直接映射全局库存；chest 读写同一缓冲区 outBuf 作为中转箱） */
export function bufferOf(state: GameState, m: Machine, which: 'in' | 'out'): Record<string, number> {
  const kind = MACHINE_BY_ID[m.type]?.kind;
  if (kind === 'hub') return state.inventory;
  if (kind === 'chest') return m.outBuf;
  return which === 'in' ? m.inBuf : m.outBuf;
}

/** 目标机器还能接收多少该物品 */
export function wantAmount(state: GameState, m: Machine, item: string): number {
  const def = MACHINE_BY_ID[m.type];
  if (!def) return 0;
  if (def.kind === 'hub') {
    const cap = capFor(m.type, item);
    return Math.max(0, cap - (state.inventory[item] ?? 0));
  }
  if (def.kind === 'chest') {
    const cap = capFor(m.type, item);
    return Math.max(0, cap - (m.outBuf[item] ?? 0));
  }
  const want = desiredInputs(state, m)[item];
  if (!want) return 0;
  const cap = Math.min(want, capFor(m.type, item));
  return Math.max(0, cap - (m.inBuf[item] ?? 0));
}

interface Transfer {
  src: Machine;
  dst: Machine;
  item: string;
  want: number;
  budget: number;
  fluid: boolean;
}

/** 每 tick 推进所有物流连线：同源同物品按需求比例分配 */
export function tickLogistics(state: GameState, dt: number): void {
  const byId = new Map(state.machines.map(m => [m.id, m] as const));
  const transfers: Transfer[] = [];

  for (const wire of state.wires) {
    if (wire.medium === 'power') continue;
    const a = byId.get(wire.a), b = byId.get(wire.b);
    if (!a || !b) continue;
    const fluid = wire.medium === 'fluid';
    const budget = (fluid ? FLUID_PIPE_RATE : ITEM_PIPE_RATE) * dt;
    collect(state, a, b, fluid, budget, transfers);
    collect(state, b, a, fluid, budget, transfers);
  }

  const groups = new Map<string, Transfer[]>();
  for (const t of transfers) {
    const k = `${t.src.id}|${t.item}`;
    let list = groups.get(k);
    if (!list) { list = []; groups.set(k, list); }
    list.push(t);
  }

  for (const [k, list] of groups) {
    const sep = k.indexOf('|');
    const srcId = k.slice(0, sep);
    const item = k.slice(sep + 1);
    const src = byId.get(srcId);
    if (!src) continue;
    const buf = bufferOf(state, src, 'out');
    let avail = buf[item] ?? 0;
    if (avail <= 0) continue;
    const fluid = list[0].fluid;
    const totalWant = list.reduce((s, t) => s + t.want, 0);
    const scale = totalWant > avail ? avail / totalWant : 1;
    let moved = 0;
    for (const t of list) {
      if (avail <= 0) break;
      let move = Math.min(t.want * scale, t.budget, avail);
      if (!fluid) move = Math.floor(move);
      if (move <= 0) continue;
      buf[item] = (buf[item] ?? 0) - move;
      avail -= move;
      moved += move;
      addTo(state, t.dst, 'in', item, move);
    }
    // 供应远小于总需求时，比例取整会全部归零 → 死锁。
    // 保底：每 tick 按轮转顺序给需求方 1 个单位，保证每个人都能推进。
    if (moved === 0 && !fluid && avail >= 1) {
      const target = list[state.tick % list.length];
      const move = Math.min(1, avail, target.budget);
      if (move > 0) {
        buf[item] = (buf[item] ?? 0) - move;
        avail -= move;
        addTo(state, target.dst, 'in', item, move);
      }
    }
    if ((buf[item] ?? 0) <= 0.0001) delete buf[item];
  }
}

function collect(
  state: GameState, src: Machine, dst: Machine,
  fluid: boolean, budget: number, out: Transfer[],
): void {
  const srcKind = MACHINE_BY_ID[src.type]?.kind;
  const dstKind = MACHINE_BY_ID[dst.type]?.kind;
  if (srcKind === 'hub' && dstKind === 'chest') return;
  if (srcKind === 'chest' && dstKind === 'chest') return;
  const buf = bufferOf(state, src, 'out');
  for (const item of Object.keys(buf)) {
    const have = buf[item] ?? 0;
    if (have <= 0) continue;
    if (isFluidItem(item) !== fluid) continue;
    const want = wantAmount(state, dst, item);
    if (want <= 0) continue;
    out.push({ src, dst, item, want, budget, fluid });
  }
}

export function addTo(state: GameState, m: Machine, which: 'in' | 'out', item: string, amount: number): void {
  const buf = bufferOf(state, m, which);
  buf[item] = (buf[item] ?? 0) + amount;
}

export function takeFrom(m: Machine, item: string, amount: number): boolean {
  if ((m.inBuf[item] ?? 0) < amount) return false;
  m.inBuf[item] = (m.inBuf[item] ?? 0) - amount;
  if (m.inBuf[item] <= 0) delete m.inBuf[item];
  return true;
}