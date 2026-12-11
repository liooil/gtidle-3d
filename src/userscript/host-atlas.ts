import { Atlas } from '../render/atlas';
import type { GtIdleLiveBridge } from './bridge';

/**
 * 零内联图片运行期图集构建器：
 * 直接通过 GTIdle 宿主同源的 assetURL(ITEMS[id].icon) 读取当前页面已有的贴图资源，
 * 合成 1024×1024（32×32/格）高精度 WebGL2 纹理图集。
 * - 单方块机器/容器：自动读取任意设备类型（包括 GTIdle 未来新增的新机器），按电压/类别配机壳侧面与顶面；
 * - 多方块：用 GTIdle 自带的组成建材贴图（耐火砖、焦炉砖、焦黑砖、塑料混凝土、隔热方块、线圈方块、RC 蓄水器壁）拼装；
 * - 尺寸过滤：自动过滤 Wiki 2048px 整机纸模图与 128px 等距斜视图，防止贴面畸变。
 */

function loadImg(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function itemTexUrl(bridge: GtIdleLiveBridge, itemId: string): string {
  const icon = bridge.ITEMS[itemId]?.icon;
  if (!icon || !bridge.assetURL) return '';
  return bridge.assetURL(icon) || '';
}

/** 绘制宿主方图（支持 16×16 / 32×32 / 64×64、16×N 动画条裁首帧、32×16 左右拼图裁半块） */
function drawHostTile(ctx: CanvasRenderingContext2D, img: HTMLImageElement, T: number, half: 'left' | 'right' = 'left'): void {
  const w = img.naturalWidth || 16;
  const h = img.naturalHeight || 16;
  if (h > w && w <= 64 && h % w === 0) {
    // 竖向动画帧条（如 16×512 下界传送门漩涡）：取第 0 帧
    ctx.drawImage(img, 0, 0, w, w, 0, 0, T, T);
  } else if (w === 2 * h && h <= 64) {
    // 32×16 拼接壁面（如 front_rc_tank_iron_wall.png）：裁左半或右半
    const sx = half === 'right' ? h : 0;
    ctx.drawImage(img, sx, 0, h, h, 0, 0, T, T);
  } else {
    ctx.drawImage(img, 0, 0, w, h, 0, 0, T, T);
  }
}

/** 检查图片是否适合直接作为 3D 方块贴面（排除 >64px 的 Wiki 纸模图/整机斜视图） */
function isUsableBlockFace(img: HTMLImageElement | null | undefined): img is HTMLImageElement {
  if (!img) return false;
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w <= 0 || h <= 0) return false;
  if (w === h && w <= 64) return true;
  if (w <= 32 && h > w && h % w === 0) return true; // 16xN 动画条
  if (w === 2 * h && h <= 32) return true;          // 32x16 拼接壁面
  return false;
}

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

/** 宿主建材基础贴图键 */
const BASE_HOST_ITEMS = [
  'bronzeHull', 'bronzeBrickHull', 'bronzeCasing', 'bronzeFirebox',
  'steelHull', 'steelCasing', 'steelMultiCasing',
  'ulvHull', 'lvHull', 'lvCasing', 'mvHull', 'mvCasing',
  'hvAssembler', // 仅取其 HV 机壳色调兜底
  'cokeCasing', 'firebrickCasing', 'searedCasing', 'smeltery',
  'blockPlascrete', 'cleanroom',
  'casingHeatProof', 'casingCoilCupronickel', 'casingCoilKanthal', 'casingCoilNichrome',
  'rcTank_iron_3x4', 'rcTank_steel_3x4', 'rcTank_aluminium_3x4', 'rcTank_stainless_3x4',
  'chest', 'plank', 'obsidian', 'portal', 'stonebrick', 'glassTank', 'mod_IronTanks_goldTank_0',
  'bronzePipeMedium', 'itemPipe', 'tinWire4', 'copperWire2',
];

export class HostAtlasManager {
  readonly atlas: Atlas;
  private imgCache = new Map<string, HTMLImageElement | null>();
  private registeredTypes = new Set<string>();

  constructor(private bridge: GtIdleLiveBridge) {
    this.atlas = Atlas.createDynamic(32, 32);
    this.paintProceduralBasics();
  }

  private paintProceduralBasics(): void {
    const a = this.atlas;
    a.putTile('__white', (c, T) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, T, T); });

    // 深灰工业平台地砖（纯程序绘制，零外链）
    a.putTile('platform_tile', (c, T) => {
      const s = T / 16;
      const r = rng(hash('platform_tile'));
      c.fillStyle = '#242a33';
      c.fillRect(0, 0, T, T);
      for (let i = 0; i < 26; i++) {
        c.fillStyle = r() > 0.5 ? '#2c3340' : '#1d222a';
        c.fillRect(Math.floor(r() * 16) * s, Math.floor(r() * 16) * s, s, s);
      }
      c.fillStyle = '#39414f'; c.fillRect(0, 0, T, s);
      c.fillStyle = '#333b48'; c.fillRect(0, 0, s, T);
      c.fillStyle = '#191d24'; c.fillRect(T - s, 0, s, T);
      c.fillStyle = '#161a20'; c.fillRect(0, T - s, T, s);
      c.fillStyle = '#454e5e'; c.fillRect(2 * s, 2 * s, s, s);
      c.fillStyle = '#3a4250'; c.fillRect(13 * s, 2 * s, s, s);
    });

    // 砖高炉顶部烟囱口（黑洞 / 运行亮火）
    a.putTile('bbf_chimney', (c, T) => {
      const s = T / 16;
      c.fillStyle = '#2a201c'; c.fillRect(0, 0, T, T);
      c.fillStyle = '#120d0b'; c.fillRect(2 * s, 2 * s, 12 * s, 12 * s);
      c.fillStyle = '#080605'; c.fillRect(4 * s, 4 * s, 8 * s, 8 * s);
    });
    a.putTile('bbf_chimney_active', (c, T) => {
      const s = T / 16;
      c.fillStyle = '#3a2218'; c.fillRect(0, 0, T, T);
      c.fillStyle = '#9a3610'; c.fillRect(2 * s, 2 * s, 12 * s, 12 * s);
      c.fillStyle = '#e87820'; c.fillRect(4 * s, 4 * s, 8 * s, 8 * s);
      c.fillStyle = '#ffd058'; c.fillRect(6 * s, 6 * s, 4 * s, 4 * s);
    });
  }

  private async fetchItemImg(itemId: string): Promise<HTMLImageElement | null> {
    if (this.imgCache.has(itemId)) return this.imgCache.get(itemId) ?? null;
    const url = itemTexUrl(this.bridge, itemId);
    const img = url ? await loadImg(url) : null;
    this.imgCache.set(itemId, img);
    return img;
  }

  private putFromItem(tileKey: string, itemId: string, fallbackColor: string, half: 'left' | 'right' = 'left'): void {
    const img = this.imgCache.get(itemId) ?? null;
    this.atlas.putTile(tileKey, (c, T) => {
      c.fillStyle = fallbackColor;
      c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(img)) drawHostTile(c, img, T, half);
    });
  }

  /** 初始化基础机壳、多方块建材与管道贴图（全部来自 GTIdle 同源） */
  async initBase(): Promise<void> {
    await Promise.all(BASE_HOST_ITEMS.map(id => this.fetchItemImg(id)));
    const a = this.atlas;

    // 机壳（按电压档次）
    this.putFromItem('casing:ulv:side', 'ulvHull', '#7e7e86');
    this.putFromItem('casing:bronze:side', 'bronzeHull', '#c27a36');
    this.putFromItem('casing:bronze_bricks:side', 'bronzeBrickHull', '#b46e32');
    this.putFromItem('casing:steel:side', 'steelHull', '#84909e');
    this.putFromItem('casing:lv:side', 'lvHull', '#a8b0bc');
    this.putFromItem('casing:mv:side', 'mvHull', '#c8803c');
    // HV 机壳（若无单独 hvHull，用暗金金属色调）
    a.putTile('casing:hv:side', (c, T) => {
      const steel = this.imgCache.get('steelHull');
      c.fillStyle = '#c8a84a';
      c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(steel)) {
        drawHostTile(c, steel, T);
        c.fillStyle = 'rgba(225, 195, 78, 0.35)';
        c.fillRect(0, 0, T, T);
      }
    });
    for (const tier of ['ulv', 'bronze', 'bronze_bricks', 'steel', 'lv', 'mv', 'hv']) {
      a.alias(`casing:${tier}:top`, `casing:${tier}:side`);
    }

    // 管道贴图（带工业质感）
    const pipeSpecs: [string, string, string][] = [
      ['pipe:item', 'bronzePipeMedium', '#c89b44'],
      ['pipe:fluid', 'steelCasing', '#8ea6b8'],
      ['pipe:power', 'obsidian', '#383842'],
    ];
    for (const [k, itemId, fb] of pipeSpecs) {
      const img = this.imgCache.get(itemId) ?? null;
      a.putTile(k, (c, T) => {
        c.fillStyle = fb;
        c.fillRect(0, 0, T, T);
        if (isUsableBlockFace(img)) {
          drawHostTile(c, img, T);
          c.fillStyle = 'rgba(255,255,255,0.22)';
          c.fillRect(0, 0, T, T);
        }
      });
    }

    // 多方块主体与控制器（全用 GTIdle 宿主建材拼装，绝不贴 Wiki 纸模展开图！）
    // 1. 砖高炉
    this.putFromItem('mb:brickBlast:body', 'firebrickCasing', '#9a6648');
    a.putTile('mb:brickBlast:ctrl', (c, T) => {
      const brick = this.imgCache.get('firebrickCasing');
      c.fillStyle = '#9a6648'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
      const s = T / 16;
      c.fillStyle = '#2a221e'; c.fillRect(3 * s, 4 * s, 10 * s, 9 * s);
      c.fillStyle = '#181412'; c.fillRect(4 * s, 5 * s, 8 * s, 7 * s);
    });
    a.putTile('mb:brickBlast:ctrl:active', (c, T) => {
      const brick = this.imgCache.get('firebrickCasing');
      c.fillStyle = '#9a6648'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
      const s = T / 16;
      c.fillStyle = '#2a221e'; c.fillRect(3 * s, 4 * s, 10 * s, 9 * s);
      c.fillStyle = '#d45a1e'; c.fillRect(4 * s, 6 * s, 8 * s, 6 * s);
      c.fillStyle = '#ffd258'; c.fillRect(5 * s, 8 * s, 6 * s, 3 * s);
    });

    // 2. 焦炉
    this.putFromItem('mb:cokeOven:body', 'cokeCasing', '#7a523c');
    a.putTile('mb:cokeOven:ctrl', (c, T) => {
      const brick = this.imgCache.get('cokeCasing');
      c.fillStyle = '#7a523c'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
      const s = T / 16;
      c.fillStyle = '#261e1a'; c.fillRect(4 * s, 4 * s, 8 * s, 9 * s);
      c.fillStyle = '#403430'; c.fillRect(5 * s, 5 * s, 6 * s, 7 * s);
    });
    a.putTile('mb:cokeOven:ctrl:active', (c, T) => {
      const brick = this.imgCache.get('cokeCasing');
      c.fillStyle = '#7a523c'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(brick)) drawHostTile(c, brick, T);
      const s = T / 16;
      c.fillStyle = '#261e1a'; c.fillRect(4 * s, 4 * s, 8 * s, 9 * s);
      c.fillStyle = '#e06424'; c.fillRect(5 * s, 6 * s, 6 * s, 6 * s);
    });

    // 3. 匠魂冶炼炉
    this.putFromItem('mb:smeltery:body', 'searedCasing', '#404248');
    this.putFromItem('mb:smeltery:ctrl', 'smeltery', '#504a46');

    // 4. 电力高炉（白铜 / 坎塔尔 / 镍铬三档线圈直接取宿主线圈方块！）
    this.putFromItem('mb:ebf_cupronickel:body', 'casingHeatProof', '#666b74');
    this.putFromItem('mb:ebf_cupronickel:coil', 'casingCoilCupronickel', '#b06438');
    this.putFromItem('mb:ebf_cupronickel:ctrl', 'lvElectricFurnace', '#788290');
    this.putFromItem('mb:ebf_kanthal:body', 'casingHeatProof', '#666b74');
    this.putFromItem('mb:ebf_kanthal:coil', 'casingCoilKanthal', '#c8a858');
    this.putFromItem('mb:ebf_kanthal:ctrl', 'mvElectricFurnace', '#c8803c');
    this.putFromItem('mb:ebf_nichrome:body', 'casingHeatProof', '#666b74');
    this.putFromItem('mb:ebf_nichrome:coil', 'casingCoilNichrome', '#96a8be');
    this.putFromItem('mb:ebf_nichrome:ctrl', 'casingHeatProof', '#c8a84a');

    // 5. 洁净室
    this.putFromItem('mb:cleanroom:body', 'blockPlascrete', '#dce2ea');
    this.putFromItem('mb:cleanroom:ctrl', 'cleanroom', '#cfd8e4');

    // 6. 高压大型蒸汽研磨机
    this.putFromItem('mb:hpSteamGrinder:body', 'bronzeCasing', '#c27a36');
    this.putFromItem('mb:hpSteamGrinder:ctrl', 'bronzeFirebox', '#b46228');

    // 7. RC 蓄水器（铁/钢/铝/不锈钢：裁宿主 32x16 拼接壁的左半作主体、右半作阀门控制器）
    for (const [key, itemId, fb] of [
      ['rcTank_iron', 'rcTank_iron_3x4', '#9aa2ac'],
      ['rcTank_steel', 'rcTank_steel_3x4', '#5c6672'],
      ['rcTank_aluminium', 'rcTank_aluminium_3x4', '#a4c2d8'],
      ['rcTank_stainless', 'rcTank_stainless_3x4', '#c8d2dc'],
    ] as const) {
      this.putFromItem(`mb:${key}:body`, itemId, fb, 'left');
      this.putFromItem(`mb:${key}:ctrl`, itemId, fb, 'right');
    }

    // 8. RC 集水器（木质+青铜顶）
    this.putFromItem('mb:collector:body', 'plank', '#9a7446');
    this.putFromItem('mb:collector:ctrl', 'bronzeHull', '#b47438');

    // 9. 下界传送门（宿主黑曜石 + 宿主紫色漩涡第 0 帧）与花园传送门（宿主黑曜石 + 翠绿光幕）
    this.putFromItem('m:portal:side', 'obsidian', '#1c1428');
    this.putFromItem('m:portal:top', 'obsidian', '#1c1428');
    a.putTile('m:portal:front', (c, T) => {
      const ob = this.imgCache.get('obsidian');
      const pt = this.imgCache.get('portal');
      c.fillStyle = '#1c1428'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(ob)) drawHostTile(c, ob, T);
      const pad = Math.round(T * 0.18);
      if (isUsableBlockFace(pt)) {
        c.drawImage(pt, 0, 0, pt.naturalWidth, pt.naturalWidth, pad, pad, T - pad * 2, T - pad * 2);
      } else {
        c.fillStyle = '#8b32d8'; c.fillRect(pad, pad, T - pad * 2, T - pad * 2);
      }
    });

    this.putFromItem('m:gardenPortal:side', 'obsidian', '#1c1428');
    this.putFromItem('m:gardenPortal:top', 'obsidian', '#1c1428');
    a.putTile('m:gardenPortal:front', (c, T) => {
      const ob = this.imgCache.get('obsidian');
      c.fillStyle = '#1c1428'; c.fillRect(0, 0, T, T);
      if (isUsableBlockFace(ob)) drawHostTile(c, ob, T);
      const pad = Math.round(T * 0.16);
      c.fillStyle = '#288a4c'; c.fillRect(pad, pad, T - pad * 2, T - pad * 2);
      c.fillStyle = '#4ad07e'; c.fillRect(pad + 3, pad + 3, T - (pad + 3) * 2, T - (pad + 3) * 2);
    });
  }

  /** 按需为当前维度出现的所有 GTIdle 设备/容器类型动态注册贴图（返回是否有新增瓦片需要同步 GPU） */
  async ensureTypes(gtTypes: string[]): Promise<boolean> {
    const fresh = gtTypes.filter(t => !this.registeredTypes.has(t));
    if (!fresh.length) return false;

    await Promise.all(fresh.map(t => this.fetchItemImg(t)));
    const a = this.atlas;
    let added = false;

    for (const type of fresh) {
      this.registeredTypes.add(type);
      // 已专门合成的传送门跳过
      if (type === 'portal' || type === 'gardenPortal') continue;

      const img = this.imgCache.get(type) ?? null;
      const itemDef = this.bridge.ITEMS[type];
      const sideKey = this.pickSideCasingKey(type, itemDef);

      if (isUsableBlockFace(img)) {
        // 正面直接用 GTIdle 宿主同源的真实方块图（自动覆盖所有 GT 机器、抽屉、木箱、铁/金箱子、储罐、垃圾桶、蜂箱等！）
        a.putTile(`m:${type}:front`, (c, T) => {
          // 透明玻璃罐等在底层铺一层暗钢底衬防止 WebGL alpha discard 镂空
          const isGlass = /tank|glass/i.test(type);
          c.fillStyle = isGlass ? '#263442' : '#4a4f58';
          c.fillRect(0, 0, T, T);
          drawHostTile(c, img, T);
        });
        // 箱子/储罐/石砖类侧面和顶面：木质容器用宿主木板，储罐四面同图，GT 机器用对应电压机壳
        if (/chest/i.test(type)) {
          // 箱子侧面取木箱本身去掉中间锁扣的木纹色，或用宿主木板带深边
          a.putTile(`m:${type}:side`, (c, T) => {
            drawHostTile(c, img, T);
            // 覆盖中心 2x4 锁扣区域为周围木色，让箱子侧面没有锁扣
            const s = T / 16;
            c.fillStyle = '#9c6e2c';
            c.fillRect(7 * s, 5 * s, 2 * s, 3 * s);
          });
          a.putTile(`m:${type}:top`, (c, T) => {
            const pl = this.imgCache.get('plank');
            c.fillStyle = '#a4722e'; c.fillRect(0, 0, T, T);
            if (isUsableBlockFace(pl)) {
              drawHostTile(c, pl, T);
              c.fillStyle = 'rgba(130, 82, 24, 0.28)';
              c.fillRect(0, 0, T, T);
            }
            const s = T / 16;
            c.strokeStyle = '#3c2a14';
            c.lineWidth = s * 1.5;
            c.strokeRect(s * 0.75, s * 0.75, T - s * 1.5, T - s * 1.5);
          });
        } else if (/drawer/i.test(type)) {
          this.putFromItem(`m:${type}:side`, 'plank', '#9a7446');
          a.alias(`m:${type}:top`, `m:${type}:side`);
        } else if (/tank|glass/i.test(type)) {
          a.alias(`m:${type}:side`, `m:${type}:front`);
          a.alias(`m:${type}:top`, `m:${type}:front`);
        } else {
          a.alias(`m:${type}:side`, sideKey);
          a.alias(`m:${type}:top`, sideKey);
        }
        added = true;
      }
    }

    return added;
  }

  private pickSideCasingKey(type: string, def?: { voltage?: number; tier?: string }): string {
    const low = type.toLowerCase();
    const v = def?.voltage ?? 0;
    if (v >= 512 || low.startsWith('hv')) return 'casing:hv:side';
    if (v >= 128 || low.startsWith('mv')) return 'casing:mv:side';
    if (v >= 32 || low.startsWith('lv') || low === 'assembler' || low === 'turbine') return 'casing:lv:side';
    if (/boiler|smelter|macerator|compressor|extractor|bronze/i.test(low)) return 'casing:bronze:side';
    if (/steel/i.test(low)) return 'casing:steel:side';
    if (/furnace|stone|cauldron/i.test(low)) return 'casing:ulv:side';
    return 'casing:lv:side';
  }
}

/** 为 GTIdle 节点解析最终应使用的图集瓦片键（多方块映射到 mb:*，单方块映射到 m:<gtType>:*） */
export function hostTileKeyFor(gtType: string): { tileKey: string; multiblock?: boolean; coilKey?: string } {
  if (gtType === 'brickBlast') return { tileKey: 'brickBlast', multiblock: true };
  if (gtType === 'cokeOven') return { tileKey: 'cokeOven', multiblock: true };
  if (gtType === 'smeltery') return { tileKey: 'smeltery', multiblock: true };
  if (gtType === 'cleanroom') return { tileKey: 'cleanroom', multiblock: true };
  if (gtType === 'hpSteamGrinder' || gtType === 'steamGrinder') return { tileKey: 'hpSteamGrinder', multiblock: true };
  if (gtType === 'collector') return { tileKey: 'collector', multiblock: true };
  if (gtType === 'mvBlastFurnace') return { tileKey: 'ebf_cupronickel', multiblock: true, coilKey: 'mb:ebf_cupronickel:coil' };
  if (gtType === 'mvKanthalBlastFurnace' || gtType === 'hvKanthalBlastFurnace') {
    return { tileKey: 'ebf_kanthal', multiblock: true, coilKey: 'mb:ebf_kanthal:coil' };
  }
  if (gtType === 'hvBlastFurnace') return { tileKey: 'ebf_nichrome', multiblock: true, coilKey: 'mb:ebf_nichrome:coil' };
  if (gtType.startsWith('rcTank_steel')) return { tileKey: 'rcTank_steel', multiblock: true };
  if (gtType.startsWith('rcTank_aluminium')) return { tileKey: 'rcTank_aluminium', multiblock: true };
  if (gtType.startsWith('rcTank_stainless')) return { tileKey: 'rcTank_stainless', multiblock: true };
  if (gtType.startsWith('rcTank_')) return { tileKey: 'rcTank_iron', multiblock: true };
  // 所有单方块机器与容器：直接以真实 GTIdle type 为键！
  return { tileKey: gtType };
}
