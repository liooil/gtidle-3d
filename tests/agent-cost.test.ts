import { describe, expect, it } from 'vitest';
import { formatCostCny, isPeakHour, requestCostCny, sessionCostCny } from '../src/agent/cost';
import type { StoredMessage } from '../src/agent/types';

const at = (time: string, date = '2026-12-23') => Date.parse(`${date}T${time}+08:00`);
const peak = at('11:59');
const valley = at('12:00');

describe('DeepSeek Flash session cost in CNY', () => {
  it.each([
    ['08:59', false], ['09:00', true], ['11:59', true], ['12:00', false],
    ['13:59', false], ['14:00', true], ['17:59', true], ['18:00', false],
  ] as const)('uses half-open Beijing windows at %s', (time, expected) => {
    expect(isPeakHour(at(time))).toBe(expected);
  });

  it('charges off-peak on both weekend days and configured holidays', () => {
    for (const date of ['2026-12-19', '2026-12-20', '2026-09-25', '2026-10-01', '2026-10-07']) {
      expect(isPeakHour(at('10:00', date))).toBe(false);
      expect(isPeakHour(at('16:00', date))).toBe(false);
    }
    expect(isPeakHour(at('10:00', '2026-10-08'))).toBe(true);
    expect(isPeakHour(NaN)).toBe(false);
  });

  it.each([
    ['prompt_cache_hit_tokens', 0.02, 0.04],
    ['prompt_cache_miss_tokens', 1, 2],
    ['completion_tokens', 4, 8],
  ] as const)('prices one million %s at both rates', (field, low, high) => {
    const usage = { [field]: 1_000_000 };
    expect(requestCostCny(usage, valley)).toBe(low);
    expect(requestCostCny(usage, peak)).toBe(high);
  });

  it('derives missing cache misses only, without double counting', () => {
    const usage = { prompt_tokens: 150, prompt_cache_hit_tokens: 100, completion_tokens: 10 };
    expect(requestCostCny(usage, valley)).toBe(0.000092);
    expect(requestCostCny({ ...usage, prompt_cache_miss_tokens: 0 }, valley)).toBe(0.000042);
    expect(requestCostCny({ ...usage, prompt_tokens: 1 }, valley)).toBe(0.000042);
    expect(requestCostCny({ prompt_tokens: 30 }, valley)).toBe(0.00003);
  });

  it('ignores missing usage, unusable totals and invalid token counts', () => {
    expect(requestCostCny(undefined, peak)).toBe(0);
    expect(requestCostCny({ total_tokens: 400 }, valley)).toBe(0);
    expect(requestCostCny({ prompt_cache_hit_tokens: -5, prompt_cache_miss_tokens: NaN, completion_tokens: Infinity }, peak)).toBe(0);
  });

  it('uses request start across a boundary and creation time for legacy messages', () => {
    const msg: StoredMessage = {
      id: 'm', sessionId: 's', seq: 1, role: 'assistant', content: '', createdAt: valley,
      usage: { prompt_tokens: 1_000_000 },
    };
    expect(sessionCostCny([msg, { ...msg, requestedAt: peak }, { ...msg, role: 'tool' }])).toBe(3);
    expect(sessionCostCny([])).toBe(0);
  });

  it('retains four decimals and shows even a single cache hit', () => {
    expect(formatCostCny(0)).toBe('¥0.0000');
    expect(formatCostCny(1.2)).toBe('¥1.2000');
    expect(formatCostCny(requestCostCny({ prompt_cache_hit_tokens: 1 }, valley))).toBe('¥0.00000002');
  });
});
