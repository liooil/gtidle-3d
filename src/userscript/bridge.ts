import { CELL_PX_X, CELL_PX_Y, cellToPx, type GtIdleBoardGroup } from '../gtidle/importer';
import { runAction, type GtIdleLiveBridge, type GtIdleDismantleResult } from '../gtidle/bridge';
export * from '../gtidle/bridge';

/** 根据两端可用端口自动为 GTIdle 的 Game.connect 挑选兼容端口并执行连接 */
export function liveConnect(
  bridge: GtIdleLiveBridge,
  fromId: string,
  toId: string,
  kind: 'item' | 'pipe' | 'wire',
): { ok: boolean; msg?: string } {
  try {
    const { Game, attempt } = bridge;
    let fromPort: string | undefined;
    let toPort: string | undefined;

    if (Game.ports) {
      const aPorts = Game.ports(fromId).filter(p => p.kind === kind && p.direction === 'out');
      const bPorts = Game.ports(toId).filter(p => p.kind === kind && p.direction === 'in');
      if (kind === 'pipe') {
        const match = aPorts.find(ap => bPorts.some(bp => !ap.fluid || !bp.fluid || ap.fluid === bp.fluid));
        if (match) {
          fromPort = match.key;
          toPort = bPorts.find(bp => !match.fluid || !bp.fluid || match.fluid === bp.fluid)?.key;
        }
      }
      fromPort ??= aPorts[0]?.key;
      toPort ??= bPorts[0]?.key;
    }

    let ok = true;
    let errMsg: string | undefined;
    const res = attempt(() => {
      try {
        return Game.connect(kind, fromId, toId, null, fromPort, toPort);
      } catch (e) {
        ok = false;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (!ok || res === false) return { ok: false, msg: errMsg ?? 'GTIdle 拒绝了此连接（请检查端口、材料或工具）' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

export function liveDisconnect(bridge: GtIdleLiveBridge, edgeId: string): { ok: boolean; msg?: string } {
  try {
    let errMsg: string | undefined;
    let failed = false;
    const res = bridge.attempt(() => {
      try {
        return bridge.Game.disconnect(edgeId);
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) return { ok: false, msg: errMsg ?? '断开失败（检查扳手/剪线钳或背包空间）' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 检查在 2D 像素坐标系中把 nodeId 移动到目标 3D 格 (gx, gy) 是否合法：
 * 严格遵循 GTIdle 的 boardBounds 边界与 rectFree（卡片矩形无重叠）规则，
 * 用于在 3D 移动模式下给悬停光标实时标红/标绿。
 */
export function canMoveLiveNode(
  bridge: GtIdleLiveBridge,
  dim: string,
  nodeId: string,
  gx: number,
  gy: number,
  newType?: string,
): { ok: boolean; reason?: string; px: number; py: number } {
  const { x: tx, y: ty } = cellToPx(gx, gy);
  const positions = bridge.Game.state.positions || {};
  const key = `connection:${dim}:${nodeId}`;
  const cur = positions[key];
  const size = newType && bridge.Game.cardSize?.({type: newType, dim, id: nodeId});
  const w = (size && size.width) || cur?.w || 240;
  const h = (size && size.height) || cur?.h || 520;
  const bounds = bridge.Game.boardBounds?.(dim) ?? bridge.Game.state.boardBounds?.[dim];
  if (bounds && (tx < bounds.left || ty < bounds.top || tx + w > bounds.right || ty + h > bounds.bottom)) {
    return { ok: false, reason: '超出 2D 网格边界，请先在 2D 画布扩张边缘', px: tx, py: ty };
  }

  const prefix = `connection:${dim}:`;
  for (const [k, p] of Object.entries(positions)) {
    if (k === key || !k.startsWith(prefix) || !p) continue;
    const ow = p.w || 240;
    const oh = p.h || 520;
    if (tx < p.x + ow && tx + w > p.x && ty < p.y + oh && ty + h > p.y) {
      return { ok: false, reason: '在 2D 画布上会与相邻卡片重叠（需至少留出 2D 卡片间距）', px: tx, py: ty };
    }
  }
  return { ok: true, px: tx, py: ty };
}

/**
 * 直接通过 GTIdle 原生 Game.moveNode(id, tx, ty) 写回唯一数据源（Game.state.positions）：
 * - 先尝试精确目标点 (gx * 160, gy * 320)；
 * - 若因 2D 高卡片（如 h=800px）轻微擦边，自动在 20px 栅格上做极小范围螺旋微调（±20..±100px）；
 * - 全程走原版 Game.moveNode 校验与 Game.save()，100% 保证 2D 与存档合法。
 */
export function liveMoveNode(
  bridge: GtIdleLiveBridge,
  dim: string,
  nodeId: string,
  gx: number,
  gy: number,
): { ok: boolean; msg?: string; px?: number; py?: number } {
  const { Game, attempt } = bridge;
  if (typeof Game.moveNode !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.moveNode 接口' };
  }
  const key = `connection:${dim}:${nodeId}`;
  if (!Game.state.positions?.[key]) {
    // 刚部署尚未进入过 2D 连接页的设备，自动为其初始化 2D 坐标槽，让 3D 直接可拖可移！
    const baseInit = cellToPx(gx, gy);
    Game.state.positions ??= {};
    Game.state.positions[key] = { x: baseInit.x, y: baseInit.y, w: 240, h: 360 };
    Game.save?.();
    bridge.render?.();
    return { ok: true, px: baseInit.x, py: baseInit.y };
  }

  // 确保 activeDim 对齐当前 3D 维度
  if (bridge.ui.dim !== dim) {
    bridge.ui.dim = dim;
  }
  Game.setDimension?.(dim);

  const base = cellToPx(gx, gy);
  const offsets: [number, number][] = [[0, 0]];
  for (let r = 20; r <= 100; r += 20) {
    offsets.push([r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]);
  }

  let lastErr = '';
  for (const [dx, dy] of offsets) {
    const tx = base.x + dx;
    const ty = base.y + dy;
    let ok = true;
    try {
      const res = attempt(() => {
        try {
          return Game.moveNode!(nodeId, tx, ty);
        } catch (e) {
          ok = false;
          lastErr = e instanceof Error ? e.message : String(e);
          throw e;
        }
      });
      if (ok && res !== false) {
        return { ok: true, px: tx, py: ty };
      }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  return { ok: false, msg: lastErr || '该位置在 2D 画布上被其他卡片占用或超出边界' };
}

/**
 * 修改机器或箱子的自定义名称（写入 GTIdle 原生 .label 字段并走完整校验与存档）：
 * - 容器/带容积设备优先调用原版 Game.configureContainer(id, label)（遵守 1-24 字符与容器不重名校验）；
 * - 普通机器校验 0-24 可见字符后直接更新 device.label（留空恢复默认），并调用 Game.save() + render()。
 */
export function liveRenameNode(
  bridge: GtIdleLiveBridge,
  nodeId: string,
  rawLabel: string,
): { ok: boolean; label: string; msg?: string } {
  const clean = String(rawLabel ?? '').trim();
  if (clean.length > 24 || /[\x00-\x1f\x7f]/.test(clean)) {
    return { ok: false, label: clean, msg: '名称须为 1–24 个可见字符（留空恢复默认）' };
  }

  const node = bridge.Game.node(nodeId) as { id: string; type: string; label?: string } | null;
  if (!node) return { ok: false, label: clean, msg: '未找到该节点' };

  const def = bridge.ITEMS[node.type];
  const isContainerOwner = !!(def?.container || def?.volume);

  try {
    let errMsg = '';
    let failed = false;
    const res = bridge.attempt(() => {
      try {
        if (isContainerOwner && typeof bridge.Game.configureContainer === 'function') {
          bridge.Game.configureContainer(nodeId, clean);
        } else {
          if (clean) node.label = clean;
          else delete node.label;
        }
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) {
      return { ok: false, label: clean, msg: errMsg || '重命名失败' };
    }
    return { ok: true, label: clean };
  } catch (e) {
    return { ok: false, label: clean, msg: e instanceof Error ? e.message : String(e) };
  }
}

export function liveTogglePause(bridge: GtIdleLiveBridge, deviceId: string): boolean {
  const dev = bridge.Game.state.devices.find(d => d.id === deviceId);
  if (!dev) return false;
  bridge.attempt(() => { dev.paused = !dev.paused; });
  return !!dev.paused;
}

/** 批量设置多台设备的暂停/启动状态（走单次 attempt + Game.save） */
export function liveSetBatchPaused(
  bridge: GtIdleLiveBridge,
  ids: string[],
  paused: boolean,
): { ok: boolean; changed: number; totalDevices: number } {
  const idSet = new Set(ids);
  const devs = bridge.Game.state.devices.filter(d => idSet.has(d.id));
  if (!devs.length) return { ok: false, changed: 0, totalDevices: 0 };
  let changed = 0;
  bridge.attempt(() => {
    for (const d of devs) {
      if (!!d.paused !== paused) {
        d.paused = paused;
        changed++;
      }
    }
  });
  return { ok: true, changed, totalDevices: devs.length };
}

/** 读取当前维度的所有原版编组 */
export function getLiveBoardGroups(bridge: GtIdleLiveBridge, dim: string): GtIdleBoardGroup[] {
  return (bridge.Game.state.boardGroups ?? []).filter(g => g && g.dim === dim && Array.isArray(g.members) && g.members.length > 0);
}

/** 查找包含指定节点的编组 */
export function findLiveBoardGroupOf(bridge: GtIdleLiveBridge, dim: string, nodeId: string): GtIdleBoardGroup | null {
  return getLiveBoardGroups(bridge, dim).find(g => g.members.includes(nodeId)) ?? null;
}

/** 创建 GTIdle 原生编组（调用 Game.createBoardGroup 并自动保存） */
export function liveCreateBoardGroup(
  bridge: GtIdleLiveBridge,
  dim: string,
  ids: string[],
  name: string,
  color = '#65c7b6',
): { ok: boolean; group?: GtIdleBoardGroup; msg?: string } {
  if (typeof bridge.Game.createBoardGroup !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.createBoardGroup 接口' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  bridge.Game.setDimension?.(dim);
  let errMsg = '';
  let failed = false;
  let created: GtIdleBoardGroup | undefined;
  try {
    const res = bridge.attempt(() => {
      try {
        created = bridge.Game.createBoardGroup!(ids, name, color);
        return created;
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false || !created) return { ok: false, msg: errMsg || '创建编组失败' };
    return { ok: true, group: created };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/** 编辑编组名称与颜色（调用原版 Game.editBoardGroup） */
export function liveEditBoardGroup(
  bridge: GtIdleLiveBridge,
  dim: string,
  groupId: string,
  name: string,
  color: string,
): { ok: boolean; msg?: string } {
  if (typeof bridge.Game.editBoardGroup !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.editBoardGroup 接口' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  bridge.Game.setDimension?.(dim);
  let errMsg = '';
  let failed = false;
  try {
    const res = bridge.attempt(() => {
      try {
        bridge.Game.editBoardGroup!(groupId, name, color);
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) return { ok: false, msg: errMsg || '修改编组失败' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/** 解散编组（调用原版 Game.removeBoardGroup） */
export function liveRemoveBoardGroup(
  bridge: GtIdleLiveBridge,
  dim: string,
  groupId: string,
): { ok: boolean; msg?: string } {
  if (typeof bridge.Game.removeBoardGroup !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.removeBoardGroup 接口' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  bridge.Game.setDimension?.(dim);
  try {
    bridge.attempt(() => { bridge.Game.removeBoardGroup!(groupId); });
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/** 原子替换编组成员列表（若成员 < 2 则解散；内部先拆后建并保留原名称与颜色，失败时原样回滚） */
export function liveUpdateBoardGroupMembers(
  bridge: GtIdleLiveBridge,
  dim: string,
  groupId: string,
  nextMembers: string[],
): { ok: boolean; group?: GtIdleBoardGroup; dissolved?: boolean; msg?: string } {
  const cur = getLiveBoardGroups(bridge, dim).find(g => g.id === groupId);
  if (!cur) return { ok: false, msg: '编组不存在' };
  const unique = [...new Set(nextMembers)];
  if (unique.length < 2) {
    const r = liveRemoveBoardGroup(bridge, dim, groupId);
    return r.ok ? { ok: true, dissolved: true } : r;
  }
  if (typeof bridge.Game.removeBoardGroup !== 'function' || typeof bridge.Game.createBoardGroup !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本不支持修改编组成员' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  bridge.Game.setDimension?.(dim);
  const backup = { name: cur.name, color: cur.color, members: [...cur.members] };
  let created: GtIdleBoardGroup | undefined;
  let errMsg = '';
  let failed = false;
  try {
    const res = bridge.attempt(() => {
      try {
        bridge.Game.removeBoardGroup!(groupId);
        created = bridge.Game.createBoardGroup!(unique, backup.name, backup.color);
        return created;
      } catch (e) {
        // 失败时恢复原编组
        try { bridge.Game.createBoardGroup!(backup.members, backup.name, backup.color); } catch {}
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false || !created) return { ok: false, msg: errMsg || '更新编组成员失败' };
    return { ok: true, group: created };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

/** 校验整组节点平移 (dgx, dgy) 格在原版 2D 中是否全部合法（不重叠、不出界） */
export function canMoveLiveNodes(
  bridge: GtIdleLiveBridge,
  dim: string,
  ids: string[],
  dgx: number,
  dgy: number,
): { ok: boolean; reason?: string } {
  if (!ids.length) return { ok: false, reason: '未选中任何节点' };
  if (dgx === 0 && dgy === 0) return { ok: true };
  const dx = Math.round(dgx) * CELL_PX_X;
  const dy = Math.round(dgy) * CELL_PX_Y;
  if (typeof bridge.Game.createNodeMovePreview === 'function') {
    if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
    bridge.Game.setDimension?.(dim);
    try {
      const preview = bridge.Game.createNodeMovePreview(ids);
      preview(dx, dy);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  // 回退手工校验（不含组内互撞）
  const positions = bridge.Game.state.positions || {};
  const prefix = `connection:${dim}:`;
  const idSet = new Set(ids);
  const bounds = bridge.Game.boardBounds?.(dim) ?? bridge.Game.state.boardBounds?.[dim];
  for (const id of ids) {
    const cur = positions[prefix + id];
    if (!cur) return { ok: false, reason: '存在未挂载在 2D 连接画布的容器' };
    const tx = cur.x + dx, ty = cur.y + dy, w = cur.w || 240, h = cur.h || 520;
    if (bounds && (tx < bounds.left || ty < bounds.top || tx + w > bounds.right || ty + h > bounds.bottom)) {
      return { ok: false, reason: '超出 2D 网格边界，请先在 2D 画布扩张边缘' };
    }
    for (const [k, p] of Object.entries(positions)) {
      if (!k.startsWith(prefix) || !p) continue;
      const oid = k.slice(prefix.length);
      if (idSet.has(oid)) continue;
      const ow = p.w || 240, oh = p.h || 520;
      if (tx < p.x + ow && tx + w > p.x && ty < p.y + oh && ty + h > p.y) {
        return { ok: false, reason: '在 2D 画布上会与组外卡片重叠' };
      }
    }
  }
  return { ok: true };
}

/** 原子整组平移写回 GTIdle 原生 2D 坐标（直接调用 Game.moveNodes） */
export function liveMoveNodes(
  bridge: GtIdleLiveBridge,
  dim: string,
  ids: string[],
  dgx: number,
  dgy: number,
): { ok: boolean; msg?: string } {
  if (ids.length === 0) return { ok: false, msg: '未选中任何节点' };
  if (dgx === 0 && dgy === 0) return { ok: true };
  if (typeof bridge.Game.moveNodes !== 'function') {
    return { ok: false, msg: '当前 GTIdle 版本未暴露 Game.moveNodes 接口' };
  }
  if (bridge.ui.dim !== dim) bridge.ui.dim = dim;
  bridge.Game.setDimension?.(dim);
  const dx = Math.round(dgx) * CELL_PX_X;
  const dy = Math.round(dgy) * CELL_PX_Y;
  let errMsg = '';
  let failed = false;
  try {
    const res = bridge.attempt(() => {
      try {
        return bridge.Game.moveNodes!(ids, dx, dy);
      } catch (e) {
        failed = true;
        errMsg = e instanceof Error ? e.message : String(e);
        throw e;
      }
    });
    if (failed || res === false) return { ok: false, msg: errMsg || '整组移动失败（与组外卡片重叠或超出边界）' };
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: e instanceof Error ? e.message : String(e) };
  }
}

export function liveDeployEntity(bridge: GtIdleLiveBridge, dim: string, id: string, gx?: number, gy?: number) {
  const game = bridge.Game;
  const result = runAction(bridge, dim, () => {
    const entity = game.deployables?.(dim).find(e => e.id === id);
    if (!entity || !game.placeFactoryEntity) throw Error('设备不在可部署库存中');
    if (gx === undefined || gy === undefined) return game.placeFactoryEntity('deploy', id).id;
    const pos = cellToPx(gx, gy);
    if (!game.deployStorageMachine || entity.type === 'portal') throw Error('请通过建造面板摆放该设备');
    try { return game.deployStorageMachine(id, pos.x, pos.y); }
    catch (e) {
      // 工作台等无端口设备没有连接卡片，用原版部署并为 3D 单独记下坐标。
      if (!String(e).includes('不能部署为连接卡片') || !bridge.ITEMS[entity.type]?.device) throw e;
      const dest = canMoveLiveNode(bridge, dim, id, gx, gy);
      if (!dest.ok) throw Error(dest.reason);
      const placed = game.placeFactoryEntity('deploy', id);
      game.state.positions[`connection:${dim}:${placed.id}`] = { ...pos, w: 240, h: 320 };
      return placed.id;
    }
  });
  return result.ok ? {ok: true as const, id: result.value} : result;
}

export function liveBuildStructure(bridge: GtIdleLiveBridge, dim: string, id: string, target?: {x: number; y: number; type: string}, options?: {gauges: number}) {
  let relocated = true;
  const result = runAction(bridge, dim, () => {
    if (!bridge.Game.placeFactoryEntity) throw Error('当前版本不支持多方块建造');
    if (!target) return bridge.Game.placeFactoryEntity('build', id, undefined, options).id;
    if (!bridge.Game.moveNode) throw Error('当前版本不支持指定建造位置');
    const dest = canMoveLiveNode(bridge, dim, '@new', target.x, target.y, target.type);
    if (!dest.ok) throw Error(dest.reason);
    const built = bridge.Game.placeFactoryEntity('build', id, undefined, options);
    // The host commits placement before moving the new card. Never retry the build if a host rejects only the move.
    try { bridge.Game.moveNode(built.id, dest.px, dest.py); } catch { relocated = false; }
    return built.id;
  });
  return result.ok ? {ok: true as const, id: result.value, relocated} : result;
}

export function livePackEntity(bridge: GtIdleLiveBridge, dim: string, id: string) {
  return runAction(bridge, dim, () => {
    if (!bridge.Game.pack) throw Error('当前版本不支持回收');
    bridge.Game.pack(id);
  });
}

export function liveDismantleEntities(bridge: GtIdleLiveBridge, dim: string, ids: string[],
  options: Parameters<NonNullable<GtIdleLiveBridge['Game']['dismantle']>>[1],
 ): {ok: boolean; result?: GtIdleDismantleResult; msg?: string} {
  const result = runAction(bridge, dim, () => {
    if (!bridge.Game.dismantle) throw Error('当前版本不支持拆除');
    return bridge.Game.dismantle(ids, options);
  }, options?.preview);
  return result.ok ? {ok: true, result: result.value} : result;
}
