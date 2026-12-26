import { machineStatus } from '../core/industrial';
import type { GtIdleRawContainer, GtIdleRawDevice } from '../gtidle/importer';
import type { MachineEntry } from './machine-roster';
import { ATLAS_UV } from './atlas-uv';

// A one-frame overlay has no .mcmeta clock. For discrete operations only,
// demonstrate a stroke and reset with the original work and idle faces.
// Values are presentation timings (work, reset, offset), in milliseconds.
const cycles: Record<string, [number, number, number]> = {
  lvFormingPress: [470, 400, 140], lvBender: [520, 410, 350],
  lvCutter: [660, 450, 500], lvLathe: [780, 500, 40],
  lvWiremill: [920, 480, 610], lvExtruder: [810, 430, 270],
  lvFluidSolidifier: [1050, 540, 230], lvFluidExtractor: [730, 420, 680],
  lvPolarizer: [910, 530, 80], assembler: [770, 470, 540],
  lvCanner: [690, 380, 200], lvFluidCanner: [800, 440, 30],
  lvUnpackager: [620, 510, 120], extractor: [880, 500, 480],
};

const processes = new Set(['portal', 'largeSteamTurbine', 'largeChemicalReactor', 'rcBoilerLPSolid36',
  'mvKanthalBlastFurnace', 'brickBlast', 'cokeOven', 'smeltery', 'collector', 'furnace',
  'lvChemicalBath', 'lvElectrolyzer', 'lvPrinter', 'cleanroom']);

export function albumPlayback(id: string, tile: string, lit: boolean) {
  if (!lit) return 'idle';
  if (processes.has(id) || tile.startsWith('shape:steam') ||
      ['front', 'side', 'top'].some(side => ATLAS_UV.animations[`m:${tile}:${side}:active`])) return 'loop';
  if (cycles[id]) return 'cycle';
  // Never light a storage block's fallback furnace or an unknown machine's assembler.
  if (tile === 'steam_furnace' || tile === 'lv_assembler') return 'idle';
  return ATLAS_UV.uv[`m:${tile}:front:active`] ? 'active' : 'idle';
}

export function workStroke(id: string, ms: number) {
  const [work, reset, offset] = cycles[id];
  return (ms + offset) % (work + reset) < work;
}

export function albumStates(rows: MachineEntry[], owned: Set<string>, devices: GtIdleRawDevice[], containers: GtIdleRawContainer[]) {
  const working = new Map<string, GtIdleRawDevice>();
  const deployed = new Map<string, GtIdleRawDevice | GtIdleRawContainer>();
  for (const c of containers) if (c.deployed) deployed.set(c.type, c);
  for (const d of devices) {
    if (!d.deployed) continue;
    deployed.set(d.type, d);
    if (machineStatus(d) === 'running') working.set(d.type, d);
  }
  return rows.map(row => {
    const lit = row.members.some(id => owned.has(id));
    const type = row.members.find(id => working.has(id));
    const instance = type ? working.get(type) : deployed.get(row.members.find(id => deployed.has(id)) ?? '');
    const status = type ? instance?.status ?? '' : '';
    return { id: row.id, lit, instance, running: lit && !!type,
      emittingSteam: /产汽/.test(status), residualHeat: /余热/.test(status) };
  });
}

interface Bounds {
  w: number; d: number; h: number; tileKey: string;
}

export interface AlbumSlot {
  x: number; y: number; width: number; height: number; rise: number;
}

// Art direction in fractions of the usable stage. The basin, tower and steam
// works form the crown. Fold the two wings down for a portrait canvas.
// Coordinates describe centres of mass, not viewports or camera settings.
const landmarks: Record<string, [number, number, number, number]> = {
  'rcTank_aluminium_9x7': [.50, .21, .51, .24],
  'shape:distillationTower': [.386, .23, .18, .16],
  'shape:steamPurifier': [.64, .33, .79, .43],
  'shape:steamBlender': [.26, .42, .22, .46],
  'shape:steamPresser': [.80, .35, .81, .10],
  'shape:steamSeparator': [.13, .38, .45, .07],
  'power_boiler_36': [.54, .54, .46, .42],
  'gt_ebf': [.44, .58, .35, .60],
  'shape:smeltery': [.59, .77, .63, .69],
  'brick_blast_furnace': [.36, .73, .12, .73],
  'coke_oven': [.455, .81, .41, .78],
  'portal': [.07, .57, .09, .34],
  'gardenPortal': [.92, .50, .86, .25],
  'shape:forestry_farm_large': [.86, .68, .68, .88],
  'shape:cleanroom': [.16, .68, .18, .88],
  'shape:oilCracker': [.74, .19, .56, .54],
  'power_reactor': [.89, .24, .87, .59],
  'power_turbine': [.72, .56, .26, .30],
  'shape:steamPump': [.32, .15, .17, .61],
  'shape:steamSquasher': [.20, .14, .87, .77],
  'shape:steamGrinder': [.295, .765, .33, .72],
  'shape:steamFuser': [.77, .81, .56, .81],
  'shape:vacuumFreezer': [.065, .76, .09, .55],
  'shape:implosionCompressor': [.69, .71, .46, .92],
  'shape:collector': [.935, .65, .87, .9],
  'shape:steamOven': [.232, .76, .29, .94],
};

// Small workshops, in roster order. Give each a patch of ground during
// collision resolution, before placing its individual members.
const workshops = [
  [6, .39,.48, .13,.39], [6, .31,.67, .16,.65], [6, .83,.59, .78,.19],
  [5, .51,.74, .56,.33], [5, .15,.55, .38,.18], [6, .76,.39, .83,.54],
  [5, .59,.88, .48,.73], [4, .94,.79, .86,.86], [5, .39,.91, .26,.84],
  [6, .07,.37, .14,.22], [5, .63,.24, .48,.58], [5, .88,.32, .72,.94],
  // Workshop storage and advanced chests have their own quays.
  [6, .23,.58, .25,.55], [6, .72,.72, .76,.68],
];

// Local offsets in world units. Vary the outlines of related workshop groups.
const courtyards: Record<number, number[][]> = {
  4: [[0,0], [2.1,.9], [4.2,.12], [2.9,3]],
  5: [[1.2,0], [3.5,.56], [0,2.2], [2.25,3.1], [4.4,2.65]],
  6: [[2.25,0], [1.15,2.06], [3.44,2.35], [0,4.12], [2.1,4.65], [4.34,4.41]],
};

interface Block {
  x: number; y: number; w: number; h: number; rise: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi));

// Separate overlapping projected rectangles along the shorter axis. A large
// landmark yields less than a small neighbour. The margin also covers rounding.
function settle(blocks: Block[], w: number, h: number, steps: number, margin: number) {
  for (let step = 0; step < steps; step++) {
    let error = 0;
    for (let i = 0; i < blocks.length; i++) {
      const a = blocks[i];
      for (let j = 0; j < i; j++) {
        const b = blocks[j];
        const dx = (a.w + b.w) / 2 + margin - Math.abs(a.x - b.x);
        const dy = (a.h + b.h) / 2 + margin - Math.abs(a.y - b.y);
        if (dx <= 0 || dy <= 0) continue;
        const axis = dx < dy ? 'x' : 'y';
        const shift = Math.min(dx, dy) * (a[axis] < b[axis] ? -1 : 1);
        const part = b.w * b.h / (a.w * a.h + b.w * b.h);
        a[axis] += shift * part;
        b[axis] -= shift * (1 - part);
        // Slide off a blocked neighbour rather than repeatedly pushing against the boundary.
        const tangent = axis === 'x' ? 'y' : 'x';
        const slide = Math.abs(shift) * .35 * (a[tangent] < b[tangent] ? -1 : 1);
        a[tangent] += slide * part;
        b[tangent] -= slide * (1 - part);
        error = Math.max(error, Math.abs(shift));
      }
    }
    for (const b of blocks) {
      b.x = clamp(b.x, b.w / 2, w - b.w / 2);
      const side = Math.abs(b.x / w - .5) * 2;
      const taper = Math.min(w, h) * .14 * side ** 3;
      b.y = clamp(b.y, b.h / 2 + taper, h - b.h / 2 - taper * .72);
    }
    if (step && error < .03) return true;
  }
  return false;
}

export function albumLayout(width: number, height: number, models: Bounds[], firstSingle: number) {
  const sky = Math.round(height * (width < height ? .15 : .18));
  const mx = Math.min(width * .06, Math.max(width * .026, height * .017)), my = height * .05;
  const fold = clamp((1.55 - width / height) / 1.06, 0, 1);
  const sizes = models.map(({ w, d, h, tileKey }) => {
    const span = (w + d) * Math.SQRT1_2;
    const rise = tileKey.startsWith('shape:steam') || tileKey.startsWith('power_boiler_') ||
      tileKey === 'gt_ebf' || tileKey === 'gt_printer_lv' ? 1.2 : 0;
    return { w: span + .54, h: span / 2 + (h + rise) * Math.sqrt(.75) + .36, rise };
  });
  const area = sizes.reduce((sum, s) => sum + s.w * s.h, 0);
  const initial = Math.sqrt(width * (height - sky) * (.53 + .055 * fold) / area);
  // Expand the world, never individual portraits, if a formation is too dense.
  for (let scale = initial; scale >= initial * .25; scale *= .97) {
    const w = (width - 2 * mx) / scale, h = (height - sky - my) / scale;
    const blocks = sizes.slice(0, firstSingle).map((size, i) => {
      const [x, y, u, v] = landmarks[models[i].tileKey];
      return { ...size, x: (x + (u - x) * fold) * w, y: (y + (v - y) * fold) * h };
    });
    let first = firstSingle;
    const groups = workshops.map(([count, x, y, u, v], i) => {
      const points = courtyards[count].map(([a, b]) => {
        if (i % 2) a = -a;
        if (i % 3) b = -b;
        return i % 4 === 1 ? [b, a] : [a, b];
      });
      const members = points.map(([x, y]) => {
        const s = sizes[first++];
        return { ...s, x, y: y - s.rise * Math.sqrt(.75) / 2 };
      });
      const left = Math.min(...members.map(b => b.x - b.w / 2));
      const right = Math.max(...members.map(b => b.x + b.w / 2));
      const top = Math.min(...members.map(b => b.y - b.h / 2));
      const bottom = Math.max(...members.map(b => b.y + b.h / 2));
      blocks.push({ x: w * (x + (u - x) * fold), y: h * (y + (v - y) * fold),
        w: right - left, h: bottom - top, rise: 0 });
      return members.map(b => ({ ...b, x: b.x - (left + right) / 2, y: b.y - (top + bottom) / 2 }));
    });
    // Reserve whole workshops first, then let their outlines interlock.
    settle(blocks, w, h, 45, .65);
    const centres = blocks.splice(firstSingle);
    groups.forEach((members, i) => {
      for (const b of members) blocks.push({ ...b, x: centres[i].x + b.x, y: centres[i].y + b.y });
    });
    if (!settle(blocks, w, h, 160, .2)) continue;
    const slots = blocks.map(b => {
      const width = Math.ceil(b.w * scale), height = Math.ceil(b.h * scale);
      return { x: Math.round(mx + b.x * scale - width / 2), y: Math.round(sky + b.y * scale - height / 2),
        width, height, rise: b.rise };
    });
    // Verify rounded readback bounds as well as the continuous solution.
    if (slots.some((a, i) => slots.some((b, j) => j < i &&
        a.x < b.x + b.width && b.x < a.x + a.width &&
        a.y < b.y + b.height && b.y < a.y + a.height))) continue;
    return { sky, slots, pixelsPerUnit: scale, firstSingle,
      // Offset of the east corner from the base centre for non-square footprints.
      skew: models.map(m => (m.w - m.d) * Math.SQRT1_2 / 2),
      core: models.map(m => ['rcTank_aluminium_9x7', 'power_boiler_36', 'gt_ebf'].includes(m.tileKey)) };
  }
  throw new Error('No disjoint projection fits the album canvas');
}

// One side of the monotone-chain convex hull. Skip the shared endpoint.
function hullChain(points: number[][]) {
  const path: number[][] = [];
  for (const p of points) {
    while (path.length >= 2) {
      const a = path[path.length - 2], b = path[path.length - 1];
      if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
      path.pop();
    }
    path.push(p);
  }
  path.pop();
  return path;
}

// Draw the industrial harbour once. Model feet are at the bottom of the
// projection, a quarter of the projected span above its front vertex.
export function paintStage(ctx: CanvasRenderingContext2D, skyline: HTMLImageElement,
  { sky, slots, firstSingle, core, skew, pixelsPerUnit: unit }: ReturnType<typeof albumLayout>) {
  const { width: w, height: h } = ctx.canvas;
  const horizon = Math.round(sky + unit * 1.7);
  const sw = Math.min(2560, Math.max(780, 350 * w / horizon));
  const sh = Math.max(220, Math.min(350, sw * horizon / w));
  ctx.drawImage(skyline, (2560 - sw) / 2, 0, sw, sh, 0, 0, w, horizon);
  const sea = ctx.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, '#264657');
  sea.addColorStop(.32, '#112f44');
  sea.addColorStop(1, '#061524');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, w, h - horizon);
  const reflection = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, h * .72);
  reflection.addColorStop(0, '#ffcd8080');
  reflection.addColorStop(.54, '#65b6cc20');
  reflection.addColorStop(1, '#65b6cc00');
  ctx.fillStyle = reflection;
  ctx.fillRect(0, horizon, w, h - horizon);
  for (let i = 0; i < 2200; i++) {
    const x = (i * .754877666 % 1) * w;
    const y = (i * .56984029 % 1) * (h - horizon);
    ctx.fillStyle = i % 3 && Math.abs(x - w / 2) < w * .09 ? '#ffe3a333' : '#80c5dc18';
    ctx.fillRect(x, horizon + y, (.25 + Math.sin(i) ** 4 * 1.4) * unit, Math.max(1, unit * .045));
  }

  const docks = slots.map((s, i) => {
    const span = s.width - .54 * unit;
    return { x: s.x + s.width / 2, y: s.y + s.height - span / 4 - unit * .18,
      r: span / 2 + unit * .81, offset: skew[i] * unit };
  });
  const piers = docks.slice(0, firstSingle).map(d => [d]);
  let start = piers.length;
  for (const [count] of workshops) {
    piers.push(docks.slice(start, start + count));
    start += count;
  }
  // A minimum spanning tree keeps the piers connected without a tangle of rails.
  const hubs = piers.map(pier => ({ pier, x: pier.reduce((sum, d) => sum + d.x, 0) / pier.length,
    y: pier.reduce((sum, d) => sum + d.y, 0) / pier.length }));
  const central = docks.filter((_, i) => core[i]);
  piers.push(central);
  const connected = [hubs[0]], rest = hubs.slice(1);
  const bridges = new Path2D();
  const joined = new Set<typeof hubs[number]>();
  while (rest.length) {
    let from = connected[0], end = 0, min = Infinity;
    for (const a of connected) for (let i = 0; i < rest.length; i++) {
      const b = rest[i], cost = (a.x - b.x) ** 2 + 2 * (a.y - b.y) ** 2;
      if (cost < min) { min = cost; from = a; end = i; }
    }
    const to = rest.splice(end, 1)[0];
    bridges.moveTo(from.x, from.y);
    bridges.lineTo(to.x, to.y);
    // Neighbouring docks share a steel island. Longer crossings stay open.
    if (!joined.has(from) && min < (unit * 10.3) ** 2) {
      piers.push([...from.pier, ...to.pier]);
      joined.add(from);
      joined.add(to);
    }
    connected.push(to);
  }
  const rail = (width: number, color: string) => {
    ctx.lineWidth = width * unit;
    ctx.strokeStyle = color;
    ctx.stroke(bridges);
  };
  rail(.84, '#071420');
  rail(.6, '#617c88');


  const bases = new Path2D();
  for (const pier of piers) {
    // Bevel each footprint, then wrap the group with a single convex dock.
    const points = pier.flatMap(({ x, y, r, offset }) => {
      const cut = r * .17;
      return [
        [x - r, y - offset / 2 - cut / 2], [x - r, y - offset / 2 + cut / 2],
        [x + r, y + offset / 2 - cut / 2], [x + r, y + offset / 2 + cut / 2],
        [x - offset - cut, y - r / 2], [x - offset + cut, y - r / 2],
        [x + offset - cut, y + r / 2], [x + offset + cut, y + r / 2],
      ];
    });
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const hull = [...hullChain(points), ...hullChain(points.reverse())];
    bases.moveTo(hull[0][0], hull[0][1]);
    for (const [x, y] of hull) bases.lineTo(x, y);
    bases.closePath();
  }
  const layer = (depth: number, color: string) => {
    ctx.save();
    ctx.translate(0, depth * unit);
    ctx.fillStyle = color;
    ctx.fill(bases);
    ctx.restore();
  };
  ctx.save();
  ctx.shadowBlur = unit * .67;
  ctx.shadowOffsetY = unit * .56;
  ctx.shadowColor = '#000a';
  layer(.7, '#071524');
  ctx.restore();
  rail(.53, '#2a4356');
  rail(.07, '#8dccd6');
  layer(.9, '#020f2044');
  layer(.62, '#030b1488');
  layer(.54, '#071522');
  layer(.39, '#2c5167');
  layer(.32, '#5ba7bd');
  layer(.26, '#122d43');
  layer(.075, '#81abb6');
  layer(0, '#3e5d70');
  ctx.save();
  ctx.clip(bases);
  ctx.lineWidth = unit * .09;
  ctx.strokeStyle = '#a4d3db6b';
  ctx.stroke(bases);
  for (let i = -h*2; i < w+h*2; i += 1.4*unit) {
    ctx.beginPath();
    ctx.moveTo(i,0);
    ctx.lineTo(i+h*2,h);
    ctx.moveTo(i,0);
    ctx.lineTo(i-h*2,h);
    ctx.strokeStyle = '#101f344a';
    ctx.lineWidth = Math.max(1,unit*.04);
    ctx.stroke();
  }
  const glow = ctx.createLinearGradient(0, horizon, 0, h);
  glow.addColorStop(0, '#ffe4a735');
  glow.addColorStop(1, '#629abb00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
