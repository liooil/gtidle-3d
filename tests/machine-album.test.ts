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

  it.each(screens)('forms a balanced, clustered harbour without shelf lines at %i × %i', (width, height) => {
    const layout = albumLayout(width, height, defs, 26);
    expect(albumLayout(width, height, defs, 26)).toEqual(layout);
    const { slots, sky, pixelsPerUnit: unit } = layout;
    const stage = height - sky;
    const centres = slots.map(s => ({
      x: (s.x + s.width / 2) / width,
      y: (s.y + s.height / 2 - sky) / stage,
      area: s.width * s.height,
    }));
    const total = centres.reduce((sum, p) => sum + p.area, 0);
    const centre = (axis: 'x' | 'y') => centres.reduce((sum, p) => sum + p[axis] * p.area, 0) / total;
    expect(Math.abs(centre('x') - .5)).toBeLessThan(.06);
    expect(Math.abs(centre('y') - .5)).toBeLessThan(.1);
    expect(total / (width * stage)).toBeGreaterThan(.47);
    const tank = centres[defs.findIndex(d => d.tileKey === 'rcTank_aluminium_9x7')];
    expect(Math.abs(tank.x - .5)).toBeLessThan(.15);
    expect(tank.y).toBeLessThan(.32);

    // Both scales of machine must occupy all four quadrants. The former
    // bottom grid left the upper quadrants entirely without small machines.
    for (const group of [centres.slice(0, 26), centres.slice(26)]) {
      const counts = [0, 0, 0, 0];
      for (const p of group) counts[Number(p.x > .5) + 2 * Number(p.y > .5)]++;
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(4);
    }
    // Test a band, not exact equality: nudging a long row by a few pixels
    // should not pass. The old layout put 16–32 machines on one baseline.
    const feet = slots.map(s => s.y + s.height);
    const longest = Math.max(...feet.map(y => feet.filter(b => Math.abs(y - b) < .45 * unit).length));
    expect(longest).toBeLessThanOrEqual(10);
    const small = slots.slice(26);
    for (const s of small) {
      const near = small.some(b => b !== s && Math.hypot(s.x - b.x, s.y - b.y) < 3 * unit);
      expect(near).toBe(true);
    }
  });

  it.each(screens)(
    'projects all 102 models and both shadows at one scale inside disjoint regions at %i × %i', (width, height) => {
      const entries = portrait([]);
      const { slots, sky, pixelsPerUnit } = albumLayout(width, height, defs, 26);
      expect(slots).toHaveLength(102);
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
      expect(span('largeChest') / span('chest')).toBeCloseTo(1.5, 4);
    });
});
