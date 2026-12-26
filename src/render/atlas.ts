export const TILE = 16;
export const COLS = 32;
export interface AnimationStrip { count: number; ticks: number; frames?: number[] }

/** Minecraft .png.mcmeta times are in 20 Hz game ticks, including repeated frames. */
export function textureFrame(strip: AnimationStrip, seconds: number) {
  const step = Math.floor(seconds * 20 / strip.ticks);
  return strip.frames ? strip.frames[step % strip.frames.length] : step % strip.count;
}

type Ctx = CanvasRenderingContext2D;

/**
 * 轻量级 WebGL2 像素图集管理器：
 * - 支持从 @resource / CDN URL 加载预烘焙 PNG 图集（fromHosted）；
 * - 保留剩余空槽，支持运行期动态写入新瓦片（putTile / alias），供未知新机器自动兜底。
 */
export class Atlas {
  animations: Record<string, AnimationStrip> = {};
  readonly canvas: HTMLCanvasElement;
  size: number;
  tileSize = TILE;
  cols = COLS;
  readonly ctx: Ctx;
  private uv = new Map<string, [number, number, number, number]>();
  private slot = 0;

  private constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = TILE * COLS;
    this.canvas.height = TILE * COLS;
    const ctx = this.canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
    this.size = TILE * COLS;
  }

  /** 创建空白动态图集 */
  static createDynamic(tileSize = 16, cols = 32): Atlas {
    const atlas = new Atlas();
    atlas.tileSize = tileSize;
    atlas.cols = cols;
    atlas.size = tileSize * cols;
    atlas.canvas.width = atlas.size;
    atlas.canvas.height = atlas.size;
    atlas.ctx.imageSmoothingEnabled = false;
    return atlas;
  }

  /** 从托管/缓存 URL 加载预烘焙图集，并保留空槽供运行期动态追加瓦片 */
  static async fromHosted(
    url: string,
    meta: { size: number; tileSize: number; cols: number; usedSlots: number; animations?: Record<string, AnimationStrip>; uv: Record<string, [number, number, number, number]> },
  ): Promise<{ atlas: Atlas; loaded: boolean }> {
    const atlas = new Atlas();
    atlas.tileSize = meta.tileSize;
    atlas.cols = meta.cols;
    atlas.size = meta.size;
    atlas.animations = meta.animations ?? {};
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

  /** 向图集空槽写入一个瓦片（自动计算 0.5px 防渗色 UV） */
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

  alias(key: string, targetKey: string): void {
    const uv = this.uv.get(targetKey);
    if (uv) this.uv.set(key, uv);
  }

  uvOf(key: string): [number, number, number, number] {
    return this.uv.get(key) ?? this.uv.get('__white') ?? [0, 0, 0.03125, 0.03125];
  }

  has(key: string): boolean {
    return this.uv.has(key);
  }
}
