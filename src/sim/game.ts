import { ITEMS, REGIONS, VEIN_BY_ID, VEIN_TYPES } from '../data/items';
import { MACHINE_BY_ID } from '../data/machines';
import { QUESTS } from '../data/quests';
import { RECIPE_BY_ID } from '../data/recipes';
import type { VeinType } from '../data/types';
import { canPlace, chunkOf, footprint, machineById, occupancy } from './grid';
import { tickLogistics } from './logistics';
import { computePower, type PowerReport } from './power';
import { computePaths, type Cell } from './routing';
import { createGameState, SAVE_VERSION, type GameState, type Machine, type Medium, type Wire } from './state';
import { TPS, tickMachines } from './tick';

export interface ActionResult { ok: boolean; msg?: string; }

export type GameEvent = { kind: 'quest' | 'info' | 'error'; text: string; at: number };

const MEDIUM_OF: Record<string, Medium> = {
  item_pipe: 'item',
  steam_pipe: 'fluid',
  tin_cable_1x: 'power',
  tin_cable_2x: 'power',
  tin_cable_4x: 'power',
};

export class Game {
  state: GameState;
  power: PowerReport;
  paths: Record<string, Cell[]> = {};
  events: GameEvent[] = [];
  private pathsDirty = true;

  constructor(state?: GameState) {
    this.state = state ?? createGameState();
    this.power = computePower(this.state);
  }

  // ── 查询 ─────────────────────────────────────────────
  getPaths(): Record<string, Cell[]> {
    if (this.pathsDirty) {
      this.paths = computePaths(this.state);
      this.pathsDirty = false;
    }
    return this.paths;
  }

  invalidate(): void { this.pathsDirty = true; }

  machine(id: string): Machine | null { return machineById(this.state, id); }

  inventory(): Record<string, number> { return this.state.inventory; }

  count(type: string): number {
    return this.state.inventory[type] ?? 0;
  }

  // ── 主循环 ───────────────────────────────────────────
  tick(dt = 1): void {
    const s = this.state;
    s.tick += dt;
    this.power = computePower(s);
    tickMachines(s, dt, this.power);
    tickLogistics(s, dt);
    s.stats.powerGenerated += this.power.generated * dt;

    let steam = 0;
    for (const m of s.machines) {
      steam += (m.inBuf['steam'] ?? 0) + (m.outBuf['steam'] ?? 0);
    }
    if (steam > s.stats.maxSteam) s.stats.maxSteam = steam;
    this.updateQuests();
    this.updateRegions();
  }

  // ── 任务 ─────────────────────────────────────────────
  private questProgress(id: string): number {
    const s = this.state;
    const q = QUESTS.find(x => x.id === id)!;
    const g = q.goal;
    switch (g.type) {
      case 'prospect': return s.stats.prospects;
      case 'place': return s.machines.filter(m => m.type === g.target).length;
      case 'wire': return s.stats.wired;
      case 'own': return g.target ? (s.stats.everOwned[g.target] ?? 0) : 0;
      case 'produce': return g.target ? (s.stats.produced[g.target] ?? 0) : 0;
      case 'power': return s.stats.powerGenerated;
      case 'steam': return s.stats.maxSteam;
      default: return 0;
    }
  }

  updateQuests(): void {
    const s = this.state;
    for (const q of QUESTS) {
      const prev = s.quests[q.id] ?? 0;
      const now = this.questProgress(q.id);
      const target = q.goal.count ?? 1;
      if (now >= target) {
        if (prev < target) {
          this.events.push({ kind: 'quest', text: `任务完成：${q.title}`, at: s.tick });
        }
        s.quests[q.id] = Math.max(prev, now);
      } else {
        s.quests[q.id] = now;
      }
    }
  }

  private static readonly REGION_UNLOCK: Record<string, string> = {
    shallow: 'q.boiler',
    wetland: 'q.bronze',
    deep: 'q.power',
  };

  updateRegions(): void {
    for (const r of this.state.regions) {
      if (r.unlocked) continue;
      const need = Game.REGION_UNLOCK[r.id];
      if (need && this.questDone(need)) {
        r.unlocked = true;
        const name = REGIONS.find(x => x.id === r.id)?.name ?? r.id;
        this.events.push({ kind: 'info', text: `解锁勘探区：${name}`, at: this.state.tick });
      }
    }
  }

  questDone(id: string): boolean {
    const q = QUESTS.find(x => x.id === id);
    if (!q) return false;
    return (this.state.quests[id] ?? 0) >= (q.goal.count ?? 1);
  }

  // ── 库存 ─────────────────────────────────────────────
  addItem(id: string, n: number): void {
    const s = this.state;
    s.inventory[id] = (s.inventory[id] ?? 0) + n;
    s.stats.everOwned[id] = Math.max(s.stats.everOwned[id] ?? 0, s.inventory[id]);
  }

  hasItem(id: string, n = 1): boolean {
    return (this.state.inventory[id] ?? 0) >= n;
  }

  /** 手搓配方是否可执行 */
  canCraft(recipeId: string): boolean {
    const r = RECIPE_BY_ID[recipeId];
    if (!r || !r.bench) return false;
    for (const [id, n] of Object.entries(r.input)) {
      if ((this.state.inventory[id] ?? 0) < n) return false;
    }
    if (r.tool && (this.state.inventory[r.tool] ?? 0) < 1) return false;
    return true;
  }

  craft(recipeId: string): ActionResult {
    const r = RECIPE_BY_ID[recipeId];
    if (!r || !r.bench) return { ok: false, msg: '不是手搓配方' };
    if (!this.canCraft(recipeId)) return { ok: false, msg: '材料不足' };
    for (const [id, n] of Object.entries(r.input)) {
      this.state.inventory[id] -= n;
      if (this.state.inventory[id] <= 0) delete this.state.inventory[id];
    }
    for (const [id, n] of Object.entries(r.output)) {
      this.addItem(id, n);
      this.state.stats.produced[id] = (this.state.stats.produced[id] ?? 0) + n;
    }
    return { ok: true };
  }

  // ── 放置 / 拆除 ──────────────────────────────────────
  deploy(type: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): ActionResult {
    const def = MACHINE_BY_ID[type];
    if (!def) return { ok: false, msg: '未知机器' };
    if (type === 'hub') return { ok: false, msg: '中枢不可部署' };
    if ((this.state.inventory[type] ?? 0) < 1) return { ok: false, msg: `没有 ${def.name}` };
    const check = canPlace(this.state, type, x, y);
    if (!check.ok) return { ok: false, msg: check.reason };
    this.state.inventory[type] -= 1;
    if (this.state.inventory[type] <= 0) delete this.state.inventory[type];
    const m: Machine = {
      id: `m${this.state.nextId++}`,
      type, x, y, rot,
      recipe: null, auto: true, progress: 0,
      inBuf: {}, outBuf: {}, vein: null, tripped: false, tripReason: null,
      status: 'idle', burn: 0, counter: 0, throughput: 0,
    };
    this.state.machines.push(m);
    this.invalidate();
    // 自动绑一条同矿种的矿脉
    if (type === 'miner' || type === 'rubber_extractor' || type === 'lv_miner') {
      this.autoBind(m);
    }
    this.updateQuests();
    return { ok: true };
  }

  private static readonly VEIN_PREF: string[] = ['iron', 'copper', 'tin', 'coal', 'redstone', 'rubber', 'clay', 'sand'];

  private autoBind(m: Machine): void {
    const want: VeinType[] = m.type === 'rubber_extractor' ? ['rubber'] : [];
    const boundCount = new Map<string, number>();
    for (const o of this.state.machines) if (o.vein) boundCount.set(o.vein, (boundCount.get(o.vein) ?? 0) + 1);
    const usable = this.state.veins
      .filter(v => !v.infinite && v.remaining > 0)
      .filter(v => (boundCount.get(v.id) ?? 0) < 4)
      .filter(v => (want.length ? want.includes(v.type) : v.type !== 'rubber'));
    if (!usable.length) return;
    usable.sort((a, b) => {
      const ba = boundCount.get(a.id) ?? 0, bb = boundCount.get(b.id) ?? 0;
      if (ba !== bb) return ba - bb;
      const pa = Game.VEIN_PREF.indexOf(a.type), pb = Game.VEIN_PREF.indexOf(b.type);
      if (pa !== pb) return pa - pb;
      return b.remaining - a.remaining;
    });
    m.vein = usable[0].id;
  }

  removeMachine(id: string): ActionResult {
    const m = this.machine(id);
    if (!m) return { ok: false, msg: '不存在' };
    if (m.type === 'hub') return { ok: false, msg: '中枢不可拆除' };
    this.state.machines = this.state.machines.filter(x => x.id !== id);
    const removedWires = this.state.wires.filter(w => w.a === id || w.b === id);
    for (const w of removedWires) this.addItem(w.material, 1);
    this.state.wires = this.state.wires.filter(w => w.a !== id && w.b !== id);
    this.addItem(m.type, 1);
    for (const [k, v] of Object.entries(m.inBuf)) if (v > 0 && !k.startsWith('__')) this.addItem(k, v);
    for (const [k, v] of Object.entries(m.outBuf)) if (v > 0) this.addItem(k, v);
    this.invalidate();
    return { ok: true };
  }

  // ── 连线 ─────────────────────────────────────────────
  connect(aId: string, bId: string, material: string, level: 0 | -1 = 0): ActionResult {
    const a = this.machine(aId), b = this.machine(bId);
    if (!a || !b) return { ok: false, msg: '机器不存在' };
    if (aId === bId) return { ok: false, msg: '不能自己连自己' };
    const medium = MEDIUM_OF[material];
    if (!medium) return { ok: false, msg: '未知介质' };
    if ((this.state.inventory[material] ?? 0) < 1) return { ok: false, msg: `缺少 ${material}` };
    const exists = this.state.wires.some(w =>
      w.medium === medium && ((w.a === aId && w.b === bId) || (w.a === bId && w.b === aId)));
    if (exists) return { ok: false, msg: '两台机器间已存在同类型连线' };
    this.state.inventory[material] -= 1;
    if (this.state.inventory[material] <= 0) delete this.state.inventory[material];
    const wire: Wire & { level?: number } = {
      id: `w${this.state.nextId++}`,
      a: aId, b: bId, medium, material, tripped: false, tripReason: null, level,
    };
    this.state.wires.push(wire);
    this.state.stats.wired += 1;
    this.invalidate();
    return { ok: true };
  }

  disconnect(wireId: string): ActionResult {
    const target = this.state.wires.find(w => w.id === wireId);
    if (!target) return { ok: false, msg: '不存在' };
    this.state.wires = this.state.wires.filter(w => w.id !== wireId);
    this.addItem(target.material, 1);
    this.invalidate();
    return { ok: true };
  }

  resetTrip(wireId: string): void {
    const w = this.state.wires.find(x => x.id === wireId);
    if (w) { w.tripped = false; w.tripReason = null; }
  }

  setRecipe(id: string, recipeId: string | null): void {
    const m = this.machine(id);
    if (!m) return;
    if (recipeId === null) { m.auto = true; return; }
    m.auto = false;
    m.recipe = recipeId;
    m.progress = 0;
  }

  setAuto(id: string): void {
    const m = this.machine(id);
    if (m) m.auto = true;
  }

  bindVein(id: string, veinId: string | null): void {
    const m = this.machine(id);
    if (!m) return;
    m.vein = veinId;
    if (m.status === 'depleted' || m.status === 'no-vein') m.status = 'idle';
    m.progress = 0;
  }

  // ── 区块 ─────────────────────────────────────────────
  claimChunk(cx: number, cy: number): ActionResult {
    const s = this.state;
    const key = `${cx},${cy}`;
    if (s.chunks.includes(key)) return { ok: false, msg: '已认领' };
    const adjacent = s.chunks.some(k => {
      const [x, y] = k.split(',').map(Number);
      return Math.abs(x - cx) + Math.abs(y - cy) === 1;
    });
    if (!adjacent) return { ok: false, msg: '必须与已认领区块相邻' };
    const xs = new Set(s.chunks.map(k => Number(k.split(',')[0])));
    const ys = new Set(s.chunks.map(k => Number(k.split(',')[1])));
    xs.add(cx); ys.add(cy);
    if (Math.max(...xs) - Math.min(...xs) >= 3 || Math.max(...ys) - Math.min(...ys) >= 3) {
      return { ok: false, msg: '已达到 3×3 区块上限' };
    }
    if ((s.inventory['platform_tile'] ?? 0) < 1) return { ok: false, msg: '需要平台板块' };
    s.inventory['platform_tile'] -= 1;
    if (s.inventory['platform_tile'] <= 0) delete s.inventory['platform_tile'];
    s.chunks.push(key);
    return { ok: true };
  }

  // ── 勘探 ─────────────────────────────────────────────
  canProspect(regionId: string): boolean {
    const r = this.state.regions.find(x => x.id === regionId);
    if (!r || !r.unlocked) return false;
    return this.state.tick >= r.cooldownUntil;
  }

  prospect(regionId: string): ActionResult {
    const s = this.state;
    const r = s.regions.find(x => x.id === regionId);
    if (!r) return { ok: false, msg: '未知区域' };
    if (!r.unlocked) return { ok: false, msg: '区域未解锁' };
    if (s.tick < r.cooldownUntil) return { ok: false, msg: '勘探冷却中' };
    const idx = REGIONS.findIndex(x => x.id === regionId);
    const pool: VeinType[] = [];
    const known = new Set(s.veins.map(v => v.type));
    for (const v of VEIN_TYPES) {
      let w = v.weights[idx] ?? 0;
      if (w > 0 && !known.has(v.id) && v.id !== 'stone') w *= 3; // 未探明过的矿种优先
      for (let i = 0; i < w; i++) pool.push(v.id);
    }
    if (!pool.length) return { ok: false, msg: '该区域暂无矿脉' };
    const type = pool[Math.floor(Math.random() * pool.length)];
    const def = VEIN_BY_ID[type];
    const jitter = 0.75 + Math.random() * 0.5;
    const total = Math.round(def.reserve * jitter);
    const vein = {
      id: `v${s.nextId++}`,
      type, item: def.item, total,
      remaining: total, infinite: false,
      region: regionId, discoveredAt: s.tick,
    };
    s.veins.push(vein);
    r.prospects += 1;
    r.cooldownUntil = s.tick + (REGIONS[idx].cooldown) * TPS;
    s.stats.prospects += 1;
    this.updateQuests();
    return { ok: true, msg: `发现 ${def.name}（${total}）` };
  }

  // ── 存档 ─────────────────────────────────────────────
  serialize(): string {
    return JSON.stringify({ ...this.state, version: SAVE_VERSION });
  }

  static deserialize(json: string): Game {
    const parsed = JSON.parse(json) as GameState;
    const base = createGameState();
    const merged: GameState = { ...base, ...parsed };
    merged.stats = { ...base.stats, ...parsed.stats };
    merged.machines = parsed.machines ?? base.machines;
    merged.wires = (parsed.wires ?? []).map(w => ({ ...w, acc: 0 }));
    return new Game(merged);
  }

  // ── 工具 ─────────────────────────────────────────────
  machineAtCell(x: number, y: number): Machine | null {
    const id = occupancy(this.state).get(`${x},${y}`);
    return id ? this.machine(id) : null;
  }

  occupancyMap(): Map<string, string> { return occupancy(this.state); }

  footprintOf(m: Machine) { return footprint(m.type, m.x, m.y); }

  chunkAt(x: number, y: number): [number, number] { return [chunkOf(x), chunkOf(y)]; }

  itemName(id: string): string {
    return ITEMS.find(i => i.id === id)?.name ?? id;
  }
}