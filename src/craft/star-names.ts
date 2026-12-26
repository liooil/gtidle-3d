import type { SolvedChecklist } from './checklist-engine';
import type { Star } from './star-tree';

export interface StarFact {
  kind: 'need' | 'ready' | 'step' | 'quiet';
  short: string;
  text: string;
}

const amount = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 15 });

// Map by material identity or exact producing recipe. Star.count is never a stock ledger.
export function starFacts(stars: Star[], solved: SolvedChecklist, visiting = false) {
  const facts = new Map<number, StarFact>();
  const materials = new Map(solved.materials.filter(m => !m.isTool).map(m => [m.itemId, m]));
  const steps = new Map(solved.steps.map(t => [t.recipeId, t]));
  const copies = new Map<string, number>();
  for (const s of stars) if (s.material) copies.set(s.id, (copies.get(s.id) ?? 0) + 1);
  for (const s of stars) {
    const m = s.material && materials.get(s.id);
    if (m) {
      const shared = copies.get(s.id)! > 1;
      const qty = amount.format(m.missing) + (m.isFluid ? ' mB' : '');
      const short = (solved.deductStock ? shared ? '共缺 ' : '缺 ' : '差 ') + qty;
      const text = m.missing > 0
        ? (solved.deductStock ? '整单还缺 ' : '理论差额 ') + qty + (shared ? ' · 同料合计一次' : '')
        : solved.deductStock ? '清单此料已齐' : '理论用量无差额';
      facts.set(s.index, { kind:m.missing ? 'need' : 'quiet', short, text });
      continue;
    }
    const step = s.recipe && steps.get(s.recipe.id);
    if (!step || step.itemId !== s.id || s.stop === 'cycle') continue;
    const batches = (solved.deductStock ? '计划 ' : '理论 ') + amount.format(step.batches) + ' 批';
    const ready = step.status === 'ready' && step.canCraftNow && !visiting && !step.recipe.structure && !step.recipe.castingOnly;
    const note = step.manualChecked ? ' · 已手动勾选' : ready ? ' · 可手作' : '';
    facts.set(s.index, {
      kind:step.manualChecked ? 'quiet' : ready ? 'ready' : 'step',
      short:ready ? '可手作' : batches,
      text:batches + note,
    });
  }
  return facts;
}

interface Point { x: number; y: number }
interface Projected extends Point { star: Star; r: number }
interface Title extends Point {
  index: number; kind: StarFact['kind']; label: string; short: string; width: number;
  angle: number; length: number; left: boolean; above: boolean; stacked: boolean;
}

// Keep type in screen space. A crowded sector can give up its inscription, never its stars.
export function placeNames(stars: Star[], facts: Map<number, StarFact>, steps: boolean,
  disc: number, view: Point & { zoom: number }, label: (id: string) => string, wide = false): Title[] {
  if (!facts.size || disc < 250) return [];
  const scale = view.zoom * disc / 1100, half = disc/2, small = disc < 520;
  const points: Projected[] = stars.map(star => ({
    star, x:view.x + star.x*scale, y:view.y + star.y*scale, r:star.size*scale/2,
  }));
  const choices = points.filter(({star:s,x,y,r}) => {
    const kind = facts.get(s.index)?.kind;
    return s.parent && Math.max(Math.abs(x),Math.abs(y)) + r < half &&
      (kind === 'ready' || kind === (steps ? 'step' : 'need'));
  });
  const result: Title[] = [];
  const used = new Set<string>();
  const dense = stars.length > 45;
  // Rank a bounded set of open corners. Short leaders with no intervening star win.
  for (const dx of [-1,1]) for (const dy of [-1,1]) {
    let best: Title | undefined, score = Infinity;
    for (const p of choices) for (const offset of dense ? [0] : [0, small ? 43 : 70]) {
      const {star:s,x,y,r} = p;
      if (used.has(s.id) || dx*x < -2 || dy*y < -2) continue;
      const fact = facts.get(s.index)!;
      const name = label(s.id);
      const ideal = 16 + name.length*(small ? 15 : 17) + fact.short.length*10 + (fact.kind === 'ready' ? 10 : 0);
      const stacked = small && ideal > 106;
      const width = stacked ? Math.min(110,Math.max(76,name.length*15+4,fact.short.length*9)) : Math.min(small ? 106 : 180, ideal);
      const cx = dx * Math.min(half-width/2-(small ? 21 : 12), dense ? half*.82 : Math.max(width/2+6, Math.abs(x)+width*.65));
      const edge = wide && dx < 0 ? half*(dy < 0 ? .65 : .74) : half-25;
      const cy = dy * Math.min(edge, dense ? half*.86 : Math.max(half*.34, Math.abs(y)+r+(small ? 47 : 67))+offset);
      if (Math.abs(cx) < width/2+3) continue;
      const left = x < cx, above = y > cy;
      const u = cx + (left ? -1 : 1)*width/2, v = cy + (above ? 1 : -1)*(stacked ? 19 : 13);
      const dist = Math.hypot(x-u,y-v);
      if (dist < r+5) continue;
      let rank = Math.max(dist,r+20) + (ideal > width ? disc*.4 : 0) - (fact.kind === 'ready' ? disc : 0);
      if (rank >= score) continue;
      const a = (x-u)/dist, b = (y-v)/dist;
      for (const q of points) {
        const gap = q.r+4;
        if (Math.abs(cx-q.x) < width/2+gap && Math.abs(cy-q.y) < (stacked ? 19 : 17)+gap) { rank = Infinity; break; }
        if (q === p) continue;
        const along = (q.x-u)*a + (q.y-v)*b;
        if (along > 0 && along < dist && Math.abs((q.y-v)*a-(q.x-u)*b) < q.r+1) rank += disc*.3;
      }
      if (rank >= score) continue;
      score = rank;
      best = { index:s.index, x:cx, y:cy, width, length:dist-r-2, angle:Math.atan2(b,a),
        left, above, stacked, kind:fact.kind, label:name, short:fact.short };
    }
    if (best) { result.push(best); used.add(stars[best.index].id); }
  }
  return result;
}

export function nameLayer(stage: HTMLElement) {
  const layer = document.createElement('div');
  layer.className = 'cs-names';
  stage.append(layer);
  const nodes = new Map<number, HTMLButtonElement>();
  return (names: Title[], selected: number) => {
    for (const [id,b] of nodes) if (!names.some(t => t.index === id)) {
      nodes.delete(id);
      b.remove();
    }
    for (const t of names) {
      let b = nodes.get(t.index);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1;
        b.dataset.nameStar = String(t.index);
        b.innerHTML = '<span></span><small></small>';
        nodes.set(t.index,b);
        layer.append(b);
      }
      const key = JSON.stringify(t);
      if (b.dataset.position !== key) {
        b.dataset.position = key;
        b.className = 'cs-name ' + t.kind + (t.left ? ' west' : '') + (t.above ? ' north' : '') + (t.stacked ? ' stacked' : '');
        b.style.cssText = `left:${t.x}px;top:${t.y}px;width:${t.width}px;--ray:${t.length}px;--angle:${t.angle}rad`;
        b.firstElementChild!.textContent = t.label;
        b.lastElementChild!.textContent = t.short;
      }
      b.hidden = t.index === selected;
    }
  };
}
