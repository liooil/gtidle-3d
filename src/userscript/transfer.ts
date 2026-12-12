import type { DisplayStorageCell, GtIdleLiveBridge, StorageCell } from './bridge';

export interface TransferSource {
  kind: 'storage' | 'machine';
  /** storageId ('inventory' 或容器 id) 或 machineId */
  ownerId: string;
  /** storage cell index 或 machine slot index */
  index: number;
  side?: 'in' | 'out';
  item: string;
  n: number;
  entity?: string;
}

export interface TransferResult {
  ok: boolean;
  msg?: string;
}

/** 获取容器或背包用于显示的格子列表（自动兼容抽屉压缩/多格与普通箱子） */
export function getDisplayCells(bridge: GtIdleLiveBridge, storageId: string, dim: string): DisplayStorageCell[] {
  if (bridge.storageDisplayCells) {
    try {
      return bridge.storageDisplayCells(storageId, dim) ?? [];
    } catch {
      /* fallback */
    }
  }
  const cells = bridge.Game.storageCells?.(storageId, dim) ?? [];
  return cells.map((cell, index) => ({ cell, index, total: cell?.n ?? 0 }));
}

export function formatCount(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function cellLabel(bridge: GtIdleLiveBridge, cell: StorageCell, total?: number): string {
  const ent = cell.entity ? bridge.Game.storageEntity?.(cell.entity) : null;
  const base = bridge.storageItemName ? bridge.storageItemName(cell, ent) : (bridge.ITEMS[cell.item]?.name || cell.item);
  const extra = ent && bridge.Game.isBucket?.(ent.type) && bridge.bucketContentLabel
    ? ` · ${bridge.bucketContentLabel(ent)}`
    : '';
  return `${base} × ${total ?? cell.n}${extra}`;
}

export function cellIconHtml(bridge: GtIdleLiveBridge, cell: StorageCell): string {
  const ent = cell.entity ? bridge.Game.storageEntity?.(cell.entity) : null;
  if (ent && bridge.Game.isBucket?.(ent.type) && bridge.bucketImage) {
    return bridge.bucketImage(ent);
  }
  return bridge.itemImage ? bridge.itemImage(cell.item) : '';
}

function runTx(bridge: GtIdleLiveBridge, dim: string, fn: () => void): TransferResult {
  try {
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    let errMsg = '';
    let failed = false;
    const res = bridge.attempt(() => {
      try {
        fn();
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) return { ok: false, msg: errMsg || '搬运失败' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/** 找一台机器最合适的输入槽下标（优先同类可叠放的槽，其次空格，否则 0） */
function pickMachineInputSlot(bridge: GtIdleLiveBridge, deviceId: string, item: string): number {
  const d = bridge.Game.node(deviceId);
  if (!d || !bridge.Game.itemSlots || !bridge.Game.machineItemCells) return 0;
  const cap = bridge.Game.itemSlots(d).in;
  if (cap <= 0) return -1;
  const cells = bridge.Game.machineItemCells(d, 'in');
  for (let i = 0; i < cap; i++) {
    const c = cells[i];
    if (c && c.item === item && c.n < 64) return i;
  }
  for (let i = 0; i < cap; i++) {
    if (!cells[i]) return i;
  }
  return 0;
}

/** 格子到格子（弹窗内拖拽 / 背包 ↔ 容器 ↔ 机器） */
export function transferToStorage(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  targetStorageId: string,
  targetIndex: number | null,
): TransferResult {
  if (src.kind === 'storage') {
    if (src.ownerId === targetStorageId && (targetIndex === null || targetIndex === src.index)) {
      return { ok: true };
    }
    if (!bridge.Game.moveStorageCell) return { ok: false, msg: '未找到 moveStorageCell 接口' };
    return runTx(bridge, dim, () => {
      bridge.Game.moveStorageCell!(src.ownerId, src.index, targetStorageId, targetIndex, dim);
    });
  }
  if (!bridge.Game.takeMachineItemToStorage) return { ok: false, msg: '未找到 takeMachineItemToStorage 接口' };
  return runTx(bridge, dim, () => {
    bridge.Game.takeMachineItemToStorage!(
      src.ownerId,
      src.side ?? 'out',
      src.item,
      src.n,
      targetStorageId,
      targetIndex,
      dim,
      src.index,
    );
  });
}

export function transferToMachineSlot(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  targetDeviceId: string,
  targetSide: 'in' | 'out',
  targetIndex: number | null,
): TransferResult {
  if (targetSide !== 'in') return { ok: false, msg: '只能向机器的输入格投放物品' };
  const slot = targetIndex ?? pickMachineInputSlot(bridge, targetDeviceId, src.item);
  if (slot < 0) return { ok: false, msg: '该机器没有可用的物品输入格' };

  if (src.kind === 'storage') {
    if (!bridge.Game.putStorageCellInMachine) return { ok: false, msg: '未找到 putStorageCellInMachine 接口' };
    return runTx(bridge, dim, () => {
      bridge.Game.putStorageCellInMachine!(src.ownerId, src.index, targetDeviceId, 'in', slot, dim);
    });
  }
  if (src.ownerId === targetDeviceId && src.side === 'in' && src.index === slot) return { ok: true };
  if (!bridge.Game.moveMachineCell) return { ok: false, msg: '未找到 moveMachineCell 接口' };
  return runTx(bridge, dim, () => {
    bridge.Game.moveMachineCell!(src.ownerId, src.side ?? 'out', src.index, targetDeviceId, 'in', slot, dim);
  });
}

/** 桶 / 流体单元与流体槽或储罐交互 */
export function transferFluidCarrier(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  targetNodeId: string,
  targetFluid?: string,
  slotIndex: number | null = null,
  forcePour = false,
): TransferResult {
  if (src.kind !== 'storage') return { ok: false, msg: '请从背包或容器拖动桶/流体单元' };
  const targetNode = bridge.Game.node(targetNodeId) as Record<string, any> | null;
  if (!targetNode) return { ok: false, msg: '目标不存在' };
  const targetDef = bridge.ITEMS[targetNode.type] ?? {};
  const isContainerTank = !!targetDef.container && !!targetDef.volume;

  const ent = src.entity ? bridge.Game.storageEntity?.(src.entity) : null;
  const bucketId = ent && bridge.Game.isBucket?.(ent.type) ? src.entity : null;
  const isCell = !!bridge.Game.isFluidCell?.(src.item);

  if (!bucketId && !isCell) return { ok: false, msg: '仅支持桶或流体单元操作流体槽' };

  const direction: 'take' | 'pour' = forcePour
    ? 'pour'
    : isCell
      ? (src.item === 'emptyCell' ? 'take' : 'pour')
      : (bridge.Game.bucketDragDirection?.(bucketId!, targetNodeId, targetFluid, slotIndex) ?? 'pour');

  if (isContainerTank) {
    return runTx(bridge, dim, () => {
      if (isCell) bridge.Game.useFluidCellOnContainer?.(src.ownerId, src.index, targetNodeId, dim, { direction });
      else bridge.Game.useBucketOnContainer?.(bucketId!, targetNodeId, dim, { direction });
    });
  }

  // 机器流体槽：若未指定 fluid，自动取流体槽里的流体或手持流体
  let fluid = targetFluid || '';
  if (!fluid) {
    if (ent?.content?.id) fluid = ent.content.id;
    else if (bridge.Game.machineFluidSlots) {
      const fs = bridge.Game.machineFluidSlots(targetNode);
      fluid = fs?.slots.find(s => s.fluid)?.fluid ?? '';
    }
  }
  return runTx(bridge, dim, () => {
    if (isCell) bridge.Game.useFluidCellOnMachine?.(src.ownerId, src.index, targetNodeId, fluid, dim, slotIndex, { direction });
    else bridge.Game.useBucketOnMachine?.(bucketId!, targetNodeId, fluid, dim, slotIndex, { direction });
  });
}

/**
 * 直接把物品格拖放到 3D 场景中的任意节点（自动判别：箱子/抽屉 → 储罐 → 机器流体槽 → 机器输入格）
 */
export function transferTo3DNode(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  targetNodeId: string,
  forcePour = false,
): TransferResult {
  const targetNode = bridge.Game.node(targetNodeId) as Record<string, any> | null;
  if (!targetNode) return { ok: false, msg: '目标机器不存在' };
  const def = bridge.ITEMS[targetNode.type] ?? {};

  // 检查是否是桶/流体单元
  const ent = src.entity ? bridge.Game.storageEntity?.(src.entity) : null;
  const isFluidCarrier = src.kind === 'storage' && (
    (ent && bridge.Game.isBucket?.(ent.type)) || bridge.Game.isFluidCell?.(src.item)
  );

  // 1) 储罐（有 volume 的容器）：只走流体交互
  if (def.container && def.volume) {
    if (!isFluidCarrier) return { ok: false, msg: '储罐只能使用桶或流体单元装卸液体' };
    return transferFluidCarrier(bridge, dim, src, targetNodeId, undefined, null, forcePour);
  }

  // 2) 物品容器（箱子 / 大箱子 / 抽屉 / 模具箱）
  if (def.container && def.slots) {
    return transferToStorage(bridge, dim, src, targetNodeId, null);
  }

  // 3) 机器设备
  if (def.device) {
    // 若手持桶/流体单元且机器带流体槽，优先做流体装卸
    if (isFluidCarrier && (bridge.Game.machineFluidSlots?.(targetNode)?.slots.length || targetNode.buffer)) {
      const fRes = transferFluidCarrier(bridge, dim, src, targetNodeId, undefined, null, forcePour);
      if (fRes.ok) return fRes;
    }
    return transferToMachineSlot(bridge, dim, src, targetNodeId, 'in', null);
  }

  return { ok: false, msg: '该建筑不支持手动投放物品' };
}

/** 从机器所有输出格一键取出全部物品到随身背包 */
export function takeAllMachineOutputs(bridge: GtIdleLiveBridge, dim: string, deviceId: string): TransferResult {
  const d = bridge.Game.node(deviceId);
  if (!d || !bridge.Game.machineItemCells || !bridge.Game.takeMachineItemToStorage) {
    return { ok: false, msg: '无法读取机器输出格' };
  }
  const cells = bridge.Game.machineItemCells(d, 'out');
  const filled = cells.map((c, idx) => (c ? { c, idx } : null)).filter((x): x is { c: { item: string; n: number }; idx: number } => !!x);
  if (!filled.length) return { ok: false, msg: '输出格为空' };

  let taken = 0;
  let lastErr = '';
  for (let i = filled.length - 1; i >= 0; i--) {
    const { c, idx } = filled[i];
    const r = runTx(bridge, dim, () => {
      bridge.Game.takeMachineItemToStorage!(deviceId, 'out', c.item, c.n, 'inventory', null, dim, idx);
    });
    if (r.ok) taken++;
    else lastErr = r.msg || '背包空间不足';
  }
  if (!taken) return { ok: false, msg: lastErr || '取出失败' };
  return { ok: true, msg: `已取出 ${taken} 格产物到背包` };
}

/** 整理容器或背包 */
export function organizeLiveStorage(bridge: GtIdleLiveBridge, dim: string, storageId: string): TransferResult {
  if (!bridge.Game.organizeStorage) return { ok: false, msg: '当前版本不支持整理' };
  return runTx(bridge, dim, () => {
    bridge.Game.organizeStorage!(storageId, 'name', dim);
  });
}
