// 从 public/assets/gt5u/ 合成单张 512×512 PNG 图集 (public/assets/gt5u/atlas.png)
// 并生成纯 UV 坐标表 (src/userscript/atlas-uv.ts，不含任何 Base64 图片)，供油猴 @resource 加载。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const assetsDir = path.resolve('public/assets/gt5u');
const manifestPath = path.join(assetsDir, 'manifest.json');
const outPng = path.join(assetsDir, 'atlas.png');
const outUvTs = path.resolve('src/userscript/atlas-uv.ts');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.workshop = JSON.parse(fs.readFileSync(path.join(assetsDir, 'workshop.json'), 'utf8'));
for (const { file, sha256 } of Object.values(manifest.workshop)) {
  const bytes = fs.readFileSync(path.join(assetsDir, file));
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('Unexpected workshop PNG: ' + file);
}
const layers = JSON.parse(fs.readFileSync(path.join(assetsDir, 'animation-layers.json'), 'utf8'));
for (const [id, faces] of Object.entries(layers.machines)) {
  Object.assign(manifest.machines[id] ??= { casing: 'lv' }, faces);
}
manifest.fields = layers.fields;
for (const [id, layersForController] of Object.entries(layers.controllers)) {
  Object.assign(manifest.multiblocks[id], layersForController);
}

const files = {};
const walk = (v) => {
  if (typeof v === 'string' && v.endsWith('.png')) {
    if (!files[v]) {
      const p = path.join(assetsDir, v);
      if (fs.existsSync(p)) {
        files[v] = 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
      }
    }
    return;
  }
  if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
};
walk(manifest);
walk(layers.aliases);
for (const [name, data] of Object.entries(layers.images)) files[name] = 'data:image/png;base64,' + data;
for (const [alias, file] of Object.entries(layers.aliases)) files[alias] = files[file];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();

const baked = await page.evaluate(async ({ manifest, files, timing }) => {
  const TILE = 16;
  const COLS = 32;
  const SIZE = TILE * COLS;

  const images = new Map();
  await Promise.all(Object.entries(files).map(([name, url]) => new Promise(resolve => {
    const img = new Image();
    img.onload = () => { images.set(name, img); resolve(); };
    img.onerror = () => resolve();
    img.src = url;
  })));

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const uv = {};
  const animations = {};
  let slot = 0;

  const rect = (c, x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const px = (c, x, y, color) => { c.fillStyle = color; c.fillRect(x, y, 1, 1); };
  const hash = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  const rng = (seed) => {
    let a = seed;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const drawTileFrame = (c, img, frame = 0) => {
    const sw = img.naturalWidth || TILE;
    const sh = img.naturalHeight || TILE;
    if (sh > sw && sw > 0) {
      const frames = Math.max(1, Math.floor(sh / sw));
      const sy = (frame % frames) * sw;
      c.drawImage(img, 0, sy, sw, sw, 0, 0, TILE, TILE);
    } else {
      c.drawImage(img, 0, 0, TILE, TILE);
    }
  };
  const img = (name) => (name ? (images.get(name) ?? null) : null);

  const place = (key, draw) => {
    if (slot >= COLS * COLS) throw Error('Atlas overflow at ' + key);
    const col = slot % COLS;
    const row = Math.floor(slot / COLS);
    ctx.save();
    ctx.translate(col * TILE, row * TILE);
    ctx.clearRect(0, 0, TILE, TILE);
    draw(ctx);
    ctx.restore();
    const inset = 0.5;
    uv[key] = [
      +((col * TILE + inset) / SIZE).toFixed(6),
      +((row * TILE + inset) / SIZE).toFixed(6),
      +(((col + 1) * TILE - inset) / SIZE).toFixed(6),
      +(((row + 1) * TILE - inset) / SIZE).toFixed(6),
    ];
    slot++;
  };

  const placeImage = (key, im) => { if (im) place(key, c => drawTileFrame(c, im)); };
  const placeLayered = (key, base, ov, fb, frame = 0) => {
    place(key, c => {
      if (base) drawTileFrame(c, base, 0);
      else rect(c, 0, 0, TILE, TILE, fb);
      if (ov) drawTileFrame(c, ov, frame);
    });
  };

  // 1. Base utility tiles
  place('__white', c => rect(c, 0, 0, 16, 16, '#ffffff'));
  place('platform_tile', c => {
    const r = rng(hash('platform_tile'));
    rect(c, 0, 0, 16, 16, '#242a33');
    for (let i = 0; i < 26; i++) px(c, Math.floor(r() * 16), Math.floor(r() * 16), r() > 0.5 ? '#2c3340' : '#1d222a');
    rect(c, 0, 0, 16, 1, '#39414f');
    rect(c, 0, 0, 1, 16, '#333b48');
    rect(c, 15, 0, 1, 16, '#191d24');
    rect(c, 0, 15, 16, 1, '#161a20');
    px(c, 2, 2, '#454e5e');
    px(c, 13, 2, '#3a4250');
  });
  place('bbf_chimney', c => {
    rect(c, 0, 0, 16, 16, '#2a201c');
    rect(c, 2, 2, 12, 12, '#120d0b');
    rect(c, 4, 4, 8, 8, '#080605');
  });
  place('bbf_chimney_active', c => {
    rect(c, 0, 0, 16, 16, '#3a2218');
    rect(c, 2, 2, 12, 12, '#9a3610');
    rect(c, 4, 4, 8, 8, '#e87820');
    rect(c, 6, 6, 4, 4, '#ffd058');
  });

  // 2. Casings
  for (const [id, c] of Object.entries(manifest.casings)) {
    if (id === 'tank') {
      placeLayered(`casing:${id}:side`, null, img(c.side), '#2c3948');
      placeLayered(`casing:${id}:top`, null, img(c.top), '#2c3948');
    } else {
      placeImage(`casing:${id}:side`, img(c.side));
      placeImage(`casing:${id}:top`, img(c.top));
    }
  }

  // The unsuffixed tile is the factory's live GPU slot. Numbered frames stay immutable.
  function face(key, base, name, glowName, fallback) {
    const overlay = img(name), glow = img(glowName);
    const strip = [overlay, glow].find(i => i && i.height > i.width);
    const draw = (target, frame) => place(target, c => {
      if (fallback) rect(c, 0, 0, TILE, TILE, fallback);
      if (base) drawTileFrame(c, base);
      if (overlay) drawTileFrame(c, overlay, frame);
      if (glow) {
        c.filter = 'brightness(125%)';
        drawTileFrame(c, glow, frame);
      }
    });
    draw(key, 0);
    if (!strip) return;
    const count = strip.height / strip.width;
    const meta = timing[name] ?? timing[glowName];
    if (!meta || !Number.isInteger(count)) throw Error('Missing strip metadata: ' + key);
    if (timing[name] && timing[glowName] && JSON.stringify(timing[name]) !== JSON.stringify(timing[glowName])) {
      throw Error('Incompatible glow timing: ' + key);
    }
    animations[key] = { count, ticks: meta.frametime ?? 1, frames: meta.frames };
    for (let f = 0; f < count; f++) draw(key + ':' + f, f);
  }

  // 3. Machines
  for (const [id, mg] of Object.entries(manifest.machines)) {
    const casingSide = img(manifest.casings[mg.casing]?.side);
    const casingTop = img(manifest.casings[mg.casing]?.top);
    for (const side of ['side', 'front', 'top']) {
      const base = side === 'top' ? casingTop : casingSide;
      const bg = side !== 'top' && mg.casing === 'tank' ? '#2c3948' : base ? null : '#6b6b72';
      const key = 'm:' + id + ':' + side;
      face(key, base, mg[side], mg[side + 'Glow'], bg);
      const active = side + 'Active';
      if (mg[active] || mg[active + 'Glow']) face(key + ':active', base, mg[active] ?? mg[side], mg[active + 'Glow'], bg);
    }
    uv[`m:${id}:item`] = uv[`m:${id}:front`];
  }

  // 4. Multiblocks
  for (const [id, mb] of Object.entries(manifest.multiblocks)) {
    const all = img(mb.all);
    const ov = img(mb.overlay ?? null);
    const active = img(mb.active ?? null);
    const body = img(mb.body ?? null);
    const coil = img(mb.coil ?? null);

    if (id === 'gt_rc_tank') {
      placeLayered(`mb:${id}:body`, null, body ?? all, '#2b3846');
      place(`mb:${id}:ctrl`, c => { rect(c, 0, 0, 16, 16, '#2b3846'); if (all) drawTileFrame(c, all, 0); if (ov) drawTileFrame(c, ov, 0); });
    } else {
      placeLayered(`mb:${id}:body`, body ?? all, null, '#8a5a44');
      placeLayered(`mb:${id}:ctrl`, all ?? body, ov, '#8a5a44');
    }
    if (active) face(`mb:${id}:ctrl:active`, all ?? body, mb.active, mb.glow);
    if (coil) placeImage(`mb:${id}:coil`, coil);
    if (mb.top) placeImage(`mb:${id}:top`, img(mb.top));
  }

  // 5. Vanilla double chest & pipes
  for (const [k, v] of Object.entries(manifest.vanilla ?? {})) {
    if (typeof v === 'string') placeImage(`vanilla:${k}`, img(v));
  }
  for (const [k, v] of Object.entries(manifest.pipes)) {
    const im = img(v);
    if (!im) continue;
    place(`pipe:${k}`, c => {
      drawTileFrame(c, im);
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fillRect(0, 0, TILE, TILE);
    });
  }

  for (const [id, name] of Object.entries(manifest.fields)) face('mc:' + id, null, name);
  // Keep old slots stable. ModelChest and ModelLargeChest are UV nets, not block faces.
  for (const [id, { file }] of Object.entries(manifest.workshop)) {
    const source = img(file);
    if (!source) throw Error('Unreadable workshop texture ' + file);
    const tile = (part, x, y, w, h) => place('wood:' + id + part,
      c => c.drawImage(source, x, y, w, h, 0, 0, TILE, TILE));
    if (id.includes(':')) {
      tile('', 0, 0, 16, 16);
      continue;
    }
    const halves = id === 'largeChest' ? 2 : 1;
    const width = halves === 2 ? 30 : 14;
    const segment = width / halves;
    for (let i = 0; i < halves; i++) {
      const x = 14 + i * segment;
      tile(':top' + i, x, 0, segment, 14);
      tile(':lid' + i, x, 14, segment, 5);
      tile(':front' + i, x, 34, segment, 9);
      tile(':rearLid' + i, x + 14 + width, 14, segment, 5);
      tile(':back' + i, x + 14 + width, 34, segment, 9);
    }
    tile(':lidSide', 0, 14, 14, 5);
    tile(':side', 0, 34, 14, 9);
    tile(':lock', 1, 1, 2, 4);
    tile(':lockSide', 0, 1, 1, 4);
    tile(':lockTop', 1, 0, 2, 1);
    // Keep the catalog's generic face lookups valid without allocating duplicate slots.
    const machine = 'm:' + id + ':';
    for (const face of ['top', 'side', 'front']) {
      uv[machine + face] ??= uv['wood:' + id + ':' + face + (face === 'side' ? '' : '0')];
    }
    uv[machine + 'item'] ??= uv[machine + 'front'];
  }
  return { size: SIZE, tileSize: TILE, cols: COLS, slots: slot, uv, animations, dataUrl: canvas.toDataURL('image/png') };
}, { manifest, files, timing: layers.timing });

await browser.close();

// Write raw PNG file to BOTH atlas.png and immutable content-addressed atlas.<hash>.png
const pngBuf = Buffer.from(baked.dataUrl.split(',')[1], 'base64');
const hash = crypto.createHash('sha256').update(pngBuf).digest('hex').slice(0, 10);
fs.writeFileSync(outPng, pngBuf);
// Previous releases still reference their immutable atlas hashes.
const hashedPng = path.join(assetsDir, `atlas.${hash}.png`);
fs.writeFileSync(hashedPng, pngBuf);

// Write pure UV metadata (no base64!) to src/userscript/atlas-uv.ts
const uvTs = `// 自动生成文件（scripts/build-atlas-png.mjs）：托管图集 atlas.png 的 UV 坐标表（无内联图片）
export interface AtlasUvMeta {
  hash: string;
  size: number;
  tileSize: number;
  cols: number;
  usedSlots: number;
  animations: Record<string, { count: number; ticks: number; frames?: number[] }>;
  uv: Record<string, [number, number, number, number]>;
}

export const ATLAS_UV: AtlasUvMeta = {
  hash: ${JSON.stringify(hash)},
  size: ${baked.size},
  tileSize: ${baked.tileSize},
  cols: ${baked.cols},
  usedSlots: ${baked.slots},
  animations: ${JSON.stringify(baked.animations)},
  uv: ${JSON.stringify(baked.uv)},
};
`;
fs.writeFileSync(outUvTs, uvTs, 'utf8');

console.log(`Generated ${outPng} (${(pngBuf.length / 1024).toFixed(1)} KB, ${baked.slots} tiles) + ${outUvTs} (${(uvTs.length / 1024).toFixed(1)} KB)`);
