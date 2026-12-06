import { MACHINE_BY_ID } from '../data/machines';
import type { GameState, Machine } from './state';
import { chunkKey } from './state';

export const CHUNK = 16;
export const MAX_CHUNKS_AXIS = 3;

export function chunkOf(v: number): number {
  return Math.floor(v / CHUNK);
}

export function isCellClaimed(state: GameState, x: number, y: number): boolean {
  return state.chunks.includes(chunkKey(chunkOf(x), chunkOf(y)));
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

export interface FootprintCells { cells: [number, number][]; chunk: string; }

export function footprint(type: string, x: number, y: number): FootprintCells {
  const def = MACHINE_BY_ID[type];
  const w = def?.w ?? 1;
  const d = def?.d ?? 1;
  const cells: [number, number][] = [];
  for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < d; dy++) cells.push([x + dx, y + dy]);
  return { cells, chunk: chunkKey(chunkOf(x), chunkOf(y)) };
}

/** 机器占用格 → 机器 id */
export function occupancy(state: GameState): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of state.machines) {
    const fp = footprint(m.type, m.x, m.y);
    for (const [x, y] of fp.cells) map.set(cellKey(x, y), m.id);
  }
  return map;
}

export interface PlaceCheck { ok: boolean; reason?: string; }

export function canPlace(state: GameState, type: string, x: number, y: number): PlaceCheck {
  const def = MACHINE_BY_ID[type];
  if (!def) return { ok: false, reason: '未知机器' };
  if (!state.chunks.includes(chunkKey(chunkOf(x), chunkOf(y)))) {
    return { ok: false, reason: '超出已认领区块' };
  }
  const occ = occupancy(state);
  for (let dx = 0; dx < def.w; dx++) {
    for (let dy = 0; dy < def.d; dy++) {
      const cx = x + dx, cy = y + dy;
      if (!state.chunks.includes(chunkKey(chunkOf(cx), chunkOf(cy)))) {
        return { ok: false, reason: '机器不能跨区块' };
      }
      if (occ.has(cellKey(cx, cy))) return { ok: false, reason: '已被占用' };
    }
  }
  return { ok: true };
}

export function machineAt(state: GameState, x: number, y: number): Machine | null {
  const id = occupancy(state).get(cellKey(x, y));
  if (!id) return null;
  return state.machines.find(m => m.id === id) ?? null;
}

export function machineById(state: GameState, id: string): Machine | null {
  return state.machines.find(m => m.id === id) ?? null;
}

/** 已认领区块的包围盒（格） */
export function bounds(state: GameState): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const key of state.chunks) {
    const [cx, cy] = key.split(',').map(Number);
    x0 = Math.min(x0, cx * CHUNK);
    y0 = Math.min(y0, cy * CHUNK);
    x1 = Math.max(x1, (cx + 1) * CHUNK - 1);
    y1 = Math.max(y1, (cy + 1) * CHUNK - 1);
  }
  return { x0, y0, x1, y1 };
}

export function manhattan(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** 某格是否与已认领区块相邻（用于认领提示） */
export function neighborsClaimed(state: GameState, cx: number, cy: number): boolean {
  const keys = state.chunks;
  return (
    keys.includes(chunkKey(cx - 1, cy)) || keys.includes(chunkKey(cx + 1, cy)) ||
    keys.includes(chunkKey(cx, cy - 1)) || keys.includes(chunkKey(cx, cy + 1))
  );
}
