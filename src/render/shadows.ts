import { modelFor, visibleBlocks } from '../core/multiblock';
import type { RenderTheme, RenderVisual } from './renderer';
import { workshopContacts, type Contact } from './workshop';

export const shadowTint: Record<RenderTheme | 'portrait', [number, number, number, number]> = {
  classic: [.03, .035, .045, .42],
  ae: [.10, .11, .18, .32],
  endfield: [.14, .14, .12, .27],
  portrait: [.03, .06, .09, .48],
};

/** Follow drawMachine: only the workshop swaps a long case on quarter turns.
 * Generic boxes already have their world dimensions. Blueprints handle their
 * own facing, including the decorative base blocks of the smeltery. */
export function groundContacts(def: RenderVisual, rot: number): Contact[] {
  const { tileKey, w, d } = def;
  const plan = def.multiblock ? modelFor(def) : undefined;
  const base = plan && visibleBlocks(plan, rot, 'layer', 0);
  if (!base) return workshopContacts(tileKey, rot) ?? [{ x: 0, y: 0, w, d }];
  if (base.length === w * d) return [{ x: 0, y: 0, w, d }];

  // Preserve holes and missing corners. Merge matching runs in adjacent rows.
  const cells = new Set(base.map(p => p.y * w + p.x));
  const contacts: Contact[] = [];
  for (let y = 0; y < d; y++) {
    for (let x = 0; x < w;) {
      if (!cells.has(y * w + x)) { x++; continue; }
      const start = x;
      while (x < w && cells.has(y * w + x)) x++;
      const above = contacts.find(p => p.x === start && p.w === x - start && p.y + p.d === y);
      if (above) above.d++;
      else contacts.push({ x: start, y, w: x - start, d: 1 });
    }
  }
  return contacts;
}
