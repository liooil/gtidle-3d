import { describe, expect, it } from 'vitest';
import type { GtIdleRawDevice } from '../src/gtidle/importer';
import { albumLayout, albumStates } from '../src/userscript/album-stage';
import { machineRoster, ownedMachineIds } from '../src/userscript/machine-roster';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';

const turbine = (patch: Partial<GtIdleRawDevice> = {}): GtIdleRawDevice => ({
  id: 'd', type: 'turbine', dim: 'overworld', deployed: true, ...patch,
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

  it.each([[1500, 1000], [390, 844], [844, 390], [768, 1024], [2560, 1440]])(
    'keeps all 80 models in disjoint regions at %i × %i', (width, height) => {
      const { tiers, sky } = albumLayout(width, height);
      expect(tiers.flat()).toHaveLength(portrait([]).length);
      expect(tiers.flat()).toHaveLength(80);
      let y = sky;
      for (const row of tiers) {
        let x = 0;
        for (const s of row) {
          expect(s.y).toBe(y);
          expect(s.x).toBeGreaterThanOrEqual(x);
          expect(Math.min(s.width, s.height)).toBeGreaterThan(20);
          x = s.x + s.width;
        }
        expect(x).toBeLessThanOrEqual(width);
        y += row[0].height;
      }
      expect(y).toBe(height);
    });
});
