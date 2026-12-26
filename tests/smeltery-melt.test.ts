import { describe, expect, it, vi } from 'vitest';
import { Renderer, type RenderVisual } from '../src/render/renderer';
import { smelterySurface, smelteryTopColor } from '../src/userscript/smeltery-melt';
import { GtIdle3DWidget } from '../src/userscript/widget';
import { layerPitch } from '../src/core/multiblock';
import { createNode } from '../src/core/types';

describe('live factory smeltery surface', () => {
  it('never supplies a demonstration colour for an empty or invalid furnace', () => {
    expect(smelteryTopColor(undefined)).toBeUndefined();
    expect(smelteryTopColor({ molten: { iron: 0, lava: 999, unknown: 5 } })).toBeUndefined();
    expect(smelteryTopColor({ molten: { cobalt: 1, water: 2, lava: 50 }, order: ['water'] })).toBe(0x455bad);
  });

  it('refreshes each node by id, including order-only changes and draining', () => {
    const first = { id: 'a', type: 'smeltery', deployed: true, paused: true, dim: 'overworld',
      casting: { molten: { copper: 100, tin: 50, iron: 25, lava: 500 }, order: ['copper', 'tin', 'iron'] } };
    const second = { ...first, id: 'b', casting: { molten: { cobalt: 20 } } };
    const meta = (id: string) => ({ id, gtType: 'smeltery', entityKind: 'device', dim: 'overworld',
      spec: { modelKey: 'shape:smeltery', w: 5, d: 5, h: 2 }, items: {}, fluids: {} });
    const nodes = [createNode('a', 'smeltery', 0, 0), createNode('b', 'smeltery', 6, 0)];
    nodes[0].status = 'off';
    const widget = Object.assign(Object.create(GtIdle3DWidget.prototype), {
      scene: { state: { nodes }, meta: new Map(nodes.map(n => [n.id, meta(n.id)])) },
      bridge: { Game: { state: { devices: [second, first], containers: [] } } },
      nodeMeters: new Map(), currentDim: 'overworld',
    }) as GtIdle3DWidget;
    const surfaces = () => {
      widget['refreshNodeMeters']();
      return nodes.map(n => widget['resolveVisual'](n)?.smelteryColor);
    };
    expect(surfaces()).toEqual([0xa2a2a2, 0x455bad]);
    first.casting.order.reverse();
    expect(surfaces()).toEqual([0xef5d00, 0x455bad]);
    first.casting.molten.copper = 0;
    expect(surfaces()).toEqual([0xcecece, 0x455bad]);
    first.casting.molten.tin = first.casting.molten.iron = 0;
    expect(surfaces()).toEqual([undefined, 0x455bad]);
    second.deployed = false;
    expect(surfaces()).toEqual([undefined, undefined]);
  });

  it('places a single quad at world coordinates and respects preview, assembly and inspection', () => {
    const draw = Renderer.prototype['drawMachine'];
    const quad = vi.fn();
    const mesh = { quad } as unknown as Parameters<typeof draw>[0];
    const mock = { atlas: { uvOf: vi.fn(() => 'white') }, drawBlueprint: vi.fn(), assembly: null } as unknown as Renderer;
    const def: RenderVisual = { tileKey: 'shape:smeltery', w: 5, d: 5, h: 2, tier: 1, smelteryColor: 0xef5d00 };
    const model = { key: def.tileKey, plan: {}, active: false } as Parameters<typeof draw>[4];
    const node = createNode('a', 'smeltery', -7, 13);
    node.status = 'off';
    const paint = (mode: 'scene' | 'portrait' = 'scene') => draw.call(mock, mesh, def, node, [1, 1, 1], model, mode);
    paint('portrait');
    mock.assembly = { id: 'a', layers: 1 };
    paint();
    mock.assembly = null;
    def.inspection = { id: 'a', mode: 'layer', layer: 0 };
    paint();
    expect(quad).not.toHaveBeenCalled();
    def.inspection = undefined;
    paint();
    expect(quad.mock.calls).toEqual([[
      [-6, 14, 1.82], [-3, 14, 1.82], [-3, 17, 1.82], [-6, 17, 1.82], 'white', [239 / 255, 93 / 255, 0], 1,
    ]]);
    def.inspection = { id: 'a', mode: 'explode', layer: 0 };
    paint();
    expect(quad.mock.calls[1][0][2]).toBeCloseTo(layerPitch + .82);
    def.smelteryColor = undefined;
    paint();
    expect(quad).toHaveBeenCalledTimes(2);
  });
});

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
