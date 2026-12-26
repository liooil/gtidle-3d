import { describe, expect, it, vi } from 'vitest';
import { Renderer, type RenderVisual } from '../src/render/renderer';
import { smelteryBands } from '../src/userscript/smeltery-melt';

describe('album smeltery melt', () => {
  it('uses only positive casting ingredients and weights them by square root', () => {
    const melt = smelteryBands({ copper: 100, tin: 25, iron: 4, lava: 300, stone: 0, silver: -1,
      water: NaN, zinc: Infinity, unknown: 77 });
    expect(melt).toEqual([
      { color: 0xef5d00, share: 10 / 17 },
      { color: 0xcecece, share: 5 / 17 },
      { color: 0xa2a2a2, share: 2 / 17 },
    ]);
    expect(smelteryBands({ copper: 1, lava: 50 })).toEqual([{ color: 0xef5d00, share: 1 }]);
  });

  it('limits the surface to four dominant fluids, including nonmetals', () => {
    const melt = smelteryBands({ copper: 1, glass: 2, water: 5, obsidian: 4, zinc: 3 });
    expect(melt.map(m => m.color)).toEqual([0x2f44f4, 0xa4544a, 0xebe1e1, 0xeaeaea]);
    expect(melt.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1);
  });

  it('demonstrates four distinct sampled metals only for an empty or invalid melt', () => {
    const demo = smelteryBands();
    expect(demo.map(m => m.color)).toEqual([0xcecece, 0x455bad, 0x78bbe1, 0xcfcf18]);
    expect(new Set(demo.map(m => m.color)).size).toBe(4);
    expect(smelteryBands({ copper: 0, iron: 0 })).toEqual(demo);
    expect(smelteryBands({ lava: 999 })).toEqual(demo);
  });

  it('prefers a real deployed melt over a sample and follows changes in place', () => {
    const first = { id: 'd1', type: 'smeltery', deployed: true, dim: 'overworld', casting: { molten: { tin: 1 } } };
    const others = [{ ...first, deployed: false }, { ...first, type: 'tank' }];
    expect(smelteryBands({}, others)).toEqual(smelteryBands());
    expect(smelteryBands({}, [...others, first])).toEqual(smelteryBands({ tin: 1 }));
    expect(smelteryBands({ iron: 5 }, [first])).toEqual(smelteryBands({ iron: 5 }));
    first.casting.molten.tin = 0;
    expect(smelteryBands({}, [first])).toEqual(smelteryBands());
  });

  it('renders the cavity with only the white tint tile, without a lava material', () => {
    const draw = Renderer.prototype['drawPortraitProcess'];
    const atlas = { uvOf: vi.fn() };
    const quad = vi.fn();
    const def = { tileKey: 'shape:smeltery', w: 5, d: 5, h: 2 } as RenderVisual;
    draw.call({ atlas } as unknown as Renderer, { quad } as unknown as Parameters<typeof draw>[0],
      def, smelteryBands({ iron: 1 }));
    expect(atlas.uvOf.mock.calls).toEqual([['__white']]);
    expect(quad).toHaveBeenCalled();
    for (const [a, b, c, d] of quad.mock.calls) {
      expect([a[0], b[0], c[0], d[0]]).toEqual([1, 4, 4, 1]);
      expect(a[1]).toBeGreaterThanOrEqual(1);
      expect(d[1]).toBeLessThanOrEqual(4);
    }
  });
});
