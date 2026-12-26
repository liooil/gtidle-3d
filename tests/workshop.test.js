import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';
import { workshopFaces, cropWorkshopUV, workshopLidHeight } from '../src/render/workshop';
import { ATLAS_UV } from '../src/userscript/atlas-uv';
import manifest from '../public/assets/gt5u/workshop.json';

const tier = ['copper', 'iron', 'steel', 'gold', 'diamond', 'crystal', 'obsidian', 'darkSteel', 'dirt'];
const chests = ['chest', 'largeChest', ...tier.map(t => t + 'Chest')];
const tables = ['toolStation', 'partBuilder', 'stencilTable'];
const model = (id, rot = 0) => workshopFaces(GTIDLE_SPECS[id].tileKey, rot);
const piece = (id, part, rot) => model(id, rot).find(f => f.tile.endsWith(':' + part));
function extent(faces, axis) {
  const values = faces.flatMap(f => f.vertices.map(p => p[axis]));
  return [Math.min(...values), Math.max(...values)];
}

describe('GTNH workshop material and geometry', () => {
  it('verifies source PNG bytes, dimensions and packed tiles', () => {
    for (const [key, asset] of Object.entries(manifest)) {
      const png = readFileSync('public/assets/gt5u/' + asset.file);
      expect(createHash('sha256').update(png).digest('hex'), key).toBe(asset.sha256);
      expect(png.readUint32BE(16)).toBe(key.includes(':') ? 16 : key === 'largeChest' ? 128 : 64);
      expect(png.readUint32BE(20)).toBe(key.includes(':') ? 16 : 64);
    }
    for (const id of [...chests, ...tables, 'patternChest', 'cauldron', 'glassTank', 'forestry_beehouse', 'bench']) {
      for (const rot of [0,1,2,3]) for (const f of model(id, rot)) {
        const uv = ATLAS_UV.uv[f.tile];
        expect(uv, f.tile).toBeDefined();
        expect(uv).not.toEqual(ATLAS_UV.uv.__white);
        const crop = cropWorkshopUV(uv, f.crop);
        expect(crop[0] >= uv[0] && crop[1] >= uv[1] && crop[2] <= uv[2]+1e-8 && crop[3] <= uv[3]+1e-8).toBe(true);
      }
    }
    expect(cropWorkshopUV([4,5,19,20], [12,4,4,12])).toEqual([16,9,19,20]);
    expect(workshopFaces('unrelated', 0)).toBeUndefined();
  });

  it('uses nine distinct IronChest model skins, including the host steel/silver match', () => {
    expect(new Set(tier.map(t => manifest[t+'Chest'].sha256)).size).toBe(9);
    expect(manifest.steelChest.path).toBe('assets/ironchest/textures/model/silverchest.png');
    for (const face of ['front0','side','top0','lid0','lock']) {
      const uvs = chests.map(id => ATLAS_UV.uv[piece(id, face).tile].join(','));
      expect(new Set(uvs).size).toBe(chests.length);
    }
  });

  it.each(chests)('%s has a recessed case and one centred, rotating latch', id => {
    const width = id === 'largeChest' ? 32 : 16;
    for (const rot of [0,1]) {
      const faces = model(id, rot);
      const lid = faces.filter(f => f.tile.includes(':top'));
      expect(extent(lid, rot)).toEqual([1,width-1]);
      expect(extent(lid, 1-rot)).toEqual([1,15]);
      expect(extent(lid, 2)).toEqual([14,14]);
      expect(workshopLidHeight(GTIDLE_SPECS[id].tileKey)).toBe(14/16);
      const latch = faces.filter(f => f.tile.endsWith(':lock'));
      expect(latch).toHaveLength(1);
      expect(extent(latch, rot)).toEqual([width/2-1,width/2+1]);
      expect(extent(latch, 1-rot)).toEqual([16,16]);
      expect(extent(latch, 2)).toEqual([6,10]);
      expect(piece(id, 'front0', rot).normal).toBe(rot ? 'x' : 'y');
      expect(piece(id, 'lock', rot+2)).toBeUndefined();
      expect(piece(id, 'back0', rot+2)).toBeDefined();
    }
  });

  it.each(tables)('%s uses a four-pixel slab on four corner legs', id => {
    const front = model(id).filter(f => f.normal === 'y');
    expect(extent([front[0]], 2)).toEqual([12,16]);
    expect(front.slice(1).map(f => f.vertices[0])).toEqual([[0,4,0],[0,16,0],[12,4,0],[12,16,0]]);
    expect(front[4].crop).toEqual([12,4,4,12]);
  });

  it('keeps distinct table, pattern storage, bee house, hollow cauldron and tank surfaces', () => {
    expect(extent(model('bench'), 2)).toEqual([0,16]);
    expect(extent(model('patternChest'), 2)).toEqual([0,14]);
    expect(manifest[piece('patternChest','top').tile.slice(5)].file).toBe('workshop/patternchest_top.png');
    expect(manifest[piece('forestry_beehouse','top').tile.slice(5)].file).toBe('workshop/beehouse.1.png');
    expect(extent([piece('cauldron','inner')], 2)).toEqual([4,4]);
    expect(extent([piece('cauldron','top')], 2)).toEqual([16,16]);
    expect([0,1,2].map(i => extent(model('glassTank'), i))).toEqual([[2,14],[2,14],[0,16]]);
  });
});
