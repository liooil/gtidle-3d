import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { bakeGroundPixels } from '../src/render/ground';
import { Renderer } from '../src/render/renderer';
import { computePaths3D } from '../src/core/routing';
import { createNode } from '../src/core/types';

// SHA-256 of RGBA8 readPixels from the 256x256 ground textures in ad2a250 (Edge).
const baseline = {
  'classic-overworld': '67e8a3538a5e9467838ee2e8e930bb917b2100531445443812ec97b34c44cd82',
  'classic-nether': 'e1dcd604baefe4f734f646f1ae15baebe46c9d9ac5104508bec1633181c296b3',
  'classic-garden': '52bfc45b21f02cac84fcebf47f06d99622726799c5c774ae7dadcd8d98d1754e',
  'classic-end': '501261530b78568a5895f3bf5890d22c1d12fc4a5b8d01495f18700c1b699c4f',
  'classic-moon': '08e07b75798a49edb030853c9ddb8c5de5520c2fa2c060a0f299e45eacf83c2b',
  'ae-overworld': 'eb16c9d8902485ca26d79ba5712ec59b531ad46aa1a151429dc31d915b20b838',
  'ae-nether': '69143419cc1588a8d6388e801957b89fcb65dd9f9b73b08a8973d9c78d97a6ca',
  'ae-garden': '2027a8461453bfc8487954c975f5e144c6e4672ef4620c3630f9207cef4c0524',
  'ae-end': 'eb16c9d8902485ca26d79ba5712ec59b531ad46aa1a151429dc31d915b20b838',
  'ae-moon': 'eb16c9d8902485ca26d79ba5712ec59b531ad46aa1a151429dc31d915b20b838',
  'endfield-overworld': '67e67174056557de428e03da287403f6e5978474540cc547217749f025a474fa',
  'endfield-nether': '012ea92f56fff5340d790a4da905ca8f718075bda90073f7b6063a72d0c3c95d',
  'endfield-garden': 'bba671a488f48ad8a9f2b82f561a8eac3add89c712213c1af356dfc8f53e18da',
  'endfield-end': '67e67174056557de428e03da287403f6e5978474540cc547217749f025a474fa',
  'endfield-moon': '67e67174056557de428e03da287403f6e5978474540cc547217749f025a474fa'
};

describe('ground texture reuse', () => {
  it.each(Object.entries(baseline))('preserves every channel of %s', (key, hash) => {
    const [theme, biome] = key.split('-');
    const pixels = bakeGroundPixels(theme, biome);
    expect(pixels.length).toBe(256 * 256 * 4);
    expect(createHash('sha256').update(pixels).digest('hex')).toBe(hash);
  });

  function makeRenderer() {
    return Object.assign(Object.create(Renderer.prototype), {
      theme: 'classic', dimBiome: 'overworld', grounds: new Map(),
      gl: { clearColor: vi.fn(), isContextLost: () => false, deleteTexture: vi.fn(), bindTexture: vi.fn() },
      bakeChunkTexture: vi.fn((theme, biome) => ({ theme, biome })),
    });
  }

  it('prepares the alternate biome without switching and reuses it across garden IDs', () => {
    const r = makeRenderer();
    const home = r.chunkTex = r.groundFor('overworld');
    r.warmGround('garden');
    expect(r.chunkTex).toBe(home);
    expect(r.dimBiome).toBe('overworld');
    r.groundSig = r.shadowSig = 'old';
    r.setDimension('garden2');
    expect([r.chunkTex, r.groundSig, r.shadowSig]).toEqual([null, '', '']);
    const garden = r.groundFor(r.dimBiome);
    expect(garden).not.toBe(home);
    r.setTheme('ae');
    expect(r.groundFor(r.dimBiome)).not.toBe(garden);
    r.groundSig = r.shadowSig = 'old';
    r.setTheme('classic');
    expect([r.groundSig, r.shadowSig]).toEqual(['', '']);
    expect(r.groundFor(r.dimBiome)).toBe(garden);
    r.setDimension('overworld');
    expect(r.groundFor(r.dimBiome)).toBe(home);
    expect(r.bakeChunkTexture).toHaveBeenCalledTimes(3);
  });

  it('owns at most 15 textures per renderer and drops handles on disposal or loss', () => {
    const r = makeRenderer();
    for (let pass = 0; pass < 2; pass++) {
      for (const key of Object.keys(baseline)) {
        const [theme, biome] = key.split('-');
        r.setTheme(theme);
        r.setDimension(biome);
        r.chunkTex = r.groundFor(r.dimBiome);
      }
    }
    expect(r.bakeChunkTexture).toHaveBeenCalledTimes(15);
    const handles = new Set(r.grounds.values());
    r.disposeGroundTextures();
    expect(new Set(r.gl.deleteTexture.mock.calls.flat())).toEqual(handles);
    expect(r.chunkTex).toBeNull();
    expect(r.grounds.size).toBe(0);
    r.chunkTex = r.groundFor('moon');
    expect(handles.has(r.chunkTex)).toBe(false);
    r.gl.isContextLost = () => true;
    r.disposeGroundTextures();
    expect(r.gl.deleteTexture).toHaveBeenCalledTimes(15);
    expect(r.grounds.size).toBe(0);
    expect(r.chunkTex).toBeNull();
  });
});

it('preserves ad2a250 paths and metrics for crossing routes after local Math binding', () => {
  const nodes = Array.from({ length: 20 }, (_, i) =>
    createNode('n' + i, i % 2 ? 'chest' : 'furnace', (i % 5) * 3 - 6, Math.floor(i / 5) * 4 - 6));
  const wires = nodes.map((a, i) => ({
    id: 'p' + i, a: a.id, b: nodes[19 - i].id,
    medium: ['power', 'item', 'fluid'][i % 3], material: 'pipe', level: 0,
  }));
  const result = computePaths3D({ chunks: ['0,0'], nodes, wires });
  expect(createHash('sha256').update(JSON.stringify(result)).digest('hex'))
    .toBe('939e725def08b4907b2e026bd33dd5098e37366f4595a58a9e7ceb729c3b6578');
});
