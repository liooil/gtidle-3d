import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { getBookmarkedRecipeIds, isManualCraftRecipe, pickRecipeForItem, recipeOutputsMap,
  type CraftingPlanSpec, type SolvedChecklist } from './checklist-engine';
import { validRecipe } from './star-actions';

export const STALE = '计划已变，解锁后更新';
export interface Receipt {
  success?: string;
  failure?: string;
}

export interface PlanDemand {
  plan: CraftingPlanSpec;
  saved: string[];
  receipts: Map<string, Receipt>;
  pinned: boolean;
  solved: SolvedChecklist;
  route: string;
  stale: boolean;
}

export interface ChecklistPin extends PlanDemand {
  pinned: true;
  source: string;
  intermediate: Map<string,GtIdleRecipe>;
}

export function demandStep(solved: SolvedChecklist, id: string, recipeId: string, uses = false) {
  if (uses) return;
  const matches = solved.steps.filter(s => s.itemId === id && s.recipeId === recipeId &&
    Number.isFinite(recipeOutputsMap(s.recipe)[id]) && recipeOutputsMap(s.recipe)[id] > 0 && Number.isSafeInteger(s.batches) && s.batches > 0);
  return matches.length === 1 ? matches[0] : undefined;
}

export function demandOwned(solved: SolvedChecklist, id: string) {
  return solved.targets.find(t => t.itemId === id)?.owned ??
    solved.materials.find(m => m.itemId === id && !m.isTool)?.owned ??
    solved.steps.find(s => s.itemId === id)?.ownedOutput ??
    solved.steps.find(s => s.inputs.some(i => i.itemId === id))?.inputs.find(i => i.itemId === id)?.owned;
}

export function receiptText(record?: Receipt) {
  return [record?.success, record?.failure].filter(Boolean).join(' · ');
}

export function planRoute(b: GtIdleLiveBridge, plan: CraftingPlanSpec) {
  const { id, targets, recipeOverrides, stopItems, deductStock } = plan;
  const state = b.Game.state;
  return JSON.stringify([id, targets, recipeOverrides, stopItems, deductStock, state.bookmarks,
    state.mode, !!(state.settings as { strict?: boolean })?.strict]);
}

export function pinChecklist(b: GtIdleLiveBridge, solved: SolvedChecklist, route: string, plan: CraftingPlanSpec): ChecklistPin {
  const saved = getBookmarkedRecipeIds(b);
  // Preserve both choices when a target uses a different recipe as an intermediate.
  const snapshot: SolvedChecklist = JSON.parse(JSON.stringify(solved));
  const intermediate = new Map<string,GtIdleRecipe>();
  for (const step of snapshot.steps) {
    if (pickRecipeForItem(b,step.itemId,plan,saved).recipe?.id === step.recipeId)
      intermediate.set(step.itemId,step.recipe);
  }
  return {
    pinned: true, plan: JSON.parse(JSON.stringify(plan)), saved, intermediate,
    solved:snapshot, route, source: b.Game.dimensions?.().find(d => d.id === solved.dim)?.name || solved.dim,
    stale: false, receipts: new Map(),
  };
}

export function routeChanged(b: GtIdleLiveBridge, plan: CraftingPlanSpec, pin: ChecklistPin) {
  if (pin.stale || pin.route !== planRoute(b, plan)) return true;
  const saved = getBookmarkedRecipeIds(b);
  for (const t of pin.solved.targets) {
    const target = plan.targets.find(row=>row.itemId===t.itemId);
    if (pickRecipeForItem(b,t.itemId,plan,saved,target?.recipeId ?? '').recipe?.id !== t.recipeId) return true;
  }
  for (const [id,r] of pin.intermediate)
    if (pickRecipeForItem(b,id,plan,saved).recipe?.id !== r.id) return true;
  return pin.solved.steps.some(s => !validRecipe(b,s.itemId,s.recipe) || isManualCraftRecipe(b,s.recipe) !== s.isManual);
}
