import { describe, expect, it, vi } from 'vitest';
import { initializeStarter } from '../src/gtos/balance';
import { gtosPlusCommandNames, parseCommand } from '../src/gtos/commands';
import { classifyGtosCommand as classifyPlusGtos, gtosPolicyCommandNames } from '../src/gtos/policy';
import { createCommandRunner } from '../src/gtos/session';
import {
  classifyGtosCommand as classifyAgentGtos,
  classifyLegacyGtosCommand,
  executeGtosBatch,
  GtosSnapshotManager,
  isAllReadOnlyGtos,
} from '../src/agent/gtos';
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
    axe: { tool:true }, pick: { tool:true }, shovel: { tool:true }, drill: { tool:true, electric:true },
    stick: {}, resin: {}, sand: {}, aluminiumGravelOre: {}, zombie: { mobHealth:10 },
    bucket: { container:true }, forestry_colony: { requiredTool:'scoop' }, forestry_scoop: { tool:true },
    wirelessChargerHV: { name: '无线充电器 MK III', device: true, wirelessCharger: true,
      wirelessSandboxOnly: true, nativeWirelessRecipe: 'HV 组装机' },
    solder: { electricTool: true, maxCharge: 1000 },
  };
  let active = ui.dim, rolls = 0;
  const pool = (dim: string, id: string) => state.pools[dim + ':' + id];
  const game = {
    state, save: vi.fn(() => true), importSave: vi.fn(), inspectSave: vi.fn(),
    advanceTime: vi.fn(() => { throw Error('Only the host may advance time'); }), tick: vi.fn(),
    setDimension: (d: string) => { active = d; },
    dimensions: () => [{ id: 'overworld', name: '主世界' }, { id: 'moon', name: '月球' }],
    unlocked: () => true,
    progression: () => ({ nodes: [] as object[], next: null as object | null, completed: 0, total: 0 }),
    inventory: () => state.inventory, allFluid: () => ({}),
    count: (id: string) => (items[id]?.tool ? state.tools[id] : state.inventory[id]) ?? 0,
    forestryGatherTool: vi.fn(() => state.tools.forestry_scoop ? 'forestry_scoop' : null),
    pools: () => [
      { id: 'forest', name: '树林', table: [['log', 1]], defaultItem: 'log' },
      { id: 'cave', name: '洞穴', table: [['stone', 1], ['coal', 1]], defaultItem: 'stone' },
      { id: 'lake', name: '湖', table: [['water', 1]], defaultItem: 'water' },
    ],
    pool,
    skip: (dim: string, id: string) => { pool(dim, id).item = ++rolls === 3 ? 'coal' : 'stone'; },
    defaultResource: (dim: string, id: string) => { pool(dim, id).item = 'stone'; },
    probe: vi.fn(),
    gather: vi.fn((dim: string, id: string, tool: string) => {
      const p = pool(dim, id);
      if (tool !== 'hand') {
        const cost = items[tool].electric ? 10 : 1;
        if ((state.tools[tool] || 0) < cost) throw Error('工具耐久不足');
        state.tools[tool] -= cost;
      }
      p.n--;
      state.stats.clicks++;
      state.inventory[p.item] = (state.inventory[p.item] ?? 0) + 1;
    }),
    craft: vi.fn(() => { throw Error('材料不足'); }),
    timeBottleInfo: () => ({ ...state.timeBottle, maxRate: 10 }),
    setTimeRate: vi.fn((rate: number) => {
      if (!Number.isInteger(rate) || rate < 1 || rate > 10) throw Error('Invalid host rate');
      state.timeBottle.rate = state.timeBottle.seconds > 0 ? rate : 1;
      return state.timeBottle.rate;
    }),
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

describe('GTOS+ command policy contract', () => {
  it('declares an explicit policy for every GTOS+ command', () => {
    const names = gtosPlusCommandNames();
    expect(names).toContain('help');
    expect(gtosPolicyCommandNames()).toEqual(names);
    for (const name of names) {
      const policy = classifyPlusGtos(name);
      expect(policy, name).not.toBeNull();
      expect(policy?.category, name).not.toBe('unknown');
    }
  });

  it('classifies zero-argument commands and preserves every read/write boundary', () => {
    const queries = new Set([
      'help', 'status', 'progress', 'goal', 'dim', 'inventory', 'items', 'pools', 'recipe',
      'plan', 'jobs', 'fees', 'space', 'wither', 'speed', 'storage', 'slots', 'rule',
      'parts', 'power', 'dismantle', 'casting',
    ]);
    for (const name of gtosPlusCommandNames()) {
      const policy = classifyPlusGtos(name)!;
      expect(policy.category, name).toBe(name === 'quit' ? 'ui' : queries.has(name) ? 'read' : 'write');
    }
    expect(classifyPlusGtos('/STATUS')?.category).toBe('read');
    expect(classifyPlusGtos('帮助')?.category).toBe('read');
    expect(classifyPlusGtos('帮助 inventory')?.category).toBe('read');
    expect(classifyPlusGtos('速度')?.category).toBe('read');
    expect(classifyPlusGtos('find 电解')).toBeNull();
    expect(classifyPlusGtos('status\ngather forest')?.category).toBe('unknown');
    const branches: [string, string][] = [
      ['dim', 'read'], ['dim moon', 'ui'],
      ['gather forest 2', 'write'], ['collect forest log 2 hand', 'write'],
      ['speed', 'read'], ['speed 5x', 'write'], ['speed off', 'write'], ['倍率 2x', 'write'],
      ['wither', 'read'], ['wither fight sword', 'write'], ['wither claim', 'write'],
      ['slots d1 pipe', 'read'], ['slots d1 pipe 2', 'write'],
      ['rule d1 pipe', 'read'], ['rule d1 pipe off', 'write'],
      ['dismantle d1', 'read'], ['dismantle d1 confirm', 'write'],
      ['casting d1', 'read'], ['casting d1 lava', 'write'],
      ['quit', 'ui'],
    ];
    for (const [line, category] of branches) expect(classifyPlusGtos(line)?.category, line).toBe(category);
  });

  it('shares that policy with the agent only for the same game instance', () => {
    const { game, run } = fixture();
    const page = { __GTIDLE_GTOS_PLUS__: { Game: game, runGTOS: run, commandPolicy: { version: 1, classify: classifyPlusGtos } } };
    vi.stubGlobal('window', page);
    try {
      const agent = (line: string, source: unknown = game) => classifyAgentGtos(line, source as GtIdleLiveBridge['Game']);
      expect(agent('status')).toMatchObject({ raw: 'status', verb: 'status', category: 'read' });
      for (const line of ['status', 'progress', 'goal', 'inventory', 'recipe bench', 'jobs', 'fees', 'space', 'slots d1 pipe', 'dismantle d1', 'casting d1']) {
        expect(agent(line).category, line).toBe('read');
      }
      for (const line of ['gather forest', 'speed 5x', 'dim moon', 'slots d1 wire:eu:in 2', 'rule d1 pipe off', 'dismantle d1 confirm', 'casting d1 lava', 'wither claim', 'quit']) {
        expect(agent(line).category, line).not.toBe('read');
      }
      expect(agent('speed 5x')).toMatchObject({ category: 'write', riskNote: expect.any(String) });
      expect(isAllReadOnlyGtos([agent('status'), agent('inventory')])).toBe(true);
      expect(isAllReadOnlyGtos([agent('status'), agent('gather forest')])).toBe(false);
      expect(classifyLegacyGtosCommand('status').category).toBe('unknown');
      expect(agent('status', fixture().game).category).toBe('unknown');
      expect(agent('status;gather forest').category).toBe('unknown');
      expect(agent('find 电解').category).toBe('read');
    } finally { vi.unstubAllGlobals(); }
  });
});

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
      game.state.timeBottle.seconds = 20;
      const speeds = executeGtosBatch(bridge, ['speed 5x', 'speed', 'speed 3'], snapshots);
      expect(speeds.results.map(r => [r.ok, r.changed])).toEqual([[true,true], [true,false], [false,false]]);
      expect(game.state.timeBottle).toEqual({ seconds: 20, rate: 5 });
      expect(game.save).toHaveBeenCalledTimes(2);
      expect(render).toHaveBeenCalledTimes(2);
      const other = fixture();
      executeGtosBatch(other.bridge, ['config d1 circuit=1']);
      expect(other.native).toHaveBeenCalledOnce();
      expect(other.game.save).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('preserves quoted IDs and rejects broken or multi-command input', () => {
    expect(parseCommand(' /CoNFig "一 号" target="二 号" ')).toEqual({ cmd: 'config', args: ['一 号', 'target=二 号'] });
    expect(parseCommand('/倍率 5x').cmd).toBe('speed');
    for (const line of [' ', 'items "坏引号', 'status\ngather cave']) expect(() => parseCommand(line)).toThrow();
  });

  it('keeps native config/help, with every same-name wireless entry and no write on queries', () => {
    const { run, native, game, render } = fixture();
    expect(run('/帮助 config').text).toContain('target=设备\nmode=模式\ncircuit=2');
    expect(run('help 加速').text).toContain('speed [1x|2x|5x|10x|off]');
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

  it.each([1, 2, 5, 10])('sets only host rate %ix, saving once across aliases and identical requests', rate => {
    const { run, game, state, render } = fixture(123.75);
    state.timeBottle.rate = 4; // valid native state, not a selectable GTOS+ gear
    expect(run('speed').text).toMatch(/4x.*123\.75.*1x.*2x.*5x.*10x/);
    expect(game.save).not.toHaveBeenCalled();
    expect(run('/SpEeD ' + rate + 'X').changed).toBe(true);
    for (const cmd of ['/rate ' + rate, '加速 ' + rate + '×', '倍率 ' + rate + 'x',
      '时间之瓶 ' + rate, '速度 ' + rate]) expect(run(cmd).changed).toBeFalsy();
    expect(game.setTimeRate.mock.calls).toEqual([[rate]]);
    expect(state.timeBottle).toEqual({ seconds: 123.75, rate });
    expect(state.environment.elapsed).toBe(7);
    expect(state.nativeStarter).toBe(800);
    expect(game.inspectSave).toHaveBeenCalledOnce();
    expect(game.save).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledOnce();
    expect(game.advanceTime).not.toHaveBeenCalled();
    expect(game.tick).not.toHaveBeenCalled();
  });

  it('rejects retired actions, non-UI integers and malformed rates before calling the host', () => {
    const { run, game, state, native } = fixture(40);
    state.timeBottle.rate = 3;
    const before = structuredClone(state);
    for (const option of ['ON', '开启', '使用', '0', '3', '4x', '6', '7', '8', '9X', '11',
      '2.0', '01', '+2', '2e0', '0xa', 'NaN', '10xx', '5 x', '10x off', 'off on'])
      expect(() => run('speed ' + option)).toThrow(/原版档位.*1x.*2x.*5x.*10x/);
    expect(state).toEqual(before);
    expect(game.setTimeRate).not.toHaveBeenCalled();
    expect(game.save).not.toHaveBeenCalled();
    expect(native).not.toHaveBeenCalled();
  });

  it('rejects empty bottles, including a stale rate, and always allows normal speed', () => {
    const { run, game, state } = fixture(0);
    state.timeBottle.rate = 5;
    const before = structuredClone(state);
    for (const option of ['2', '5x', '10X']) expect(() => run('加速 ' + option)).toThrow(/空瓶/);
    expect(state).toEqual(before);
    expect(game.setTimeRate).not.toHaveBeenCalled();
    expect(game.save).not.toHaveBeenCalled();
    expect(run('speed OFF').changed).toBe(true);
    expect(state.timeBottle).toEqual({ seconds: 0, rate: 1 });
    expect(game.save).toHaveBeenCalledOnce();
  });

  it('rolls back a clamped or inconsistent setter, failed validation and failed save', () => {
    const { run, game, state, render } = fixture(40);
    state.timeBottle.rate = 4;
    const before = structuredClone(state);
    game.setTimeRate.mockImplementationOnce(() => {
      state.timeBottle = { rate: 1, seconds: 0 };
      return 1;
    });
    expect(() => run('speed 5x')).toThrow(/回滚/);
    expect(state).toEqual(before);
    game.setTimeRate.mockReturnValueOnce(10);
    expect(() => run('speed 10')).toThrow(/回滚/);
    expect(state).toEqual(before);
    game.inspectSave.mockImplementationOnce(() => { throw Error('validation'); });
    expect(() => run('速度 2x')).toThrow('validation');
    expect(state).toEqual(before);
    expect(game.save).not.toHaveBeenCalled();
    game.save.mockImplementationOnce(() => {
      state.inventory.log = 4;
      state.timeBottle.seconds = 0;
      return false;
    });
    expect(() => run('speed 5x')).toThrow(/保存失败/);
    expect(state).toEqual(before);
    expect(render).not.toHaveBeenCalled();
    expect(game.advanceTime).not.toHaveBeenCalled();
  });

  it('leaves native speed active across writes and quit, with no pending work on another save', () => {
    vi.useFakeTimers();
    try {
      const { run, state, game } = fixture(65);
      for (const off of ['off', '关闭', '不使用', '1x']) {
        run('speed 10');
        run('config d1 circuit=2');
        expect(run('quit').close).toBe(true);
        expect(state.timeBottle).toEqual({ seconds: 65, rate: 10 });
        run('时间之瓶 ' + off);
        expect(state.timeBottle).toEqual({ seconds: 65, rate: 1 });
      }
      run('speed 2');
      game.state = structuredClone(state);
      game.state.timeBottle = { seconds: 50, rate: 5 };
      expect(vi.getTimerCount()).toBe(0);
      expect(run('speed').text).toMatch(/5x.*剩余 50 秒/);
      expect(state.timeBottle).toEqual({ seconds: 65, rate: 2 });
      expect(game.advanceTime).not.toHaveBeenCalled();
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

describe('GTOS+ gathering presets', () => {
  it('reselects on each click, with numeric counts and explicit overrides', () => {
    const { run, game, state } = fixture();
    state.settings.gatherTools = { axe:'axe' };
    state.tools = { axe:2, pick:2 };
    run('gather forest hand');
    run('gather forest pick 2');
    run('gather forest');
    run('gather forest 2');
    expect(game.gather.mock.calls.map(c=>c[2])).toEqual(['hand','pick','pick','axe','axe','hand']);
    expect(state.tools).toEqual({ axe:0, pick:0 });
    expect(state.nativeStarter).toBe(794);
    expect(game.save).toHaveBeenCalledTimes(4);
    expect(run('help gather').text).toMatch(/预设.*hand/);
    expect(run('help collect').text).toMatch(/预设.*hand/);
  });

  it('selects actual resource slots, independent of pricing, and leaves buckets to the host', () => {
    const { run, state, game } = fixture(500);
    state.settings.gatherTools = { axe:'axe', pick:'pick', shovel:'shovel', sword:'sword', bucket:'bucket' };
    state.tools = { axe:10, pick:10, shovel:10, sword:10 };
    state.inventory.bucket = 1;
    for (const id of ['resin','stone','stick','zombie','sand','aluminiumGravelOre']) {
      state.pools['overworld:forest'].item = id;
      run('gather forest');
    }
    run('gather lake');
    expect(game.gather.mock.calls.map(c=>c[2])).toEqual(['axe','pick','sword','sword','shovel','shovel','hand']);
    expect(state.settings.gatherTools.bucket).toBe('bucket');
  });

  it('falls back for missing or invalid mounts and uses exactly 10 per electric click', () => {
    const { run, state, game } = fixture();
    state.inventory.log = 8;
    for (const axe of ['missing','log','axe']) {
      state.settings.gatherTools = { axe };
      run('gather forest');
    }
    state.settings.gatherTools = { axe:'drill' };
    state.tools.drill = 9;
    run('gather forest');
    expect(state.tools.drill).toBe(9);
    state.tools.drill = 10;
    run('gather forest 2');
    expect(state.tools.drill).toBe(0);
    expect(game.gather.mock.calls.map(c=>c[2])).toEqual(['hand','hand','hand','hand','drill','hand']);
  });

  it('uses the resource after a seek and reevaluates wear throughout collect', () => {
    const { run, game, state } = fixture(100);
    state.settings.gatherTools = { axe:'axe', pick:'pick', sword:'sword' };
    state.tools = { axe:1, pick:5, sword:2 };
    state.pools['overworld:cave'].item = 'stick';
    run('collect cave coal 2');
    run('collect forest log 2');
    run('collect forest log 2 hand');
    run('collect forest log 2 sword');
    expect(game.gather.mock.calls.map(c=>c[2])).toEqual(['pick','pick','axe','hand','hand','hand','sword','sword']);
    expect(state.tools).toEqual({ axe:0, pick:3, sword:0 });
  });

  it('uses the forestry candidate before a normal slot and avoids spending it for forced hand', () => {
    const { run, game, state } = fixture(10);
    state.settings.gatherTools = { pick:'pick' };
    state.tools = { forestry_scoop:1, pick:3 };
    state.pools['overworld:forest'].item = 'forestry_colony';
    expect(() => run('gather forest hand')).toThrow(/专用工具/);
    expect(state.tools.forestry_scoop).toBe(1);
    run('gather forest');
    expect(game.gather).toHaveBeenCalledWith('overworld','forest','forestry_scoop');
    expect(state.tools).toEqual({ forestry_scoop:0, pick:3 });
  });

  it('rolls back tool wear, spending and previous hits on explicit shortfall or failed save', () => {
    const { run, game, state } = fixture(50);
    state.settings.gatherTools = { axe:'axe' };
    state.tools.axe = 1;
    const before = structuredClone(state);
    expect(() => run('collect forest log 2 axe')).toThrow(/耐久/);
    expect(game.save).not.toHaveBeenCalled();
    expect(state).toEqual(before);
    game.save.mockReturnValueOnce(false);
    expect(() => run('gather forest')).toThrow(/保存失败/);
    expect(state).toEqual(before);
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
    state.tools.sword = 1;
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
