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

const footprint = (text='') => Math.max(1.18,Math.min(1.88,.52+text.length*.19));

// Preserve the tree's cyclic order, including the seam at the end of each ring.
// Spread crowded siblings around their own ring, never enlarge the viewport.
export function arrangeStars(stars: Star[], readings: string[] = []) {
  const rings: Star[][] = [];
  for (const s of stars) (rings[s.depth] ??= []).push(s);
  const tau = Math.PI*2;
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
  for (const row of rings.slice(1)) {
    const n = row.length;
    const central = row[0].depth===1;
    const radius = central ? Math.max(150,row[0].radius) : row[0].radius;
    if (central) {
      // Keep the lower right of the central icon clear for its reading.
      for (const s of row) s.angle = .7 + ((s.angle-.7)%tau+tau)%tau;
      row.sort((a,b)=>a.angle-b.angle);
      const spacing = Math.min(.62,4.5/Math.max(1,n-1));
      let next = 1.5;
      for (const [i,s] of row.entries()) {
        s.angle = Math.min(6-(n-i-1)*spacing,Math.max(next,s.angle));
        next = s.angle+spacing;
        s.radius = radius;
        s.x = Math.cos(s.angle)*radius;
        s.y = Math.sin(s.angle)*radius;
      }
      continue;
    }
    const gap = Math.min(tau/n, 2*Math.asin(Math.min(1, 42/radius)));
    row.sort((a,b)=>a.angle-b.angle);
    const angles = row.map(s=>s.angle);
    let last = -Infinity;
    for (let i=-n;i<n;i++) {
      const j = (i+n)%n;
      last = Math.max(angles[j] + (i<0 ? -tau : 0),last+gap);
      if (i<0) continue;
      const s = row[j];
      s.angle = last;
      s.radius = radius;
      s.x = Math.cos(s.angle)*radius;
      s.y = Math.sin(s.angle)*radius;
    }
  }
  // Reserve a rectangular footprint for each icon and its lower-right text.
  // Relax neighbours once, in world units. Positions then stay fixed across
  // inventory changes and wheel frames, including stars with no stock yet.
  const pitch = Math.min(102, 818 / Math.sqrt(stars.length));
  const aspect=stars.map((_,i)=>footprint(readings[i]));
  for (let pass=0; pass<48; pass++) {
    let moved = false;
    for (let i=1; i<stars.length; i++) {
      const a=stars[i];
      for (let j=0; j<i; j++) {
        const b=stars[j], dx=a.x-b.x, dy=a.y-b.y;
        const distance=Math.max(Math.abs(dx)/aspect[dx>0?j:i],Math.abs(dy),.01);
        const gap=pitch*(j ? 1 : 1.85);
        if (distance>=gap-.05) continue;
        const push=(gap/distance-1)*(j ? .51 : 1);
        a.x+=dx*push;
        a.y+=dy*push;
        if (j) { b.x-=dx*push; b.y-=dy*push; }
        moved=true;
      }
      const radius=Math.sqrt(a.x*a.x+a.y*a.y);
      if (radius>516) { a.x*=516/radius; a.y*=516/radius; }
      a.x=Math.min(543-pitch*(aspect[i]-.33),a.x);
      a.y=Math.min(505,a.y);
    }
    if (!moved) break;
  }
  for (const s of stars.slice(1)) {
    s.radius=Math.hypot(s.x,s.y);
    s.angle=Math.atan2(s.y,s.x);
  }
}

// Measure in normalized coordinates once per tree. A pair is separated along
// at least one axis. Reserve room on that axis for the left/upper star's text.
export function starLayout(stars: Star[], readings:string[] = []) {
  const small=stars.length<=10;
  const aspect=stars.map((_,i)=>small ? 1.34 : footprint(readings[i]));
  const slots=stars.map(s=>({
    icon:small ? (s.depth ? 158 : 210) : Math.max(s.size,35),
    right:548-s.x, bottom:548-s.y
  }));
  for (let i=1;i<stars.length;i++) for (let j=0;j<i;j++) {
    const dx=stars[i].x-stars[j].x, dy=stars[i].y-stars[j].y;
    const span=Math.max(Math.abs(dx)/aspect[dx>0?j:i],Math.abs(dy));
    for (const k of [i,j]) slots[k].icon=Math.min(slots[k].icon,span*(small ? .86 : .59));
  }
  for (let i=1;i<stars.length;i++) for (let j=0;j<i;j++) {
    const dx=stars[i].x-stars[j].x, dy=stars[i].y-stars[j].y;
    if (Math.abs(dx)>Math.abs(dy)*aspect[dx>0?j:i]) {
      const l=slots[dx>0?j:i], r=slots[dx>0?i:j];
      l.right=Math.min(l.right,Math.abs(dx)-r.icon*.51);
    } else {
      const t=slots[dy>0?j:i], b=slots[dy>0?i:j];
      t.bottom=Math.min(t.bottom,Math.abs(dy)-b.icon*.51);
    }
  }
  return slots;
}

export function starInk(slot: ReturnType<typeof starLayout>[number], scale:number, cap:number, font:number, length:number) {
  const size=Math.min(cap,slot.icon*scale);
  const height=Math.min(font,(slot.bottom*scale-size*.2)*.94);
  const width=(slot.right*scale-size*.1)*.94;
  return {size,height,stretch:Math.min(1,width/(Math.max(1,length)*height*.58))};
}
