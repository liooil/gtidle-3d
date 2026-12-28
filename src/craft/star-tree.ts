import type { ChecklistPin } from './checklist-pin';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { type CraftingPlanSpec, pickRecipeForItem, getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap } from './checklist-engine';
import { orderRecipes } from './bookmarks';

export const STAR_LIMIT = 216;
const rings = [0, 132, 222, 301, 371, 432, 488];
const MAX_VISITS = 32768; // Bound work even for malformed, high-fanout catalogs.
const tau = Math.PI * 2;

export interface Star {
  id: string;
  index: number;
  parent?: Star; // current route, initially the shortest
  parents: Star[];
  backs?: { id: string; up: number }[];
  revisit?: number;
  omitted?: string[];
  depthLimit?: boolean;
  children: Star[];
  depth: number;
  count: number; // representative batch calculation only, never a shared demand
  recipe?: GtIdleRecipe;
  alternatives: number;
  stop?: 'cycle' | 'limit';
  boundary?: string;
  material?: boolean;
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

// Return complete paths, including alternatives inherited through a shared parent.
export function starPaths(s: Star): Star[][] {
  return s.parents.length ? s.parents.flatMap(p => starPaths(p).map(path => [...path,s])) : [[s]];
}

export function choosePath(path: Star[]) {
  for (let i = 1; i < path.length; i++) path[i].parent = path[i-1];
}

export function upstream(s: Star, up: number) {
  while (up-- > 0 && s.parent) s = s.parent;
  return s;
}

export function starTree(bridge: GtIdleLiveBridge, target: string, saved: ReadonlySet<string>,
  route?: { plan: CraftingPlanSpec; pin?: ChecklistPin; rootRecipe?: string; need?: ReadonlyMap<string,number> }) {
  const strict = (bridge.Game.state.settings as { strict?: boolean } | undefined)?.strict;
  const manual = (r: GtIdleRecipe) => !r.castingOnly && isManualCraftRecipe(bridge, r);
  const cache = new Map<string, readonly GtIdleRecipe[]>();
  const norm = (id: string) => bridge.Catalog?.itemId?.(id) ?? id;
  const savedIds = [...saved];
  const choices = new Map<string, ReturnType<typeof pickRecipeForItem>>();
  const inputCache = new Map<GtIdleRecipe,[string,number][]>();
  function inputs(r: GtIdleRecipe) {
    let row = inputCache.get(r);
    if (!row) {
      row = Object.entries(recipeInputsMap(r,manual(r)))
        .filter(([id,q]) => Number.isFinite(q) && q>0 && !(route && bridge.ITEMS[id]?.tool));
      inputCache.set(r,row);
    }
    return row;
  }
  function choose(s: Star, ancestors: Set<string>) {
    if (route) {
      const plan = route.plan;
      const explicit = s.parent ? undefined : route.rootRecipe;
      const forced = explicit || plan.recipeOverrides[s.id];
      const choice = (!explicit && choices.get(s.id)) || pickRecipeForItem(bridge, s.id, plan, savedIds, explicit);
      if (!explicit) choices.set(s.id,choice);
      const fixed = explicit
        ? route.pin?.solved.steps.find(t=>t.recipeId===explicit && t.itemId===s.id)?.recipe
        : route.pin?.intermediate.get(s.id);
      const r = fixed ?? choice.recipe;
      if (!fixed && forced && r?.id !== (bridge.Catalog?.recipeId?.(forced) ?? forced)) {
        s.boundary = '清单指定配方已不可用';
        return [];
      }
      if (!r) {
        s.material = true;
        s.boundary = plan.stopItems.includes(s.id) ? '清单到此为止' :
          choice.candidates.length ? '清单未选方' : '底层原料';
        return [];
      }
      if ((!fixed && strict && !r.audited) || !Number.isFinite(recipeOutputsMap(r)[s.id])) {
        s.boundary = '当前配方不可用';
        return [];
      }
      s.recipe = r;
      s.alternatives = Math.max(0,choice.candidates.length - 1);
      const n = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
      return inputs(r).map(([id, q]) => ({ id: norm(id), count: q * n }));
    }
    let rows = cache.get(s.id);
    if (!rows) {
      rows = orderRecipes(getCandidateRecipes(bridge, s.id).filter(r =>
        (!strict || r.audited) && Number.isFinite(recipeOutputsMap(r)[s.id])), saved, false, manual);
      cache.set(s.id, rows);
    }
    ancestors.add(s.id);
    const r = s.recipe = rows.find(row => !inputs(row).some(([id]) => ancestors.has(norm(id)))) ?? rows[0];
    if (!r) return [];
    s.alternatives = rows.length - 1;
    const batches = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
    return inputs(r).map(([id, n]) => ({ id: norm(id), count: batches * n }));
  }

  // Resolve choices in their original ancestry. Never discard a different recipe
  // merely because its output has appeared elsewhere in the graph.
  const visits: Star[] = [];
  function visit(id: string, count: number, parent?: Star) {
    const depth = parent ? parent.depth + 1 : 0;
    const s: Star = { id, index: -1, parent, parents: [], children: [], depth, count, alternatives: 0,
      x: 0, y: 0, angle: 0, radius: 0, size: 0, weight: 0 };
    visits.push(s);
    return s;
  }
  function omit(s: Star, id: string) {
    (s.omitted ??= []).push(id);
    s.stop ??= 'limit';
  }
  function depthCut(s: Star, id: string) {
    if (s.depth < rings.length-1 && visits.length < MAX_VISITS) return false;
    s.depthLimit = s.depth >= rings.length-1;
    omit(s,id);
    return true;
  }
  visit(norm(target),1);
  for (const s of visits) {
    if (s.boundary) continue; // retained catalyst
    const chain: Star[] = [];
    for (let p = s.parent; p; p = p.parent) chain.push(p);
    const same = chain.find(p => p.id === s.id);
    const children = same && !route ? [] : choose(s,new Set(chain.map(p => p.id)));
    const loop = (s.recipe && chain.find(p => p.recipe?.id === s.recipe!.id)) ||
      (same && !s.recipe ? same : undefined);
    if (loop && s.parent) {
      const up = chain.indexOf(loop);
      (s.parent.backs ??= []).push({ id: loop.id, up });
      for (const member of chain.slice(0,up+1)) member.stop = 'cycle';
      continue;
    }
    if (s.depth >= rings.length && s.parent) {
      s.parent.depthLimit = true;
      omit(s.parent,s.id);
      continue;
    }
    if (same) s.revisit = chain.indexOf(same)+1;
    s.parent?.children.push(s);
    if (route && s.recipe?.catalysts) {
      // Mirrors the solver's non-consuming raw requirements, not extra batches.
      for (const [key,amount] of Object.entries(s.recipe.catalysts)) {
        const id = norm(key), item = bridge.ITEMS[id];
        if (!(amount>0) || item?.device || item?.container || children.some(c => c.id===id)) continue;
        if (depthCut(s,id)) continue;
        const retained = visit(id,amount,s);
        retained.boundary = '配方保留';
        s.children.push(retained);
      }
    }
    for (const input of children) {
      const returning = s.depth >= rings.length-1 && [s,...chain].some(p => p.id === input.id);
      if ((returning && visits.length < MAX_VISITS) || !depthCut(s,input.id))
        visit(input.id,input.count,s);
    }
  }

  // Hash-cons bottom up. A child index here identifies its complete continuation,
  // not a position on screen. Relative returns survive merging and route changes.
  const intern = new Map<string,Star>(), nodes: Star[] = [];
  for (let i = visits.length-1; i >= 0; i--) {
    const s = visits[i];
    if (s.depth >= rings.length) continue;
    s.children = [...new Set(s.children.map(c => nodes[c.index]))];
    const key = JSON.stringify([s.id,s.recipe?.id,s.boundary,s.material,s.stop,s.revisit,s.backs,
      s.depthLimit,s.omitted,s.children.map(c => c.index)]);
    let node = intern.get(key);
    if (!node) {
      node = s;
      node.index = nodes.length;
      intern.set(key,node);
      nodes.push(node);
    }
    node.count = s.count;
    s.index = node.index;
  }
  const root = nodes[visits[0].index];
  const queue = [root], seen = new Set(queue);
  for (const s of queue) for (const c of s.children) if (!seen.has(c)) {
    seen.add(c);
    c.parent = s;
    c.depth = s.depth + 1;
    queue.push(c);
  }
  // Reserve shortest connected routes to distinct plan inputs before spending
  // the remaining budget on further contexts of items already on the map.
  const keep = new Set([root]), ids = new Set([root.id]);
  function reserve(s: Star) {
    const path: Star[] = [];
    for (let p: Star | undefined = s; p && !keep.has(p); p = p.parent) path.push(p);
    if (keep.size + path.length <= STAR_LIMIT) for (const p of path) { keep.add(p); ids.add(p.id); }
  }
  if (queue.length > STAR_LIMIT) {
    for (const c of root.children) if (route?.need?.has(c.id)) reserve(c);
    for (const c of root.children) reserve(c);
    for (const s of queue) if (!ids.has(s.id) && route?.need?.has(s.id)) reserve(s);
    for (const s of queue) if (!ids.has(s.id)) reserve(s);
  }
  for (const s of queue) reserve(s);
  const stars = queue.filter(s => keep.has(s));
  stars.forEach((s,i) => {
    s.index = i;
    s.children = s.children.filter(c => {
      if (!keep.has(c)) { omit(s,c.id); return false; }
      c.parents.push(s);
      return true;
    });
  });

  // 扇区至少容纳父星本身，密集枝按叶片角宽分配空间。浅树也能舒展到外圈。
  const primary = (s: Star) => s.children.filter(c => c.parent === s);
  const last = stars[stars.length - 1].depth;
  const sparse = stars.length < 24;
  for (let i = stars.length - 1; i >= 0; i--) {
    const s = stars[i], d = s.depth;
    s.radius = d ? rings[d] * Math.min(2.25, 488 / rings[last]) : 0;
    s.size = d ? [0, 64, 48, 39, 33, 28, 23][d] * (sparse ? 1.25 : 1) : sparse ? 124 : 100;
    s.weight = Math.max((s.size + 9) / Math.max(1, s.radius), primary(s).reduce((n, c) => n + c.weight, 0));
  }
  function fan(s: Star, center: number, span: number) {
    const children = primary(s);
    const total = children.reduce((n, c) => n + c.weight, 0);
    let a = center - span / 2;
    for (const c of children) {
      const arc = span * c.weight / total;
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
    const leadingWeight = root.children.slice(0, Math.ceil(root.children.length / 3)).reduce((n, c) => n + c.weight, 0);
    fan(root, Math.PI / 2 - Math.PI * leadingWeight / total - .18, tau);
  }
  return stars;
}
