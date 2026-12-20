import type { Blueprint } from './multiblock';

export type HoloState = 'ok' | 'missing' | 'conflict';
export interface Hologram { plan: Blueprint; x: number; y: number; state: HoloState }
export const hologramColors: Record<HoloState, [number, number, number]> = {
  ok: [.2, 1, .59], missing: [1, .72, .12], conflict: [1, .23, .24],
};

export function shortages(costs: Record<string, number>, owned: (id: string) => number) {
  return Object.entries(costs).map(([id, need]) => ({ id, missing: need - owned(id) }))
    .filter(row => row.missing > 0);
}

export function placementState(blocked: boolean, ready: boolean): HoloState {
  return blocked ? 'conflict' : ready ? 'ok' : 'missing';
}

export function assembledLayers(elapsed: number, height: number): number {
  return Math.min(height, 1 + Math.floor(Math.max(0, elapsed) / 220));
}
