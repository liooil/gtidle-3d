import type { SolvedChecklist } from './checklist-engine';
import type { Star } from './star-tree';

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

// Small constellations keep their compact radial order.
export function arrangeStars(stars:Star[]){
  const tau=Math.PI*2;
  if (stars.length<=10) {
    // A long single chain does not need six squeezed concentric rings. Place
    // later ingredients in the nearest open arc around the first recipe.
    const n = stars[0].children.length;
    for (const s of stars.slice(1)) {
      s.radius = s.depth===1 ? 360 : 397;
      s.angle = -Math.PI/2 + (s.index-1-(n===3 ? .5 : 0))*tau/n;
      if (s.depth>1) {
        let best = -1;
        for (let k=0;k<=36;k++) for (const sign of [-1,1]) {
          const angle = s.parent!.angle + sign*k*tau/72;
          const dist = Math.min(...stars.slice(0,s.index).map(p=>
            Math.hypot(Math.cos(angle)*s.radius-p.x,Math.sin(angle)*s.radius-p.y)));
          const score = Math.min(372,dist)-k*.8;
          if (score>best) { best=score; s.angle=angle; }
        }
      }
      s.x=Math.cos(s.angle)*s.radius;
      s.y=Math.sin(s.angle)*s.radius;
    }
    return;
  }
}
