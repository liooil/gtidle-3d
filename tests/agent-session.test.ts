import { describe, expect, it } from 'vitest';
import { formatSessionSize, formatSessionUpdatedAt } from '../src/agent/session-format';
import { SessionUsage } from '../src/agent/session-usage';
import type { ChatSession, StoredMessage } from '../src/agent/types';

const now = new Date(2026, 11, 23, 12).getTime();
describe('session update labels', () => {
  it.each([
    [-1, '刚刚'], [0, '刚刚'], [59_999, '刚刚'], [60_000, '1分钟前'],
    [3_599_999, '59分钟前'], [3_600_000, '1小时前'], [7_200_000, '2小时前'],
    [86_399_999, '23小时前'], [86_400_000, '1天前'], [604_799_999, '6天前'],
    [604_800_000, '12月16日'],
  ] as const)('formats elapsed %i ms', (elapsed, expected) => {
    expect(formatSessionUpdatedAt(now - elapsed, now)).toBe(expected);
  });

  it('shows the year across calendar years and ignores unusable timestamps', () => {
    expect(formatSessionUpdatedAt(new Date(2025, 11, 1).getTime(), now)).toBe('2025年12月1日');
    for (const value of [0, -1, NaN, Infinity, 1e16]) expect(formatSessionUpdatedAt(value, now)).toBe('');
    expect(formatSessionUpdatedAt(now, NaN)).toBe('');
  });
});

describe('session storage estimates', () => {
  it.each([
    [NaN, '0 B'], [-1, '0 B'], [0, '0 B'], [1023, '1023 B'], [1024, '1.0 KiB'],
    [1536, '1.5 KiB'], [2 ** 20, '1.0 MiB'], [2 ** 30, '1.0 GiB'],
  ] as const)('formats %i bytes', (bytes, label) => {
    expect(formatSessionSize(bytes)).toBe(label);
  });

  const session = (id: string): ChatSession => ({
    id, title: '蒸汽⚙️', createdAt: now, updatedAt: now, messageCount: 1,
  });
  const message = (sessionId: string, attachmentIds: string[]): StoredMessage => ({
    id: 'm' + sessionId, sessionId, seq: 1, role: 'tool', content: '测试\n"🧰"', attachmentIds, createdAt: now,
  });
  const meta = { id: 'img', mime: 'image/webp', width: 1, height: 1, size: 999, createdAt: now };
  const image = { ...meta, blob: new Blob(['12345']) };
  const bytes = (value: object) => new Blob([JSON.stringify(value)]).size;

  it('counts UTF-8 records, includes real blob bytes once, and keeps shared images until the last owner', () => {
    const usage = new SessionUsage([session('a'), session('b')]);
    const a = message('a', ['img', 'img', 'missing']);
    const b = message('b', ['img']);
    usage.addMessage(a);
    usage.addMessage(b);
    usage.addAttachment(image);
    usage.addAttachment({ ...image, id: 'unreferenced' });
    const first = bytes(session('a')) + bytes(a);
    const second = bytes(session('b')) + bytes(b);
    const photo = bytes(meta) + 5;
    expect(usage.rows.get('a')?.bytes).toBe(first + photo);
    expect(usage.rows.get('b')?.bytes).toBe(second + photo);
    expect(usage.totalBytes).toBe(first + second + photo);
    expect(usage.reclaimableBytes(new Set())).toBe(0);
    expect(usage.reclaimableBytes(new Set(['a']))).toBe(first);
    expect(usage.reclaimableBytes(new Set(['a', 'b']))).toBe(usage.totalBytes);
  });

  it('includes empty sessions and protects references outside the selected history', () => {
    const usage = new SessionUsage([session('a'), session('b')]);
    usage.addMessage(message('b', ['img']));
    usage.addMessage(message('orphan', ['img']));
    usage.addAttachment(image);
    expect(usage.rows.get('a')?.bytes).toBe(bytes(session('a')));
    expect(usage.reclaimableBytes(new Set(['a', 'b']))).toBe(usage.totalBytes - bytes(meta) - 5);
  });
});
