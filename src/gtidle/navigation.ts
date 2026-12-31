import { focusBoard2D, getPageWindow, type GtIdleLiveBridge } from './bridge';

export const preferenceKey = 'gtidle3d.locate.prefer.v1';
export const prefer3D = (value: string | null) => value !== '0';
export const mobilePanel = '(max-width: 820px), (pointer: coarse) and (orientation: landscape) and (max-height: 540px)';
export type Plugin = 'agent' | 'craft';
export type Request = {
  v: 1; requestId: string; source: Plugin | '3d' | 'gtos'; nodeId: string;
  dim?: string; expectedType?: string;
  intent: 'auto' | 'scene3d' | 'board2d' | 'entity';
  focus?: 'select' | 'center';
};
export type Outcome = {
  status: 'focused' | 'fallback' | 'blocked' | 'failed' | 'cancelled';
  view: '3d' | 'board2d' | 'entity' | 'none';
  reason?: string; offer?: 'board2d' | 'entity';
};
export const stop = (reason: string, status: Outcome['status'] = 'blocked'): Outcome => ({status,reason,view:'none'});
export const cancelled = () => stop('已取消定位','cancelled');
export const key = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

// DOM events cross isolated userscript worlds. Never send callbacks, game objects or credentials.
export function emit(name: string, data: object = {}) {
  return !document.dispatchEvent(new CustomEvent('gtidle:'+name+':v1', {
    cancelable:true, detail:JSON.stringify({...data,v:1})
  }));
}
export function listen(name: string, handle: (data: Record<string,unknown>, event: Event)=>void, signal?: AbortSignal) {
  document.addEventListener('gtidle:'+name+':v1', e => {
    const text = (e as CustomEvent).detail;
    if (typeof text !== 'string' || text.length > 2048) return;
    let data;
    try { data = JSON.parse(text); } catch { return; }
    if (data?.v === 1) handle(data,e);
  }, {signal});
}
export function isRequest(d: Record<string, unknown>): d is Request {
  return d.v===1 && typeof d.source==='string' && typeof d.intent==='string' && ['agent','craft','3d','gtos'].includes(String(d.source)) &&
    ['auto','scene3d','board2d','entity'].includes(String(d.intent)) &&
    (d.focus===undefined || d.focus==='center' || d.focus==='select') &&
    [d.requestId,d.nodeId,d.dim??'_',d.expectedType??'_'].every(v=>typeof v==='string' && /^[\w.:-]{1,128}$/.test(v));
}
export function racing(game:{state:unknown}) {
  const pw=getPageWindow() as Window & {RaceRun?:{active?():boolean}};
  return !!pw.RaceRun?.active?.() || (game.state as {run?:{kind?:string}})?.run?.kind==='race';
}
export function unavailable(game: {state:unknown}) {
  const g=game as {state?:{run?:{kind?:string}}, recoveryPending?:boolean, saveBusy?:boolean};
  if (racing(game)) return '竞速档已停用插件';
  if (!g.state || g.recoveryPending || g.saveBusy || document.hidden) return '请等待存档就绪并返回游戏';
  return '';
}
export function occupied(allowStars=false) {
  return !!document.querySelector((allowStars?'dialog[open]:not(#craft-stars)':'dialog[open]')+
    ',.gt3d-shell.open .gt3d-confirm-mask.open,.gt3d-shell.open .gt3d-cl-mask.open,.gt3d-shell.open .ma-album:not([hidden]),.gtag-panel.open .gtag-approval-card button:not(:disabled)');
}
export function check(b:GtIdleLiveBridge, r:Request) {
  const reason=unavailable(b.Game);
  if (reason) return reason;
  if (document.querySelector('.gtag-approval-card button:not(:disabled)')) return '请先处理 AI 待确认命令';
  const n=b.Game.node(r.nodeId);
  if (!n || n.id!==r.nodeId || typeof n.dim!=='string' || (r.dim && r.dim!==n.dim) ||
      (r.expectedType && r.expectedType!==n.type)) return '目标不存在或已变化';
  const game=b.Game as typeof b.Game & {canVisitDimension?(dim:string):boolean;unlocked?(dim:string):boolean};
  const mp=getPageWindow().__GTIDLE_MP_ADAPTER__ ?? window.__GTIDLE_MP_ADAPTER__;
  if (mp?.getVisitingBanner?.() || mp?.isRemoteNode?.(r.nodeId)) return '请先返回自己的工厂';
  if (game.canVisitDimension?.(n.dim)===false || game.unlocked?.(n.dim)===false ||
      (n.dim!==b.ui.dim && !game.dimensions?.().some(d=>d.id===n.dim)))
    return '目标维度未解锁或不可达，请先抵达';
  return '';
}
export function shellOpen() { return !!document.querySelector('.gt3d-shell.open'); }
export function nativeExit() {
  if (typeof document==='undefined') return true;
  if (occupied()) return false;
  return !shellOpen() || (emit('native-exit') && !shellOpen());
}
export function hasBoard(b:GtIdleLiveBridge,id:string) {
  const n=b.Game.node(id);
  return !!(n?.deployed && b.Game.state.positions?.['connection:'+n.dim+':'+id] && b.camera && b.applyCamera);
}
export function board(b:GtIdleLiveBridge,r:Request,reason?:string):Outcome {
  const invalid=check(b,r);
  if (invalid || shellOpen() || (r.intent==="scene3d") || occupied()) return stop(invalid || '请先结束当前操作');
  const id=r.nodeId, n=b.Game.node(id)!;
  if (r.intent!=='entity' && n.deployed && focusBoard2D(b,id)) {
    const p=b.Game.state.positions?.['connection:'+n.dim+':'+id];
    const el=document.querySelector<HTMLElement>('.board-scroll'), cam=b.camera?.();
    if (el && el.clientWidth && el.clientHeight && cam && p && b.applyCamera && b.ui.dim===n.dim) {
      const x=cam.x+(p.x+(p.w||300)/2)*cam.z, y=cam.y+(p.y+(p.h||480)/2)*cam.z;
      if (x>=el.scrollLeft && x<=el.clientWidth+el.scrollLeft && y>=el.scrollTop && y<=el.clientHeight+el.scrollTop) {
        el.scrollIntoView({block:'nearest'});
        return {status:reason?'fallback':'focused',view:'board2d',reason};
      }
    }
  }
  if (b.focusEntity) {
    b.focusEntity(id);
    const ui=b.ui as {focusTarget?:string;dim:string;tab?:string};
    const escaped=CSS.escape(id);
    const target=document.querySelector<HTMLElement>('[data-entity-target="'+escaped+'"],[data-device="'+escaped+'"]');
    if (target?.getClientRects().length && ui.dim===n.dim && ui.focusTarget===id && (ui.tab==='factory'||ui.tab==='inventory'))
      return {status:reason||r.intent!=='entity'?'fallback':'focused',view:'entity',reason:reason || (r.intent==='entity'?undefined:'目标没有可见连接卡片')};
  }
  return stop('未能显示该设备或容器','failed');
}
export function message(text:string, action?:()=>void) {
  const host=document.querySelector('dialog[open]') || document.body;
  document.getElementById('gt-navigation-message')?.remove();
  const el=document.createElement('div');
  el.id='gt-navigation-message';
  el.setAttribute('role','status');
  el.style.cssText='position:fixed;z-index:100060;left:50%;top:calc(56px + env(safe-area-inset-top));transform:translateX(-50%);max-width:90vw;width:max-content;background:#15202d;color:white;padding:8px 12px;border-radius:8px;box-shadow:0 2px 10px #0006';
  el.textContent=text;
  if (action) {
    const btn=document.createElement('button');
    btn.style.cssText='margin-left:8px;min-height:44px';
    btn.textContent='在 2D 查看';
    btn.onclick=()=>{el.remove();action();};
    el.append(btn);
  }
  host.append(el);
  setTimeout(()=>el.remove(),action?12000:3000);
}
export function registerPanel(id:Plugin, root:HTMLElement, toggle:()=>void, suspend:()=>void, signal?:AbortSignal) {
  const instance=key();
  root.dataset.gtPanel=instance;
  const announce=()=>emit('panel',{id,instance,active:root.classList.contains('open'),paused:root.hasAttribute('data-paused')});
  listen('probe',announce,signal);
  listen('panel-action',(d,e)=>{
    if (e.defaultPrevented || d.instance!==instance || !root.isConnected || occupied()) return;
    if (d.action!=='toggle' && d.action!=='suspend') return;
    e.preventDefault();
    if (d.action==='toggle') toggle();
    else if (root.classList.contains('open')) suspend();
  },signal);
  let active=false;
  const observer=new MutationObserver(()=>{
    const next=root.classList.contains('open');
    if (active && !next && !root.hasAttribute('data-paused') && !document.querySelector('dialog[open]')) {
      const selector=shellOpen()?'[data-gt-launch="'+id+'"],#gt3d-plugins':
        (id==='agent'?'.gtag-launch-btn,.gtag-fab-fallback':'#gtidle-craft-launch');
      Array.from(document.querySelectorAll<HTMLElement>(selector)).find(el=>el.offsetWidth)?.focus({preventScroll:true});
    }
    active=next;
    announce();
  });
  observer.observe(root,{attributes:true,attributeFilter:['class','data-paused']});
  signal?.addEventListener('abort',()=>{observer.disconnect();emit('panel',{id,instance,removed:true});});
  announce();
}
export function yieldOthers(id?:Plugin) {
  for (const el of document.querySelectorAll<HTMLElement>('[data-gt-panel].open')) {
    if (el.matches('.gtag-panel')?id==='agent':id==='craft') continue;
    if (!el.dataset.gtPanel || !emit('panel-action',{instance:el.dataset.gtPanel,action:'suspend'}) || el.classList.contains('open')) return false;
  }
  return true;
}

export async function locate(b:GtIdleLiveBridge, input:Omit<Request,'v'|'requestId'>, signal?:AbortSignal):Promise<Outcome> {
  const r:Request={...input,v:1,requestId:key()};
  const state=b.Game.state;
  if (signal?.aborted) return cancelled();
  if (!isRequest(r)) return stop('无效的定位目标');
  const invalid=check(b,r);
  if (invalid || occupied()) return stop(invalid || '请先完成当前操作');
  document.getElementById?.('gt-navigation-message')?.remove();
  const controller=new AbortController();
  return new Promise<Outcome>(resolve=>{
    const finish=(result:Outcome)=>{
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      controller.abort();
      resolve(b.Game.state===state?result:cancelled());
    };
    const abort=()=>{emit('locate-cancel',r);finish(cancelled());};
    const timer=setTimeout(()=>{emit('locate-cancel',r);finish(stop('定位超时，请重试','failed'));},12000);
    signal?.addEventListener('abort',abort,{once:true});
    listen('locate-result',d=>{
      if (typeof d.view!=='string' || !['none','board2d','entity','3d'].includes(d.view) ||
          (d.reason!==undefined && typeof d.reason!=='string') || (d.offer!==undefined && d.offer!=='entity' && d.offer!=='board2d')) return;
      if (d.requestId===r.requestId && d.nodeId===r.nodeId && typeof d.status==='string' &&
          ['focused','fallback','failed','blocked','cancelled'].includes(d.status)) finish(d as unknown as Outcome);
    },controller.signal);
    if (!emit('locate',r)) {
      try { finish(shellOpen()?stop('请升级 3D 插件或按 F9 返回后重试'):board(b,r,'3D 未安装或版本不支持')); }
      catch {finish(stop('当前无法显示目标','failed'));}
    }
  });
}

// The caller owns its UI. Only it can suspend a modal and restore its original draft.
export async function fromPanel(b:GtIdleLiveBridge, source:Plugin, nodeId:string, pause:()=>void, resume:()=>void,
  signal?:AbortSignal, intent:Request['intent']='auto') {
  const state=b.Game.state, n=b.Game.node(nodeId);
  const input={source,nodeId,intent,dim:n?.dim as string,expectedType:n?.type as string};
  const why=check(b,{...input,v:1,requestId:key()});
  if (why || occupied(source==='craft')) return message(why||'请先完成当前操作');
  pause();
  let result:Outcome;
  try {result=await locate(b,input,signal);} catch {result=stop('无法完成定位','failed');}
  if (signal?.aborted || state!==b.Game.state || unavailable(b.Game)) return;
  if (result.view==='none') {
    if (result.status==='cancelled') return;
    if (!document.querySelector('[data-gt-panel].open')) resume();
    message(result.reason||'无法定位',result.offer && (() => {
      if (state===b.Game.state && !signal?.aborted && !check(b,{...input,v:1,requestId:key()}))
        void fromPanel(b,source,nodeId,pause,resume,signal,result.offer);
      else message('目标不存在或已变化');
    }));
  } else if (result.status==='fallback') message((result.reason||'3D 暂不可用')+'，已打开'+(result.view==='entity'?'设备/存储页':'2D 画布'));
}
