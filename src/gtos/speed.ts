import { seconds } from './balance';
import type { CommandGame, Result } from './types';

// The host setter accepts every integer from 1 to 10. Match its UI instead.
const rates = [1, 2, 5, 10];
const choices = rates.map(rate => rate + 'x');
export const speedUsage = 'speed [' + choices.join('|') + '|off]';
export const speedHint = 'speed 查看倍率和余额，' + choices.join(' / ') +
  ' 可选。关窗后按原版倍率运行，speed off 恢复常速。';

export function speed(game: CommandGame, args: string[], commit: (work: () => Result) => Result): Result {
  const { rate, seconds: balance } = game.state.timeBottle;
  const status = (value: number) => `原版倍率 ${value}x，时间之瓶剩余 ${seconds(balance)} 秒`;
  if (!args.length) return { text: status(rate) + '。可选 ' + choices.join(' / ') + '。' };

  const option = args[0].toLowerCase();
  const value = ['off', '关闭', '不使用'].includes(option) ? '1' : option.replace(/[x×]$/, '');
  const requested = rates.find(n => String(n) === value);
  if (args.length !== 1 || requested === undefined)
    throw Error('请指定原版档位，例 speed 5x。用法 ' + speedUsage);
  if (requested > 1 && (!Number.isFinite(balance) || balance <= 0)) throw Error('空瓶，无法加速');
  if (rate === requested) return { text: status(rate) };

  // Only the game loop advances time and settles the cost of acceleration.
  return commit(() => {
    const applied = game.setTimeRate(requested);
    if (applied !== requested || game.state.timeBottle.rate !== requested)
      throw Error('原版未接受该倍率，已回滚');
    return { text: status(applied), changed: true };
  });
}
