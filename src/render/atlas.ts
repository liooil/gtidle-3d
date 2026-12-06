import { ITEMS } from '../data/items';

export const TILE = 16;
export const COLS = 16;

type RGB = [number, number, number];

const MATERIAL: Record<string, RGB> = {
  iron: [206, 208, 212],
  copper: [214, 124, 58],
  tin: [206, 220, 232],
  bronze: [206, 148, 76],
  steel: [156, 170, 188],
  red_alloy: [190, 62, 58],
  redstone: [196, 32, 32],
  rubber: [58, 56, 54],
  coal: [44, 44, 48],
  clay: [156, 142, 148],
  sand: [220, 202, 146],
  stone: [126, 126, 132],
  glass: [176, 214, 224],
  flint: [92, 92, 96],
  wood: [150, 110, 66],
};

const SPECIAL: Record<string, RGB> = {
  cobblestone: [108, 108, 114],
  gravel: [126, 122, 118],
  sand: [222, 204, 148],
  clay: [158, 144, 150],
  flint: [86, 88, 94],
  stone: [132, 132, 138],
  glass: [176, 214, 224],
  brick: [166, 84, 62],
  brick_block: [156, 78, 58],
  water: [58, 116, 190],
  steam: [206, 214, 222],
  resin: [196, 140, 54],
  platform_tile: [78, 82, 92],
  hub: [70, 160, 210],
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const rgb = (c: RGB, k = 1): string => `rgb(${clamp(c[0] * k)},${clamp(c[1] * k)},${clamp(c[2] * k)})`;
const rgba = (c: RGB, a: number): string => `rgba(${clamp(c[0])},${clamp(c[1])},${clamp(c[2])},${a})`;

function materialOf(id: string): RGB {
  if (SPECIAL[id]) return SPECIAL[id];
  for (const key of Object.keys(MATERIAL)) {
    if (id.includes(key)) return MATERIAL[key];
  }
  if (id.startsWith('lv_')) return [140, 178, 210];
  if (id.startsWith('steam_')) return [170, 158, 140];
  return [150, 150, 156];
}

type Ctx = CanvasRenderingContext2D;

function px(ctx: Ctx, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}
function rect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function paintRock(ctx: Ctx, c: RGB, r: () => number): void {
  rect(ctx, 0, 0, 16, 16, rgb(c, 1));
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(r() * 16), y = Math.floor(r() * 16);
    px(ctx, x, y, rgb(c, 0.82 + r() * 0.4));
  }
  for (let i = 0; i < 8; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), rgb(c, 0.62));
}

function paintOre(ctx: Ctx, c: RGB, r: () => number): void {
  paintRock(ctx, [104, 104, 110], r);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(r() * 12), y = 1 + Math.floor(r() * 12);
    rect(ctx, x, y, 2, 2, rgb(c, 1.05));
    px(ctx, x, y, rgb(c, 1.3));
    px(ctx, x + 1, y + 1, rgb(c, 0.7));
  }
}

function paintDust(ctx: Ctx, c: RGB, r: () => number): void {
  for (let i = 0; i < 22; i++) {
    const x = 2 + Math.floor(r() * 12), y = 4 + Math.floor(r() * 10);
    const h = 2 + Math.floor(r() * 3);
    rect(ctx, x, y, 1, h, rgb(c, 0.7 + r() * 0.5));
  }
  for (let i = 0; i < 10; i++) px(ctx, Math.floor(r() * 16), 8 + Math.floor(r() * 8), rgb(c, 1.15));
}

function paintIngot(ctx: Ctx, c: RGB): void {
  rect(ctx, 2, 6, 12, 6, rgb(c, 0.55));
  rect(ctx, 2, 5, 12, 5, rgb(c, 1));
  rect(ctx, 3, 5, 10, 1, rgb(c, 1.28));
  rect(ctx, 2, 9, 12, 1, rgb(c, 0.72));
  px(ctx, 2, 5, rgb(c, 0.7));
  px(ctx, 13, 5, rgb(c, 0.7));
  rect(ctx, 4, 7, 5, 1, rgb(c, 1.15));
}

function paintPlate(ctx: Ctx, c: RGB): void {
  rect(ctx, 2, 3, 12, 10, rgb(c, 0.6));
  rect(ctx, 2, 2, 12, 10, rgb(c, 1));
  rect(ctx, 3, 3, 10, 1, rgb(c, 1.25));
  rect(ctx, 3, 10, 10, 1, rgb(c, 0.78));
  px(ctx, 3, 3, rgb(c, 1.4));
  px(ctx, 12, 3, rgb(c, 0.85));
}

function paintWire(ctx: Ctx, c: RGB): void {
  for (let i = 0; i < 11; i++) {
    const x = 2 + i, y = 10 - i;
    px(ctx, x, y, rgb(c, 1.1));
    px(ctx, x, y + 1, rgb(c, 0.72));
  }
  rect(ctx, 2, 2, 3, 3, rgb(c, 0.9));
  rect(ctx, 11, 11, 3, 3, rgb(c, 0.9));
}

function paintComponent(ctx: Ctx, c: RGB, r: () => number): void {
  rect(ctx, 1, 4, 14, 8, rgb(c, 0.42));
  rect(ctx, 2, 5, 12, 6, rgb(c, 0.95));
  rect(ctx, 2, 5, 12, 1, rgb(c, 1.2));
  for (let i = 0; i < 4; i++) rect(ctx, 3 + i * 3, 7, 2, 2, rgb([40, 40, 44], 1));
  for (let i = 0; i < 3; i++) px(ctx, 3 + Math.floor(r() * 10), 11, rgb(c, 0.7));
  rect(ctx, 1, 4, 2, 1, rgb(c, 0.8));
  rect(ctx, 13, 4, 2, 1, rgb(c, 0.8));
}

function paintCasing(ctx: Ctx, c: RGB): void {
  rect(ctx, 1, 1, 14, 14, rgb(c, 0.5));
  rect(ctx, 2, 2, 12, 12, rgb(c, 0.95));
  rect(ctx, 2, 2, 12, 1, rgb(c, 1.25));
  rect(ctx, 2, 13, 12, 1, rgb(c, 0.7));
  rect(ctx, 4, 4, 8, 8, rgb(c, 0.78));
  rect(ctx, 5, 5, 6, 6, rgb(c, 0.62));
  for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) px(ctx, x, y, rgb(c, 0.55));
}

function paintCable(ctx: Ctx, c: RGB): void {
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const x = Math.round(1 + t * 13);
    const y = Math.round(13 - t * 12);
    px(ctx, x, y, rgb(c, 1.15));
    px(ctx, x, y + 1, rgb(c, 0.6));
  }
}

function paintTool(ctx: Ctx, c: RGB, kind: 'hammer' | 'wrench' | 'mortar' | 'file'): void {
  rect(ctx, 6, 6, 2, 9, rgb([150, 110, 66], 1));
  rect(ctx, 6, 6, 1, 9, rgb([170, 130, 86], 1));
  if (kind === 'hammer') {
    rect(ctx, 3, 2, 10, 5, rgb(c, 1));
    rect(ctx, 3, 2, 10, 1, rgb(c, 1.3));
    rect(ctx, 3, 6, 10, 1, rgb(c, 0.7));
  } else if (kind === 'wrench') {
    rect(ctx, 4, 2, 8, 3, rgb(c, 1));
    rect(ctx, 3, 2, 2, 5, rgb(c, 1));
    rect(ctx, 11, 2, 2, 5, rgb(c, 1));
  } else if (kind === 'file') {
    rect(ctx, 5, 2, 5, 8, rgb(c, 1));
    for (let i = 0; i < 4; i++) px(ctx, 6 + i, 4, rgb(c, 0.6));
  } else {
    rect(ctx, 3, 3, 10, 7, rgb(c, 0.9));
    rect(ctx, 4, 4, 8, 5, rgb(c, 0.45));
  }
}

function paintFluid(ctx: Ctx, c: RGB, r: () => number): void {
  for (let i = 0; i < 24; i++) {
    const x = Math.floor(r() * 14), y = Math.floor(r() * 14);
    px(ctx, x, y, rgba(c, 0.55 + r() * 0.45));
  }
  rect(ctx, 0, 12, 16, 4, rgba(c, 0.8));
}

function machineAccent(id: string): RGB {
  if (id.startsWith('lv_')) return [86, 190, 230];
  if (id === 'steam_turbine') return [120, 200, 230];
  if (id === 'steam_boiler') return [230, 160, 70];
  if (id === 'brick_blast_furnace') return [220, 96, 60];
  if (id === 'miner' || id === 'lv_miner') return [230, 190, 70];
  if (id === 'battery_buffer') return [120, 220, 120];
  return [190, 150, 90];
}

function paintMachine(ctx: Ctx, id: string, r: () => number): void {
  const c = materialOf(id);
  const accent = machineAccent(id);
  rect(ctx, 0, 2, 16, 14, rgb(c, 0.45));
  rect(ctx, 1, 2, 14, 13, rgb(c, 0.95));
  rect(ctx, 1, 2, 14, 1, rgb(c, 1.3));
  rect(ctx, 2, 4, 12, 7, rgb(c, 0.55));
  // 状态灯条
  rect(ctx, 3, 5, 10, 2, rgb(accent, 0.55));
  for (let i = 0; i < 5; i++) {
    if (r() > 0.35) px(ctx, 3 + i * 2, 5, rgb(accent, 1.2));
  }
  // 底部格栅
  for (let i = 0; i < 4; i++) rect(ctx, 3 + i * 3, 12, 2, 2, rgb(c, 0.6));
  rect(ctx, 1, 14, 14, 1, rgb(c, 0.4));
}

function paintSpecial(ctx: Ctx, id: string, r: () => number): void {
  if (id === 'platform_tile') {
    rect(ctx, 0, 0, 16, 16, '#242a33');
    for (let i = 0; i < 26; i++) {
      px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? '#2c3340' : '#1d222a');
    }
    rect(ctx, 0, 0, 16, 1, '#39414f');
    rect(ctx, 0, 0, 1, 16, '#333b48');
    rect(ctx, 15, 0, 1, 16, '#191d24');
    rect(ctx, 0, 15, 16, 1, '#161a20');
    px(ctx, 2, 2, '#454e5e');
    px(ctx, 13, 2, '#3a4250');
    px(ctx, 2, 13, '#2b323d');
    return;
  }
  if (id === 'hub') {
    rect(ctx, 1, 1, 14, 14, '#26333f');
    rect(ctx, 2, 2, 12, 12, '#375a72');
    rect(ctx, 3, 3, 10, 10, '#4b7f9e');
    rect(ctx, 5, 5, 6, 6, '#7fd4ff');
    rect(ctx, 6, 6, 4, 4, '#d6f6ff');
    return;
  }
  if (id === '__white') { rect(ctx, 0, 0, 16, 16, '#ffffff'); return; }
  rect(ctx, 0, 0, 16, 16, '#7f7f7f');
}

/** 生成整张图集 */
export class Atlas {
  readonly canvas: HTMLCanvasElement;
  readonly size: number;
  private uv = new Map<string, [number, number, number, number]>();
  private slot = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = TILE * COLS;
    this.canvas.height = TILE * COLS;
    const ctx = this.canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    this.size = TILE * COLS;

    const place = (key: string, paint: (c: Ctx) => void): void => {
      if (this.slot >= COLS * COLS) return;
      const col = this.slot % COLS;
      const row = Math.floor(this.slot / COLS);
      ctx.save();
      ctx.translate(col * TILE, row * TILE);
      ctx.clearRect(0, 0, TILE, TILE);
      paint(ctx);
      ctx.restore();
      this.register(key, col, row);
      this.slot++;
    };

    place('__white', c => rect(c, 0, 0, 16, 16, '#ffffff'));
    place('platform_tile', c => paintSpecial(c, 'platform_tile', rng(hash('platform_tile'))));
    place('hub', c => paintSpecial(c, 'hub', rng(hash('hub'))));
    for (const item of ITEMS) {
      if (this.uv.has(item.id)) continue; // 已单独绘制（platform_tile 等）
      place(item.id, c => paintItemTex(c, item.id, item.kind));
    }
    place('side_steam', c => paintSide(c, [176, 150, 108], false));
    place('side_lv', c => paintSide(c, [136, 160, 186], false));
    place('side_brick', c => paintSide(c, [150, 92, 70], true));
    place('side_hub', c => paintSide(c, [70, 150, 196], false));
    const pipeColor: Record<string, RGB> = {
      pipe_item: [206, 158, 70],
      pipe_fluid: [176, 200, 214],
      pipe_power: [224, 182, 78],
    };
    for (const [key, col] of Object.entries(pipeColor)) {
      place(key, c => paintPlate(c, col));
    }
  }

  private register(key: string, col: number, row: number): void {
    const S = this.size;
    const inset = 0.5;
    this.uv.set(key, [
      (col * TILE + inset) / S,
      (row * TILE + inset) / S,
      ((col + 1) * TILE - inset) / S,
      ((row + 1) * TILE - inset) / S,
    ]);
  }

  uvOf(key: string): [number, number, number, number] {
    return this.uv.get(key) ?? this.uv.get('__white') ?? [0, 0, 0.0625, 0.0625];
  }
}

/** 机器侧壁：金属板 + 铆钉 + 通风口（brick=true 时画成耐火砖砌法） */
function paintSide(ctx: Ctx, c: RGB, brick: boolean): void {
  rect(ctx, 0, 0, 16, 16, rgb(c, 0.5));
  rect(ctx, 0, 0, 16, 16, rgb(c, 0.72));
  if (brick) {
    const r = rng(991);
    for (let y = 0; y < 16; y += 4) {
      const off = (y / 4) % 2 === 0 ? 0 : 4;
      for (let x = -4; x < 16; x += 8) {
        const bx = x + off;
        rect(ctx, bx, y, 8, 1, rgb(c, 0.45));
        rect(ctx, bx, y + 3, 8, 1, rgb(c, 0.4));
        rect(ctx, bx, y, 1, 4, rgb(c, 0.45));
      }
      for (let i = 0; i < 4; i++) px(ctx, Math.floor(r() * 16), y + Math.floor(r() * 3), rgb(c, r() > 0.5 ? 0.95 : 0.55));
    }
    return;
  }
  rect(ctx, 0, 0, 16, 1, rgb(c, 1.15));
  rect(ctx, 0, 15, 16, 1, rgb(c, 0.55));
  rect(ctx, 0, 0, 1, 16, rgb(c, 0.9));
  rect(ctx, 15, 0, 1, 16, rgb(c, 0.6));
  rect(ctx, 2, 6, 12, 4, rgb(c, 0.58));
  for (let i = 0; i < 6; i++) rect(ctx, 3 + i * 2, 7, 1, 2, rgb(c, 0.4));
  rect(ctx, 2, 2, 12, 2, rgb(c, 0.86));
  rect(ctx, 2, 12, 12, 2, rgb(c, 0.64));
  for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14]]) px(ctx, x, y, rgb(c, 1.25));
}

function paintItemTex(ctx: Ctx, id: string, kind: string): void {
  const r = rng(hash(id));
  const c = materialOf(id);
  switch (kind) {
    case 'raw':
      if (id.endsWith('_ore')) paintOre(ctx, c, r);
      else if (id === 'water' || id === 'steam') paintFluid(ctx, c, r);
      else paintRock(ctx, c, r);
      break;
    case 'fluid': paintFluid(ctx, c, r); break;
    case 'dust': paintDust(ctx, c, r); break;
    case 'ingot': paintIngot(ctx, c); break;
    case 'plate': paintPlate(ctx, c); break;
    case 'wire':
      if (id === 'rubber_sheet') paintPlate(ctx, c);
      else paintWire(ctx, c);
      break;
    case 'component': paintComponent(ctx, c, r); break;
    case 'casing': paintCasing(ctx, c); break;
    case 'cable': paintCable(ctx, c); break;
    case 'tool': paintTool(ctx, c, id as 'hammer' | 'wrench' | 'mortar' | 'file'); break;
    case 'machine': paintMachine(ctx, id, r); break;
    default: paintRock(ctx, c, r); break;
  }
}