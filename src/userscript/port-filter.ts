import type { GtIdleRawContainer } from '../gtidle/importer';
import type { GtIdleLiveBridge } from './bridge';

/** 目录和搜索结果都使用原生 PortFilterUI.items 的准入条件。 */
export function filterItemIds(items: GtIdleLiveBridge['ITEMS'], ids: readonly string[] = Object.keys(items)): string[] {
  return ids.filter(id => {
    if (!Object.hasOwn(items, id)) return false;
    const item = items[id];
    return !item.fluid && !item.device && !item.container && !item.tool;
  });
}

export function inventoryFirst(ids: readonly string[], inventory: GtIdleRawContainer['inventory']): string[] {
  const stocked: string[] = [];
  const rest: string[] = [];
  for (const id of ids) {
    if (inventory && inventory[id] > 0) stocked.push(id);
    else rest.push(id);
  }
  return stocked.concat(rest);
}

/** 只接管本次原生弹窗的候选分页。模式、选择上限、工具消耗、保存与关闭仍由游戏处理。 */
export function prioritizeContainerItems(bridge: GtIdleLiveBridge, nodeId: string): void {
  const dialog = document.querySelector<HTMLDialogElement>('#dialog[open]');
  if (!dialog) return;
  const inventory = () => bridge.Game.node(nodeId)?.inventory as GtIdleRawContainer['inventory'];

  const select = dialog.querySelector<HTMLSelectElement>('#port-filter');
  if (select) {
    // 旧版单选框保留首项「全部物品」和原选中值。
    const stock = inventory();
    const all = select.options[0];
    if (!stock || all?.value !== '') return;
    const stocked = Array.from(select.options).filter(option => option.value && stock[option.value] > 0);
    if (!stocked.length) return;
    const value = select.value;
    all.after(...stocked);
    select.value = value;
    return;
  }

  const grid = dialog.querySelector<HTMLElement>('#filter-item-grid');
  const chips = dialog.querySelector<HTMLElement>('#filter-selected');
  const search = dialog.querySelector<HTMLInputElement>('#filter-search');
  const prev = dialog.querySelector<HTMLButtonElement>('#filter-prev');
  const next = dialog.querySelector<HTMLButtonElement>('#filter-next');
  const label = dialog.querySelector('#filter-page');
  const { itemImage } = bridge;
  const findItems = bridge.Catalog?.search?.bind(bridge.Catalog);
  if (!grid || !chips || !search || !prev || !next || !label || !findItems || !itemImage) return;

  const candidates = filterItemIds(bridge.ITEMS);
  const pageSize = 96;
  let query = '';
  let matches = inventoryFirst(candidates, inventory());
  let page = 0;

  // 原生网格通过事件委托切换选择，但其 visible 映射只认识原先的按钮。
  // 在原生处理器运行后从已选标签同步高亮，避免维护第二份过滤草稿。
  const syncSelection = () => {
    const selected = new Set(Array.from(chips.querySelectorAll<HTMLElement>('[data-filter-item]'), b => b.dataset.filterItem));
    for (const button of grid.querySelectorAll<HTMLElement>('[data-filter-item]')) {
      const on = selected.has(button.dataset.filterItem);
      button.classList.toggle('selected', on);
      button.setAttribute('aria-pressed', String(on));
    }
  };
  const paintPage = () => {
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    const buttons = matches.slice(page * pageSize, (page + 1) * pageSize).map(id => {
      const button = document.createElement('button');
      button.className = 'item-choice';
      button.dataset.filterItem = id;
      button.setAttribute('aria-label', bridge.ITEMS[id].name ?? id);
      button.innerHTML = itemImage(id);
      return button;
    });
    grid.replaceChildren(...buttons);
    if (!buttons.length) grid.innerHTML = '<p class="small muted">没有匹配的物品。</p>';
    syncSelection();
    bridge.customTitles?.(grid);
    grid.scrollTop = 0;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    label.textContent = `${page + 1} / ${pages} 页 · ${matches.length} 项`;
  };
  const updateSearch = () => {
    const text = search.value.trim();
    if (text === query) return;
    query = text;
    const hits = query ? filterItemIds(bridge.ITEMS, findItems(query)) : candidates;
    matches = inventoryFirst(hits, inventory());
    page = 0;
    paintPage();
  };
  grid.addEventListener('click', syncSelection);
  chips.addEventListener('click', syncSelection);
  search.oninput = event => { if (!(event as InputEvent).isComposing) updateSearch(); };
  search.addEventListener('compositionend', updateSearch);
  prev.onclick = () => { page--; paintPage(); };
  next.onclick = () => { page++; paintPage(); };
  // 第一页顺序不变时复用游戏已绘制的按钮。
  if (matches.slice(0, pageSize).some((id, index) => id !== candidates[index])) paintPage();
}
