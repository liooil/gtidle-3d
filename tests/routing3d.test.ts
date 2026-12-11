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
});
