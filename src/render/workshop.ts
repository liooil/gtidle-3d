// Model coordinates and texture crops are in sixteenths of a block.
type Point = [number, number, number];
type Rect = [number, number, number, number];
interface Face {
  vertices: [Point, Point, Point, Point];
  tile: string;
  crop: Rect;
  normal: 'x' | 'y' | 'z';
}

const chests = new Set([
  'chest', 'largeChest', 'copperChest', 'ironChest', 'steelChest', 'goldChest',
  'diamondChest', 'crystalChest', 'obsidianChest', 'darkSteelChest', 'dirtChest',
]);
export function workshopLidHeight(key: string): number | undefined {
  return chests.has(key) || key === 'mc_pattern_chest' ? 14 / 16 : undefined;
}

const tables = new Set(['mc_stencil_table', 'mc_part_builder', 'mc_tool_station']);
const feet = [[0,0], [0,12], [12,0], [12,12]] as const;
const supported = new Set([...chests, ...tables, 'mc_bench', 'mc_beehouse',
  'mc_pattern_chest', 'mc_cauldron', 'mc_glass_tank']);
const cache = new Map<string, Face[]>();

/** Local ground contacts in blocks. A positive rim leaves the centre clear. */
export interface Contact { x: number; y: number; w: number; d: number; rim?: number }

export function workshopContacts(key: string, rot: number): Contact[] | undefined {
  if (tables.has(key) || key === 'mc_cauldron') {
    return feet.map(([x,y]) => ({ x: x/16, y: y/16, w: 4/16, d: 4/16 }));
  }
  if (key === 'mc_glass_tank') {
    return [{ x: 2/16, y: 2/16, w: 12/16, d: 12/16, rim: 1/16 }];
  }
  if (chests.has(key)) {
    const wide = key === 'largeChest';
    const swap = rot === 1 || rot === 3;
    return [{ x: 1/16, y: 1/16, w: wide && !swap ? 30/16 : 14/16,
      d: wide && swap ? 30/16 : 14/16, rim: key === 'crystalChest' ? 1/16 : 0 }];
  }
}

/** Only the three camera-facing planes are needed, plus interiors of open/clear blocks. */
export function workshopFaces(key: string, rot: number): Face[] | undefined {
  if (!supported.has(key)) return;
  const id = key + rot;
  const cached = cache.get(id);
  if (cached) return cached;
  const faces: Face[] = [];
  const swap = rot === 1 || rot === 3;
  function face(normal: Face['normal'], vertices: Face['vertices'], part: string, crop: Rect = [0,0,16,16]) {
    if (swap) {
      for (const v of vertices) [v[0], v[1]] = [v[1], v[0]];
      if (normal !== 'z') normal = normal === 'x' ? 'y' : 'x';
    }
    faces.push({ vertices, tile: 'wood:' + key + ':' + part, crop, normal });
  }
  function top(x: number, y: number, X: number, Y: number, z: number, tile = 'top', crop?: Rect) {
    face('z', [[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]], tile, crop);
  }
  function front(x: number, X: number, y: number, z: number, Z: number, tile: string, crop?: Rect) {
    face('y', [[x,y,z],[X,y,z],[X,y,Z],[x,y,Z]], tile, crop);
  }
  function side(y: number, Y: number, x: number, z: number, Z: number, tile = 'side', crop?: Rect) {
    face('x', [[x,Y,z],[x,y,z],[x,y,Z],[x,Y,Z]], tile, crop);
  }
  function walls(x: number, y: number, z: number, X: number, Y: number, Z: number) {
    front(x, X, Y, z, Z, 'side', [x,16-Z,X-x,Z-z]);
    side(y, Y, X, z, Z, 'side', [16-Y,16-Z,Y-y,Z-z]);
  }

  if (chests.has(key)) {
    // ModelChest / ModelLargeChest. The wide lid has one hinge line and one latch.
    const halves = key === 'largeChest' ? 2 : 1;
    const end = 16 * halves - 1, mid = halves * 8;
    const segment = (end - 1) / halves;
    for (let i = 0; i < halves; i++) {
      const x = 1 + i * segment, X = x + segment;
      // Reverse both lid axes when facing away. Keep the outer border on the
      // outside of the double chest, never on the join between atlas tiles.
      if (rot < 2) top(x, 1, X, 15, 14, 'top' + i);
      else top(X, 15, x, 1, 14, 'top' + (halves - 1 - i));
      front(x, X, 15, 9, 14, (rot < 2 ? 'lid' : 'rearLid') + i);
      front(x, X, 15, 0, 9, (rot < 2 ? 'front' : 'back') + i);
    }
    side(1, 15, end, 9, 14, 'lidSide');
    side(1, 15, end, 0, 9);
    if (key === 'crystalChest') {
      front(1, 15, 1, 0, 9, 'back0');
      side(1, 15, 1, 0, 9);
    }
    if (rot < 2) {
      top(mid-1, 15, mid+1, 16, 10, 'lockTop');
      front(mid-1, mid+1, 16, 6, 10, 'lock');
      side(15, 16, mid+1, 6, 10, 'lockSide');
    }
  } else if (tables.has(key)) {
    // TConstruct TableRender uses block-space UVs, including the inside of each leg.
    top(0, 0, 16, 16, 16);
    walls(0, 0, 12, 16, 16, 16);
    for (const [x,y] of feet) walls(x, y, 0, x+4, y+4, 12);
  } else if (key === 'mc_pattern_chest') {
    top(0, 0, 16, 16, 14);
    walls(0, 0, 0, 16, 16, 14);
  } else if (key === 'mc_cauldron') {
    top(0, 0, 16, 16, 16);
    walls(0, 0, 3, 16, 16, 16);
    for (const [x,y] of feet) walls(x, y, 0, x+4, y+4, 3);
    top(2, 2, 14, 14, 4, 'inner', [2,2,12,12]);
    front(2, 14, 2, 4, 16, 'side', [2,0,12,12]);
    side(2, 14, 2, 4, 16, 'side', [2,0,12,12]);
  } else if (key === 'mc_glass_tank') {
    for (const z of [0,16]) top(2, 2, 14, 14, z, 'top', [2,2,12,12]);
    for (const plane of [2,14]) {
      front(2, 14, plane, 0, 16, 'side', [2,0,12,16]);
      side(2, 14, plane, 0, 16, 'side', [2,0,12,16]);
    }
  } else {
    top(0, 0, 16, 16, 16);
    front(0, 16, 16, 0, 16, 'front');
    side(0, 16, 16, 0, 16);
  }
  cache.set(id, faces);
  return faces;
}

/** The atlas UV bounds refer to the first and last texel centres. */
export function cropWorkshopUV([u,v,U,V]: Rect, [x,y,w,h]: Rect): Rect {
  const du = (U-u)/15, dv = (V-v)/15;
  return [u+x*du, v+y*dv, u+(x+w-1)*du, v+(y+h-1)*dv];
}
