import { describe, expect, it } from 'vitest';
import { modelFor, visibleBlocks, type Part } from '../src/core/multiblock';
import { specForGtIdle } from '../src/gtidle/catalog';

const plan = (type: string) => modelFor(specForGtIdle(type))!;
function count(type: string, part: Part) {
  return plan(type).blocks.filter(b => b.part === part).length;
}

describe('GTIdle structure presets', () => {
  it('keeps the original smeltery recipe separate from the decorative edges', () => {
    const b = plan('smeltery');
    expect([b.w,b.d,b.h]).toEqual([5,5,2]);
    expect(b.blocks).toHaveLength(21);
    const inside = (x: number, y: number) => x > 0 && x < 4 && y > 0 && y < 4;
    expect(b.blocks.filter(p=>p.z===0 && inside(p.x,p.y))).toHaveLength(9);
    expect(b.blocks.filter(p=>p.z===1 && !inside(p.x,p.y))).toHaveLength(12);
    expect(b.blocks.some(p=>p.x%4===0 && p.y%4===0)).toBe(false);
    expect([count('smeltery','d'),count('smeltery','u')]).toEqual([1,1]);
  });
  it('renders a full base and continuous rim without charging for trim', () => {
    const b = plan('smeltery');
    for (const rot of [0, 1]) {
      const base = visibleBlocks(b, rot, 'layer', 0);
      const rim = visibleBlocks(b, rot, 'layer', 1);
      expect(base).toHaveLength(25);
      expect(rim).toHaveLength(16);
      expect(rim.every(p => p.x === 0 || p.x === 4 || p.y === 0 || p.y === 4)).toBe(true);
      expect(rim.filter(p => p.y === 4 && p.top)).toHaveLength(5);
      expect(visibleBlocks(b, rot, 'explode')).toHaveLength(41);
    }
    expect(b.blocks).toHaveLength(21);
    expect(count('smeltery', 'c')).toBe(18);
  });
  it('places the cleanroom controller and eight filters over an empty room', () => {
    const {blocks} = plan('cleanroom');
    expect(blocks.filter(b=>b.z===3 && b.part==='V')).toHaveLength(8);
    expect(blocks).toContainEqual({x:2,y:2,z:3,part:'s'});
    expect(blocks.filter(b=>b.part==='D').map(b=>b.z).sort()).toEqual([1,2]);
    expect(blocks.some(b=>b.z>0 && b.z<3 && b.x>0 && b.x<4 && b.y>0 && b.y<4)).toBe(false);
    expect(count('cleanroom','c')).toBe(69);
  });
  it('uses both bottom energy hatches and only one top output for the five EBF presets', () => {
    for (const id of ['electricBlastFurnace','mvBlastFurnace','mvKanthalBlastFurnace','hvBlastFurnace','hvKanthalBlastFurnace']) {
      const {blocks} = plan(id);
      expect(blocks.filter(p=>p.part==='e').map(p=>p.z)).toEqual([0,0]);
      expect(blocks.filter(p=>p.part==='g').map(p=>p.z)).toEqual([3]);
      expect(count(id,'c')).toBe(9);
    }
  });
  it('separates freezer, implosion, cracking and distillation ports', () => {
    expect(count('vacuumFreezer','m')).toBe(0);
    expect(count('implosionCompressor','m')).toBe(1);
    expect(count('oilCracker','h')).toBe(16);
    expect(plan('oilCracker').blocks.filter(p=>p.part==='f').map(p=>p.x).sort()).toEqual([0,2]);
    const tower = plan('distillationTower').blocks;
    expect(tower.filter(p=>p.part==='g').map(p=>p.z)).toEqual([11,10,9,8,7,6,5,4,3,2,1]);
    expect(tower.filter(p=>p.x===1 && p.y===1).map(p=>p.z)).toEqual([11,0]);
  });
  it('retains steam internals and differentiates hatches from casings', () => {
    const expected: Record<string, Partial<Record<Part,number>>> = {
      Grinder:{c:22}, Squasher:{c:30}, Separator:{c:65,k:8,P:4,b:3,g:1},
      Purifier:{c:59,k:8,P:12,l:24,f:1}, Presser:{c:39,I:2,P:2},
      Blender:{c:100,k:2,P:2,I:8,f:1,g:1}, Fuser:{c:26,P:2,l:4}, Pump:{c:9,A:10,g:1},
    };
    for (const [suffix,parts] of Object.entries(expected)) for (const prefix of ['steam','hpSteam']) {
      const type = prefix + suffix;
      expect(count(type,'H'),type).toBe(1);
      for (const [part,n] of Object.entries(parts)) expect(count(type,part as Part),type+':'+part).toBe(n);
    }
  });
});
