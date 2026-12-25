import { expect, it } from 'vitest';
import { itemCategories } from '../src/craft/category-picker';

it('preserves category order and chooses representative items even when listed later', () => {
  expect([...itemCategories({
    snow: { group: '物品' }, axe: { group: '工具' }, water: { group: '流体' },
    wrench: { group: '工具' }, iron: { group: '物品' }, pick: { group: '工具' },
  })]).toEqual([['', ''], ['物品', 'iron'], ['工具', 'wrench'], ['流体', 'water']]);
});

it('uses the first member for new groups and missing or reclassified icons', () => {
  expect([...itemCategories({
    plank: { group: '物品' }, iron: { group: '新类别' }, copper: { group: '新类别' },
    shovel: { group: '工具' }, unknown: {}, blank: { group: '' },
  })]).toEqual([['', ''], ['物品', 'plank'], ['新类别', 'iron'], ['工具', 'shovel']]);
});

it('always offers all categories, even without grouped items', () => {
  expect([...itemCategories({ a: {}, b: { group: null } })]).toEqual([['', '']]);
});
