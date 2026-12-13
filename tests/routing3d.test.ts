import { describe, expect, it } from 'vitest';
import { computePaths3D, walkVoxels } from '../src/core/routing';
import { createNode, type SceneData } from '../src/core/types';

function makeEmptyScene(): SceneData {
  return { chunks: ['0,0'], nodes: [], wires: [] };
}

describe('真 3D 体素布线与体积碰撞求解', () => {
  it('十字交叉的两条独立管线必须 3D 避撞（自动起桥/下穿），0 碰撞且不穿机器', () => {
    const s = makeEmptyScene();
    s.nodes.push(
      createNode('m1', 'chest', 2, 5),
      createNode('m2', 'chest', 8, 5),
      createNode('m3', 'chest', 5, 2),
      createNode('m4', 'chest', 5, 8),
      createNode('w1', 'furnace', 4, 4),
      createNode('w2', 'furnace', 6, 4),
      createNode('w3', 'furnace', 4, 6),
      createNode('w4', 'furnace', 6, 6),
    );
    s.wires.push(
      { id: 'wA', a: 'm1', b: 'm2', medium: 'item', material: 'itemPipe', level: 0 },
      { id: 'wB', a: 'm3', b: 'm4', medium: 'fluid', material: 'pipe', level: 0 },
    );

    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    expect(metrics.fallbackWires).toBe(0);

    const machineVoxels = new Set(s.nodes.map(m => `${m.x},${m.y},0`));
    const vA = new Set<string>();
    walkVoxels(paths['wA'], (x, y, z) => {
      const k = `${x},${y},${z}`;
      expect(machineVoxels.has(k), `wA 穿透机器 ${k}`).toBe(false);
      vA.add(k);
    });
    walkVoxels(paths['wB'], (x, y, z) => {
      const k = `${x},${y},${z}`;
      expect(machineVoxels.has(k), `wB 穿透机器 ${k}`).toBe(false);
      expect(vA.has(k), `wB 与 wA 在 ${k} 发生 3D 碰撞`).toBe(false);
    });
    expect(vA.size).toBeGreaterThan(0);
  });

  it('被机器墙隔断时，管线沿 z 轴翻越或走夹层绕过（绝不穿墙）', () => {
    const s = makeEmptyScene();
    s.nodes.push(
      createNode('src', 'chest', 2, 5),
      createNode('dst', 'chest', 6, 5),
    );
    for (let y = 0; y <= 10; y++) {
      s.nodes.push(createNode(`wall_${y}`, 'furnace', 4, y));
    }
    s.wires.push({ id: 'w1', a: 'src', b: 'dst', medium: 'item', material: 'itemPipe', level: 0 });

    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    expect(metrics.elevatedWires).toBe(1);

    let crossedWall = false;
    walkVoxels(paths['w1'], (x, y, z) => {
      if (x === 4 && y >= 0 && y <= 10) {
        expect(z).not.toBe(0);
        crossedWall = true;
      }
    });
    expect(crossedWall).toBe(true);
  });

  it('夹层管线（level = -1）优先走地下，且两条独立夹层管线不碰撞', () => {
    const s = makeEmptyScene();
    s.nodes.push(
      createNode('a1', 'chest', 2, 5),
      createNode('a2', 'chest', 8, 5),
      createNode('b1', 'chest', 5, 2),
      createNode('b2', 'chest', 5, 8),
    );
    s.wires.push(
      { id: 'u1', a: 'a1', b: 'a2', medium: 'fluid', material: 'pipe', level: -1 },
      { id: 'u2', a: 'b1', b: 'b2', medium: 'item', material: 'itemPipe', level: -1 },
    );

    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    const seen = new Set<string>();
    let hasUnderground = false;
    for (const id of ['u1', 'u2']) {
      walkVoxels(paths[id], (x, y, z) => {
        if (z < 0) hasUnderground = true;
        const k = `${x},${y},${z}`;
        expect(seen.has(k), `地下管线冲突 ${k}`).toBe(false);
        seen.add(k);
      });
    }
    expect(hasUnderground).toBe(true);
  });

  it('工业介质默认分层（电缆 z=-1、物品 z=0、流体 z=1）且不同种流体绝不混管', () => {
    const s = makeEmptyScene();
    s.nodes.push(
      createNode('chem', 'lvChemicalReactor', 5, 5),
      createNode('tO2', 'glassTank', 1, 5),
      createNode('tAcid', 'glassTank', 9, 5),
      createNode('bat', 'batteryBuffer4by4LV', 5, 1),
      createNode('box', 'chest', 5, 9),
    );
    s.wires.push(
      { id: 'wPow', a: 'bat', b: 'chem', medium: 'power', material: 'tinWire4' },
      { id: 'wItem', a: 'chem', b: 'box', medium: 'item', material: 'itemPipe' },
      { id: 'wO2', a: 'chem', b: 'tO2', medium: 'fluid', fluid: 'oxygen', material: 'pipe' },
      { id: 'wAcid', a: 'chem', b: 'tAcid', medium: 'fluid', fluid: 'sulfuricAcid', material: 'pipe' },
    );
    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);

    const zs = (id: string) => {
      const out: number[] = [];
      walkVoxels(paths[id], (_x, _y, z) => out.push(z));
      return out;
    };
    expect(zs('wPow').some(z => z === -1)).toBe(true);
    expect(zs('wItem').some(z => z === 0)).toBe(true);
    // 两条同机异种流体管都在上方管廊（其中一条占顶面 z=1，另一条自动错层 z=1/2 或旁侧出管，绝不混管）
    expect(zs('wO2').some(z => z >= 1) || zs('wAcid').some(z => z >= 1)).toBe(true);
    expect(zs('wAcid').some(z => z === 1)).toBe(true);

    // 同一台化学反应器发出的两种不同流体，路径体素完全不相交（0 混管）
    const o2Set = new Set<string>();
    walkVoxels(paths['wO2'], (x, y, z) => o2Set.add(`${x},${y},${z}`));
    walkVoxels(paths['wAcid'], (x, y, z) => {
      expect(o2Set.has(`${x},${y},${z}`), `异种流体混管于 ${x},${y},${z}`).toBe(false);
    });
  });

  it('同源物品管允许 T 型共享干线，不同源但平行经过的物品管严格避撞', () => {
    const s = makeEmptyScene();
    s.nodes.push(
      createNode('srcA', 'chest', 1, 5),
      createNode('dstA1', 'furnace', 7, 5),
      createNode('dstA2', 'furnace', 9, 5),
      createNode('srcB', 'chest', 4, 2),
      createNode('dstB', 'furnace', 4, 8),
    );
    s.wires.push(
      { id: 'a1', a: 'srcA', b: 'dstA1', medium: 'item', material: 'itemPipe' },
      { id: 'a2', a: 'srcA', b: 'dstA2', medium: 'item', material: 'itemPipe' },
      { id: 'b1', a: 'srcB', b: 'dstB', medium: 'item', material: 'itemPipe' },
    );
    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    const aVoxels = new Set<string>();
    walkVoxels(paths['a1'], (x, y, z) => aVoxels.add(`${x},${y},${z}`));
    walkVoxels(paths['a2'], (x, y, z) => aVoxels.add(`${x},${y},${z}`));
    walkVoxels(paths['b1'], (x, y, z) => {
      expect(aVoxels.has(`${x},${y},${z}`), `不同源物品管碰撞于 ${x},${y},${z}`).toBe(false);
    });
  });
});
