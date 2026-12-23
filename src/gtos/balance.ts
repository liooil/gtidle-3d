import type { CommandGame, CommandState, Items } from './types';

// Same save field and eligibility rules as native/src/gtos/balance.rs.
const STARTER = 800;
const ordinary = 1, mining = 10, fluid = 60, search = 2, round = 12;
const basic = new Set(['stone', 'coal', 'log', 'gravel', 'flint']);
const openingPools = new Set(['forest', 'river', 'cave']);
export const seconds = (value: number) => +value.toFixed(6);
export const speedWarning = 'speed on 将立即全速用尽时间之瓶，不为自动操作预留余额。';

// Web saves predate nativeStarter. Only an untouched ordinary save qualifies
// for initialization. A spent balance of zero must survive reloads/imports.
export function initializeStarter(state: CommandState) {
  if (state.mode === 'demo' && state.nativeStarter === undefined &&
      !state.stats.clicks && !state.stats.gathered && !state.stats.crafted &&
      !Object.keys(state.history).length) state.nativeStarter = STARTER;
}

export function allowance(state: CommandState): number {
  if (state.mode !== 'demo' || state.history.furnace) return 0;
  const left = state.nativeStarter ?? 0;
  return Number.isSafeInteger(left) ? Math.max(0, Math.min(STARTER, left)) : 0;
}

export function fees(state: CommandState): string {
  return `普通点击 ${ordinary}、采矿 ${mining}、装液 ${fluid}、探索/换池/探矿 ${search}、凋灵每回合 ${round} 瓶秒。\n` +
    `时间之瓶剩余 ${seconds(state.timeBottle.seconds)} 秒，开局额度 ${allowance(state)}/${STARTER}。\n` +
    '普通档限主世界 log、stone、coal、gravel、flint 采集及 forest、river、cave 探索/换池，制成熔炉后失效。\n' +
    speedWarning + '每额外推进 1 游戏秒耗 1 瓶秒，不能抵用开局额度。';
}

function debit(g: CommandGame, cost: number, eligible = false) {
  const s = g.state;
  const credit = eligible ? Math.min(allowance(s), cost) : 0;
  const price = cost - credit;
  const bottle = s.timeBottle;
  if (!Number.isFinite(bottle.seconds) || bottle.seconds < price)
    throw Error(`时间之瓶不足，此动作需 ${price} 秒，剩余 ${seconds(bottle.seconds)} 秒。整条命令已回滚`);
  if (credit) s.nativeStarter = allowance(s) - credit;
  bottle.seconds -= price;
  if (bottle.seconds === 0) bottle.rate = 1;
}

export function chargeClick(g: CommandGame, dim: string, items: Items, id: string) {
  const item = items[id];
  if (!item) throw Error('这里暂时没有发现资源，请探索');
  const cost = item.fluid ? fluid : item.gatherRole === 'pick' || id === 'aluminiumGravelOre' ? mining : ordinary;
  debit(g, cost, dim === 'overworld' && basic.has(id));
}

export function chargeSearch(g: CommandGame, dim: string, pool?: string) {
  // 探矿器的主动锁定和耗尽资源时的自动锁定都不能抵用开局额度。
  debit(g, search, dim === 'overworld' && !!pool && openingPools.has(pool));
}

export function chargeRound(g: CommandGame) {
  debit(g, round);
}
