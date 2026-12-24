import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { getBookmarkedRecipeIds, recipeOutputsMap } from './checklist-engine';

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
  const products = new Set<string>();
  for (const id of savedRecipes) {
    const recipe = bridge.RECIPE_BY_ID?.[id] ?? bridge.RECIPES?.find(r => r.id === id);
    if (recipe) for (const key of Object.keys(recipeOutputsMap(recipe))) products.add(key);
  }
  return { savedItems, savedRecipes, products, signature: JSON.stringify([items, recipes]) };
}
