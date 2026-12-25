import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { getBookmarkedRecipeIds } from './checklist-engine';

type Bookmarks = { items: string[]; recipes: string[] };

// 旧存档可能只有其中一栏。增删、500 条上限、存档与重绘交给原版点击委托。
export function ensureBookmarks(state: Record<string, unknown>): Bookmarks {
  const marks = (state.bookmarks ??= {}) as Bookmarks;
  if (!Array.isArray(marks.items)) marks.items = [];
  if (!Array.isArray(marks.recipes)) marks.recipes = [];
  return marks;
}

export function readBookmarks(bridge: GtIdleLiveBridge) {
  const { items, recipes } = ensureBookmarks(bridge.Game.state);
  const savedItems = new Set(items.map(id => bridge.Catalog?.itemId?.(id) ?? id));
  const savedRecipes = new Set(getBookmarkedRecipeIds(bridge));
  return { savedItems, savedRecipes, signature: JSON.stringify([items, recipes]) };
}

/** 只移动当前结果里的收藏项，保留搜索相关性顺序，不修改原版缓存。 */
export function favoriteFirst(ids: readonly string[], saved: ReadonlySet<string>): string[] {
  const favorites: string[] = [], rest: string[] = [];
  for (const id of ids) (saved.has(id) ? favorites : rest).push(id);
  return favorites.concat(rest);
}

/** 用途沿用原版顺序。合成配方各组内保留候选顺序，可做筛选才检查库存。 */
export function orderRecipes<T extends { id: string }>(
  rows: readonly T[], saved: ReadonlySet<string>, uses: boolean,
  isManual: (row: T) => boolean, isReady?: (row: T) => boolean,
): readonly T[] {
  if (uses) return rows;
  const favorites: T[] = [], ready: T[] = [], manual: T[] = [], other: T[] = [];
  for (const row of rows) {
    if (saved.has(row.id)) favorites.push(row);
    else if (!isManual(row)) other.push(row);
    else if (isReady?.(row)) ready.push(row);
    else manual.push(row);
  }
  return favorites.concat(ready, manual, other);
}
