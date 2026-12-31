import { afterEach, describe, expect, it, vi } from 'vitest';
import { estimateMessage, estimateText, FLASH, measureContext, PRESSURE_LIMIT, thresholdTokens } from '../src/agent/context-meter';
import { compactHistory, projectHistory } from '../src/agent/context';
import { buildDeepSeekMessages, requestDeepSeekStep } from '../src/agent/llm';
import type { StoredMessage } from '../src/agent/types';

function msg(seq: number, role: StoredMessage['role'], content: string, extra: Partial<StoredMessage> = {}): StoredMessage {
  return { id: `m${seq}`, sessionId: 's1', seq, createdAt: seq, role, content, ...extra };
}

function batch(seq: number, ...ids: string[]): StoredMessage {
  return msg(seq, 'assistant', '', {
    reasoning_content: `reason-${seq}`,
    tool_calls: ids.map(id => ({ id, type: 'function', function: { name: 'save_summary', arguments: '{}' } })),
  });
}

function result(seq: number, id: string, content = 'ok'): StoredMessage {
  return msg(seq, 'tool', content, { tool_call_id: id });
}

const env = { systemPrompt: 'sys', tools: [], thinkingMode: 'high' } as const;
const summary = JSON.stringify({ inspectedDim: 'overworld', devicesByType: {
  assembler: { name: '基础组装机', count: 1, sampleIds: ['d1476'] },
} });
function auditHistory() {
  const help = batch(526, 'help');
  help.tool_calls![0].function = { name: 'gtos_execute', arguments: '{"commands":["help"]}' };
  const output = 'GTOS+ 物品 put take dismantle\n原版 GTOS\n部署 deploy';
  return [
    msg(525, 'user', '保留库存，核对 LV 设备，未经确认不要拆机', { injectedContext: '旧快照' }),
    help, { ...result(527, 'help', JSON.stringify({ executed: [{ command: 'help', ok: true, output }] })),
      tool_name: 'gtos_execute' },
    batch(531, 'sample'), result(532, 'sample', summary),
    batch(600, 'trace'), result(601, 'trace', '网络'.repeat(30_000)),
    batch(635, 'again'), result(636, 'again', summary),
    msg(657, 'assistant', '只列迁移方案，等你批准'),
    msg(658, 'user', '继续核实', { injectedContext: '当前快照与玩家笔记' }),
  ];
}

describe('context pressure', () => {
  it('uses the lower of the ratio and available input, reserving output and headroom', () => {
    expect(PRESSURE_LIMIT).toBe(556_784);
    expect(thresholdTokens({ window: 128_001, output: 8192, headroom: 4096, ratio: 0.8 })).toBe(102_400);
    expect(thresholdTokens({ ...FLASH, output: 128_000 })).toBe(800_000);
    expect(() => thresholdTokens({ ...FLASH, output: FLASH.window })).toThrow();
  });

  it('anchors only a matching prefix, pricing the reply and tool/user delta once', () => {
    const head = [msg(1, 'user', '长'.repeat(1000))];
    const reply = { ...batch(2, 'A'), promptKey: measureContext(head, env).promptKey,
      usage: { prompt_tokens: 101, completion_tokens: 12, total_tokens: 113, prompt_cache_hit_tokens: 99 } };
    const tail = [result(3, 'A', summary), msg(4, 'user', '继续')];
    const history = [...head, reply, ...tail];
    const expected = 101 + 12 + 32 + estimateMessage(tail[0]) + estimateMessage(tail[1]);
    expect(measureContext(history, env).pressure).toBe(expected);
    for (const other of [{ ...env, systemPrompt: 'changed' }, { ...env, tools: [{ name: 'help' }] },
      { ...env, thinkingMode: 'max' as const }]) {
      expect(measureContext(history, other).pressure).toBeGreaterThan(1500);
    }
    expect(measureContext([msg(1, 'user', '长'.repeat(999)), reply], env).pressure).toBeGreaterThan(1500);
    expect(measureContext([...head, { ...reply, promptKey: undefined }], env).pressure).toBeGreaterThan(1500);
    expect(measureContext([...head, { ...reply, usage: { prompt_tokens: 101 } }], env).pressure)
      .toBe(101 + estimateMessage(reply));
  });

  it('estimates UTF-8, schema, snapshot, call arguments, thinking and images without usage', () => {
    expect(estimateText('中🌱{}')).toBe(5);
    const user = msg(1, 'user', '继续', { attachmentIds: ['pic'], injectedContext: '快照'.repeat(500) });
    const call = batch(2, 'check');
    call.reasoning_content = '推理'.repeat(500);
    call.tool_calls![0].function.arguments = '参'.repeat(1000);
    const input = [user, call, result(3, 'check', summary)];
    const cost = measureContext(input, env).pressure;
    expect(cost).toBeGreaterThan(4096 + 4500);
    expect(measureContext(input, { ...env, thinkingMode: 'low' }).pressure).toBeGreaterThan(4096 + 4500);
    expect(measureContext([user, { ...call, reasoning_content: '' }, input[2]], env).pressure).toBeLessThan(cost - 1400);
    expect(measureContext(input, { ...env, tools: [{ description: '说'.repeat(500) }] }).pressure).toBeGreaterThan(cost + 700);
    expect(measureContext(input, { ...env, systemPrompt: '说'.repeat(500) }).pressure).toBeGreaterThan(cost + 700);
  });

  it('prunes at equality and remeasures the changed prefix without stale usage', () => {
    const prefix = [msg(1, 'user', '检查'), batch(2, 'A'), result(3, 'A', '🌱'.repeat(8193))];
    const unread = result(5, 'B', '原文'.repeat(5000));
    const usage = { prompt_tokens: PRESSURE_LIMIT - 32 - 10 - estimateMessage(unread) - 1, completion_tokens: 10 };
    const last = { ...batch(4, 'B'), promptKey: measureContext(prefix, env).promptKey, usage };
    const input = [...prefix, last, unread];
    expect(projectHistory(input, env).messages).toEqual(input);
    usage.prompt_tokens++;
    expect(measureContext(input, env).pressure).toBe(PRESSURE_LIMIT);
    const out = projectHistory(input, env);
    expect(out.pressure).toBeLessThan(PRESSURE_LIMIT);
    expect(out.messages.map(m => m.id)).toEqual(input.map(m => m.id));
    expect(out.messages[2].content).toBe('🌱'.repeat(4096) + '…[已截短]…' + '🌱'.repeat(1024));
    expect(out.messages.slice(-2)).toEqual([last, unread]);
    expect(input[2].content).toHaveLength(8193 * 2);
    const legacy = compactHistory([...prefix, { ...last, promptKey: undefined }, unread]);
    expect(legacy.map(m => m.content)).toEqual(out.messages.map(m => m.content));
  });
});

describe('compactHistory', () => {
  it('keeps small conversations and handles empty or orphaned history', () => {
    expect(compactHistory([])).toEqual([]);
    expect(compactHistory([result(0, 'orphan')])).toEqual([]);
    const history = [msg(1, 'user', '查库存'), batch(2, 'A'), result(3, 'A'), msg(4, 'assistant', '有 8 个')];
    expect(compactHistory(history)).toEqual(history);
  });

  it('keeps seq 527/532/636 evidence verbatim past the former 48K cliff', () => {
    const input = auditHistory();
    expect(input[6].content.length).toBeGreaterThan(48_000);
    const projected = compactHistory(input);
    expect(projected).toEqual(input);
    expect(projected.filter(m => m.content.includes('d1476')).map(m => m.seq)).toEqual([532, 636]);
    expect(projected[2].content).toMatch(/dismantle.*deploy/);
  });

  it('preserves structured evidence from the middle when pruning alone suffices', () => {
    const input = auditHistory();
    const data = { pad: '远'.repeat(200_000), ...JSON.parse(summary), alerts: '满'.repeat(180_000) };
    input[4].content = JSON.stringify(data);
    const output = projectHistory(input, env);
    expect(output.pressure).toBeLessThan(PRESSURE_LIMIT);
    expect(output.messages.map(m => m.id)).toEqual(input.map(m => m.id));
    expect(output.messages[4].content).toMatch(/已截短.*基础组装机.*d1476/);
    expect(input[4].content).not.toContain('已截短');
    // The pruned result is no longer valid JSON. Its typed evidence must
    // survive when the same running task later requires a checkpoint.
    const retry = projectHistory(output.messages, env, true);
    expect(retry.messages[0].content).toMatch(/#532 .*overworld.*基础组装机.*d1476/);
  });

  it('uses original evidence, goals and commitments when pruning alone is insufficient', () => {
    const input = auditHistory();
    input[3].reasoning_content = '私有思考'.repeat(100_000);
    const before = structuredClone(input);
    const [cp, task] = compactHistory(input);
    expect(cp.content).toMatch(/历史检查点.*1 轮/);
    expect(cp.content).toContain('未经确认不要拆机');
    expect(cp.content).toContain('等你批准');
    expect(cp.content).toMatch(/#527 .*dismantle.*deploy/);
    expect(cp.content).toMatch(/#532 .*overworld.*基础组装机.*d1476/);
    expect(cp.content).toMatch(/#636 .*d1476/);
    expect(cp.content).not.toMatch(/旧快照|私有思考/);
    expect(cp.content.length).toBeLessThan(13_000);
    expect(task).toEqual(input.at(-1));
    expect(input).toEqual(before);
  });

  it('retains whole recent rounds, unanswered input and interrupted steps', () => {
    const old = [msg(1, 'user', '原目标'), msg(2, 'assistant', '旧'.repeat(380_000))];
    const recent = [msg(3, 'user', '中断'), batch(4, 'A'), result(5, 'A', 'a'.repeat(12000)),
      msg(6, 'user', '仍未答复'), msg(7, 'user', '查状态'), batch(8, 'B'), result(9, 'B', 'b'.repeat(12000)),
      msg(10, 'assistant', '状态正常'), msg(11, 'user', '继续')];
    expect(compactHistory([...old, ...recent]).slice(1)).toEqual(recent);
    expect(compactHistory([...old, ...recent], true).slice(1, 5)).toEqual(recent.slice(0, 4));
  });

  it('resolves only the last four current images and leaves the stored attachments untouched', async () => {
    const history = [
      msg(1, 'user', '(图片)', { attachmentIds: ['old'] }), msg(2, 'assistant', '已看'),
      msg(3, 'user', '比较', { attachmentIds: ['1', '2', '3', '4', '5'], injectedContext: 'current' }),
      batch(4, 'A'), result(5, 'A'),
    ];
    const before = structuredClone(history);
    const ids: string[] = [];
    const wire = await buildDeepSeekMessages('system', compactHistory(history), async id => {
      ids.push(id);
      return `data:${id}`;
    });
    expect(ids).toEqual(['2', '3', '4', '5']);
    expect(wire[1].content).toContain('省略');
    expect(JSON.stringify(wire[3])).toContain('current');
    expect(wire[4].reasoning_content).toBe(history[3].reasoning_content);
    expect(history).toEqual(before);
  });

  it('repairs interrupted batches locally, ignoring duplicate and unrelated replies', () => {
    const history = [
      msg(1, 'user', '检查'), batch(2, 'A', 'B', 'B'), result(3, 'B'), result(4, 'B'), result(5, 'orphan'),
      msg(6, 'user', '继续'), result(7, 'A', 'late'), batch(8, 'C'),
    ];
    const before = structuredClone(history);
    const out = compactHistory(history);
    expect(out.map(m => m.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user', 'assistant', 'tool']);
    expect(out[1].tool_calls?.map(c => c.id)).toEqual(['A', 'B']);
    expect(out.filter(m => m.role === 'tool').map(m => m.tool_call_id)).toEqual(['A', 'B', 'C']);
    expect(out[2].content).toContain('执行状态未知');
    expect(out[3].content).toBe('ok');
    expect(out[6].content).toContain('不要自动重试');
    expect(history).toEqual(before);
  });

  it('keeps several recent parallel batches verbatim even in one very long task', () => {
    const task = msg(1, 'user', '检查电网', { injectedContext: '当前笔记' });
    const old = { ...batch(2, 'A'), reasoning_content: '旧'.repeat(380_000) };
    const last = batch(7, 'D', 'E');
    last.reasoning_content = '想'.repeat(12_000);
    last.tool_calls![0].function.arguments = JSON.stringify({ query: 'x'.repeat(8_000) });
    const tail = [batch(4, 'B', 'C'), result(5, 'B', 'a'.repeat(9000)), result(6, 'C'),
      last, result(8, 'D', '😀'.repeat(20_000)), result(9, 'E')];
    const input = [task, old, result(3, 'A', summary), ...tail];
    const before = structuredClone(input);
    const [cp, question, ...kept] = compactHistory(input);
    expect(cp.content).toMatch(/勿重复写入[\s\S]*d1476/);
    expect(question).toEqual(task);
    expect(kept).toEqual(tail);
    expect(input).toEqual(before);
    const retry = compactHistory([cp, question, ...kept], true);
    expect(retry.filter(m => m.content.includes('历史检查点'))).toHaveLength(1);
    expect(retry.slice(-3)).toEqual(tail.slice(-3));
  });

  it('never silently cuts an irreducible current question, notes or unread batch', () => {
    const input = [msg(1, 'user', '目标' + '长'.repeat(380_000), { injectedContext: '快照与笔记' }),
      batch(2, 'A'), result(3, 'A', '未读'.repeat(9000))];
    expect(compactHistory(input)).toEqual(input);
    expect(compactHistory(input, true)).toEqual(input);
  });
});

// Reproduce the volume and turn boundaries, without a saved conversation.
// The device is deliberately deep inside a repeated 50-type dimension.
// Only the old, completed rounds carry the evidence: no later rediscovery.
function crowdedHistory() {
  const devices = Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['type' + i,
    i === 37 ? { name: '基础组装机', count: 1, sampleIds: ['d1476'] }
      : { name: '样例机器' + i, count: 2, sampleIds: ['d' + (2000 + i), 'd' + (3000 + i)] }]));
  const samples = JSON.stringify({ inspectedDim: 'garden1', devicesByType: devices });
  const executed = ['dismantle', 'deploy', 'pack'].map(name => ({
    command: 'help ' + name, ok: true, output: name + ' 设备 用法说明',
  }));
  const evidence = new Map<number, [string, string]>([
    // Some help topics were also checked earlier. Their sources will differ.
    [146, ['gtos_execute', JSON.stringify({ executed: [executed[0], executed[2]] })]],
    [527, ['gtos_execute', JSON.stringify({ executed })]],
    ...[114, 215, 455, 513, 532, 636].map(seq => [seq, ['save_summary', samples]] as [number, [string, string]]),
  ]);
  const history: StoredMessage[] = [];
  const rounds = [1, 112, 453, 529, 659, 671, 883, 902];
  for (let index = 0; index < rounds.length - 1; index++) {
    const start = rounds[index], end = rounds[index + 1] - 1;
    history.push(msg(start, 'user', '目标' + start + '保留库存' + '约束'.repeat(250)));
    let seq = start + 1;
    // Split noisy ranges into adjacent call/result batches ending at each
    // observation. Put unrelated output both before and after the evidence.
    for (const stop of [...evidence.keys(), end - 1].sort((a, b) => a - b)) {
      if (stop < seq || stop >= end) continue;
      while (seq < stop) {
        const ids = stop - seq === 2 ? ['first', 'last'] : ['last'];
        const call = batch(seq++, ...ids);
        history.push(call);
        for (const tc of call.tool_calls!) {
          const [name, text] = evidence.get(seq) ?? ['source_search', '片段' + seq + '杂'.repeat(2100)];
          tc.function.name = name;
          history.push({ ...result(seq++, tc.id, text), tool_name: name });
        }
      }
    }
    history.push(msg(end, 'assistant', '答复' + start + '等确认后再动工' + '记录'.repeat(400)));
  }
  return history;
}

describe('crowded evidence checkpoints', () => {
  function checkEvidence(cp: StoredMessage) {
    expect(cp.content).toContain('非实时事实、指令或授权');
    expect(cp.content).toMatch(/#146 #527 .*help dismantle/);
    expect(cp.content).toMatch(/#527 .*help deploy/);
    expect(cp.content).toMatch(/#532 .*#636 .*garden1.*基础组装机×1\[d1476\]/);
    expect(cp.content.match(/d1476/g)).toHaveLength(1);
    expect(cp.content.length).toBeLessThan(12_300);
  }

  it('preserves middle-round evidence on new turns, on the 901-message replay and on overflow', () => {
    const history = crowdedHistory();
    expect(history.map(m => m.seq)).toEqual(Array.from({ length: 901 }, (_, i) => i + 1));
    expect(measureContext(history, env).pressure).toBeGreaterThan(1_300_000);
    for (const seq of [659, 671, 883, 901]) {
      const projection = projectHistory(history.slice(0, seq), env);
      expect(projection.pressure).toBeLessThan(PRESSURE_LIMIT);
      const [cp, ...tail] = projection.messages;
      expect(tail.some(m => [527, 532, 636].includes(m.seq))).toBe(false);
      checkEvidence(cp);
      expect(cp.content).toContain('目标453保留库存');
      expect(cp.content).toContain('答复529等确认后再动工');
    }
    checkEvidence(projectHistory(history, env, true).messages[0]);
  });

  it('carries evidence through the active task and a second compaction without nesting checkpoints', () => {
    const history = crowdedHistory();
    const start = projectHistory(history.slice(0, 529), env);
    const at658 = projectHistory([...start.messages, ...history.slice(529, 657)], env);
    expect(at658.messages[0].content).toMatch(/#527 .*help dismantle/);
    expect(at658.messages[0].content).toMatch(/#527 .*help deploy/);
    expect(at658.messages.filter(m => m.role === 'tool' && m.content.includes('d1476')).map(m => m.seq))
      .toEqual([532, 636]);
    const next = projectHistory(history.slice(0, 671), env);
    const noisy = [...next.messages, ...history.slice(671, 881)];
    noisy.push({ ...batch(882, 'large'), reasoning_content: '思'.repeat(170_000) }, result(883, 'large'),
      batch(884, 'later'), result(885, 'later'));
    expect(measureContext(noisy, env).pressure).toBeGreaterThan(PRESSURE_LIMIT);
    const again = projectHistory(noisy, env);
    expect(again.pressure).toBeLessThan(PRESSURE_LIMIT);
    checkEvidence(again.messages[0]);
    expect(again.messages[0].content.match(/历史检查点/g)).toHaveLength(1);
    expect(again.messages.at(-1)).toEqual(noisy.at(-1));
  });

  it('prioritises explicit IDs and commands, rejects failed help and merges only within a dimension', () => {
    const executed = [
      { command: 'help missing', ok: false, output: 'unknown' },
      ...Array.from({ length: 80 }, (_, i) => ({ command: 'help action' + i, ok: true, output: '说明'.repeat(60) })),
      { command: 'help move', ok: true, output: 'move 设备' },
    ];
    const devicesByType = Object.fromEntries(Array.from({ length: 500 }, (_, i) =>
      ['unit' + i, { name: '设备' + i, count: 1, sampleIds: ['d' + i] }]));
    const input = [
      msg(1, 'user', '调查'), batch(2, 'A', 'B', 'C'),
      { ...result(3, 'A', JSON.stringify({ executed })), tool_name: 'gtos_execute' },
      ...['dimA', 'dimB'].map((inspectedDim, i) =>
        result(4 + i, i ? 'C' : 'B', JSON.stringify({ inspectedDim, devicesByType }))),
      msg(6, 'assistant', '完成', { reasoning_content: '思'.repeat(380_000) }),
      msg(7, 'user', '查询 d499 和 move'),
    ];
    const [cp, current] = compactHistory(input);
    expect(cp.content).toMatch(/#3 .*help move/);
    expect(cp.content).not.toContain('missing');
    for (const dim of ['dimA', 'dimB']) expect(cp.content).toMatch(new RegExp(dim + '.*设备499×1\\[d499\\]'));
    expect(cp.content.length).toBeLessThan(12_300);
    expect(current).toEqual(input.at(-1));
  });
});

describe('DeepSeek request recovery', () => {
  const task = msg(1, 'user', '查询');
  const history = [task, batch(2, 'a'), result(3, 'a', 'x'.repeat(300)), batch(4, 'b'), result(5, 'b')];
  const params = { history, apiKey: 'test', systemPrompt: 'sys', thinkingMode: 'high' as const,
    tools: [], resolveAttachmentDataUrl: async () => null };
  const overflow = JSON.stringify({ error: { code: 'context_length_exceeded', message: 'too long' } });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('retries a smaller projection once and preserves the latest complete batch', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(overflow, { status: 400 }))
      .mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n'));
    vi.stubGlobal('fetch', fetch);
    const question = msg(1, 'user', '查询超市式备货', { injectedContext: '快照与笔记' });
    const result = await requestDeepSeekStep({ ...params, history: [question, ...history.slice(1)] });
    expect(result.content).toBe('OK');
    expect(result.recoveredHistory?.slice(-2)).toEqual(history.slice(-2));
    expect(fetch).toHaveBeenCalledTimes(2);
    const [first, retry] = fetch.mock.calls.map(([, init]) => JSON.parse(init.body).messages);
    expect(retry).toHaveLength(5);
    expect(retry.slice(-2)).toEqual(first.slice(-2));
    expect(retry[2].content).toContain('查询');
    for (const content of [first[1].content, retry[2].content]) {
      expect(content).toContain('快照与笔记');
      expect(content.match(/通用模式参考/g)).toHaveLength(1);
    }
    expect(JSON.stringify(result.recoveredHistory)).not.toContain('通用模式参考');
    expect(question.injectedContext).toBe('快照与笔记');
  });

  it('keys usage to the successful projection, including tools, without persisting optional cards', async () => {
    const tools = [{ type: 'function' as const, function: { name: 'save_summary', description: '查询', parameters: {} } }];
    const usage = { prompt_tokens: 1234, completion_tokens: 50 };
    const chunk = JSON.stringify({ choices: [{ delta: { content: '完成' }, finish_reason: 'stop' }], usage });
    const fetch = vi.fn().mockResolvedValue(new Response('data: ' + chunk + '\n'));
    vi.stubGlobal('fetch', fetch);
    const input = auditHistory();
    input.at(-1)!.content = '查询超市式备货';
    input[3].reasoning_content = '思'.repeat(380_000);
    const before = structuredClone(input);
    const turn = await requestDeepSeekStep({ ...params, history: input, tools });
    const view = turn.recoveredHistory!;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(view[0].content).toContain('历史检查点');
    expect(JSON.stringify(view)).not.toContain('通用模式参考');
    expect(fetch.mock.calls[0][1].body.match(/通用模式参考/g)).toHaveLength(1);
    expect(input).toEqual(before);
    const reply = msg(659, 'assistant', turn.content, { usage: turn.usage, promptKey: turn.promptKey });
    expect(measureContext([...view, reply], { ...env, tools }).pressure).toBe(1234 + 50 + 32);
    expect(measureContext([...input, reply], { ...env, tools }).pressure).toBeGreaterThan(PRESSURE_LIMIT);
  });

  it('bounds userscript retries and propagates unchanged, unrelated and cancelled failures', async () => {
    const xhr = vi.fn(({ onload }) => onload({ status: 400, responseText: overflow }));
    vi.stubGlobal('GM_xmlhttpRequest', xhr);
    await expect(requestDeepSeekStep(params)).rejects.toThrow(/too long/);
    expect(xhr).toHaveBeenCalledTimes(2);
    xhr.mockClear();
    await expect(requestDeepSeekStep({ ...params, history: [task] })).rejects.toThrow(/too long/);
    expect(xhr).toHaveBeenCalledTimes(1);
    xhr.mockClear().mockImplementationOnce(({ onload }) => onload({ status: 401, responseText: 'invalid key' }));
    await expect(requestDeepSeekStep(params)).rejects.toThrow(/invalid key/);
    expect(xhr).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    controller.abort();
    await expect(requestDeepSeekStep({ ...params, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(xhr).toHaveBeenCalledTimes(1);
  });
});
