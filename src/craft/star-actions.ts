import { liveCraftRecipe, type GtIdleLiveBridge, type GtIdleRecipe } from '../gtidle/bridge';
import { getCandidateRecipes, isManualCraftRecipe, recipeInputsMap, recipeOutputsMap, recipeToolsMap,
  type CraftingPlanSpec, type SolvedChecklist } from './checklist-engine';

export type Origin = { kind: 'target' | 'step' | 'material' | 'branch'; id: string; recipe?: string };
export interface StarHost {
  entry?: SolvedChecklist;
  produced: Set<string>;
  plan(): CraftingPlanSpec;
  dim(): string;
  visiting(): boolean;
  solve(): SolvedChecklist;
  owned(id: string): number | undefined;
  stockChanged(): boolean;
}

export function manualIssue(b: GtIdleLiveBridge, dim: string, r: GtIdleRecipe, n: number) {
  const g = b.Game;
  if (!g.craft || !g.craftMax || !g.craftError) return '当前版本不支持安全合成';
  if (r.castingOnly || r.structure || !isManualCraftRecipe(b, r)) return '非手工配方';
  if (!Number.isSafeInteger(n) || n < 1 || n > 999) return '批数超出范围';
  const max = g.craftMax(r.id, dim);
  return g.craftError(r, n, dim) || (!(max >= n) ? '材料或空间不足' : '');
}

export function makeManual(b: GtIdleLiveBridge, dim: string, r: GtIdleRecipe, n: number, visiting: boolean) {
  const msg = visiting ? '参观中，无法合成' : manualIssue(b, dim, r, n);
  return msg ? { ok: false as const, msg } : liveCraftRecipe(b, dim, r.id, n);
}

export function validRecipe(b: GtIdleLiveBridge, id: string, r: GtIdleRecipe) {
  const strict = (b.Game.state.settings as { strict?: boolean })?.strict;
  const live = b.RECIPE_BY_ID?.[r.id];
  return !!live && (!strict || !!live.audited) && !live.blocked && !live.buildingOnly &&
    Number.isFinite(recipeOutputsMap(live)[id]) && recipeOutputsMap(live)[id] > 0 &&
    getCandidateRecipes(b, id).some(c => c.id === r.id) && JSON.stringify(live) === JSON.stringify(r);
}

export function costs(b: GtIdleLiveBridge, r: GtIdleRecipe, manual: boolean) {
  const label = (id: string) => b.ITEMS[id]?.name || id;
  const rows = (map: Record<string, number>) => Object.entries(map).filter(([,n]) => n > 0)
    .map(([id,n]) => label(id) + ' ×' + n + (b.ITEMS[id]?.fluid ? ' mB' : '')).join('、');
  const wear = Object.entries(recipeToolsMap(r)).map(([id,n]) =>
    (b.Catalog?.toolLabel?.(id) || label(id)) + ' 耐久 −' + n);
  return [
    '产出　' + rows(recipeOutputsMap(r)),
    (manual && b.Game.state.mode === 'sandbox' ? '沙盒免材料　' : '用料　') + (rows(r.input ?? recipeInputsMap(r, manual)) || '无'),
    ...wear, ...(r.catalysts ? ['保留　' + rows(r.catalysts)] : []),
    ...(r.circuit != null ? ['电路配置 ' + r.circuit] : []),
    ...(r.eut ? [r.eut + ' EU/t'] : []),
    ...(r.steam ? ['蒸汽基准 ' + r.steam + ' mB'] : []),
    ...(r.fuelTicks ? ['燃料 ' + r.fuelTicks + ' 刻'] : []),
    ...(r.chanceOutputs ? ['另有概率产物'] : []),
  ];
}

export function relation(plan: CraftingPlanSpec, solved: SolvedChecklist, id: string, r?: GtIdleRecipe, material = false): {
  text: string; row?: Origin; different?: boolean;
} {
  if (!plan.targets.length) return { text:'还没有目标' };
  const m = solved.materials.find(x => !x.isTool && x.itemId === id);
  const raw = m && {
    text:(m.missing ? (solved.deductStock ? '清单缺 ' : '理论差额 ') + m.missing : '清单需 ' + m.needed) + (m.isFluid ? ' mB' : ''),
    row:{kind:'material' as const,id},
  };
  if (material && raw) return raw;
  const step = solved.steps.find(x => x.recipeId === r?.id && recipeOutputsMap(x.recipe)[id] > 0);
  const t = solved.targets.find(x => x.itemId === id);
  if (t && t.recipeId !== r?.id) return { text:'也是目标 · 清单用方不同', row:{kind:'target',id}, different:true };
  if (step) return {
    text:'同配方' + (plan.deductStock ? '共 ' : '理论 ') + step.batches + ' 批' + (step.manualChecked ? ' · 已手动勾选' : ''),
    row:{kind:'step',id:step.itemId,recipe:step.recipeId},
  };
  if (t) return {text:'目标 ' + t.targetQty + ' · 现有 ' + t.owned, row:{kind:'target',id}};
  if (raw) return raw;
  const uses = solved.steps.find(x => x.inputs.some(i => i.itemId === id));
  if (uses) return { text:'直接用于工序', row:{kind:'step',id:uses.itemId,recipe:uses.recipeId} };
  if (solved.byproducts.some(x => x.itemId === id)) return { text:'计划预计会产出它' };
  return { text:'当前清单没有对应行' };
}

// 同目标、同方、同计划的前后差异。只报告直接投入发生变化的独立就绪机会。
export function newOpportunities(before: SolvedChecklist, after: SolvedChecklist,
  produced: ReadonlySet<string>, excluded?: string) {
  if (before.dim !== after.dim || before.deductStock !== after.deductStock) return [];
  return after.targets.filter(t => {
    if (!t.recipeId || t.itemId === excluded || t.done ||
      !before.targets.some(x => x.itemId === t.itemId && x.recipeId === t.recipeId && x.targetQty === t.targetQty)) return false;
    const prev = before.steps.find(s => s.recipeId === t.recipeId);
    const step = after.steps.find(s => s.recipeId === t.recipeId);
    return step && prev && step.status === 'ready' && !step.manualChecked && step.isManual && step.canCraftNow &&
      prev.status === 'blocked' && !prev.manualChecked && !prev.canCraftNow &&
      recipeOutputsMap(step.recipe)[t.itemId] > 0 && step.inputs.some(i => produced.has(i.itemId) &&
        prev.inputs.some(p => p.itemId === i.itemId && p.owned < i.owned));
  });
}
