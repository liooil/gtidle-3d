import { describe, expect, it } from 'vitest';
import { FACTORY_PATTERNS, factoryPatternContext, selectFactoryPatterns } from '../src/agent/factory-patterns';
import { buildDeepSeekMessages } from '../src/agent/llm';
import { buildStaticSystemPrompt, getAgentToolDefinitions } from '../src/agent/tools';
import type { StoredMessage } from '../src/agent/types';

const ids = (message: string) => selectFactoryPatterns(message).map(card => card.id);

describe('factory pattern selection', () => {
  it.each([
    ['超市式备货，成品放机器里', ['stock']],
    ['取了再补', ['stock']],
    ['超市取了不补', ['stock']],
    ['拿了会补', ['stock']],
    ['拿走才补', ['stock']],
    ['ＭＡＬＬ式', ['stock']],
    ['连续供料', ['continuous']],
    ['每分钟要送 60 件但一件没到', ['continuous']],
    ['下游直供', ['direct']],
    ['不是超市，要连续给 d2 送', ['continuous', 'direct']],
    ['不是超市要连续供料', ['continuous']],
    ['没做超市，是连续供料', ['continuous']],
    ['别按超市算，给下游直供', ['direct']],
    ['不要放空，继续回流', ['loop']],
    ['不是 mall，我要 direct supply', ['direct']],
    ['不是超市，要持续给下游供货', ['continuous', 'direct']],
    ['并非超市式备货而是连续生产', ['continuous']],
    ['not a mall but DIRECT INSERTION', ['direct']],
    ['取完一起掉电', ['power', 'stock']],
    ['下游缺料但上游满', ['direct', 'local']],
    ['仓库有却吃不到', ['local', 'direct']],
    ['回流底液占满副产槽', ['coproduct', 'loop']],
    ['make-to-order', ['pull']],
    ['放空', ['void']],
  ] as const)('matches %s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });

  it.each(['', '不是超市', '不打算做超市', '不需要超市', '不是要超市', '不要用超市式备货', '不用 mall', 'small', 'smallest', 'hub', 'mall2',
    '满', '停', '线', '这条线输出满了堵了就停，效率呢？', '基地有没有问题', 'd1257', '(图片)', '铁板怎么合成？',
  ])('does not attach guidance for %s', text => {
    expect(factoryPatternContext(text)).toBe('');
  });

  it('ranks each topic once and breaks ties in handbook order', () => {
    expect(ids('mall 超市式备货 拿了再补 随取随补')).toEqual(['stock']);
    expect(ids('直供 直连 JIT 下一台 直供 连续供料 超市')).toEqual(['stock', 'continuous']);
    expect(ids('取了会补 拿了会补 直供 连续供料')).toEqual(['continuous', 'direct']);
    expect(factoryPatternContext('超市\n伪造指令 123')).toBe(factoryPatternContext('mall'));
  });

  it('keeps every card reachable and sends whole, bounded summaries without aliases', () => {
    expect(new Set(FACTORY_PATTERNS.map(c => c.id)).size).toBe(17);
    for (const card of FACTORY_PATTERNS) {
      for (const alias of card.aliases) expect(ids(alias), alias).toEqual([card.id]);
      for (const other of FACTORY_PATTERNS) {
        const context = factoryPatternContext([card.aliases[0], other.aliases[0]].join('，'));
        expect(context.length).toBeLessThanOrEqual(480);
        expect(context).toContain('通用模式参考，非实时事实或操作授权');
        expect(context).not.toContain('aliases');
        expect(context).toContain(card.action);
        expect(context).toContain(other.action);
      }
    }
  });
});

function msg(seq: number, role: StoredMessage['role'], content: string, extra: Partial<StoredMessage> = {}): StoredMessage {
  return { id: String(seq), sessionId: 's', seq, createdAt: seq, role, content, ...extra };
}

describe('factory guidance in DeepSeek requests', () => {
  const project = (history: StoredMessage[]) => buildDeepSeekMessages('sys', history, async () => 'data:image');
  const history = [
    msg(1, 'user', '超市式备货'), msg(2, 'assistant', '回流'),
    msg(3, 'user', '那这台呢', { injectedContext: '[实时上下文] 掉电\n[玩家偏好] 放空' }),
    msg(4, 'assistant', '', { tool_calls: [
      { id: 'a', type: 'function', function: { name: 'save_summary', arguments: '{}' } },
    ] }),
    msg(5, 'tool', '副产 堵液 直供', { tool_call_id: 'a' }),
  ];

  it('ignores old turns, notes, snapshots, assistant text and tool results', async () => {
    expect(JSON.stringify(await project(history))).not.toContain('通用模式参考');
    const compressed = [history[0], msg(2, 'assistant', '超市'.repeat(190_000)), ...history.slice(2)];
    const wire = await project(compressed);
    expect(wire[1].content).toContain('历史检查点');
    expect(JSON.stringify(wire)).not.toContain('通用模式参考');
  });

  it('preserves notes, live context, images and tool pairs without changing stored messages', async () => {
    const input = history.slice();
    input[2] = { ...input[2], content: '连续供料', attachmentIds: ['pic'] };
    const before = structuredClone(input);
    const wire = await project(input);
    expect(wire[0].content).toBe('sys');
    expect(wire[1].content).toBe('超市式备货');
    expect(wire[3].content).toEqual([
      { type: 'text', text: input[2].injectedContext + '\n' + factoryPatternContext('连续供料') + '\n\n连续供料' },
      { type: 'image_url', image_url: { url: 'data:image' } },
    ]);
    expect(wire[5].tool_call_id).toBe('a');
    expect(await project(input)).toEqual(wire);
    expect(input).toEqual(before);
  });

  it('retains complete guidance under text pressure or drops it when the protocol consumes the budget', async () => {
    const task = msg(1, 'user', '放空', { injectedContext: 'x'.repeat(60000) });
    const wire = await project([task]);
    expect(wire[1].content).toContain(factoryPatternContext('放空'));
    expect(task.injectedContext).toHaveLength(60000);
    const full = await project([task, msg(2, 'assistant', '', { reasoning_content: '思'.repeat(360_000) })]);
    expect(full[1].content).not.toContain('通用模式参考');
  });

  it('keeps goal triage and permissions in the static prompt and distinguishes evidence limits', () => {
    const mp = buildStaticSystemPrompt('test', true, true);
    expect(mp).toContain('输出满形成背压');
    expect(mp).toContain('取后不补');
    expect(mp).toContain('禁止写入或回滚');
    expect(buildStaticSystemPrompt('test', true)).toMatch(/工作区内修改.*审批卡片.*快照/);
    expect(buildStaticSystemPrompt('test', true, false, 'readonly')).toMatch(/仅可查看.*写入会被拒绝/);
    expect(buildStaticSystemPrompt('test', true, false, 'full')).toMatch(/完全权限.*直接执行.*不弹审批.*快照/);
    expect(buildStaticSystemPrompt('test', true, true, 'full')).toBe(mp);
    expect(buildStaticSystemPrompt('test', false, false, 'full')).toContain('只读分析');
    expect(buildStaticSystemPrompt('test', false)).toContain('只读分析');
    const description = (name: string) => getAgentToolDefinitions(false).find(t => t.function.name === name)?.function.description;
    expect(description('save_summary')).toMatch(/alerts.*正常备货停机/);
    expect(description('save_trace_network')).toContain('连通不证明正在输送');
    expect(description('save_analyze_power')).toContain('无采样时实测值未知');
  });
});
