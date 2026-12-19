import type { DisplayStorageCell, GtIdleLiveBridge } from './bridge';
import { cellIconHtml, cellLabel, formatCount, matchesItemQuery } from './transfer';

export function text(el: Element | null, value: string): void {
  if (!el || el.textContent === value) return;
  if (el.firstChild instanceof Text && !el.firstChild.nextSibling) el.firstChild.data = value;
  else el.textContent = value;
}

// Only for lists owned by the widget. Remove missing entries before positioning survivors.
export function rows<T>(parent: Element, items: readonly T[], key: (item: T) => string,
  create: (item: T) => HTMLElement, update: (node: HTMLElement, item: T) => void): void {
  const keys = new Set(items.map(key));
  const old = new Map<string, HTMLElement>();
  for (const node of Array.from(parent.children) as HTMLElement[]) {
    const id = node.dataset.rowKey;
    if (id === undefined || !keys.has(id)) node.remove();
    else old.set(id, node);
  }
  let cursor = parent.firstElementChild;
  for (const item of items) {
    const id = key(item);
    const node = old.get(id) ?? create(item);
    if (!old.has(id)) node.dataset.rowKey = id;
    update(node, item);
    if (node === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(node, cursor);
  }
}

export function machineRows(bridge: GtIdleLiveBridge, raw: unknown, side: 'in' | 'out'): DisplayStorageCell[] {
  const cap = raw && bridge.Game.machineItemCells ? bridge.Game.itemSlots?.(raw)[side] : 0;
  if (!cap) return [];
  const cells = bridge.Game.machineItemCells!(raw, side);
  return Array.from({ length: cap }, (_, index) => ({ index, cell: cells[index] ?? null, total: cells[index]?.n ?? 0 }));
}

export function syncGrid(grid: Element | null, bridge: GtIdleLiveBridge, owner: string,
  cells: DisplayStorageCell[], query: string, side?: 'in' | 'out'): void {
  if (!grid) return;
  if (!cells.length && !side) {
    if (!grid.firstElementChild?.classList.contains('gt3d-hint')) {
      const hint = document.createElement('div');
      hint.className = 'gt3d-hint';
      hint.textContent = '暂无格子';
      hint.style.margin = '0';
      grid.replaceChildren(hint);
    }
    return;
  }
  rows(grid, cells, r => String(r.index), ({ index }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gt3d-cell';
    btn.dataset.gt3dCellKind = side ? 'machine' : 'storage';
    btn.dataset.gt3dOwner = owner;
    btn.dataset.gt3dIdx = String(index);
    if (side) btn.dataset.gt3dSide = side;
    return btn;
  }, (btn, { cell, total }) => {
    const data = btn.dataset;
    if (!cell && !data.gt3dItem) return;
    btn.classList.toggle('filled', !!cell);
    const match = !!cell && !!query && matchesItemQuery(bridge, cell.item, query);
    btn.classList.toggle('search-hit', match);
    btn.classList.toggle('search-dim', !!cell && !!query && !match);
    if (!cell) {
      btn.replaceChildren();
      delete data.gt3dItem;
      delete data.gt3dEnt;
      delete data.gt3dTip;
      delete data.gt3dN;
      return;
    }
    const tip = side ? `${bridge.ITEMS[cell.item]?.name || cell.item} × ${cell.n}` : cellLabel(bridge, cell, total);
    if (data.gt3dItem !== cell.item || data.gt3dEnt !== cell.entity || (cell.entity && data.gt3dTip !== tip)) {
      data.gt3dItem = cell.item;
      if (cell.entity) data.gt3dEnt = cell.entity;
      else delete data.gt3dEnt;
      const count = document.createElement('span');
      count.className = 'cq';
      btn.replaceChildren(count);
      // The host supplies icon markup; quantity-only changes keep the icon and button.
      btn.insertAdjacentHTML('afterbegin', cellIconHtml(bridge, cell));
    }
    if (data.gt3dN !== String(cell.n)) data.gt3dN = String(cell.n);
    if (data.gt3dTip !== tip) data.gt3dTip = tip;
    text(btn.lastElementChild, formatCount(total));
  });
}

interface FluidRow { fluid: string | null; n: number; capacity: number; slot?: number }

export function syncFluids(parent: Element, bridge: GtIdleLiveBridge, id: string, fluids: FluidRow[],
  compact: boolean, tank: boolean): void {
  rows(parent, fluids, f => f.slot !== undefined ? `slot:${f.slot}` : tank ? 'tank' + (fluids.length > 1 ? f.fluid : '') : String(f.fluid), () => {
    const row = document.createElement('div');
    row.className = compact ? 'gt3d-fluid-row compact' : 'gt3d-fluid-row';
    row.dataset.gt3dDropFluid = id;
    row.append(document.createElement('span'), document.createElement('span'));
    if (!tank) return row;
    const wrap = document.createElement('div');
    wrap.className = 'gt3d-fluid-wrap';
    wrap.append(row);
    return wrap;
  }, (el, { fluid, n, capacity, slot }) => {
    const row = tank ? el.firstElementChild as HTMLElement : el;
    const fid = fluid || '';
    const label = fid ? bridge.ITEMS[fid]?.name || fid : tank && !compact ? '空储罐（拖入桶/单元倒入）' : '空流体槽';
    const pct = capacity > 0 ? Math.max(0, Math.min(100, n / capacity * 100)) : n > 0 ? 100 : 0;
    if (slot !== undefined && row.dataset.gt3dFluidSlot !== String(slot)) row.dataset.gt3dFluidSlot = String(slot);
    let fill = row.querySelector<HTMLElement>('.gt3d-fluid-fill');
    if (row.dataset.gt3dFluidId !== fid) {
      row.dataset.gt3dFluidId = fid;
      fill?.remove();
      fill = null;
    }
    if (fid && pct > 0) {
      if (!fill) {
        fill = document.createElement('i');
        fill.className = 'gt3d-fluid-fill';
        const tex = bridge.fluidSurfaceTexture?.(fid, `gt3d-${compact ? 'i' : 'w'}-${id}-${slot ?? fid}`);
        if (tex) {
          fill.style.background = 'transparent';
          fill.insertAdjacentHTML('afterbegin', tex);
        }
        row.prepend(fill);
      }
      fill.style.width = `${pct.toFixed(1)}%`;
    } else fill?.remove();
    text(row.lastElementChild!.previousElementSibling, label);
    text(row.lastElementChild, `${Math.round(n)}${capacity > 0 ? ` / ${Math.round(capacity)}` : ''} mB`);
    if (!tank) return;
    let btn = el.querySelector('button');
    if (!fid || n <= 0) { btn?.remove(); return; }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gt3d-btn danger gt3d-fluid-discard-btn';
      btn.dataset.gt3dDiscardCid = id;
      el.append(btn);
    }
    if (btn.dataset.gt3dDiscardFluid !== fid) btn.dataset.gt3dDiscardFluid = fid;
    text(btn, `丢弃${label}`);
  });
}
