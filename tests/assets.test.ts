import { describe, expect, it } from 'vitest';
import { MACHINES } from '../src/data/machines';
import manifest from '../public/assets/gt5u/manifest.json';

// 通过 Vite 的 import.meta.glob 枚举磁盘上的真实 png 文件，无需依赖 @types/node
const pngFiles = new Set(
  Object.keys(import.meta.glob('../public/assets/gt5u/*.png')).map(p => p.split('/').pop()!),
);

describe('GT5U 素材', () => {
  it('manifest 引用的文件都存在', () => {
    const missing: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') {
        if (v.endsWith('.png') && !pngFiles.has(v)) missing.push(v);
        return;
      }
      if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
    };
    walk(manifest);
    expect(missing).toEqual([]);
  });

  it('所有机器（除自有中枢与原版石炉）都有 GT 机壳或覆盖层', () => {
    const machines = manifest.machines as Record<string, { casing: string; front: string | null }>;
    const multiblocks = manifest.multiblocks as Record<string, { all: string | null; body?: string | null }>;
    const missing = MACHINES
      .filter(m => m.id !== 'hub' && m.id !== 'stone_furnace')
      .filter(m => !machines[m.id] && !multiblocks[m.id])
      .map(m => m.id);
    expect(missing).toEqual([]);
  });

  it('青铜 / 青铜砖 / 钢 / LV 机壳齐全', () => {
    const casings = manifest.casings as Record<string, { side: string | null; top: string | null }>;
    for (const id of ['bronze', 'bronze_bricks', 'steel', 'lv']) {
      expect(casings[id]?.side, id).toBeTruthy();
      expect(casings[id]?.top, id).toBeTruthy();
    }
  });

  it('焦炉使用焦炉砖，砖高炉使用耐火砖', () => {
    expect(manifest.multiblocks.coke_oven.body).toBe('mb_coke_body.png');
    expect(manifest.multiblocks.brick_blast_furnace.body).toBe('mb_densebricks.png');
  });

  it('物品形状齐全（锭/板/粉/矿石）', () => {
    const shapes = manifest.shapes as Record<string, string>;
    for (const k of ['ingot', 'plate', 'dust', 'oreRaw']) {
      expect(shapes[k], k).toBeTruthy();
    }
  });
});
