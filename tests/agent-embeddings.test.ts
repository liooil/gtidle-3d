import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalEmbeddings } from '../src/agent/embeddings';

// Metadata only: unit tests never download or execute third-party files.
const files = [
  { name: 'transformers.min.js', size: 871803 },
  { name: 'ort-wasm-simd-threaded.jsep.mjs', size: 44484 },
  { name: 'ort-wasm-simd-threaded.jsep.wasm', size: 21596019 },
  { name: 'config.json', size: 716 },
  { name: 'tokenizer.json', size: 439125 },
  { name: 'tokenizer_config.json', size: 367 },
  { name: 'model_quantized.onnx', size: 24010842 },
] as File[];

class MockWorker {
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage?: (message: { data: unknown }) => void;
  onerror?: () => void;
  respond(data: unknown): void { this.onmessage?.({ data }); }
}

describe('LocalEmbeddings', () => {
  let model: LocalEmbeddings;
  let worker: MockWorker;
  const start = vi.fn(() => worker = new MockWorker());
  const create = vi.fn((_blob: Blob) => 'blob:test');
  const revoke = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', start);
    vi.stubGlobal('crypto', { subtle: {} });
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    model = new LocalEmbeddings();
  });

  afterEach(() => {
    model.dispose();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  async function enable(): Promise<void> {
    const pending = model.enable(files);
    expect(model.enabled).toBe(false);
    worker.respond({ ready: true });
    await pending;
    expect(model.enabled).toBe(true);
  }

  it('does not create a Worker before opt-in or with missing, duplicate or oversized assets', async () => {
    await expect(model.embed(['x'])).rejects.toThrow('未启用');
    await expect(model.enable([])).rejects.toThrow('7');
    await expect(model.enable([...files.slice(1), files[1]])).rejects.toThrow('transformers.min.js');
    await expect(model.enable([...files.slice(1), { ...files[0], size: 900000 }])).rejects.toThrow('大小');
    expect(create).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('releases the worker URL when blocked by CSP', async () => {
    start.mockImplementationOnce(() => { throw new Error('CSP'); });
    await expect(model.enable(files)).rejects.toThrow('CSP');
    expect(revoke).toHaveBeenCalledWith('blob:test');
    expect(model.enabled).toBe(false);
  });

  it('rejects an integrity failure and allows an explicit retry', async () => {
    const pending = model.enable(files);
    worker.respond({ error: 'SHA-256 校验失败：transformers.min.js' });
    await expect(pending).rejects.toThrow('SHA-256');
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledOnce();
    await enable();
  });

  it('serializes concurrent calls and bounds input and queue size', async () => {
    await enable();
    await expect(model.embed([])).resolves.toEqual([]);
    await expect(model.embed(Array(17).fill('x'))).rejects.toThrow('过多');
    const requests = Array.from({ length: 4 }, (_, i) => model.embed([String(i).repeat(1500)]));
    await expect(model.embed(['5'])).rejects.toThrow('过多');
    expect(worker.postMessage).toHaveBeenCalledTimes(2); // initialization and first batch
    for (let i = 0; i < requests.length; i++) {
      expect(worker.postMessage).toHaveBeenLastCalledWith([String(i).repeat(1024)]);
      const rows = [Array(512).fill(i)];
      worker.respond({ rows });
      await expect(requests[i]).resolves.toEqual(rows);
    }
    expect(vi.getTimerCount()).toBe(0);
    expect(revoke).toHaveBeenCalledOnce();
  });

  it.each([[], [[1]], [Array(512).fill(NaN)]].map(rows => ({ rows })))('disables on invalid output %#', async ({ rows }) => {
    await enable();
    const calls = Promise.allSettled([model.embed(['a']), model.embed(['b'])]);
    worker.respond({ rows });
    expect((await calls).map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(model.enabled).toBe(false);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('cleans up initialization and inference timeouts', async () => {
    const pending = model.enable(files);
    vi.advanceTimersByTime(60_000);
    await expect(pending).rejects.toThrow('超时');
    expect(revoke).toHaveBeenCalledOnce();
    await enable();
    const batch = model.embed(['a']);
    vi.advanceTimersByTime(20_000);
    await expect(batch).rejects.toThrow('超时');
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(model.enabled).toBe(false);
  });

  it('ignores stale callbacks after reload and rejects outstanding work on disposal', async () => {
    const first = model.enable(files);
    const previous = worker;
    await enable();
    await expect(first).rejects.toThrow('关闭');
    previous.onerror?.();
    previous.respond({ error: 'stale' });
    const pending = model.embed(['x']);
    model.dispose();
    model.dispose();
    await expect(pending).rejects.toThrow('关闭');
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(model.enabled).toBe(false);
  });
});
