import { demandOwned, STALE } from './checklist-pin';
import { starNote } from './star-note';
import type { Origin, StarHost } from './star-actions';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { craftIcon, glyph, hint } from './presentation';
import { pickRecipeForItem } from './checklist-engine';
import { readBookmarks } from './bookmarks';
import { choosePath, starFavorites, starTree, type Star } from './star-tree';
import { paintSky } from './star-sky';
import { quantities, starReading, arrangeStars, starLayout, starInk, readingMarkup, shortReading } from './star-quantity';
import { starCaption } from './star-caption';

const round = Math.round;
const turn = Math.PI * 2;
const point = (r: number, a: number) => round(Math.cos(a) * r) + ' ' + round(Math.sin(a) * r);

const edge = (p: Star, s: Star) => p.index + '/' + s.index;

function orbits(stars: Star[]) {
  let ticks = '';
  for (let i = 0; i < 360; i++) {
    const a = i * turn / 360;
    ticks += 'M' + point(i % 15 ? i % 5 ? 532 : 527 : 520, a) + 'L' + point(535, a);
  }
  const paths = stars.slice(1).flatMap(s => s.parents.map(p => {
    const gap = s.radius - p.radius;
    const d = p !== s.parents[0]
      ? 'M' + point(p.radius,p.angle) + 'Q' + point(Math.max(p.radius,s.radius)*.82,
        p.angle + Math.atan2(Math.sin(s.angle-p.angle),Math.cos(s.angle-p.angle))/2) + ' ' + point(s.radius,s.angle)
      : 'M' + point(p.radius, p.angle) + 'C' + point(p.radius + gap * .6, p.depth ? p.angle : s.angle - .48)
      + ' ' + point(s.radius - gap * .48, s.angle - .07) + ' ' + point(s.radius, s.angle);
    return `<path data-ray="${s.index}" data-from="${p.index}" d="${d}" pathLength="1" stroke-width="${s.depth < 3 ? 2 : 1.5}" style="--delay:${delay(s) - 260}ms"/>`;
  })).join('');
  const rings = [...new Map(stars.map(s => [s.depth, round(s.radius)])).values()].filter(Boolean);
  return `<svg class="cs-sky" viewBox="-550 -550 1100 1100" aria-hidden="true" fill="none">
    <g class="cs-orbits" stroke="#a9c1df">
      <circle r="94" opacity=".42" stroke-dasharray="1 5"/>
      <circle r="74" stroke="#d1e3ff" stroke-width="2" stroke-dasharray="41 8 4 8 8 86" opacity=".8"/>
      <circle r="80" stroke="#d1e3ff" stroke-dasharray="2 3 16 65"/>
      <path d="${ticks}" opacity=".49"/><circle r="518" opacity=".23"/>
      <circle r="540" opacity=".14"/><circle r="513" stroke-dasharray="2 10" opacity=".5"/>
      ${[...new Set([...rings, 86, 222, 371])].map(r => `<circle r="${r}" opacity=".15"/>`).join('')}
      ${Array.from({ length: 8 }, (_, i) => `<g transform="rotate(${45*i})">
        <path d="M-7 -517L0 -528L7 -517L0 -506Z" fill="#0a2034" stroke="#9acbd7"/>
        <path d="M0 -521V-513 M-3 -517H3" stroke="#fff"/>
        <path d="M0 -495V-65" opacity=".12" stroke-dasharray="2 9"/>
      </g>`).join('')}
      ${stars[0].children.map(s => `<g stroke="#9fbde7" opacity=".62" transform="rotate(${s.angle*360/turn})">
        <circle r="518" stroke-width="3" stroke-dasharray="104 4000" stroke-dashoffset="52"/>
        <circle cx="518" r="4" fill="white"/>
      </g>`).join('')}
    </g><g class="cs-rays">${paths}</g>
    <g class="cs-dust">${stars.slice(1).map(s => {
      const r = s.radius + s.size/2 + 6;
      return `<path stroke-width="2" stroke-linecap="round" stroke-dasharray="0.5 5 0.1 7" d="M${point(r,s.angle)}L${point(r+15,s.angle+.012)}"/>`;
    }).join('')}</g>
  </svg>`;
}

const delay = (s: Star) => s.depth ? 225 + s.depth * 242 + s.index % 8 * 17 : 0;
type View = { recipe?: string; id: string; selected: number; zoom: number; x: number; y: number };
const view = (id: string): View => ({ id, selected: 0, zoom: 1, x: 0, y: 0 });

export function openStarMap(bridge: GtIdleLiveBridge, target: string,
  trigger: HTMLElement, host: StarHost, leave: (id?: string, locate?: Origin, uses?: boolean) => void) {
  const dialog = document.createElement('dialog');
  dialog.id = 'craft-stars';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'cs-title');
  dialog.setAttribute('aria-description', '左右逐星选择，上下沿枝移动，共享星可在星注切换来路，回车换中心，退格返回。WASD 平移，滚轮缩放，0 复位。');
  const action = (key: string, label: string, text = label) =>
    `<button type="button" data-cs="${key}" ${text === label ? '' : hint(label)}>${text}</button>`;
  dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="cs-window"><div class="cs-stage"><div class="cs-world"></div></div></div>
    <div class="cs-title" id="cs-title">✧ 合成星图</div>
    <div class="cs-trail">${action('back', '上一颗', '← 上一颗')}${action('home', '回到原目标', '起点')}</div>
    <div class="cs-exit">${action('skip', '跳过展开')}${action('close', '关闭星图', glyph('remove'))}</div>

    <div class="cs-note"><div class="cs-lock" role="status"></div><div class="cs-caption" aria-live="polite"></div>
      <div class="cs-face" hidden></div><div class="cs-pins">
        <button type="button" class="cs-crown"></button>
        <button type="button" class="cs-ribbon"></button>
      </div>
      <div class="cs-actions">${action('root','以此为中心')}${action('lookup','查看配方')}</div>
    </div>
    <div class="cs-nav">${action('prev','上一星','‹')}${action('next','下一星','›')}</div>
    ${action('reset','重置视角',glyph('locate'))}
`;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const stage = el('.cs-stage'), world = el('.cs-world');
  const label = (id: string) => bridge.ITEMS[id]?.name || id;
  const icons = new Map<string,string>();
  const icon = (id: string) => {
    if (!icons.has(id)) icons.set(id, craftIcon(bridge.itemImage?.(id)) || '✦');
    return icons.get(id)!;
  };
  const unit = (id: string) => bridge.ITEMS[id]?.fluid ? ' mB' : '';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const trail: { view: View; stars: Star[] }[] = [];
  let marks = readBookmarks(bridge);
  let state = view(target);
  state.recipe = trigger.dataset.rid;
  const pin = host.pin;
  if (pin) el('.cs-lock').textContent = pin.stale ? STALE : '已固定 · 解锁后可修改计划';
  let stars: Star[] = [], buttons: HTMLButtonElement[];
  const initialDim = host.dim(), gameState = bridge.Game.state;
  const planId = host.plan().id;
  const planned = !!host.entry;
  const rootRecipe = () => state.recipe ?? pin?.solved.targets.find(t=>t.itemId===state.id)?.recipeId ??
    host.plan().targets.find(t=>t.itemId===state.id)?.recipeId ?? '';
  const planStamp = JSON.stringify(host.plan());
  const recipeStamp = () => JSON.stringify([gameState.mode, (gameState.settings as {strict?:boolean} | undefined)?.strict, [...marks.savedRecipes]]);
  const routes = new WeakMap<Star[], string>();
  let solvedRoute = recipeStamp();
  // A bookmark can affect another target without changing any branch in this view.
  function sameRoute() {
    const stamp = recipeStamp();
    if (routes.get(stars) === stamp) return true;
    const plan = host.plan(), saved = [...marks.savedRecipes];
    const explicit = rootRecipe();
    for (const s of stars) {
      if (!s.recipe && !s.material) continue;
      const choice = pickRecipeForItem(bridge,s.id,plan,saved,s.parent ? undefined : explicit);
      if (choice.recipe?.id !== s.recipe?.id) return false;
    }
    routes.set(stars,stamp);
    return true;
  }
  let latest = host.entry, nextPoll = 0;
  let ratios: string[] = [], stale = false;
  const unreadable = new Set<string>();
  let hovering: Star | undefined;
  const caption = starCaption(bridge,host,dialog,icon,() => planned ? latest : undefined, unreadable, s => ratios[s.index],
    path => { choosePath(path); trace(stars[state.selected]); }, s => focusStar(s));
  function updateCaption() {
    if (!face.active()) caption.show(stars[state.selected],stale);
  }
  function writeReading(s: Star, text: string) {
    const button = buttons[s.index];
    const current = button.querySelector('.cs-ratio');
    if (!text) { current?.remove(); return; }
    const span = current ?? document.createElement('span');
    span.innerHTML = readingMarkup(text);
    if (!current) {
      span.className = 'cs-ratio';
      span.setAttribute('aria-hidden','true');
      button.append(span);
    }
  }
  function refreshRatios(initial = false) {
    stale = !pin && planned && !sameRoute();
    const need = quantities(planned && !stale ? latest : undefined);
    const reader = planned ? undefined : bridge.Game.craftQuantityReader?.(host.dim());
    const cache = new Map<string,number | undefined>();
    // A missing reading and zero without demand both render nothing, but every
    // occurrence still needs an updated accessible name when stock recovers.
    const previousUnreadable = new Set(unreadable);
    unreadable.clear();
    let resize = false;
    for (const s of stars) {
      if (!cache.has(s.id)) cache.set(s.id,planned ? demandOwned(latest!,s.id) :
        reader?.owned(s.id) ?? bridge.Game.count?.(s.id,host.dim()));
      const value = cache.get(s.id);
      const unknown = (!planned || need.has(s.id)) && (value == null || !Number.isFinite(value) || value < 0);
      const changed = unknown !== previousUnreadable.has(s.id);
      if (unknown) unreadable.add(s.id);
      const ratio = planned && !need.has(s.id) ? '' : starReading(value,need.get(s.id));
      const old = ratios[s.index];
      if (old === ratio && !changed) continue;
      ratios[s.index] = ratio;
      if (!initial) {
        writeReading(s,ratio);
        markStar(s);
        resize ||= old.length !== ratio.length;
      }
    }
    if (resize) {
      const previous = diameter;
      layout();
      state.x *= diameter/previous;
      state.y *= diameter/previous;
      move();
    }
    if (!initial) updateCaption();
  }
  function solve() {
    latest = host.solve();
    solvedRoute = recipeStamp();
    if (planned) refreshRatios();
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
    const ray = s.parent && rays.get(edge(s.parent,s));
    if (ray && !motion.matches) {
      const path = ray.cloneNode(false) as SVGPathElement;
      path.removeAttribute('data-ray');
      path.removeAttribute('data-from');
      path.setAttribute('class', 'cs-return' + (reaches ? ' reaches' : ''));
      ray.after(path);
    }
    lightTimer = window.setTimeout(extinguish,980);
  }
  const face = starNote(bridge,{...host,solve,demand:fresh => {
    if (fresh) solve();
    return host.demand();
  },refresh:() => {
    if (!pin) {
      if (planned) solve();
      else refreshRatios();
    }
  }},dialog,() => stars[state.selected],shine,
    o => travel(stars[state.selected],o), o => close(undefined,o), updateCaption);
  function settle() {
    stopZoom();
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
    preview();
    settle();
    if (face.active()) face.reset(true);
    if (!document.hidden) {
      refreshBookmarks();
      if (planned) solve(); else refreshRatios();
    }
  }
  function close(id?: string, locate?: Origin, uses?: boolean) {
    if (!dialog.isConnected) return;
    settle();
    cancelAnimationFrame(skyFrame);

    window.clearTimeout(skyTimer);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibility);
    motion.removeEventListener('change', settle);
    dialog.close();
    dialog.remove();
    trigger.focus({ preventScroll: true });
    face.reset();
    leave(id,locate,uses);
  }
  let disc = 0, diameter = 0, slots: ReturnType<typeof starLayout>;
  function layout() {
    const small=stars.length<=10;
    diameter=disc*state.zoom;
    const font=small ? (disc>=600?19:16) : Math.min(15, Math.max(9,diameter*.018));
    world.style.width=world.style.height=diameter+'px';
    buttons.forEach((b,i)=>{
      const s=stars[i];
      const cap=small ? (s.depth ? 96 : 124) : Math.max(38,Math.min(90,s.size));
      const {size,height,stretch}=starInk(slots[i],diameter/1100,cap,font,ratios[i].length);
      const px=size+'px';
      if (b.style.width!==px) b.style.width=b.style.height=px;
      if (ratios[i]) {
        b.style.fontSize=height+'px';
        b.style.setProperty('--stretch',String(stretch));
      }
    });
    dialog.classList.toggle('dense',diameter>1100);
  }
  function move() {
    const away = !!state.x || !!state.y || state.zoom>1;
    dialog.classList.toggle('panned',away);
    world.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px)`;
  }
  function resetView() {
    preview();
    settle();
    Object.assign(state,{x:0,y:0,zoom:1});
    layout();
    move();
    updateCaption();
  }
  function scheduleSky() {
    disc = stage.clientWidth;

    cancelAnimationFrame(skyFrame);
    window.clearTimeout(skyTimer);
    skyFrame = requestAnimationFrame(() => {
      // 让首帧先提交，绘制星野独占一个任务，不与布局叠加。
      skyTimer = window.setTimeout(() => paintSky(el<HTMLCanvasElement>('canvas')), 0);
    });
  }
  function resize() {
    preview();
    stopZoom();
    const previous = diameter;
    scheduleSky();
    layout();
    state.x *= diameter/previous;
    state.y *= diameter/previous;
    move();
    updateCaption();
  }
  let wheelFrame=0;
  let goal={zoom:1,x:0,y:0};
  function stopZoom() {
    cancelAnimationFrame(wheelFrame);
    wheelFrame=0;
  }
  function advanceZoom() {
    const done=motion.matches || (Math.abs(goal.zoom-state.zoom)*disc<1 &&
      Math.abs(goal.x-state.x)<1 && Math.abs(goal.y-state.y)<1);
    for (const k of ['zoom','x','y'] as const)
      state[k]=done ? goal[k] : state[k]+(goal[k]-state[k])*.3;
    layout();
    move();
    wheelFrame=done ? 0 : requestAnimationFrame(advanceZoom);
  }
  function zoom(factor:number,x:number,y:number) {
    if (!wheelFrame) {
      settle();
      goal={zoom:state.zoom,x:state.x,y:state.y};
    }
    const z=Math.max(1,Math.min(Math.max(4,3300/disc),goal.zoom*factor));
    goal=z===1 ? {zoom:1,x:0,y:0} : {
      zoom:z, x:x+(goal.x-x)*z/goal.zoom, y:y+(goal.y-y)*z/goal.zoom
    };
    if (!wheelFrame) {
      if (motion.matches) advanceZoom();
      else wheelFrame=requestAnimationFrame(advanceZoom);
    }
  }
  // Each non-root occurrence has its own incoming edge, in star index order.
  const rays = new Map<string,SVGPathElement>();
  let traced = new Set<number>(), lit = new Set<string>();
  function trace(s: Star) {
    const next = new Set<number>(), links = new Set<string>();
    for (let p: Star | undefined = s; p; p = p.parent) {
      next.add(p.index);
      if (p.parent) links.add(edge(p.parent,p));
    }
    for (const i of traced) if (!next.has(i)) buttons[i].classList.remove('along');
    for (const i of next) if (!traced.has(i)) buttons[i].classList.add('along');
    for (const k of lit) if (!links.has(k)) rays.get(k)!.classList.remove('lit');
    for (const k of links) if (!lit.has(k)) rays.get(k)!.classList.add('lit');
    traced = next;
    lit = links;
  }
  function preview(s?: Star) {
    if (s?.index === state.selected) s = undefined;
    if (s === hovering) return;
    if (s && el('.cs-note').contains(document.activeElement)) {
      // Don't hide a keyboard user's focused action under a passing pointer.
      if (document.activeElement?.matches(':focus-visible')) return;
      focusStar(stars[state.selected],true);
    }
    hovering = s;
    dialog.classList.toggle('preview',!!s);
    trace(s ?? stars[state.selected]);
    if (s) caption.preview(s);
    else caption.restore();
  }
  function markStar(s: Star) {
    const b = buttons[s.index];
    const { item, recipe } = starFavorites(s, marks);
    b.toggleAttribute('data-favorite-item', item);
    b.toggleAttribute('data-favorite-recipe', recipe);
    const [owned,need] = ratios[s.index].split('/');
    const short = shortReading(ratios[s.index]);
    b.toggleAttribute('data-short',short);
    const status = (short ? '，低于需求' : '') + (item ? '，已收藏物品' : '') + (recipe ? '，已收藏配方' : '');
    const inventory = planned && !need ? '计划外' : (pin?'固定时':'') + (unreadable.has(s.id) ? '库存不可读' : '拥有 ' + (owned || '0') + unit(s.id));
    b.setAttribute('aria-label', label(s.id) + '，' + inventory +
      (need == null ? '' : '，需求 ' + need + unit(s.id)) + status);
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
    if (planned && solvedRoute !== recipeStamp()) solve();
  }
  function select(s: Star) {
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
    hovering = undefined;
    dialog.classList.remove('preview');
    caption.reset();
    updateCaption();
    el('[data-cs=root]').hidden = !s.parent || s.id === stars[0].id;
    showPins(s);
  }
  let automatic = false;
  function center(s: Star) {
    const width = ratios[s.index].length*(stars.length<=10 ? 13 : 10);
    state.x = -s.x*diameter/1100 - Math.max(0,width+16-disc*.43);
    state.y = -s.y*diameter/1100;
  }
  function focusStar(s: Star, silent = false) {
    automatic = silent;
    if (!silent && (state.zoom>1 || state.x || state.y)) {
      center(s);
      move();
    }
    buttons[s.index].focus({ preventScroll: true });
    automatic = false;
  }
  function draw(grow: boolean, previous?: Star[]) {
    settle();
    // 返回时保留原枝条与选中索引；新星心才按最新收藏重新选配方。
    if (planned && (!latest || solvedRoute !== recipeStamp() || ((previous || trail.length) && host.stockChanged()))) {
      latest = host.solve();
      solvedRoute = recipeStamp();
    }
    stars = previous ?? starTree(bridge, state.id, pin ? new Set(pin.saved) : marks.savedRecipes, planned ? {
      plan:host.plan(), pin, rootRecipe:rootRecipe(), need:quantities(latest)
    } : undefined);
    for (const k of ['prev','next']) el('[data-cs='+k+']').hidden = stars.length<=1;
    if (planned && !previous) routes.set(stars,recipeStamp());
    ratios = [];
    refreshRatios(true);
    if (!previous) arrangeStars(stars,ratios);
    slots=starLayout(stars,ratios);
    el('.cs-trail').hidden = !trail.length;
    world.innerHTML = orbits(stars) + stars.map(s => `<button type="button" data-star="${s.index}" data-depth="${s.depth}" tabindex="-1"
      style="--delay:${delay(s)}ms;left:${50+s.x/11}%;top:${50+s.y/11}%">${icon(s.id)}${ratios[s.index] ? '<span class="cs-ratio" aria-hidden="true">'+readingMarkup(ratios[s.index])+'</span>' : ''}</button>`).join('');
    buttons = [...world.querySelectorAll('button')];
    rays.clear();
    lit.clear();
    for (const ray of world.querySelectorAll<SVGPathElement>('[data-ray]'))
      rays.set(ray.dataset.from+'/'+ray.dataset.ray,ray);
    traced.clear();
    layout();
    stars.forEach(markStar);
    select(stars[state.selected]);
    move();
    if (grow && !motion.matches && !document.hidden) growStars();
  }
  function travel(s: Star, destination?: Origin) {
    if (!destination && stars[0].id === s.id) return;
    trail.push({ view: state, stars });
    state = view(destination?.id ?? s.id);
    if (!destination) state.recipe = s.recipe?.id;
    draw(true);
    focusStar(stars[0],true);
  }
  function back(home = false) {
    if (!trail.length) return;
    const previous = home ? trail[0] : trail[trail.length - 1];
    state = previous.view;
    trail.length = home ? 0 : trail.length - 1;
    draw(false, previous.stars);
    focusStar(stars[state.selected],true);
  }
  dialog.oncancel = e => { e.preventDefault(); if (face.active()) face.reset(true); else close(); };
  dialog.onclose = () => close();
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (e.ctrlKey || e.altKey || e.metaKey || (e.target instanceof HTMLInputElement && e.key !== 'Escape')) return;
    preview();
    const key = e.key.toLowerCase(), s = stars[state.selected];
    if (e.repeat && (key === 'enter' || key === ' ')) { e.preventDefault(); return; }
    if (key === 'escape') { if (face.active()) face.reset(true); else close(); }
    else if (key === 'backspace') back();
    else if (key === '0') resetView();
    else if (['w','a','s','d'].includes(key)) {
      state.x += (Number(key === 'a') - Number(key === 'd')) * 60;
      state.y += (Number(key === 'w') - Number(key === 's')) * 60;
      move();
    } else if (key.startsWith('arrow') && (e.target as Element).closest('.cs-lines')) return;
    else if (key.startsWith('arrow')) {
      settle();
      const step = key === 'arrowleft' ? -1 : 1;
      if (key === 'arrowdown' && s.children.length) s.children[0].parent = s;
      focusStar(key === 'arrowup' ? s.parent || s : key === 'arrowdown' ? s.children[0] || s :
        stars[(s.index + step + stars.length) % stars.length]);
    } else if (key === 'enter' && world.contains(document.activeElement)) {
      if (s.parent) travel(s);
      else { settle(); select(s); }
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
  const starAt = (t: EventTarget | null) => t instanceof Element ? stars[Number(t.closest<HTMLElement>('[data-star]')?.dataset.star)] : undefined;
  world.addEventListener('focusin', e => { const s = starAt(e.target); if (s && !automatic) { settle(); select(s); } });
  // A captured drag ending over a star also fires pointerover. Only deliberate
  // mouse motion should replace the note after a pan or wheel gesture.
  world.onpointermove = e => {
    const s = starAt(e.target);
    if (!s || e.buttons || e.pointerType !== 'mouse' || face.active() || dialog.classList.contains('growing')) return;
    preview(s);
  };
  world.onpointerout = e => {
    if (hovering && !starAt(e.relatedTarget)) preview();
  };
  world.ondblclick = e => { const s = starAt(e.target); if (s) travel(s); };
  dialog.onwheel = e => {
    if (!e.deltaY || (e.target as Element).closest('.cs-note')) return;
    e.preventDefault();
    e.stopPropagation();
    preview();
    const r = stage.getBoundingClientRect();
    zoom(Math.exp(-Math.sign(e.deltaY)*Math.min(1,Math.abs(e.deltaY)/(e.deltaMode?3:100))*.168), e.clientX - r.left - r.width/2, e.clientY - r.top - r.height/2);
  };
  let drag: { id: number; x: number; y: number; ox: number; oy: number } | undefined;
  let moved = false;
  dialog.onpointerdown = e => {
    moved = false;
    if (e.button || !e.isPrimary || (e.target as Element).closest('button:not([data-star]),.cs-note')) return;
    settle();
    // A drag starting on a number must not focus/select the star underneath.
    if (starAt(e.target)) e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: state.x, oy: state.y };
  };
  dialog.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    preview();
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
    if (dialog.classList.contains('growing') && (b.matches('[data-star]') || b.closest('.cs-note'))) settle();
    if (face.handle(b.dataset.cs || '')) return;
    if (caption.handle(b.dataset.cs || '')) return;
    const s = stars[state.selected];
    if (b.dataset.star) {
      const target=stars[Number(b.dataset.star)];
      if (face.active() || target!==s) select(target);
      focusStar(target,true);
    }
    switch (b.dataset.cs) {
      case 'prev': case 'next':
        settle();
        focusStar(stars[(state.selected + (b.dataset.cs === 'next' ? 1 : -1) + stars.length) % stars.length]);
        break;
      case 'close': close(); break;
      case 'skip': settle(); focusStar(s); break;
      case 'back': back(); break;
      case 'home': back(true); break;
      case 'root': travel(s); break;
      case 'lookup': close(s.id); break;
      case 'catalog-uses': close(s.id,undefined,true); break;
      case 'reset': resetView(); break;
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
    if ((!pin && initialDim !== host.dim()) || gameState !== bridge.Game.state || !host.bound() || planId !== host.plan().id) return close();
    if (pin?.stale && el('.cs-lock').textContent !== STALE) el('.cs-lock').textContent = STALE;
    if (force && !pin) refreshBookmarks();
    face.tick();
    if (document.hidden || dialog.classList.contains('growing') || performance.now() < nextPoll) return;
    nextPoll = performance.now() + 1400;
    if (!pin && JSON.stringify(host.plan()) !== planStamp) return close();
    if (!pin) refreshBookmarks();
    if (!planned) refreshRatios();
    else if (!pin && (solvedRoute !== recipeStamp() || host.stockChanged())) solve();
    else if (!face.active()) caption.update();
  } };
}
