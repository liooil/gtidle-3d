import type { CommandApi, CommandGame, Counts, Define, Entity, Quantity, Result } from './types';

export function factoryHelp(define: Define) {
  define('refill 设备 物品ID 数量', '从背包及当前维度箱子按顺序补足机器输入，数量为补足后的目标');
  define('smelt 配方ID [批数]', '提交熔炉任务，关窗后实时生产，用 jobs 查看、unload 取出');
  define('stash 箱子 [物品ID]', '将背包中的普通材料转存到箱子，无参数时转存所有普通材料');
  define('take 设备 物品ID [数量] [out|in]', '从机器物品格取到背包');
  define('unload 设备', '将所有固体成品和副产品从输出格取回');
  define('put 设备 物品ID [数量] [库存ID]', '从背包或箱子投料（部分堆叠需要一个空格）');
  define('process 设备 配方ID [批数]', '空闲机器下单并补齐固体。关窗后实时生产，需自行供电和供液，用 unload 取出');
  define('storage [库存ID]', '列出库存、随身桶和工具实例，指定 inventory 或箱子 ID 查看格子');
  define('transfer 物品ID 数量 源 目标 [实例ID]', '背包 inventory 和箱子间转移');
  define('discard 物品ID 数量 [实例ID]', '丢弃指定物资或工具耐久，不可撤回');
  define('bucket 桶类型ID', '选择采集流体用的桶，例如 bucket clayBucket');
  define('pour 桶实例ID 设备 [流体ID] [槽号]', '与机器或储罐交换流体，槽号从 0 起');
  define('cell 单元物品ID 设备 [流体ID] [槽号]', '用随身的流体单元交换流体，空单元用 emptyCell');
  define('slots 设备 [接口组] [数量]', '查询/设置接口数量，如 slots d7 wire:eu:in 2');
  define('rule 设备 接口 [白名单|黑名单|off|物品ID] [ID列表]', '使用螺丝刀修改接口过滤，列表用逗号隔开。不带规则只查询');
  define('gate 传送门 item|pipe|wire|remove in|out|接口ID [流体ID]', '增删下界门成对接口');
  define('expand left|right|top|bottom [次数]', '消耗泥土推进工厂边界扩张');
  define('transform 设备 输入电压 输出电压', '设置变压器');
  define('battery 设备 电池ID [数量|off]', '安装电池，off 取下一个');
  define('fuse 设备 保险丝ID|off', '装入或取出保险丝');
  define('bookmark 配方ID [off]', '收藏自动合成子配方，off 删除收藏');
  define('parts 结构ID', '查看多方块材料和库存');
  define('pack 设备', '回收已清空的设备');
  define('dismantle 设备 [confirm]', '预览拆除与返还。confirm 允许损失余电和余热，拒绝丢弃物资、未完工订单或溢出返还物');
  define('cancel 设备或任务ID', '取消机器订单或停止未完成的加工批次');
  define('room 设备 洁净室ID|off', '设置所用的洁净室');
  define('channel 设备 item|fluid 物品ID|off', '设置节点物品或流体');
  define('power 设备', '电气参数、能量、洁净度和机器缓存');
  define('repair 工具实例ID [once|full]', '在工具装配台修复匠魂工具');
  define('casting 冶炼炉 [操作] [参数] [参数]', '不带操作查看炉况。install faucet 或 install castingTable|castingBasin 浇注口号，lava [桶ID]，put heat|cast|item 格号=物品ID，take heat|cast|item 格号，pour 浇注口号 [auto]，bottom 金属。加热格从 0 起，模具和铸件格用浇注口号。');
}

function sourceCell(g: CommandGame, storage: string, item: string) {
  const index = g.storageCells(storage).findIndex(c => c?.item === item);
  if (index < 0) throw Error(storage + ' 没有 ' + item);
  return index;
}

function insert(g: CommandGame, d: Entity, item: string, n: number, storage: string) {
  while (n > 0) {
    let index = sourceCell(g, storage, item);
    const source = g.storageCells(storage)[index];
    if (!source || !(source.n > 0)) throw Error('库存格无效');
    const slots = g.machineItemCells(d, 'in');
    let target = slots.findIndex(c => c?.item === item && c.n < 64);
    if (target < 0) target = slots.indexOf(null);
    if (target < 0) throw Error('机器输入格已满');
    const count = Math.min(n, source.n, 64 - (slots[target]?.n || 0));
    if (count < source.n) index = g.splitStorageCell(storage, index, count);
    g.putStorageCellInMachine(storage, index, d.id, 'in', target);
    n -= count;
  }
}

function unload(g: CommandGame, d: Entity) {
  const outputs = { ...d.itemBuffer?.out };
  for (const [item, count] of Object.entries(outputs))
    for (let left = count; left > 0; left -= 64) g.takeMachineItem(d.id, 'out', item, Math.min(64, left));
  return outputs;
}

// Finite orders go through the same cells, buffers, power network and
// tick loop as a manual series of commands.
function processOrder(api: CommandApi, d: Entity, id: string, n: number) {
  const { game: g } = api;
  const recipe = g.machineRecipes(d.type).find(r => r.id === id);
  if (!recipe || g.automaticOnlyMachine(d.type)) throw Error('请用 recipes 查看可下单的配方');
  if (d.active || d.order && !d.order.automatic || d.queue?.length || g.state.groups.some(x => x.members.includes(d.id)))
    throw Error('请选择空闲且未编组的机器');
  if (Object.values(d.itemBuffer?.out || {}).some(v => v > 0)) throw Error('请先清空机器输出格');
  if (g.state.jobs.some(job => job.machines.includes(d.id))) throw Error('该机器仍有加工任务');
  api.gtos('order ' + d.id + ' ' + id + ' ' + n);
  const needs: Counts = { ...recipe.catalysts };
  for (const [item, count] of Object.entries(recipe.input ?? {})) needs[item] = (needs[item] || 0) + count * n;
  fillInputs(api, d, needs);
  return `已下单 ${d.id} · ${id} ×${n}，关闭 GTOS 后实时运行，完成后用 unload ${d.id} 取出`;
}

function fillInputs(api: CommandApi, d: Entity, needs: Counts) {
  const { game: g, items, ui: { dim } } = api;
  for (const [item, count] of Object.entries(needs)) {
    if (items[item].fluid) continue;
    let missing = count - (d.itemBuffer?.in[item] || 0);
    for (const source of ['inventory', ...g.storagePools(dim).map(box => box.id)]) {
      if (missing <= 0) break;
      // Device and container instances (e.g. chests for LV buses) have
      // inventory cells but are absent from storedCount's material map.
      const available = items[item].container || items[item].device
        ? g.storageCells(source, dim).reduce((sum, cell) => sum + (cell?.item === item ? cell.n : 0), 0)
        : g.storedCount(item, source, dim);
      const amount = Math.min(available, missing);
      if (amount > 0) insert(g, d, item, amount, source);
      missing -= amount;
    }
    if (missing > 0) throw Error('还缺 ' + item + ' ×' + missing);
  }
}

function smelt(api: CommandApi, id: string, batches: number) {
  const { game: g, recipes, ui: { dim } } = api;
  const r = recipes.find(r => r.id === id && r.machine === 'furnace' && r.fuelTicks);
  if (!r) throw Error('请选择普通熔炉配方');
  if (r.n * batches > 64) throw Error('成品超过单格容量，请分批烧制并取出');
  g.craft(id, batches, dim);
  const job = g.state.jobs.at(-1);
  if (!job || job.recipe !== id) throw Error('未能提交熔炉任务');
  return `已提交 ${job.id} · ${r.out} ×${r.n * batches}，关闭 GTOS 后实时烧制，完成后用 unload ${job.machines[0]} 取出`;
}

function casting(g: CommandGame, d: Entity, [op, arg, value]: string[], number: Quantity) {
  const info = () => JSON.stringify({ ...g.smelteryInfo(d.id), lava: d.buffer.lava, casting: d.casting });
  if (!op) return { text: info() };
  switch (op) {
    case 'install': g.installSmeltery(d.id, arg, value == null ? undefined : number(value)); break;
    case 'lava': {
      const bucket = arg || g.state.containers.find(c => c.storage === 'inventory' && c.content?.id === 'lava')?.id;
      g.fillSmelteryLava(d.id, bucket);
      break;
    }
    case 'put': {
      const [idx, item] = (value || '').split('=');
      if (!item) throw Error('例如 casting d5 put heat 0=copper');
      g.putSmelterySlot(d.id, arg, number(idx, 999, 0), 'inventory', sourceCell(g, 'inventory', item));
      break;
    }
    case 'take': g.takeSmelterySlot(d.id, arg, number(value, 999, 0)); break;
    case 'pour': g.runSmelteryFaucet(d.id, number(arg), value === 'auto'); break;
    case 'bottom': g.selectSmelteryMetal(d.id, arg); break;
    default: throw Error('未知操作，请输入 help casting');
  }
  return { text: info(), changed: true };
}

export function factory(api: CommandApi, cmd: string, args: string[], number: Quantity): Result {
  const { game: g, ui: { dim }, items, recipes } = api;
  const s = g.state;
  const [a, b, c, d, e] = args;
  const read = (text: string) => ({ text });
  const done = (text = '已执行 ' + cmd + ' ' + args.join(' ')) => ({ text, changed: true });
  function entity(ref: string) {
    const id = api.gtos('info "' + ref + '"').text.split(' ')[0];
    const found = g.node(id);
    if (!found) throw Error('找不到设备，请用 find 查看编号');
    return found;
  }
  function check(item: string) {
    if (!Object.hasOwn(items, item)) throw Error('未知物品 ' + item);
  }
  switch (cmd) {
    case 'refill':
      check(b);
      if (items[b].fluid) throw Error('流体请用管道或 pour');
      fillInputs(api, entity(a), { [b]: number(c, 999) });
      break;
    case 'process': return done(processOrder(api, entity(a), b, number(c ?? 1)));
    case 'smelt': return done(smelt(api, a, number(b ?? 1)));
    case 'storage': {
      if (a) {
        const cells = g.storageCells(a, dim);
        const lines = cells.flatMap((cell, i) => cell
          ? [`格 ${i} · ${cell.item} ${items[cell.item]?.name || ''} ×${cell.n}${cell.entity ? ' · ' + cell.entity : ''}`] : []);
        return read([`${a} 已用 ${lines.length}/${cells.length} 格`, ...lines].join('\n'));
      }
      const pack = g.storage('inventory', dim);
      return read(['inventory 背包 ' + pack.used + '/' + pack.slots,
        ...s.containers.filter(x => x.storage === 'inventory' || x.dim === dim)
          .map(x => x.id + ' ' + x.type + ' ' + (x.storage || '已部署') + ' ' + JSON.stringify(x.content || x.fluids)),
        ...g.tinkersTools().map(t => t.id + ' ' + t.type + ' ' + t.durability + '/' + t.maxDurability)].join('\n'));
    }
    case 'put': check(b); insert(g, entity(a), b, number(c ?? 1), d || 'inventory'); break;
    case 'take': check(b); g.takeMachineItem(entity(a).id, d || 'out', b, number(c ?? 1, 64)); break;
    case 'unload': return done('取出 ' + JSON.stringify(unload(g, entity(a))));
    case 'stash': {
      const box = entity(a);
      if (b) check(b);
      for (const [id, n] of Object.entries(s.inventory)) {
        if (n > 0 && (!b || b === id)) g.transfer(id, n, 'inventory', box.id, dim);
      }
      break;
    }
    case 'transfer': check(a); g.transfer(a, number(b, 1000000), c, d, dim, e); break;
    case 'discard': check(a); g.discard(a, number(b, 1000000), dim, c); break;
    case 'bucket':
      if (!g.isBucket(a) || !g.count(a)) throw Error('请指定已有的桶类型');
      // Same two UI preferences as the web gathering bar and recipe favorites.
      (s.settings.gatherTools ??= {}).bucket = a;
      break;
    case 'bookmark': {
      if (!recipes.some(r => r.id === a)) throw Error('配方不存在');
      if (b && b !== 'off') throw Error('用 bookmark 配方ID [off] 收藏或取消');
      const list = (s.bookmarks ??= { items: [], recipes: [] }).recipes;
      if (b === 'off') s.bookmarks.recipes = list.filter(id => id !== a);
      else if (!list.includes(a)) list.push(a);
      break;
    }
    case 'pour': case 'cell': {
      const target = entity(b);
      const slot = d == null ? null : number(d, 999, 0);
      const container = items[target.type].container || target.type === 'cauldron';
      if (cmd === 'cell') {
        const i = sourceCell(g, 'inventory', a);
        if (container) g.useFluidCellOnContainer('inventory', i, target.id, dim);
        else g.useFluidCellOnMachine('inventory', i, target.id, c, dim, slot);
      } else if (container) g.useBucketOnContainer(a, target.id, dim);
      else g.useBucketOnMachine(a, target.id, c, dim, slot);
      break;
    }
    case 'slots': {
      const x = entity(a);
      const limits = g.portLimits(x.id).filter(t => !b || t.key === b);
      if (!limits.length) throw Error('没有该接口组');
      if (!c) return read(limits.map(t => t.key + ' ' + t.count + '/' + t.max).join('\n'));
      const counts = { ...x.config?.counts, [b]: number(c, limits[0].max, 0) };
      g.configureNode(x.id, { ...x.config, counts });
      break;
    }
    case 'rule': {
      const x = entity(a);
      if (!g.ports(x.id).some(p => p.key === b && p.kind !== 'wire')) throw Error('请用 ports 查询物流接口');
      if (!c) return read(JSON.stringify(x.portFilters?.[b] ?? null));
      let filter = null;
      if (['白名单','黑名单'].includes(c)) {
        if (!d) throw Error('请给出逗号分隔的 ID 列表');
        filter = { mode: c === '白名单' ? 'whitelist' : 'blacklist', items: d.split(/[,，]/) };
        filter.items.forEach(check);
      } else if (c !== 'off') { check(c); filter = c; }
      return done(g.configureToolPort(x.id, b, 'filter', filter).message);
    }
    case 'gate':
      if (b === 'remove') g.editPortalPort(entity(a).id, null, c);
      else g.editPortalPort(entity(a).id, { kind: b, direction: c, fluid: d });
      break;
    case 'expand': {
      if (!['left', 'right', 'top', 'bottom'].includes(a)) throw Error('请选择工厂边界方向');
      const n = number(b ?? 1);
      for (let i = 0; i < n; i++) g.growBoard(dim, a);
      return done(JSON.stringify(g.boardBounds(dim)) + ' ' + JSON.stringify(g.boardGrowthInfo(dim, a)));
    }
    case 'transform': g.setTransformer(entity(a).id, number(b, 10000000), number(c, 10000000)); break;
    case 'battery':
      check(b);
      if (c === 'off') g.removeBattery(entity(a).id, b);
      else g.installBattery(entity(a).id, b, number(c ?? 1));
      break;
    case 'fuse':
      if (b === 'off') g.removeFuse(entity(a).id);
      else { check(b); g.installFuse(entity(a).id, b); }
      break;
    case 'parts': {
      if (!api.structures.some(r => r.id === a)) throw Error('请用 structures 查找结构 ID');
      return read(Object.entries(g.structureInputs(a, {})).map(([id, n]) =>
        id + ' ' + items[id].name + ' ' + g.count(id) + '/' + n).join('\n'));
    }
    case 'pack': g.pack(entity(a).id); break;
    case 'dismantle': {
      const ids = [entity(a).id];
      const preview = g.dismantle(ids, { preview: true });
      if (!b) return read(JSON.stringify(preview));
      if (b !== 'confirm') throw Error('请用 dismantle 设备 confirm 确认拆除');
      if (preview.overflow || preview.processing || Object.keys(preview.destroyed ?? {}).length ||
          Object.keys(preview.unfinished ?? {}).length)
        throw Error('请先清空设备、完成加工并确保背包空间足够');
      const result = g.dismantle(ids, { discardContents: true, contentsKey: preview.contentsKey });
      if (!result.completed) throw Error('拆除未完成');
      return done('已拆除，返还 ' + JSON.stringify(result.returned) +
        '，损失余电 ' + result.energy + ' EU、余热 ' + result.heat);
    }
    case 'cancel':
      if (s.jobs.some(job => job.id === a)) g.cancelJob(a);
      else g.cancel(entity(a).id);
      break;
    case 'room': case 'channel': {
      const x = entity(a);
      const config: NonNullable<Entity['config']> = { counts: {}, ...x.config };
      if (cmd === 'room') {
        if (b === 'off') delete config.cleanroom;
        else {
          const room = entity(b);
          if (!items[room.type].cleanroom) throw Error('请选择洁净室');
          config.cleanroom = room.id;
        }
      } else {
        if (b !== 'item' && b !== 'fluid') throw Error('请选择 item 或 fluid');
        if (c === 'off') delete config[b];
        else { check(c); config[b] = c; }
      }
      g.configureNode(x.id, config);
      break;
    }
    case 'power': {
      const x = entity(a);
      const info = [x.id + ' ' + items[x.type].name + ' · ' + (x.status ?? '待机')];
      if (items[x.type].wirelessTransmitter && g.wirelessInfo) {
        const link = g.wirelessInfo(x);
        info.push(link.target
          ? `送电目标 ${link.target.id} · ${link.distance} 格 · 损耗 ${link.loss} EU · 送达 ${link.delivered} EU/t`
          : '未指定受电设备，使用 config ' + x.id + ' target=设备');
        info.push('可选目标 ' + (g.wirelessTargets?.(x).map(d => d.id).join(' ') || '无'));
      }
      if (items[x.type].wirelessCharger && g.wirelessChargerInfo) {
        const w = g.wirelessChargerInfo(x);
        info.push(`充电 mode=${w.mode} · 距原点 ${Math.floor(w.distance)} 格 · 上轮 ${w.charged} EU · ${w.status}`);
      }
      info.push(JSON.stringify({ ...x, electric: g.electricDeviceInfo(x) }));
      return read(info.join('\n'));
    }
    case 'repair':
      if (b && !['once', 'full'].includes(b)) throw Error('修复模式请选择 once 或 full');
      g.repairTinker(a, b); break;
    case 'casting': return casting(g, entity(a), args.slice(1), number);
    default: throw Error('未知终端命令');
  }
  return done();
}
