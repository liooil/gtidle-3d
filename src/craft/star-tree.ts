import type { ChecklistPin } from './checklist-pin';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { type CraftingPlanSpec, pickRecipeForItem, getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap } from './checklist-engine';
import { orderRecipes } from './bookmarks';

export const STAR_LIMIT = 216;
const rings = [0, 132, 222, 301, 371, 432, 488];
// Counts speculative input checks as well as accepted nodes. The live catalog's
// empty-cell recipes alone can take over 150k checks. The display cap stays 216.
const MAX_VISITS = 262144;
const tau = Math.PI * 2;

export interface Star {
  id: string;
  index: number;
  parent?: Star; // first shortest path in recipe input order
  parents: Star[];
  backs?: { id: string; up: number }[];
  planRecipe?: string; // original plan choice when the map bypassed a loop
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

export function upstream(s: Star, up: number) {
  while (up-- > 0 && s.parent) s = s.parent;
  return s;
}

export function starTree(bridge: GtIdleLiveBridge, target: string, saved: ReadonlySet<string>,
  route?: { plan: CraftingPlanSpec; pin?: ChecklistPin; rootRecipe?: string; need?: ReadonlyMap<string,number> }) {
  const strict = (bridge.Game.state.settings as { strict?: boolean } | undefined)?.strict;
  const manual = (r: GtIdleRecipe) => !r.castingOnly && isManualCraftRecipe(bridge, r);
  const norm = (id: string) => bridge.Catalog?.itemId?.(id) ?? id;
  const savedIds = [...saved];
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
  const catalysts = new Map<GtIdleRecipe,[string,number][]>();
  function retained(r: GtIdleRecipe) {
    if (!route || !r.catalysts) return [];
    let row = catalysts.get(r);
    if (!row) {
      row = Object.entries(r.catalysts).filter(([key,q]) => {
        const id = norm(key), item = bridge.ITEMS[id];
        return q>0 && !item?.device && !item?.container && !inputs(r).some(([k])=>norm(k)===id);
      });
      catalysts.set(r,row);
    }
    return row;
  }
  interface Options {
    rows: readonly GtIdleRecipe[];
    boundary?: string;
    material?: boolean;
  }
  const cache = new Map<string,Options>();
  function options(id: string, root: boolean): Options {
    const cached = cache.get(id);
    if (cached) return cached;
    const explicit = root ? route?.rootRecipe : undefined;
    const choice = route && pickRecipeForItem(bridge,id,route.plan,savedIds,explicit);
    const forced = explicit || route?.plan.recipeOverrides[id];
    const fixed = route?.pin ? (root
      ? (explicit ? route.pin.solved.steps.find(t=>t.itemId===id && t.recipeId===explicit)?.recipe : undefined)
      : route.pin.intermediate.get(id)) : undefined;
    const preferred = fixed ?? choice?.recipe;
    const valid = (r: GtIdleRecipe) => (!strict || r.audited) && Number.isFinite(recipeOutputsMap(r)[id]);
    let result: Options;
    if (!fixed && forced && preferred?.id !== (bridge.Catalog?.recipeId?.(forced) ?? forced)) {
      result = { rows: [], boundary: '清单指定配方已不可用' };
    } else if (!fixed && route && choice && !preferred) {
      result = { rows: [], material: true, boundary: route.plan.stopItems.includes(id) ? '清单到此为止' :
        choice.candidates.length ? '清单未选方' : '底层原料' };
    } else if (!fixed && preferred && !valid(preferred)) {
      result = { rows: [], boundary: '当前配方不可用' };
    } else {
      const rows = orderRecipes((choice?.candidates ?? getCandidateRecipes(bridge,id)).filter(valid),saved,false,manual);
      result = { rows: preferred ? [preferred,...rows.filter(r => r.id !== preferred.id)] : rows };
    }
    cache.set(id,result);
    return result;
  }

  // Probe only the six visible levels. A trial owns its children and back edges:
  // rejected recipes must not mark the chosen path as cyclic or consume slots.
  const chain: Star[] = [];
  let budget = MAX_VISITS;
  function omit(s: Star, id: string) {
    (s.omitted ??= []).push(id);
    s.stop ??= 'limit';
  }
  function node(id: string, count = 1): Star {
    return { id, index: -1, parents: [], children: [], depth: chain.length, count, alternatives: 0,
      x: 0, y: 0, angle: 0, radius: 0, size: 0, weight: 0 };
  }
  interface Trial {
    star: Star;
    // First-choice route would return to this ancestor, even if a deeper
    // substitution repaired it. Give the owner of that loop a direct option.
    returns: number;
    blocked: boolean;
  }
  function resolve(id: string): Trial {
    const opts = options(id,!chain.length);
    const depth = chain.length;
    if (!opts.rows.length) {
      const star = node(id);
      star.boundary = opts.boundary;
      star.material = opts.material;
      return {star,returns:Infinity,blocked:false};
    }
    let best: Trial | undefined, rank = Infinity, firstReturn = Infinity;
    // Sibling candidates see identical ancestor IDs. Reuse a child's trial
    // even when yields differ; parent pointers and batches are assigned later.
    const trials = new Map<string,Trial>();
    for (const r of opts.rows) {
      if (best && budget<=0) break;
      // A direct back edge cannot improve even an unavoidable fallback.
      if (best) {
        const repeats = ([key]: [string,number]) => {
          const child = norm(key);
          return child===id || chain.some(p=>p.id===child);
        };
        if (inputs(r).some(repeats) || retained(r).some(repeats)) continue;
        // With a repaired path already available only a direct one can win.
        // Reject pack/unpack pairs before exploring hundreds of fluid recipes.
        if (rank === 1 && depth < rings.length-1 && inputs(r).some(([key]) => {
          const first = options(norm(key),false).rows[0];
          return first && (inputs(first).some(repeats) || retained(first).some(repeats));
        })) continue;
      }
      const star = node(id);
      star.recipe = r;
      star.alternatives = opts.rows.length-1;
      if (route && r !== opts.rows[0]) star.planRecipe = opts.rows[0].id;
      chain.push(star);
      let returns = Infinity, blocked = false;
      const add = (key: string, q: number, keep: boolean) => {
        const child = norm(key);
        const back = chain.findIndex(p => p.id === child);
        if (back !== -1) {
          (star.backs ??= []).push({id:child,up:depth-back});
          returns = Math.min(returns,back);
          blocked = true;
        } else if (depth >= rings.length-1 || --budget < 0) {
          star.depthLimit = depth >= rings.length-1;
          omit(star,child);
        } else if (keep) {
          const leaf = node(child,q);
          leaf.boundary = '配方保留';
          star.children.push(leaf);
        } else {
          let next = trials.get(child);
          if (!next) {
            next = resolve(child);
            trials.set(child,next);
          }
          star.children.push(next.star);
          returns = Math.min(returns,next.returns);
          blocked ||= next.blocked;
        }
      };
      // Retained items are leaves, but can themselves require an ancestor.
      for (const [key,q] of retained(r)) add(key,q,true);
      for (const [key,q] of inputs(r)) {
        if (blocked && best) break; // this alternative can no longer improve the result
        add(key,q,false);
      }
      chain.pop();
      if (!best) firstReturn = returns;
      // Prefer a clean recipe over repairing its detour downstream. A repaired
      // path still beats any unavoidable back edge. Preserve order within ties.
      const score = blocked ? 2 : returns <= depth ? 1 : 0;
      if (score < rank) {
        best = {star,returns:firstReturn,blocked};
        rank = score;
        if (!score) break;
      }
    }
    return best!;
  }
  const visits = [resolve(norm(target)).star];
  for (const s of visits) {
    const r = s.recipe;
    if (r && s.children.length) {
      const batches = Math.ceil(s.count / recipeOutputsMap(r)[s.id]);
      const amounts = new Map(inputs(r).map(([key,q])=>[norm(key),q*batches]));
      for (const c of s.children) {
        c.parent = s;
        c.count = amounts.get(c.id) ?? c.count;
      }
    }
    for (const back of s.backs ?? []) {
      let member = s;
      member.stop = 'cycle';
      for (let i=0; i<back.up; i++) {
        member = member.parent!;
        member.stop = 'cycle';
      }
    }
    visits.push(...s.children);
  }

  // Hash-cons bottom up. A child index here identifies its complete continuation,
  // not a position on screen. Relative returns survive merging and route changes.
  const intern = new Map<string,Star>(), nodes: Star[] = [];
  for (let i = visits.length-1; i >= 0; i--) {
    const s = visits[i];
    s.children = [...new Set(s.children.map(c => nodes[c.index]))];
    const key = JSON.stringify([s.id,s.recipe?.id,s.boundary,s.material,s.stop,s.planRecipe,s.backs,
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
  // First discovery in breadth-first order fixes the parent for focus, tracing and return light.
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
