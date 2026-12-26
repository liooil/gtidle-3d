import type { SolvedChecklist } from './checklist-engine';
import type { Star } from './star-tree';

// Inputs already include the batch multiplier. Never sum path counts or deficits.
export function quantities(solved: SolvedChecklist | undefined, target?: string) {
  const inputs = new Map<string, number>();
  for (const step of solved?.steps ?? []) for (const i of step.inputs)
    inputs.set(i.itemId,(inputs.get(i.itemId) ?? 0) + i.needed);
  const materials = new Map(solved?.materials.map(m => [m.itemId,m]));
  const root = solved?.targets.find(t => t.itemId === target);
  return (s: Star) => {
    if (!s.parent && root?.itemId === s.id) return root.targetQty;
    const m = materials.get(s.id);
    if (m?.isTool || s.stop === 'cycle' || (s.boundary && !s.material)) return;
    if (s.material) return m?.needed;
    return inputs.get(s.id);
  };
}

// BFS makes the first ring a contiguous prefix. Leave the full graph intact for back navigation.
export function nearStars(all: Star[]) {
  const root: Star = {...all[0],children:[],color:'#b1d9ef'};
  const n = all[0].children.length;
  root.children = all[0].children.map((s,i) => {
    const angle = -Math.PI/2 + (i - (n === 3 ? .5 : n === 7 ? 1 : 0))*2*Math.PI/n;
    const radius = 380;
    return {...s,parent:root,children:[],color:root.color,angle,radius,
      x:Math.cos(angle)*radius,y:Math.sin(angle)*radius};
  });
  return [root,...root.children];
}

// Allocate circumference per ring instead of magnifying the entire disc to
// accommodate one crowded sector. Preserve cyclic order and aim at the old
// angles wherever the preceding sibling leaves enough room.
export function spreadRings(stars: Star[]) {
  const tau = Math.PI*2;
  const rings: Star[][] = [];
  for (const s of stars) (rings[s.depth] ??= []).push(s);
  let radius = 0;
  for (const row of rings.slice(1)) {
    const n = row.length;
    radius = Math.max(radius + (radius ? 133 : 138),n * 118/tau);
    const min = 2*Math.asin(56/radius);
    row.sort((a,b)=>a.angle-b.angle);
    // A circular forward pass also reserves the gap across the seam.
    const angles = row.map(s=>s.angle);
    let last = -Infinity;
    for (let i=-n;i<n;i++) {
      const j = (i+n)%n;
      last = Math.max(angles[j] + (i<0 ? -tau : 0),last+min);
      if (i>=0) row[j].angle = last;
    }
    for (const s of row) s.radius=radius;
  }
  const diameter = Math.max(1,radius*1100/488);
  for (const s of stars) {
    s.radius *= 1100/diameter;
    s.x = Math.cos(s.angle)*s.radius;
    s.y = Math.sin(s.angle)*s.radius;
  }
  return diameter;
}

// Each asymmetric box encloses the icon, its pins and the clickable string.
// No per-star DOM measurement.
export function starLayout(stars: Star[], widths: number[], disc: number, full: boolean) {
  const large = disc >= 600;
  const sizes = stars.map(s => full ? Math.max(38, Math.min(76,s.size)) :
    s.depth ? (stars.length > 6 ? (large ? 82 : 50) : large ? 96 : 60) : large ? 124 : 74);
  const boxes = sizes.map((size,i) => ({
    left:size/2+4, top:size/2+10, right:Math.max(size/2+4,size*.14+widths[i]+5),
    bottom:Math.max(size/2+10,size*.26+26),
  }));
  let diameter = disc;
  for (const [i,a] of stars.entries()) for (let j=0;j<i;j++) {
    const b = stars[j], dx = b.x-a.x, dy = b.y-a.y;
    const w = dx>0 ? boxes[i].right+boxes[j].left : boxes[j].right+boxes[i].left;
    const h = dy>0 ? boxes[i].bottom+boxes[j].top : boxes[j].bottom+boxes[i].top;
    diameter = Math.max(diameter,1100*Math.min(w/Math.abs(dx),h/Math.abs(dy)));
  }
  return {diameter:Math.ceil(diameter),sizes};
}
