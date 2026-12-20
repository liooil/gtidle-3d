import { boilerSizes, boilerShape } from './industrial';

/** StructureLib order: top to bottom, front row first. Local +Y faces the player. */
export const parts = { c: '机壳', s: '主控', h: '加热线圈', m: '消声仓', e: '能源仓',
  P: '管束', v: '观察窗', t: '转子', a: '锅筒', b: '燃烧室',
  i: '输入总线', o: '输出总线', f: '流体输入', g: '流体输出', r: '维护仓' } as const;
export type Part = keyof typeof parts;
export type Cut = 'full' | 'section' | 'layer' | 'explode';
export interface Inspection { id: string; mode: Cut; layer: number }
export interface Block { x: number; y: number; z: number; part: Part }
export interface Blueprint { w: number; d: number; h: number; blocks: Block[]; layers: string[]; note: string }

export function blueprint(rows: string[][], captions: string[], note: string): Blueprint {
  const h = rows.length, d = rows[0]?.length, w = rows[0]?.[0]?.length;
  if (!w || !d || captions.length !== h) throw Error('无效的蓝图尺寸');
  const blocks: Block[] = [];
  rows.forEach((floor, i) => {
    if (floor.length !== d) throw Error('蓝图层深度不一致');
    floor.forEach((row, j) => {
      if (row.length !== w) throw Error('蓝图行宽不一致');
      [...row].forEach((part, x) => {
        if (part === '.') return;
        if (!(part in parts)) throw Error('未知蓝图部件：' + part);
        blocks.push({ x, y: d - 1 - j, z: h - 1 - i, part: part as Part });
      });
    });
  });
  if (blocks.filter(b => b.part === 's').length !== 1) throw Error('需要一个主控');
  return { w, d, h, blocks, layers: captions.slice().reverse(), note };
}

// GT5U MTEElectricBlastFurnace and MTEBrickedBlastFurnace. Flexible hatches
// are one illustrative assignment, not game state. Air and lava slots stay open.
const registry = new Map<string, Blueprint>([
  ['gt_ebf', blueprint([
    ['cgc', 'cmc', 'ccc'], ['hhh', 'h.h', 'hhh'], ['hhh', 'h.h', 'hhh'], ['iso', 'fce', 'rgc'],
  ], ['消声仓与排气口', '上层线圈 ×8', '下层线圈 ×8', '主控与总线'], '16 块线圈 · 仓位为示意，不改变接线')],
  ['brick_blast_furnace', blueprint([
    ['ccc', 'c.c', 'ccc'], ['ccc', 'c.c', 'ccc'], ['csc', 'c.c', 'ccc'], ['ccc', 'ccc', 'ccc'],
  ], ['烟道开口', '上层炉膛', '主控与炉膛', '耐火砖底座'], '中空炉膛 · 顶部排烟')],
  ['coke_oven', blueprint([
    ['ccc', 'ccc', 'ccc'], ['csc', 'c.c', 'ccc'], ['ccc', 'ccc', 'ccc'],
  ], ['炉顶', '炉门与炭化室', '炉底'], '空心炭化室 · 结构示意')],
  ['power_reactor', blueprint([
    ['cgc', 'chc', 'ccc'], ['csc', 'vPv', 'crc'], ['ioc', 'fec', 'ccc'],
  ], ['加热线圈与输出', '中央管道与观察窗', '能源与物料总线'], '观察窗显示代表流体槽液位 · 仓位示意')],
  ['power_turbine', blueprint([
    ['ccc', 'cmc', 'ccc'], ['ctc', 'ctv', 'ctc'], ['fsg', 'cec', 'crc'],
  ], ['排汽口', '转子与轴承', '主控与蒸汽仓'], '大型蒸汽涡轮 · 示意结构')],
]);

for (const size of boilerSizes) {
  const { width: w, height } = boilerShape(size);
  const floors = Array.from({ length: height }, (_, z) => Array.from({ length: w }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const center = Math.floor(w / 2);
      if (z === 0) return y === 0 && x === center ? 's' : 'b';
      if (z === height - 1 && x === center && y === center) return 'm';
      return x === center && y === center ? 'P' : 'a';
    }).join('')));
  const names = floors.map((_, z) => z === 0 ? '燃烧室' : z === height - 1 ? '蒸汽出口' : '锅筒与管束');
  registry.set(`power_boiler_${size}`, blueprint(floors.reverse(), names.reverse(), `${size} 块锅筒 · RC 锅炉示意`));
}

export function modelFor(spec: {tileKey: string; modelKey?: string; w: number; d: number; h: number}) {
  const b = registry.get(spec.modelKey ?? spec.tileKey);
  return b && b.w === spec.w && b.d === spec.d && b.h === spec.h ? b : undefined;
}

export const layerPitch = 1.95;
// Bake exposed faces once per blueprint / view rather than rechecking neighbors each frame.
export interface VisibleBlock extends Block { top: boolean; right: boolean; front: boolean }
const cache = new WeakMap<Blueprint, Map<string, VisibleBlock[]>>();
export function visibleBlocks(b: Blueprint, rot: number, mode: Cut = 'full', layer = 0): VisibleBlock[] {
  const facing = rot === 1 ? 1 : 0; // same two visible faces as the original multiblock controls
  const key = `${mode}:${mode === 'layer' ? layer : 0}:${facing}`;
  let views = cache.get(b);
  if (!views) cache.set(b, views = new Map());
  const known = views.get(key);
  if (known) return known;
  const blocks = b.blocks.filter(p => mode !== 'layer' || p.z === layer).map(p => facing
    ? { ...p, x: p.y, y: b.w - 1 - p.x } : p).filter(p =>
    mode !== 'section' || p.z === 0 || (p.x < b.w - 1 && p.y < b.d - 1));
  const cells = new Set(blocks.map(p => `${p.x},${p.y},${p.z}`));
  const result: VisibleBlock[] = [];
  for (const {x,y,z,part} of blocks) {
    const top = mode === 'explode' || !cells.has(`${x},${y},${z+1}`);
    const right = !cells.has(`${x+1},${y},${z}`);
    const front = !cells.has(`${x},${y+1},${z}`);
    if (top || right || front) result.push({ x, y, z: mode === 'explode' ? z * layerPitch : z, part, top, right, front });
  }
  views.set(key, result);
  return result;
}
