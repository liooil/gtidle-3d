import { boilerSizes, boilerShape } from './industrial';
import { patterns } from './structures';

/** StructureLib order: top to bottom, front row first. Local +Y faces the player. */
export const parts = { c: '机壳', s: '主控', h: '加热线圈', m: '消声仓', e: '能源仓',
  P: '管束', v: '观察窗', t: '转子', a: '锅筒', b: '燃烧室',
  k: '齿轮箱', I: '金属块', H: '蒸汽仓', A: '框架', V: '过滤器', D: '门体', d: '排液口', u: '焦黑储罐',
  w: '罐壁', j: '仪表玻璃', q: '阀门', F: '门框', N: '下界传送面', G: '花园传送面', l: '玻璃',
  i: '输入总线', o: '输出总线', f: '流体输入', g: '流体输出', r: '维护仓' } as const;
export type Part = keyof typeof parts;
export type Cut = 'full' | 'section' | 'layer' | 'explode';
export interface Inspection { id: string; mode: Cut; layer: number }
export interface Block { x: number; y: number; z: number; part: Part }
export interface Blueprint { w: number; d: number; h: number; blocks: Block[]; renderBlocks?: Block[]; layers: string[]; note: string; schematic?: boolean; openBasin?: boolean }

// Each of the four upper blocks contributes two edges of one continuous basin.
export const rimWidth = 0.17;
export function collectorRim(x: number, y: number): [number, number, number, number][] {
  const t = rimWidth;
  return [
    [0, y ? 1-t : 0, 1, y ? 1 : t],
    [x ? 1-t : 0, y ? 0 : t, x ? 1 : t, y ? 1-t : 1],
  ];
}

export function collectorSurface(level: number): number {
  return .04 + .88 * Math.max(0, Math.min(1, level));
}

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
    ['cgc', 'cmc', 'ccc'], ['hhh', 'h.h', 'hhh'], ['hhh', 'h.h', 'hhh'], ['iso', 'fce', 'rec'],
  ], ['消声仓与排气口', '上层线圈 ×8', '下层线圈 ×8', '主控与总线'], '16 块线圈 · 仓位为示意，不改变接线')],
  ['brick_blast_furnace', blueprint([
    ['ccc', 'c.c', 'ccc'], ['ccc', 'c.c', 'ccc'], ['csc', 'c.c', 'ccc'], ['ccc', 'ccc', 'ccc'],
  ], ['烟道开口', '上层炉膛', '主控与炉膛', '耐火砖底座'], '中空炉膛 · 顶部排烟')],
  ['coke_oven', blueprint([
    ['ccc', 'ccc', 'ccc'], ['csc', 'c.c', 'ccc'], ['ccc', 'ccc', 'ccc'],
  ], ['炉顶', '炉门与炭化室', '炉底'], '空心炭化室 · 结构示意')],
  ['power_reactor', blueprint([
    ['cgc', 'chc', 'ccc'], ['csc', 'vPv', 'crc'], ['ioc', 'fec', 'ccc'],
  ], ['加热线圈与输出', '中央管道与观察窗', '能源与物料总线'], '中央 PTFE 管道与相邻线圈；观察窗为 2 块机壳上的液位示意，不另耗玻璃')],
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

for (const [type, rows] of Object.entries(patterns)) {
  const approximate = /^(smeltery|cleanroom|forestry|collector|steamOven|autoFurnace)/.test(type);
  const captions = rows.map((floor, i) => floor.some(row => row.includes('s')) ? '主控层' : i === 0 ? '顶层' : i === rows.length - 1 ? '底座' : '中间层');
  const plan = blueprint(rows, captions, approximate ? '结构示意 · 非逐块施工图' : '按结构层形展示 · 仓位示意');
  plan.schematic = approximate;
  if (type === 'cleanroom') {
    plan.layers = ['地板', '门下半与能源、维护仓', '门上半', '顶置主控和 8 块过滤器'];
    plan.note = '内部 3×3×2 · 一扇门占两格，实际仅消耗一扇；仓位示意';
  }
  if (type === 'smeltery') {
    // Fill only the outer edges for rendering. The legend and bill of materials use blocks.
    plan.renderBlocks = plan.blocks.slice();
    for (const [i, floor] of rows.entries()) for (const [j, row] of floor.entries()) {
      for (let x = 0; x < plan.w; x++) {
        const edge = x === 0 || x === plan.w - 1 || j === 0 || j === plan.d - 1;
        if (edge && row[x] === '.') plan.renderBlocks.push({ x, y: plan.d - 1 - j, z: plan.h - 1 - i, part: 'c' });
      }
    }
    plan.layers = ['5×5 底座（内底 3×3）', '连续炉沿、主控、排液口和储罐'];
    plan.note = '中央 3×3 敞口；底座外圈和炉墙四角仅作装饰，不额外消耗材料';
  }
  if (type === 'collector') {
    plan.openBasin = true;
    plan.layers = ['集水器底座', '敞口槽沿'];
    plan.note = '顶部敞口 · 图鉴水位为示意，场景随储水量变化';
  }
  registry.set(`shape:${type}`, plan);
}

// Gauge panels replace only non-edge walls. Leave one bottom valve, then fill visible faces first.
function tankPlan(w: number, h: number, gauges: number): Blueprint {
  const blocks: Block[] = [], panels: Block[] = [];
  for (let z=0; z<h; z++) for (let y=w-1; y>=0; y--) for (let x=0; x<w; x++) {
    const edges = Number(!x || x===w-1) + Number(!y || y===w-1) + Number(!z || z===h-1);
    if (!edges) continue;
    const valve = !z && x===Math.floor(w/2) && y===x;
    const p: Block = { x,y,z,part:valve ? 'q' : 'w' };
    blocks.push(p);
    if (edges === 1 && !valve) panels.push(p);
  }
  const priority = (b: Block) => (b.y===w-1 ? 0 : b.x===w-1 ? 1 : b.z===h-1 ? 2 : 3)*100 + Math.abs((b.y===w-1 ? b.x : b.y)-Math.floor(w/2))*10 + b.z;
  panels.sort((a,b)=>priority(a)-priority(b));
  const count = Math.min(panels.length, Math.max(0, Math.trunc(gauges)));
  for (let i=0; i<count; i++) panels[i].part='j';
  return { w,d:w,h,blocks,layers:Array.from({length:h},(_,i)=>i===0?'底部阀门':i===h-1?'罐顶':'罐壁'), note:`罐壁 ${blocks.length-count-1} · 仪表玻璃 ${count} · 底阀 1（位置示意）` };
}

function gatePlan(garden: boolean): Blueprint {
  const blocks: Block[] = [];
  for(let z=0;z<5;z++) for(let x=0;x<4;x++) blocks.push({x,y:0,z,part:!x||x===3||!z||z===4?'F':garden?'G':'N'});
  return {w:4,d:1,h:5,blocks,layers:['门槛','传送面','传送面','传送面','门楣'],note:'门框与连续传送面 · 等比示意',schematic:true};
}
registry.set('portal', gatePlan(false));
registry.set('gardenPortal', gatePlan(true));

export function modelFor(spec: {tileKey: string; modelKey?: string; w: number; d: number; h: number; gauges?: number}) {
  const { w,d,h } = spec;
  let key = spec.modelKey ?? spec.tileKey;
  if (key.startsWith('rcTank_')) {
    const count = spec.gauges ?? 0;
    key = `tank:${w}:${h}:${count}`;
    if (!registry.has(key)) registry.set(key, tankPlan(w,h,count));
  } else if (key === 'schematic') {
    key = `fallback:${w}:${d}:${h}`;
    if (!registry.has(key)) {
      const rows = Array.from({length:h}, () => Array.from({length:d}, () => 'c'.repeat(w)));
      rows[h-1][0] = 's' + 'c'.repeat(w-1);
      registry.set(key, {...blueprint(rows, rows.map(()=> '示意层'), '通用示意模型 · 不代表实际配方'), schematic:true});
    }
  }
  const b = registry.get(key);
  return b && b.w === w && b.d === d && b.h === h ? b : undefined;
}

export const layerPitch = 1.95;
// Bake exposed faces once per blueprint / view rather than rechecking neighbors each frame.
export interface VisibleBlock extends Block { top: boolean; right: boolean; front: boolean }
const cache = new WeakMap<Blueprint, Map<string, VisibleBlock[]>>();
export function visibleBlocks(b: Blueprint, rot: number, mode: Cut = 'full', layer = 0): VisibleBlock[] {
  const facing = rot === 1 && b.w === b.d ? 1 : 0;
  const key = `${mode}:${mode === 'layer' ? layer : 0}:${facing}`;
  let views = cache.get(b);
  if (!views) cache.set(b, views = new Map());
  const known = views.get(key);
  if (known) return known;
  const blocks = (b.renderBlocks ?? b.blocks).filter(p => mode !== 'layer' || p.z === layer).map(p => facing
    ? { ...p, x: p.y, y: b.w - 1 - p.x } : p).filter(p =>
    mode !== 'section' || b.d === 1 || p.z === 0 || (p.x < b.w - 1 && p.y < b.d - 1));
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
