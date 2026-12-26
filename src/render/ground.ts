import type { DimBiome, RenderTheme } from './renderer';

// The old canvas patterns use opaque, integer-aligned rectangles only.
// Generate RGBA directly so that all themes share one deterministic upload path.
export function bakeGroundPixels(theme: RenderTheme, biome: DimBiome): Uint8ClampedArray {
  const { imul, max, min, round } = Math;
  const dst = new Uint8ClampedArray(256 * 256 * 4);
  function rect(x: number, y: number, w: number, h: number, rgb: number) {
    for (let j = y; j < y + h; j++) {
      let i = (j * 256 + x) * 4;
      for (let k = 0; k < w; k++) {
        dst[i++] = rgb >>> 16;
        dst[i++] = (rgb >>> 8) & 255;
        dst[i++] = rgb & 255;
        dst[i++] = 255;
      }
    }
  }

  if (theme === 'ae') {
    // AE2 灰紫终端斜边网格板 + ME 青色区块界线（轻微混入维度色调）
    const tint = biome === 'nether' ? [1.08, 0.92, 0.92] : biome === 'garden' ? [0.92, 1.06, 0.95] : [1, 1, 1];
    for (let gx = 0; gx < 16; gx++) {
      for (let gy = 0; gy < 16; gy++) {
        const ox = gx * 16, oy = gy * 16;
        const n = (((gx * 73856093) ^ (gy * 19349663)) & 15) - 7;
        const isBorder = gx === 0 || gy === 0;
        const baseR = min(255, round(((isBorder ? 174 : 158) + n) * tint[0]));
        const baseG = min(255, round(((isBorder ? 190 : 162) + n) * tint[1]));
        const baseB = min(255, round(((isBorder ? 204 : 182) + n) * tint[2]));
        rect(ox, oy, 16, 16, baseR << 16 | baseG << 8 | baseB);
        // 经典 AE 凹凸像素边
        const light = isBorder ? 0x32a9c2 : 0xcfd3e2;
        rect(ox, oy, 16, 1, light);
        rect(ox, oy, 1, 16, light);
        const dark = isBorder ? 0x1d768c : 0x7a7f96;
        rect(ox + 15, oy, 1, 16, dark);
        rect(ox, oy + 15, 16, 1, dark);
        // 格角小铆钉点
        const dot = isBorder ? 0xd6f7ff : 0xe4e7f2;
        rect(ox + 2, oy + 2, 1, 1, dot);
      }
    }
  } else if (theme === 'endfield') {
    // 终末地（Endfield）高对比浅白工程网格底板 + 细工业点阵 + 炭黑区块界线
    for (let gx = 0; gx < 16; gx++) {
      for (let gy = 0; gy < 16; gy++) {
        const ox = gx * 16, oy = gy * 16;
        const n = (((gx * 73856093) ^ (gy * 19349663)) & 7) - 3;
        const isBorder = gx === 0 || gy === 0;
        const v = (isBorder ? 232 : 241) + n;
        const tr = biome === 'nether' ? 6 : biome === 'garden' ? -5 : 0;
        const tg = biome === 'garden' ? 4 : biome === 'nether' ? -6 : 0;
        const tb = biome === 'nether' ? -8 : biome === 'garden' ? -4 : -2;
        rect(ox, oy, 16, 16, min(255, v + tr) << 16 | min(255, v + tg) << 8 | min(255, v + tb));
        // 浅灰细网格线 & 区块深炭界线
        const edge = isBorder ? 0x9a9a94 : 0xd8d8d3;
        rect(ox, oy, 16, 1, edge);
        rect(ox, oy, 1, 16, edge);
        // 交叉点工程点阵标记
        const pin = isBorder ? 0x242424 : 0xb2b2ab;
        rect(ox, oy, 2, 2, pin);
      }
    }
  } else {
    // 经典模式：按维度定制 MC 风格像素生态地面纹理（16×16 区块预烘焙）
    const hash2 = (x: number, y: number, seed = 0) => {
      let h = imul(x + 374761393, 668265263) ^ imul(y + 1274126177, 2246822519) ^ imul(seed + 1, 3266489917);
      h = imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };

    for (let gx = 0; gx < 16; gx++) {
      for (let gy = 0; gy < 16; gy++) {
        const isChunkEdge = gx === 0 || gy === 0;
        const tileRand = hash2(gx, gy, 11);
        for (let py = 0; py < 16; py++) {
          for (let px = 0; px < 16; px++) {
            const wx = gx * 16 + px;
            const wy = gy * 16 + py;
            const pRand = hash2(wx, wy, 3);
            const pRand2 = hash2(wx >> 1, wy >> 1, 7);
            const isCellGrid = px === 0 || py === 0;
            let r = 46, g = 58, b = 48;

            if (biome === 'overworld') {
              // 主世界：自然苔藓草地 + 淡泥土/鹅卵石斑点 + 低对比工程格线
              const grassShade = 0.86 + tileRand * 0.14 + (pRand - 0.5) * 0.16;
              r = 66 * grassShade;
              g = 104 * grassShade;
              b = 58 * grassShade;
              if (pRand2 > 0.84) {
                r += 10; g += 18; b += 6;
              } else if (pRand < 0.08) {
                r = 82 * grassShade; g = 74 * grassShade; b = 60 * grassShade;
              }
              if (isCellGrid) { r *= 0.88; g *= 0.90; b *= 0.88; }
              if (isChunkEdge) { r = r * 1.18 + 12; g = g * 1.22 + 16; b = b * 1.14 + 8; }
            } else if (biome === 'nether') {
              // 下界：暗红地狱岩 + 深玄武岩裂纹 + 炽热岩浆脉络微光
              const nShade = 0.82 + tileRand * 0.18 + (pRand - 0.5) * 0.24;
              r = 96 * nShade;
              g = 40 * nShade;
              b = 38 * nShade;
              if (pRand2 > 0.86 && pRand > 0.65) {
                r = 185; g = 86; b = 32;
              } else if (pRand < 0.14) {
                r = 56 * nShade; g = 26 * nShade; b = 28 * nShade;
              }
              if (isCellGrid) { r *= 0.84; g *= 0.82; b *= 0.82; }
              if (isChunkEdge) { r = r * 1.3 + 26; g = g * 1.18 + 10; b = b * 1.05 + 6; }
            } else if (biome === 'garden') {
              // 花园：永久正午明媚翡翠草坪 + 棋盘式修剪草纹 + 零星野花点缀
              const checker = ((gx + gy) & 1) ? 1.04 : 0.96;
              const gShade = (0.90 + tileRand * 0.12 + (pRand - 0.5) * 0.14) * checker;
              r = 88 * gShade;
              g = 148 * gShade;
              b = 76 * gShade;
              if (pRand2 > 0.86) { r += 14; g += 22; b += 10; }
              if (px > 3 && px < 13 && py > 3 && py < 13 && hash2(wx, wy, 99) > 0.9965) {
                const fc = hash2(gx, gy, 53);
                if (fc < 0.35) { r = 246; g = 222; b = 96; }
                else if (fc < 0.7) { r = 244; g = 166; b = 192; }
                else { r = 245; g = 250; b = 255; }
              }
              if (isCellGrid) { r *= 0.91; g *= 0.93; b *= 0.91; }
              if (isChunkEdge) { r = r * 1.16 + 14; g = g * 1.18 + 18; b = b * 1.12 + 10; }
            } else if (biome === 'end') {
              // 末地：淡米黄末地石多孔纹理 + 淡紫虚空区块线
              const eShade = 0.88 + tileRand * 0.12 + (pRand - 0.5) * 0.18;
              r = 186 * eShade;
              g = 182 * eShade;
              b = 132 * eShade;
              if (pRand < 0.12) { r *= 0.78; g *= 0.77; b *= 0.74; }
              if (isCellGrid) { r *= 0.91; g *= 0.90; b *= 0.89; }
              if (isChunkEdge) { r = r * 0.95 + 16; g = g * 0.88 + 8; b = b * 1.12 + 24; }
            } else {
              // 月球：银灰月壤 + 环形山微坑纹理
              const mShade = 0.85 + tileRand * 0.16 + (pRand - 0.5) * 0.2;
              r = 112 * mShade;
              g = 116 * mShade;
              b = 126 * mShade;
              if (pRand2 < 0.16) { r *= 0.78; g *= 0.79; b *= 0.82; }
              if (isCellGrid) { r *= 0.88; g *= 0.89; b *= 0.90; }
              if (isChunkEdge) { r = r * 1.2 + 12; g = g * 1.22 + 14; b = b * 1.28 + 18; }
            }

            const di = (wy * 256 + wx) * 4;
            dst[di] = max(0, min(255, round(r)));
            dst[di + 1] = max(0, min(255, round(g)));
            dst[di + 2] = max(0, min(255, round(b)));
            dst[di + 3] = 255;
          }
        }
      }
    }
  }

  return dst;
}
