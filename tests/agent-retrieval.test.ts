import { describe, expect, it } from 'vitest';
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

  it('handles empty results, invalid limits and single hits', async () => {
    for (const query of ['', '   ', '([.*', 'nonsense']) {
      expect(await searchSource(index, query, 8)).toEqual([]);
    }
    expect(await searchSource(index, 'device', -1)).toEqual([]);
    expect(await searchSource(index, 'device', 1)).toHaveLength(1);
  });

  const many = parseGtIdleBundleSource(Array.from({ length: 15 }, (_, i) =>
    `function candidate${i}() { return amber; }`).join('\n'));

  it('keeps BM25 order when limiting the result count', async () => {
    const hits = await searchSource(many, 'amber', 12);
    expect(hits).toHaveLength(12);
    expect(await searchSource(many, 'amber', 1)).toEqual(hits.slice(0, 1));
    expect(await searchSource(many, 'amber', 5)).toEqual(hits.slice(0, 5));
  });
});
