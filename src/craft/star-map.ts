import { demandOwned, STALE } from './checklist-pin';
import { starNote } from './star-note';
import type { Origin, StarHost } from './star-actions';
import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { craftIcon, glyph, hint } from './presentation';
import { pickRecipeForItem } from './checklist-engine';
import { readBookmarks } from './bookmarks';
import { starFavorites, starTree, type Star } from './star-tree';
import { paintSky } from './star-sky';
import { quantities, starReading, readingMarkup, shortReading } from './star-quantity';
import { starCaption } from './star-caption';


import { starView } from './star-view';
import { compactHeader, field, refit } from './star-field';
import { navigateCatalog } from './catalog-navigation';
import { starGestures } from './star-touch';

const edge = (p: Star, s: Star) => p.index + '/' + s.index;
function glow({groups,pos,D}:ReturnType<typeof field>){
  const clouds=groups.map(indices=>{
    const mean=(axis:'x'|'y')=>indices.reduce((s,i)=>s+pos[i][axis],0)/indices.length;
    const x=mean('x'),y=mean('y');
    const radius=(axis:'x'|'y',c:number)=>2.15*Math.sqrt(indices.reduce((s,i)=>s+(pos[i][axis]-c)**2,0)/indices.length)+D*.055;
    return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+radius('x',x)+'" ry="'+radius('y',y)+'"/>';
  });
  return '<defs><radialGradient id="cs-fog"><stop stop-color="#528dd3" stop-opacity=".29"/><stop offset="1" stop-color="#325fa4" stop-opacity="0"/></radialGradient></defs>'+
    '<g class="cs-islands" transform="scale('+1100/D+')" fill="url(#cs-fog)">'+clouds.join('')+'</g>';
}
function sky(stars:Star[], layout:ReturnType<typeof field>){
 const rays=layout.edges.map(e=>`<path data-ray="${e.b}" data-from="${e.a}" class="${layout.pos[e.a].group!==layout.pos[e.b].group?'bridge':e.alt?'other':''}" d="${e.d}" pathLength="1" style="--delay:${delay(stars[e.b])-260}ms"/>`).join('');
 return `<svg class="cs-sky" viewBox="-550 -550 1100 1100" aria-hidden="true" fill="none">
 ${glow(layout)}
 <g class="cs-rays">${rays}</g></svg>`;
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
  dialog.setAttribute('aria-description', '左右逐星选择，上下沿枝移动，回车换中心，退格后退，Shift 加退格前进，Home 选星心。单指或 WASD 平移，双指捏合或滚轮缩放，0 复位。');
  const action = (key: string, label: string, text = label) =>
    `<button type="button" data-cs="${key}" ${text === label ? '' : hint(label)}>${text}</button>`;
  dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="cs-window"><div class="cs-stage"><div class="cs-world"></div></div></div>
    <div class="cs-title" id="cs-title">✧ 合成星图</div>
    <div class="cs-switch" role="group" aria-label="星图显示" hidden><button type="button" data-display="demand">按需</button><button type="button" data-display="all">自由探索</button></div>
    <div class="cs-exit">${action('skip', '跳过展开')}${action('close', '关闭星图', glyph('remove'))}</div>

    <div class="cs-note"><div class="cs-lock" role="status"></div><div class="cs-caption" aria-live="polite"></div>
      <div class="cs-face" hidden></div><div class="cs-pins">
        <button type="button" class="cs-crown"></button>
        <button type="button" class="cs-ribbon"></button>
      </div>
      <div class="cs-actions">${action('root','以此为中心')}${action('lookup','查看配方')}</div>
    </div>
    <nav class="cs-nav" aria-label="物品浏览">${action('back','返回上一物品','←')}${action('forward','前进下一物品','→')}</nav>
    <div class="cs-mode" role="status"></div>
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
  const phone=matchMedia('(max-width:890px), (max-aspect-ratio:6/5)');
  const modeName={makes:'配方',uses:'用途',runs:'可运行',mineral:'矿物'};
  let changing=false,modeTimer=0;
  function historyButtons(){
    const v=bridge.craftView;
    for(const key of ['back','forward'] as const){
      const b=el<HTMLButtonElement>('[data-cs='+key+']');
      const next=(key==='back'?v?.history:v?.future)?.at(-1);
      const canonical=next&&(bridge.Catalog?.itemId?.(next.id)||next.id);
      b.disabled=!canonical||!bridge.selectCatalogItem||!bridge.ITEMS[canonical];
      const title=(key==='back'?'返回上一物品':'前进下一物品')+(next?' · '+label(next.id)+' · '+modeName[next.mode]:'');
      b.setAttribute('aria-label',title);
      b.dataset.craftTip=title;
    }
  }
  function navigate(to:{id:string}|'back'|'forward'){
    const v=bridge.craftView;
    if(!v||!bridge.selectCatalogItem||changing)return;
    const next = typeof to === 'string' ? (to === 'back' ? v.history : v.future).at(-1) : undefined;
    const raw = typeof to === 'string' ? next?.id : to.id;
    if (!raw) return;
    const id = bridge.Catalog?.itemId?.(raw) || raw;
    if(!bridge.ITEMS[id])return;
    if(typeof to!=='string'&&v.selected===id)return id;
    const saved={...v,history:v.history.slice(),future:v.future.slice()};
    changing=true;
    try{
      navigateCatalog(bridge,typeof to==='string'?to:{id,mode:'makes'});
      if (v.selected === id && v.mode === (next?.mode ?? 'makes')) return id;
    }catch{ /* A stale destination must not consume a history entry. */ }
    finally{changing=false}
    v.history.splice(0,v.history.length,...saved.history);
    v.future.splice(0,v.future.length,...saved.future);
    Object.assign(v,{...saved,history:v.history,future:v.future});
  }
  let marks = readBookmarks(bridge);
  let state = view(navigate({id:target})??target);
  state.recipe = trigger.dataset.rid;
  const pin = host.pin;
  if (pin?.stale) {
    dialog.classList.add('stale');
    el('.cs-lock').textContent = STALE;
  }
  let stars: Star[] = [], buttons: HTMLButtonElement[];
  let full: Star[] = [], source: Star[] = [], readings: string[] = [];
  let preference: boolean | undefined, filtered = false, pending = false;
  let initialDemand = false;
  const chooser = el('.cs-switch');
  const cameras = new Map<boolean, Pick<View,'x'|'y'|'zoom'>>();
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
    if (routes.get(full) === stamp) return true;
    const plan = host.plan(), saved = [...marks.savedRecipes];
    const explicit = rootRecipe();
    for (const s of full) {
      if (!s.recipe && !s.material) continue;
      const choice = pickRecipeForItem(bridge,s.id,plan,saved,s.parent ? undefined : explicit);
      if (choice.recipe?.id !== (s.planRecipe ?? s.recipe?.id)) return false;
    }
    routes.set(full,stamp);
    return true;
  }
  let latest = host.entry, nextPoll = 0;
  let ratios: string[] = [], stale = false;
  const unreadable = new Set<string>();
  let hovering: Star | undefined;
  const caption = starCaption(bridge,host,dialog,icon,() => planned ? latest : undefined, unreadable, s => ratios[s.index],
    s => focusStar(s));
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
    // Only this demand snapshot controls membership. Inventory in exploration
    // can change independently, even while the checklist is pinned.
    const byItem = new Map<string,string>();
    readings = full.map(({id}) => {
      if (!latest || !need.has(id)) return '';
      if (!byItem.has(id)) byItem.set(id,starReading(demandOwned(latest,id),need.get(id)));
      return byItem.get(id)!;
    });
    if (initial) return;
    pending = true;
    refreshVisible();
  }
  function visibleReadings() {
    unreadable.clear();
    if (filtered) return source.map(s => {
      const ratio = readings[s.index];
      if (ratio.startsWith('?')) unreadable.add(s.id);
      return ratio;
    });
    const dim = host.dim();
    const reader = bridge.Game.craftQuantityReader?.(dim);
    const stock = new Map<string,string>();
    return source.map(({id}) => {
      if (!stock.has(id)) {
        const n = reader?.owned(id) ?? bridge.Game.count?.(id,dim);
        if (n == null || !Number.isFinite(n) || n < 0) unreadable.add(id);
        stock.set(id,starReading(n,undefined));
      }
      return stock.get(id)!;
    });
  }
  function refreshVisible() {
    const previousUnreadable = new Set(unreadable);
    const next = visibleReadings();
    let resize = false;
    for (const s of stars) {
      const ratio = next[s.index];
      const changed = unreadable.has(s.id) !== previousUnreadable.has(s.id);
      const old = ratios[s.index];
      if (old === ratio && !changed) continue;
      ratios[s.index] = ratio;
      writeReading(s,ratio);
      markStar(s);
      resize ||= old.length !== ratio.length || old.includes("/")!==ratio.includes("/");
    }
    if (resize) refit(scene,ratios,updateRay).forEach((value,i)=>buttons[i].style.setProperty('--stretch',String(value)));
    updateCaption();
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
    if (!pin && planned) solve();
    else if (!filtered) refreshVisible();
  }},dialog,() => stars[state.selected],() => source[state.selected],() => state.id,shine,
    o => travel(stars[state.selected],o), o => close(undefined,o), updateCaption);
  function settle() {
    stopZoom();
    extinguish();
    cancelAnimationFrame(growthFrame);
    dialog.classList.remove('growing', 'priming');
  }
  function growStars() {
    // 首帧先让星心可聚焦，下一帧开始绽放。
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
    if (paused) return;
    gestures.cancel();preview();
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
    sheetObserver.disconnect();
    gestures.destroy();
    clearTimeout(modeTimer);
    cancelAnimationFrame(resizeFrame);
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
  // Reuse both views even when a stock update changed the width of a number.
  const layouts = new Map<boolean,{mask:string,scene:ReturnType<typeof field>}>();
  let disc=0,scene:ReturnType<typeof field>,resizeFrame=0;
  function updateRay(e:{a:number;b:number},d:string){
    const ray=rays.get(e.a+'/'+e.b);
    if(ray && ray.getAttribute('d')!==d)ray.setAttribute('d',d);
  }
  function layout(){
    const mobile=phone.matches;
    const nav=el('.cs-nav');
    if(mobile) el('.cs-note').append(nav);else dialog.append(nav);
    const safe=mobile?parseFloat(getComputedStyle(dialog).paddingBottom)||0:0;
    const mask=filtered ? readings.map(t=>t?1:0).join('') : '';
    const cached=layouts.get(filtered);
    if(cached?.mask===mask)scene=cached.scene;
    else {
      scene=field(stars,ratios,dialog.clientWidth,dialog.clientHeight,!mobile,safe,filtered);
      layouts.set(filtered,{mask,scene});
    }
    world.querySelector('svg.cs-sky')?.remove();
    world.insertAdjacentHTML('afterbegin',sky(stars,scene));
    rays.clear();lit.clear();
    for(const ray of world.querySelectorAll<SVGPathElement>('[data-ray]'))rays.set(ray.dataset.from+'/'+ray.dataset.ray,ray);
    const stretches=refit(scene,ratios,updateRay);
    disc=scene.D;
    dialog.classList.toggle('wide-field', !mobile && compactHeader(stars.length,dialog.clientWidth));
    Object.assign(stage.style,{width:disc+'px',height:disc+'px',left:scene.cx+'px',top:scene.cy+'px'});
    world.style.width=world.style.height=disc+'px';
    buttons.forEach((b,i)=>{
      const p=scene.pos[i];
      b.dataset.island=String(p.group);b.toggleAttribute("data-hub",p.hub);
      Object.assign(b.style,{left:(50+p.x*100/disc)+'%',top:(50+p.y*100/disc)+'%',width:p.size+'px',height:p.size+'px',fontSize:p.font+'px'});
      b.style.setProperty('--stretch',String(stretches[i]));
    });
  }
  function move() {
    const away = !!state.x || !!state.y || state.zoom>1;
    dialog.classList.toggle('panned',away);
    el('[data-cs=reset]').hidden=!away;
    world.style.transform = `translate(-50%,-50%) translate(${state.x}px,${state.y}px) scale(${state.zoom})`;
  }
  function resetView() {
    preview();
    settle();
    lifted=0;
    Object.assign(state,{x:0,y:0,zoom:1});
    move();
    updateCaption();
  }
  function scheduleSky() {
    cancelAnimationFrame(skyFrame);
    window.clearTimeout(skyTimer);
    skyFrame = requestAnimationFrame(() => {
      // 让首帧先提交，绘制星野独占一个任务，不与布局叠加。
      skyTimer = window.setTimeout(() => paintSky(el<HTMLCanvasElement>('canvas')), 0);
    });
  }
  function resize(){
    if (paused) return;
    gestures.cancel();
    settle();preview();
    cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>{
      releaseSheet();
      layouts.clear();
      cameras.clear();
      const before=disc;
      scheduleSky();layout();
      state.x*=disc/before;state.y*=disc/before;
      trace(stars[state.selected]);move();updateCaption();
    });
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
  // Shared stars have multiple incoming edges. Trace only the primary chain.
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
    const inventory = filtered && !need ? '计划外' : (filtered && pin?'固定时':'') + (unreadable.has(s.id) ? '库存不可读' : '拥有 ' + (owned || '0') + unit(s.id));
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
  function select(s: Star, redisplay=false) {
    extinguish();
    if(!redisplay)face.reset();
    releaseSheet();
    el('.cs-note').classList.remove('expanded');
    el('.cs-lock').classList.remove('notice');
    if (pin && !pin.stale) el('.cs-lock').textContent = filtered ? '已固定 · 解锁后可修改计划' : '';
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
    el('[data-cs=root]').hidden = s.id === stars[0].id;
    showPins(s);
  }
  let automatic = false;
  function center(s: Star) {
    const p=scene.pos[s.index];
    lifted=0;
    state.x=-p.x*state.zoom-Math.min(disc*.3,(p.box?.w??0)*state.zoom/2);
    state.y=-p.y*state.zoom;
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
  function draw(grow: boolean) {
    settle();

    if (planned && (!latest || solvedRoute !== recipeStamp() || (stars.length && host.stockChanged()))) {
      latest = host.solve();
      solvedRoute = recipeStamp();
    }
    full = starTree(bridge, state.id, pin ? new Set(pin.saved) : marks.savedRecipes, planned ? {
      plan:host.plan(), pin, rootRecipe:rootRecipe(), need:quantities(latest)
    } : undefined);
    historyButtons();
    if(planned)routes.set(full,recipeStamp());
    layouts.clear();
    cameras.clear();
    refreshRatios(true);
    initialDemand=readings.some(Boolean);
    display(true,grow);
  }
  function display(initial=false,grow=false) {
    if (!initial && (face.active() || gestures.busy() || wheelFrame || world.querySelector('.cs-glow'))) return;
    pending=false;
    const available=planned && !!latest?.targets.length && !stale && !pin?.stale &&
      ![...host.demand().receipts.values()].some(r=>/未确认|未交付/.test((r.failure??'')+(r.success??'')));
    const demand=available && (preference ?? initialDemand);
    chooser.hidden=!available;
    for(const b of chooser.querySelectorAll('button'))
      b.setAttribute('aria-pressed',String(demand===(b.dataset.display==='demand')));
    if(!initial && demand===filtered && (!demand ||
      source.length===1+readings.slice(1).filter(Boolean).length && source.every(s=>!s.index||readings[s.index]))) return;
    const focused = world.contains(document.activeElement);
    let previous = initial ? full[0] : stars[state.selected];
    if(!initial && demand)while(previous.parent && !readings[source[previous.index].index])previous=previous.parent;
    const selectedSource=initial?full[0]:source[previous.index];
    if(!initial){
      settle();
      releaseSheet();
      if(filtered!==demand){
        cameras.set(filtered,{zoom:state.zoom,x:state.x,y:state.y});
        Object.assign(state,cameras.get(demand)??{zoom:1,x:0,y:0});
      }
    }
    filtered=demand;
    ({stars,source}=starView(full,readings,demand));
    state.selected=Math.max(0,source.indexOf(selectedSource));
    ratios=visibleReadings();
    dialog.dataset.display=demand?'demand':'all';

    world.innerHTML = stars.map(s => `<button type="button" data-star="${s.index}" data-depth="${s.depth}" tabindex="-1"
      style="--delay:${delay(s)}ms">${icon(s.id)}${ratios[s.index] ? '<span class="cs-ratio" aria-hidden="true">'+readingMarkup(ratios[s.index])+'</span>' : ''}</button>`).join('');
    buttons = [...world.querySelectorAll('button')];
    traced.clear();
    layout();
    stars.forEach(markStar);
    select(stars[state.selected],!initial);
    move();
    if(!initial){
      if(focused) focusStar(stars[state.selected],true);
      if(!motion.matches)world.animate([{opacity:.5},{opacity:1}],{duration:160});
    }
    if (grow && !motion.matches && !document.hidden) growStars();
  }
  function travel(s: Star, destination?: Origin) {
    if (!destination && stars[0].id === s.id) return;
    changeRoot({id:destination?.id??s.id},destination?undefined:s.recipe?.id);
  }
  const note=el('.cs-note');
  // Lift just the inspected star clear of the sheet. A deliberate pan takes
  // ownership of the new camera and cancels automatic restoration.
  let lifted=0;
  function releaseSheet(){
    if(!lifted)return;
    state.y+=lifted;lifted=0;move();
  }
  const sheetObserver=new ResizeObserver(()=>{
    if(!dialog.isConnected||!scene)return;
    if(!phone.matches||!note.matches('.expanded,.flipped')){releaseSheet();return}
    const star=buttons[state.selected].getBoundingClientRect();
    const ink=buttons[state.selected].querySelector('.cs-ratio')?.getBoundingClientRect();
    const shift=Math.max(0,Math.max(star.bottom,ink?.bottom??0)+lifted+10-note.getBoundingClientRect().top);
    if(Math.abs(shift-lifted)<.5)return;
    state.y+=lifted-shift;lifted=shift;move();
  });
  sheetObserver.observe(note);
  function toggleSheet(expanded:boolean){
    note.classList.toggle('expanded',expanded);
    note.scrollTop=0;
    el('[data-cs=fold]')?.setAttribute('aria-expanded',String(expanded));
  }
  function changeRoot(to:{id:string}|'back'|'forward',recipe?:string){
    if(typeof to==='string'&&face.active())return;
    const id=navigate(to);
    if(!id)return;
    gestures.cancel();
    clearTimeout(modeTimer);el('.cs-mode').textContent='';
    if(id!==state.id){
      lifted=0;
      state={...view(id),recipe};note.classList.remove('expanded');
      draw(true);focusStar(stars[0],true);
    }else{
      el('.cs-mode').textContent=modeName[bridge.craftView!.mode];
      modeTimer=window.setTimeout(()=>el('.cs-mode').textContent='',1700);
      historyButtons();
      focusStar(stars[state.selected],true);
    }
  }
  function escape(){
    if(face.active())face.reset(true);
    else if(phone.matches&&note.classList.contains('expanded')){toggleSheet(false);el('[data-cs=fold]').focus()}
    else close();
  }
  dialog.oncancel = e => { e.preventDefault();escape() };
  // Native close events are queued. A rapid resume may precede the event.
  let paused=false, pauseEvents=0;
  dialog.onclose = () => {
    if (pauseEvents) { pauseEvents--; return; }
    close();
  };
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (e.ctrlKey || e.altKey || e.metaKey || ((e.target as Element).closest('input,textarea,select,[contenteditable=true]') && !['Escape','Tab'].includes(e.key))) return;
    preview();
    const key = e.key.toLowerCase(), s = stars[state.selected];
    if (e.repeat && (key === 'enter' || key === ' ')) { e.preventDefault(); return; }
    if (key === 'escape') escape();
    else if(face.active()&&key!=='tab')return;
    else if (key === 'backspace'){if(!e.repeat)changeRoot(e.shiftKey?'forward':'back')}
    else if(key==='home'){focusStar(stars[0])}
    else if (key === '0') resetView();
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
      if (s.index) travel(s);
      else { settle(); select(s); }
    }
    else if (key !== 'tab') return;
    else {
      settle();
      const all = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),.cs-lines[tabindex]')].filter(b => b.tabIndex >= 0 && b.getClientRects().length);
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    }
    e.preventDefault();
    if (key !== 'enter' && key!=='backspace') settle();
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
    if (gestures.busy()|| !e.deltaY || (e.target as Element).closest('.cs-note')) return;
    e.preventDefault();
    e.stopPropagation();
    preview();
    lifted=0;
    const r = stage.getBoundingClientRect();
    zoom(Math.exp(-Math.sign(e.deltaY)*Math.min(1,Math.abs(e.deltaY)/(e.deltaMode?3:100))*.168), e.clientX - r.left - r.width/2, e.clientY - r.top - r.height/2);
  };
  function pick(index:number){
    if(index<0){if(face.active())face.reset(true);return}
    const star=stars[index];
    if(face.active()||index!==state.selected)select(star);
    focusStar(star,true);
  }
  const gestures=starGestures(dialog,stage,()=>state,()=>{settle();preview()},()=>{lifted=0;move()},pick,resetView);

  dialog.onclick = e => {
    const b = (e.target as Element).closest('button');
    // 只放行原版收藏委托，包括键盘激活。存档、上限与重绘均由原版处理。
    if (b?.matches('[data-bookmark-item],[data-bookmark-recipe]')) return;
    e.stopPropagation();

    if (!b) {
      if (face.active() && !(e.target as Element).closest('.cs-note')) face.reset(true);
      return;
    }
    if (dialog.classList.contains('growing') && (b.matches('[data-star]') || b.closest('.cs-note'))) settle();
    if (b.dataset.display) {
      if (!face.active() && !gestures.busy() && !world.querySelector('.cs-glow')) {
        preview(); settle();
        preference = b.dataset.display==='demand';
        display();
      }
      return;
    }
    if (face.handle(b.dataset.cs || '')) { pending=true; return; }
    if (caption.handle(b.dataset.cs || '')) return;
    const s = stars[state.selected];
    if(b.dataset.star)pick(Number(b.dataset.star));
    switch(b.dataset.cs){
      case 'fold': toggleSheet(!note.classList.contains('expanded'));break;
      case 'forward':case 'back': changeRoot(b.dataset.cs);break;
      case 'close': close(); break;
      case 'skip': settle(); focusStar(s); break;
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
  return { close,
    pause() {
      if (paused || !dialog.open) return;
      paused=true;
      stopZoom();
      gestures.cancel();
      settle();
      sheetObserver.disconnect();
      cancelAnimationFrame(resizeFrame);
      cancelAnimationFrame(skyFrame);
      clearTimeout(skyTimer);
      pauseEvents++;
      dialog.close();
    },
    resume() {
      if (!paused || !dialog.isConnected) return;
      if ((!pin && initialDim!==host.dim()) || gameState!==bridge.Game.state || !host.bound() ||
          planId!==host.plan().id || (!pin && JSON.stringify(host.plan())!==planStamp)) return close();
      paused=false;
      automatic=true;
      try { dialog.showModal(); } finally { automatic=false; }
      sheetObserver.observe(note);
      scheduleSky();
      resize();
      move();
    },
    tick(force: boolean) {
    if (paused) return;
    if ((!pin && initialDim !== host.dim()) || gameState !== bridge.Game.state || !host.bound() || planId !== host.plan().id) return close();
    if(pin?.stale){dialog.classList.add('stale');if(el('.cs-lock').textContent!==STALE)el('.cs-lock').textContent=STALE}
    if (force && !pin) refreshBookmarks();
    const wasActive=face.active();
    face.tick();
    if(wasActive && !face.active())pending=true;
    if (!document.hidden && (pending || (pin?.stale && !chooser.hidden))) display();
    if (document.hidden || dialog.classList.contains('growing') || performance.now() < nextPoll) return;
    nextPoll = performance.now() + 1400;
    if (!pin && JSON.stringify(host.plan()) !== planStamp) return close();
    if (!pin) refreshBookmarks();
    if (planned && !pin && (solvedRoute !== recipeStamp() || host.stockChanged())) solve();
    else if (!filtered) refreshVisible();
    else if (!face.active()) caption.update();
  } };
}
