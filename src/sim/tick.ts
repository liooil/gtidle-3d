import { MACHINE_BY_ID } from '../data/machines';
import { RECIPE_BY_ID } from '../data/recipes';
import type { RecipeDef } from '../data/types';
import { candidateRecipes, hasInputs, outSpaceFor } from './logistics';
import { TURBINE_STEAM, turbineOutput } from './power';
import type { PowerReport } from './power';
import { FLUID_CAP, type GameState, type Machine } from './state';

export const TPS = 20;

export const MINER_SECONDS = 0.5;
export const MINER_ITEMS_PER_COAL = 40;
export const LV_MINER_MULT = 2.5;

export const BOILER_STEAM = 120;
export const BOILER_WATER = 10;
export const BOILER_BURN_TICKS = 200;

export const PUMP_WATER = 200;

/** 采矿机效率：条/秒 */
export function minerRate(state: GameState, m: Machine): number {
  void state;
  const def = MACHINE_BY_ID[m.type];
  const mult = def?.power === 'eu' ? LV_MINER_MULT : 1;
  return mult / MINER_SECONDS;
}

function addOut(state: GameState, m: Machine, item: string, amount: number): boolean {
  const space = outSpaceFor(state, m, item);
  if (space <= 0) return false;
  const capped = Math.min(space, amount);
  m.outBuf[item] = (m.outBuf[item] ?? 0) + capped;
  return capped >= amount;
}

function recordProduced(state: GameState, item: string, amount: number): void {
  state.stats.produced[item] = (state.stats.produced[item] ?? 0) + amount;
  state.stats.everOwned[item] = Math.max(state.stats.everOwned[item] ?? 0, state.stats.produced[item]);
}

export function canStart(m: Machine, r: RecipeDef): boolean {
  return hasInputs(m, r);
}

function consumeInputs(m: Machine, r: RecipeDef): void {
  for (const [id, n] of Object.entries(r.input)) {
    m.inBuf[id] = (m.inBuf[id] ?? 0) - n;
    if (m.inBuf[id] <= 0) delete m.inBuf[id];
  }
}

/** 自动挑选配方：只在没有进行中进度时切换 */
export function pickAuto(m: Machine): void {
  if (!m.auto) return;
  if (m.progress > 0) return;
  const cands = candidateRecipes(m);
  if (!cands.length) { m.recipe = null; return; }
  if (m.recipe) {
    const cur = cands.find(r => r.id === m.recipe);
    if (cur && canStart(m, cur)) return;
  }
  for (const r of cands) {
    if (canStart(m, r)) { m.recipe = r.id; return; }
  }
  if (!m.recipe) m.recipe = cands[0].id;
}

export function tickMachine(state: GameState, m: Machine, dt: number, power: PowerReport): void {
  const def = MACHINE_BY_ID[m.type];
  if (!def) { m.status = 'off'; return; }
  m.throughput = 0;

  switch (def.kind) {
    case 'hub':
    case 'chest':
    case 'battery':
      m.status = 'idle';
      return;

    case 'pump': {
      m.status = 'running';
      const made = PUMP_WATER * dt;
      if (!addOut(state, m, 'water', made)) m.status = 'output-full';
      m.throughput = made;
      return;
    }

    case 'boiler': {
      const water = m.inBuf['water'] ?? 0;
      const coke = m.inBuf['coal_coke'] ?? 0;
      const coal = m.inBuf['coal_ore'] ?? 0;
      if (m.burn <= 0) {
        if (coke >= 1) {
          m.inBuf['coal_coke'] = coke - 1;
          if (m.inBuf['coal_coke'] <= 0) delete m.inBuf['coal_coke'];
          m.burn = BOILER_BURN_TICKS * 2;
        } else if (coal >= 1) {
          m.inBuf['coal_ore'] = coal - 1;
          if (m.inBuf['coal_ore'] <= 0) delete m.inBuf['coal_ore'];
          m.burn = BOILER_BURN_TICKS;
        } else {
          m.status = 'no-input';
          return;
        }
      }
      if (water < BOILER_WATER * dt) { m.status = 'no-input'; m.burn = Math.max(0, m.burn - dt); return; }
      const steam = m.outBuf['steam'] ?? 0;
      if (steam >= FLUID_CAP) { m.status = 'output-full'; return; }
      m.inBuf['water'] = water - BOILER_WATER * dt;
      addOut(state, m, 'steam', BOILER_STEAM * dt);
      m.burn -= dt;
      m.status = 'running';
      m.throughput = BOILER_STEAM * dt;
      return;
    }

    case 'turbine': {
      const steam = m.inBuf['steam'] ?? 0;
      const need = TURBINE_STEAM * dt;
      if (steam < need) { m.status = 'no-input'; return; }
      m.inBuf['steam'] = steam - need;
      if (m.inBuf['steam'] <= 0) delete m.inBuf['steam'];
      m.status = 'running';
      m.throughput = turbineOutput(m);
      return;
    }

    case 'miner': {
      if (!m.vein) { m.status = 'no-vein'; return; }
      const vein = state.veins.find(v => v.id === m.vein);
      if (!vein) { m.status = 'no-vein'; return; }
      if (!vein.infinite && vein.remaining <= 0) { m.status = 'depleted'; return; }
      if (def.power === 'coal') {
        const coke = m.inBuf['coal_coke'] ?? 0;
        const coal = m.inBuf['coal_ore'] ?? 0;
        if (m.counter >= MINER_ITEMS_PER_COAL) {
          if (coke >= 1) {
            m.inBuf['coal_coke'] = coke - 1;
            if (m.inBuf['coal_coke'] <= 0) delete m.inBuf['coal_coke'];
            m.counter = -MINER_ITEMS_PER_COAL; // 焦炭双倍耐久（80 件）
          } else if (coal >= 1) {
            m.inBuf['coal_ore'] = coal - 1;
            if (m.inBuf['coal_ore'] <= 0) delete m.inBuf['coal_ore'];
            m.counter = 0;
          } else {
            m.status = 'no-input';
            return;
          }
        }
      } else {
        if ((power.ratio.get(m.id) ?? 0) <= 0) { m.status = 'no-power'; return; }
      }
      const rate = minerRate(state, m);
      m.progress += (rate * dt) / TPS;
      let produced = 0;
      while (m.progress >= 1) {
        if (!vein.infinite && vein.remaining <= 0) { m.progress = 0; break; }
        if (outSpaceFor(state, m, vein.item) < 1) { m.status = 'output-full'; m.progress = Math.min(m.progress, 0.999); return; }
        m.outBuf[vein.item] = (m.outBuf[vein.item] ?? 0) + 1;
        recordProduced(state, vein.item, 1);
        if (!vein.infinite) {
          vein.remaining -= 1;
          if (vein.remaining <= 0) {
            vein.remaining = 0;
            state.machines.forEach(o => { if (o.vein === vein.id) o.status = 'depleted'; });
          }
        }
        m.progress -= 1;
        produced++;
        m.counter++;
        if (def.power === 'coal' && m.counter >= MINER_ITEMS_PER_COAL) break;
      }
      m.status = 'running';
      m.throughput = produced / dt;
      return;
    }

    case 'rubber': {
      if (!m.vein) { m.status = 'no-vein'; return; }
      const vein = state.veins.find(v => v.id === m.vein);
      if (!vein) { m.status = 'no-vein'; return; }
      if (!vein.infinite && vein.remaining <= 0) { m.status = 'depleted'; return; }
      m.progress += dt / (TPS * 1.5);
      let produced = 0;
      while (m.progress >= 1) {
        if (!vein.infinite && vein.remaining <= 0) { m.progress = 0; break; }
        if (outSpaceFor(state, m, vein.item) < 1) { m.status = 'output-full'; m.progress = Math.min(m.progress, 0.999); return; }
        m.outBuf[vein.item] = (m.outBuf[vein.item] ?? 0) + 1;
        recordProduced(state, vein.item, 1);
        if (!vein.infinite) vein.remaining -= 1;
        m.progress -= 1;
        produced++;
      }
      m.status = 'running';
      m.throughput = produced / dt;
      return;
    }

    default:
      break;
  }

  // 加工类机器
  pickAuto(m);
  if (!m.recipe) { m.status = 'no-recipe'; return; }
  const recipe = RECIPE_BY_ID[m.recipe];
  if (!recipe) { m.status = 'no-recipe'; return; }
  if (recipe.tier > def.tier) { m.status = 'no-recipe'; return; }

  // 供电检查
  if (def.power === 'steam') {
    const need = (recipe.steam ?? 0) * dt;
    if ((m.inBuf['steam'] ?? 0) < need) { m.status = 'no-input'; return; }
  } else if (def.power === 'eu') {
    if ((power.ratio.get(m.id) ?? 0) <= 0) { m.status = 'no-power'; return; }
  }

  if (m.progress <= 0) {
    if (!canStart(m, recipe)) { m.status = 'no-input'; return; }
    consumeInputs(m, recipe);
  }

  if (def.power === 'steam') {
    m.inBuf['steam'] = (m.inBuf['steam'] ?? 0) - (recipe.steam ?? 0) * dt;
    if (m.inBuf['steam'] <= 0) delete m.inBuf['steam'];
  }

  const seconds = Math.max(0.05, recipe.seconds / def.speed);
  m.progress += dt / (seconds * TPS);

  if (m.progress >= 1) {
    let ok = true;
    for (const [id, n] of Object.entries(recipe.output)) {
      if (outSpaceFor(state, m, id) < n) { ok = false; break; }
    }
    if (!ok) {
      m.progress = 0.999;
      m.status = 'output-full';
      if (m.auto) {
        // 自动模式下输出堵了就换配方，避免永久卡死
        const alt = candidateRecipes(m).find(r =>
          r.id !== m.recipe && canStart(m, r) &&
          Object.entries(r.output).every(([id, n]) => outSpaceFor(state, m, id) >= n));
        if (alt) { m.recipe = alt.id; m.progress = 0; m.status = 'idle'; }
      }
      return;
    }
    for (const [id, n] of Object.entries(recipe.output)) {
      m.outBuf[id] = (m.outBuf[id] ?? 0) + n;
      recordProduced(state, id, n);
    }
    m.progress = 0;
    m.status = 'running';
    m.throughput = 1 / seconds;
    return;
  }

  m.status = 'running';
  m.throughput = 1 / seconds;
}

export function tickMachines(state: GameState, dt: number, power: PowerReport): void {
  for (const m of state.machines) tickMachine(state, m, dt, power);
}