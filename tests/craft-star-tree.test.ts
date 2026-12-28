import { describe, expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/gtidle/bridge';
import { STAR_LIMIT, choosePath, starPaths, upstream, starFavorites, starTree } from '../src/craft/star-tree';

function recipe(out: string, input: Record<string, number>, extra: Partial<GtIdleRecipe> = {}): GtIdleRecipe {
  return { id: out, out, n: 1, input, ...extra };
}
function tree(rows: GtIdleRecipe[], id = 'a', saved: string[] = []) {
  const bridge = { Game: { state: {} }, RECIPES: rows } as GtIdleLiveBridge;
  return starTree(bridge, id, new Set(saved));
}

describe('溯光 · 合成星图', () => {
  it('keeps the origin and three independent, ordered sectors, including repeated inputs', () => {
    const rows = [recipe('a', { b: 2, c: 3, d: 1 }), recipe('b', { e: 4 }), recipe('c', { e: 5 })];
    const stars = tree(rows);
    expect(stars[0]).toMatchObject({ id: 'a', x: 0, y: 0, count: 1 });
    expect(stars[0].children.map(s => s.id)).toEqual(['b', 'c', 'd']);
    expect(stars.slice(4).map(s => [s.id, s.parents.map(p=>p.id), s.depth])).toEqual([['e',['b','c'],2]]);
    expect(starPaths(stars[4]).map(path=>path.map(p=>p.id))).toEqual([['a','b','e'],['a','c','e']]);
    choosePath(starPaths(stars[4])[1]);
    expect(upstream(stars[4],1)).toBe(stars[2]);
    for (const s of stars.slice(1)) expect(Math.hypot(s.x, s.y)).toBeGreaterThan(s.parent!.radius);
    expect(tree(rows, 'c').map(s => s.count)).toEqual([1, 5]);
    expect(tree(rows, 'e')).toHaveLength(1);
  });

  it('lights every instance by item and by the actual recipe, including co-products and bare leaves', () => {
    const rows = [recipe('a', { b: 1, c: 1, raw: 1 }), recipe('b', { d: 1 }), recipe('c', { d: 2 }),
      recipe('d', {}, { id: 'shared', outputs: { d: 1, c: 1 } })];
    const stars = tree(rows);
    const marks = { savedItems: new Set(['b', 'd']), savedRecipes: new Set(['a', 'shared', 'raw']) };
    expect(stars.map(s => [s.id, ...Object.values(starFavorites(s, marks))])).toEqual([
      ['a', false, true], ['b', true, false], ['c', false, false], ['raw', false, false],
      ['d', true, true],
    ]);
    marks.savedItems.clear();
    expect(stars.slice(-1).map(s => starFavorites(s, marks))).toEqual([
      { item: false, recipe: true },
    ]);
    expect(starFavorites(tree(rows, 'c', ['shared'])[0], marks)).toEqual({ item: false, recipe: true });
  });

  it('uses the selected co-product yield, machine catalog inputs, whole batches and favorite recipe', () => {
    const rows = [recipe('a', { b: 5 }), recipe('b', { f: 10 }), recipe('c', {}, {
      id: 'saved', outputs: { c: 10, b: 2 }, machine: 'm', catalogInput: { water: 72 },
    }), recipe('b', { x: 2 }, { blocked: true }), recipe('b', { x: 1 }, { buildingOnly: true })];
    const stars = tree(rows, 'a', ['saved']);
    expect(stars[1].alternatives).toBe(1);
    expect(stars[2]).toMatchObject({ id: 'water', count: 216 });
  });

  it('avoids upstream loops if possible and marks unavoidable returns', () => {
    const rows = [recipe('a', { b: 1 }), recipe('b', { a: 1 })];
    expect(tree(rows).map(s => s.stop)).toEqual(['cycle','cycle']);
    expect(tree([...rows, recipe('b', { ore: 2 }, { id: 'other' })])[2].id).toBe('ore');
    expect(tree(rows)[1].backs).toEqual([{id:'a',up:1}]);
    expect(tree([recipe('a', { a: 1 })])[0].backs).toEqual([{id:'a',up:0}]);
  });

  it('bounds width, depth and total nodes and preserves a visible reason at each cut', () => {
    const chain = Array.from({ length: 10 }, (_, i) => recipe(String(i), { [i + 1]: 1 }));
    const line = tree(chain, '0');
    expect(line.at(-1)).toMatchObject({ depth: 6, stop: 'limit' });
    const wide = tree([recipe('a', Object.fromEntries(Array.from({ length: 90 }, (_, i) => [i, 1])))]);
    expect(wide).toHaveLength(91);
    const rows = chain.flatMap((_, i) => ['x','y','z'].map(prefix =>
      recipe(prefix + i, { ['x'+(i+1)]: 1, ['y'+(i+1)]: 2, ['z'+(i+1)]: 3 })));
    const stars = tree(rows, 'x0');
    expect(stars).toHaveLength(19);
    expect(starPaths(stars.at(-1)!)).toHaveLength(243);
    expect(stars.every(s => s.children.length === 3 || s.stop === 'limit')).toBe(true);
    expect(stars.every(s => s.size > 0 && s.radius + s.size / 2 < 550)).toBe(true);
    expect(new Set(stars.map(s => s.x + '/' + s.y)).size).toBe(19);
  });

  it('reserves a late plan input and lists each cut when all children really are distinct', () => {
    const ids = Array.from({length:240},(_,i)=>'item'+i);
    const row = recipe('a',Object.fromEntries(ids.map(id=>[id,1])));
    const b = {Game:{state:{}}, RECIPES:[row], ITEMS:{}} as GtIdleLiveBridge;
    const plan = {id:'p',name:'p',targets:[],recipeOverrides:{},stopItems:[],checkedSteps:[],deductStock:true};
    const stars = starTree(b,'a',new Set(),{plan,rootRecipe:'a',need:new Map([['item239',2]])});
    expect(stars).toHaveLength(STAR_LIMIT);
    expect(stars.at(-1)?.id).toBe('item239');
    expect(stars[0].omitted).toEqual(ids.slice(214,239));
  });

  it('distinguishes different continuations of the same recipe before sharing a leaf', () => {
    const stars=tree([recipe('a',{b:1,c:1}),recipe('b',{d:1}),recipe('c',{d:1}),recipe('d',{e:1}),
      recipe('e',{b:1}),recipe('e',{ore:1},{id:'alternate'})]);
    expect(stars.filter(s=>s.id==='d').map(s=>s.children[0].recipe?.id).sort()).toEqual(['alternate','e']);
    expect(stars.filter(s=>s.id==='ore')).toHaveLength(1);
  });

  it('does not share a retained catalyst with the same item consumed as a raw input', () => {
    const rows=[recipe('a',{b:1,c:1}),recipe('b',{ore:1},{catalysts:{mold:1}}),recipe('c',{mold:1})];
    const b={Game:{state:{}},RECIPES:rows,ITEMS:{}} as GtIdleLiveBridge;
    const plan={id:'p',name:'p',targets:[],recipeOverrides:{b:'b',c:'c'},stopItems:['mold'],checkedSteps:[],deductStock:true};
    const stars=starTree(b,'a',new Set(),{plan,rootRecipe:'a'});
    expect(stars.filter(s=>s.id==='mold').map(s=>s.boundary)).toEqual(['配方保留','清单到此为止']);
  });
});
