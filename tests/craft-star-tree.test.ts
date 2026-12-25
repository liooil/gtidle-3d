import { describe, expect, it } from 'vitest';
import type { GtIdleLiveBridge, GtIdleRecipe } from '../src/gtidle/bridge';
import { STAR_LIMIT, starFavorites, starTree, starlight } from '../src/craft/star-tree';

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
    expect(stars[0].children.map(s => s.color)).toEqual(starlight);
    expect(stars.slice(4).map(s => [s.id, s.count, s.color, s.depth])).toEqual([
      ['e', 8, starlight[0], 2], ['e', 15, starlight[1], 2],
    ]);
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
      ['d', true, true], ['d', true, true],
    ]);
    marks.savedItems.clear();
    expect(stars.slice(-2).map(s => starFavorites(s, marks))).toEqual([
      { item: false, recipe: true }, { item: false, recipe: true },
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
    expect(tree(rows).map(s => s.stop)).toEqual([undefined, undefined, 'cycle']);
    expect(tree([...rows, recipe('b', { ore: 2 }, { id: 'other' })])[2].id).toBe('ore');
    expect(tree([recipe('a', { a: 1 })])).toHaveLength(2);
  });

  it('bounds width, depth and total nodes and preserves a visible reason at each cut', () => {
    const chain = Array.from({ length: 10 }, (_, i) => recipe(String(i), { [i + 1]: 1 }));
    const line = tree(chain, '0');
    expect(line.at(-1)).toMatchObject({ depth: 6, stop: 'limit' });
    const wide = tree([recipe('a', Object.fromEntries(Array.from({ length: 90 }, (_, i) => [i, 1])))]);
    expect(wide[0].stop).toBe('limit');
    const rows = chain.flatMap((_, i) => ['x','y','z'].map(prefix =>
      recipe(prefix + i, { ['x'+(i+1)]: 1, ['y'+(i+1)]: 2, ['z'+(i+1)]: 3 })));
    const stars = tree(rows, 'x0');
    expect(stars).toHaveLength(STAR_LIMIT);
    expect(stars.every(s => s.children.length === 3 || s.stop === 'limit')).toBe(true);
    expect(stars.every(s => s.size > 0 && s.radius + s.size / 2 < 550)).toBe(true);
    expect(new Set(stars.map(s => s.x + '/' + s.y)).size).toBe(STAR_LIMIT);
  });
});
