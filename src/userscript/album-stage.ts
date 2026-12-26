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

// Form complete rows in world space before choosing the poster camera.
// Only the spatial order changes, never the roster indices.
interface ExhibitSize {
  index: number; width: number; height: number; rise: number;
}

const rowWidth = (row: ExhibitSize[]) => row.reduce((acc, s) => acc + s.width, 0);
const byHeight = (a: ExhibitSize, b: ExhibitSize) => b.height - a.height || b.width - a.width;

function structureRows(sizes: ExhibitSize[], count: number) {
  const sorted = sizes.slice().sort(byHeight);
  const rows: ExhibitSize[][] = Array.from({ length: count }, () => []);
  const target = rowWidth(sizes) / count;
  if (count === 2) {
    // Twin skylines: give the next tallest structure to the narrower deck.
    for (const s of sorted) rows[rowWidth(rows[0]) < rowWidth(rows[1]) ? 0 : 1].push(s);
  } else {
    // Step down by height towards the front. Leave at least four structures
    // per deck, even when a few large ones would fill the width on their own.
    // Deep portrait layouts can separate the two highest peaks as well.
    if (count >= 4) {
      rows[0].push(sorted.shift()!);
      rows[1].push(sorted.shift()!);
    }
    for (let i = 0; i < count; i++) {
      const row = rows[i];
      const reserve = rows.slice(i + 1).reduce((n, r) => n + 4 - r.length, 0);
      while (sorted.length > reserve) {
        const room = target - rowWidth(row);
        const j = sorted.findIndex(s => s.width <= room + .6);
        if (!reserve) row.push(sorted.shift()!);
        else if (j >= 0) row.push(...sorted.splice(j, 1));
        else if (row.length < 4) row.push(sorted.pop()!);
        else break;
      }
    }
  }
  // Exchange similar silhouettes to balance widths without changing row counts.
  for (let pass = 0; pass < count; pass++) {
    const widths = rows.map(rowWidth);
    const wide = rows[widths.indexOf(Math.max(...widths))];
    const narrow = rows[widths.indexOf(Math.min(...widths))];
    const delta = rowWidth(wide) - rowWidth(narrow);
    let score = 0, pair: { a: ExhibitSize; b: ExhibitSize } | undefined;
    for (const a of wide) for (const b of narrow) {
      const gain = delta - Math.abs(delta - 2 * (a.width - b.width)) - Math.abs(a.height - b.height) * .65;
      if (gain > score) { score = gain; pair = { a, b }; }
    }
    if (!pair) break;
    wide[wide.indexOf(pair.a)] = pair.b;
    narrow[narrow.indexOf(pair.b)] = pair.a;
  }
  // Anchor the peak and add successively shorter neighbours on the lighter side.
  return rows.map(row => {
    row.sort(byHeight);
    const centred = [row[0]];
    let balance = 0;
    for (const s of row.slice(1)) {
      if (balance > 0) {
        centred.unshift(s);
        balance -= s.width;
      } else {
        centred.push(s);
        balance += s.width;
      }
    }
    return centred;
  });
}

export function albumLayout(width: number, height: number, models: Bounds[], firstSingle: number) {
  const gutter = Math.ceil(width * .03);
  const available = width - 2 * gutter;
  // These margins cover the contact shadow and exhaust, independent of ownership.
  const sizes = models.map(({ w, d, h, tileKey }, index) => {
    const span = (w + d) * Math.SQRT1_2;
    const rise = tileKey.startsWith('shape:steam') || tileKey.startsWith('power_boiler_') ||
      tileKey === 'gt_ebf' || tileKey === 'gt_printer_lv' ? 1.2 : 0;
    return { index, width: span + .54, height: span / 2 + (h + rise) * Math.sqrt(.75) + .36, rise };
  });
  const singles = sizes.slice(firstSingle);
  // Reserve the same headroom on every grid row (including printer exhaust).
  const gridHeight = Math.max(...singles.map(s => s.height));
  const minSky = Math.round(height * (width < height ? .16 : .18));
  const edge = Math.max(2, Math.round(height * .002));
  let bestScore = -Infinity, pixelsPerUnit = 0;
  let rows: ExhibitSize[][] = [];
  // Score entire compositions by scale and occupancy, excluding the gaps.
  for (let n = 1; n <= Math.floor(firstSingle / 4); n++) {
    const structures = structureRows(sizes.slice(0, firstSingle), n);
    if (structures.some(r => r.length < 4)) continue;
    for (let m = 1; m <= 6; m++) {
      const grid = Array.from({ length: m }, (_, i) =>
        singles.slice(Math.round(i * singles.length / m), Math.round((i + 1) * singles.length / m)));
      const candidate = [...structures, ...grid];
      const heights = candidate.map((row, i) => i < n ? Math.max(...row.map(s => s.height)) : gridHeight);
      const widths = candidate.map(rowWidth);
      const space = height - minSky - candidate.length * (edge + 1);
      // Budget one pixel per slot and row for ceil() on the readback bounds.
      const ppu = Math.min(space / (heights.reduce((a, b) => a + b) + candidate.length * .32),
        ...widths.map((w, i) => (available - candidate[i].length) / w));
      const fill = Math.min(...widths) * ppu / available;
      const score = ppu * Math.min(1, fill / .76) ** 2;
      if (score > bestScore) {
        bestScore = score;
        pixelsPerUnit = ppu;
        rows = candidate;
      }
    }
  }

  const slots = sizes.map(s => ({ x: 0, y: 0, rise: s.rise,
    width: Math.ceil(s.width * pixelsPerUnit), height: Math.ceil(s.height * pixelsPerUnit) }));
  const heights = rows.map(row => row[0].index < firstSingle
    ? Math.max(...row.map(s => slots[s.index].height)) : Math.ceil(gridHeight * pixelsPerUnit));
  const spare = height - minSky - heights.reduce((a, b) => a + b) - rows.length * edge;
  const pad = Math.min(Math.floor(spare / rows.length), Math.round(pixelsPerUnit * .68));
  const sky = minSky + spare - pad * rows.length;
  const columns = Math.max(...rows.filter(r => r[0].index >= firstSingle).map(r => r.length));
  const gridGap = (available - columns * slots[firstSingle].width) / (columns - 1);
  let top = sky;
  const tiers = rows.map((row, i) => {
    const height = heights[i] + pad + edge;
    const bottom = top + height - edge - Math.floor(pad * (row[0].index < firstSingle ? .3 : .75));
    const used = row.reduce((sum, s) => sum + slots[s.index].width, 0);
    const step = row[0].index < firstSingle ? (available - used) / (row.length - 1) : gridGap;
    const gap = Math.min(step, width * .039);
    let left = (width - used - gap * (row.length - 1)) / 2;
    for (const { index } of row) {
      const slot = slots[index];
      slot.x = Math.round(left);
      slot.y = bottom - slot.height;
      left += slot.width + gap;
    }
    const tier = { y: top, height, edge };
    top += height;
    return tier;
  });
  return { sky, tiers, slots, pixelsPerUnit };
}

// Only sample the illustrated skyline above the old baked shadows and footer.
// Rebuild the stepped steel decks at the viewport's aspect ratio.
export function paintStage(ctx: CanvasRenderingContext2D, skyline: HTMLImageElement,
  { sky, tiers }: ReturnType<typeof albumLayout>) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = '#091827';
  ctx.fillRect(0, 0, w, h);
  const horizon = sky + Math.round(tiers[0].height * .29);
  const sw = Math.min(2560, Math.max(780, 350 * w / horizon));
  const sh = Math.max(220, Math.min(350, sw * horizon / w));
  ctx.drawImage(skyline, (2560 - sw) / 2, 0, sw, sh, 0, 0, w, horizon);
  tiers.forEach((tier, index) => {
    const { y, height } = tier;
    const base = y + height;
    const edge = tier.edge;
    const start = index ? y : horizon;
    const gradient = ctx.createLinearGradient(0, start, 0, base);
    gradient.addColorStop(0, index ? '#0d1f31' : '#243d49');
    gradient.addColorStop(.65, index < 3 ? '#355568' : '#294659');
    gradient.addColorStop(1, '#203c50');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, start, w, base - start - edge);
    const rim = ctx.createLinearGradient(0, 0, w, 0);
    rim.addColorStop(0, '#243e50');
    rim.addColorStop(.5, '#7294a5');
    rim.addColorStop(1, '#243e50');
    ctx.fillStyle = rim;
    ctx.fillRect(0, base - edge, w, Math.max(1, edge / 3));
  });
}
