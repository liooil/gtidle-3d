import { describe, expect, it } from 'vitest';
import { buildGtIdleScene, type GtIdleBoardGroup, type GtIdleSave } from '../src/gtidle/importer';
import {
  canMoveLiveNodes,
  liveCreateBoardGroup,
  liveEditBoardGroup,
  liveMoveNodes,
  liveRemoveBoardGroup,
  liveSetBatchPaused,
  liveUpdateBoardGroupMembers,
  type GtIdleLiveBridge,
} from '../src/userscript/bridge';
import { buildFloorZones, computeGroupBounds3D, findExactGroupForSelection } from '../src/userscript/groups';

function makeFakeBridge(): GtIdleLiveBridge {
  let uid = 100;
  const state: GtIdleSave = {
    devices: [
      { id: 'd1', type: 'assembler', dim: 'garden1', deployed: true, paused: false },
      { id: 'd2', type: 'lvChemicalReactor', dim: 'garden1', deployed: true, paused: false },
      { id: 'd3', type: 'mvKanthalBlastFurnace', dim: 'garden1', deployed: true, paused: true },
    ],
    containers: [
      { id: 'c1', type: 'chest', dim: 'garden1', deployed: true },
    ],
    edges: [],
    positions: {
      'connection:garden1:d1': { x: 0, y: 0, w: 240, h: 520 },
      'connection:garden1:d2': { x: 320, y: 0, w: 240, h: 520 },
      'connection:garden1:d3': { x: 640, y: 640, w: 280, h: 600 },
      'connection:garden1:c1': { x: 0, y: 640, w: 240, h: 520 },
    },
    boardGroups: [],
  };

  const bridge: GtIdleLiveBridge = {
    ui: { dim: 'garden1' },
    ITEMS: {
      assembler: { name: '组装机', device: true },
      lvChemicalReactor: { name: '化反', device: true },
      mvKanthalBlastFurnace: { name: '高炉', device: true },
      chest: { name: '木箱', container: true },
    },
    render: () => {},
    attempt: fn => fn(),
    Game: {
      state,
      node: id => (state.devices.find(d => d.id === id) ?? state.containers.find(c => c.id === id) ?? null) as Record<string, unknown> | null,
      connect: () => null,
      disconnect: () => null,
      save: () => null,
      createBoardGroup: (ids, name, color = '#65c7b6') => {
        if (ids.length < 2) throw new Error('至少需要 2 台');
        if ((state.boardGroups ?? []).some(g => g.members.some(m => ids.includes(m)))) {
          throw new Error('选中卡片已属于编组');
        }
        const g: GtIdleBoardGroup = { id: 'bg' + uid++, dim: bridge.ui.dim, name: name.trim(), color, members: [...ids] };
        state.boardGroups!.push(g);
        return g;
      },
      editBoardGroup: (id, name, color) => {
        const g = state.boardGroups!.find(x => x.id === id);
        if (!g) throw new Error('编组不存在');
        g.name = name.trim();
        g.color = color;
      },
      removeBoardGroup: id => {
        state.boardGroups = state.boardGroups!.filter(x => x.id !== id);
      },
      createNodeMovePreview: ids => (dx, dy) => {
        const idSet = new Set(ids);
        for (const id of ids) {
          const p = state.positions[`connection:garden1:${id}`];
          const tx = p.x + dx, ty = p.y + dy;
          for (const [k, op] of Object.entries(state.positions)) {
            const oid = k.replace('connection:garden1:', '');
            if (idSet.has(oid)) continue;
            if (tx < op.x + op.w && tx + p.w > op.x && ty < op.y + op.h && ty + p.h > op.y) {
              throw new Error('重叠');
            }
          }
        }
        return true;
      },
      moveNodes: (ids, dx, dy) => {
        bridge.Game.createNodeMovePreview!(ids)(dx, dy);
        for (const id of ids) {
          const p = state.positions[`connection:garden1:${id}`];
          p.x += dx;
          p.y += dy;
        }
      },
    },
  };
  return bridge;
}

describe('GTIdle 编组（boardGroups）3D 集成', () => {
  it('3D 地板工业分区框计算与拖拽预览偏移跟随', () => {
    const bridge = makeFakeBridge();
    const created = liveCreateBoardGroup(bridge, 'garden1', ['d1', 'd2', 'd3'], '化工一线', '#ad65c8');
    expect(created.ok).toBe(true);
    const scene = buildGtIdleScene(bridge.Game.state, 'garden1');
    const bounds = computeGroupBounds3D(scene, bridge.Game.state.boardGroups!);
    expect(bounds).toHaveLength(1);
    // d1(0,0,1x1), d2(2,0,1x1), d3(4,2,3x3) => x: 0..7, y: 0..5
    expect(bounds[0].x0).toBe(0);
    expect(bounds[0].x1).toBe(7);
    expect(bounds[0].y0).toBe(0);
    expect(bounds[0].y1).toBe(5);

    const zones = buildFloorZones(bounds, new Set(['d1', 'd2', 'd3']));
    expect(zones[0].selected).toBe(true);
    expect(zones[0].color[0]).toBeCloseTo(0xad / 255, 2);

    // 拖拽预览偏移 +3, +1
    const preview = new Map([['d1', { x: 3, y: 1 }], ['d2', { x: 5, y: 1 }], ['d3', { x: 7, y: 3 }]]);
    const movedBounds = computeGroupBounds3D(scene, bridge.Game.state.boardGroups!, preview);
    expect(movedBounds[0].x0).toBe(3);
    expect(movedBounds[0].y0).toBe(1);
  });

  it('创建 / 编辑 / 增减成员 / 批量启停 / 解散编组', () => {
    const bridge = makeFakeBridge();
    const r1 = liveCreateBoardGroup(bridge, 'garden1', ['d1', 'd2'], '聚乙烯', '#65c7b6');
    expect(r1.ok).toBe(true);
    const gid = r1.group!.id;

    const rEdit = liveEditBoardGroup(bridge, 'garden1', gid, '聚乙烯产线', '#3d9bd6');
    expect(rEdit.ok).toBe(true);
    expect(bridge.Game.state.boardGroups![0].name).toBe('聚乙烯产线');
    expect(bridge.Game.state.boardGroups![0].color).toBe('#3d9bd6');

    // 精确匹配选区
    expect(findExactGroupForSelection(bridge.Game.state.boardGroups!, new Set(['d1', 'd2']))?.id).toBe(gid);
    expect(findExactGroupForSelection(bridge.Game.state.boardGroups!, new Set(['d1', 'd2', 'c1']))).toBeNull();

    // 原子扩展成员（加入 c1）
    const rMem = liveUpdateBoardGroupMembers(bridge, 'garden1', gid, ['d1', 'd2', 'c1']);
    expect(rMem.ok).toBe(true);
    expect(rMem.group!.members).toEqual(['d1', 'd2', 'c1']);
    expect(rMem.group!.name).toBe('聚乙烯产线');

    // 批量暂停与批量启动（自动跳过容器 c1）
    const pRes = liveSetBatchPaused(bridge, ['d1', 'd2', 'c1'], true);
    expect(pRes).toEqual({ ok: true, changed: 2, totalDevices: 2 });
    expect(bridge.Game.state.devices[0].paused).toBe(true);
    const sRes = liveSetBatchPaused(bridge, ['d1', 'd2', 'd3'], false);
    expect(sRes).toEqual({ ok: true, changed: 3, totalDevices: 3 });

    // 解散编组
    expect(liveRemoveBoardGroup(bridge, 'garden1', rMem.group!.id).ok).toBe(true);
    expect(bridge.Game.state.boardGroups).toHaveLength(0);
  });

  it('整组平移校验与原子写回（撞组外卡片拦截，空位写回 160x320 步距）', () => {
    const bridge = makeFakeBridge();
    // d1(0,0) + d2(320,0) 向下移动 2 格 (+640px) 会撞到 c1(0,640)
    expect(canMoveLiveNodes(bridge, 'garden1', ['d1', 'd2'], 0, 2).ok).toBe(false);
    // 向上移动 -2 格 (-640px) 合法
    expect(canMoveLiveNodes(bridge, 'garden1', ['d1', 'd2'], 0, -2).ok).toBe(true);
    const moved = liveMoveNodes(bridge, 'garden1', ['d1', 'd2'], 1, -2);
    expect(moved.ok).toBe(true);
    expect(bridge.Game.state.positions['connection:garden1:d1'].x).toBe(160);
    expect(bridge.Game.state.positions['connection:garden1:d1'].y).toBe(-640);
    expect(bridge.Game.state.positions['connection:garden1:d2'].x).toBe(480);
    expect(bridge.Game.state.positions['connection:garden1:d2'].y).toBe(-640);
  });
});
