import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { findDeployedMachinesForRecipe, getBookmarkedRecipeIds, isManualCraftRecipe, pickRecipeForItem,
  type ChecklistStep, type CraftingPlanSpec, type SolvedChecklist } from './checklist-engine';
import { manualIssue, validRecipe } from './star-actions';
import { inspectMachine } from './star-order';

// Only the solved result belongs to the snapshot. Marks and receipts are separate overlays.
export interface ChecklistPin {
  solved: SolvedChecklist;
  route: string;
  time: string;
  source: string;
  stale: boolean;
  receipts: Map<string, string>;
}

export function planRoute(b: GtIdleLiveBridge, plan: CraftingPlanSpec) {
  const { id, targets, recipeOverrides, stopItems, deductStock } = plan;
  const state = b.Game.state;
  return JSON.stringify([id, targets, recipeOverrides, stopItems, deductStock, state.bookmarks,
    state.mode, !!(state.settings as { strict?: boolean })?.strict]);
}

export function pinChecklist(b: GtIdleLiveBridge, solved: SolvedChecklist, route: string): ChecklistPin {
  return {
    // Recipes can be page-world objects shared with the catalog. Copy nested maps too.
    solved: JSON.parse(JSON.stringify(solved)),
    route, time: new Date().toTimeString().slice(0, 5),
    source: b.Game.dimensions?.().find(d => d.id === solved.dim)?.name || solved.dim,
    stale: false, receipts: new Map(),
  };
}

export function routeChanged(b: GtIdleLiveBridge, plan: CraftingPlanSpec, pin: ChecklistPin) {
  if (pin.stale || pin.route !== planRoute(b, plan)) return true;
  const saved = getBookmarkedRecipeIds(b);
  return pin.solved.steps.some(s => {
    const r = b.RECIPE_BY_ID?.[s.recipeId];
    if (!r || !validRecipe(b, s.itemId, s.recipe) || isManualCraftRecipe(b, r) !== s.isManual) return true;
    const target = plan.targets.find(t => t.itemId === s.itemId);
    const chosen = (explicit?: string) => pickRecipeForItem(b, s.itemId, plan, saved, explicit).recipe?.id;
    // A target can also supply a different step as an intermediate.
    return !(target && chosen(target.recipeId ?? '') === r.id) && chosen() !== r.id;
  });
}

export interface LocalAction {
  batches: number;
  machines: string[];
  issue: string;
}

export function localAction(b: GtIdleLiveBridge, dim: string, step: ChecklistStep, visiting: boolean): LocalAction {
  const blocked = (issue: string): LocalAction => ({ batches: 0, machines: [], issue });
  const r = b.RECIPE_BY_ID?.[step.recipeId];
  if (!r || visiting) return blocked(visiting ? '参观中，无法操作' : '配方不可用');
  if (isManualCraftRecipe(b, r)) {
    if (typeof (b.Game.state.stats as { crafted?: number })?.crafted !== 'number') return blocked('无法核对合成回执');
    const n = Math.min(999, step.batches, b.Game.craftMax?.(r.id, dim) || 0);
    const issue = manualIssue(b, dim, r, n || 1);
    return issue ? blocked(issue) : { batches: n, machines: [], issue: '' };
  }
  const machines = findDeployedMachinesForRecipe(b, dim, r);
  if (!machines.length) return blocked('本地无匹配设备');
  let issue = '设备不可用';
  for (const id of machines) {
    const choice = inspectMachine(b, dim, id, r);
    if (!choice) continue;
    issue = choice.reason;
    if (!issue) break;
  }
  return { batches: 0, machines, issue };
}
