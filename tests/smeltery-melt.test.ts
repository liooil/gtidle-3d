import { describe, expect, it, vi } from 'vitest';
import { Renderer, type RenderVisual } from '../src/render/renderer';
import { smelterySurface } from '../src/userscript/smeltery-melt';

describe('album smeltery surface', () => {
  const iron = 0xa2a2a2, copper = 0xef5d00, tin = 0xcecece, steel = 0x787878;

  it('shows only the top layer and follows order-only changes in place', () => {
    const casting = { molten: { copper: 100, tin: 50, iron: 25 }, order: ['copper', 'tin', 'iron'] };
    expect(smelterySurface(casting)).toBe(iron);
    casting.order.reverse();
    expect(smelterySurface(casting)).toBe(copper);
    casting.molten.copper = 0;
    expect(smelterySurface(casting)).toBe(tin);
  });

  it('ignores stale layers and never rewrites the live casting order', () => {
    const order = Object.freeze(['gone', 'copper', 'tin', 'iron']);
    const casting = { molten: { copper: 100, tin: 50, iron: 0 }, order: [...order] };
    expect(smelterySurface(casting)).toBe(tin);
    expect(casting.order).toEqual(order);
  });

  it('appends missing layers in molten key order after valid ordered layers', () => {
    const molten = { iron: 1, copper: 100, tin: 2 };
    expect(smelterySurface({ molten })).toBe(tin);
    const casting = { molten, order: ['tin', 'missing'] };
    expect(smelterySurface(casting)).toBe(copper);
    expect(casting.order).toEqual(['tin', 'missing']);
  });

  it('skips lava, unknown names, inherited names and invalid quantities', () => {
    const molten = { copper: 2, water: 1, lava: 500, fake: 1, toString: 2, tin: -1, iron: NaN, zinc: Infinity };
    expect(smelterySurface({ molten, order: ['copper', 'water', 'lava', 'fake'] })).toBe(0x2f44f4);
    expect(smelterySurface({ molten: { copper: 2, lava: 500 }, order: ['copper'] })).toBe(copper);
  });

  it('demonstrates only steel when no legal layer is available', () => {
    expect(smelterySurface()).toBe(steel);
    expect(smelterySurface({ order: [] })).toBe(steel);
    expect(smelterySurface({ molten: { copper: 0, iron: 0 } })).toBe(steel);
    expect(smelterySurface({ molten: { lava: 500 }, order: ['lava'] })).toBe(steel);
  });

  it('uses a second deployed furnace with its own order only if the selected one is empty', () => {
    const other = { id: 'd1', type: 'smeltery', deployed: true, dim: 'overworld',
      casting: { molten: { copper: 1, tin: 5 }, order: ['tin', 'copper'] } };
    const ignored = [{ ...other, deployed: false }, { ...other, type: 'tank' }];
    const selected = { molten: { iron: 0 }, order: ['copper', 'tin', 'iron'] };
    expect(smelterySurface(selected, ignored)).toBe(steel);
    expect(smelterySurface(selected, [...ignored, other])).toBe(copper);
    other.casting.order.reverse();
    expect(smelterySurface(selected, [other])).toBe(tin);
    selected.molten.iron = 1;
    expect(smelterySurface(selected, [other])).toBe(iron);
  });

  it('fills the entire opening with a single top-colour quad using only white', () => {
    const draw = Renderer.prototype['drawPortraitProcess'];
    const atlas = { uvOf: vi.fn(() => 'white') };
    const quad = vi.fn();
    const def = { tileKey: 'shape:smeltery', w: 5, d: 5, h: 2 } as RenderVisual;
    const color = smelterySurface({ molten: { copper: 1, tin: 5, lava: 500 }, order: ['tin', 'copper'] });
    draw.call({ atlas } as unknown as Renderer, { quad } as unknown as Parameters<typeof draw>[0], def, color);
    expect(atlas.uvOf.mock.calls).toEqual([['__white']]);
    expect(quad.mock.calls).toEqual([[
      [1, 1, 1.82], [4, 1, 1.82], [4, 4, 1.82], [1, 4, 1.82], 'white', [239 / 255, 93 / 255, 0], 1,
    ]]);
  });
});
