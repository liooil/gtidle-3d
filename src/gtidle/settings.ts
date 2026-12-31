import type { GtIdleLiveBridge } from './bridge';
import { emit, listen, message, nativeExit, racing, unavailable, yieldOthers } from './navigation';

type Owner = '3d' | 'agent';
const rootId = 'gt-plugin-settings';
const css = `
#gt-plugin-tab {min-width:62px;min-height:44px}
.gt-show-plugins > .card { display:none !important }
#gt-plugin-settings {display:grid;gap:16px;min-width:0}
#gt-plugin-settings .card {display:grid;gap:14px;margin:0;min-width:0;overflow-wrap:anywhere}
#gt-plugin-settings h2,#gt-plugin-settings h3,#gt-plugin-settings p {margin:0}
#gt-plugin-settings h2 {font-size:19px;scroll-margin-block:90px}
#gt-plugin-settings h3 {font-size:15px}
#gt-plugin-settings small {font-size:13px;font-weight:400}
#gt-plugin-settings p,#gt-plugin-settings [role=status] {font-size:14px;line-height:1.6}
#gt-plugin-settings .gt-fields {display:grid;gap:6px 20px;grid-template-columns:repeat(auto-fit,minmax(min(100%,285px),1fr))}
#gt-plugin-settings label,#gt-plugin-settings .gt-actions {display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-height:42px}
#gt-plugin-settings label {font-size:15px}
#gt-plugin-settings .gt-fields label {flex-wrap:nowrap}
#gt-plugin-settings input[type=checkbox] {appearance:auto;flex:none;width:20px;height:20px;min-width:0;margin:0}
#gt-plugin-settings :is(textarea,input:not([type=checkbox]),select) {font:inherit;min-width:0;max-width:100%;box-sizing:border-box}
#gt-plugin-settings :is(textarea,input[type=password]) {width:100%;padding:10px}
#gt-plugin-settings textarea {resize:vertical;min-height:96px}
#gt-plugin-settings input[type=number] {width:100px}
#gt-plugin-settings button,#gt-plugin-settings select {min-height:42px}
#gt-plugin-settings :focus-visible,#gt-plugin-tab:focus-visible {outline:2px solid currentColor;outline-offset:2px}
#gt-plugin-settings .gt-part {display:grid;gap:10px;min-width:0;border-top:1px solid color-mix(in srgb,currentColor 22%,transparent);padding-top:14px}
#gt-plugin-settings [hidden],#gt-plugin-settings [role=status]:empty {display:none!important}
@media(max-width:600px){#gt-plugin-settings :is(label,button,select){min-height:44px}}
`;

// One coordinator per document, even when the two bundles live in different GM worlds.
// The host re-creates #app's children and only accepts its own settingsSub values.
function installCoordinator(app: HTMLElement) {
  if (document.getElementById('gt-plugin-style')) return;
  const style = document.createElement('style');
  style.id = 'gt-plugin-style';
  style.textContent = css;
  document.head.append(style);

  const root = document.createElement('div');
  root.id = rootId;
  const tab = document.createElement('button');
  tab.id = 'gt-plugin-tab';
  tab.type = 'button';
  tab.textContent = '插件';
  tab.setAttribute('aria-controls', rootId);
  let selected = false;
  let previous: HTMLElement | null = null;
  let focus: HTMLElement | null = null;
  document.addEventListener('focusin', event => {
    const target = event.target as HTMLElement;
    focus = root.contains(target) || target === tab ? target : null;
  });
  // enhancements.js stops settings-sub at document capture.
  window.addEventListener('click', event => {
    if ((event.target as Element).closest('[data-action=settings-sub],[data-action=tab]')) selected = false;
  }, true);

  function sync() {
    const host = app.querySelector<HTMLElement>('[data-action=tab][data-id=settings].active');
    const main = app.querySelector<HTMLElement>('main');
    const tabs = main?.querySelector('[data-action=settings-sub]')?.parentElement;
    if (!host || !main) selected = false;
    const show = !!host && !!main && (selected || !tabs);
    if (show && !root.isConnected) main!.insertBefore(root, main!.querySelector(':scope > .footer'));
    if (show) emit('settings-mount');
    const available = !!host && !!main && emit('settings-available');
    if (available && tabs) {
      if (tab.parentElement !== tabs) {
        // Keep the entry in the first mobile viewport, before the scrolling tail.
        const anchor = tabs.querySelector('[data-id="存档"]');
        if (anchor) anchor.after(tab);
        else tabs.append(tab);
      }
    } else tab.remove();
    const active = show && available;
    if (!active) {
      if (root.childElementCount) emit('settings-leave');
      root.remove();
      root.replaceChildren();
      selected = false;
    }
    if (previous && !active) {
      previous.classList.add('active');
      previous = null;
    }
    if (tabs && active) {
      const current = tabs.querySelector<HTMLElement>('[data-action=settings-sub].active');
      if (current) {
        previous = current;
        current.classList.remove('active');
      }
    }
    main?.classList.toggle('gt-show-plugins', active && !!tabs);
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
    if (focus?.isConnected && document.activeElement === document.body) focus.focus({preventScroll:true});
    return active;
  }
  function open(id?: Owner) {
    selected = true;
    if (!sync()) return false;
    const heading = root.querySelector<HTMLElement>(id ? '#gt-settings-' + id + ' h2' : 'h2');
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'nearest'});
    return !!heading;
  }
  tab.onclick = () => open();
  listen('settings-open', ({id}, event) => {
    if ((id === '3d' || id === 'agent') && open(id)) event.preventDefault();
  });
  listen('settings-refresh', sync);
  new MutationObserver(sync).observe(app, {childList:true});
}

// Sections and their handlers stay in the owning script. No form data in events.
export function registerSettings(bridge: GtIdleLiveBridge, id: Owner, section: HTMLElement,
  leave?: () => void, signal?: AbortSignal) {
  const app = document.getElementById('app');
  if (!app) return;
  installCoordinator(app);
  section.id = 'gt-settings-' + id;
  section.className = 'card';
  const title = section.querySelector('h2')!;
  title.tabIndex = -1;
  title.id = section.id + '-title';
  section.setAttribute('aria-labelledby', title.id);
  listen('settings-available', (_, event) => {
    if (!racing(bridge.Game)) event.preventDefault();
  }, signal);
  listen('settings-mount', () => {
    const root = document.getElementById(rootId);
    if (!root || racing(bridge.Game) || document.getElementById(section.id)) return;
    if (id === '3d') root.prepend(section);
    else root.append(section);
  }, signal);
  listen('settings-leave', () => leave?.(), signal);
  signal?.addEventListener('abort', () => {
    leave?.();
    section.remove();
    emit('settings-refresh');
  }, {once:true});
  emit('settings-refresh');
}

export function openPluginSettings(bridge: GtIdleLiveBridge, id: Owner) {
  const reason = unavailable(bridge.Game);
  if (reason || !nativeExit() || !yieldOthers()) return message(reason || '请先结束当前操作');
  const button = document.querySelector<HTMLButtonElement>('#app [data-action=tab][data-id=settings]');
  button?.click();
  if (!emit('settings-open', {id})) message('请打开游戏设置 → 插件');
}
