import { describe, expect, it } from 'vitest';
import { computePaths3D } from '../src/core/routing';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';
import {
  buildGtIdleScene,
  CELL_PX_X,
  CELL_PX_Y,
  cellToPx,
  isGtIdleSave,
  pxToCell,
  type GtIdleSave,
} from '../src/gtidle/importer';
import { ATLAS_UV } from '../src/userscript/atlas-uv';

function makeSyntheticGtIdleSave(): GtIdleSave {
  return {
    version: 1,
    devices: [
      { id: 'd1', type: 'hpSolarBoiler', dim: 'overworld', deployed: true, status: '产汽' },
      { id: 'd2', type: 'turbine', dim: 'overworld', deployed: true, status: '发电' },
      { id: 'd3', type: 'batteryBuffer4by4LV', dim: 'overworld', deployed: true, energy: 10000, status: '待机' },
      { id: 'd4', type: 'assembler', dim: 'overworld', deployed: true, status: '运行', progress: 0.4 },
      { id: 'd5', type: 'brickBlast', dim: 'overworld', deployed: true, structureId: 'brickBlast', status: '运行' },
      { id: 'd6', type: 'mvKanthalBlastFurnace', dim: 'garden1', deployed: true, structureId: 'buildMVKanthalBlastFurnace', status: '运行' },
      { id: 'd7', type: 'cleanroom', dim: 'garden1', deployed: true, structureId: 'build_cleanroom', status: '运行' },
    ],
    containers: [
      { id: 'c1', type: 'largeChest', dim: 'overworld', deployed: true, inventory: { iron: 120, steel: 40 } },
      { id: 'c2', type: 'rcTank_iron_3x4', dim: 'overworld', deployed: true, fluids: { creosote: 50000 } },
    ],
    edges: [
      { id: 'e1', kind: 'pipe', material: 'bronzePipeMedium', from: 'd1', to: 'd2', flow: 1200, reverse: true },
      { id: 'e2', kind: 'wire', material: 'tinWire4', from: 'd2', to: 'd3', flow: 640, signedCurrent: -2 },
      { id: 'e3', kind: 'wire', material: 'tinWire4', from: 'd3', to: 'd4' },
      { id: 'e4', kind: 'item', material: 'itemPipe', from: 'c1', to: 'd4' },
      { id: 'e5', kind: 'item', material: 'itemPipe', from: 'd5', to: 'c1' },
      { id: 'e6', kind: 'pipe', material: 'pipe', from: 'd5', to: 'c2' },
    ],
    positions: {
      'connection:overworld:d1': { x: 0, y: 0, w: 240, h: 480 },
      'connection:overworld:d2': { x: 320, y: 0, w: 240, h: 480 },
      'connection:overworld:d3': { x: 640, y: 0, w: 240, h: 480 },
      'connection:overworld:d4': { x: 640, y: 640, w: 300, h: 600 },
      'connection:overworld:d5': { x: 320, y: 640, w: 300, h: 680 },
      'connection:overworld:c1': { x: 0, y: 640, w: 240, h: 480 },
      'connection:overworld:c2': { x: 320, y: 1920, w: 300, h: 680 },
      'connection:garden1:d6': { x: 0, y: 0, w: 300, h: 680 },
      'connection:garden1:d7': { x: 800, y: 0, w: 300, h: 680 },
    },
    boardBounds: { overworld: { left: -400, top: -400, right: 2000, bottom: 2400 } },
  };
}

function assertNoOverlap(scene: ReturnType<typeof buildGtIdleScene>): void {
  const occupied = new Set<string>();
  for (const m of scene.state.nodes) {
    const sp = scene.meta.get(m.id)!.spec;
    for (let dx = 0; dx < sp.w; dx++) {
      for (let dy = 0; dy < sp.d; dy++) {
        const k = `${m.x + dx},${m.y + dy}`;
        expect(occupied.has(k), `overlap at ${k} by ${m.id}`).toBe(false);
        occupied.add(k);
      }
    }
  }
}

describe('GTIdle 单一数据源确定性 2D↔3D 映射与图集校验', () => {
  it('固定 160×320 步距双向可逆且始终对齐 GTIdle 20px 栅格', () => {
    expect(CELL_PX_X % 20).toBe(0);
    expect(CELL_PX_Y % 20).toBe(0);
    for (const [gx, gy] of [[0, 0], [5, -3], [-8, 12], [22, 9]]) {
      const px = cellToPx(gx, gy);
      expect(Math.abs(px.x % 20)).toBe(0);
      expect(Math.abs(px.y % 20)).toBe(0);
      expect(pxToCell(px.x, px.y)).toEqual({ x: gx, y: gy });
    }
  });

  it('能以 GTIdle 为唯一数据源确定性映射 3D 坐标，新增边缘机器不引起其他机器坐标漂移', () => {
    const raw = makeSyntheticGtIdleSave();
    expect(isGtIdleSave(raw)).toBe(true);
    const sc1 = buildGtIdleScene(raw, 'overworld');
    expect(sc1.dims.map(d => d.id)).toEqual(['overworld', 'garden1']);
    expect(sc1.state.nodes.length).toBe(7);
    assertNoOverlap(sc1);

    const d4Before = sc1.state.nodes.find(n => n.id === 'd4')!;

    // 在最左上角新增一台机器，确认已有机器 d4 的 3D 坐标纹丝不动（零原点漂移）
    raw.devices.push({ id: 'd99', type: 'furnace', dim: 'overworld', deployed: true });
    raw.positions['connection:overworld:d99'] = { x: -320, y: -320, w: 240, h: 480 };
    const sc2 = buildGtIdleScene(raw, 'overworld');
    assertNoOverlap(sc2);
    const d4After = sc2.state.nodes.find(n => n.id === 'd4')!;
    expect([d4After.x, d4After.y]).toEqual([d4Before.x, d4Before.y]);
  });

  it('所有映射节点可 3D 无碰撞路由', () => {
    const raw = makeSyntheticGtIdleSave();
    const sc = buildGtIdleScene(raw, 'overworld');
    const { paths, metrics } = computePaths3D(sc.state, m => {
      const sp = sc.meta.get(m.id)!.spec;
      return { w: sp.w, d: sp.d, h: sp.h };
    });
    expect(metrics.collisions).toBe(0);
    for (const w of sc.state.wires) {
      expect(paths[w.id]?.length ?? 0).toBeGreaterThan(0);
    }
    const e1 = sc.state.wires.find(w => w.id === 'e1')!;
    const e2 = sc.state.wires.find(w => w.id === 'e2')!;
    const e3 = sc.state.wires.find(w => w.id === 'e3')!;
    expect(e1.flow).toBe(1200);
    expect(e1.reverse).toBe(true);
    expect(e2.flow).toBe(640);
    expect(e2.reverse).toBe(true);
    expect(e3.flow).toBe(0);
    expect(e3.reverse).toBe(false);
  });

  it('内置 GTIdle 映射表中的全部 tileKey 在预烘焙图集 UV 表中齐全', () => {
    const missing: string[] = [];
    for (const [gtType, spec] of Object.entries(GTIDLE_SPECS)) {
      const k = spec.tileKey;
      const hasTile = spec.multiblock
        ? Boolean(ATLAS_UV.uv[`mb:${k}:body`])
        : Boolean(ATLAS_UV.uv[`m:${k}:front`]);
      if (!hasTile) missing.push(`${gtType} -> ${k}`);
      if (spec.coilKey && !ATLAS_UV.uv[spec.coilKey]) {
        missing.push(`${gtType} coil -> ${spec.coilKey}`);
      }
    }
    expect(missing).toEqual([]);
    expect(ATLAS_UV.uv['vanilla:dchest_front_l']).toBeTruthy();
    expect(ATLAS_UV.uv['m:chest:top']).toBeTruthy();
    expect(ATLAS_UV.uv['m:mc_bench:top']).toBeTruthy();
  });
});
