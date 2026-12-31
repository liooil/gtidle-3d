import { expect, it } from 'vitest';
import { field, refit } from '../src/craft/star-field';
import type { Star } from '../src/craft/star-tree';

function dag(rows: number[][]) {
  const stars: Star[] = [];
  for (const row of rows) {
    const parents = row.map((i) => stars[i]);
    const index = stars.length;
    const s: Star = {
      id: index === 4 ? 'node2' : 'node' + index,
      parents,
      parent: parents[0],
      index,
      children: [],
      depth: parents.length ? parents[0].depth + 1 : 0,
      count: 1,
      alternatives: 0,
      x: 0,
      y: 0,
      angle: 0,
      radius: 0,
      size: 0,
      weight: 1,
    };
    stars.push(s);
    for (const p of parents) p.children.push(s);
  }
  return stars;
}

it('1.14.0 islands retain directed links, detached nodes and distinct instances of one item', () => {
  const stars = dag([[], [0], [0], [1, 2], [3], [], [5], []]);
  const f = field(
    stars,
    stars.map(() => ''),
    390,
    844,
    false,
  );
  expect(f.edges.map((e) => [e.a, e.b])).toEqual([
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 3],
    [3, 4],
    [5, 6],
  ]);
  expect(f.groups.map((g) => g.slice().sort())).toEqual([[0, 1, 2, 3, 4], [5, 6], [7]]);
  expect(f.pos.every((p) => Number.isFinite(p.x + p.y))).toBe(true);
  expect(stars[3].parent).toBe(stars[1]);
  expect(stars[3].parents[1]).toBe(stars[2]);
});

it('cache matches topology, mode, ink width and safe inset, with reproducible cold positions', () => {
  const rows = Array.from({ length: 38 }, (_, i) => (i ? [Math.floor((i - 1) / 3)] : []));
  const stars = dag(rows);
  const run = (inset = 0, s = stars, mode = false, text = '123') =>
    field(
      s,
      s.map(() => text),
      360,
      800,
      false,
      inset,
      mode,
    );
  const original = run();
  expect(run(0, dag(rows), false, '999')).toBe(original);
  expect(run(0, stars, true)).not.toBe(original);
  expect(run(0, stars, false, '1/2')).not.toBe(original);
  const changed = dag(rows);
  changed[30].parents.push(changed[1]);
  expect(run(0, changed)).not.toBe(original);
  for (let i = 1; i <= 7; i++) {
    const scene = run(5 * i);
    expect(scene.groups).toEqual(original.groups);
    for (const p of scene.pos) {
      expect(p.box!.x + p.box!.w).toBeLessThan(180);
      expect(scene.cy + p.box!.y + p.font).toBeLessThan(800 - 5 * i - 127);
    }
  }
  const fresh = run();
  expect(fresh).not.toBe(original);
  expect(fresh).toEqual(original);
  const blank = stars.map(() => '');
  const unlabelled = run(0, stars, false, '');
  const snapshot = JSON.stringify(unlabelled);
  const paths: string[] = [];
  refit(
    unlabelled,
    stars.map(() => '12345678'),
    (_, d) => paths.push(d),
  );
  expect(paths).toHaveLength(unlabelled.edges.length);
  expect(paths.some((d, i) => unlabelled.edges[i].d !== d)).toBe(true);
  refit(unlabelled, blank, (e, d) => expect(d).toBe(unlabelled.edges.find((t) => t === e)?.d));
  expect(JSON.stringify(unlabelled)).toBe(snapshot);
});
