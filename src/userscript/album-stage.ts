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

// Include the full shadow and exhaust envelope even for silhouettes. These
// margins enlarge the readback rectangles, never the models or the camera.
export function albumLayout(width: number, height: number, models: Bounds[], firstSingle: number) {
  const sky = Math.round(height * (width / height < .65 ? .17 : .21));
  const available = Math.floor(width * .97);
  const sizes = models.map(({ w, d, h, tileKey }) => {
    const span = (w + d) * Math.SQRT1_2;
    const rise = tileKey.startsWith('shape:steam') || tileKey.startsWith('power_boiler_') ||
      tileKey === 'gt_ebf' || tileKey === 'gt_printer_lv' ? 1.2 : 0;
    return { width: span + .54, height: span / 2 + (h + rise) * Math.sqrt(.75) + .36, rise };
  });

  // Ordered shelf packing. For each prefix find the least height needed;
  // break ties by spreading spare width across rows instead of a sparse last row.
  function pack(scale: number) {
    const slots = sizes.map(s => ({ x: 0, y: 0, rise: s.rise,
      width: Math.ceil(s.width * scale), height: Math.ceil(s.height * scale) }));
    const best = [{ height: 0, slack: 0, start: 0 }];
    for (let end = 1; end <= slots.length; end++) {
      let used = 0, rowHeight = 0;
      const boundary = end > firstSingle ? firstSingle : 0;
      for (let start = end - 1; start >= boundary; start--) {
        used += slots[start].width;
        if (used > available) break;
        rowHeight = Math.max(rowHeight, slots[start].height);
        const height = best[start].height + rowHeight + 2;
        const slack = best[start].slack + (available - used) ** 2;
        const old = best[end];
        if (!old || height < old.height || (height === old.height && slack < old.slack)) {
          best[end] = { height, slack, start };
        }
      }
      if (!best[end] || best[end].height > height - sky) return;
    }
    return { best, slots };
  }

  let low = 0, high = width;
  for (let i = 0; i < 20; i++) {
    const mid = (high + low) / 2;
    if (pack(mid)) low = mid;
    else high = mid;
  }
  const { slots, best } = pack(low)!;
  const rows = [];
  for (let end = slots.length; end > 0; end = best[end].start) rows.push(end);
  const spare = height - sky - best[slots.length].height;
  let top = sky;
  const tiers = rows.reverse().map((end, i) => {
    const row = slots.slice(best[end].start, end);
    const bottom = sky + best[end].height + Math.round(spare * (i + 1) / rows.length);
    const gap = (width - row.reduce((sum, s) => sum + s.width, 0)) / row.length;
    let left = gap / 2;
    for (const slot of row) {
      slot.x = Math.round(left);
      slot.y = bottom - 2 - slot.height;
      left += slot.width + gap;
    }
    const tier = { y: top, height: bottom - top };
    top = bottom;
    return tier;
  });
  return { sky, tiers, slots, pixelsPerUnit: low };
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
    const edge = 2;
    const start = index ? y : horizon;
    const gradient = ctx.createLinearGradient(0, start, 0, base);
    gradient.addColorStop(0, index ? '#102132' : '#243d49');
    gradient.addColorStop(.7, index < 3 ? '#365767' : '#294659');
    gradient.addColorStop(1, '#233d50');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, start, w, base - start - edge);
    ctx.fillStyle = '#507389';
    ctx.fillRect(0, base - edge, w, Math.max(1, edge / 4));
  });
}
