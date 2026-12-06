import type { Atlas } from '../render/atlas';

/** 从图集裁出物品图标，缓存为 dataURL */
export class IconCache {
  private cache = new Map<string, string>();
  private canvas = document.createElement('canvas');

  constructor(private atlas: Atlas) {
    this.canvas.width = 32;
    this.canvas.height = 32;
  }

  get(id: string): string {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const uv = this.atlas.uvOf(id);
    const S = this.atlas.size;
    const sx = Math.round(uv[0] * S);
    const sy = Math.round(uv[1] * S);
    const sw = Math.max(1, Math.round((uv[2] - uv[0]) * S));
    const sh = Math.max(1, Math.round((uv[3] - uv[1]) * S));
    const ctx = this.canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 32, 32);
    ctx.drawImage(this.atlas.canvas, sx, sy, sw, sh, 0, 0, 32, 32);
    const url = this.canvas.toDataURL();
    this.cache.set(id, url);
    return url;
  }

  img(id: string, size = 16): string {
    return `<img src="${this.get(id)}" width="${size}" height="${size}" alt="" />`;
  }
}
