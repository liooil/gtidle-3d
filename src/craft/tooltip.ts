const margin = 8;

// 鼠标用指针坐标，键盘用控件上下沿，空间不足时翻到上方。
export function tipPosition(x: number, top: number, bottom: number, width: number, height: number,
  viewportWidth: number, viewportHeight: number) {
  const clamp = (value: number, limit: number) => Math.max(margin, Math.min(value, limit - margin));
  const below = bottom + 12;
  return {
    left: clamp(x, viewportWidth - width),
    top: clamp(below + height + margin <= viewportHeight ? below : top - height - 12, viewportHeight - height),
  };
}

export function installCraftTooltip() {
  const tip = document.createElement('div');
  tip.className = 'gtidle-craft-tip';
  tip.setAttribute('role', 'tooltip');
  let owner: HTMLElement | undefined;
  let width = 0, height = 0;
  let pressing = false;
  const target = (el: EventTarget | null) =>
    el instanceof Element ? el.closest<HTMLElement>('[data-craft-tip]') : null;
  const hide = () => {
    observer.disconnect();
    owner = undefined;
    tip.remove();
  };
  // 定时刷新、快捷键查配方等可直接替换节点，不一定有 pointerout / blur。
  const observer = new MutationObserver(() => {
    if (!owner?.isConnected || !owner.getClientRects().length || getComputedStyle(owner).visibility !== 'visible' || owner.dataset.craftTip !== tip.textContent) hide();
  });
  function show(el: HTMLElement, pointer?: PointerEvent) {
    if (owner !== el) {
      hide();
      owner = el;
      tip.textContent = el.dataset.craftTip!;
      (el.closest('#craft-stars') ?? document.body).append(tip);
      ({ width, height } = tip.getBoundingClientRect());
      for (let node: HTMLElement | null = el; node; node = node.parentElement) {
        observer.observe(node, { childList: true, attributeFilter: ['class', 'hidden', 'data-view', 'data-active-pane', 'data-craft-tip'] });
      }
    }
    // 菜单内的提示贴在菜单外侧，避免挡住相邻选项。
    const menu = el.closest('.ca-category,.gt3d-plan-bar')?.querySelector(':is([role=listbox],#gt3d-plan-actions):not([hidden])');
    const rect = (menu?.closest('.gt3d-plan-bar') ?? menu ?? el.closest('#craft-stars .cs-note,#craft-stars [data-cs=reset]'))?.getBoundingClientRect() ?? (pointer
      ? { left: pointer.clientX + 12, top: pointer.clientY, bottom: pointer.clientY }
      : el.getBoundingClientRect());
    const pos = tipPosition(rect.left, rect.top, menu?.id === 'gt3d-plan-actions' ? innerHeight : rect.bottom, width, height, innerWidth, innerHeight);
    tip.style.left = pos.left + 'px';
    tip.style.top = pos.top + 'px';
  }
  function hover(e: PointerEvent) {
    if (e.pointerType === 'touch' || e.buttons) return;
    const el = target(e.target);
    if (el) show(el, e);
    else if (owner) hide();
  }
  window.addEventListener('pointerover', hover, true);
  window.addEventListener('pointermove', hover, true);
  window.addEventListener('pointerout', e => {
    if (owner && target(e.relatedTarget) !== owner) hide();
  }, true);
  window.addEventListener('pointerdown', () => { pressing = true; hide(); }, true);
  window.addEventListener('pointerup', () => { pressing = false; }, true);
  window.addEventListener('pointercancel', () => { pressing = false; hide(); }, true);
  window.addEventListener('focusin', e => {
    const el = target(e.target);
    if (!pressing && el && !el.closest('#craft-stars')) show(el);
  }, true);
  window.addEventListener('focusout', e => { if (owner === e.target) hide(); }, true);
  window.addEventListener('keydown', e => {
    pressing = false;
    if (e.key === 'Escape') hide();
  }, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
}
