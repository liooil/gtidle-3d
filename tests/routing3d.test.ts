import { describe, expect, it } from 'vitest';
import { computePaths3D, walkVoxels } from '../src/sim/routing';
import { createGameState, newMachine, type GameState } from '../src/sim/state';

function makeEmptyState(): GameState {
  const s = createGameState();
  s.machines = [];
  s.wires = [];
  return s;
}

describe('真 3D 体素布线与体积碰撞求解', () => {
  it('十字交叉的两条独立管线必须 3D 避撞（自动起桥/下穿），0 碰撞且不穿机器', () => {
    const s = makeEmptyState();
    // 水平对：m1(2,5) -> m2(8,5)；垂直对：m3(5,2) -> m4(5,8)，十字正交必相交于 (5,5)
    // 中间再塞两堵机器墙迫使二者必须在 z 轴分高下
    s.machines.push(
      newMachine('m1', 'chest', 2, 5),
      newMachine('m2', 'chest', 8, 5),
      newMachine('m3', 'chest', 5, 2),
      newMachine('m4', 'chest', 5, 8),
      // 围墙把 (5,5) 周边收窄成十字通道
      newMachine('w1', 'stone_furnace', 4, 4),
      newMachine('w2', 'stone_furnace', 6, 4),
      newMachine('w3', 'stone_furnace', 4, 6),
      newMachine('w4', 'stone_furnace', 6, 6),
    );
    s.wires.push(
      { id: 'wA', a: 'm1', b: 'm2', medium: 'item', material: 'item_pipe', level: 0 },
      { id: 'wB', a: 'm3', b: 'm4', medium: 'fluid', material: 'steam_pipe', level: 0 },
    );

    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    expect(metrics.fallbackWires).toBe(0);

    // 验证没有任何管线体素穿入机器 3D 刚体
    const machineVoxels = new Set(s.machines.map(m => `${m.x},${m.y},0`));
    const vA = new Set<string>();
    const vB = new Set<string>();
    walkVoxels(paths['wA'], (x, y, z) => {
      const k = `${x},${y},${z}`;
      expect(machineVoxels.has(k), `wA 穿透机器 ${k}`).toBe(false);
      vA.add(k);
    });
    walkVoxels(paths['wB'], (x, y, z) => {
      const k = `${x},${y},${z}`;
      expect(machineVoxels.has(k), `wB 穿透机器 ${k}`).toBe(false);
      expect(vA.has(k), `wB 与 wA 在 ${k} 发生 3D 碰撞`).toBe(false);
      vB.add(k);
    });
    expect(vA.size).toBeGreaterThan(0);
    expect(vB.size).toBeGreaterThan(0);
  });

  it('被一堵机器墙完全隔断时，管线能沿 z 轴翻越屋顶或走地板夹层绕过（不穿墙）', () => {
    const s = makeEmptyState();
    s.machines.push(
      newMachine('src', 'chest', 2, 5),
      newMachine('dst', 'chest', 6, 5),
    );
    // 在 x=4 处竖一排高 1 格的连续机器墙 (y=0..10)
    for (let y = 0; y <= 10; y++) {
      s.machines.push(newMachine(`wall_${y}`, 'stone_furnace', 4, y));
    }
    s.wires.push({ id: 'w1', a: 'src', b: 'dst', medium: 'item', material: 'item_pipe', level: 0 });

    const { paths, metrics } = computePaths3D(s);
    expect(metrics.collisions).toBe(0);
    expect(metrics.elevatedWires).toBe(1);

    // 确认在 x=4 处 z 绝不等于 0（要么 z>=1 翻越墙顶，要么 z<=-1 从地下穿过）
    let crossedWall = false;
    walkVoxels(paths['w1'], (x, y, z) => {
      if (x === 4 && y >= 0 && y <= 10) {
        expect(z).not.toBe(0);
        crossedWall = true;
      }
    });
    expect(crossedWall).toBe(true);
  });

  it('夹层管线（level = -1）优先走 z = -1，且不会与另一条独立夹层管线重叠碰撞', () => {
    const s = makeEmptyState();
    s.machines.push(
      newMachine('a1', 'chest', 2, 5),
      newMachine('a2', 'chest', 8, 5),
      newMachine('b1', 'chest', 5, 2),
      newMachine('b2', 'chest', 5, 8),
    );
    s.wires.push(
      { id: 'u1', a: 'a1', b: 'a2', medium: 'fluid', material: 'steam_pipe', level: -1 },
      { id: 'u2', a: 'b1', b: 'b2', medium: 'item', material: 'item_pipe', level: -1 },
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
