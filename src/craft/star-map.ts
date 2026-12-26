import { starNote } from './star-note';
import type { Origin, StarHost } from './star-actions';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { craftIcon, escapeHtml as esc, glyph, hint } from './presentation';
import { isManualCraftRecipe, pickRecipeForItem, recipeOutputsMap } from './checklist-engine';
import { readBookmarks } from './bookmarks';
import { starFavorites, starTree, type Star } from './star-tree';
import { paintSky } from './star-sky';
import { nameLayer, placeNames, starFacts, type StarFact } from './star-names';

const round = Math.round;
const turn = Math.PI * 2;
const point = (r: number, a: number) => round(Math.cos(a) * r) + ' ' + round(Math.sin(a) * r);

function orbits(stars: Star[]) {
  let ticks = '';
  for (let i = 0; i < 360; i++) {
    const a = i * turn / 360;
    ticks += 'M' + point(i % 15 ? i % 5 ? 532 : 527 : 520, a) + 'L' + point(535, a);
  }
  const paths = stars.slice(1).map(s => {
    const p = s.parent!;
    const gap = s.radius - p.radius;
    const d = 'M' + point(p.radius, p.angle) + 'C' + point(p.radius + gap * .6, p.depth ? p.angle : s.angle - .48)
      + ' ' + point(s.radius - gap * .48, s.angle - .07) + ' ' + point(s.radius, s.angle);
    return `<path data-ray="${s.index}" d="${d}" pathLength="1" stroke="${s.color}" stroke-width="${s.depth < 3 ? 2.4 : 1.5}" style="--delay:${delay(s) - 260}ms"/>`;
  }).join('');
  const rings = [...new Set(stars.map(s => round(s.radius)).filter(Boolean))];
  return `<svg class="cs-sky" viewBox="-550 -550 1100 1100" aria-hidden="true" fill="none">
    <g class="cs-orbits" stroke="#a2dfff">
      <circle r="94" opacity=".42" stroke-dasharray="1 5"/>
      <circle r="74" stroke="#70f4ff" stroke-width="2" stroke-dasharray="41 8 4 8 8 86" opacity=".8"/>
      <circle r="80" stroke="#70f4ff" stroke-dasharray="2 3 16 65"/>
      <path d="${ticks}" opacity=".49"/><circle r="518" opacity=".23"/>
      <circle r="540" opacity=".14"/><circle r="513" stroke-dasharray="2 10" opacity=".5"/>
      ${[...new Set([...rings, 86, 222, 371])].map(r => `<circle r="${r}" opacity=".15"/>`).join('')}
      ${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${45*i})">
        <path d="M-7 -517L0 -528L7 -517L0 -506Z" fill="#0a2034" stroke="#9acbd7"/>
        <path d="M0 -521V-513 M-3 -517H3" stroke="#fff"/>
        <path d="M0 -495V-65" opacity=".12" stroke-dasharray="2 9"/>
      </g>`).join('')}
      ${stars[0].children.map(s => `<g stroke="${s.color}" transform="rotate(${s.angle*360/turn})">
        <circle r="518" stroke-width="3" stroke-dasharray="104 4000" stroke-dashoffset="52"/>
        <circle cx="518" r="4" fill="white"/>
      </g>`).join('')}
    </g><g class="cs-rays">${paths}</g>
    <g class="cs-dust">${stars.slice(1).map(s => {
      const r = s.radius + s.size/2 + 6;
      return `<path stroke="${s.color}" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 5 0.1 7" d="M${point(r,s.angle)}L${point(r+15,s.angle+.012)}"/>`;
    }).join('')}</g>
  </svg>`;
}

const delay = (s: Star) => s.depth ? 225 + s.depth * 242 + s.index % 8 * 17 : 0;
type View = { origin?: Origin; id: string; selected: number; zoom: number; x: number; y: number };
const view = (id: string): View => ({ id, selected: 0, zoom: 1, x: 0, y: 0 });

export function openStarMap(bridge: GtIdleLiveBridge, target: string,
  trigger: HTMLElement, host: StarHost, origin: Origin | undefined, leave: (id?: string, locate?: Origin) => void) {
  const dialog = document.createElement('dialog');
  dialog.id = 'craft-stars';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'cs-title');
  dialog.setAttribute('aria-description', '左右逐星选择，上下沿枝移动，回车换中心，退格返回。WASD 平移，加减缩放，0 复位。');
  const action = (key: string, label: string, text = label) =>
    `<button type="button" data-cs="${key}" ${hint(label)}>${text}</button>`;
  dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="cs-window"><div class="cs-stage"><div class="cs-world"></div></div></div>
    <div class="cs-title"><div>✦　溯 光　 /　合 成 星 图</div><div id="cs-title"></div></div>
    <div class="cs-trail">${action('back', '上一颗', '← 上一颗')}${action('home', '回到原目标', '起点')}</div>
    <div class="cs-exit">${action('skip', '跳过展开')}${action('close', '关闭星图', glyph('remove'))}</div>
    <div class="cs-branches"></div>
    <div class="cs-note"><div class="cs-caption" aria-live="polite"></div>
      <div class="cs-face" hidden></div><div class="cs-pins">
        <button type="button" class="cs-crown"></button>
        <button type="button" class="cs-ribbon"></button>
      </div>
      <div class="cs-actions">${action('root','以此为中心')}${action('lookup','查看配方')}</div>
    </div>
    <div class="cs-poem">循着微光，回到造物诞生之前。<div></div></div>
    <div class="cs-legend"><span class="cs-crown">收藏物品</span><span class="cs-ribbon">收藏配方</span>
      <button data-cs="materials" hidden></button><button data-cs="lens" hidden></button></div>
    <div class="cs-tools">${action('out','缩小','−')}<span></span>${action('in','放大','＋')}${action('reset','重置视角',glyph('locate'))}</div>
    <div class="cs-help">拖动平移　滚轮缩放　双击换星心</div>`;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const stage = el('.cs-stage'), world = el('.cs-world');
  const label = (id: string) => bridge.ITEMS[id]?.name || id;
  const icons = new Map<string,string>();
  const icon = (id: string) => {
    if (!icons.has(id)) icons.set(id, craftIcon(bridge.itemImage?.(id)) || '✦');
    return icons.get(id)!;
  };
  const unit = (id: string) => bridge.ITEMS[id]?.fluid ? ' mB' : '';
  const numbers = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 15 });
  const amount = (s: Star) => '× ' + numbers.format(s.count) + unit(s.id);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const trail: { view: View; stars: Star[] }[] = [];
  let marks = readBookmarks(bridge);
  let state = view(target);
  let stars: Star[] = [], buttons: HTMLButtonElement[];
  state.origin = origin;
  const initialDim = host.dim(), gameState = bridge.Game.state;
  const planId = host.plan().id;
  const linked = () => state.origin && host.plan().id === planId;
  const paintNames = nameLayer(stage);
  const materials = el<HTMLButtonElement>('[data-cs=materials]'), lens = el<HTMLButtonElement>('[data-cs=lens]');
  const planStamp = JSON.stringify(host.plan());
  const recipeStamp = () => JSON.stringify([gameState.mode, (gameState.settings as {strict?:boolean} | undefined)?.strict, [...marks.savedRecipes]]);
  const routes = new WeakMap<Star[], string>();
  let solvedRoute = recipeStamp();
  // A bookmark can affect another target without changing any branch in this view.
  function sameRoute() {
    const stamp = recipeStamp();
    if (routes.get(stars) === stamp) return true;
    const plan = host.plan(), saved = [...marks.savedRecipes];
    const rootRecipe = state.origin?.kind === 'target'
      ? plan.targets.find(t => t.itemId === state.id)?.recipeId ?? '' : state.origin?.recipe;
    for (const s of stars) {
      if (!s.recipe && !s.material) continue;
      const choice = pickRecipeForItem(bridge,s.id,plan,saved,s.parent ? undefined : rootRecipe);
      if (choice.recipe?.id !== s.recipe?.id) return false;
    }
    routes.set(stars,stamp);
    return true;
  }
  let latest = host.entry, facts = new Map<number, StarFact>(), steps = false, nextPoll = 0, wide = false;
  let names: ReturnType<typeof placeNames> = [], nameFrame = 0;
  function layoutNames() {
    cancelAnimationFrame(nameFrame);
    if (!facts.size && !names.length) return;
    nameFrame = requestAnimationFrame(() => {
      const next = placeNames(stars, facts, steps, disc, state, label, wide);
      for (const t of names) if (!next.some(n => n.index === t.index)) buttons[t.index].removeAttribute('data-named');
      for (const t of next) if (!names.some(n => n.index === t.index)) buttons[t.index].setAttribute('data-named','');
      names = next;
      paintNames(names,state.selected);
    });
  }
  function updateFact() {
    const info = el('.cs-fact');
    const text = facts.get(state.selected)?.text || '';
    if (info.textContent !== text) info.textContent = text;
    if (!state.selected && linked() && state.origin?.kind === 'target') {
      const t = latest?.targets.find(t => t.itemId === state.id);
      if (t) {
        const usage = '目标 ' + t.targetQty + unit(t.itemId) + ' · 现有 ' + t.owned + unit(t.itemId);
        if (el('.cs-usage').textContent !== usage) el('.cs-usage').textContent = usage;
      }
    }
  }
  function refreshFacts(initial = false) {
    const old = facts;
    const stale = linked() && !sameRoute();
    const solved = linked() && !stale ? latest : undefined;
    const enough = solved?.deductStock && state.origin?.kind === 'target' &&
      solved.targets.some(t => t.itemId === state.id && t.done);
    facts = solved && !enough ? starFacts(stars,solved,host.visiting()) : new Map();
    const count = solved?.counts.missingMaterials ?? 0;
    const summary = stale ? '选方已变 · 请重开' : !solved ? '' : count ?
      (solved.deductStock ? '整单缺 ' : '理论差 ') + count + ' 种 ›' :
      solved.materials.length ? (solved.deductStock ? '原料齐备' : '理论无差额') : '';
    materials.hidden = !summary;
    materials.disabled = !count;
    if (summary !== materials.textContent) materials.textContent = summary;
    const kinds = new Set([...facts].filter(([i]) => i !== 0).map(([,f]) => f.kind));
    lens.hidden = !kinds.has('step') || !kinds.has('need');
    if (!kinds.has('need')) steps = true;
    else if (lens.hidden || ![...old.values()].some(f => f.kind === 'need')) steps = false;
    const mode = steps ? '看原料' : '看工序';
    if (lens.textContent !== mode) lens.textContent = mode;
    if (!initial) {
      let changed = false;
      for (const s of stars) {
        const a = old.get(s.index), b = facts.get(s.index);
        if (a?.text === b?.text && a?.kind === b?.kind) continue;
        markStar(s);
        changed = true;
      }
      updateFact();
      if (changed) layoutNames();
    }
  }
  function solve() {
    latest = host.solve();
    solvedRoute = recipeStamp();
    if (linked()) refreshFacts();
    return latest;
  }
  let growthFrame = 0, skyFrame = 0, skyTimer = 0, lightTimer = 0;
  function extinguish() {
    window.clearTimeout(lightTimer);
    world.querySelector('.cs-return')?.remove();
    world.querySelectorAll('.cs-glow').forEach(b => b.classList.remove('cs-glow'));
  }
  function shine(s: Star, reaches: boolean) {
    extinguish();
    buttons[s.index].classList.add('cs-glow');
    if (s.parent && reaches) buttons[s.parent.index].classList.add('cs-glow');
    const ray = world.querySelector<SVGPathElement>('[data-ray="' + s.index + '"]');
    if (ray && !motion.matches) {
      const path = ray.cloneNode(false) as SVGPathElement;
      path.removeAttribute('data-ray');
      path.setAttribute('class', 'cs-return' + (reaches ? ' reaches' : ''));
      ray.after(path);
    }
    lightTimer = window.setTimeout(extinguish,980);
  }
  const face = starNote(bridge,{...host,solve},dialog,() => stars[state.selected],shine,() => linked() ? state.origin : undefined,
    o => travel(stars[state.selected],o), o => close(undefined,o), updateFact);
  function settle() {
    extinguish();
    cancelAnimationFrame(growthFrame);
    dialog.classList.remove('growing', 'priming');
  }
  function growStars() {
    // 首帧显示标题和控件，星心可聚焦。下一帧再为所有轨道和星体布局。
    dialog.classList.add('growing', 'priming');
    growthFrame = requestAnimationFrame(() => {
      growthFrame = requestAnimationFrame(play);
    });
  }
  function play() {
    dialog.classList.remove('priming');
    // 首次栅格化可能停顿数百毫秒。限制单帧推进量，保留每层的中间帧。
    const tracks = dialog.getAnimations({subtree:true}).flatMap(animation => {
      if (!(animation instanceof CSSAnimation) || !animation.animationName.startsWith('cs-')) return [];
      animation.pause();
      const timing = animation.effect!.getComputedTiming();
      return [{ animation, start: timing.delay ?? 0, end: Number(timing.endTime) }];
    });
    let elapsed = 0, last = 0;
    function advance(now: number) {
      if (last) elapsed += Math.min(34, now - last);
      last = now;
      for (let i = tracks.length - 1; i >= 0; i--) {
        const track = tracks[i];
        if (elapsed >= track.end) {
          track.animation.finish();
          tracks.splice(i, 1);
        } else if (elapsed >= track.start) track.animation.currentTime = elapsed;
      }
      growthFrame = requestAnimationFrame(tracks.length ? advance : settle);
    }
    growthFrame = requestAnimationFrame(advance);
  }
  function visibility() {
    settle();
    if (face.active()) face.reset(true);
    if (!document.hidden) {
      refreshBookmarks();
      if (linked()) solve();
      select(stars[state.selected],!!dialog.querySelector('[data-cs=relation]'));
    }
  }
  function close(id?: string, locate?: Origin) {
    if (!dialog.isConnected) return;
    settle();
    cancelAnimationFrame(skyFrame);
    cancelAnimationFrame(nameFrame);
    window.clearTimeout(skyTimer);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibility);
    motion.removeEventListener('change', settle);
    dialog.close();
    dialog.remove();
    trigger.focus({ preventScroll: true });
    face.reset();
    leave(id,locate);
  }
  let disc = 0;
  function move() {
    dialog.classList.toggle('panned', !!state.x || !!state.y || state.zoom > 1);
    world.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px) scale(${state.zoom * disc / 1100})`;
    el('.cs-tools span').textContent = round(state.zoom * 100) + '%';
    layoutNames();
  }
  function scheduleSky() {
    disc = stage.clientWidth;
    wide = matchMedia('(min-width:891px) and (min-aspect-ratio:6/5)').matches;
    cancelAnimationFrame(skyFrame);
    window.clearTimeout(skyTimer);
    skyFrame = requestAnimationFrame(() => {
      // 让首帧先提交，绘制星野独占一个任务，不与布局叠加。
      skyTimer = window.setTimeout(() => paintSky(el<HTMLCanvasElement>('canvas')), 0);
    });
  }
  function resize() {
    scheduleSky();
    move();
  }
  function zoom(factor: number, x = 0, y = 0) {
    settle();
    const z = Math.max(.45, Math.min(6, state.zoom * factor));
    state.x = x + (state.x - x) * z / state.zoom;
    state.y = y + (state.y - y) * z / state.zoom;
    state.zoom = z;
    move();
  }
  function trace(s: Star) {
    world.querySelectorAll('.lit').forEach(e => e.classList.remove('lit'));
    for (let p: Star | undefined = s; p?.parent; p = p.parent) {
      world.querySelector(`[data-ray="${p.index}"]`)?.classList.add('lit');
    }
  }
  function markStar(s: Star) {
    const b = buttons[s.index];
    const { item, recipe } = starFavorites(s, marks);
    b.toggleAttribute('data-favorite-item', item);
    b.toggleAttribute('data-favorite-recipe', recipe);
    const fact = facts.get(s.index);
    if (fact) b.dataset.fact = fact.kind;
    else if (b.hasAttribute('data-fact')) delete b.dataset.fact;
    const status = (item ? '，已收藏物品' : '') + (recipe ? '，已收藏配方' : '') + (fact ? '，' + fact.text : '');
    b.dataset.craftTip = label(s.id) + '　' + amount(s) + status;
    b.setAttribute('aria-label', label(s.id) + '，第 ' + s.depth + ' 层，' + amount(s) + status);
  }
  function showPins(s: Star) {
    const { item, recipe } = starFavorites(s, marks);
    const pin = (button: HTMLElement, kind: string, saved: boolean) => {
      button.textContent = (saved ? '已收藏' : '收藏') + kind;
      button.setAttribute('aria-pressed', String(saved));
      button.dataset.craftTip = saved ? '取消' + kind + '收藏' : '收藏' + kind;
    };
    const crown = el('.cs-pins .cs-crown'), ribbon = el('.cs-pins .cs-ribbon');
    crown.dataset.bookmarkItem = s.id;
    pin(crown, '物品', item);
    ribbon.hidden = !s.recipe;
    if (s.recipe) {
      ribbon.dataset.bookmarkRecipe = s.recipe.id;
      pin(ribbon, '配方', recipe);
    } else delete ribbon.dataset.bookmarkRecipe;
  }
  function refreshBookmarks() {
    const next = readBookmarks(bridge);
    if (marks.signature === next.signature) return;
    const previous = marks;
    marks = next;
    for (const s of stars) {
      const old = starFavorites(s, previous), now = starFavorites(s, marks);
      if (old.item !== now.item || old.recipe !== now.recipe) markStar(s);
    }
    showPins(stars[state.selected]);
    if (linked() && solvedRoute !== recipeStamp()) solve();
  }
  function select(s: Star, active = false) {
    extinguish();
    face.reset();
    const prev = buttons[state.selected];
    prev.tabIndex = -1;
    prev.setAttribute('aria-pressed', 'false');
    state.selected = s.index;
    const b = buttons[s.index];
    b.tabIndex = 0;
    b.setAttribute('aria-pressed', 'true');
    trace(s);
    const r = s.recipe;
    const manual = r && !r.castingOnly && isManualCraftRecipe(bridge,r);
    const machine = r && (manual ? '手工' :
      bridge.Game.recipeMachineLabel?.(r) || (r.machine && label(r.machine)) || '加工');
    const route = r && machine ? esc(machine) + ' · 每批 ' + recipeOutputsMap(r)[s.id] + unit(s.id) : '暂无可展开的配方';
    const actionable = active && r && (manual || r.machine) && !host.visiting() &&
      s.stop !== 'cycle' && !r.structure && !r.castingOnly;
    const rootTarget = linked() && state.origin?.kind === 'target' && !s.parent ? latest?.targets.find(t => t.itemId === s.id) : undefined;
    const usage = s.parent ? '用于 ' + esc(label(s.parent.id)) : rootTarget ? '目标 ' + rootTarget.targetQty + unit(s.id) + ' · 现有 ' + rootTarget.owned + unit(s.id) : '';
    const note = s.boundary || (s.stop === 'cycle' ? '与上游形成回环，止于此处' : s.stop ? '更远的星光未全部展开' : '');
    el('.cs-note').style.setProperty('--light', s.color);
    el('.cs-caption').innerHTML = `<div class="cs-portrait">${icon(s.id)}</div>
      <div class="cs-layer">${s.depth ? '第 ' + s.depth + ' 层' : '星 心'}　 /　${s.depth && linked() ? '本枝 ' : ''}${amount(s)}</div>
      <strong>${esc(label(s.id))}</strong>
      <div class="cs-fact"></div>
      <div ${r ? hint('配方 · ' + r.id) : ''}>${actionable ?
        '<button data-cs="preview" class="cs-inline">' + route + (manual ? '　合成 ›' : '　下单 ›') + '</button>' :
        s.boundary ? '<button class="cs-inline" data-cs="free">自由追溯 ›</button>' : route + (s.alternatives ? ' · 另 ' + s.alternatives + ' 条' : '')}</div>
      <div><span class="cs-usage">${usage}</span>${active ? ' <button data-cs="relation" class="cs-inline">看清单 ›</button>' : ''}</div>
      ${note ? '<div class="cs-stop">' + note + '</div>' : ''}`;
    el('[data-cs=root]').hidden = !s.parent || s.id === stars[0].id;
    showPins(s);
    updateFact();
    paintNames(names,state.selected);
  }
  let automatic = false;
  function focusStar(s: Star, silent = false) {
    automatic = silent;
    const b = buttons[s.index];
    const r = b.getBoundingClientRect(), area = stage.getBoundingClientRect();
    if (r.left < area.left || r.right > area.right || r.top < area.top || r.bottom > area.bottom) {
      state.x = -s.x * state.zoom * area.width / 1100;
      state.y = -s.y * state.zoom * area.width / 1100;
      move();
    }
    b.focus({ preventScroll: true });
    automatic = false;
  }
  function draw(grow: boolean, previous?: Star[]) {
    settle();
    // 返回时保留原枝条与选中索引；新星心才按最新收藏重新选配方。
    const o = linked() ? state.origin : undefined;
    const plan = host.plan();
    const index = plan.targets.findIndex(t => t.itemId === state.id);
    const target = o?.kind === 'target' ? plan.targets[index] : undefined;
    el('.cs-title>div').textContent = o ? '✧ ' + plan.name + ' · ' +
      (target ? '目标 ' + (index+1) + '/' + plan.targets.length : o.kind === 'step' ? '工序' : o.kind === 'material' ? '查原料' : '分枝') :
      origin ? '✧ 自由追溯' : '✦　溯 光　 /　合 成 星 图';
    stars = previous ?? starTree(bridge, state.id, marks.savedRecipes, o ? {
      plan, rootRecipe: target ? target.recipeId ?? '' : o.recipe
    } : undefined);
    if (o && !previous) routes.set(stars,recipeStamp());
    if (o && (!latest || solvedRoute !== recipeStamp() || ((previous || trail.length) && host.stockChanged()))) {
      latest = host.solve();
      solvedRoute = recipeStamp();
    }
    steps = false;
    names = [];
    refreshFacts(true);
    const root = stars[0];
    el('.cs-poem div').textContent = '本图 ' + stars.length + ' 颗星' +
      (stars.some(s => s.stop === 'limit') ? '　·　部分枝条未展开' : '');
    el('#cs-title').innerHTML = `${icon(root.id)}<strong>${esc(label(root.id))}</strong><span>${amount(root)}</span>`;
    el('.cs-trail').hidden = !trail.length;
    el('.cs-branches').innerHTML = root.children.length ? `<div>主 枝　 /　${root.children.length}</div>` +
      root.children.map(s => `<button data-branch="${s.index}" style="--light:${s.color}" ${hint(label(s.id))}>
        <i>${icon(s.id)}</i><span>${esc(label(s.id))}</span></button>`).join('') : '';
    world.innerHTML = orbits(stars) + stars.map(s => `<button type="button" data-star="${s.index}" tabindex="-1"
      style="--light:${s.color};--delay:${delay(s)}ms;left:${550+s.x}px;top:${550+s.y}px;width:${s.size}px;height:${s.size}px">${icon(s.id)}</button>`).join('');
    buttons = [...world.querySelectorAll('button')];
    stars.forEach(markStar);
    select(stars[state.selected]);
    move();
    if (grow && !motion.matches && !document.hidden) growStars();
  }
  function travel(s: Star, destination?: Origin) {
    if (!destination && stars[0].id === s.id) return;
    const next = destination ? destination.kind === 'branch' ? undefined : destination :
      linked() && !s.boundary ? {kind:'branch' as const,id:s.id,recipe:s.recipe?.id} : undefined;
    trail.push({ view: state, stars });
    state = view(destination?.id ?? s.id);
    state.origin = next;
    draw(true);
    focusStar(stars[0],true);
  }
  function back(home = false) {
    if (!trail.length) return;
    const previous = home ? trail[0] : trail[trail.length - 1];
    state = previous.view;
    trail.length = home ? 0 : trail.length - 1;
    draw(false, previous.stars);
    focusStar(stars[state.selected]);
  }
  dialog.oncancel = e => { e.preventDefault(); if (face.active()) face.reset(true); else close(); };
  dialog.onclose = () => close();
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.key.toLowerCase(), s = stars[state.selected];
    if (e.repeat && (key === 'enter' || key === ' ')) { e.preventDefault(); return; }
    if (key === 'escape') { if (face.active()) face.reset(true); else close(); }
    else if (key === 'backspace') back();
    else if (key === '+' || key === '=') zoom(1.25);
    else if (key === '-') zoom(.8);
    else if (key === '0') { Object.assign(state, { x: 0, y: 0, zoom: 1 }); move(); }
    else if (['w','a','s','d'].includes(key)) {
      state.x += (Number(key === 'a') - Number(key === 'd')) * 60;
      state.y += (Number(key === 'w') - Number(key === 's')) * 60;
      move();
    } else if (key.startsWith('arrow') && (e.target as Element).closest('.cs-lines')) return;
    else if (key.startsWith('arrow')) {
      settle();
      const step = key === 'arrowleft' ? -1 : 1;
      focusStar(key === 'arrowup' ? s.parent || s : key === 'arrowdown' ? s.children[0] || s :
        stars[(s.index + step + stars.length) % stars.length]);
    } else if (key === 'enter' && world.contains(document.activeElement)) {
      if (s.parent) travel(s);
      else { settle(); select(s,true); }
    }
    else if (key !== 'tab') return;
    else {
      settle();
      const all = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),.cs-lines[tabindex]')].filter(b => b.tabIndex >= 0 && b.getClientRects().length);
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    }
    e.preventDefault();
    if (key !== 'enter') settle();
  };
  const starAt = (t: EventTarget | null) => stars[Number((t as Element)?.closest<HTMLElement>('[data-star]')?.dataset.star)];
  world.addEventListener('focusin', e => { const s = starAt(e.target); if (s && !automatic) { settle(); select(s,true); } });
  world.onpointerover = e => { const s = starAt(e.target); if (s && !e.buttons) trace(s); };
  world.onpointerout = () => trace(stars[state.selected]);
  world.ondblclick = e => { const s = starAt(e.target); if (s) travel(s); };
  dialog.onwheel = e => {
    if ((e.target as Element).closest('.cs-branches,.cs-note')) return;
    e.preventDefault();
    e.stopPropagation();
    const r = stage.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.2 : 1/1.2, e.clientX - r.left - r.width/2, e.clientY - r.top - r.height/2);
  };
  let drag: { id: number; x: number; y: number; ox: number; oy: number } | undefined;
  let moved = false;
  dialog.onpointerdown = e => {
    moved = false;
    if (e.button || !e.isPrimary || (e.target as Element).closest('button:not([data-star]),.cs-note,.cs-branches')) return;
    settle();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: state.x, oy: state.y };
  };
  dialog.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    dialog.setPointerCapture(e.pointerId);
    state.x = drag.ox + dx;
    state.y = drag.oy + dy;
    move();
  };
  dialog.onpointerup = dialog.onpointercancel = () => { drag = undefined; };
  dialog.onclick = e => {
    const b = (e.target as Element).closest('button');
    // 只放行原版收藏委托，包括键盘激活。存档、上限与重绘均由原版处理。
    if (b?.matches('[data-bookmark-item],[data-bookmark-recipe]')) return;
    e.stopPropagation();
    if (moved && e.detail) return;
    if (!b) {
      if (face.active() && !(e.target as Element).closest('.cs-note')) face.reset(true);
      return;
    }
    if (dialog.classList.contains('growing') && (b.matches('[data-star],[data-branch]') || b.closest('.cs-note'))) settle();
    if (e.detail > 1 && b.matches('[data-cs=make],[data-cs=order]')) return;
    if (face.handle(b.dataset.cs || '')) return;
    if (b.dataset.nameStar) {
      const target = stars[Number(b.dataset.nameStar)];
      if (target) { settle(); focusStar(target); }
      return;
    }
    if (b.dataset.star && face.active()) face.reset();
    const s = stars[state.selected];
    if (b.dataset.star && (!el('.cs-caption').querySelector('.cs-inline') || Number(b.dataset.star) !== state.selected))
      select(stars[Number(b.dataset.star)],true);
    if (b.dataset.branch) focusStar(stars[Number(b.dataset.branch)]);
    switch (b.dataset.cs) {
      case 'materials': close(undefined,{kind:'material',id:''}); break;
      case 'lens':
        steps = !steps;
        lens.textContent = steps ? '看原料' : '看工序';
        layoutNames();
        break;
      case 'close': close(); break;
      case 'skip': settle(); focusStar(s); break;
      case 'back': back(); break;
      case 'home': back(true); break;
      case 'root': travel(s); break;
      case 'lookup': close(s.id); break;
      case 'in': zoom(1.25); break;
      case 'out': zoom(.8); break;
      case 'reset': settle(); Object.assign(state, { x: 0, y: 0, zoom: 1 }); move(); break;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  scheduleSky();
  draw(true);
  focusStar(stars[0],true);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', visibility);
  motion.addEventListener('change', settle);
  return { close, tick(force: boolean) {
    if (initialDim !== host.dim() || gameState !== bridge.Game.state || planId !== host.plan().id) return close();
    if (force) refreshBookmarks();
    face.tick();
    if (!linked() || document.hidden || dialog.classList.contains('growing') || performance.now() < nextPoll) return;
    nextPoll = performance.now() + 1400;
    if (JSON.stringify(host.plan()) !== planStamp) return close();
    refreshBookmarks();
    if (solvedRoute !== recipeStamp() || host.stockChanged()) solve();
  } };
}
