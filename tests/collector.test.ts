import { describe, it, expect } from 'vitest';
import { collectorRim, collectorSurface, modelFor, rimWidth } from '../src/core/multiblock';
import { specForGtIdle } from '../src/gtidle/catalog';

describe('RC water collector', () => {
  it('keeps the eight blocks without opening the steam oven', () => {
    const collector = modelFor(specForGtIdle('collector'))!;
    expect(collector.openBasin).toBe(true);
    expect(collector.blocks).toHaveLength(8);
    expect(modelFor(specForGtIdle('steamOven'))?.openBasin).toBeFalsy();
  });
  it('leaves one unobstructed opening between the four upper blocks', () => {
    let area = 0;
    for (const x of [0, 1]) for (const y of [0, 1]) {
      for (const [a,b,c,d] of collectorRim(x,y)) {
        expect(x+c <= rimWidth || x+a >= 2-rimWidth || y+d <= rimWidth || y+b >= 2-rimWidth).toBe(true);
        area += (c-a)*(d-b);
      }
    }
    expect(area).toBeCloseTo(4 - (2 - 2 * rimWidth) ** 2);
  });
  it('keeps the surface below the rim for all levels', () => {
    expect(collectorSurface(-1)).toBe(collectorSurface(0));
    expect(collectorSurface(0)).toBeLessThan(collectorSurface(.5));
    expect(collectorSurface(.5)).toBeLessThan(collectorSurface(1));
    expect(collectorSurface(2)).toBeLessThan(1);
  });
});
