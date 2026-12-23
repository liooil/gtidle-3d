import { chargeRound } from './balance';
import type { CommandGame, Items, Arena, Position } from './types';

// The combat arena runs on its own clock. Only send movement and attacks
// through the battle API. Never advance the factory or grant loot here.
const directions = [{ x: 0, y: 0 }, ...Array.from({ length: 16 }, (_, i) =>
  ({ x: Math.cos(i * Math.PI / 8), y: Math.sin(i * Math.PI / 8) }))];
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function distance(x: number, y: number, shape: Arena['hazards'][number], time: number) {
  if (shape.type === 'rect') {
    return Math.hypot(x - clamp(x, shape.x, shape.x + shape.w), y - clamp(y, shape.y, shape.y + shape.h));
  }
  if (shape.type === 'circle') return Math.hypot(x - shape.x, y - shape.y) - shape.r;
  if (shape.type === 'beam') {
    const angle = shape.startAngle + shape.sweep * (time - shape.birth) / (shape.until - shape.birth);
    const u = Math.cos(angle), v = Math.sin(angle);
    const projection = clamp((x - shape.x) * u + (y - shape.y) * v, 0, shape.length);
    return Math.hypot(x - shape.x - projection * u, y - shape.y - projection * v) - shape.width / 2;
  }
  return Infinity;
}

// Compare short straight-line moves against visible missiles and warnings.
// Re-evaluate as the arena changes, keeping room to turn at the edges.
function dodge({ player: p, bounds: b, time, bullets, hazards, warnings }: Arena) {
  let best = Infinity, choice = directions[0];
  for (const dir of directions) {
    let cost = 0;
    for (let i = 1; i <= 10; i++) {
      const dt = i * 0.06;
      const x = clamp(p.x + dir.x * 180 * dt, b.x + p.r, b.x + b.w - p.r);
      const y = clamp(p.y + dir.y * 180 * dt, b.y + p.r, b.y + b.h - p.r);
      let gap = 55;
      for (const m of bullets) {
        const dx = x - m.x - m.vx * dt, dy = y - m.y - m.vy * dt;
        if (Math.abs(dx) < 80 && Math.abs(dy) < 80) gap = Math.min(gap, Math.hypot(dx, dy) - m.r);
      }
      for (const h of hazards) {
        if (time + dt < h.until) gap = Math.min(gap, distance(x, y, h, time + dt));
      }
      for (const w of warnings) {
        if (time + dt >= w.until) gap = Math.min(gap, distance(x, y, w, time + dt));
      }
      const edge = Math.min(x - b.x, b.x + b.w - x, y - b.y, b.y + b.h - y);
      cost += Math.max(0, 42 - edge) * 0.05;
      if (dt >= p.invuln) cost += (gap < p.r + 2 ? 10000 : (55 - gap) ** 2) / i;
      if (cost > best) break;
    }
    if (cost < best) { best = cost; choice = dir; }
  }
  return choice;
}

export function fightWither(g: CommandGame, items: Items, tool: string) {
  const wear = items[tool]?.electric ? 10 : 1;
  if (items[tool]?.toolKind !== 'sword' || g.count(tool) < wear) throw Error('请指定已有的剑，例如 wither fight tconSteelSword');
  const start = g.witherBattleInfo();
  if (!start.active) g.summonWither();
  else if (start.phase === 'defeat') throw Error('上次战斗已失败。用 wither retry 重新消耗召唤材料');
  else if (start.phase === 'victory') throw Error('已获胜，请用 wither claim 领奖');
  g.witherBattleAction('resume');
  let attacks = 0, paidRound = 0, move: Position | undefined;
  for (let frame = 0; frame < 12000; frame++) {
    const battle = g.witherBattleInfo();
    if (battle.phase === 'victory' || battle.phase === 'defeat') {
      return `${battle.phase === 'victory' ? '胜利' : '战败'} · 反击 ${attacks} 次，剩余生命 ${battle.playerHp}，` +
        (battle.phase === 'victory' ? '用 wither claim 领取下界之星' : '本次召唤材料已消耗');
    }
    // A transition still reports the previous round until the next dodge.
    if (battle.phase !== 'transition' && paidRound !== battle.round) {
      if (g.count(tool) < wear) {
        g.witherBattleAction('pause');
        return '剑的耐久已耗尽，更换武器后用 wither fight 继续';
      }
      chargeRound(g);
      paidRound = battle.round;
      move = undefined;
    }
    if (battle.phase === 'counter' && battle.elapsed >= 1.49) {
      g.attackWither(tool);
      attacks++;
    } else {
      if (battle.phase === 'dodge' && (!move || frame % 2 === 0)) move = dodge(battle.arena);
      g.stepWitherBattle(0.05, move);
    }
  }
  g.witherBattleAction('pause');
  return '战斗已暂停，用 wither fight 继续';
}
