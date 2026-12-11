export const CHUNK_SIZE = 16;

export type Medium = 'item' | 'fluid' | 'power';

export type NodeStatus =
  | 'idle' | 'running' | 'stalled' | 'no-power' | 'no-input'
  | 'output-full' | 'depleted' | 'no-vein' | 'no-recipe' | 'off';

export interface SceneNode {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: 0 | 1 | 2 | 3;
  status: NodeStatus;
  progress: number;
}

export interface SceneWire {
  id: string;
  /** 物品/流体管为有向边 a → b；电力电缆为无向电网连接 */
  a: string;
  b: string;
  medium: Medium;
  material: string;
  tripped?: boolean;
  tripReason?: string | null;
  level?: number;
}

export interface SceneData {
  chunks: string[];
  nodes: SceneNode[];
  wires: SceneWire[];
}

export function chunkOf(v: number): number {
  return Math.floor(v / CHUNK_SIZE);
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function createNode(id: string, type: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): SceneNode {
  return { id, type, x, y, rot, status: 'idle', progress: 0 };
}
