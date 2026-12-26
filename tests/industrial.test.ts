import { describe, expect, it } from 'vitest';
import { boilerSizes, machineStatus, steamRotors } from '../src/core/industrial';
import { modelFor, visibleBlocks } from '../src/core/multiblock';
import { GTIDLE_SPECS as specs } from '../src/gtidle/catalog';

describe('industrial views', () => {
  it('matches RC tank sizes plus a separate firebox floor', () => {
    for (const pressure of ['LP', 'HP']) for (const fuel of ['Solid', 'Liquid']) for (const size of boilerSizes) {
      const b = modelFor(specs[`rcBoiler${pressure}${fuel}${size}`])!;
      expect(b.blocks.filter(p => p.z > 0)).toHaveLength(size);
      expect(b.blocks.filter(p => p.z === 0)).toHaveLength(b.w * b.d);
      expect(b.blocks.filter(p => p.part === 'm')).toHaveLength(1);
      expect(visibleBlocks(b, 0, 'layer', 0).some(p => p.part === 's')).toBe(true);
    }
  });
  it('shows the central reactor pipe in section and sight glass on both facings', () => {
    const b = modelFor(specs.largeChemicalReactor)!;
    for (const rot of [0, 1]) {
      expect(visibleBlocks(b,rot,'section').some(p => p.part === 'P')).toBe(true);
      expect(visibleBlocks(b,rot).some(p => p.part === 'v')).toBe(true);
      expect(visibleBlocks(b,rot,'layer',0).some(p => p.part === 'v')).toBe(false);
    }
  });
  it('supports deployed steam generators without turning single blocks into large structures', () => {
    for (const key of ['turbine', 'mvSteamTurbine', 'hvSteamTurbine']) {
      expect(steamRotors.has(specs[key].tileKey)).toBe(true);
      expect(specs[key].w).toBe(1);
    }
    expect(modelFor(specs.largeSteamTurbine)?.blocks.some(p => p.part === 't')).toBe(true);
  });
  it('does not animate paused or stalled jobs retaining a recipe', () => {
    expect(machineStatus({active:{}, paused:true, status:'发电中'})).toBe('off');
    for (const status of ['缺少电力 · 进度保留','缺少蒸汽 / 电量已满','输出已满','等待输入','缓存供电','未运行']) {
      expect(machineStatus({status,active:{}})).not.toBe('running');
    }
    for (const status of ['运行中','发电中','产汽中','预热 82℃','余热产汽']) expect(machineStatus({status})).toBe('running');
  });
  it('recognizes GTIdle wireless transfers only while sending or charging', () => {
    for (const status of ['无线送电中', '无线充电 · 128 EU']) {
      expect(machineStatus({ status })).toBe('running');
      expect(machineStatus({ status, paused: true })).toBe('off');
    }
    for (const status of ['等待目标接收', '等待充电', '随身工具无需充电', '未指定受电设备', '蓄电中 · 需超过 8,192 EU']) {
      expect(machineStatus({ status })).not.toBe('running');
    }
  });
});
