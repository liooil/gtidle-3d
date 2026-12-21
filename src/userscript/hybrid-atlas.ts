import { GTIDLE_SPECS } from '../gtidle/catalog';
import { Atlas } from '../render/atlas';
import { ATLAS_UV } from './atlas-uv';
import { getPageWindow, type GtIdleLiveBridge } from './bridge';

declare const GM_getResourceURL: ((name: string) => string) | undefined;

export const ATLAS_CDN_URL =
  `https://cdn.jsdelivr.net/gh/liooil/gtidle-3d@master/public/assets/gt5u/atlas.${ATLAS_UV.hash}.png`;

function loadHostImg(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function isUsableFace(img: HTMLImageElement | null): img is HTMLImageElement {
  if (!img) return false;
  const w = img.naturalWidth, h = img.naturalHeight;
  if (w <= 0 || h <= 0) return false;
  if (w === h && w <= 64) return true;
  if (w <= 32 && h > w && h % w === 0) return true;
  if (w === 2 * h && h <= 32) return true;
  return false;
}

/**
 * 混合图集管理器（方案 2）：
 * 1. 优先通过 Tampermonkey @resource 本地缓存加载完整 512×512 GT5U+MC 原版三面图集（含双箱、工作台、熔炉、传送门、抽屉与 4 帧运行动画）；
 * 2. 若在非油猴环境运行，自动回退到 jsDelivr CDN 加载同一张 atlas.png；
 * 3. 若遇到 GTIdle 未来新增、不在内置映射表中的新机器，自动复用当前页面同源 assetURL() 填入图集剩余空槽并搭配对应电压机壳。
 */
export class HybridAtlasManager {
  atlas!: Atlas;
  source: 'gm-resource' | 'cdn' | 'override' | 'fallback' = 'fallback';
  private dynamicRegistered = new Set<string>();

  constructor(private bridge: GtIdleLiveBridge) {}

  async init(): Promise<void> {
    const pw = getPageWindow();
    const candidates: { url: string; tag: HybridAtlasManager['source'] }[] = [];

    // 允许测试脚本或本地开发指定本地覆盖 URL
    if (pw.__GTIDLE_3D_ATLAS_URL__) {
      candidates.push({ url: pw.__GTIDLE_3D_ATLAS_URL__, tag: 'override' });
    }
    // 1. 优先 Tampermonkey 本地缓存的 @resource atlas（零网络延迟、无视 B 站 CSP）
    if (typeof GM_getResourceURL === 'function') {
      try {
        const resUrl = GM_getResourceURL('atlas');
        if (resUrl) candidates.push({ url: resUrl, tag: 'gm-resource' });
      } catch {
        /* ignore */
      }
    }
    // 2. 回退到 jsDelivr CDN
    candidates.push({ url: ATLAS_CDN_URL, tag: 'cdn' });

    for (const c of candidates) {
      const { atlas, loaded } = await Atlas.fromHosted(c.url, ATLAS_UV);
      if (loaded && this.verifyLastSlotOpaque(atlas)) {
        this.atlas = atlas;
        this.source = c.tag;
        this.installPortalTiles();
        await this.loadTankTiles();
        return;
      }
    }

    // 极端离线且无缓存兜底：生成基础程序色块图集
    const fb = Atlas.createDynamic(16, 32);
    fb.putTile('__white', (c, T) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, T, T); });
    fb.putTile('platform_tile', (c, T) => { c.fillStyle = '#242a33'; c.fillRect(0, 0, T, T); });
    this.atlas = fb;
    this.source = 'fallback';
    this.installPortalTiles();
  }

  private installPortalTiles(): void {
    // One continuous surface per portal, never a tiled item sprite.
    for (const garden of [false,true]) {
      this.atlas.putTile(garden ? 'field:gardenPortal' : 'field:portal', (ctx, size) => {
        for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
          const radius = Math.hypot((x-7.5)*1.3,y-7.5);
          const wave = Math.sin(radius*1.5 + Math.atan2(y-7.5,x-7.5)*2 + Math.sin(x+y));
          const light = 39 + wave*11 + ((x*21+y*37)%13) + (radius>8 ? 13 : 0);
          ctx.fillStyle = `hsl(${garden ? 163+wave*12 : 274+wave*10},85%,${light}%)`;
          ctx.fillRect(x,y,1,1);
        }
      });
    }
  }

  private async loadTankTiles(): Promise<void> {
    const { ITEMS, assetURL } = this.bridge;
    if (!assetURL) return;
    const textures = new Map<string,string>();
    for (const item of Object.values(ITEMS)) {
      const tank = item.rcTank as {material:string; wall:string; gauge:string; valve:string} | undefined;
      if (!tank) continue;
      for (const [part,id] of [['w',tank.wall],['q',tank.valve],['j',tank.gauge]]) {
        const icon = ITEMS[id]?.icon;
        if (icon) textures.set(`rc:${tank.material}:${part}`,icon);
      }
    }
    await Promise.all([...textures].map(async ([key,icon]) => {
      const img = await loadHostImg(assetURL(icon));
      if (!img || !img.naturalWidth || !img.naturalHeight) return;
      this.atlas.putTile(key,(ctx,t) => {
        const size = Math.min(img.naturalWidth,img.naturalHeight);
        ctx.drawImage(img,0,0,size,size,0,0,t,t);
      });
    }));
  }

  /** 自检图集最后一个槽位（pipe:power）是否不透明，防止旧版缓存图集导致管道透明/箱子错位 */
  private verifyLastSlotOpaque(atlas: Atlas): boolean {
    try {
      const uv = atlas.uvOf('pipe:power');
      const px = Math.floor(((uv[0] + uv[2]) / 2) * atlas.size);
      const py = Math.floor(((uv[1] + uv[3]) / 2) * atlas.size);
      const alpha = atlas.ctx.getImageData(px, py, 1, 1).data[3];
      return alpha > 128;
    } catch {
      return true;
    }
  }

  /** 对未收录在内置三面映射表中的 GTIdle 未来新机器，动态从宿主同源贴图补图 */
  async ensureUnknownTypes(gtTypes: string[]): Promise<boolean> {
    const unknown = gtTypes.filter(t => !GTIDLE_SPECS[t] && !this.dynamicRegistered.has(t));
    if (!unknown.length || !this.bridge.assetURL) return false;

    let added = false;
    await Promise.all(unknown.map(async type => {
      this.dynamicRegistered.add(type);
      const itemDef = this.bridge.ITEMS[type];
      const icon = itemDef?.icon;
      const url = icon && this.bridge.assetURL ? this.bridge.assetURL(icon) : '';
      const img = await loadHostImg(url);
      if (!isUsableFace(img)) return;

      const low = type.toLowerCase();
      const v = itemDef?.voltage ?? 0;
      const casing = v >= 512 || low.startsWith('hv') ? 'hv'
        : v >= 128 || low.startsWith('mv') ? 'mv'
        : v >= 32 || low.startsWith('lv') ? 'lv'
        : 'bronze';

      this.atlas.putTile(`m:dyn_${type}:front`, (c, T) => {
        c.fillStyle = '#4a4f58';
        c.fillRect(0, 0, T, T);
        const w = img.naturalWidth, h = img.naturalHeight;
        if (h > w && h % w === 0) c.drawImage(img, 0, 0, w, w, 0, 0, T, T);
        else if (w === 2 * h) c.drawImage(img, 0, 0, h, h, 0, 0, T, T);
        else c.drawImage(img, 0, 0, w, h, 0, 0, T, T);
      });
      this.atlas.alias(`m:dyn_${type}:side`, `casing:${casing}:side`);
      this.atlas.alias(`m:dyn_${type}:top`, `casing:${casing}:top`);
      added = true;
    }));
    return added;
  }

  /** 为未知类型返回动态瓦片键（若已补图） */
  tileKeyFor(gtType: string, fallbackKey: string): string {
    if (GTIDLE_SPECS[gtType]) return fallbackKey;
    if (this.atlas.has(`m:dyn_${gtType}:front`)) return `dyn_${gtType}`;
    return fallbackKey;
  }
}
