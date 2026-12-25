import type { GtIdleLiveBridge } from '../gtidle/bridge';

type Destination = { id: string; mode: 'makes' | 'uses' } | 'back' | 'forward';

/** 对齐原版 data-catalog-mode，切页签保留双栈、流程搜索和当前物品。 */
export function switchCatalogMode(bridge: Pick<GtIdleLiveBridge, 'craftView' | 'render'>, mode: 'makes' | 'uses') {
  const view = bridge.craftView;
  if (!view) return;
  view.mode = mode;
  view.recipePage = 0;
  view.flowPage = 0;
  view.flowStep = '';
  bridge.render();
}

/** 新选择交给原版规范化、去重和限长。回退/前进只在原版两个栈之间移动一次。 */
export function navigateCatalog(bridge: Pick<GtIdleLiveBridge, 'craftView' | 'selectCatalogItem'>, target: Destination) {
  const view = bridge.craftView;
  if (!view || !bridge.selectCatalogItem) return;
  if (typeof target !== 'string') {
    bridge.selectCatalogItem(target.id, target.mode);
    return;
  }
  const { history, future, selected, mode, flowRoot } = view;
  const from = target === 'back' ? history : future;
  const to = target === 'back' ? future : history;
  const next = from.pop();
  if (!next) return;
  to.push({ id: selected, mode, flowRoot });
  // 0.13.12 只在 mineral 模式读取第四参，其他模式沿用 view 中的根。
  bridge.selectCatalogItem(next.id, next.mode, false, next.flowRoot);
}
