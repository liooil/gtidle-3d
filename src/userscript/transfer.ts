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

/**
 * 原子化拆分并执行动作：需要移动部分数量 (1 <= want < src.n) 时，先用原版 splitStorageCell 拆出临时格，
 * 执行回调搬运；若目标拒绝（如已满/不接受），立即自动合回原格保证零状态残留。
 */
function withPartialStorageCell(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  count: number | undefined,
  moveIndex: (cellIdx: number) => void,
): void {
  const want = count !== undefined ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
  if (want >= src.n || src.n <= 1) {
    moveIndex(src.index);
    return;
  }
  if (!bridge.Game.splitStorageCell) {
    throw new Error('当前 GTIdle 版本不支持分堆（缺少 splitStorageCell）');
  }
  const splitIdx = bridge.Game.splitStorageCell(src.ownerId, src.index, want, dim);
  try {
    moveIndex(splitIdx);
  } catch (err) {
    try {
      bridge.Game.moveStorageCell?.(src.ownerId, splitIdx, src.ownerId, src.index, dim);
    } catch {
      /* ignore rollback error */
    }
    throw err;
  }
}

/** 格子到格子（支持精准数量 count：1 个 / 半组 / 整组） */
export function transferToStorage(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  targetStorageId: string,
  targetIndex: number | null,
  count?: number,
): TransferResult {
  const want = count !== undefined ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
  if (src.kind === 'storage') {
    if (src.ownerId === targetStorageId && (targetIndex === null || targetIndex === src.index)) {
      if (want < src.n && targetIndex === null && bridge.Game.splitStorageCell) {
        return runTx(bridge, dim, () => {
          bridge.Game.splitStorageCell!(src.ownerId, src.index, want, dim);
        });
      }
      return { ok: true };
    }
    if (!bridge.Game.moveStorageCell) return { ok: false, msg: '未找到 moveStorageCell 接口' };
    return runTx(bridge, dim, () => {
      withPartialStorageCell(bridge, dim, src, want, idx => {
        bridge.Game.moveStorageCell!(src.ownerId, idx, targetStorageId, targetIndex, dim);
      });
    });
  }
  if (!bridge.Game.takeMachineItemToStorage) return { ok: false, msg: '未找到 takeMachineItemToStorage 接口' };
  return runTx(bridge, dim, () => {
    bridge.Game.takeMachineItemToStorage!(
      src.ownerId,
      src.side ?? 'out',
      src.item,
      want,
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
  count?: number,
): TransferResult {
  if (targetSide !== 'in') return { ok: false, msg: '只能向机器的输入格投放物品' };
  const slot = targetIndex ?? pickMachineInputSlot(bridge, targetDeviceId, src.item);
  if (slot < 0) return { ok: false, msg: '该机器没有可用的物品输入格' };

  const want = count !== undefined ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
  if (src.kind === 'storage') {
    if (!bridge.Game.putStorageCellInMachine) return { ok: false, msg: '未找到 putStorageCellInMachine 接口' };
    return runTx(bridge, dim, () => {
      withPartialStorageCell(bridge, dim, src, want, idx => {
        bridge.Game.putStorageCellInMachine!(src.ownerId, idx, targetDeviceId, 'in', slot, dim);
      });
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
  count?: number,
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
    return transferToStorage(bridge, dim, src, targetNodeId, null, count);
  }

  // 3) 机器设备
  if (def.device) {
    if (isFluidCarrier && (bridge.Game.machineFluidSlots?.(targetNode)?.slots.length || targetNode.buffer)) {
      const fRes = transferFluidCarrier(bridge, dim, src, targetNodeId, undefined, null, forcePour);
      if (fRes.ok) return fRes;
    }
    return transferToMachineSlot(bridge, dim, src, targetNodeId, 'in', null, count);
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

export interface QuickStackCandidate {
  id: string;
  count: number;
}

/**
 * 纯函数：为某个物品挑选当前维度中已拥有该物品的候选容器列表，按现有数量严格降序（数量相同时按 id 确定性排序）。
 */
export function rankQuickStackTargets(
  item: string,
  containers: { id: string; inventory?: Record<string, number> }[],
): QuickStackCandidate[] {
  const list: QuickStackCandidate[] = [];
  for (const c of containers) {
    const cnt = c.inventory?.[item] ?? 0;
    if (cnt > 0) list.push({ id: c.id, count: cnt });
  }
  list.sort((a, b) => (b.count - a.count) || a.id.localeCompare(b.id));
  return list;
}

export interface QuickStackSummary {
  ok: boolean;
  movedStacks: number;
  movedItems: number;
  skippedFull: number;
  details: { item: string; itemName: string; count: number; targetId: string; targetName: string }[];
  msg: string;
}

/**
 * 快速整理（Quick-Stack to World Containers）：
 * 遍历随身背包中的每一格普通物品，若当前维度已部署的箱子/抽屉里已有该物品，
 * 则按现有库存从多到少依次尝试投入（最多的箱子满了自动顺延到次多箱子），
 * 始终通过原版 Game.moveStorageCell 走完整容量/抽屉/模具箱规则校验并仅在全部完成后存一次档。
 * 安全保护：自动跳过工具、带实体 ID 的设备/桶/种袋/背包装备，绝不误塞垃圾桶或跨维度容器。
 */
export function quickStackBackpackToWorld(bridge: GtIdleLiveBridge, dim: string): QuickStackSummary {
  const { Game, ITEMS } = bridge;
  if (!Game.storageCells || !Game.moveStorageCell) {
    return { ok: false, movedStacks: 0, movedItems: 0, skippedFull: 0, details: [], msg: '当前 GTIdle 版本未暴露存储格子搬运接口' };
  }

  // 1. 收集当前维度所有可接收物品的已部署实体容器（排除全局背包、流体储罐与垃圾桶）
  const validContainers = Game.state.containers.filter(c => {
    if (!c.deployed || c.dim !== dim) return false;
    const def = ITEMS[c.type];
    if (!def || !def.container || !def.slots || def.global) return false;
    if ((def as { trashKind?: string }).trashKind) return false;
    return true;
  });

  if (!validContainers.length) {
    return { ok: true, movedStacks: 0, movedItems: 0, skippedFull: 0, details: [], msg: '当前维度暂无已部署的储物容器' };
  }

  // 读取各容器实时库存数量表（兼容普通箱子与抽屉：优先 inventory，空则从 storageCells 汇总）
  const containerStocks = validContainers.map(c => {
    const inv: Record<string, number> = {};
    if (c.inventory) {
      for (const [k, v] of Object.entries(c.inventory)) {
        if (typeof v === 'number' && v > 0) inv[k] = v;
      }
    }
    if (!Object.keys(inv).length) {
      for (const cell of Game.storageCells!(c.id, dim)) {
        if (cell && !cell.entity && cell.n > 0) {
          inv[cell.item] = (inv[cell.item] ?? 0) + cell.n;
        }
      }
    }
    return { id: c.id, type: c.type, label: c.label, inventory: inv };
  });

  const labelOf = (c: { id: string; type: string; label?: string }): string => {
    const base = ITEMS[c.type]?.name || c.type;
    return c.label?.trim() ? `${c.label.trim()} (${base})` : `${base} #${c.id.slice(1)}`;
  };
  const metaById = new Map(containerStocks.map(c => [c.id, c]));

  // 2. 切到目标维度，倒序扫描背包格子，把符合条件的格归入拥有该物品最多的箱子
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  Game.setDimension?.(dim);

  const bagCells = Game.storageCells('inventory', dim);
  const details: QuickStackSummary['details'] = [];
  let movedStacks = 0;
  let movedItems = 0;
  let skippedFull = 0;

  for (let i = bagCells.length - 1; i >= 0; i--) {
    const cell = Game.storageCells('inventory', dim)[i];
    if (!cell || cell.n <= 0) continue;
    // 安全过滤：跳过实体物品（未部署机器、带液桶、种袋、装备背包）及工具
    if (cell.entity) continue;
    const itemDef = ITEMS[cell.item] as { tool?: boolean; equipBackpack?: boolean } | undefined;
    if (itemDef?.tool || itemDef?.equipBackpack) continue;

    const candidates = rankQuickStackTargets(cell.item, containerStocks);
    if (!candidates.length) continue;

    let placed = false;
    for (const cand of candidates) {
      try {
        Game.moveStorageCell('inventory', i, cand.id, null, dim);
        const targetMeta = metaById.get(cand.id)!;
        // 同步递增缓存计数，确保同种物品多组格子继续归入同一主力箱子
        targetMeta.inventory[cell.item] = (targetMeta.inventory[cell.item] ?? 0) + cell.n;
        movedStacks++;
        movedItems += cell.n;
        details.push({
          item: cell.item,
          itemName: ITEMS[cell.item]?.name || cell.item,
          count: cell.n,
          targetId: cand.id,
          targetName: labelOf(targetMeta),
        });
        placed = true;
        break;
      } catch {
        // 当前最多箱子已满或规则不接收（如模具箱），自动顺延尝试下一个有该物品的箱子
      }
    }
    if (!placed) skippedFull++;
  }

  if (movedStacks > 0) {
    try {
      Game.save();
      bridge.render();
    } catch {
      /* ignore */
    }
  }

  // 聚合提示文案
  if (movedStacks === 0) {
    const msg = skippedFull > 0
      ? `未归仓：${skippedFull} 组匹配物品对应的目标箱子已满`
      : '背包中没有与当前维度箱子匹配的物品';
    return { ok: true, movedStacks: 0, movedItems: 0, skippedFull, details, msg };
  }

  const targetCount = new Set(details.map(d => d.targetId)).size;
  const fullNote = skippedFull > 0 ? `（另有 ${skippedFull} 组因箱满跳过）` : '';
  return {
    ok: true,
    movedStacks,
    movedItems,
    skippedFull,
    details,
    msg: `快速归仓完成：${movedStacks} 组（共 ${movedItems} 个）已放入 ${targetCount} 个箱子${fullNote}`,
  };
}

/** 查询该物品在当前维度「快速归仓」将放入的主力箱子名称与现有数量（用于增强悬浮提示） */
export function describeQuickStackTarget(
  bridge: GtIdleLiveBridge,
  dim: string,
  item: string,
): { targetName: string; count: number } | null {
  const { Game, ITEMS } = bridge;
  const candidates: { id: string; type: string; label?: string; inventory?: Record<string, number> }[] = [];
  for (const c of Game.state.containers) {
    if (!c.deployed || c.dim !== dim) continue;
    const def = ITEMS[c.type] as { container?: boolean; slots?: number; global?: boolean; trashKind?: string } | undefined;
    if (!def?.container || !def.slots || def.global || def.trashKind) continue;
    if ((c.inventory?.[item] ?? 0) > 0) candidates.push(c);
  }
  const ranked = rankQuickStackTargets(item, candidates);
  if (!ranked.length) return null;
  const best = candidates.find(c => c.id === ranked[0].id)!;
  const base = ITEMS[best.type]?.name || best.type;
  const targetName = best.label?.trim() ? best.label.trim() : `${base} #${best.id.slice(1)}`;
  return { targetName, count: ranked[0].count };
}

/** 复用 GTIdle 原生 Search.score + Catalog.itemDocument 匹配物品（支持中文/英文/拼音首字母/标签） */
export function matchesItemQuery(bridge: GtIdleLiveBridge, itemId: string, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const score = bridge.Search?.score;
  const doc = bridge.Catalog?.itemDocument?.(itemId);
  if (score && doc) {
    try {
      return score(q, doc, itemId) >= 0;
    } catch {
      /* fallback */
    }
  }
  const low = q.toLowerCase();
  const name = (bridge.ITEMS[itemId]?.name || '').toLowerCase();
  return name.includes(low) || itemId.toLowerCase().includes(low);
}

/** 复用 GTIdle 原生 Search.score 匹配机器/容器（名称、自定义名、ID、状态、当前配方） */
export function matchesNodeQuery(
  bridge: GtIdleLiveBridge,
  info: { id: string; gtType: string; customLabel?: string; statusText?: string; lastRecipe?: string | null },
  query: string,
): boolean {
  const q = query.trim();
  if (!q) return true;
  const score = bridge.Search?.score;
  const doc = bridge.Catalog?.itemDocument?.(info.gtType);
  if (score) {
    try {
      return score(q, doc ?? info.gtType, info.id, info.customLabel ?? '', info.statusText ?? '', info.lastRecipe ?? '') >= 0;
    } catch {
      /* fallback */
    }
  }
  const low = q.toLowerCase();
  const base = (bridge.ITEMS[info.gtType]?.name || info.gtType).toLowerCase();
  return (
    base.includes(low) ||
    info.id.toLowerCase().includes(low) ||
    info.gtType.toLowerCase().includes(low) ||
    (info.customLabel || '').toLowerCase().includes(low)
  );
}

/** 丢弃背包或容器中的整格或部分数量物品（严格走 GTIdle 原生 discardStorageCell / splitStorageCell / discard，自动存档） */
export function discardTransferSource(
  bridge: GtIdleLiveBridge,
  dim: string,
  src: TransferSource,
  count?: number,
): TransferResult {
  const { Game } = bridge;
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  Game.setDimension?.(dim);
  if (src.kind === 'storage') {
    const req = count !== undefined ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
    if (typeof Game.discardStorageCell !== 'function') {
      return { ok: false, msg: '当前 GTIdle 版本未暴露 discardStorageCell 接口' };
    }
    if (req >= src.n || src.entity) {
      return runTx(bridge, dim, () => {
        Game.discardStorageCell!(src.ownerId, src.index, dim);
      });
    }
    // 部分数量丢弃：优先通过 splitStorageCell 原子分出新格再丢弃，若空间不足无法拆分则回退 Game.discard
    if (typeof Game.splitStorageCell === 'function') {
      return runTx(bridge, dim, () => {
        let splitIdx = -1;
        try {
          splitIdx = Game.splitStorageCell!(src.ownerId, src.index, req, dim);
        } catch {
          splitIdx = -1;
        }
        if (splitIdx >= 0) {
          Game.discardStorageCell!(src.ownerId, splitIdx, dim);
        } else if (typeof Game.discard === 'function') {
          Game.discard(src.item, req, dim, null, src.ownerId);
        } else {
          throw new Error('容器暂无空格用于分堆丢弃，请直接丢弃整格');
        }
      });
    }
    if (typeof Game.discard === 'function') {
      return runTx(bridge, dim, () => {
        Game.discard!(src.item, req, dim, null, src.ownerId);
      });
    }
    return { ok: false, msg: '当前 GTIdle 版本不支持部分丢弃' };
  }
  // 来自机器输入/输出格的拖拽丢弃：直接扣减对应机器缓冲并保存（与原版校验兼容）
  if (src.kind === 'machine') {
    const req = count !== undefined ? Math.max(1, Math.min(src.n, Math.floor(count))) : src.n;
    const node = Game.node(src.ownerId) as { itemBuffer?: { in?: Record<string, number>; out?: Record<string, number> } } | null;
    const side = src.side ?? 'out';
    const buf = node?.itemBuffer?.[side];
    if (!buf || (buf[src.item] ?? 0) < req) {
      return { ok: false, msg: '机器槽位中该物品数量不足' };
    }
    return runTx(bridge, dim, () => {
      buf[src.item] = Math.max(0, (buf[src.item] ?? 0) - req);
      if (buf[src.item] === 0) delete buf[src.item];
    });
  }
  return { ok: false, msg: '无法丢弃该来源物品' };
}

/** 丢弃流体容器中的指定流体（走原版 Game.discard，all=true 时连同不足 1 mB 的余液一并清空） */
export function discardContainerFluid(
  bridge: GtIdleLiveBridge,
  dim: string,
  containerId: string,
  fluidId: string,
  amount: number | 'all',
): TransferResult {
  const { Game } = bridge;
  if (typeof Game.discard !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.discard 接口' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  Game.setDimension?.(dim);
  const c = Game.storageEntity?.(containerId) as { fluids?: Record<string, number>; content?: { id: string; n: number } } | null;
  const avail = c?.fluids?.[fluidId] ?? (c?.content?.id === fluidId ? c.content.n : 0);
  if (!(avail > 0)) return { ok: false, msg: '该储罐中没有对应流体' };
  const n = amount === 'all' ? avail : Math.min(avail, Math.floor(amount));
  if (!(n > 0)) return { ok: false, msg: '请输入大于 0 的丢弃数量' };
  return runTx(bridge, dim, () => {
    Game.discard!(fluidId, n, dim, containerId);
  });
}
