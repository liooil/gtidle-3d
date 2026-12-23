import type { StoredMessage, TokenUsage } from './types';

// dsh-cost-meter DEFAULT_PEAK_HOLIDAYS: Beijing calendar days after peak pricing began.
// Extend this list when the next holiday calendar is available.
const holidays = new Set([
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
  '2026-10-05', '2026-10-06', '2026-10-07',
]);

export function isPeakHour(requestedAt: number): boolean {
  if (!Number.isFinite(requestedAt)) return false;
  const beijing = new Date(requestedAt + 8 * 3_600_000);
  const hour = beijing.getUTCHours();
  if (!((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))) return false;
  const day = beijing.getUTCDay();
  return day !== 0 && day !== 6 && !holidays.has(beijing.toISOString().slice(0, 10));
}

function tokens(value = 0): number {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

// deepseek-flash, 2026-12-23: ¥0.02 / 1 / 4 per million, doubled at peak.
// Calculate in millionths of a fen so that small cache hits survive aggregation.
const UNITS_PER_YUAN = 100_000_000;

function usageUnits(usage: TokenUsage | undefined, requestedAt: number): number {
  if (!usage) return 0;
  const hit = tokens(usage.prompt_cache_hit_tokens);
  const miss = usage.prompt_cache_miss_tokens == null
    ? Math.max(0, tokens(usage.prompt_tokens) - hit)
    : tokens(usage.prompt_cache_miss_tokens);
  const output = tokens(usage.completion_tokens);
  return (hit * 2 + miss * 100 + output * 400) * (isPeakHour(requestedAt) ? 2 : 1);
}

export function requestCostCny(usage: TokenUsage | undefined, requestedAt: number): number {
  return usageUnits(usage, requestedAt) / UNITS_PER_YUAN;
}

export function sessionCostCny(messages: readonly StoredMessage[]): number {
  let units = 0;
  for (const msg of messages) {
    if (msg.role === 'assistant') units += usageUnits(msg.usage, msg.requestedAt ?? msg.createdAt);
  }
  return units / UNITS_PER_YUAN;
}

export function formatCostCny(amount: number): string {
  const precision = amount > 0 && amount < 0.0001 ? 8 : 4;
  return `¥${amount.toFixed(precision)}`;
}
