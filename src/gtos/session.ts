import { allowance, seconds } from './balance';
import { execute, parseCommand } from './commands';
import { createSpeed, type SpeedHooks } from './speed';
import type { CommandApi, CommandGame, CommandState, GtosHost, Result } from './types';

// Game.importSave writes backups, settles offline time and resets the active
// dimension. Restore only changed fields on the *current* live state instead.
// Some host transactions (auto crafting, board edits) replace Game.state.
function restore(state: CommandState, snapshot: string) {
  if (JSON.stringify(state) === snapshot) return;
  const old: CommandState = JSON.parse(snapshot);
  for (const key of Object.keys(state)) if (!Object.hasOwn(old, key)) delete state[key];
  for (const [key, value] of Object.entries(old)) {
    if (JSON.stringify(state[key]) !== JSON.stringify(value)) state[key] = value;
  }
}

export function createCommandRunner(bridge: GtosHost, hooks?: SpeedHooks) {
  const native = bridge.runGTOS;
  if (!native) throw Error('当前页面没有原版 GTOS');
  const game = bridge.Game as unknown as CommandGame;
  const api: CommandApi = {
    game, ui: bridge.ui, items: bridge.ITEMS,
    recipes: bridge.RECIPES ?? Object.values(bridge.RECIPE_BY_ID ?? {}),
    structures: bridge.STRUCTURES ?? [],
    version: bridge.EDITION?.version ?? '',
    dimension(id) {
      game.setDimension(id);
      bridge.ui.dim = id;
    },
    gtos: line => native(line),
  };
  function transaction(work: () => Result): Result {
    const dim = api.ui.dim;
    const snapshot = JSON.stringify(game.state);
    const credit = allowance(game.state);
    const bottle = game.state.timeBottle.seconds;
    let result: Result;
    try {
      game.setDimension(dim);
      result = work();
      // /tp updates the page dimension. Keep Game.count and storage in sync.
      if (api.ui.dim !== dim) game.setDimension(api.ui.dim);
      if (result.changed) {
        const s = game.state;
        const spent = seconds(bottle - s.timeBottle.seconds);
        const used = credit - allowance(s);
        if (spent > 0 || used > 0) {
          result.text += `\n耗瓶 ${spent} 秒，剩余 ${seconds(s.timeBottle.seconds)} 秒。开局额度` +
            (s.history.furnace && credit ? '已失效' : `消耗 ${used}，剩余 ${allowance(s)}`);
        }
        game.inspectSave?.(JSON.stringify(s));
        if (game.save() === false) throw Error('保存失败，已回滚。请检查存储空间或存档恢复提示');
      } else {
        // Read APIs may allocate space, casting, or storage records lazily.
        restore(game.state, snapshot);
      }
    } catch (error) {
      restore(game.state, snapshot);
      api.dimension(dim);
      throw error;
    }
    // Rendering is after the commit. Never rewind memory past a persisted write.
    if (result.changed || api.ui.dim !== dim) {
      try { bridge.render(); }
      catch { result.text += '\n画面刷新失败，请重新加载页面。'; }
    }
    return result;
  }
  const speed = createSpeed(game, transaction, hooks);
  function run(line: string): Result {
    const parsed = parseCommand(line);
    if (parsed.cmd === 'speed') return speed.command(parsed.args);
    const result = transaction(() => execute(api, line, parsed));
    if (result.changed || result.close || result.open) speed.stop();
    return result;
  }
  return Object.assign(run, { stopSpeed: speed.stop });
}
