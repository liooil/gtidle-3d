import type { GtIdleLiveBridge } from './bridge';

export interface MachineOrder {
  recipe: string;
  mode: 'finite' | 'cycle' | 'infinite';
  batch: number;
  remaining: number;
  done: number;
  automatic?: boolean;
  runNext?: boolean;
  output?: string;
}

export interface OrderDevice extends Record<string, unknown> {
  id: string;
  type: string;
  dim: string;
  config?: unknown;
  order?: MachineOrder | null;
  queue?: MachineOrder[];
  pendingOrder?: MachineOrder;
  groupOrder?: { group: string };
  active?: { recipe?: string; total?: number; remaining?: number; euRate?: number } | null;
  output?: string;
  paused?: boolean;
  casting?: { job?: unknown };
}

interface ManufacturingJob {
  machines: string[];
  recipe: string;
  n: number;
  completed?: number;
  machineOutput?: boolean;
  blocked?: string;
  stopAt?: number;
}

export function orderContext(d: OrderDevice, bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>) {
  const { Game, ITEMS } = bridge;
  const item = ITEMS[d.type];
  const state = Game.state as {
    jobs?: ManufacturingJob[];
    groups?: { id: string; name: string; members: string[] }[];
  };
  const job = state.jobs?.find(j => j.machines?.includes(d.id));
  if (job) return { kind: 'prepaid', job } as const;
  const group = state.groups?.find(g => g.members.includes(d.id));
  if (group || d.groupOrder) return { kind: 'group', name: group?.name ?? d.groupOrder?.group } as const;
  if (Game.isSmeltery?.(d) || item?.machineType === 'smeltery') return { kind: 'smeltery' } as const;
  if (d.casting?.job || Game.minerSpec?.(d.type) || Game.isTrash?.(d) || Game.isForestryFarm?.(d)
    || item?.forestryHive || item?.manual || item?.manualOnly || d.type === 'bench') {
    return { kind: 'special' } as const;
  }
  const recipes = Game.machineRecipes?.(d.type);
  if (item?.boiler || Game.automaticOnlyMachine?.(d.type)) {
    return { kind: 'auto', canView: !item?.boiler && !!recipes?.length } as const;
  }
  const limit = Game.orderSlots?.();
  if (!limit || !Number.isInteger(limit) || limit < 1 || !recipes?.length) {
    return { kind: 'special' } as const;
  }
  return { kind: 'manual', limit } as const;
}

export function orderSummary(order: MachineOrder): string {
  const mode = order.automatic ? '自动匹配' : { finite: '定量', cycle: '循环', infinite: '无限' }[order.mode];
  const left = order.mode === 'infinite' ? '持续执行' : `剩 ${order.remaining}/${order.batch} 次`;
  return `${mode} · ${left} · 已完成 ${order.done}`;
}

export function orderSlots(d: OrderDevice, limit: number) {
  const slots = Array.from({ length: limit }, (_, position) => {
    const index = position - 1;
    const order = position === 0 ? d.order : d.queue?.[index];
    const status = !order ? '空槽' : position === 0
      ? d.paused ? '已暂停' : d.active ? '执行中' : '当前'
      : order.runNext ? '下一批优先' : `排队 ${position}`;
    return { position, index, order, status };
  });
  const count = Number(!!d.order) + (d.queue?.length ?? 0);
  return { slots, count, full: count >= limit, pending: d.pendingOrder?.recipe };
}

// 单机订单没有 ID。保留原对象可区分两份参数完全相同的订单，另存快照防止原地变更。
// 当前单的完成次数、剩余数会自然变化，不影响操作身份。
export function orderTarget(d: OrderDevice, position: number) {
  const order = position === 0 ? d.order : d.queue?.[position - 1];
  if (!order) return null;
  const output = position === 0 ? d.output : order.output;
  const stamp = JSON.stringify([order.recipe, order.mode, order.batch, order.automatic, order.runNext, output,
    position === 0 ? d.pendingOrder?.recipe : order.remaining]);
  return { position, index: position - 1, order, output, stamp };
}

export type OrderTarget = NonNullable<ReturnType<typeof orderTarget>>;

export function matchesOrder(d: OrderDevice, target: OrderTarget): boolean {
  const live = orderTarget(d, target.position);
  return live?.order === target.order && live.stamp === target.stamp;
}

export function orderHint(d: OrderDevice, order: MachineOrder, current: boolean): string {
  if (!current) {
    if (order.runNext) return '已设为下一批优先';
    return d.active ? '优先后将在当前批次完成后切换，保留未完成的原订单。' : '尚未投料，设为优先后立即切换。';
  }
  return order.mode === 'cycle' ? '每轮完成后回到队尾。' : '';
}
