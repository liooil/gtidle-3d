import type { GtIdleLiveBridge, GtIdleRecipe } from '../gtidle/bridge';
import { orderContext, orderSlots, type OrderDevice } from '../gtidle/machine-orders';
import { readDeviceFluids } from './checklist-engine';

export function inspectMachine(b: GtIdleLiveBridge, dim: string, id: string, r: GtIdleRecipe) {
  const g = b.Game;
  const dev = g.state.devices.find(d => d.id === id && d.dim === dim && d.deployed);
  if (!dev) return;
  const d = dev as OrderDevice;
  const context = orderContext(d,b);
  const list = [d.order,...(d.queue || [])].filter(x => !!x);
  const same = list.some(o => o.recipe === r.id);
  const status = dev.paused ? '已暂停' : dev.status || '状态未知';
  const recipe = g.machineRecipes?.(dev.type)?.find(row => row.id === r.id);
  const reason = typeof g.order !== 'function' || typeof g.save !== 'function' || !g.automaticOnlyMachine ? '请去原版下单' :
    dev.paused ? '已暂停，请先在设备恢复' :
    context.kind !== 'manual' || !recipe || d.pendingOrder || (!d.order && (d.active || list.length)) ?
      context.kind === 'group' ? '设备组，请去原版下单' : '特殊设备或正在换方，请去原版下单' :
    orderSlots(d,context.limit).full ? '订单槽已满' :
    list.some(o => o.automatic || o.mode !== 'finite') ? '自动或循环订单，请去原版处理' :
    /缺电|缺少电力|等待供电|电力不足|电量不足|供电不足|电压不足|能量不足/.test(status) ? '供电不足，请检查设备' : '';
  const number = g.containerNumber?.(dev) ?? id;
  const name = (dev.label?.trim() || b.ITEMS[dev.type]?.name || dev.type) + ' #' + number;
  const fluids = readDeviceFluids(b,dev).filter(f => (recipe?.input?.[f.fluidId] || r.catalogInput?.[f.fluidId] || 0) > 0)
    .map(f => '机内 ' + (b.ITEMS[f.fluidId]?.name || f.fluidId) + ' ' + Math.floor(f.n) + ' mB');
  const stamp = JSON.stringify([id,dev.type,dim,name,recipe,list.map(o=>[o.recipe,o.mode,o.batch,o.output]),d.output,d.config]);
  return { id, dev, list, name, reason, stamp, recipe, fluids,
    status:status + ' · 订单 ' + list.length + (same ? ' · 已有同配方' : '') };
}

export type MachineChoice = NonNullable<ReturnType<typeof inspectMachine>>;

// 单机订单没有稳定 ID。只接受宿主在本次同步调用中追加、且保存和重绘后能核对的对象。
export function submitOrder(b: GtIdleLiveBridge, dim: string, r: GtIdleRecipe, previous: MachineChoice, batches = 1) {
  const g = b.Game;
  if (!Number.isSafeInteger(batches) || batches < 1 || batches > 999) return '订单批数必须为 1–999';
  const next = inspectMachine(b,dim,previous.id,r);
  if (!next || next.dev !== previous.dev || !g.order || !g.save || next.reason || next.stamp !== previous.stamp ||
      next.list.some((o,i) => previous.list[i] !== o))
    return next?.reason || '设备或队列已变化，请重新选择';
  const { id, list } = next;
  let accepted = false;
  try {
    g.order(id,r.id,'finite',batches,'machine',false);
    accepted = true;
    const saved = g.save();
    b.render();
    const d = g.state.devices.find(x => x.id === id && x.deployed && x.dim === dim) as OrderDevice | undefined;
    const queued = list.length > 0;
    const added = queued ? d?.queue?.[list.length-1] : d?.order;
    if (saved !== true || !d || !added || added.recipe !== r.id || added.batch !== batches || added.mode !== 'finite' || added.remaining !== batches || added.done !== 0 ||
        added.automatic || (queued ? added.output : d.output) !== 'machine' || list.includes(added) ||
        (d.queue?.length ?? 0) !== list.length || list.some((o,i) => o !== (i ? d.queue?.[i-1] : d.order)))
      return '写入或保存未确认，请核对设备，勿重复提交';
    return { text:queued ? '已排队 · 前有 ' + list.length + ' 单 · 定量 ' + batches + ' 批' : '已接单 · 定量 ' + batches + ' 批', id };
  } catch (err) {
    return accepted ? '保存或刷新未确认，请核对设备' : (err instanceof Error ? err.message : '未确认，请核对设备');
  }
}
