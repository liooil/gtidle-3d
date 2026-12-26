import { describe, expect, it } from 'vitest';
import { specForGtIdle } from '../src/gtidle/catalog';
import type { GtIdleRawDevice } from '../src/gtidle/importer';
import { transformPoint } from '../src/render/math';
import { portraitFootprint, portraitProjection } from '../src/render/renderer';
import { albumLayout, albumStates } from '../src/userscript/album-stage';
import { machineRoster, ownedMachineIds } from '../src/userscript/machine-roster';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';

const turbine = (patch: Partial<GtIdleRawDevice> = {}): GtIdleRawDevice => ({
  id: 'd', type: 'turbine', dim: 'overworld', deployed: true, ...patch,
});

describe('album contact shadows', () => {
  it.each([
    [1, 1, 1, 0, 36, 40], [3, 3, 4, 0, 135, 178], [4, 1, 5, 0, 120, 200],
    [1, 4, 5, 0, 120, 200], [9, 9, 7, 0, 200, 198], [3, 3, 5, 1.2, 104, 184],
  ])('centres both layers on the %i × %i × %i base with %f steam clearance', (w, d, h, rise, width, height) => {
    const def = { w, d, h };
    const vp = portraitProjection(def, width, height, rise);
    const project = (v: [number, number, number]) => transformPoint(vp, v);
    const centre = project([w / 2, d / 2, 0]);
    const front = project([w, d, 0]);
    const right = project([w, 0, 0]);
    let lastY = front[1];
    for (const layer of ['contact', 'outer'] as const) {
      const corners = portraitFootprint(def, layer).map(project);
      const [back, east, near, west] = corners;
      for (const [x, y] of corners) {
        expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(1);
      }
      expect((east[0] + west[0]) / 2).toBeCloseTo(centre[0], 5);
      expect((near[1] + back[1]) / 2).toBeCloseTo(centre[1], 5);
      // Equal padding in world X and Y preserves the front corner's X
      // and the side corners' Y, even for a long, thin portal.
      expect(near[0]).toBeCloseTo(front[0], 5);
      expect(east[1]).toBeCloseTo(right[1], 5);
      expect(east[0]).toBeGreaterThan(right[0]);
      expect(near[1]).toBeGreaterThan(lastY);
      lastY = near[1];
    }
  });

  it('scales the shadow down with a taller model inside the same viewport', () => {
    const def = { w: 3, d: 3 };
    const right = portraitFootprint(def, 'outer')[1];
    const extent = (h: number) => transformPoint(portraitProjection({ ...def, h }, 160, 160, 0), right)[0];
    expect(extent(8)).toBeLessThan(extent(3));
  });
});

function portrait(devices: GtIdleRawDevice[], inventory = {}) {
  const bridge = {
    ITEMS: { turbine: { device: true }, mvSteamTurbine: { device: true }, rcBoilerLPSolid12: { device: true } },
    Game: { state: { devices, containers: [], inventory } },
  } as unknown as GtIdleLiveBridge;
  return albumStates(machineRoster(bridge), ownedMachineIds(bridge), devices, []);
}

describe('live machine portraits', () => {
  it('separates missing, stored and undeployed machines from running machines', () => {
    const family = (devices: GtIdleRawDevice[], inventory = {}) =>
      portrait(devices, inventory).find(row => row.id === 'largeSteamTurbine');
    expect(family([])).toMatchObject({ lit: false, running: false });
    expect(family([], { turbine: 1 })).toMatchObject({ lit: true, running: false });
    expect(family([turbine({ deployed: false, status: '发电中' })])).toMatchObject({ lit: true, running: false });
  });

  it('uses a running variant across dimensions and re-reads pause and retained jobs', () => {
    const active = turbine({ id: 'other', dim: 'moon', type: 'mvSteamTurbine', active: { recipe: 'r' } });
    const rows = () => portrait([turbine({ status: '待机' }), active]);
    expect(rows().filter(r => r.running).map(r => r.id)).toEqual(['largeSteamTurbine']);
    expect(rows().find(r => r.running)?.instance).toBe(active);
    active.paused = true;
    expect(rows().some(r => r.running)).toBe(false);
    active.paused = false;
    active.status = '输出已满';
    expect(rows().some(r => r.running)).toBe(false);
    active.status = '缺电';
    expect(rows().some(r => r.running)).toBe(false);
  });

  it('maps a working boiler to its portrait and stops steam when blocked', () => {
    const boiler = turbine({ type: 'rcBoilerLPSolid12', status: '产汽中' });
    const state = () => portrait([boiler]).find(r => r.id === 'rcBoilerLPSolid36');
    expect(state()).toMatchObject({ lit: true, running: true, emittingSteam: true });
    boiler.status = '蒸汽缓存已满';
    expect(state()).toMatchObject({ lit: true, running: false, emittingSteam: false });
  });

  const screens = [
    [1500, 1000], [1764, 920], [2455, 1280], [2560, 1440], [1920, 1080],
    [844, 390], [768, 1024], [390, 844], [720, 1558], [1558, 720],
  ];
  const defs = portrait([]).map(({ id }) => {
    const spec = specForGtIdle(id);
    return { ...spec, tileKey: spec.modelKey ?? spec.tileKey };
  });

  it.each(screens)('balances centred decks and aligns grid columns at %i × %i', (width, height) => {
    const layout = albumLayout(width, height, defs, 26);
    expect(albumLayout(width, height, defs, 26)).toEqual(layout);
    const { slots, tiers, sky, pixelsPerUnit } = layout;
    const available = width - 2 * Math.ceil(width * .03);
    const multiFill: number[] = [];
    const grid: number[][] = [];
    const gridHeights = new Set<number>();
    let top = sky, seen = 0;
    for (const tier of tiers) {
      expect(tier.y).toBe(top);
      top += tier.height;
      const row = slots.filter(s => s.y >= tier.y && s.y < top).sort((a, b) => a.x - b.x);
      seen += row.length;
      const ends = row.map(s => s.y + s.height);
      expect(new Set(ends).size).toBe(1);
      expect(ends[0]).toBeLessThan(top);
      const fill = row.reduce((n, s) => n + s.width, 0) / available;
      expect(fill).toBeGreaterThanOrEqual(.70);
      const left = row[0].x, last = row[row.length - 1];
      const right = width - last.x - last.width;
      expect(Math.min(left, right)).toBeGreaterThanOrEqual(.02 * width);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
      const gaps = row.slice(1).map((s, i) => s.x - row[i].x - row[i].width);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(.045 * width);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
      const multi = slots.indexOf(row[0]) < 26;
      expect(row.every(s => (slots.indexOf(s) < 26) === multi)).toBe(true);
      if (multi) {
        expect(grid).toHaveLength(0);
        expect(row.length).toBeGreaterThanOrEqual(4);
        expect(tier.height - Math.max(...row.map(s => s.height))).toBeLessThan(pixelsPerUnit + 3);
        multiFill.push(fill);
      } else {
        gridHeights.add(tier.height);
        grid.push(row.map(s => s.x));
      }
    }
    expect(top).toBe(height);
    expect(seen).toBe(90);
    expect(Math.max(...multiFill) - Math.min(...multiFill)).toBeLessThan(.10);
    expect(gridHeights.size).toBe(1);
    const counts = grid.map(row => row.length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    for (const row of grid) expect(row).toEqual(grid.find(other => row.length === other.length));
    if (width === 2455) {
      expect(multiFill).toHaveLength(2);
      expect(counts).toEqual([32, 32]);
    }
  });

  it.each(screens)(
    'projects all 90 models and both shadows at one scale inside disjoint regions at %i × %i', (width, height) => {
      const entries = portrait([]);
      const { slots, sky, pixelsPerUnit } = albumLayout(width, height, defs, 26);
      expect(slots).toHaveLength(90);
      expect(slots[25].y + slots[25].height).toBeLessThan(slots[26].y);
      expect(pixelsPerUnit).toBeGreaterThan(0);
      const spans = slots.map((slot, i) => {
        const { x, y, width: w, height: h, rise } = slot;
        const def = defs[i];
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(sky);
        expect(x + w).toBeLessThanOrEqual(width);
        expect(y + h).toBeLessThanOrEqual(height);
        expect(slots.slice(0, i).some(s => s.x < x + w && s.x + s.width > x &&
          s.y < y + h && s.y + s.height > y)).toBe(false);
        const vp = portraitProjection(def, w, h, rise, pixelsPerUnit);
        const point = (v: [number, number, number]) => transformPoint(vp, v);
        const span = (point([def.w, 0, 0])[0] - point([0, def.d, 0])[0]) * w / 2;
        expect(span).toBeCloseTo((def.w + def.d) * Math.SQRT1_2 * pixelsPerUnit, 3);
        const tall = (point([0, 0, 0])[1] - point([0, 0, def.h])[1]) * h / 2;
        expect(tall).toBeCloseTo(def.h * Math.sqrt(.75) * pixelsPerUnit, 3);
        expect(point([0, 0, def.h + rise])[1]).toBeGreaterThan(-1);
        for (const layer of ['contact', 'outer'] as const) {
          for (const [u, v] of portraitFootprint(def, layer).map(point)) {
            expect(Math.max(Math.abs(u), Math.abs(v))).toBeLessThan(1);
          }
        }
        return span;
      });
      const span = (id: string) => spans[entries.findIndex(e => e.id === id)];
      expect(span('rcTank_aluminium_9x7') / span('bench')).toBeCloseTo(9, 4);
      expect(span('mvKanthalBlastFurnace') / span('bench')).toBeCloseTo(3, 4);
      expect(span('wirelessChargerUHV')).toBeCloseTo(span('bench'), 4);
    });
});
