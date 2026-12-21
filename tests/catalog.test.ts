import { describe, it, expect } from 'vitest';
import { modelFor, visibleBlocks } from '../src/core/multiblock';
import { GTIDLE_SPECS, registerStructures, specForGtIdle } from '../src/gtidle/catalog';

describe('structure catalog', () => {
  it('resolves every registered multiblock and preserves inspected layers', () => {
    for (const [id, spec] of Object.entries(GTIDLE_SPECS)) {
      if (!spec.multiblock) continue;
      const plan = modelFor(spec)!;
      expect(plan, id).toBeDefined();
      expect(plan.layers, id).toHaveLength(spec.h);
      for (const p of visibleBlocks(plan, 1, 'explode')) {
        expect(p.x, id).toBeLessThan(spec.w);
        expect(p.y, id).toBeLessThan(spec.d);
      }
    }
  });
  it('reserves the bottom valve and all frame edges for every tank', () => {
    const tanks = Object.keys(GTIDLE_SPECS).filter(k => k.startsWith('rcTank_'));
    expect(tanks).toHaveLength(80);
    for (const key of tanks) {
      const spec = specForGtIdle(key);
      const {w,h} = spec;
      const max = 2*(w-2)**2 + 4*(w-2)*(h-2) - 1;
      const full = modelFor({...spec, gauges:max})!;
      expect(full.blocks.length).toBe(w*w*h-(w-2)**2*(h-2));
      expect(full.blocks.filter(p=>p.part==='j')).toHaveLength(max);
      expect(full.blocks.filter(p=>p.part==='q')).toEqual([{x:Math.floor(w/2),y:Math.floor(w/2),z:0,part:'q'}]);
      expect(modelFor(spec)!.blocks.some(p=>p.part==='j')).toBe(false);
    }
  });
  it('separates frame and field for both gates', () => {
    for (const type of ['portal','gardenPortal']) {
      const plan = modelFor(specForGtIdle(type))!;
      expect(plan.blocks.filter(b=>b.part==='F')).toHaveLength(14);
      expect(plan.blocks.filter(b=>b.part===(type==='portal'?'N':'G'))).toHaveLength(6);
    }
  });
  it('marks future structures as schematic without replacing dedicated models', () => {
    const before = modelFor(specForGtIdle('cokeOven'));
    registerStructures([{out:'cokeOven'}, {out:'futureTower'}]);
    expect(modelFor(specForGtIdle('futureTower'))?.schematic).toBe(true);
    expect(modelFor(specForGtIdle('cokeOven'))).toBe(before);
    delete GTIDLE_SPECS.futureTower;
  });
});
