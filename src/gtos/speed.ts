import { seconds, speedWarning } from './balance';
import type { CommandGame, CommandState, Result } from './types';

export const speedUsage = 'speed [on|off]';
const epsilon = 1e-9; // The host ignores smaller remainders.
const sliceMs = 32;

export interface SpeedHooks {
  ready(): boolean;
  report(text: string, running: boolean, failed?: boolean): void;
}

// At rate 1 the host never debits the bottle itself. Use only completed
// simulation time, including a fractional final tick. Never invent wall time.
function advancePaid(game: CommandGame): Result {
  const state = game.state, bottle = state.timeBottle;
  game.setTimeRate(1);
  const deadline = performance.now() + sliceMs;
  const canContinue = () => performance.now() < deadline;
  do {
    const before = bottle.seconds;
    const request = Math.min(before, 30);
    const elapsed = state.environment.elapsed;
    const { simulated, spent } = game.advanceTime(request, canContinue);
    const delta = state.environment.elapsed - elapsed;
    if (game.state !== state || bottle !== state.timeBottle || bottle.rate !== 1 ||
        bottle.seconds !== before || spent !== 0 || !Number.isFinite(simulated) ||
        simulated <= 0 || simulated > request + epsilon || !Number.isFinite(delta) ||
        Math.abs(delta - simulated) > Math.max(epsilon, Number.EPSILON * Math.abs(elapsed) * 2))
      throw Error('原版模拟未按请求推进，已回滚本批加速');
    bottle.seconds = before - simulated;
    if (bottle.seconds <= epsilon) bottle.seconds = 0;
  } while (bottle.seconds > 0 && canContinue());
  return { text: '时间之瓶' + (bottle.seconds ? '全速推进中' : '已用尽，恢复常速'), changed: true };
}

// Each slice is a validated save. Yield for user input between commits.
// A pending job is tied to this page and save, never persisted as a rate.
export function createSpeed(game: CommandGame, commit: (work: () => Result) => Result, hooks?: SpeedHooks) {
  let job: { state: CommandState; initial: number; left: number; timer?: ReturnType<typeof setTimeout> } | undefined;
  const ready = () => !hooks || hooks.ready();
  function stop(reason = '已停止加速', failed = false) {
    if (!job) return;
    clearTimeout(job.timer);
    const text = reason + '，已推进 ' + seconds(job.initial - job.left) + ' 秒，剩余 ' + seconds(job.left) + ' 瓶秒';
    job = undefined;
    hooks?.report(text, false, failed);
  }
  function step(current: NonNullable<typeof job>): Result {
    const result = commit(() => advancePaid(game));
    current.left = current.state.timeBottle.seconds;
    if (current.left === 0) stop('时间之瓶已用尽');
    else {
      current.timer = setTimeout(() => {
        if (current !== job) return;
        const { state } = game;
        if (!ready() || state !== current.state || state.timeBottle.rate !== 1 ||
            state.timeBottle.seconds !== current.left) return stop();
        try { step(current); }
        catch (error) { stop(error instanceof Error ? error.message : String(error), true); }
      }, 0);
      hooks?.report('全速推进中，已推进 ' + seconds(current.initial - current.left) + ' 秒，剩余 ' +
        seconds(current.left) + ' 瓶秒', true);
    }
    return result;
  }
  function command(args: string[]): Result {
    const { state } = game;
    const { seconds: balance, rate } = state.timeBottle;
    if (job && job.state !== state) stop();
    const option = args[0]?.toLowerCase();
    if (!args.length) {
      const mode = job ? '全速推进中' : rate > 1 ? '原版实时加速中' : '不使用时间之瓶';
      return { text: mode + '，剩余 ' + seconds(balance) + ' 秒。' + (job ? 'speed off 停止' : speedWarning) };
    }
    if (args.length !== 1) throw Error(speedUsage);
    if (['off', '关闭', '不使用'].includes(option)) {
      stop();
      const text = '不使用时间之瓶，剩余 ' + seconds(balance) + ' 秒';
      if (rate === 1) return { text };
      return commit(() => { game.setTimeRate(1); return { text, changed: true }; });
    }
    if (!['on', '开启', '使用'].includes(option)) throw Error(speedUsage);
    if (job) throw Error('正在全速推进，请勿重复开启');
    if (!Number.isFinite(balance) || balance <= epsilon) throw Error('空瓶，无法加速');
    if (!ready()) throw Error('请在前台打开 GTOS+ 面板后再加速');
    job = { state, initial: balance, left: balance };
    try { return step(job); }
    catch (error) { job = undefined; throw error; }
  }
  return { command, stop };
}
