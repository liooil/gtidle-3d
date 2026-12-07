import { MACHINE_BY_ID } from '../data/machines';
import { RECIPE_BY_ID } from '../data/recipes';
import { manhattan } from './grid';
import type { GameState, Machine, Wire } from './state';

export const LV_VOLTAGE = 32;

export interface CableSpec { maxA: number; lossPerBlock: number; tier: string; }

export const CABLES: Record<string, CableSpec> = {
  tin_cable_1x: { maxA: 1, lossPerBlock: 0.5, tier: 'LV' },
  tin_cable_2x: { maxA: 2, lossPerBlock: 0.5, tier: 'LV' },
  tin_cable_4x: { maxA: 4, lossPerBlock: 0.5, tier: 'LV' },
};

export const TURBINE_STEAM = 64;    // mB/t（GTNH Basic Steam Turbine: 64 mB/t → 32 EU/t）
export const TURBINE_OUTPUT = 32;   // EU/t（LV 1A @ 32V）
export const BATTERY_CAP = 4000;
export const BATTERY_MAX_A = 4;

export interface NetworkReport {
  id: number;
  machineIds: string[];
  generators: number;
  demand: number;
  loss: number;
  batteryDischarge: number;
  batteryCharge: number;
  trippedWires: string[];
  powered: boolean;
}

export interface PowerReport {
  networks: NetworkReport[];
  generated: number;
  demand: number;
  loss: number;
  powered: Set<string>;
  /** 每台机器所在网络的供电比例 0..1 */
  ratio: Map<string, number>;
}

export function isPowerNode(m: Machine): boolean {
  const def = MACHINE_BY_ID[m.type];
  if (!def) return false;
  return def.power === 'eu' || def.kind === 'turbine' || def.kind === 'battery';
}

/** 机器此刻希望消耗的 EU/t（0 = 不需要电） */
export function euDemandOf(m: Machine): number {
  const def = MACHINE_BY_ID[m.type];
  if (!def) return 0;
  if (def.kind === 'turbine' || def.kind === 'battery') return 0;
  if (def.power !== 'eu') return 0;
  if (def.kind === 'miner') return def.euIdle ?? 16;
  if (!m.recipe) return 0;
  return RECIPE_BY_ID[m.recipe]?.eu ?? 0;
}

export function turbineOutput(m: Machine): number {
  const def = MACHINE_BY_ID[m.type];
  if (def?.kind !== 'turbine') return 0;
  const steam = m.inBuf['steam'] ?? 0;
  return TURBINE_OUTPUT * Math.min(1, steam / TURBINE_STEAM);
}

export function computePower(state: GameState): PowerReport {
  const byId = new Map(state.machines.map(m => [m.id, m] as const));
  const adjacency = new Map<string, { wire: Wire; other: string }[]>();
  for (const w of state.wires) {
    if (w.medium !== 'power' || w.tripped) continue;
    if (!byId.has(w.a) || !byId.has(w.b)) continue;
    if (!adjacency.has(w.a)) adjacency.set(w.a, []);
    if (!adjacency.has(w.b)) adjacency.set(w.b, []);
    adjacency.get(w.a)!.push({ wire: w, other: w.b });
    adjacency.get(w.b)!.push({ wire: w, other: w.a });
  }

  const seen = new Set<string>();
  const networks: NetworkReport[] = [];
  const powered = new Set<string>();
  const ratio = new Map<string, number>();
  let totalGen = 0, totalDemand = 0, totalLoss = 0;
  let netId = 0;

  const starts = state.machines.filter(isPowerNode);

  for (const start of starts) {
    if (seen.has(start.id)) continue;
    const members: string[] = [];
    const queue = [start.id];
    seen.add(start.id);
    while (queue.length) {
      const cur = queue.shift()!;
      members.push(cur);
      for (const edge of adjacency.get(cur) ?? []) {
        if (!seen.has(edge.other)) { seen.add(edge.other); queue.push(edge.other); }
      }
    }

    // 多源 BFS 生成树：涡轮为根
    const parent = new Map<string, { parent: string; wire: Wire }>();
    const order: string[] = [];
    const visited = new Set<string>();
    const bfs: string[] = [];
    for (const id of members) {
      const m = byId.get(id)!;
      if (MACHINE_BY_ID[m.type]?.kind === 'turbine') { bfs.push(id); visited.add(id); }
    }
    while (bfs.length) {
      const cur = bfs.shift()!;
      order.push(cur);
      for (const edge of adjacency.get(cur) ?? []) {
        if (!visited.has(edge.other)) {
          visited.add(edge.other);
          parent.set(edge.other, { parent: cur, wire: edge.wire });
          bfs.push(edge.other);
        }
      }
    }

    let gen = 0, demand = 0;
    const subtree = new Map<string, number>();
    for (const id of members) {
      const m = byId.get(id)!;
      const def = MACHINE_BY_ID[m.type];
      subtree.set(id, 0);
      if (def?.kind === 'turbine') gen += turbineOutput(m);
      else demand += euDemandOf(m);
    }

    // 逆序累加子树需求
    for (const id of members) {
      const d = euDemandOf(byId.get(id)!);
      if (d > 0) subtree.set(id, (subtree.get(id) ?? 0) + d);
    }
    const trippedWires: string[] = [];
    const edgeFlow = new Map<Wire, number>();
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i];
      const par = parent.get(id);
      if (!par) continue;
      const f = subtree.get(id) ?? 0;
      if (f > 0) edgeFlow.set(par.wire, (edgeFlow.get(par.wire) ?? 0) + f);
      subtree.set(par.parent, (subtree.get(par.parent) ?? 0) + f);
    }

    let loss = 0;
    for (const [wire, flow] of edgeFlow) {
      const spec = CABLES[wire.material] ?? CABLES['tin_cable_1x'];
      const amps = Math.ceil(flow / LV_VOLTAGE);
      const a = byId.get(wire.a)!, b = byId.get(wire.b)!;
      if (amps > spec.maxA) {
        wire.tripped = true;
        wire.tripReason = `过流 ${amps}A > ${spec.maxA}A`;
        trippedWires.push(wire.id);
        continue;
      }
      loss += spec.lossPerBlock * amps * manhattan(a, b);
    }

    // 电池
    let charge = 0, chargeCap = 0, batCount = 0;
    for (const id of members) {
      const m = byId.get(id)!;
      if (MACHINE_BY_ID[m.type]?.kind === 'battery') {
        charge += m.inBuf['__charge'] ?? 0;
        chargeCap += BATTERY_CAP;
        batCount++;
      }
    }
    const deficit = Math.max(0, demand + loss - gen);
    const maxDischarge = Math.min(deficit, charge, BATTERY_MAX_A * LV_VOLTAGE * batCount);
    const surplus = Math.max(0, gen - loss - demand);
    const ok = gen + maxDischarge >= demand + loss - 1e-6;

    if (ok) {
      // 电池充放
      if (surplus > 0 && chargeCap > 0) {
        let room = chargeCap - charge;
        const add = Math.min(room, surplus, BATTERY_MAX_A * LV_VOLTAGE * batCount);
        for (const id of members) {
          const m = byId.get(id)!;
          if (MACHINE_BY_ID[m.type]?.kind === 'battery') {
            const cur = m.inBuf['__charge'] ?? 0;
            const put = Math.min(BATTERY_CAP - cur, add / batCount);
            m.inBuf['__charge'] = cur + put;
            room -= put;
          }
        }
      } else if (maxDischarge > 0) {
        for (const id of members) {
          const m = byId.get(id)!;
          if (MACHINE_BY_ID[m.type]?.kind === 'battery') {
            const cur = m.inBuf['__charge'] ?? 0;
            const take = Math.min(cur, maxDischarge / batCount);
            m.inBuf['__charge'] = cur - take;
          }
        }
      }
      for (const id of members) {
        const m = byId.get(id)!;
        if (euDemandOf(m) > 0) { powered.add(id); ratio.set(id, 1); }
      }
    } else {
      for (const id of members) {
        const m = byId.get(id)!;
        if (euDemandOf(m) > 0) ratio.set(id, 0);
      }
    }

    networks.push({
      id: netId++, machineIds: members, generators: gen, demand, loss,
      batteryDischarge: maxDischarge, batteryCharge: charge, trippedWires, powered: ok,
    });
    totalGen += gen; totalDemand += demand; totalLoss += loss;
  }

  for (const m of state.machines) {
    if (isPowerNode(m) && !ratio.has(m.id)) ratio.set(m.id, 0);
  }

  return { networks, generated: totalGen, demand: totalDemand, loss: totalLoss, powered, ratio };
}