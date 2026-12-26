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

// Preserve the tree's cyclic order, including the seam at the end of each ring.
// Spread crowded siblings around their own ring, never enlarge the viewport.
export function arrangeStars(stars: Star[]) {
  const rings: Star[][] = [];
  for (const s of stars) (rings[s.depth] ??= []).push(s);
  const tau = Math.PI*2;
  if (stars.length<=10) {
    // A long single chain does not need six squeezed concentric rings. Place
    // later ingredients in the nearest open arc around the first recipe.
    const n = stars[0].children.length;
    stars[0].color='#b1d9ef';
    for (const s of stars.slice(1)) {
      s.color=stars[0].color;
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
}

// World coordinates are always normalized to 1100. The camera alone decides
// the disc diameter. Resolve collisions in screen pixels, without layout reads.
export function starLayout(stars: Star[], widths: number[], diameter: number, overview: boolean) {
  const small = stars.length<=10;
  const scale = diameter/1100;
  const caps = stars.map(s=>small ? (s.depth ? 96 : 124) : Math.max(38,Math.min(90,s.size)));
  const sizes = stars.map((s,i)=>Math.min(caps[i],(small ? (s.depth ? 158 : 210) : Math.max(35,s.size))*scale));
  let detail = 0;
  for (const [i,a] of stars.entries()) for (let j=0;j<i;j++) {
    const dx = Math.abs(stars[j].x-a.x), dy = Math.abs(stars[j].y-a.y);
    const limit = Math.max(dx,dy)*scale*.86;
    sizes[i]=Math.min(sizes[i],limit);
    sizes[j]=Math.min(sizes[j],limit);
    // Sufficient space for both icons, upper pins and the longer reading.
    const cap = Math.max(caps[i],caps[j]);
    const w = Math.max(cap+12,cap*.66+Math.max(widths[i],widths[j])+14);
    const h = Math.max(cap+22,cap*.8+44);
    detail = Math.max(detail,1100*Math.min(w/dx,h/dy));
  }
  const boxes = stars.map((s,i)=>{
    const x=s.x*scale, y=s.y*scale, r=sizes[i]/2;
    return {left:x-r-2,right:x+r+2,top:y-r-5,bottom:y+r+4};
  });
  const visible = stars.map((s,i)=>{
    if (!widths[i] || (sizes[i]<23 && s.depth)) return false;
    if (overview && stars.length>60 && s.depth>1) return false;
    const x=s.x*scale, y=s.y*scale;
    const left=x+sizes[i]*.12-4, top=y+sizes[i]*.25-5;
    const right=x+sizes[i]*.15+widths[i]+5, bottom=y+sizes[i]*.28+26;
    if (overview && (right>diameter/2-3 || bottom>diameter/2-3)) return false;
    if (boxes.some((b,j)=>i!==j && left<b.right && right>b.left && top<b.bottom && bottom>b.top)) return false;
    boxes.push({left,top,right,bottom});
    return true;
  });
  return {sizes,visible,detail:Math.ceil(detail)};
}
