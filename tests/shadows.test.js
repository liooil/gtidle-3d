import { describe, expect, it, vi } from 'vitest';
import { createNode } from '../src/core/types';
import { modelFor } from '../src/core/multiblock';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';
import { Renderer } from '../src/render/renderer';
import { groundContacts, shadowTint } from '../src/render/shadows';
import { workshopFaces } from '../src/render/workshop';

function visual(type) {
  const spec = GTIDLE_SPECS[type];
  return { ...spec, tileKey: spec.modelKey ?? spec.tileKey };
}

describe('ground contacts', () => {
  it.each(['stencilTable', 'partBuilder', 'toolStation', 'cauldron'])('%s leaves the spaces between feet open', type => {
    const def = visual(type);
    for (const rot of [0, 1, 2, 3]) {
      const feet = groundContacts(def, rot);
      expect(feet).toHaveLength(4);
      const fronts = workshopFaces(def.tileKey, rot).filter(f => f.normal === 'y' && f.vertices[0][2] === 0);
      expect(fronts).toHaveLength(4);
      for (const { vertices } of fronts) {
        const x = Math.min(...vertices.map(p => p[0])) / 16;
        expect(feet).toContainEqual({ x, y: vertices[0][1] / 16 - .25, w: .25, d: .25 });
      }
    }
  });

  it('keeps the inset glass and crystal frames hollow', () => {
    expect(groundContacts(visual('glassTank'), 1)).toEqual([{ x: 2/16, y: 2/16, w: 12/16, d: 12/16, rim: 1/16 }]);
    expect(groundContacts(visual('crystalChest'), 2)).toEqual([{ x: 1/16, y: 1/16, w: 14/16, d: 14/16, rim: 1/16 }]);
  });

  it('swaps the double case exactly once and excludes lid and latch overhang', () => {
    const def = visual('largeChest');
    for (const rot of [0, 1, 2, 3]) {
      const [box] = groundContacts(def, rot);
      const base = workshopFaces(def.tileKey, rot).flatMap(f => f.vertices).filter(p => !p[2]);
      for (const [axis, start, length] of [[0, box.x, box.w], [1, box.y, box.d]]) {
        const values = base.map(p => p[axis] / 16);
        expect([start, start + length]).toEqual([Math.min(...values), Math.max(...values)]);
      }
    }
  });

  it('keeps one contact for solid bases and respects generic box dimensions', () => {
    for (const type of ['bench', 'assembler', 'oakDrawer4', 'patternChest', 'forestry_beehouse', 'smeltery', 'portal']) {
      const def = visual(type);
      expect(groundContacts(def, 1)).toEqual([{ x: 0, y: 0, w: def.w, d: def.d }]);
    }
    expect(groundContacts({ ...visual('oakDrawer4'), w: 2, d: 3 }, 1)).toEqual([{ x: 0, y: 0, w: 2, d: 3 }]);
  });

  it.each(['steamSeparator', 'steamPurifier', 'steamPresser', 'steamBlender'])('%s covers exactly the bottom cells', type => {
    const def = visual(type);
    const cells = modelFor(def).blocks.filter(b => !b.z).map(b => b.x + b.y * def.w);
    const rects = groundContacts(def, 0);
    expect(rects.length).toBeLessThan(cells.length);
    const covered = rects.flatMap(({ x, y, w, d }) => Array.from({ length: w*d }, (_, i) =>
      x + i%w + (y + Math.floor(i/w)) * def.w));
    expect(covered.sort()).toEqual(cells.sort());
  });

  it('caches one mesh, invalidates on rotation, model or extent changes and keeps geometry across themes', () => {
    const r = Object.assign(Object.create(Renderer.prototype), {
      theme: 'classic', gl: { clearColor: vi.fn() },
      upload: vi.fn((_, data, count) => ({ data, count })),
    });
    const node = createNode('same-id', 'largeChest', -3, 7);
    const sync = (def = visual(node.type)) => r.syncShadows([node], [def]);
    sync();
    const horizontal = r.shadows.data;
    sync();
    expect(r.upload).toHaveBeenCalledTimes(1);
    node.rot = 1;
    sync();
    expect(r.shadows.data).not.toEqual(horizontal);
    const vertical = r.shadows.data;
    for (const theme of ['ae', 'endfield', 'classic']) {
      r.setTheme(theme);
      sync();
      expect(r.shadows.data).toEqual(vertical);
      expect(shadowTint[theme][3]).toBeGreaterThan(0);
      expect(shadowTint[theme][3]).toBeLessThan(.5);
    }
    sync(visual('bench'));
    const unit = r.shadows.data;
    sync({ ...visual('bench'), w: 2 });
    expect(r.shadows.data).not.toEqual(unit);
    sync(visual('bench'));
    sync(visual('toolStation'));
    expect(r.shadows.count).toBe(4 * 6);
  });
});
