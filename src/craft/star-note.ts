import { inspectMachine, submitOrder, type MachineChoice } from './star-order';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { findDeployedMachinesForRecipe, pickRecipeForItem, isManualCraftRecipe, recipeOutputsMap } from './checklist-engine';
import { readBookmarks } from './bookmarks';
import { costs, relation, newOpportunities, manualIssue, makeManual, validRecipe, type Origin, type StarHost } from './star-actions';
import type { Star } from './star-tree';
import { escapeHtml as esc } from './presentation';

export function starNote(b: GtIdleLiveBridge, host: StarHost, dialog: HTMLDialogElement,
  current: () => Star, shine: (s: Star, reaches: boolean) => void,
  linked: () => Origin | undefined, go: (o: Origin) => void, locate: (o: Origin) => void, refreshUsage: () => void) {
  const note = dialog.querySelector<HTMLElement>('.cs-note')!;
  const face = note.querySelector<HTMLElement>('.cs-face')!;
  const label = (id: string) => b.ITEMS[id]?.name || id;
  const game = b.Game;
  const btn = (key: string, text: string) => '<button data-cs="' + key + '"' +
    (key.endsWith('-machine') ? ' aria-label="' + (key === 'next-machine' ? '下一台机器' : '上一台机器') + '"' : '') + '>' + esc(text) + '</button>';
  const unit = (id: string) => b.ITEMS[id]?.fluid ? ' mB' : '';
  const title = () => '<strong>' + esc(label(current().id)) + '</strong>';
  const signature = () => JSON.stringify([host.dim(), host.plan(), readBookmarks(b).signature, game.state.mode,
    (game.state.settings as {strict?: boolean})?.strict, current().recipe]);
  let informed = false;
  let stamp = '';
  let jump: (() => void) | undefined;
  let choice: MachineChoice | undefined;
  let machineIds: string[] = [];
  let watching = '';
  const dimAtOpen = host.dim(), stateAtOpen = game.state;
  let opener = '';
  function reset(restore = false) {
    stamp = '';
    jump = choice = undefined;
    watching = '';
    machineIds = [];
    face.hidden = true;
    face.replaceChildren();
    note.classList.remove('flipped');
    if (restore) refreshUsage();
    if (restore) note.querySelector<HTMLElement>('[data-cs="' + opener + '"]')?.focus({ preventScroll:true });
  }
  function show(lines: string[], extra = '', picker = '') {
    note.classList.add('flipped');
    face.hidden = false;
    face.innerHTML = title() + picker + '<div class="cs-lines" role="status">' + lines.map(l => '<div>' + esc(l) + '</div>').join('') +
      '</div><div class="cs-actions">' + btn('dismiss','返回') + extra + '</div>';
    note.scrollTop = 0;
    const list = face.querySelector<HTMLElement>('.cs-lines')!;
    if (list.scrollHeight > list.clientHeight) list.tabIndex = 0;
    face.querySelector<HTMLElement>('[data-cs=dismiss]')?.focus({preventScroll:true});
  }
  // Returning to a saved view preserves its geometry. Never silently execute a newly preferred recipe.
  function onRoute(s: Star) {
    const origin = linked();
    if (!origin) return true;
    const plan = host.plan();
    const target = plan.targets.find(t => t.itemId === origin.id);
    if (origin.kind === 'target' && !target) return false;
    const explicit = s.parent ? undefined : origin.kind === 'target' ? target?.recipeId ?? '' : origin.recipe;
    return pickRecipeForItem(b,s.id,plan,[...readBookmarks(b).savedRecipes],explicit).recipe?.id === s.recipe?.id;
  }
  const ready = (s?: Star) => !!s?.recipe && onRoute(s) && validRecipe(b,s.id,s.recipe) &&
    !manualIssue(b,host.dim(),s.recipe,1);
  function tick() {
    if (!watching || document.hidden) return;
    const d = game.state.devices.find(x => x.id === watching && x.dim === host.dim() && x.deployed);
    const status = '设备 · ' + (!d ? '已不可用' : d.paused ? '已暂停' : d.status || '状态未知');
    const line = face.querySelector('.cs-lines>div:last-child');
    if (line && line.textContent !== status) line.textContent = status;
  }
  function preview(direction = 0) {
    const s = current(), r = s.recipe;
    if (host.dim() !== dimAtOpen || game.state !== stateAtOpen || !r || !validRecipe(b,s.id,r) || host.visiting()) return show(['当前无法操作，请重新查看']);
    if (!onRoute(s)) return show(['清单选方已变化，请重新打开星图']);
    const plan = host.plan();
    const fact = relation(plan, host.solve(),s.id,r);
    const owned = game.craftQuantityReader?.(host.dim()).owned(s.id) ?? game.count?.(s.id,host.dim());
    const manual = isManualCraftRecipe(b,r) && !r.castingOnly;
    const lines = [
      ...(fact.row ? ['《' + plan.name + '》' + fact.text + (fact.different ? ' · 按本图配方' : '')] : []),
      ...(manual && owned != null ? ['现有 ' + owned + unit(s.id)] : []),
      ...costs(b,r,manual),
    ];
    if (!manual) {
      stamp = '';
      if (!direction) machineIds = findDeployedMachinesForRecipe(b,host.dim(),r);
      if (!machineIds.length) return show(['本维度未部署匹配设备',...lines]);
      const n = machineIds.length;
      const i = direction && choice ? (machineIds.indexOf(choice.id)+direction+n)%n : 0;
      choice = inspectMachine(b,host.dim(),machineIds[i],r);
      if (!choice) return show(['设备不可用，请重新查看']);
      const picker = '<div class="cs-machine">' + (n>1 ? btn('prev-machine','‹') : '') +
        '<span>' + esc(choice.name) + (n>1 ? ' · '+(i+1)+'/'+n : '') + '</span>' +
        (n>1 ? btn('next-machine','›') : '') + '</div>';
      if (!choice.reason) stamp = signature();
      show([choice.reason || '定量 1 批 · 输出到机器',choice.status,...choice.fluids,
        ...(fact.row ? [lines[0]] : []),...costs(b,choice.recipe || r,false)],
        choice.reason ? '' : btn('order',choice.list.length ? '排队 1 批' : '下单 1 批'),picker);
      if (direction) face.querySelector<HTMLElement>(direction > 0 ? '[data-cs=next-machine]' : '[data-cs=prev-machine]')?.focus();
      return;
    }
    if (typeof (game.state.stats as {crafted?: number})?.crafted !== 'number')
      return show(['当前版本无法核对合成回执']);
    const issue = manualIssue(b,host.dim(),r,1);
    if (issue) return show([issue,...lines]);
    stamp = signature();
    show(lines,btn('make','合成 1 批'));
  }
  function submit(order: boolean) {
    const saved = stamp;
    stamp = '';
    const s = current(), r = s.recipe, dim = host.dim();
    if (dim !== dimAtOpen || game.state !== stateAtOpen || !saved || !r || host.visiting() || document.hidden || saved !== signature() || !validRecipe(b,s.id,r))
      return show(['预览已失效，请重新查看']);
    if (order) {
      if (!choice || !findDeployedMachinesForRecipe(b,dim,r).includes(choice.id)) return show(['设备已变化，请重新选择']);
      const result = submitOrder(b,dim,r,choice);
      if (typeof result === 'string') return show([result]);
      watching = result.id;
      show([choice.name,result.text,'输出到机器 · 清单按库存计算','']);
      tick();
      return;
    }
    const before = host.solve();
    const countCrafted = () => (game.state.stats as { crafted?: number } | undefined)?.crafted;
    const count = countCrafted();
    const wasReady = ready(s.parent);
    const result = makeManual(b,dim,r,1,host.visiting());
    if (!result.ok) return show([result.msg || '操作未确认，请核对库存']);
    if (typeof count !== 'number' || countCrafted() !== count + 1)
      return show(['合成结果未确认，请核对库存']);
    const reaches = !wasReady && ready(s.parent);
    shine(s,reaches);
    const owned = game.craftQuantityReader?.(dim).owned(s.id) ?? game.count?.(s.id,dim);
    const lines = ['已合成 1 批 · ' + label(s.id) + ' ×' + recipeOutputsMap(r)[s.id] + unit(s.id),
      ...(owned == null ? [] : ['现有 ' + owned + unit(s.id)])];
    const outputs = new Set(Object.keys(recipeOutputsMap(r)).filter(k => recipeOutputsMap(r)[k] > 0));
    outputs.forEach(id => host.produced.add(id));
    if ((!linked() && !informed) || signature() !== saved) {
      if (reaches) lines.push(label(s.parent!.id) + '现在可以做了');
      return show(lines);
    }
    const after = host.solve();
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
          if (saved !== signature() || opportunity()?.itemId !== t.itemId) return show(['计划或库存已变化，请重新查看']);
          go({kind:'target',id:t.itemId});
        };
        return show(lines,btn('jump','去看 ›'));
      }
    }
    show(lines);
  }
  function handle(key: string) {
    if (key === 'dismiss') reset(true);
    else if (key === 'preview') { opener = key; preview(); }
    else if (key === 'next-machine' || key === 'prev-machine') preview(key === 'next-machine' ? 1 : -1);
    else if ((key === 'make' || key === 'order') && stamp) submit(key === 'order');
    else if (key === 'jump') jump?.();
    else if (key === 'relation') {
      opener = key;
      const s = current();
      informed = true;
      const plan = host.plan();
      const fact = relation(plan,host.solve(),s.id,s.recipe,!!linked() && s.material);
      const target = plan.targets.find(t=>t.itemId===s.id);
      const row = fact.row;
      jump = () => row && locate(row);
      show(['《' + plan.name + '》',
        ...(!linked() && target && !fact.text.startsWith('目标 ') ? ['需求 '+target.qty+unit(s.id)] : []),
        fact.text + (row?.kind === 'target' && !fact.different ? unit(s.id) : '') + (fact.text === '直接用于工序' && row ? ' · ' + label(row.id) : '')],
        row ? btn('jump','在清单中看') : '');
    } else if (key === 'free') go({kind:'branch',id:current().id});
    else return false;
    return true;
  }
  return { reset, handle, tick, active: () => !face.hidden };
}
