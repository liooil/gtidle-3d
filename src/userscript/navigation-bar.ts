import { emit, listen, message, occupied, preferenceKey, prefer3D, yieldOthers, type Plugin } from '../gtidle/navigation';

const entries = {
  craft:['合成','Shift+C','#gtidle-craft-launch'],
  gtos:['GTOS','~','#app .topbar .gtos-launch'],
  agent:['AI','F8','#app .topbar .gtag-launch-btn,.gtag-fab-fallback:not([style*="display: none"])']
} as const;
type Id=keyof typeof entries;
const ids=Object.keys(entries) as Id[];

export function stored(key:string) {
  try {return localStorage.getItem(key);} catch {return null;}
}

export function installBar(shell:HTMLElement,dock:HTMLElement,prepare:()=>boolean) {
  shell.dataset.gtScene='1';
  const panels=new Map<Plugin,string>();
  let enabled=prefer3D(stored(preferenceKey));
  const close=shell.querySelector<HTMLButtonElement>('#gt3d-btn-close')!;

  const make=(label:string)=>{
    const button=document.createElement('button');
    button.type='button';
    button.className='gt3d-btn';
    button.textContent=label;
    return button;
  };
  const arrow=make('▾'), more=make('更多'), plugins=make('插件');
  arrow.id='gt3d-options';
  arrow.setAttribute('aria-label','3D 定位设置');
  dock.append(arrow);
  plugins.id='gt3d-plugins';
  more.id='gt3d-more';
  const strip=document.createElement('div');
  strip.className='gt3d-plugins';
  close.before(strip,plugins,more);
  close.setAttribute('aria-label','返回 2D');
  const popup=document.createElement('div');
  popup.id='gt3d-popover';
  popup.hidden=true;
  popup.setAttribute('role','group');
  const pref=make('');
  pref.id='gt3d-prefer';
  pref.setAttribute('role','switch');
  pref.title='关闭时跟随当前画布，已在 3D 时仍在此定位';
  function sync() {
    pref.textContent='定位时优先打开 3D　'+(enabled?'开':'关');
    pref.setAttribute('aria-checked',String(enabled));
  }
  sync();
  pref.onclick=()=>{
    enabled=!enabled;
    try { localStorage.setItem(preferenceKey,enabled?'1':'0'); }
    catch { message('本次页面有效'); }
    sync();
  };
  window.addEventListener('storage',e=>{
    if (e.key===null || e.key===preferenceKey) {
      enabled=prefer3D(e.newValue);
      sync();
    }
  });
  let opener:HTMLButtonElement|undefined;
  const hide=(restore=false)=>{
    if (!opener) return;
    opener.setAttribute('aria-expanded','false');
    if (restore) opener.focus({preventScroll:true});
    popup.hidden=true;
    opener=undefined;
    popup.replaceChildren();
  };
  function open(btn:HTMLButtonElement) {
    if (opener===btn) return hide(true);
    hide();
    if (occupied()) return;
    emit('probe');
    refresh();
    opener=btn;
    btn.setAttribute('aria-expanded','true');
    const rect=btn.getBoundingClientRect();
    (btn===arrow?document.body:shell).append(popup);
    popup.style.right=Math.max(6,Math.min(innerWidth-270,innerWidth-rect.right))+'px';
    popup.style.top=Math.min(innerHeight-85,rect.bottom+4)+'px';
    if (btn===plugins) {
      refresh();
    } else {
      popup.append(pref);
      if (btn===more) {
        for (const [id,label] of [['sheet','面板'],['guide','机器图鉴'],['diag','诊断'],['bag','背包'],['theme','切换风格'],['sync','同步'],['ver','更新日志']]) {
          const target=shell.querySelector<HTMLButtonElement>('#gt3d-btn-'+id)!;
          if (target.offsetWidth || (id==='sheet' && innerWidth>820)) continue;
          const proxy=make(label);
          proxy.onclick=()=>{hide(true);target.click();};
          popup.append(proxy);
        }
      }
    }
    refresh();
    popup.hidden=false;
    popup.querySelector('button')?.focus();
  }
  for (const btn of [arrow,more,plugins]) {
    btn.setAttribute('aria-controls',popup.id);
    btn.setAttribute('aria-expanded','false');
    btn.onclick=()=>open(btn);
  }
  window.addEventListener('keydown',e=>{
    if (!opener) return;
    if (e.key==='Escape') {e.preventDefault();e.stopImmediatePropagation();hide(true);}
  },true);
  document.addEventListener('pointerdown',e=>{
    if (opener && !popup.contains(e.target as Node) && !opener.contains(e.target as Node)) hide();
  },true);
  document.addEventListener('focusin',e=>{
    if (opener && !popup.contains(e.target as Node) && opener!==e.target) hide();
  });
  const original=(id:Id)=>document.querySelector<HTMLButtonElement>(entries[id][2]);
  const root=(id:Id)=>{
    if (id==='gtos') return document.querySelector('#dialog[open] #quick-command-input');
    const instance=panels.get(id);
    return instance?document.querySelector<HTMLElement>('[data-gt-panel="'+instance+'"]'):null;
  };
  function pluginButton(id:Id) {
    const [label,shortcut]=entries[id], btn=make(label);
    btn.dataset.gtLaunch=id;
    btn.title=label+' ('+shortcut+')';
    btn.setAttribute('aria-keyshortcuts',id==='gtos'?'\u0060':shortcut);
    btn.onclick=()=>{
      const trigger=opener || btn;
      hide(true);
      if (occupied() || !prepare() || !yieldOthers(id==='gtos'?undefined:id)) return message('请先结束当前操作');
      const el=root(id);
      const wasOpen=el?.classList.contains('open');
      const resuming=el?.hasAttribute('data-paused');
      if (id!=='gtos' && el && emit('panel-action',{instance:panels.get(id),action:'toggle'})) {
        if (wasOpen) trigger.focus();
        else if (!resuming && id==='craft' && !document.querySelector('dialog[open]')) el.querySelector<HTMLElement>('button')?.focus({preventScroll:true});
        return;
      }
      const proxy=original(id);
      if (!proxy || proxy.disabled) return message('入口暂不可用');
      proxy.click();
      if (id==='gtos') {
        const dialog=document.querySelector<HTMLDialogElement>('#dialog[open]');
        if (!dialog) message('请按 ~ 打开 GTOS');
        else dialog.addEventListener('close',()=>{if (!dialog.open) trigger.focus();},{once:true});
      }
    };
    return btn;
  }
  const buttons={craft:pluginButton('craft'),agent:pluginButton('agent'),gtos:pluginButton('gtos')};
  for (const id of ids) strip.append(buttons[id]);
  function refresh() {
    for (const id of ids) {
      const el=root(id), button=buttons[id];
      const proxy=original(id);
      button.hidden=!el && (!proxy || proxy.disabled);
      const active=id==='gtos'?!!el:!!el?.classList.contains('open');
      const paused=!!el?.hasAttribute('data-paused');
      for (const target of [button,...popup.querySelectorAll<HTMLButtonElement>('[data-gt-launch="'+id+'"]')]) {
        target.hidden=button.hidden;
        target.setAttribute('aria-expanded',String(active));
        target.classList.toggle('active',active);
        target.setAttribute('aria-label',(paused?'继续':'')+entries[id][0]);
        target.toggleAttribute('data-paused',paused);
      }
    }
    plugins.hidden=ids.every(id=>buttons[id].hidden);
    if (opener===plugins) {
      for (const id of ids) {
        if (!buttons[id].hidden && !popup.querySelector('[data-gt-launch="'+id+'"]')) popup.append(pluginButton(id));
      }
    }
  }
  listen('panel',d=>{
    if ((d.id!=='agent' && d.id!=='craft') || typeof d.instance!=='string' || !/^[a-z0-9]{1,64}$/.test(d.instance)) return;
    if (d.removed) {if (panels.get(d.id)===d.instance) panels.delete(d.id);}
    else if (document.querySelector('[data-gt-panel="'+d.instance+'"]')) panels.set(d.id,d.instance);
    refresh();
  });
  const app=document.getElementById('app');
  const barObserver=new MutationObserver(refresh);
  const observe=()=>{
    barObserver.disconnect();
    const bar=app?.querySelector('.topbar');
    if (bar) barObserver.observe(bar,{childList:true,subtree:true});
    refresh();
  };
  if (app) new MutationObserver(observe).observe(app,{childList:true});
  new MutationObserver(refresh).observe(document.body,{childList:true});
  const dialog=document.getElementById('dialog');
  if (dialog) new MutationObserver(refresh).observe(dialog,{attributes:true,attributeFilter:['open']});
  observe();
  emit('probe');
  window.addEventListener('resize',()=>hide());
  return {enabled:()=>enabled,hide,refresh};
}
