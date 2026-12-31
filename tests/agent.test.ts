import { describe, expect, it, vi } from 'vitest';
import {
  classifyGtosCommand,
  executeGtosBatch,
  GtosSnapshotManager,
  isAllReadOnlyGtos,
} from '../src/agent/gtos';
import { classifyGtosCommand as classifyPlusGtos } from '../src/gtos/policy';
import {
  buildDeepSeekMessages,
  buildDeepSeekRequestBody,
  SseStreamAccumulator,
} from '../src/agent/llm';
import { renderAgentMarkdown } from '../src/agent/markdown';
import {
  grepSourceIndex,
  LiveSourceIndexLoader,
  parseGtIdleBundleSource,
  readSourceModule,
} from '../src/agent/source-index';
import { formatSessionAsMarkdown } from '../src/agent/storage';
import { buildCompactTurnContext, executeAgentTool, safeEvalMath } from '../src/agent/tools';
import type { StoredMessage } from '../src/agent/types';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';

function makeMockBridge(): GtIdleLiveBridge {
  const state: Record<string, any> = {
    version: 1,
    mode: 'normal',
    inventory: { ironPlate: 42, itemPipe: 12 },
    devices: [
      {
        id: 'd10',
        type: 'mvElectrolyzer',
        dim: 'garden1',
        label: '燃料电解1',
        deployed: true,
        status: '运行',
        paused: false,
        energy: 4000,
        config: { overclock: true, circuit: 1 },
        itemBuffer: { in: { saltDust: 6 }, out: { sodiumDust: 3 } },
        fluids: { chlorine: 3000 },
      },
      {
        id: 'd11',
        type: 'mvChemicalReactor',
        dim: 'garden1',
        deployed: true,
        status: '缺电',
        paused: false,
        energy: 0,
        config: { overclock: true },
      },
    ],
    containers: [
      {
        id: 'c20',
        type: 'largeChest',
        dim: 'garden1',
        label: '原料箱',
        deployed: true,
        inventory: { saltDust: 120, ironPlate: 64 },
      },
    ],
    edges: [
      { id: 'e1', kind: 'item', material: 'itemPipe', from: 'c20', to: 'd10' },
      { id: 'e2', kind: 'pipe', material: 'pipe', from: 'd10', to: 'd11', fluid: 'chlorine' },
    ],
    positions: {
      'connection:garden1:d10': { x: 0, y: 0, w: 240, h: 480 },
    },
  };

  const items: GtIdleLiveBridge['ITEMS'] = {
    mvElectrolyzer: { name: 'MV 电解机', device: true, tier: 'MV', voltage: 128, maxEut: 128 },
    mvChemicalReactor: { name: 'MV 化学反应釜', device: true, tier: 'MV', voltage: 128, maxEut: 128 },
    lvChemicalReactor: { name: 'LV 化学反应釜', device: true, tier: 'LV', voltage: 32, maxEut: 32 },
    largeChest: { name: '大箱子', container: true, slots: 54 },
    saltDust: { name: '盐粉' },
    sodiumDust: { name: '钠粉' },
    chlorine: { name: '氯气', fluid: true },
    ironPlate: { name: '铁板' },
    itemPipe: { name: '物品管道' },
    pipe: { name: '流体管道' },
    platinumSludgeSmall: { name: '铂系矿泥小堆' },
  };

  const recipes = [
    {
      id: 'rc_plat_sludge',
      out: 'platinumSludgeSmall',
      n: 1,
      machine: 'lvChemicalReactor',
      eut: 30,
      seconds: 2.5,
      circuit: 1,
      hvContent: true,
      input: { saltDust: 1 },
    },
  ];

  const bridge: GtIdleLiveBridge = {
    Game: {
      state: state as any,
      node: id => [...state.devices, ...state.containers].find((x: any) => x.id === id) ?? null,
      connect: () => true,
      disconnect: () => true,
      save: vi.fn(),
      dimensions: () => [{ id: 'overworld', name: '主世界' }, { id: 'garden1', name: '花园 #1' }],
      energyCapacity: () => 20000,
      itemSlots: () => ({ in: 2, out: 1 }),
      automaticMachine: () => false,
      canAdjustOverclock: () => true,
      machineRecipes: type => (type === 'lvChemicalReactor' ? recipes : []),
      recipeForMachine: r => r,
      exportSave: () => JSON.stringify(state),
      importSave: (raw: string) => {
        const next = JSON.parse(raw);
        Object.assign(state, next);
      },
    },
    ui: { dim: 'garden1', tab: 'factory', factorySub: '连接' },
    ITEMS: items,
    RECIPES: recipes,
    RECIPE_BY_ID: { rc_plat_sludge: recipes[0] },
    EDITION: { version: '0.13.8' },
    render: vi.fn(),
    attempt: fn => fn(),
    runGTOS: cmd => {
      if (cmd.startsWith('find')) return { text: 'd10  MV 电解机', changed: false };
      if (cmd.startsWith('config d10 overclock=off')) {
        state.devices[0].config.overclock = false;
        return { text: '配置已更新 d10 overclock=off', changed: true };
      }
      throw new Error('未知命令');
    },
  };
  return bridge;
}

describe('GTOS classification & snapshot rollback', () => {
  it('classifies read, write, ui, sandbox, and Chinese alias commands', () => {
    expect(classifyGtosCommand('find 电解').category).toBe('read');
    expect(classifyGtosCommand('查找 电解').category).toBe('read');
    expect(classifyGtosCommand('info d10').category).toBe('read');
    expect(classifyGtosCommand('config d10 overclock=off').category).toBe('write');
    expect(classifyGtosCommand('配置 d10').category).toBe('ui');
    expect(classifyGtosCommand('locate d10').category).toBe('ui');
    expect(classifyGtosCommand('connect d10 d11 pipe').category).toBe('write');
    expect(classifyGtosCommand('/give iron 64').category).toBe('sandbox');
    expect(isAllReadOnlyGtos([classifyGtosCommand('find'), classifyGtosCommand('ports d10')])).toBe(true);
    expect(isAllReadOnlyGtos([classifyGtosCommand('find'), classifyGtosCommand('pause d10')])).toBe(false);
  });

  it('auto-approves live GTOS+ queries but keeps write, UI and unknown approval', async () => {
    const bridge = makeMockBridge();
    const approvalSpy = vi.fn(async req => ({
      approvedCommands: req.commands.map((c: any) => c.raw),
      rejectedCommands: [],
    }));
    const ctx: any = {
      bridge,
      sourceLoader: new LiveSourceIndexLoader(() => '0.13.8'),
      snapshots: new GtosSnapshotManager(3),
      permissionMode: 'workspace' as const,
      requestGtosApproval: approvalSpy,
    };
    const run = vi.fn((line: string) => ({ text: 'GTOS+ ' + line, changed: line.startsWith('speed ') }));
    const page = { __GTIDLE_GTOS_PLUS__: { Game: bridge.Game, runGTOS: run, commandPolicy: { version: 1, classify: classifyPlusGtos } } };
    vi.stubGlobal('window', page);
    try {
      const reads = ['status', 'progress', 'inventory', 'recipe bench', 'speed', 'jobs'];
      const ro = JSON.parse(await executeAgentTool('gtos_execute', JSON.stringify({ commands: reads }), ctx));
      expect(ro.autoApprovedReadOnly).toBe(true);
      expect(ro.anyChanged).toBe(false);
      expect(ro.snapshotId).toBeUndefined();
      expect(approvalSpy).not.toHaveBeenCalled();
      expect(run.mock.calls.map(c => c[0])).toEqual(reads);

      const wr = JSON.parse(await executeAgentTool('gtos_execute', JSON.stringify({ commands: ['speed 5x'] }), ctx));
      expect(wr.autoApprovedReadOnly).toBe(false);
      expect(wr.anyChanged).toBe(true);
      expect(wr.snapshotId).toBeTruthy();
      expect(approvalSpy).toHaveBeenCalledTimes(1);
      expect(approvalSpy.mock.calls[0][0].commands[0]).toMatchObject({ raw: 'speed 5x', verb: 'speed', category: 'write' });

      const ui = JSON.parse(await executeAgentTool('gtos_execute', JSON.stringify({ commands: ['dim moon'] }), ctx));
      expect(ui.autoApprovedReadOnly).toBe(false);
      expect(approvalSpy).toHaveBeenCalledTimes(2);
      expect(approvalSpy.mock.calls[1][0].commands[0]).toMatchObject({ verb: 'dim', category: 'ui' });

      const unknown = JSON.parse(await executeAgentTool('gtos_execute', JSON.stringify({ commands: ['not-a-command'] }), ctx));
      expect(unknown.autoApprovedReadOnly).toBe(false);
      expect(approvalSpy).toHaveBeenCalledTimes(3);
      expect(approvalSpy.mock.calls[2][0].commands[0]).toMatchObject({ category: 'unknown' });
    } finally { vi.unstubAllGlobals(); }
  });

  it('captures pre-write snapshot and rolls back Game.state cleanly', () => {
    const bridge = makeMockBridge();
    const snaps = new GtosSnapshotManager(3);
    const res = executeGtosBatch(bridge, ['config d10 overclock=off'], snaps, '关掉超频');
    expect(res.anyChanged).toBe(true);
    expect(res.snapshotId).toBeTruthy();
    expect((bridge.Game.state.devices[0] as any).config.overclock).toBe(false);

    const rb = snaps.rollback(bridge, res.snapshotId);
    expect(rb.ok).toBe(true);
    expect((bridge.Game.state.devices[0] as any).config.overclock).toBe(true);
    expect(snaps.list().length).toBe(0);
  });
});

describe('Source bundle indexer', () => {
  it('unpacks classic modules[], skips data/audio modules, and supports grep & read', () => {
    const fakeModules = [
      '"use strict";\n// Generated catalog: each item and recipe is stored exactly once.\n' + 'x'.repeat(800_000),
      '/*! pinyin-pro 3.29.5 */\nconst p = 1;',
      '"use strict";\n// Generated native machine loops; see research/machine-sounds.json.\nconst s = 1;',
      '"use strict";\n// Generated from src/core.\nfunction demo(){const g=[];for(const h of []){}return g;}\nfunction calcOverclock(eut, maxEut) {\n  return eut * 4 <= maxEut;\n}',
      '"use strict";\nconst GAME_CHANGELOG = [{ version: "0.13.8", notes: ["MV overclock fix"] }];',
    ];
    const bundleText = `(()=>{const modules=${JSON.stringify(fakeModules)};for(const source of modules){}})();`;
    const idx = parseGtIdleBundleSource(bundleText, '0.13.8', '/script.js');

    expect(idx.totalModules).toBe(5);
    expect(idx.skippedModules.length).toBe(3);
    expect(idx.indexedModules.length).toBe(2);
    expect(idx.indexedModules.map(m => m.name)).toContain('mod-003-core.js');
    expect(idx.indexedModules.map(m => m.name)).toContain('mod-004-changelog.js');

    const grep = grepSourceIndex(idx, 'calcOverclock');
    expect(grep.hits.length).toBe(1);
    expect(grep.hits[0].module).toBe('mod-003-core.js');
    expect(grep.hits[0].line).toBe(4);

    const read = readSourceModule(idx, 'mod-003-core.js', 3, 3);
    expect(read.content).toContain('4: function calcOverclock');
  });
});

describe('DeepSeek wire formatting & SSE streaming', () => {
  it('preserves reasoning_content on every assistant message when thinking is enabled and attaches images', async () => {
    const history: StoredMessage[] = [
      {
        id: 'm1',
        sessionId: 's1',
        seq: 1,
        role: 'user',
        content: '看看这张图',
        injectedContext: '[实时上下文] 版本=0.13.8',
        attachmentIds: ['att1'],
        createdAt: 1000,
      },
      {
        id: 'm2',
        sessionId: 's1',
        seq: 2,
        role: 'assistant',
        content: '',
        reasoning_content: '先查一下节点',
        tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'save_summary', arguments: '{}' } }],
        createdAt: 1001,
      },
      {
        id: 'm3',
        sessionId: 's1',
        seq: 3,
        role: 'tool',
        tool_call_id: 'tc1',
        tool_name: 'save_summary',
        content: '{"ok":true}',
        createdAt: 1002,
      },
      {
        id: 'm4',
        sessionId: 's1',
        seq: 4,
        role: 'assistant',
        content: '完成分析',
        createdAt: 1003,
      },
    ];

    const wire = await buildDeepSeekMessages(
      'STATIC_SYS',
      history,
      async id => (id === 'att1' ? 'data:image/webp;base64,AAAA' : null),
    );

    expect(wire[0]).toEqual({ role: 'system', content: 'STATIC_SYS' });
    expect(Array.isArray(wire[1].content)).toBe(true);
    expect((wire[1].content as any)[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/webp;base64,AAAA' } });
    expect(wire[2].reasoning_content).toBe('先查一下节点');
    // Even an assistant turn without reasoning_content must pass empty string when thinking+tools are enabled
    expect(wire[4].reasoning_content).toBe('');

    const reqHigh = buildDeepSeekRequestBody(wire, [], 'high');
    expect(reqHigh.model).toBe('deepseek-flash');
    expect(reqHigh.thinking).toEqual({ type: 'enabled' });
    expect(reqHigh.reasoning_effort).toBe('high');

    for (const effort of ['low', 'max'] as const) {
      const request = buildDeepSeekRequestBody(wire, [], effort);
      expect(request.thinking).toEqual({ type: 'enabled' });
      expect(request.reasoning_effort).toBe(effort);
    }
  });

  it('accumulates streamed reasoning, content, tool calls, and usage across chunks', () => {
    const acc = new SseStreamAccumulator();
    acc.feedChunk('data: {"choices":[{"delta":{"reasoning_content":"思考1"}}]}\n');
    acc.feedChunk('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'calc_', arguments: '{"exp' } }] } }] }) + '\n');
    acc.feedChunk('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'math', arguments: 'ressions":["1+1"]}' } }], content: '答案' } }], usage: { total_tokens: 99, prompt_cache_hit_tokens: 50 } }) + '\n');
    acc.feedChunk('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n');
    acc.feedChunk('data: [DONE]\n');
    acc.flush();

    const res = acc.toResult();
    expect(res.reasoning_content).toBe('思考1');
    expect(res.content).toBe('答案');
    expect(res.tool_calls).toHaveLength(1);
    expect(res.tool_calls[0].function).toEqual({ name: 'calc_math', arguments: '{"expressions":["1+1"]}' });
    expect(res.usage?.prompt_cache_hit_tokens).toBe(50);
  });

  it('never executes a partial tool batch after truncation, a broken stream or a provider failure', () => {
    const acc = new SseStreamAccumulator();
    const call = { index: 0, id: 'cut', function: { name: 'gtos_execute', arguments: '{}' } };
    acc.feedChunk('data: ' + JSON.stringify({ choices: [{ delta: { content: '部分回答', tool_calls: [call] } }] }) + '\n');
    expect(() => acc.toResult()).toThrow(/流已中断/);
    acc.feedChunk('data: {"choices":[{"finish_reason":"length"}]}\n');
    expect(acc.toResult()).toMatchObject({ finish_reason: 'length', tool_calls: [], content: '部分回答' });
    acc.feedChunk('data: {"error":{"message":"provider failed"}}\n');
    expect(() => acc.toResult()).toThrow(/provider failed/);
  });
});

describe('Agent tools & safe math evaluator', () => {
  it('evaluates math expressions safely without eval', () => {
    expect(safeEvalMath('Math.ceil(69 / 2) * 8')).toBe(280);
    expect(safeEvalMath('23 * 600 / 160')).toBeCloseTo(86.25);
    expect(safeEvalMath('2 ** 4 + (3 - 1) * 5')).toBe(26);
    expect(() => safeEvalMath('process.exit(1)')).toThrow();
  });

  it('runs memory recipe, save inventory, network trace, and GTOS approval tools', async () => {
    const bridge = makeMockBridge();
    const sourceLoader = new LiveSourceIndexLoader(() => '0.13.8');
    const snapshots = new GtosSnapshotManager(3);
    const approvalSpy = vi.fn(async req => ({
      approvedCommands: req.commands.map((c: any) => c.raw),
      rejectedCommands: [],
    }));
    const ctx = {
      bridge,
      sourceLoader,
      snapshots,
      permissionMode: 'workspace' as const,
      requestGtosApproval: approvalSpy,
    };

    bridge.Game.state.devices![0].status = '储能已满';
    const context = buildCompactTurnContext(bridge);
    expect(context).toContain('状态线索（可能含正常待机）');
    expect(context).toContain('含“满/堵”:1');
    expect(context).not.toContain('输出满');
    const summary = JSON.parse(await executeAgentTool('save_summary', '{}', ctx));
    expect(summary.alertsCount).toBe(2);
    expect(summary.alerts.map((a: { status: string }) => a.status)).toEqual(['储能已满', '缺电']);

    const inv = JSON.parse(await executeAgentTool('save_search_inventory', '{"query":"盐粉"}', ctx));
    expect(inv.results.saltDust.total).toBe(126);

    const batch = JSON.parse(await executeAgentTool('save_inspect_node', '{"nodeIds":["d10","d11","missing"]}', ctx));
    expect(batch.count).toBe(3);
    expect(batch.nodes[0].id).toBe('d10');
    expect(batch.nodes[1].id).toBe('d11');
    expect(batch.nodes[2].error).toContain('未找到');

    const net = JSON.parse(await executeAgentTool('save_trace_network', '{"nodeId":"d10"}', ctx));
    expect(net.nodeCount).toBe(3);
    expect(net.edgeCount).toBe(2);

    const chk = JSON.parse(await executeAgentTool('game_check_machine_recipe', '{"machineType":"lvChemicalReactor"}', ctx));
    expect(chk.totalRunnableRecipes).toBe(1);
    expect(chk.recipes[0].id).toBe('rc_plat_sludge');

    // Read-only GTOS auto-executes without triggering approval UI
    const roRes = JSON.parse(await executeAgentTool('gtos_execute', '{"commands":["find 电解"],"reason":"查找"}', ctx));
    expect(roRes.autoApprovedReadOnly).toBe(true);
    expect(approvalSpy).not.toHaveBeenCalled();

    // Write GTOS triggers approval UI and snapshots state
    const wrRes = JSON.parse(await executeAgentTool('gtos_execute', '{"commands":["config d10 overclock=off"],"reason":"关超频"}', ctx));
    expect(approvalSpy).toHaveBeenCalledTimes(1);
    expect(wrRes.anyChanged).toBe(true);
    expect(wrRes.snapshotId).toBeTruthy();
  });
});

describe('Markdown rendering & export', () => {
  it('exports commentary before the calls it introduces and their results', () => {
    const md = formatSessionAsMarkdown(
      { id: 's1', title: '基地', createdAt: 1, updatedAt: 3, messageCount: 3 },
      [
        {
          id: 'a', sessionId: 's1', seq: 1, role: 'assistant', createdAt: 1,
          reasoning_content: '准备检查', content: '我先查看基地。',
          tool_calls: [{ id: 't', type: 'function', function: { name: 'save_summary', arguments: '{}' } }],
        },
        { id: 'b', sessionId: 's1', seq: 2, role: 'tool', tool_call_id: 't', content: '供电不足', createdAt: 2 },
        { id: 'c', sessionId: 's1', seq: 3, role: 'assistant', content: '建议补足发电。', createdAt: 3 },
      ],
    );
    expect(md.match(/准备检查|我先查看基地。|save_summary|供电不足|建议补足发电。/g))
      .toEqual(['准备检查', '我先查看基地。', 'save_summary', '供电不足', '建议补足发电。']);
  });

  it('renders clickable node/item chips and formats Markdown export', () => {
    const html = renderAgentMarkdown(
      '请检查 `d10` 和 `saltDust`，也可以点 d10。',
      new Set(['d10']),
      new Set(['saltDust']),
    );
    expect(html).toContain('data-gtag-node="d10"');
    expect(html).toContain('data-gtag-item="saltDust"');

    const md = formatSessionAsMarkdown(
      { id: 's1', title: '花园测试', gameVersion: '0.13.8', createdAt: 1, updatedAt: 2, messageCount: 2 },
      [
        { id: 'm1', sessionId: 's1', seq: 1, role: 'user', content: '你好', createdAt: 1000 },
        { id: 'm2', sessionId: 's1', seq: 2, role: 'assistant', content: '结论', reasoning_content: '内部推理', createdAt: 2000 },
      ],
    );
    expect(md).toContain('# 花园测试');
    expect(md).toContain('<details><summary>思考过程</summary>');
    expect(md).toContain('结论');
  });
});
