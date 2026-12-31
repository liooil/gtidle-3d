import type { SolvedChecklist } from './checklist-engine';

// One number per item, regardless of its location or how the map was opened.
// Step inputs already include their batch multiplier. Material rows and explicit
// targets take precedence over these inputs and must not be added a second time.
export function quantities(solved?: SolvedChecklist) {
  const need = new Map<string,number>();
  for (const step of solved?.steps ?? []) for (const i of step.inputs)
    need.set(i.itemId,(need.get(i.itemId) ?? 0) + i.needed);
  for (const m of solved?.materials ?? []) {
    if (m.isTool) need.delete(m.itemId); // Wear and item counts have different units.
    else need.set(m.itemId,m.needed);
  }
  for (const t of solved?.targets ?? []) need.set(t.itemId,t.targetQty);
  return need;
}

export function starReading(owned: number | undefined, need: number | undefined) {
  const known = owned != null && Number.isFinite(owned) && owned >= 0;
  if (need != null && Number.isFinite(need) && need >= 0)
    return (known ? owned : '?') + '/' + need;
  return known && owned > 0 ? String(owned) : '';
}

export function shortReading(text: string) {
  const [owned,need]=text.split('/');
  return Number(owned)<Number(need);
}

// Only starReading's numeric output is passed here. Keep the slash and demand
// together as ordinary text so the entire value is still a single hit target.
export function readingMarkup(text: string) {
  if (!shortReading(text)) return text;
  const [owned, need] = text.split('/');
  return '<b>'+owned+'</b>/'+need;
}
