import { describe, it, expect } from 'vitest';
import { blueprint, modelFor, visibleBlocks } from '../src/core/multiblock';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';

describe('multiblock models', () => {
  const ebf = modelFor(GTIDLE_SPECS.mvKanthalBlastFurnace)!;
  it('has two hollow rings, a centered muffler and a bottom controller', () => {
    expect(ebf.blocks).toHaveLength(34);
    expect(ebf.blocks.filter(p => p.part === 'h')).toHaveLength(16);
    expect(ebf.blocks.filter(p => p.x === 1 && p.y === 1).map(p => p.z)).toEqual([3, 0]);
    expect(ebf.blocks).toContainEqual({ x: 1, y: 1, z: 3, part: 'm' });
    expect(ebf.blocks).toContainEqual({ x: 1, y: 2, z: 0, part: 's' });
  });
  it('preserves the coke chamber and brick chimney', () => {
    const coke = modelFor(GTIDLE_SPECS.cokeOven)!;
    expect(coke.blocks).toHaveLength(26);
    expect(coke.blocks.some(b => b.x === 1 && b.y === 1 && b.z === 1)).toBe(false);
    const brick = modelFor(GTIDLE_SPECS.brickBlast)!;
    expect(brick.blocks.filter(b => b.x === 1 && b.y === 1).map(b => b.z)).toEqual([0]);
  });
  it('isolates views and culls interior faces without changing the blueprint', () => {
    const full = visibleBlocks(ebf, 0);
    expect(full.filter(b => b.top && b.z === 3)).toHaveLength(9);
    expect(full.find(b => b.z === 0 && b.x === 1 && b.y === 1)?.top).toBe(true);
    expect(visibleBlocks(ebf, 1).find(b => b.part === 's')?.x).toBe(2);
    expect(visibleBlocks(ebf, 0, 'layer', 2)).toHaveLength(8);
    expect(visibleBlocks(ebf, 0, 'section').length).toBeLessThan(full.length);
    expect(visibleBlocks(ebf, 0, 'explode')).toHaveLength(34);
    expect(visibleBlocks(ebf, 0)).toBe(full);
  });
  it('rejects malformed rows and ignores unsupported sizes', () => {
    expect(() => blueprint([['s.', 'c']], ['test'], '')).toThrow();
    expect(modelFor({ ...GTIDLE_SPECS.cokeOven, h: 4 })).toBeUndefined();
    expect(modelFor({ tileKey: 'unknown', w: 1, d: 1, h: 1 })).toBeUndefined();
  });
});
