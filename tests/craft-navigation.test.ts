import { expect, it, vi } from 'vitest';
import { navigateCatalog, switchCatalogMode } from '../src/craft/catalog-navigation';
import type { CatalogHistoryEntry, CraftView } from '../src/gtidle/bridge';

function catalog() {
  const view: CraftView = {
    selected: 'bench', mode: 'makes', flowRoot: '', history: [], future: [],
    query: '', itemPage: 0, recipePage: 0, flowPage: 0, flowStep: '',
  };
  // 模拟原版 selectCatalogItem 对已规范化物品的行为。
  const selectCatalogItem = vi.fn((id: string, mode: CatalogHistoryEntry['mode'] = 'makes', push = true, root = '') => {
    if (push && (id !== view.selected || mode !== view.mode)) {
      view.history.push({ id: view.selected, mode: view.mode, flowRoot: view.flowRoot });
      if (view.history.length > 100) view.history.shift();
      view.future.length = 0;
    }
    view.selected = id;
    view.mode = mode;
    if (mode === 'mineral') view.flowRoot = root;
  });
  return { craftView: view, selectCatalogItem, render: vi.fn() };
}

it('ignores empty stacks and repeated selections, and branches on a new item', () => {
  const bridge = catalog();
  const { history, future } = bridge.craftView;
  navigateCatalog(bridge, 'back');
  navigateCatalog(bridge, 'forward');
  expect(bridge.selectCatalogItem).not.toHaveBeenCalled();
  navigateCatalog(bridge, { id: 'wood', mode: 'makes' });
  navigateCatalog(bridge, 'back');
  expect(history).toEqual([]);
  expect(future).toEqual([{ id: 'wood', mode: 'makes', flowRoot: '' }]);
  navigateCatalog(bridge, { id: 'bench', mode: 'makes' });
  expect(future).toHaveLength(1);
  expect(history).toHaveLength(0);
  navigateCatalog(bridge, { id: 'plank', mode: 'makes' });
  expect(history).toEqual([{ id: 'bench', mode: 'makes', flowRoot: '' }]);
  expect(future).toEqual([]);
});

it('switches tabs after back without changing either stack, then records the current mode on forward', () => {
  const bridge = catalog();
  const view = bridge.craftView;
  navigateCatalog(bridge, { id: 'plank', mode: 'makes' });
  navigateCatalog(bridge, { id: 'wood', mode: 'makes' });
  navigateCatalog(bridge, 'back');
  const before = structuredClone(view);
  for (const mode of ['uses', 'makes', 'uses'] as const) {
    Object.assign(view, { recipePage: 2, flowPage: 3, flowStep: 'step' });
    switchCatalogMode(bridge, mode);
    expect(view).toEqual({ ...before, mode });
  }
  expect(bridge.render).toHaveBeenCalledTimes(3);
  navigateCatalog(bridge, 'forward');
  expect(view.selected).toBe('wood');
  expect(view.history.at(-1)).toEqual({ id: 'plank', mode: 'uses', flowRoot: '' });
});

it('uses the native 100-entry limit and does not push again during traversal', () => {
  const bridge = catalog();
  for (let i = 0; i < 105; i++) navigateCatalog(bridge, { id: String(i), mode: 'makes' });
  const { history, future } = bridge.craftView;
  expect(history).toHaveLength(100);
  expect(history[0].id).toBe('4');
  for (let i = 0; i < 100; i++) navigateCatalog(bridge, 'back');
  expect(history).toHaveLength(0);
  expect(future).toHaveLength(100);
  expect(bridge.craftView.selected).toBe('4');
  navigateCatalog(bridge, 'forward');
  expect(bridge.craftView.selected).toBe('5');
  expect(future).toHaveLength(99);
});

it.each(['runs', 'mineral'] as const)('lets native selection resolve the flow root for %s', mode => {
  const bridge = catalog();
  const view = bridge.craftView;
  const entry = { id: 'iron', mode, flowRoot: 'ore' };
  view.flowRoot = 'previous';
  view.history.push(entry);
  view.future.push({ id: 'wood', mode: 'uses', flowRoot: '' });
  navigateCatalog(bridge, 'back');
  expect(bridge.selectCatalogItem).toHaveBeenCalledWith('iron', mode, false, 'ore');
  const flowRoot = mode === 'mineral' ? 'ore' : 'previous';
  expect(view).toMatchObject({ selected: 'iron', mode, flowRoot });
  expect(view.future).toHaveLength(2);
  navigateCatalog(bridge, 'forward');
  expect(view).toMatchObject({ selected: 'bench', mode: 'makes', flowRoot, history: [{ ...entry, flowRoot }] });
  expect(view.future).toEqual([{ id: 'wood', mode: 'uses', flowRoot: '' }]);
});
