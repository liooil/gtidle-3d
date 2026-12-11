import { ITEMS } from '../data/items';
import { gtIcon } from '../data/icons';

export const TILE = 16;
export const COLS = 32;

type RGB = [number, number, number];

interface MachineEntry {
  casing: string;
  front: string | null;
  frontActive: string | null;
  top: string | null;
  topActive: string | null;
}

interface MultiblockEntry {
  all: string | null;
  body?: string | null;
  coil?: string | null;
  active?: string | null;
  overlay?: string | null;
}

export interface GtManifest {
  casings: Record<string, { side: string | null; top: string | null }>;
  machines: Record<string, MachineEntry>;
  multiblocks: Record<string, MultiblockEntry>;
  pipes: Record<string, string | null>;
  shapes: Record<string, string>;
  items: Record<string, string | null>;
  vanilla?: Record<string, string | null>;
}

// ── 程序化兜底贴图（没有 GT 素材的物品/地板） ──────────────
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

type Ctx = CanvasRenderingContext2D;
function px(ctx: Ctx, x: number, y: number, color: string): void { ctx.fillStyle = color; ctx.fillRect(x, y, 1, 1); }
function rect(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }

/**
 * 绘制 GT 16×16 贴图（若为竖向多帧动画条如 16×64，只裁切第一帧 w×w，避免压扁）。
 */
function drawTileFrame(ctx: Ctx, img: HTMLImageElement, frame = 0): void {
  const sw = img.naturalWidth || TILE;
  const sh = img.naturalHeight || TILE;
  if (sh > sw && sw > 0) {
    const frames = Math.max(1, Math.floor(sh / sw));
    const sy = (frame % frames) * sw;
    ctx.drawImage(img, 0, sy, sw, sw, 0, 0, TILE, TILE);
  } else {
    ctx.drawImage(img, 0, 0, TILE, TILE);
  }
}

function paintPlatform(ctx: Ctx): void {
  const r = rng(hash('platform_tile'));
  rect(ctx, 0, 0, 16, 16, '#242a33');
  for (let i = 0; i < 26; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? '#2c3340' : '#1d222a');
  rect(ctx, 0, 0, 16, 1, '#39414f');
  rect(ctx, 0, 0, 1, 16, '#333b48');
  rect(ctx, 15, 0, 1, 16, '#191d24');
  rect(ctx, 0, 15, 16, 1, '#161a20');
  px(ctx, 2, 2, '#454e5e');
  px(ctx, 13, 2, '#3a4250');
}

function paintStoneFurnace(ctx: Ctx, active: boolean): void {
  rect(ctx, 0, 0, 16, 16, '#6b6b70');
  const r = rng(4242);
  for (let i = 0; i < 24; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? '#7a7a80' : '#5c5c62');
  rect(ctx, 3, 5, 10, 8, '#2a2a2e');
  rect(ctx, 4, 6, 8, 6, '#181a1c');
  if (active) {
    rect(ctx, 4, 8, 8, 4, '#c84e18');
    rect(ctx, 5, 9, 6, 3, '#f09428');
    rect(ctx, 6, 10, 4, 2, '#ffe066');
  } else {
    rect(ctx, 4, 9, 8, 3, '#3c2c24');
  }
  rect(ctx, 2, 2, 12, 1, '#8a8a90');
  rect(ctx, 2, 13, 12, 1, '#4e4e54');
}

function paintStoneFurnaceSide(ctx: Ctx): void {
  rect(ctx, 0, 0, 16, 16, '#6b6b70');
  const r = rng(4243);
  for (let i = 0; i < 36; i++) px(ctx, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? '#7a7a80' : '#58585e');
  rect(ctx, 0, 0, 16, 1, '#8a8a90');
  rect(ctx, 0, 15, 16, 1, '#4e4e54');
  rect(ctx, 1, 7, 14, 1, '#505056');
}

function paintComponent(ctx: Ctx, c: RGB, r: () => number): void {
  rect(ctx, 1, 4, 14, 8, rgb(c, 0.42));
  rect(ctx, 2, 5, 12, 6, rgb(c, 0.95));
  rect(ctx, 2, 5, 12, 1, rgb(c, 1.2));
  for (let i = 0; i < 4; i++) rect(ctx, 3 + i * 3, 7, 2, 2, '#28282c');
  for (let i = 0; i < 3; i++) px(ctx, 3 + Math.floor(r() * 10), 11, rgb(c, 0.7));
}

function paintTool(ctx: Ctx, kind: string): void {
  const steel: RGB = [196, 200, 208];
  rect(ctx, 6, 6, 2, 9, '#966e42');
  rect(ctx, 6, 6, 1, 9, '#aa8252');
  if (kind === 'hammer' || kind === 'bronze_prospector' || kind === 'steel_prospector') {
    const head: RGB = kind === 'bronze_prospector' ? [204, 128, 60] : kind === 'steel_prospector' ? [146, 162, 180] : steel;
    rect(ctx, 3, 2, 10, 5, rgb(head, 1));
    rect(ctx, 3, 2, 10, 1, rgb(head, 1.3));
    rect(ctx, 3, 6, 10, 1, rgb(head, 0.7));
    if (kind !== 'hammer') {
      // 勘探锤尖头
      rect(ctx, 13, 3, 2, 2, rgb(head, 1.15));
      if (kind === 'steel_prospector') rect(ctx, 7, 3, 2, 2, '#d83838');
    }
  } else if (kind === 'wrench') {
    rect(ctx, 4, 2, 8, 3, rgb(steel, 1));
    rect(ctx, 3, 2, 2, 5, rgb(steel, 1));
    rect(ctx, 11, 2, 2, 5, rgb(steel, 1));
  } else if (kind === 'file') {
    rect(ctx, 5, 2, 5, 8, rgb(steel, 1));
    for (let i = 0; i < 4; i++) px(ctx, 6 + i, 4, rgb(steel, 0.6));
  } else {
    rect(ctx, 3, 3, 10, 7, rgb([150, 140, 128], 0.9));
    rect(ctx, 4, 4, 8, 5, rgb([110, 100, 92], 1));
  }
}

export class Atlas {
  readonly canvas: HTMLCanvasElement;
  size: number;
  tileSize = TILE;
  cols = COLS;
  readonly ctx: Ctx;
  manifest: GtManifest | null = null;
  private uv = new Map<string, [number, number, number, number]>();
  private slot = 0;
  private images = new Map<string, HTMLImageElement>();
  private tmp = document.createElement('canvas');

  private constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = TILE * COLS;
    this.canvas.height = TILE * COLS;
    const ctx = this.canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
    this.size = TILE * COLS;
    this.tmp.width = TILE;
    this.tmp.height = TILE;
  }

  /** 创建空白动态图集（供油猴脚本在运行时直接载入 GTIdle 宿主同源贴图，零内联图片） */
  static createDynamic(tileSize = 32, cols = 32): Atlas {
    const atlas = new Atlas();
    atlas.tileSize = tileSize;
    atlas.cols = cols;
    atlas.size = tileSize * cols;
    atlas.canvas.width = atlas.size;
    atlas.canvas.height = atlas.size;
    atlas.ctx.imageSmoothingEnabled = false;
    return atlas;
  }

  /** 向动态图集写入一个瓦片（自动计算防渗色 UV） */
  putTile(key: string, draw: (ctx: Ctx, tileSize: number) => void): [number, number, number, number] {
    const existing = this.uv.get(key);
    if (existing) return existing;
    if (this.slot >= this.cols * this.cols) {
      return this.uv.get('__white') ?? [0, 0, 0.03, 0.03];
    }
    const T = this.tileSize;
    const col = this.slot % this.cols;
    const row = Math.floor(this.slot / this.cols);
    this.ctx.save();
    this.ctx.translate(col * T, row * T);
    this.ctx.clearRect(0, 0, T, T);
    this.ctx.imageSmoothingEnabled = false;
    draw(this.ctx, T);
    this.ctx.restore();
    const S = this.size;
    const inset = 0.5;
    const rectUV: [number, number, number, number] = [
      (col * T + inset) / S,
      (row * T + inset) / S,
      ((col + 1) * T - inset) / S,
      ((row + 1) * T - inset) / S,
    ];
    this.uv.set(key, rectUV);
    this.slot++;
    return rectUV;
  }

  /** 为已有瓦片添加别名键 */
  alias(key: string, targetKey: string): void {
    const uv = this.uv.get(targetKey);
    if (uv) this.uv.set(key, uv);
  }

  /**
   * 从外部/资源 URL 加载预烘焙图集，并保留剩余空槽供运行期动态追加新机器贴图。
   */
  static async fromHosted(
    url: string,
    meta: { size: number; tileSize: number; cols: number; usedSlots: number; uv: Record<string, [number, number, number, number]> },
  ): Promise<{ atlas: Atlas; loaded: boolean }> {
    const atlas = new Atlas();
    atlas.tileSize = meta.tileSize;
    atlas.cols = meta.cols;
    atlas.size = meta.size;
    atlas.canvas.width = meta.size;
    atlas.canvas.height = meta.size;
    atlas.ctx.imageSmoothingEnabled = false;
    const img = await atlas.loadImage(url);
    let loaded = false;
    if (img) {
      atlas.ctx.clearRect(0, 0, meta.size, meta.size);
      atlas.ctx.drawImage(img, 0, 0, meta.size, meta.size);
      loaded = true;
    }
    for (const [k, v] of Object.entries(meta.uv)) {
      atlas.uv.set(k, v);
    }
    atlas.slot = meta.usedSlots;
    return { atlas, loaded };
  }

  /** 从预烘焙的 PNG Data URL + UV 表直接构建图集 */
  static async fromBaked(baked: { size: number; dataUrl: string; uv: Record<string, [number, number, number, number]> }): Promise<Atlas> {
    const atlas = new Atlas();
    atlas.canvas.width = baked.size;
    atlas.canvas.height = baked.size;
    const img = await atlas.loadImage(baked.dataUrl);
    if (img) {
      atlas.ctx.imageSmoothingEnabled = false;
      atlas.ctx.clearRect(0, 0, baked.size, baked.size);
      atlas.ctx.drawImage(img, 0, 0, baked.size, baked.size);
    }
    for (const [k, v] of Object.entries(baked.uv)) {
      atlas.uv.set(k, v);
    }
    return atlas;
  }

  /** 载入 GT5U 素材并合成图集；素材缺失时退化为纯程序化图集 */
  static async load(base = '/assets/gt5u/'): Promise<Atlas> {
    const atlas = new Atlas();
    try {
      const res = await fetch(base + 'manifest.json');
      if (!res.ok) throw new Error('manifest ' + res.status);
      const manifest = (await res.json()) as GtManifest;
      atlas.manifest = manifest;
      await atlas.preload(base, manifest);
    } catch (e) {
      console.warn('[atlas] GT5U 素材不可用，使用程序化贴图：', e);
      atlas.manifest = null;
    }
    atlas.build();
    return atlas;
  }

  private async preload(base: string, m: GtManifest): Promise<void> {
    const names = new Set<string>();
    const walk = (v: unknown): void => {
      if (typeof v === 'string') { if (v.endsWith('.png')) names.add(v); return; }
      if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
    };
    walk(m);
    await Promise.all([...names].map(async n => {
      const img = await this.loadImage(base + n);
      if (img) this.images.set(n, img);
    }));
  }

  private loadImage(url: string): Promise<HTMLImageElement | null> {
    return new Promise(resolve => {
      const img = new Image();
      if (!url.startsWith('data:') && !url.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  private img(name: string | null | undefined): HTMLImageElement | null {
    if (!name) return null;
    return this.images.get(name) ?? null;
  }

  private place(key: string, draw: (ctx: Ctx) => void): void {
    if (this.slot >= COLS * COLS) return;
    const col = this.slot % COLS;
    const row = Math.floor(this.slot / COLS);
    this.ctx.save();
    this.ctx.translate(col * TILE, row * TILE);
    this.ctx.clearRect(0, 0, TILE, TILE);
    draw(this.ctx);
    this.ctx.restore();
    const S = this.size;
    const inset = 0.5;
    this.uv.set(key, [
      (col * TILE + inset) / S,
      (row * TILE + inset) / S,
      ((col + 1) * TILE - inset) / S,
      ((row + 1) * TILE - inset) / S,
    ]);
    this.slot++;
  }

  private placeImage(key: string, img: HTMLImageElement | null): void {
    if (!img) return;
    this.place(key, ctx => drawTileFrame(ctx, img));
  }

  /** 先画机壳底图，再叠透明覆盖层（支持指定竖向动画条的帧号） */
  private placeLayered(
    key: string,
    base: HTMLImageElement | null,
    overlay: HTMLImageElement | null,
    fallbackColor: string,
    frame = 0,
  ): void {
    this.place(key, ctx => {
      if (base) drawTileFrame(ctx, base, 0);
      else rect(ctx, 0, 0, TILE, TILE, fallbackColor);
      if (overlay) drawTileFrame(ctx, overlay, frame);
    });
  }

  /** 用 GT 的灰度形状 + 材质色合成物品图标 */
  private placeShape(key: string, shape: string, color: string, overlay?: string): void {
    const mask = this.img(shape);
    if (!mask) return;
    const t = this.tmp.getContext('2d')!;
    t.imageSmoothingEnabled = false;
    t.clearRect(0, 0, TILE, TILE);
    t.globalCompositeOperation = 'source-over';
    drawTileFrame(t, mask);
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = color;
    t.fillRect(0, 0, TILE, TILE);
    const ov = this.img(overlay);
    if (ov) {
      t.globalCompositeOperation = 'lighter';
      drawTileFrame(t, ov);
    }
    t.globalCompositeOperation = 'source-over';
    this.place(key, ctx => ctx.drawImage(this.tmp, 0, 0));
  }

  private build(): void {
    this.place('__white', c => rect(c, 0, 0, 16, 16, '#ffffff'));
    this.place('platform_tile', paintPlatform);
    this.place('platform_furnace', c => paintStoneFurnace(c, false));
    this.place('platform_furnace_active', c => paintStoneFurnace(c, true));
    this.place('platform_furnace_side', paintStoneFurnaceSide);
    this.place('bbf_chimney', c => {
      rect(c, 0, 0, 16, 16, '#2a201c');
      rect(c, 2, 2, 12, 12, '#120d0b');
      rect(c, 4, 4, 8, 8, '#080605');
    });
    this.place('bbf_chimney_active', c => {
      rect(c, 0, 0, 16, 16, '#3a2218');
      rect(c, 2, 2, 12, 12, '#9a3610');
      rect(c, 4, 4, 8, 8, '#e87820');
      rect(c, 6, 6, 4, 4, '#ffd058');
    });


    const m = this.manifest;
    if (m) {
      for (const [id, c] of Object.entries(m.casings)) {
        const bg = id === 'tank' ? '#2c3948' : null;
        if (bg) {
          this.placeLayered(`casing:${id}:side`, null, this.img(c.side), bg);
          this.placeLayered(`casing:${id}:top`, null, this.img(c.top), bg);
        } else {
          this.placeImage(`casing:${id}:side`, this.img(c.side));
          this.placeImage(`casing:${id}:top`, this.img(c.top));
        }
      }
      for (const [id, mg] of Object.entries(m.machines)) {
        const casingSide = this.img(m.casings[mg.casing]?.side);
        const casingTop = this.img(m.casings[mg.casing]?.top);
        const front = this.img(mg.front);
        const frontActive = this.img(mg.frontActive);
        const top = this.img(mg.top);
        const topActive = this.img(mg.topActive);

        const tankBg = mg.casing === 'tank' ? '#2c3948' : null;
        // 侧面：机壳
        if (tankBg) {
          this.place(`m:${id}:side`, ctx => {
            rect(ctx, 0, 0, TILE, TILE, tankBg);
            if (casingSide) drawTileFrame(ctx, casingSide, 0);
          });
          this.place(`m:${id}:front`, ctx => {
            rect(ctx, 0, 0, TILE, TILE, tankBg);
            if (casingSide) drawTileFrame(ctx, casingSide, 0);
            if (front) drawTileFrame(ctx, front, 0);
          });
        } else {
          this.placeLayered(`m:${id}:side`, casingSide, null, '#6b6b72');
          this.placeLayered(`m:${id}:front`, casingSide, front, '#6b6b72');
        }
        if (frontActive) {
          const frames = Math.min(4, Math.max(1, Math.floor((frontActive.naturalHeight || TILE) / (frontActive.naturalWidth || TILE))));
          this.placeLayered(`m:${id}:front:active`, casingSide, frontActive, '#6b6b72', 0);
          if (frames > 1) {
            for (let f = 0; f < frames; f++) {
              this.placeLayered(`m:${id}:front:active:${f}`, casingSide, frontActive, '#6b6b72', f);
            }
          }
        }
        // 顶面（待机/运行）：先画机壳顶图再叠 OVERLAY_TOP
        this.placeLayered(`m:${id}:top`, casingTop, top, '#7a7a82');
        if (topActive) {
          const frames = Math.min(4, Math.max(1, Math.floor((topActive.naturalHeight || TILE) / (topActive.naturalWidth || TILE))));
          this.placeLayered(`m:${id}:top:active`, casingTop, topActive, '#7a7a82', 0);
          if (frames > 1) {
            for (let f = 0; f < frames; f++) {
              this.placeLayered(`m:${id}:top:active:${f}`, casingTop, topActive, '#7a7a82', f);
            }
          }
        }
        // 物品图标 = 合成后的正面
        this.uv.set(`m:${id}:item`, this.uv.get(`m:${id}:front`)!);
      }
      for (const [id, mb] of Object.entries(m.multiblocks)) {
        const all = this.img(mb.all);
        const ov = this.img(mb.overlay ?? null);
        const active = this.img(mb.active ?? null);
        const body = this.img(mb.body ?? null);
        const coil = this.img(mb.coil ?? null);

        // 结构主体（耐火砖 / 焦炉砖 / 蓄水池：蓄水池底纹带透明窗，需先铺不透明暗钢底）
        if (id === 'gt_rc_tank') {
          this.placeLayered(`mb:${id}:body`, null, body ?? all, '#2b3846');
        } else {
          this.placeLayered(`mb:${id}:body`, body ?? all, null, '#8a5a44');
        }
        // 控制器正面（待机）
        if (id === 'gt_rc_tank') {
          this.place(`mb:${id}:ctrl`, ctx => {
            rect(ctx, 0, 0, TILE, TILE, '#2b3846');
            if (all) drawTileFrame(ctx, all, 0);
            if (ov) drawTileFrame(ctx, ov, 0);
          });
        } else {
          this.placeLayered(`mb:${id}:ctrl`, all ?? body, ov, '#8a5a44');
        }
        // 控制器正面（运行）
        if (active) {
          this.placeLayered(`mb:${id}:ctrl:active`, all ?? body, active, '#a84e24');
        }
        if (coil) {
          this.placeImage(`mb:${id}:coil`, coil);
        }
      }
      for (const [k, v] of Object.entries(m.items ?? {})) {
        if (typeof v === 'string') this.placeImage(k, this.img(v));
      }
      for (const [k, v] of Object.entries(m.vanilla ?? {})) {
        if (typeof v === 'string') this.placeImage(`vanilla:${k}`, this.img(v));
      }
      for (const [k, v] of Object.entries(m.pipes)) {
        const img = this.img(v);
        if (!img) continue;
        this.place(`pipe:${k}`, c => {
          drawTileFrame(c, img);
          c.fillStyle = 'rgba(255,255,255,0.22)';
          c.fillRect(0, 0, TILE, TILE);
        });
      }
    }

    // ── 物品 ──
    for (const item of ITEMS) {
      if (this.uv.has(item.id)) continue;
      // 机壳物品直接用对应 GT 机壳贴图
      if (item.id === 'bronze_casing' && this.uv.has('casing:bronze:side')) {
        this.uv.set(item.id, this.uv.get('casing:bronze:side')!);
        continue;
      }
      if (item.id === 'steel_casing' && this.uv.has('casing:steel:side')) {
        this.uv.set(item.id, this.uv.get('casing:steel:side')!);
        continue;
      }
      if (item.id === 'lv_casing' && this.uv.has('casing:lv:side')) {
        this.uv.set(item.id, this.uv.get('casing:lv:side')!);
        continue;
      }
      if (item.id === 'firebrick_block' && this.uv.has('mb:brick_blast_furnace:body')) {
        this.uv.set(item.id, this.uv.get('mb:brick_blast_furnace:body')!);
        continue;
      }
      const icon = m ? gtIcon(item) : null;
      if (icon && m && m.shapes[icon.shape]) {
        this.placeShape(item.id, m.shapes[icon.shape], icon.color, m.shapes[icon.shape + 'Overlay']);
        continue;
      }
      if (item.kind === 'machine') {
        const tile = item.id === 'brick_blast_furnace' ? 'mb:brick_blast_furnace:ctrl'
          : item.id === 'coke_oven' ? 'mb:coke_oven:ctrl'
          : item.id === 'stone_furnace' ? (this.uv.has('m:stone_furnace:item') ? 'm:stone_furnace:item' : 'platform_furnace')
          : `m:${item.id}:item`;
        const uv = this.uv.get(tile);
        if (uv) { this.uv.set(item.id, uv); continue; }
      }
      // 管道/电缆物品复用管道贴图
      if (item.id === 'item_pipe' && this.uv.has('pipe:item')) {
        this.uv.set(item.id, this.uv.get('pipe:item')!);
        continue;
      }
      if (item.id === 'steam_pipe' && this.uv.has('pipe:fluid')) {
        this.uv.set(item.id, this.uv.get('pipe:fluid')!);
        continue;
      }
      if (item.id.startsWith('tin_cable_') && this.uv.has('pipe:power')) {
        this.uv.set(item.id, this.uv.get('pipe:power')!);
        continue;
      }
      // 程序化兜底
      const r = rng(hash(item.id));
      if (item.kind === 'tool') this.place(item.id, c => paintTool(c, item.id));
      else if (item.id === 'brick') this.place(item.id, c => rect(c, 0, 0, 16, 16, '#a6543e'));
      else if (item.kind === 'component') this.place(item.id, c => paintComponent(c, [190, 150, 90], r));
      else this.place(item.id, c => paintComponent(c, [140, 150, 165], r));
    }
  }

  uvOf(key: string): [number, number, number, number] {
    return this.uv.get(key) ?? this.uv.get('__white') ?? [0, 0, 0.03125, 0.03125];
  }

  has(key: string): boolean { return this.uv.has(key); }
}