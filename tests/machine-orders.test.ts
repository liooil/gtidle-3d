import { describe, expect, it } from 'vitest';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';
import {
  matchesOrder, orderContext, orderHint, orderSlots, orderSummary, orderTarget,
  type MachineOrder, type OrderDevice,
} from '../src/userscript/machine-orders';

const order = (recipe: string, extra?: Partial<MachineOrder>): MachineOrder =>
  ({ recipe, mode: 'finite', batch: 12, remaining: 9, done: 3, ...extra });
const device = (): OrderDevice => ({
  id: 'd1', dim: 'overworld', type: 'oven', order: order('a'), active: { recipe: 'a', total: 4 },
  queue: [order('b', { runNext: true }), order('c')], output: 'inventory',
});

describe('单机订单槽与操作身份', () => {
  it('当前、优先、排队和空槽保持原版顺序，排队索引从零开始', () => {
    const d = device();
    const view = orderSlots(d, 4);
    expect(view).toMatchObject({ count: 3, full: false });
    expect(view.slots.map(s => [s.index, s.status])).toEqual([
      [-1, '执行中'], [0, '下一批优先'], [1, '排队 2'], [2, '空槽'],
    ]);
    expect(orderTarget(d, 1)).toMatchObject({ index: 0, order: d.queue![0] });
    expect(orderTarget(d, 3)).toBeNull();
    expect(orderSlots(d, 3).full).toBe(true);
    d.queue!.push(order('d'));
    expect(orderSlots(d, 4).full).toBe(true);
    expect(orderSlots(d, 5).slots).toHaveLength(5);
  });

  it('空机不显示历史配方，待切换配方不占槽也不覆盖当前单', () => {
    const d = device();
    d.pendingOrder = order('after');
    d.paused = true;
    const view = orderSlots(d, 4);
    expect(view.pending).toBe('after');
    expect(view.slots[0]).toMatchObject({ status: '已暂停', order: { recipe: 'a' } });
    expect(view.count).toBe(3);
    expect(orderSlots({ ...d, order: null, queue: [] }, 4).count).toBe(0);
  });

  it('模式、剩余与已完成按游戏字段实时显示', () => {
    expect(orderSummary(order('a'))).toBe('定量 · 剩 9/12 次 · 已完成 3');
    expect(orderSummary(order('a', { mode: 'cycle' }))).toContain('循环');
    expect(orderSummary(order('a', { mode: 'infinite' }))).toContain('无限 · 持续执行');
    expect(orderSummary(order('a', { automatic: true }))).toContain('自动匹配');
  });

  it('优先时区分已投料、未投料和已优先，循环明确回到队尾', () => {
    const d = device();
    expect(orderHint(d, d.queue![0], false)).toContain('已设');
    expect(orderHint(d, d.queue![1], false)).toContain('当前批次完成后');
    d.active = null;
    expect(orderHint(d, d.queue![1], false)).toContain('立即切换');
    expect(orderHint(d, order('a', { mode: 'cycle' }), true)).toContain('队尾');
  });

  it('相同配方与数量的两个订单自动推进后，拒绝操作原槽号', () => {
    const d = device();
    d.queue = [order('a'), order('a')];
    const first = orderTarget(d, 0)!;
    const second = orderTarget(d, 1)!;
    d.order = d.queue.shift();
    expect(matchesOrder(d, first)).toBe(false);
    expect(matchesOrder(d, second)).toBe(false);
    expect(orderSlots(d, 4).count).toBe(2);
  });

  it('忽略正常计数变化，校验改送目的地与待切换配方', () => {
    const d = device();
    const target = orderTarget(d, 0)!;
    d.order!.done++;
    d.order!.remaining--;
    expect(matchesOrder(d, target)).toBe(true);
    d.output = 'chest';
    expect(matchesOrder(d, target)).toBe(false);
    d.output = 'inventory';
    d.pendingOrder = order('b');
    expect(matchesOrder(d, target)).toBe(false);
  });

  it.each([{ recipe: 'new' }, { batch: 99 }, { remaining: 1 }, { runNext: true }, { mode: 'cycle' }])(
    '同一对象字段变化 %j 时拒绝旧操作', change => {
      const d = device();
      const target = orderTarget(d, 2)!;
      Object.assign(d.queue![1], change);
      expect(matchesOrder(d, target)).toBe(false);
    });
});

describe('设备订单类型', () => {
  function bridge() {
    const Game = {
      state: { devices: [], containers: [], edges: [], boardGroups: [{ members: ['d1'] }] },
      machineRecipes: () => [{ id: 'r', out: 'iron', n: 1 }], orderSlots: () => 4,
    } as unknown as GtIdleLiveBridge['Game'];
    return { Game, ITEMS: { oven: { device: true } } } satisfies Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>;
  }

  it('忽略画布分组，仅生产组接管订单', () => {
    const b = bridge();
    expect(orderContext(device(), b)).toEqual({ kind: 'manual', limit: 4 });
    b.Game.state.groups = [{ members: ['d1'], name: '炼钢' }];
    expect(orderContext(device(), b)).toEqual({ kind: 'group', name: '炼钢' });
    expect(orderContext({ ...device(), id: 'd2', groupOrder: { group: 'g2' } }, b).kind).toBe('group');
  });

  it('预付费任务显示进度、去向与阻塞，不暴露单机动作', () => {
    const b = bridge();
    const job = { machines: ['d1'], recipe: 'r', n: 8, completed: 2, machineOutput: true, blocked: '已满' };
    b.Game.state.jobs = [job];
    expect(orderContext(device(), b)).toEqual({ kind: 'prepaid', job });
  });

  it('可手动排单的自动机、纯自动设备和锅炉分别处理', () => {
    const b = bridge();
    b.Game.automaticMachine = () => true;
    expect(orderContext(device(), b).kind).toBe('manual');
    b.Game.automaticOnlyMachine = () => true;
    expect(orderContext(device(), b)).toEqual({ kind: 'auto', canView: true });
    Object.assign(b.ITEMS.oven, { boiler: true });
    expect(orderContext(device(), b)).toEqual({ kind: 'auto', canView: false });
  });

  it('专用设备和无可选配方的设备不显示队列', () => {
    const b = bridge();
    b.Game.isSmeltery = () => true;
    expect(orderContext(device(), b).kind).toBe('smeltery');
    b.Game.isSmeltery = () => false;
    b.Game.minerSpec = () => ({});
    expect(orderContext(device(), b).kind).toBe('special');
    b.Game.minerSpec = () => null;
    b.Game.machineRecipes = () => [];
    expect(orderContext(device(), b).kind).toBe('special');
  });
});
