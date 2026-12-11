import { describe, expect, it } from 'vitest';
import { computePaths3D } from '../src/core/routing';
import { GTIDLE_SPECS } from '../src/gtidle/catalog';
import {
  buildGtIdleScene,
  exportGtIdleSave,
  isGtIdleSave,
  moveGtIdleMachine,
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
      { id: 'e1', kind: 'pipe', material: 'bronzePipeMedium', from: 'd1', to: 'd2' },
      { id: 'e2', kind: 'wire', material: 'tinWire4', from: 'd2', to: 'd3' },
      { id: 'e3', kind: 'wire', material: 'tinWire4', from: 'd3', to: 'd4' },
      { id: 'e4', kind: 'item', material: 'itemPipe', from: 'c1', to: 'd4' },
      { id: 'e5', kind: 'item', material: 'itemPipe', from: 'd5', to: 'c1' },
      { id: 'e6', kind: 'pipe', material: 'pipe', from: 'd5', to: 'c2' },
    ],
    positions: {
      'connection:overworld:d1': { x: 0, y: 0, w: 240, h: 480 },
      'connection:overworld:d2': { x: 260, y: 0, w: 240, h: 480 },
      'connection:overworld:d3': { x: 520, y: 0, w: 240, h: 480 },
      'connection:overworld:d4': { x: 520, y: 500, w: 300, h: 600 },
      'connection:overworld:d5': { x: 260, y: 500, w: 300, h: 680 },
      'connection:overworld:c1': { x: 0, y: 500, w: 240, h: 480 },
      'connection:overworld:c2': { x: 260, y: 1200, w: 300, h: 680 },
      'connection:garden1:d6': { x: 0, y: 0, w: 300, h: 680 },
      'connection:garden1:d7': { x: 400, y: 0, w: 300, h: 680 },
    },
    boardBounds: { overworld: { left: -400, top: -400, right: 2000, bottom: 2000 } },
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

describe('GTIdle 存档拓扑解析、布局、移动与图集校验', () => {
  it('能正确识别 GTIdle 存档并列出维度', () => {
    const raw = makeSyntheticGtIdleSave();
    expect(isGtIdleSave(raw)).toBe(true);
    const sc = buildGtIdleScene(raw, 'overworld', 'preserve');
    expect(sc.dims.map(d => d.id)).toEqual(['overworld', 'garden1']);
    expect(sc.state.nodes.length).toBe(7);
    expect(sc.state.wires.length).toBe(6);
    assertNoOverlap(sc);
  });

  it('拓扑重排模式无重叠，且所有连线都能 3D 无碰撞路由', () => {
    const raw = makeSyntheticGtIdleSave();
    const sc = buildGtIdleScene(raw, 'overworld', 'topology');
    assertNoOverlap(sc);
    const { paths, metrics } = computePaths3D(sc.state, m => {
      const sp = sc.meta.get(m.id)!.spec;
      return { w: sp.w, d: sp.d, h: sp.h };
    });
    expect(metrics.collisions).toBe(0);
    for (const w of sc.state.wires) {
      expect(paths[w.id]?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it('移动机器能校验碰撞、自动扩区并写回导出的 GTIdle JSON', () => {
    const raw = makeSyntheticGtIdleSave();
    const sc = buildGtIdleScene(raw, 'overworld', 'preserve');
    const d1 = sc.state.nodes.find(m => m.id === 'd1')!;
    const d2 = sc.state.nodes.find(m => m.id === 'd2')!;
    expect(moveGtIdleMachine(sc, d1.id, d2.x, d2.y).ok).toBe(false);
    expect(moveGtIdleMachine(sc, d1.id, 22, 18).ok).toBe(true);
    expect(d1.x).toBe(22);
    expect(d1.y).toBe(18);
    expect(sc.state.chunks).toContain('1,1');

    const exported = JSON.parse(exportGtIdleSave(sc)) as GtIdleSave;
    expect(exported.positions['connection:overworld:d1'].x).not.toBe(0);
    expect(exported.positions['connection:overworld:d1'].y).not.toBe(0);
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
