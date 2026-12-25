import { expect, it } from 'vitest';
import { hint, issueLabel, recipeFacts, stockBar } from '../src/craft/presentation';

it('retains a zero circuit and fractional batch duration in expanded facts', () => {
  const r = { id: 'cut', out: 'plank', n: 2 };
  expect(recipeFacts(r)).toEqual([]);
  expect(recipeFacts({ ...r, seconds: 2.5, eut: 8, heat: 1500, circuit: 0 }))
    .toEqual(['2.5 秒/批', '8 EU/t', '≥ 1500 K', '电路 0']);
});

it.each([
  ['缺少原料', '缺料'], ['缺少工具耐久', '缺工具'], ['背包已满', '空间不足'],
  ['当前材料或空间不足', '受限'], ['配方锁定', '受限'],
])('uses a short badge for %s without guessing unknown causes', (reason, label) => {
  expect(issueLabel(reason)).toBe(label);
});

it('preserves the full hint in accessible names and escapes host text', () => {
  expect(hint('切换 "A&B" <配方>')).toBe(
    'title="切换 &quot;A&amp;B&quot; &lt;配方&gt;" aria-label="切换 &quot;A&amp;B&quot; &lt;配方&gt;"');
});

it('caps inventory coverage without dividing by zero', () => {
  expect(stockBar(1, 4)).toContain('width:25%');
  expect(stockBar(20, 4)).toContain('width:100%');
  expect(stockBar(1, 0)).toContain('width:0%');
  expect(stockBar(-1, 4)).toContain('width:0%');
});
