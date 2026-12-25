import { machineStatus } from '../core/industrial';
import type { GtIdleRawContainer, GtIdleRawDevice } from '../gtidle/importer';
import type { MachineEntry } from './machine-roster';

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

export interface AlbumSlot {
  x: number; y: number; width: number; height: number;
}

export function albumLayout(width: number, height: number) {
  const ratio = width / height;
  const counts = ratio < .65 ? [4, 5, 5, 6, 6, 9, 9, 9, 9, 9, 9]
    : ratio < 1.15 ? [5, 6, 7, 8, 13, 14, 13, 14]
    : ratio > 2 ? [12, 14, 27, 27] : [7, 8, 11, 18, 18, 18];
  const sky = Math.round(height * (ratio < .65 ? .18 : .225));
  const weight = counts.reduce((sum, n) => sum + 1 / n, 0);
  let top = sky;
  const tiers = counts.map((n, i) => {
    const bottom = top + (height - sky) / (weight * n);
    const margin = width * (.025 - .014 * i / counts.length);
    const step = (width - margin * 2) / n;
    const slots = Array.from({ length: n }, (_, j): AlbumSlot => ({
      x: Math.round(margin + step * j), y: Math.round(top),
      width: Math.floor(step), height: Math.round(bottom) - Math.round(top),
    }));
    top = bottom;
    return slots;
  });
  return { sky, tiers };
}

// Only sample the illustrated skyline above the old baked shadows and footer.
// Rebuild the stepped steel decks at the viewport's aspect ratio.
export function paintStage(ctx: CanvasRenderingContext2D, skyline: HTMLImageElement) {
  const { width: w, height: h } = ctx.canvas;
  const { sky, tiers } = albumLayout(w, h);
  ctx.fillStyle = '#091827';
  ctx.fillRect(0, 0, w, h);
  const horizon = sky + Math.round(tiers[0][0].height * .29);
  const sw = Math.min(2560, Math.max(780, 350 * w / horizon));
  const sh = Math.max(220, Math.min(350, sw * horizon / w));
  ctx.drawImage(skyline, (2560 - sw) / 2, 0, sw, sh, 0, 0, w, horizon);
  tiers.forEach((tier, index) => {
    const { y, height } = tier[0];
    const base = y + height;
    const edge = Math.max(2, Math.round(height * .035));
    const start = index ? y : horizon;
    const gradient = ctx.createLinearGradient(0, start, 0, base);
    gradient.addColorStop(0, index ? '#102132' : '#243d49');
    gradient.addColorStop(.7, index < 3 ? '#365767' : '#294659');
    gradient.addColorStop(1, '#233d50');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, start, w, base - start - edge);
    ctx.fillStyle = '#507389';
    ctx.fillRect(0, base - edge, w, Math.max(1, edge / 4));
    ctx.fillStyle = '#ffc76b';
    for (const x of [w * .008, w * .992]) {
      for (let j = 0; j < 3; j++) ctx.fillRect(x - edge / 2, base - (2 + j) * edge, edge, edge * .45);
    }
    for (const slot of tier) {
      const x = slot.x + slot.width / 2, r = Math.min(slot.width, height) * .46;
      const cy = base - r * .54 - edge;
      ctx.fillStyle = '#08162299';
      ctx.beginPath();
      ctx.moveTo(x, cy - r * .49);
      ctx.lineTo(x + r, cy);
      ctx.lineTo(x, cy + r * .5);
      ctx.lineTo(x - r, cy);
      ctx.fill();
    }
  });
  return tiers.flat();
}
