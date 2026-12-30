import { RecipeAction } from './recipe-action';
import { STALE } from './checklist-pin';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { pickRecipeForItem, recipeOutputsMap } from './checklist-engine';
import { readBookmarks } from './bookmarks';
import { relation, newOpportunities, manualIssue, validRecipe, type Origin, type StarHost } from './star-actions';
import type { Star } from './star-tree';
import { escapeHtml as esc } from './presentation';

export function starNote(b: GtIdleLiveBridge, host: StarHost, dialog: HTMLDialogElement,
  current: () => Star, shine: (s: Star, reaches: boolean) => void,
  go: (o: Origin) => void, locate: (o: Origin) => void, refreshUsage: () => void) {
  const note = dialog.querySelector<HTMLElement>('.cs-note')!;
  const face = note.querySelector<HTMLElement>('.cs-face')!;
  const label = (id: string) => b.ITEMS[id]?.name || id;
  const game = b.Game;
  const btn = (key: string, text: string) => '<button data-cs="' + key + '">' + esc(text) + '</button>';
  const unit = (id: string) => b.ITEMS[id]?.fluid ? ' mB' : '';
  const title = () => '<strong>' + esc(label(current().id)) + '</strong>';
  const signature = () => JSON.stringify([host.dim(), host.plan(), readBookmarks(b).signature, game.state.mode,
    (game.state.settings as {strict?: boolean})?.strict, current().recipe]);
  let informed = false;
  let jump: (() => void) | undefined;
  let action: RecipeAction | undefined;
  const drafts = new WeakMap<Star,string>();
  let opener = '';
  function reset(restore = false) {
    if (restore && action?.draft && !action.expired) drafts.set(current(),action.draft);
    if (!restore && current()) drafts.delete(current());
    jump = action = undefined;
    face.hidden = true;
    face.replaceChildren();
    note.classList.remove('flipped');
    if (restore) refreshUsage();
    if (restore) note.querySelector<HTMLElement>('[data-cs="' + opener + '"]')?.focus({ preventScroll:true });
  }
  function show(lines: string[], extra = '') {
    note.classList.add('flipped');
    face.hidden = false;
    face.innerHTML = title() + '<div class="cs-lines" role="status">' + lines.map(l => '<div>' + esc(l) + '</div>').join('') +
      '</div><div class="cs-actions">' + btn('dismiss','返回') + extra + '</div>';
    note.scrollTop = 0;
    const list = face.querySelector<HTMLElement>('.cs-lines')!;
    if (list.scrollHeight > list.clientHeight) list.tabIndex = 0;
    face.querySelector<HTMLElement>('[data-cs=dismiss]')?.focus({preventScroll:true});
  }
  // Returning to a saved view preserves its geometry. Never silently execute a newly preferred recipe.
  function onRoute(s: Star) {
    if (s.planRecipe) return false;
    if (!host.entry || host.demand().pinned) return true;
    const plan = host.plan();
    const explicit = s.parent ? undefined : s.recipe?.id;
    return pickRecipeForItem(b,s.id,plan,[...readBookmarks(b).savedRecipes],explicit).recipe?.id === s.recipe?.id;
  }
  const ready = (s?: Star) => !!s?.recipe && s.stop !== 'cycle' && onRoute(s) && validRecipe(b,s.id,s.recipe) &&
    !manualIssue(b,host.dim(),s.recipe,1);
  function tick() { action?.update(); }
  function preview() {
    const s = current(), r = s.recipe;
    if (!r || s.planRecipe || s.stop === 'cycle' || !validRecipe(b,s.id,r) || host.visiting())
      return show([host.demand().stale ? STALE : '当前无法操作，请重新查看']);
    if (!onRoute(s)) return show(['清单选方已变化，请重新打开星图']);
    const dim = host.dim();
    let wasReady = false, saved = '';
    note.classList.add('flipped');
    face.hidden = false;
    face.innerHTML = title()+'<div class="cs-actions">'+btn('dismiss','返回')+btn('lookup','查看配方')+'</div><div class="cs-outcome"></div>';
    action = new RecipeAction(b,host,s.id,r,undefined,drafts.get(s));
    face.querySelector('.cs-actions')!.before(action.el);
    action.update();
    note.scrollTop = 0;
    action.el.querySelector<HTMLElement>('[data-batch]')?.focus({preventScroll:true});
    action.beforeCraft = () => {
      saved = signature();
      wasReady = ready(s.parent);
    };
    const outcome = (lines:string[],extra = '') => {
      const result = face.querySelector<HTMLElement>('.cs-outcome')!;
      result.innerHTML = lines.map(esc).join(' · ')+extra;
      result.setAttribute('role','status');
    };
    action.crafted = (before,after) => {
      const reaches = !wasReady && ready(s.parent);
      shine(s,reaches);
      const lines: string[] = [];
      const outputs = new Set(Object.keys(recipeOutputsMap(r)).filter(k => recipeOutputsMap(r)[k] > 0));
      outputs.forEach(id => host.produced.add(id));
      if ((!host.entry && !informed) || signature() !== saved) {
        if (reaches) lines.push(label(s.parent!.id) + '现在可以做了');
        return outcome(lines);
      }
      const loss = after.targets.find(t => !t.done && before.targets.some(x => x.itemId === t.itemId && x.done));
      const enough = after.targets.find(t => outputs.has(t.itemId) && t.done &&
        before.targets.some(x => x.itemId === t.itemId && !x.done));
      if (loss) lines.push(label(loss.itemId) + '已低于目标数量');
      else if (enough && enough.itemId !== s.id) lines.push(label(enough.itemId) + '现有 ' + enough.owned + unit(enough.itemId));
      else if (reaches) lines.push(label(s.parent!.id) + '现在可以做了');
      else {
        let root = s;
        while (root.parent) root = root.parent;
        const opportunity = (now = host.solve()) => newOpportunities(before,now,outputs,root.id)
          .find(t => {
            const next = b.RECIPE_BY_ID?.[t.recipeId!];
            return next && validRecipe(b,t.itemId,next) && !manualIssue(b,dim,next,1);
          });
        const t = opportunity(after);
        if (t) {
          lines.push('《' + host.plan().name + '》的' + label(t.itemId) + '现在可以做了');
          jump = () => {
            if (saved !== signature() || opportunity()?.itemId !== t.itemId) return outcome(['计划或库存已变化，请重新查看']);
            go({kind:'target',id:t.itemId});
          };
          return outcome(lines,btn('jump','去看 ›'));
        }
      }
      outcome(lines);
    };
  }
  function handle(key: string) {
    if (key === 'dismiss') reset(true);
    else if (key === 'preview') { opener = key; preview(); }
    else if (key === 'lookup') {
      const s = current();
      if (action && !action.expired) host.transfer(action);
      else if (s.recipe && drafts.has(s)) host.transfer({item:s.id,recipe:s.recipe,draft:drafts.get(s)});
      return false;
    }
    else if (key === 'jump') jump?.();
    else if (key === 'relation') {
      opener = key;
      const s = current();
      informed = true;
      const plan = host.plan();
      const fact = relation(plan,host.solve(),s.id,s.recipe,s.material);
      if (host.demand().pinned) {
        fact.text = '固定时 · '+fact.text.replace('现有','持有').replace(' · 已手动勾选','') +
          (s.recipe && host.checked(s.recipe.id) ? ' · 已手动勾选' : '');
      }
      const target = plan.targets.find(t=>t.itemId===s.id);
      const row = fact.row;
      jump = () => row && locate(row);
      show(['《' + plan.name + '》',
        ...(target && !fact.text.startsWith('目标 ') ? ['需求 '+target.qty+unit(s.id)] : []),
        fact.text + (row?.kind === 'target' && !fact.different ? unit(s.id) : '') + (fact.text === '直接用于工序' && row ? ' · ' + label(row.id) : '')],
        row ? btn('jump','在清单中看') : '');
    } else return false;
    return true;
  }
  return { reset, handle, tick, active: () => !face.hidden };
}
