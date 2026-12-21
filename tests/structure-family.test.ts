import { describe, expect, it } from 'vitest';
import { groupStructures, selectVariant } from '../src/userscript/structure-family';

const rows = (...types: string[]) => types.map(out => ({ id: `build_${out}`, out }));

describe('construction families', () => {
  it('keeps all steam machines and their high-pressure versions individually selectable', () => {
    const devices = ['Grinder','Squasher','Separator','Purifier','Presser','Blender','Fuser','Pump']
      .flatMap(type => rows(`steam${type}`, `hpSteam${type}`));
    const groups = groupStructures(devices, () => true);
    expect(groups).toHaveLength(16);
    expect(groups.every(group => !group.family && group.rows.length === 1)).toBe(true);
  });

  it('retains boiler, blast furnace and farm choices without merging brick furnaces', () => {
    const groups = groupStructures(rows('rcBoilerLPLiquid8', 'rcBoilerHPSolid18',
      'electricBlastFurnace', 'hvKanthalBlastFurnace', 'forestry_farm_small', 'forestry_farm_large', 'brickBlast'), () => true);
    expect(groups.map(g => g.family?.key)).toEqual(['boiler','industrialBlast','farm',undefined]);
    expect(selectVariant(groups[0].rows, ['高压','固体','18 块']).row.out).toBe('rcBoilerHPSolid18');
    expect(selectVariant(groups[1].rows, ['LV','坎塔尔']).row.out).toBe('electricBlastFurnace');
  });
});
