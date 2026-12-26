import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { type CraftingPlanSpec, pickRecipeForItem, getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap } from './checklist-engine';
import { orderRecipes } from './bookmarks';

export const STAR_LIMIT = 216;
const rings = [0, 132, 222, 301, 371, 432, 488];
const capacity = [1, 12, 26, 38, 55, 75, 90];
const tau = Math.PI * 2;
export const starlight = ['#57ffe1', '#ffc36c', '#bf94ff'];

export interface Star {
  id: string;
  index: number;
  parent?: Star;
  children: Star[];
  depth: number;
  count: number;
  recipe?: GtIdleRecipe;
  alternatives: number;
  stop?: 'cycle' | 'limit';
  boundary?: string;
  material?: boolean;
  color: string;
  x: number;
  y: number;
  angle: number;
  radius: number;
  size: number;
  weight: number;
}

// 只看这条路径实际采用的配方，收藏候选配方并不代表此星已使用它。
export function starFavorites(star: Star, marks: { savedItems: ReadonlySet<string>; savedRecipes: ReadonlySet<string> }) {
  return {
    item: marks.savedItems.has(star.id),
    recipe: !!star.recipe && marks.savedRecipes.has(star.recipe.id),
  };
}

// 每颗星是某一条路径上的一次需求。同种原料可分属不同分枝，只沿祖先链判环。
export function starTree(bridge: GtIdleLiveBridge, target: string, saved: ReadonlySet<string>,
  route?: { plan: CraftingPlanSpec; rootRecipe?: string }) {
  const strict = (bridge.Game.state.settings as { strict?: boolean } | undefined)?.strict;
  const manual = (r: GtIdleRecipe) => !r.castingOnly && isManualCraftRecipe(bridge, r);
  const cache = new Map<string, readonly GtIdleRecipe[]>();
  const norm = (id: string) => bridge.Catalog?.itemId?.(id) ?? id;
  const stars: Star[] = [];
  function add(id: string, count: number, parent?: Star) {
    const depth = parent ? parent.depth + 1 : 0;
    const s: Star = { id, index: stars.length, parent, children: [], depth, count, alternatives: 0,
      color: '#a6faff', x: 0, y: 0, angle: 0, radius: 0, size: 0, weight: 0 };
    stars.push(s);
    parent?.children.push(s);
    return s;
  }
  const root = add(norm(target), 1);
  let layer = [root];
  while (layer.length) {
    const pending = layer.map(s => {
      const ancestors = new Set<string>();
      for (let p = s.parent; p; p = p.parent) ancestors.add(p.id);
      if (route) {
        const plan = route.plan;
        const explicit = s.parent ? undefined : route.rootRecipe;
        const forced = explicit || plan.recipeOverrides[s.id];
        const choice = pickRecipeForItem(bridge, s.id, plan, [...saved], explicit);
        const r = choice.recipe;
        if (forced && r?.id !== (bridge.Catalog?.recipeId?.(forced) ?? forced)) {
          s.boundary = '清单指定配方已不可用';
          return [];
        }
        if (!r) {
          s.material = true;
          s.boundary = plan.stopItems.includes(s.id) ? '清单到此为止' :
            choice.candidates.length ? '清单未选方' : '底层原料';
          return [];
        }
        if ((strict && !r.audited) || !Number.isFinite(recipeOutputsMap(r)[s.id])) {
          s.boundary = '当前配方不可用';
          return [];
        }
        for (let p = s.parent; p; p = p.parent) {
          if (p.recipe?.id === r.id) { s.stop = 'cycle'; return []; }
        }
        s.recipe = r;
        s.alternatives = choice.candidates.length - 1;
        const n = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
        return Object.entries(recipeInputsMap(r, manual(r)))
          .filter(([id, q]) => Number.isFinite(q) && q > 0 && !bridge.ITEMS[id]?.tool)
          .map(([id, q]) => ({ id: norm(id), count: q * n }));
      }
      let rows = cache.get(s.id);
      if (!rows) {
        rows = orderRecipes(getCandidateRecipes(bridge, s.id).filter(r =>
          (!strict || r.audited) && Number.isFinite(recipeOutputsMap(r)[s.id])), saved, false, manual);
        cache.set(s.id, rows);
      }
      if (ancestors.has(s.id)) s.stop = 'cycle';
      ancestors.add(s.id);
      const inputs = (r: GtIdleRecipe) => Object.entries(recipeInputsMap(r, manual(r)))
        .filter(([, n]) => Number.isFinite(n) && n > 0);
      const r = s.recipe = rows.find(row => !inputs(row).some(([id]) => ancestors.has(norm(id)))) ?? rows[0];
      if (!r) return [];
      s.alternatives = rows.length - 1;
      if (s.stop) return [];
      const batches = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
      return inputs(r).map(([id, n]) => ({ id: norm(id), count: batches * n }));
    });
    // 每轮给每棵子树一颗星，最后一层也能保留多个方向的枝梢。
    const next: Star[] = [];
    const cap = capacity[layer[0].depth + 1] ?? 0;
    for (let i = 0; pending.some(entries => i < entries.length); i++) {
      if (stars.length >= STAR_LIMIT || next.length >= cap) break;
      pending.forEach((entries, j) => {
        const entry = entries[i];
        if (!entry || stars.length >= STAR_LIMIT || next.length >= cap) return;
        next.push(add(entry.id, entry.count, layer[j]));
      });
    }
    layer.forEach((s, j) => { if (pending[j].length > s.children.length) s.stop = 'limit'; });
    layer = next;
  }

  // 扇区至少容纳父星本身，密集枝按叶片角宽分配空间。浅树也能舒展到外圈。
  const last = stars[stars.length - 1].depth;
  const sparse = stars.length < 24;
  for (let i = stars.length - 1; i >= 0; i--) {
    const s = stars[i], d = s.depth;
    s.radius = d ? rings[d] * Math.min(2.25, 488 / rings[last]) : 0;
    s.size = d ? [0, 64, 48, 39, 33, 28, 23][d] * (sparse ? 1.25 : 1) : sparse ? 124 : 100;
    s.weight = Math.max((s.size + 9) / Math.max(1, s.radius), s.children.reduce((n, c) => n + c.weight, 0));
  }
  function fan(s: Star, center: number, span: number) {
    const total = s.children.reduce((n, c) => n + c.weight, 0);
    let a = center - span / 2;
    for (const [i, c] of s.children.entries()) {
      const arc = span * c.weight / total;
      c.color = s === root ? starlight[Math.floor(3 * i / s.children.length)] : s.color;
      c.size = Math.min(c.size, arc * c.radius * .82);
      const mid = a + arc / 2;
      c.angle = mid + .105 * (c.depth - 1);
      c.x = Math.cos(c.angle) * c.radius;
      c.y = Math.sin(c.angle) * c.radius;
      fan(c, mid, Math.min(arc, 2.35));
      a += arc;
    }
  }
  const first = root.children[0];
  if (first) {
    const total = root.children.reduce((n, c) => n + c.weight, 0);
    const cyan = root.children.slice(0, Math.ceil(root.children.length / 3)).reduce((n, c) => n + c.weight, 0);
    fan(root, Math.PI / 2 - Math.PI * cyan / total - .18, tau);
  }
  return stars;
}
