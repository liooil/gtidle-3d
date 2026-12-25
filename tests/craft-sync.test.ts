import { expect, it, vi } from 'vitest';
import { ensureBookmarks, favoriteFirst, orderRecipes, readBookmarks } from '../src/craft/bookmarks';
import { CatalogQuery } from '../src/craft/catalog-query';
import { BATCH_PRESETS } from '../src/craft/craft-atlas';
import type { GtIdleLiveBridge } from '../src/gtidle/bridge';

it('fills missing bookmark fields without replacing existing arrays', () => {
  const state = {};
  expect(ensureBookmarks(state)).toEqual({ items: [], recipes: [] });
  const recipes = ['plank'];
  expect(ensureBookmarks({ bookmarks: { recipes } }).recipes).toBe(recipes);
  const items = ['wood'];
  expect(ensureBookmarks({ bookmarks: { items } })).toEqual({ items, recipes: [] });
});

it('offers group-sized batch shortcuts instead of 10', () => {
  expect(BATCH_PRESETS).toEqual([1, 8, 16, 32, 64]);
});

it('tracks independent native additions and removals even with identical stock', () => {
  const state = {};
  const marks = ensureBookmarks(state);
  const bridge = { Game: { state } } as unknown as GtIdleLiveBridge;
  const snapshot = () => readBookmarks(bridge);
  const empty = snapshot();
  marks.items.push('wood');
  const item = snapshot();
  expect(item.savedItems).toEqual(new Set(['wood']));
  expect(item.savedRecipes.size).toBe(0);
  marks.recipes.push('saw', 'cut');
  const both = snapshot();
  expect(both.savedRecipes).toEqual(new Set(['saw', 'cut']));
  expect(both.savedItems).toEqual(item.savedItems);
  marks.items.pop();
  const recipes = snapshot();
  expect(recipes.savedItems.size).toBe(0);
  expect(recipes.savedRecipes).toEqual(new Set(['saw', 'cut']));
  expect(new Set([empty, item, both, recipes].map(s => s.signature)).size).toBe(4);
  marks.items.push('wood');
  marks.recipes.splice(0);
  expect(snapshot()).toEqual(item);
});

it('normalizes native aliases and ignores duplicate and missing favorites without rewriting bookmarks', () => {
  const bookmarks = { items: ['oldWood', 'wood', 'gone'], recipes: ['oldSaw', 'saw', 'missing'] };
  const { savedItems, savedRecipes } = readBookmarks({
    Game: { state: { bookmarks } },
    Catalog: { itemId: (id: string) => id === 'oldWood' ? 'wood' : id,
      recipeId: (id: string) => id === 'oldSaw' ? 'saw' : id },
  } as unknown as GtIdleLiveBridge);
  expect([...savedItems]).toEqual(['wood', 'gone']);
  expect([...savedRecipes]).toEqual(['saw', 'missing']);
  expect(favoriteFirst(['iron', 'wood'], savedItems)).toEqual(['wood', 'iron']);
  expect(orderRecipes([{ id: 'cut' }, { id: 'saw' }], savedRecipes, false, () => true))
    .toEqual([{ id: 'saw' }, { id: 'cut' }]);
  expect(bookmarks.items[0]).toBe('oldWood');
  expect(bookmarks.recipes[0]).toBe('oldSaw');
  expect(favoriteFirst([], savedItems)).toEqual([]);
  expect(orderRecipes([], savedRecipes, false, () => false)).toEqual([]);
});

it.each([
  ['all', ['ore', 'wire', 'pipe', 'pick', 'axe'], ['pipe', 'axe', 'ore', 'wire', 'pick']],
  ['manual', ['wire', 'pipe', 'pick', 'axe'], ['pipe', 'axe', 'wire', 'pick']],
  ['ready', ['wire', 'pick', 'axe'], ['axe', 'wire', 'pick']],
] as const)('pins only matching search results for %s and restores the original order', (_, matches, expected) => {
  const saved = new Set(['axe', 'pipe', 'outside']);
  expect(favoriteFirst(matches, saved)).toEqual(expected);
  saved.clear();
  expect(favoriteFirst(matches, saved)).toEqual(matches);
});

it.each(['all', 'manual', 'ready'])('pins machine and unavailable recipes before ready ones for %s', filter => {
  const rows = ['machine', 'manual', 'ready', 'savedMachine', 'savedManual', 'other'].map(id => ({ id }));
  const saved = new Set(['savedManual', 'savedMachine']);
  const sorted = (uses: boolean) => orderRecipes(rows, saved, uses,
    r => ['manual', 'ready', 'savedManual'].includes(r.id), filter === 'ready' ? r => r.id === 'ready' : undefined)
    .map(r => r.id);
  const rest = filter === 'ready' ? ['ready', 'manual'] : ['manual', 'ready'];
  expect(sorted(false)).toEqual(['savedMachine', 'savedManual', ...rest, 'machine', 'other']);
  expect(sorted(true)).toEqual(rows.map(r => r.id));
  saved.clear();
  expect(sorted(false)).toEqual([...rest, 'savedManual', 'machine', 'savedMachine', 'other']);
});

it('dispatches one native input before changing query, ignores IME and avoids reflection loops', () => {
  const craftView = { query: '铁', itemPage: 5, recipePage: 2 };
  const field = { value: '' };
  const catalog = { value: '铁', dispatchEvent: vi.fn((e: Event): boolean => {
    expect(e.type).toBe('input');
    expect(e.bubbles).toBe(true);
    expect(craftView.query).toBe('铁');
    expect(sync.fromCatalog(catalog.value, false)).toBe(false);
    return true;
  }) };
  const sync = new CatalogQuery({ craftView }, field, () => catalog);
  expect(sync.pull()).toBe(true);
  expect(field.value).toBe('铁');
  field.value = 'mu';
  expect(sync.fromCraft(true)).toBe(false);
  expect(sync.pull()).toBe(false);
  expect(field.value).toBe('mu');
  expect(craftView.query).toBe('铁');
  field.value = '木板';
  expect(sync.fromCraft(false)).toBe(true);
  expect(sync.fromCraft(false)).toBe(false);
  expect(craftView).toEqual({ query: '木板', itemPage: 0, recipePage: 0 });
  expect(catalog.value).toBe('木板');
  craftView.itemPage = 1;
  expect(sync.fromCatalog('tie', true)).toBe(false);
  expect(field.value).toBe('木板');
  expect(sync.fromCatalog('', false)).toBe(true);
  expect(field.value).toBe('');
  expect(craftView.itemPage).toBe(0);
  expect(catalog.dispatchEvent).toHaveBeenCalledTimes(1);
});

it('commits without a mounted 2D catalog and pulls changes made while closed', () => {
  const craftView = { query: '', itemPage: 2, recipePage: 5 };
  const field = { value: '铜' };
  const sync = new CatalogQuery({ craftView }, field, () => null);
  sync.fromCraft(false);
  expect(craftView).toEqual({ query: '铜', itemPage: 0, recipePage: 0 });
  craftView.query = '铁';
  sync.pull();
  expect(field.value).toBe('铁');
});
