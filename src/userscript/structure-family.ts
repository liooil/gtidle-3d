import type { GtIdleLiveBridge } from './bridge';

export type Structure = NonNullable<GtIdleLiveBridge['STRUCTURES']>[number];
export const inactive = (s: Structure) => !!(s.blocked || s.retiredStructure || s.disabled);
export interface Family { key: string; title: string; axes: string[]; choices: string[] }

const machines: Record<string, string> = {
  Grinder: '大型蒸汽研磨机', Squasher: '大型蒸汽压缩机', Separator: '大型蒸汽离心机',
  Purifier: '大型蒸汽洗矿机', Presser: '大型蒸汽锻造锤', Blender: '大型蒸汽搅拌机',
  Fuser: '大型蒸汽合金炉', Pump: '蒸汽水泵',
};
const furnaces = new Map([
  ['electricBlastFurnace', ['LV','白铜']], ['mvBlastFurnace',['MV','白铜']],
  ['mvKanthalBlastFurnace',['MV','坎塔尔']], ['hvBlastFurnace',['HV','镍铬']],
  ['hvKanthalBlastFurnace',['HV','坎塔尔']],
]);

// Only group known, interchangeable roles. Never synthesize a recipe ID from selections.
export function familyOf(s: Structure): Family | undefined {
  const type = s.out ?? '';
  const boiler = /^rcBoiler(LP|HP)(Solid|Liquid)([0-9]+)$/.exec(type);
  if (boiler) return { key:'boiler', title:'RC 锅炉', axes:['压力','燃料','锅筒数量'],
    choices:[boiler[1] === 'HP' ? '高压' : '低压', boiler[2] === 'Liquid' ? '液体' : '固体', `${boiler[3]} 块`] };
  const steam = /^(steam|hpSteam)([A-Za-z]+)$/.exec(type);
  if (steam && Object.hasOwn(machines,steam[2])) return { key:`steam${steam[2]}`, title:machines[steam[2]],
    axes:['压力'], choices:[steam[1] === 'steam' ? '普通' : '高压'] };
  const furnace = furnaces.get(type);
  if (furnace) return {key:'industrialBlast', title:'工业高炉', axes:['能源仓','线圈'], choices:furnace};
  const farm = /^forestry_farm_(small|medium|large)$/.exec(type);
  if (farm) return {key:'farm', title:'多方块农场', axes:['规模'],
    choices:[farm[1] === 'small' ? '小型' : farm[1] === 'medium' ? '中型' : '大型']};
}

export function variantText(row: Structure): string {
  const f = familyOf(row);
  return [row.id, row.out, row.name, f?.title, ...(f?.choices ?? []), inactive(row) ? '停用 退役' : ''].join(' ');
}

export function groupStructures(rows: Structure[], matches: (row: Structure) => boolean) {
  const groups = new Map<string, { family?: Family; rows: Structure[]; hits: Structure[] }>();
  for (const row of rows) {
    const family = familyOf(row);
    const key = family?.key ?? `single:${row.id}`;
    let group = groups.get(key);
    if (!group) groups.set(key, group = {family, rows:[], hits:[]});
    group.rows.push(row);
    if (matches(row)) group.hits.push(row);
  }
  return [...groups.values()].filter(g => g.hits.length);
}

// Limit each following axis to the host's actual combinations (e.g. no LV Kanthal).
export function selectVariant(rows: Structure[], preferred: string[]) {
  let remaining = rows;
  const axes = familyOf(rows[0])!.axes.map((label,i) => {
    const values = [...new Set(remaining.map(row => familyOf(row)!.choices[i]))];
    const value = values.includes(preferred[i]) ? preferred[i] : values[0];
    remaining = remaining.filter(row => familyOf(row)!.choices[i] === value);
    return {label, values, value};
  });
  return {axes, row:remaining[0]};
}

export function mountOptions(host: HTMLElement, rows: Structure[], initial: Structure, changed: (row: Structure) => void) {
  const fields = familyOf(initial)!.axes.map(name => {
    const label = document.createElement('label');
    const field = document.createElement('select');
    label.append(name, field); host.append(label);
    return field;
  });
  const sync = (choices: string[]) => {
    const {axes,row} = selectVariant(rows, choices);
    axes.forEach(({values,value},i) => {
      fields[i].replaceChildren(...values.map(v => new Option(v,v)));
      fields[i].value = value;
    });
    return row;
  };
  sync(familyOf(initial)!.choices);
  for (const field of fields) field.onchange = () => changed(sync(fields.map(f => f.value)));
}
