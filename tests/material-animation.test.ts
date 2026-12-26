import { describe, expect, it } from 'vitest';
import { textureFrame } from '../src/render/atlas';
import { ATLAS_UV } from '../src/userscript/atlas-uv';
import { albumPlayback, workStroke } from '../src/userscript/album-stage';

const { uv, animations } = ATLAS_UV;
const sample = (name: string, ticks: number[]) => ticks.map(t => textureFrame(animations[name], t / 20));

describe('GT5U and Minecraft material clocks', () => {
  it('keeps every frame in a separate tile from the factory update slot', () => {
    expect(ATLAS_UV.usedSlots).toBeLessThan(ATLAS_UV.cols ** 2);
    for (const [key, strip] of Object.entries(animations)) {
      expect(strip.ticks).toBeGreaterThan(0);
      const slots = new Set([uv[key].join()]);
      for (let f = 0; f < strip.count; f++) slots.add(uv[key + ':' + f].join());
      expect(slots.size).toBe(strip.count + 1);
      for (const f of strip.frames ?? []) expect(f).toBeLessThan(strip.count);
    }
  });
  it.each(['lv', 'mv'])('plays the full %s laser engraving strip in eight ticks', tier => {
    expect(sample('m:gt_laser_engraver_' + tier + ':front:active', [0,1,2,3,4,5,6,7,8]))
      .toEqual([0,1,2,3,4,5,6,7,0]);
  });
  it('distinguishes the 1, 2, 3 and 4 tick clocks and the single-frame furnace', () => {
    for (const side of ['front', 'top', 'side']) {
      expect(sample('m:gt_mixer_lv:' + side + ':active', [0,1,2,3,4])).toEqual([0,1,2,3,0]);
    }
    expect(sample('m:gt_diesel_lv:top:active', [0,1,2,7,8])).toEqual([0,0,1,3,0]);
    expect(sample('m:gt_rock_breaker_lv:front:active', [0,2,3,11,12])).toEqual([0,0,1,3,0]);
    expect(sample('m:lv_miner:top:active', [0,3,4,15,16])).toEqual([0,0,1,3,0]);
    expect(uv['m:stone_furnace:front:active']).toBeDefined();
    expect(animations['m:stone_furnace:front:active']).toBeUndefined();
  });
  it('respects explicit MC fire offsets and the reversing lava sequence', () => {
    expect(sample('mc:fire_layer_0', [0,15,16,31,32])).toEqual([16,31,0,15,16]);
    expect(sample('mc:lava_still', [0,36,38,40,74,76])).toEqual([0,18,19,18,1,0]);
  });
});

describe('album work demonstrations', () => {
  it('requires collection, independent of deployment or live job status', () => {
    for (const [id, tile] of [['lvLaserEngraver', 'gt_laser_engraver_lv'], ['collector', 'shape:collector'],
      ['rcBoilerLPSolid36', 'power_boiler_36'], ['lvMiner', 'lv_miner']]) {
      expect(albumPlayback(id, tile, false)).toBe('idle');
      expect(albumPlayback(id, tile, true)).toBe('loop');
    }
  });
  it('retains the two real states for a press and keeps storage or tools static', () => {
    expect(albumPlayback('lvFormingPress', 'gt_forming_press_lv', true)).toBe('cycle');
    expect(albumPlayback('lvFormingPress', 'gt_forming_press_lv', false)).toBe('idle');
    expect([0, 500, 870].map(t => workStroke('lvFormingPress', t))).toEqual([true, false, true]);
    expect(albumPlayback('chest', 'chest', true)).toBe('idle');
    expect(albumPlayback('bench', 'mc_bench', true)).toBe('idle');
    expect(albumPlayback('bronzeDrum', 'steam_furnace', true)).toBe('idle');
    expect(albumPlayback('lvScanner', 'gt_scanner_lv', true)).toBe('active');
  });
});
