import { describe, expect, it, vi } from 'vitest';
import { searchSource } from '../src/agent/retrieval';
import { parseGtIdleBundleSource } from '../src/agent/source-index';

describe('searchSource', () => {
  const index = parseGtIdleBundleSource([
    'function display() { return calcOverclock(); }',
    'function calcOverclock(device) {',
    '  const max = device.voltage;',
    '  return max * device.eut;',
    '}',
    'const pumpRate = () => 1;',
    'const rules = {',
    '  gardenMode() {',
    '    return "花园不能抽水";',
    '  }',
    '};',
  ].join('\n'));

  it('ranks symbol definitions ahead of callers and recognizes arrows and methods', async () => {
    expect((await searchSource(index, 'Game.calcOverclock()', 1))[0].line).toBe(2);
    expect((await searchSource(index, 'pump_rate', 1))[0].line).toBe(6);
    expect((await searchSource(index, 'gardenMode', 1))[0].line).toBe(8);
  });

  it('combines terms across a function, retaining the original 1-based evidence location', async () => {
    const [hit] = await searchSource(index, '超频的电压和耗电', 1);
    expect(hit.module).toBe(index.indexedModules[0].name);
    expect(hit.text).toContain('function calcOverclock');
    expect(hit.text).toContain(index.indexedModules[0].lines[hit.line - 1]);
    expect(hit.text).not.toContain('pumpRate');
    expect([3, 4]).toContain(hit.line);
  });

  it('finds Chinese evidence by bigram and English aliases', async () => {
    for (const query of ['为什么不能抽水', 'garden pump']) {
      const hits = await searchSource(index, query, 3);
      expect(hits.some(h => h.text.includes('花园不能抽水'))).toBe(true);
    }
  });

  it('clips long evidence around late matches and keeps different bundles isolated', async () => {
    const long = parseGtIdleBundleSource(`const data = "${'x'.repeat(700)} needle";`);
    const [hit] = await searchSource(long, 'needle', 1);
    expect(hit.text).toContain('needle');
    expect(hit.text.length).toBeLessThanOrEqual(400);
    expect(await searchSource(index, 'needle', 1)).toEqual([]);
  });

  it('skips embedding for empty results, invalid limits and single hits', async () => {
    const embed = vi.fn(async () => []);
    for (const query of ['', '   ', '([.*', 'nonsense']) {
      expect(await searchSource(index, query, 8, embed)).toEqual([]);
    }
    expect(await searchSource(index, 'device', -1, embed)).toEqual([]);
    expect(await searchSource(index, 'device', 1, embed)).toHaveLength(1);
    expect(embed).not.toHaveBeenCalled();
  });

  const many = parseGtIdleBundleSource(Array.from({ length: 15 }, (_, i) =>
    `function candidate${i}() { return amber; }`).join('\n'));

  it('reranks only the first eight candidates in one vector call, even for a one-hit request', async () => {
    const base = await searchSource(many, 'amber', 12);
    const embed = vi.fn(async (texts: string[]) => texts.map((_, i) =>
      i === 0 || i === 3 ? [1, 0] : [0, 1]));
    expect(await searchSource(many, 'amber', 1, embed)).toEqual([base[2]]);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed).toHaveBeenCalledWith(['amber', ...base.slice(0, 8).map(h => h.text)]);
    expect((await searchSource(many, 'amber', 12, embed)).slice(8)).toEqual(base.slice(8));
  });

  it('preserves BM25 order on a rejected, short, invalid or inconsistent batch', async () => {
    const base = await searchSource(many, 'amber', 5);
    for (const embed of [
      async () => { throw new Error('offline'); },
      async () => [[1], [0]],
      ...[[0, 0], [NaN, 1], [1]].map(bad => async (texts: string[]) =>
        texts.map((_, i) => i === 8 ? bad : [1, 0])),
    ]) {
      expect(await searchSource(many, 'amber', 5, embed)).toEqual(base);
    }
  });
});
