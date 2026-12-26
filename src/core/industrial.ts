import type { NodeStatus } from './types';

export function machineStatus(raw: { status?: string; paused?: boolean; active?: unknown }): NodeStatus {
  const s = raw.status?.trim() ?? '';
  if (raw.paused || /暂停|停机/.test(s)) return 'off';
  // A job may remain active while blocked. Check the reason before the retained recipe.
  if (/缺电|无电|缺少电力|电压不足|电压或线圈|跳闸|过载/.test(s)) return 'no-power';
  if (/堵|已满|输出满|缓存满|无空间/.test(s)) return 'output-full';
  if (/等待|缺料|缺少|缺水|不足|未部署/.test(s)) return 'no-input';
  if (/空转|待机|就绪|冷却中|未运行|缓存供电/.test(s)) return 'idle';
  if (/^(无线送电中|无线充电)/.test(s)) return 'running';
  if (raw.active || /运行|工作中|发电|产汽|产出|采矿|冶炼|加工|抽水|预热|燃烧|烧制|焦化/.test(s)) return 'running';
  return 'idle';
}

export function boilerShape(cells: number) {
  const width = cells === 1 ? 1 : cells <= 16 ? 2 : 3;
  return { width, height: 1 + cells / (width * width) };
}

export const boilerSizes = [1, 8, 12, 16, 18, 27, 36];
export const steamRotors = new Set(['steam_turbine', 'gt_steam_turbine_mv', 'gt_steam_turbine_hv', 'power_turbine']);
