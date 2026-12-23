import { afterEach, describe, expect, it, vi } from 'vitest';
import { compactHistory } from '../src/agent/context';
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

describe('compactHistory', () => {
  it('keeps small conversations and handles empty or orphaned history', () => {
    expect(compactHistory([])).toEqual([]);
    expect(compactHistory([result(0, 'orphan')])).toEqual([]);
    const history = [msg(1, 'user', '查库存'), batch(2, 'A'), result(3, 'A'), msg(4, 'assistant', '有 8 个')];
    expect(compactHistory(history)).toEqual(history);
  });

  it('checkpoints old questions and final answers but not snapshots, calls, results or reasoning', () => {
    const history = [
      msg(1, 'user', '查看 d10', { injectedContext: 'old snapshot', attachmentIds: ['pic'] }),
      { ...batch(2, 'old-call'), reasoning_content: 'reason-2'.repeat(6000) },
      result(3, 'old-call', 'raw-save'.repeat(10_000)), msg(4, 'assistant', '缺电'),
      msg(5, 'user', '查看 d11'), batch(6, 'B'), result(7, 'B'), msg(8, 'assistant', '正常'),
      msg(9, 'user', '继续'), batch(10, 'C'), result(11, 'C'),
    ];
    const [checkpoint, ...recent] = compactHistory(history);
    expect(checkpoint.content).toMatch(/历史检查点.*1 轮/);
    expect(checkpoint.content).toMatch(/查看 d10.*缺电/);
    expect(JSON.stringify(checkpoint)).not.toMatch(/old snapshot|old-call|raw-save|reason-2|pic/);
    expect(recent).toEqual(history.slice(4));
  });

  it('keeps short exchanges regardless of count and checkpoints under text pressure', () => {
    const history = Array.from({ length: 100 }, (_, i) => [
      msg(i * 2, 'user', `问题${i}`), msg(i * 2 + 1, 'assistant', `回答${i}`),
    ]).flat();
    expect(compactHistory(history)).toEqual(history);
    for (const m of history) m.content += '长'.repeat(500);
    const [checkpoint, ...recent] = compactHistory(history);
    expect(checkpoint.content).toContain('历史检查点');
    expect(checkpoint.content).toContain(`回答${recent[0].seq / 2 - 1}`);
    expect(checkpoint.content.length).toBeLessThan(2_000);
    expect(recent).toEqual(history.slice(-recent.length));
    expect(recent[0].role).toBe('user');
    expect(recent.at(-1)?.content).toContain('回答99');
  });

  it('compacts a long single task at batch boundaries, including on overflow', () => {
    const task = msg(1, 'user', '检查电网');
    const history = [task];
    for (let i = 0; i < 100; i++) {
      const seq = history.length + 1;
      history.push(batch(seq, 'a', 'b'), result(seq + 1, 'a', 'x'.repeat(800)), result(seq + 2, 'b', String(i)));
    }
    const before = structuredClone(history);
    const [question, ...tail] = compactHistory(history);
    expect(question.content).toBe(task.content);
    expect(question.injectedContext).toContain('勿重复写入');
    expect(tail.length % 3).toBe(0);
    expect(tail.length).toBeGreaterThan(3);
    expect(tail).toEqual(history.slice(-tail.length));
    expect(compactHistory(history, true).slice(1)).toEqual(history.slice(-3));
    expect(history).toEqual(before);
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
    }, true);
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

  it('prunes long tool output before dropping history, counting Unicode code points', () => {
    const history = [msg(1, 'user', '检查'), batch(2, 'A'), result(3, 'A', '🌱'.repeat(8193))];
    expect(compactHistory(history)).toEqual(history);
    const large = '🌱'.repeat(30000);
    history.push(batch(4, 'B'), result(5, 'B', large));
    const out = compactHistory(history);
    expect(out.map(m => m.id)).toEqual(history.map(m => m.id));
    expect(out[2].content).toEqual('🌱'.repeat(4096) + '…[已截短]…' + '🌱'.repeat(1024));
    expect(out[4].content).toEqual(out[2].content);
    expect(history[4].content).toBe(large);
  });

  it('drops early batches atomically when pruning is insufficient, never slicing the latest protocol', () => {
    const last = batch(4, 'B', 'C');
    last.reasoning_content = '想'.repeat(12_000);
    last.tool_calls![0].function.arguments = JSON.stringify({ query: 'x'.repeat(8_000) });
    const history = [
      msg(1, 'user', '继续'), { ...batch(2, 'A'), reasoning_content: '旧'.repeat(25_000) }, result(3, 'A', 'x'.repeat(60_000)),
      last, result(5, 'B', `start${'😀'.repeat(40_000)}end`), result(6, 'C'),
    ];
    const before = structuredClone(history);
    const out = compactHistory(history);
    expect(out.map(m => m.id)).toEqual(['m1', 'm4', 'm5', 'm6']);
    expect(out[1]).toEqual(before[3]);
    expect(out[2].content).toMatch(/^start.*已截短.*end$/);
    expect(() => encodeURIComponent(out[2].content)).not.toThrow();
    expect(JSON.stringify(out).length).toBeLessThan(48_000);
    expect(history).toEqual(before);
  });

  it('bounds a single oversized snapshot and question, keeping both ends of the request', () => {
    const question = msg(1, 'user', `目标${'x'.repeat(80_000)}限制`, { injectedContext: 's'.repeat(60_000) });
    const out = compactHistory([question]);
    expect(out[0].content).toMatch(/^目标.*已截短.*限制$/);
    expect(JSON.stringify(out).length).toBeLessThan(48_000);
    expect(question.injectedContext).toHaveLength(60_000);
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
    expect(retry).toHaveLength(4);
    expect(retry.slice(-2)).toEqual(first.slice(-2));
    expect(retry[1].content).toContain('查询');
    for (const messages of [first, retry]) {
      expect(messages[1].content).toContain('快照与笔记');
      expect(messages[1].content.match(/通用模式参考/g)).toHaveLength(1);
    }
    expect(JSON.stringify(result.recoveredHistory)).not.toContain('通用模式参考');
    expect(question.injectedContext).toBe('快照与笔记');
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
