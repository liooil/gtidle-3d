import { describe, expect, it, vi } from 'vitest';
import { initializeStarter } from '../src/gtos/balance';
import { parseCommand } from '../src/gtos/commands';
import { createCommandRunner } from '../src/gtos/session';
import { executeGtosBatch, GtosSnapshotManager } from '../src/agent/gtos';
import type { CommandState, Items } from '../src/gtos/types';
import type { GtIdleLiveBridge } from '../src/gtidle/live-types';

function fixture(seconds = 0, mode = 'demo') {
  const state: CommandState = {
    mode, inventory: {}, history: {}, settings: {}, tools: {}, devices: [], groups: [], containers: [], jobs: [],
    timeBottle: { seconds, rate: 1 }, environment: { elapsed: 7, weather: 'clear' }, stats: { clicks: 0 },
    pools: {
      'overworld:forest': { item: 'log', n: 20, work: 0 },
      'overworld:cave': { item: 'stone', n: 20, work: 0 },
      'overworld:lake': { item: 'water', n: 1000, work: 0 },
    },
  };
  initializeStarter(state);
  const ui = { dim: 'overworld' };
  const items: Items = {
    log: { name: '原木' }, stone: { name: '圆石', gatherRole: 'pick' }, water: { fluid: true },
    coal: { gatherRole: 'pick' }, sword: { tool: true, toolKind: 'sword' },
    wirelessChargerHV: { name: '无线充电器 MK III', device: true, wirelessCharger: true,
      wirelessSandboxOnly: true, nativeWirelessRecipe: 'HV 组装机' },
    solder: { electricTool: true, maxCharge: 1000 },
  };
  let active = ui.dim, rolls = 0;
  const pool = (dim: string, id: string) => state.pools[dim + ':' + id];
  const game = {
    state, save: vi.fn(() => true), importSave: vi.fn(), inspectSave: vi.fn(),
    advanceTime: vi.fn((simulated: number) => {
      state.environment.elapsed += simulated;
      return { simulated, spent: 0 };
    }), tick: vi.fn(),
    setDimension: (d: string) => { active = d; },
    dimensions: () => [{ id: 'overworld', name: '主世界' }, { id: 'moon', name: '月球' }],
    unlocked: () => true,
    progression: () => ({ nodes: [] as object[], next: null as object | null, completed: 0, total: 0 }),
    inventory: () => state.inventory, allFluid: () => ({}),
    count: (id: string) => state.inventory[id] ?? 0,
    pools: () => [
      { id: 'forest', name: '树林', table: [['log', 1]], defaultItem: 'log' },
      { id: 'cave', name: '洞穴', table: [['stone', 1], ['coal', 1]], defaultItem: 'stone' },
      { id: 'lake', name: '湖', table: [['water', 1]], defaultItem: 'water' },
    ],
    pool,
    skip: (dim: string, id: string) => { pool(dim, id).item = ++rolls === 3 ? 'coal' : 'stone'; },
    defaultResource: (dim: string, id: string) => { pool(dim, id).item = 'stone'; },
    probe: vi.fn(),
    gather: vi.fn((dim: string, id: string) => {
      const p = pool(dim, id);
      p.n--;
      state.stats.clicks++;
      state.inventory[p.item] = (state.inventory[p.item] ?? 0) + 1;
    }),
    craft: vi.fn(() => { throw Error('材料不足'); }),
    timeBottleInfo: () => ({ ...state.timeBottle, maxRate: 10 }),
    setTimeRate: (rate: number) => { state.timeBottle.rate = rate; },
    witherBattleInfo: () => ({ active: true, phase: 'counter', round: 1, elapsed: 1.5 }),
    witherBattleAction: vi.fn(),
    attackWither: vi.fn(),
  };
  const render = vi.fn();
  const native = vi.fn((line: string) => {
    if (line === 'info d1') return { text: 'd1  熔炉' };
    if (line.startsWith('config ')) return { text: '原版配置已更新', changed: true };
    return { text: '原版 ' + line + ' target=设备\nmode=模式\ncircuit=2' };
  });
  const bridge = { Game: game, ITEMS: items, ui, EDITION: { version: '0.13.12' },
    RECIPES: [{ id: 'bench', out: 'bench', n: 1 }], render, runGTOS: native } as unknown as GtIdleLiveBridge;
  return { bridge, game, state, ui, native, render, run: createCommandRunner(bridge), active: () => active };
}

describe('GTOS+ browser dispatch', () => {
  it('shares the live runner with the agent without a second commit or patching native GTOS', () => {
    const { bridge, game, native, render, run } = fixture();
    const snapshots = new GtosSnapshotManager();
    const page = { __GTIDLE_GTOS_PLUS__: { Game: game, runGTOS: run } };
    vi.stubGlobal('window', page);
    try {
      const result = executeGtosBatch(bridge, ['gather forest'], snapshots);
      expect(result.snapshotId).toBeTruthy();
      expect(result.anyChanged).toBe(true);
      expect(game.state.nativeStarter).toBe(799);
      expect(game.save).toHaveBeenCalledOnce();
      expect(render).toHaveBeenCalledOnce();
      expect(native).not.toHaveBeenCalled();
      expect(bridge.runGTOS).toBe(native);
      const other = fixture();
      executeGtosBatch(other.bridge, ['config d1 circuit=1']);
      expect(other.native).toHaveBeenCalledOnce();
      expect(other.game.save).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('preserves quoted IDs and rejects broken or multi-command input', () => {
    expect(parseCommand(' /CoNFig "一 号" target="二 号" ')).toEqual({ cmd: 'config', args: ['一 号', 'target=二 号'] });
    expect(parseCommand('/倍率 开启').cmd).toBe('speed');
    for (const line of [' ', 'items "坏引号', 'status\ngather cave']) expect(() => parseCommand(line)).toThrow();
  });

  it('keeps native config/help, with every same-name wireless entry and no write on queries', () => {
    const { run, native, game, render } = fixture();
    expect(run('/帮助 config').text).toContain('target=设备\nmode=模式\ncircuit=2');
    expect(run('help 加速').text).toContain('speed [on|off]');
    expect(run('status').text).toContain('0.13.12  普通');
    expect(run('recipe wirelessChargerHV').text).toContain('原版配方参考 · HV 组装机');
    expect(run('help').text).toMatch(/collect[\s\S]+wither[\s\S]+原版/);
    expect(run('help').text).not.toMatch(/\b(wait|clock|tick)\b/);
    expect(game.save).not.toHaveBeenCalled();
    const line = 'config "一 号" target="二 号"';
    expect(run(line).changed).toBe(true);
    expect(native).toHaveBeenLastCalledWith(line);
    expect(game.save).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('blocks clock shortcuts, even in sandbox and with mixed case/quotes', () => {
    const { run, native, game } = fixture(120, 'sandbox');
    expect(run('status').text).toContain('沙盒');
    for (const line of ['wait 60', '/WAIT 1', 'clock tick', '/ClOcK normal', '"tick" 1', '/run 3', '等待 6', 'w"a"it 1'])
      expect(() => run(line)).toThrow(/实时时钟/);
    expect(native).not.toHaveBeenCalled();
    expect(game.tick).not.toHaveBeenCalled();
    expect(game.advanceTime).not.toHaveBeenCalled();
  });

  it('counts main, required and optional nodes separately and uses the official next goal', () => {
    const { run, game, state } = fixture();
    const nodes = Array.from({ length: 64 }, (_, i) => ({
      id: 'n' + i, title: '节点' + i, desc: '', main: i < 34, optional: i >= 51, done: i < 50,
      ready: true, requires: [], goals: [],
    }));
    game.progression = () => ({ nodes, completed: 50, total: 51, next: nodes[50] });
    for (const cmd of ['status', 'goal', 'progress']) {
      expect(run(cmd).text).toContain('主线 34/34 · 非可选 50/51 · 全节点 50/64');
      expect(run(cmd).text).toContain('n50 节点50');
    }
    expect(run('goal n60').text).toContain('可选 · n60');
    nodes[50].done = true;
    nodes[51].done = true;
    state.space = { phase: 'landed', moonLanded: true };
    game.progression = () => ({ nodes, completed: 51, total: 51, next: null });
    expect(run('goal').text).toContain('主线 34/34 · 非可选 51/51 · 全节点 52/64 · 已登月\n非可选目标已全部完成');
  });

  it('consumes full fractional balance at host rate one, never using the starter', () => {
    const { run, state, game } = fixture(123.75);
    state.timeBottle.rate = 10;
    expect(run('speed').text).toContain('不为自动操作预留');
    expect(run('help 加速').text).toContain('不设固定倍率');
    expect(() => run('倍率 2')).toThrow(/on\|off/);
    expect(run('/rate on').text).toContain('耗瓶 123.75 秒');
    expect(game.advanceTime.mock.calls.map(([n]) => n)).toEqual([30, 30, 30, 30, 3.75]);
    expect(state.timeBottle).toEqual({ seconds: 0, rate: 1 });
    expect(state.environment.elapsed).toBe(130.75);
    expect(state.nativeStarter).toBe(800);
    expect(run('时间之瓶 关闭').text).toContain('不使用');
    expect(() => run('speed on')).toThrow('空瓶');
    expect(game.save).toHaveBeenCalledOnce();
  });

  it('rolls back a stalled clock, wrong delta, or failed save including the old rate', () => {
    const { run, game, state } = fixture(40);
    state.timeBottle.rate = 4;
    const before = structuredClone(state);
    for (const simulated of [0, 1, Number.NaN]) {
      game.advanceTime.mockReturnValueOnce({ simulated, spent: 0 });
      expect(() => run('加速 使用')).toThrow(/回滚/);
      expect(state).toEqual(before);
    }
    game.save.mockReturnValueOnce(false);
    expect(() => run('speed on')).toThrow(/保存失败/);
    expect(state).toEqual(before);
    run('speed off');
    expect(state.timeBottle).toEqual({ seconds: 40, rate: 1 });
  });

  it('commits paid slices once and cancels on stop, hide, state replacement or failed continuation', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      for (const action of ['off', 'hide', 'load', 'failure', 'finish']) {
        let visible = true;
        const { bridge, game, state } = fixture(65);
        const report = vi.fn();
        const run = createCommandRunner(bridge, { ready: () => visible, report });
        game.advanceTime.mockImplementationOnce(() => {
          vi.advanceTimersByTime(40);
          state.environment.elapsed += 0.25;
          return { simulated: 0.25, spent: 0 };
        });
        run('speed on');
        expect(state.timeBottle.seconds).toBe(64.75);
        expect(() => run('speed on')).toThrow(/重复/);
        if (action === 'off') run('speed off');
        if (action === 'hide') visible = false;
        if (action === 'load') game.state = structuredClone(state);
        if (action === 'failure') game.save.mockReturnValueOnce(false);
        vi.runAllTimers();
        expect(game.state.timeBottle.seconds).toBe(action === 'finish' ? 0 : 64.75);
        expect(game.state.environment.elapsed + game.state.timeBottle.seconds).toBe(72);
        expect(report.mock.lastCall?.[1]).toBe(false);
        if (action === 'failure') expect(report.mock.lastCall?.[2]).toBe(true);
        if (!visible) expect(() => run('speed on')).toThrow(/前台/);
      }
    } finally { vi.useRealTimers(); }
  });

  it('supports session-only dimension changes and reverses failures after state replacement', () => {
    const { run, ui, active, game, native, render, state } = fixture();
    run('dim 月球');
    expect(active()).toBe('moon');
    expect(render).toHaveBeenCalledOnce();
    expect(game.save).not.toHaveBeenCalled();
    native.mockImplementationOnce(() => {
      ui.dim = 'overworld';
      game.setDimension('overworld');
      game.state = { ...state, inventory: { log: 99 }, added: true };
      throw Error('设备不存在');
    });
    expect(() => run('deploy missing')).toThrow('设备不存在');
    expect(game.state).toEqual(state);
    expect([ui.dim, active()]).toEqual(['moon', 'moon']);
    expect(game.importSave).not.toHaveBeenCalled();
    expect(game.save).not.toHaveBeenCalled();
  });

  it('missing items, failed save checks and quota failures restore the entire command', () => {
    const { run, game, render, state } = fixture();
    const before = structuredClone(state);
    expect(() => run('craft bench')).toThrow('材料不足');
    expect(() => run('craft invalid')).toThrow('配方不存在');
    expect(() => run('gather forest hand 0')).toThrow(/整数/);
    game.inspectSave.mockImplementationOnce(() => { throw Error('验证失败'); });
    expect(() => run('gather forest 2')).toThrow('验证失败');
    expect(state).toEqual(before);
    expect(game.save).not.toHaveBeenCalled();
    game.save.mockReturnValueOnce(false);
    expect(() => run('collect forest log 2')).toThrow(/保存失败/);
    expect(state).toEqual(before);
    expect(render).not.toHaveBeenCalled();
  });

  it('discards lazily created records on reads', () => {
    const { run, native, state } = fixture();
    native.mockImplementationOnce(() => { state.tmp = []; return { text: 'ok' }; });
    run('find');
    expect(state).not.toHaveProperty('tmp');
  });
});

describe('GTOS+ charges', () => {
  it('applies restricted opening credit only once, ends at furnace, pays remainder from bottle', () => {
    const { run, state } = fixture(61);
    expect(run('fees').text).toContain('800/800');
    run('gather forest 2');
    run('gather cave');
    expect(state.nativeStarter).toBe(788);
    run('gather lake');
    expect(state.timeBottle.seconds).toBe(1);
    expect(state.nativeStarter).toBe(788);
    state.nativeStarter = 1;
    run('collect forest log 2');
    expect(state.nativeStarter).toBe(0);
    initializeStarter(state);
    expect(state.nativeStarter).toBe(0);
    expect(state.timeBottle.seconds).toBe(0);
    state.nativeStarter = 42;
    state.history.furnace = 1;
    expect(run('fees').text).toContain('额度 0/800');
    expect(() => run('gather forest')).toThrow(/不足/);
  });

  it('does not subsidize existing progress, sandbox, probes or non-overworld operations', () => {
    const { run, state } = fixture();
    expect(() => run('probe cave coal')).toThrow(/不足/);
    delete state.nativeStarter;
    state.stats.clicks = 1;
    initializeStarter(state);
    expect(() => run('gather cave')).toThrow(/不足/);
    state.nativeStarter = 800;
    run('dim moon');
    expect(() => run('explore cave')).toThrow(/不足/);
    expect(() => fixture(0, 'sandbox').run('gather forest')).toThrow(/不足/);
  });

  it('charges every reroll and pick strike, including the default reset', () => {
    const { run, state } = fixture(30);
    state.nativeStarter = 0;
    state.timeBottle.rate = 10; // The player can still set this in the host's own UI.
    run('collect cave coal 2');
    expect(state.timeBottle).toEqual({ seconds: 4, rate: 10 });
    run('default cave');
    run('explore cave');
    expect(state.timeBottle).toEqual({ seconds: 0, rate: 1 });
    expect(state.environment.elapsed).toBe(7);
  });

  it('undoes previous strikes and rerolls when the last click cannot be paid', () => {
    const { run, state, game } = fixture(25);
    state.nativeStarter = 0;
    const before = structuredClone(state);
    expect(() => run('collect cave coal 2')).toThrow(/回滚/);
    expect(game.gather).toHaveBeenCalledOnce();
    expect(state).toEqual(before);
    expect(game.save).not.toHaveBeenCalled();
  });

  it('bills wither per round, not per frame, and never advances the factory', () => {
    const { run, state, game } = fixture(24);
    state.inventory.sword = 1;
    let round = 1;
    game.witherBattleInfo = () => ({ active: true, phase: round > 2 ? 'victory' : 'counter', round, elapsed: 1.5 });
    game.attackWither.mockImplementation(() => { round++; });
    expect(run('wither fight sword').text).toContain('耗瓶 24 秒');
    expect(game.attackWither).toHaveBeenCalledTimes(2);
    expect(game.advanceTime).not.toHaveBeenCalled();
    round = 1;
    expect(() => run('wither fight sword')).toThrow(/不足/);
    expect(game.attackWither).toHaveBeenCalledTimes(2);
  });

  it('shows full tool charge by default and live EU after use', () => {
    const { run, state } = fixture();
    state.inventory.solder = 1;
    expect(run('inventory').text).toContain('1000/1000 EU');
    state.toolCharge = { solder: 40 };
    expect(run('inventory').text).toContain('40/1000 EU');
  });
});

it('lists 59 distinct extensions with individual help on 0.13.11 and 0.13.12', () => {
  for (const version of ['0.13.11', '0.13.12']) {
    const { bridge, native, game } = fixture();
    bridge.EDITION = { version };
    const run = createCommandRunner(bridge);
    expect(run('status').text).toContain(version);
    const groups = run('help').text.split('\n').slice(1, 8);
    const commands = groups.flatMap(group => group.split(/\s+/).slice(1));
    expect(commands).toHaveLength(59);
    expect(new Set(commands).size).toBe(59);
    for (const cmd of commands) expect(run('help ' + cmd).text.startsWith(cmd + ' ')).toBe(true);
    expect(native.mock.calls).toEqual([['help']]);
    expect(game.save).not.toHaveBeenCalled();
  }
});
