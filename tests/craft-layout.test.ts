import { expect, it } from 'vitest';
import { itemCapacity, itemPage } from '../src/craft/atlas-layout';

it.each([
  [460, 4, 54, 4, 32],
  [459.99, 4, 54, 4, 28],
  [385, 4, 60, 5, 24],
  [384.99, 4, 60, 5, 20],
  [125, 5, 60, 5, 10],
  [128, 3, 64, 0, 6],
  [0, 4, 60, 5, 4],
  [NaN, 0, 0, NaN, 1],
  [200, 4, Infinity, 5, 4],
])('fits complete rows in %i px across %i columns with %i px rows and %i px gaps', (height, cols, row, gap, expected) => {
  expect(itemCapacity(height, cols, row, gap)).toBe(expected);
});

it('keeps a selection on screen across resizing, mini and expansion', () => {
  for (const capacity of [24, 12, 32, 8, 24]) {
    const { start, end, page } = itemPage(101, capacity, 47);
    expect(start).toBeLessThanOrEqual(47);
    expect(end).toBeGreaterThan(47);
    expect(page).toBe(Math.floor(47 / capacity));
  }
});

it('clamps partial pages, negative positions and empty results', () => {
  expect(itemPage(25, 12, 300)).toEqual({ page: 2, pages: 3, start: 24, end: 36 });
  expect(itemPage(24, 12, -1)).toEqual({ page: 0, pages: 2, start: 0, end: 12 });
  expect(itemPage(0, 0, NaN)).toEqual({ page: 0, pages: 1, start: 0, end: 1 });
});
