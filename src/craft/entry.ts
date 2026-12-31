import { racing } from '../gtidle/navigation';
import { getPageWindow, waitForGtIdleBridge } from '../gtidle/bridge';
import { CraftingChecklistUI } from './checklist-ui';
import { setHint } from './presentation';
import { installCraftTooltip } from './tooltip';
import { CRAFT_CSS } from './styles';
import { STAR_CSS } from './star-styles';

function mountLauncher(ui: CraftingChecklistUI) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'gtidle-craft-launch';
  button.textContent = '合成';
  setHint(button, '合成中心（Shift+C）');
  button.setAttribute('aria-keyshortcuts', 'Shift+C');
  let gtos: Element | null;
  const place = () => {
    gtos = document.querySelector('#app .topbar .gtos-launch');
    button.classList.toggle('floating', !gtos);
    if (gtos) {
      if (button.parentElement !== gtos.parentElement) gtos.before(button);
    } else if (button.parentElement !== document.body) document.body.append(button);
  };
  place();
  const app = document.getElementById('app');
  new MutationObserver(() => {
    if (!button.isConnected || !gtos?.isConnected) place();
  }).observe(app ?? document.body, { childList: true, subtree: true });
  // 宿主拖动画布后会在捕获阶段吞掉点击。
  window.addEventListener('click', e => {
    if (e.target !== button) return;
    e.stopImmediatePropagation();
    ui.toggle();
  }, true);
}

function bindKeys(ui: CraftingChecklistUI) {
  let pointer: { x: number; y: number } | undefined;
  window.addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; }, true);
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || (e.key==='Escape' && document.querySelector('#gt3d-popover:not([hidden])')) || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    const editing = e.target instanceof HTMLElement && (e.target.matches('input,select,textarea') || e.target.isContentEditable);
    if (ui.open && key === 'escape') ui.escape();
    else if (editing) return;
    else if (e.shiftKey && key === 'c') {
      if (!e.repeat) ui.toggle();
    } else if (ui.open && pointer && (key === 'r' || key === 'u')) {
      const target = document.elementFromPoint(pointer.x, pointer.y);
      if (!target?.closest('#gt3d-checklist')) return;
      const id = target.closest<HTMLElement>('[data-gt3d-item]')?.dataset.gt3dItem;
      if (id) ui.lookup(id, key === 'u');
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

async function main() {
  const bridge = await waitForGtIdleBridge();
  if (!bridge || racing(bridge.Game) || document.getElementById('gt3d-checklist')) return;
  const style = document.createElement('style');
  style.textContent = CRAFT_CSS + STAR_CSS;
  document.head.append(style);
  const page = getPageWindow() as Window & { __GTIDLE_MP_ADAPTER__?: { getVisitingBanner?(): unknown } };
  const ui = new CraftingChecklistUI(bridge, () => !!page.__GTIDLE_MP_ADAPTER__?.getVisitingBanner?.());
  installCraftTooltip();
  mountLauncher(ui);
  bindKeys(ui);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main, { once: true });
else void main();
