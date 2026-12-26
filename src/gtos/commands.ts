import { factory, factoryHelp } from './factory';
import { fightWither } from './wither';
import { chargeClick, chargeSearch, fees, seconds } from './balance';
import { speedHint, speedUsage } from './speed';
import type { CommandApi, CommandGame, Counts, CraftPlan, Items, Pool, Requirement, Result } from './types';

const assembly = ['bench', 'assemble-pad', 'assemble-rocket', 'deploy-pad', 'deploy-rocket', 'fuel'];
const speedAliases = ['rate', '加速', '倍率', '速度', '时间之瓶'];
function commandName(word: string) {
  const name = word.toLowerCase();
  if (name === '帮助') return 'help';
  return speedAliases.includes(name) ? 'speed' : name;
}

// Match the page's quoting and slash conventions, including name="two words".
// Forward the original line unchanged for native commands (notably /build).
export function parseCommand(line: string) {
  if (/[\r\n\0]/.test(line)) throw Error('请每次输入一条命令');
  const source = line.trim().replace(/^\//, '');
  const tokens = source.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  if (!tokens.length || tokens.join('').replace(/\s/g, '') !== source.replace(/\s/g, ''))
    throw Error('请输入命令并检查引号，输入 help 查看帮助');
  const [word, ...args] = tokens.map(t => t.replace(/["']/g, ''));
  const cmd = commandName(word);
  if (['wait', 'clock', 'tick', 'run', '等待', '快进', '时钟'].includes(cmd))
    throw Error('网页版使用原版实时时钟，请关闭 GTOS 继续运行');
  return { cmd, args };
}

const help = new Map<string, string>();
function define(usage: string, desc: string) {
  help.set(usage.split(' ')[0], usage + '  ' + desc);
}

export function gtosPlusCommandNames(): string[] {
  return [...new Set(['help', ...help.keys()])].sort();
}
define('status', '当前模式、维度、游戏秒数、下一目标');
define('progress', '查看主线、非可选、全节点进度及下一目标。主线包含在非可选进度内');
define('goal [目标ID]', '查看下一目标或指定里程碑的条件，包括尚未完成的前置任务');
define('dim [维度ID]', '列出维度或切换到已解锁维度（本会话）');
define('inventory [关键词]', '可用物品、流体及工具耐久');
define('items 关键词', '查物品 ID 或中文名');
define('pools [池ID]', '本维度资源和可探索目标');
define('gather 池ID [工具ID|hand] [次数]', '每次点击按当前资源选采集预设，不可用时空手。gather forest 2 用预设点击两次，hand 指定空手');
define('explore 池ID [目标ID]', '探索一次，指定目标时最多探索 10000 次');
define('default 池ID', '返回默认资源');
define('probe 池ID 目标ID|off', '使用探矿器锁定目标，off 取消');
define('collect 池ID 物品ID 数量 [工具ID|hand]', '探索后逐次选采集预设，显式工具或 hand 全程优先。液体按 mB 计，仍需装备桶');
define('recipe 物品ID或配方ID [批数]', '查看对应配方、按批计算的原料和可用机器');
define('craft 配方ID [批数]', '手工或熔炉制造，耗时任务关窗运行，用 jobs 查看');
define('auto 配方ID [批数]', '按收藏配方自动合成');
define('plan 配方ID [批数]', '检查自动合成步骤和缺料');
define('jobs', '列出加工任务和机器订单');
factoryHelp(define);
define(speedUsage, speedHint + '也可用数字 1、2、5、10。关闭或不使用等同 off。每额外推进 1 游戏秒耗 1 瓶秒。别名 ' + speedAliases.join('、'));
define('fees', '查看自动操作费用、时间之瓶余额及开局额度');
define('space', '航天工作台、平台、火箭和发射需求');
define('wither [fight|claim|retry] [剑ID]', '查询凋灵。fight 剑ID 消耗召唤材料开始战斗或继续已有挑战，自动闪避与反击。胜利后 claim 领奖，失败后 retry 重新消耗材料召唤。');
for (const [i, desc] of ['制造并部署 NASA 工作台','制造 9 块所需的平台','组装一级火箭','部署平台','部署火箭','加注燃料'].entries())
  define(assembly[i], desc);
define('launch', '启动登月倒计时，关窗后按原版倍率飞行，可用 speed 10x 设置倍率');
define('quit', '关闭 GTOS，恢复实时模拟');

const read = (text: string): Result => ({ text: String(text) });
const write = (text: string): Result => ({ text: String(text), changed: true });
const rows = (lines: string[]) => lines.join('\n') || '没有匹配项';
const match = (a: string, b: string) => a.toLowerCase().includes(b.toLowerCase());
function number(str: string | number, max = 999, min = 1) {
  const n = Number(str);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw Error('请输入 ' + min + ' 到 ' + max + ' 的整数');
  return n;
}

function describePlan(plan: CraftPlan, items: Items) {
  return [
    plan.ready ? '可以自动合成' : '暂时无法自动合成',
    ...plan.errors,
    ...plan.missing.map(m => `缺少 ${m.id} ${items[m.id]?.name ?? ''} ×${m.n} ${m.unit}（${m.reason}）`),
    ...plan.pending.map(p => `需${p.reason} · ${p.recipe} ×${p.batches} 批`),
    ...plan.steps.map((step, i) => `${i + 1}. ${step.recipe} ×${step.n}`),
  ].join('\n');
}

function progress(g: CommandGame, view: 'status' | 'progress' | 'goal', id?: string) {
  const { nodes, next, completed, total } = g.progression();
  const main = nodes.filter(n => n.main);
  const count = (list: typeof nodes) => list.filter(n => n.done).length + '/' + list.length;
  const brief = '主线 ' + count(main) + ' · 非可选 ' + completed + '/' + total + ' · 全节点 ' + count(nodes) +
    (g.state.space?.moonLanded ? ' · 已登月' : '');
  const target = next ? '下一目标 ' + next.id + ' ' + next.title + ' · ' + next.desc : '非可选目标已全部完成';
  const label = (n: typeof nodes[number]) => (n.optional ? '可选' : n.main ? '主线' : '必需') + ' · ' + n.id + ' ' + n.title;
  if (view === 'status') return brief + '\n' + target;
  if (view === 'progress') return [brief, target, ...nodes.map(n => (n.done ? '✓ ' : '· ') + label(n))].join('\n');
  const node = id ? nodes.find(n => n.id === id) : next;
  if (!node) return brief + '\n' + (id ? '找不到里程碑，请用 progress 查节点 ID' : target);
  const pre = node.requires.map(k => nodes.find(n => n.id === k)).filter(n => n !== undefined).filter(n => !n.done);
  return [brief, label(node), node.desc,
    ...pre.map(n => '前置目标 ' + n.id + ' ' + n.title),
    ...node.goals.map(t => (t.done ? '✓ ' : '· ') + t.id + ' ' + t.label)].join('\n');
}

function flight(g: CommandGame) {
  const info = g.spaceAssemblyInfo();
  const state = g.spaceState();
  const need = (list: Requirement[]) => list.map(({ id, n, have }) => id + ' ' + have + '/' + n).join('，');
  return ['NASA 工作台 ' + (info.bench ? '已部署' : '未部署，请用 recipe nasaWorkbench 查看材料'),
    '平台 ' + (state.padInstalled ? '已部署' : info.padCount + '/9  ' + need(info.pad)),
    '火箭 ' + (state.rocketInstalled ? '已部署' : info.rocketCount + '/1  ' + need(info.rocket)),
    '燃料 ' + state.fuel + '/1000 mB  库存 ' + info.fuel + ' mB  高度 ' + state.height.toFixed(1),
    state.moonLanded ? '已在月面着陆，可用 dim moon 进入月球' :
      state.phase === 'idle' ? '发射需求 ' + (need(g.launchRequirements()) || '已满足') :
        '任务进行中，关闭 GTOS 后继续飞行'].join('\n');
}

// Mirror the game's resourceSlot, which differs from gatherRole (click cost).
function resourceSlot(items: Items, id: string) {
  if (items[id]?.mobHealth) return 'sword';
  if (items[id]?.fluid) return 'bucket';
  if (['log', 'resin'].includes(id)) return 'axe';
  if (['dirt', 'sand', 'gravel', 'clay', 'snowBlock', 'aluminiumGravelOre'].includes(id)) return 'shovel';
  if (['stick', 'string', 'sugarCane', 'slimeBall', 'wool', 'gunpowder', 'dyeSquidInk', 'blaze', 'blazePowder'].includes(id))
    return 'sword';
  return 'pick';
}

function gatherTool(g: CommandGame, items: Items, id: string, explicit?: string) {
  if (items[id]?.requiredTool) {
    // Game.gather would silently spend the forestry tool even for explicit hand.
    const required = g.forestryGatherTool?.(id);
    if (required && explicit !== undefined && explicit !== required)
      throw Error('该资源需要专用工具 ' + required);
    return explicit ?? (required && items[required]?.tool ? required : 'hand');
  }
  if (explicit !== undefined) return explicit;
  const mounted = g.state.settings.gatherTools?.[resourceSlot(items, id)];
  if (!mounted || mounted === 'hand') return 'hand';
  const item = items[mounted];
  // Buckets are containers. Game.gather handles the bucket slot separately.
  return item?.tool && g.count(mounted) >= (item.electric ? 10 : 1) ? mounted : 'hand';
}

function resources(g: CommandGame, items: Items, dim: string, cmd: string, a: string[]) {
  const [pid, arg, amount, tool] = a;
  const defs = g.pools(dim);
  const describe = (d: Pool) => {
    const at = g.state.pools[dim + ':' + d.id];
    return d.id + ' ' + d.name + '  ' + (at ? (at.item || '空') + ' ×' + at.n + '  进度 ' + at.work :
      '初始 ' + (d.defaultItem || '空')) + (pid ? '\n资源 ' + d.table.map(t => t[0]).join(' ') : '');
  };
  if (cmd === 'pools' && !pid) return read(rows(defs.map(describe)));
  const def = defs.find(p => p.id === pid);
  if (!def) throw Error('请用 pools 查看本维度资源池');
  if (cmd === 'pools') return read(describe(def));
  const pool = () => g.pool(dim, pid);
  const roll = (useDefault = false) => {
    chargeSearch(g, dim, pid);
    if (useDefault) g.defaultResource(dim, pid);
    else g.skip(dim, pid);
  };
  const seek = (target?: string) => {
    if (target && !def.table.some(([id]) => id === target)) throw Error('资源池中没有 ' + target);
    if (!target) return roll();
    if (target === def.defaultItem && !def.infinite) return roll(true);
    for (let i = 0; i < 10000; i++) {
      roll();
      if (pool().item === target) return;
    }
    throw Error('探索达到上限');
  };
  const before = g.state.stats.clicks;
  const hit = (explicit?: string) => {
    const resource = pool().item;
    const id = gatherTool(g, items, resource, explicit);
    if (id !== 'hand' && !items[id]?.tool) throw Error('工具 ID 无效');
    chargeClick(g, dim, items, resource);
    const charges = g.state.tools.probe || 0;
    g.gather(dim, pid, id);
    if ((g.state.tools.probe || 0) < charges) chargeSearch(g, dim);
  };
  if (cmd === 'default') roll(true);
  if (cmd === 'probe') {
    if (arg !== 'off') chargeSearch(g, dim);
    g.probe(dim, pid, arg === 'off' ? null : arg);
  }
  if (cmd === 'explore') seek(arg);
  if (cmd === 'gather') {
    const bare = amount === undefined && /^\d+$/.test(arg);
    const n = number(bare ? arg : amount ?? 1, 100000);
    for (let i = 0; i < n; i++) hit(bare ? undefined : arg);
  }
  if (cmd === 'collect') {
    const n = number(amount, 1000000);
    if (!def.table.some(([id]) => id === arg)) throw Error('资源池中没有 ' + arg);
    const total = g.count(arg) + n;
    for (let i = 0; g.count(arg) < total; i++) {
      if (i >= 100000) throw Error('超过单次采集点击上限');
      if (pool().item !== arg) seek(arg);
      hit(tool);
    }
  }
  return write('点击 ' + (g.state.stats.clicks - before) + ' · ' + describe(def).split('\n')[0]);
}

const overview = [
  '查询  status progress goal dim inventory items recipe storage power space jobs fees',
  '资源  pools gather explore default probe collect bucket',
  '制造  craft auto plan bookmark smelt process cancel',
  '物品  put take unload refill stash transfer discard pack dismantle',
  '工厂  pour cell casting parts slots rule gate expand transform battery fuse room channel repair',
  '航天  ' + assembly.join(' ') + ' launch',
  '其他  wither speed quit',
].join('\n');

export function execute(api: CommandApi, line: string, { cmd, args }: ReturnType<typeof parseCommand>): Result {
  const { game: g, ui: { dim }, items, recipes } = api;
  const s = g.state;
  const [id, amount] = args;
  if (cmd === 'help') {
    if (id) return read(help.get(commandName(id)) ?? api.gtos(line).text);
    return read('GTOS+ · help 命令名 查看用法，fees 查看费用\n' + overview +
      '\n开局可试 collect forest log 2。\n' + speedHint + '\n\n原版 GTOS\n' + api.gtos('help').text);
  }
  const usage = help.get(cmd);
  if (!usage) return api.gtos(line);
  const terms = usage.split('  ')[0].split(' ').slice(1);
  if (args.length > terms.length || args.length < terms.filter(t => !t.startsWith('[')).length)
    throw Error(usage);
  const label = (key: string) => key + ' ' + (items[key]?.name || '');
  const desc = (map?: Counts) => Object.entries(map || {}).map(([k,v]) => k + '×' + v).join(' ');
  const time = () => '游戏 ' + +s.environment.elapsed.toFixed(3) + ' 秒';
  const space = () => '航天 ' + (s.space?.phase || 'idle') + (s.space?.moonLanded ? ' 已登月' : ' 尚未登月');
  switch (cmd) {
    case 'status':
      return read('GTIdle ' + api.version + '  ' + (s.mode === 'demo' ? '普通' : '沙盒') + ' (' + s.mode + ')  ' + dim +
        '  ' + time() + '  ' + s.environment.weather + '\n' + desc(s.stats) + '  ' + space() + '\n' + progress(g, cmd));
    case 'fees': return read(fees(s) + '\n' + speedHint);
    case 'progress':
    case 'goal': return read(progress(g, cmd, id));
    case 'dim': {
      if (id) {
        const d = g.dimensions().find(d => [d.name, d.id].includes(id));
        if (!d || !g.unlocked(d.id)) throw Error('无效或尚未解锁的维度');
        api.dimension(d.id);
      }
      return read(rows(g.dimensions().map(d => (d.id === api.ui.dim ? '* ' : '  ') + d.id + ' ' + d.name +
        (g.unlocked(d.id) ? '' : ' 未解锁'))));
    }
    case 'items': return read(rows(Object.keys(items).filter(k =>
      match(label(k) + ' ' + (items[k].searchAliases ?? ''), id)).map(label)));
    case 'inventory': {
      const map = { ...g.inventory(dim), ...s.tools, ...g.allFluid(dim) };
      return read(rows(Object.keys(map).filter(k => map[k] > 0 && match(label(k), id || ''))
        .map(k => label(k) + ' ×' + map[k] + (items[k]?.tool ? ' 耐久' : '') +
          (items[k]?.electricTool && s.inventory[k] ? ` · 电量 ${s.toolCharge?.[k] ?? items[k].maxCharge}/${items[k].maxCharge} EU` : ''))));
    }
    case 'recipe': {
      const count = number(amount ?? 1);
      const scaled = (map?: Counts) => Object.entries(map || {}).map(([k,v]) => k + '×' + v * count).join(' ');
      const matches = recipes.filter(r => r.id === id || r.out === id || items[r.out]?.name === id);
      const output = matches[0]?.out ?? (Object.hasOwn(items, id) ? id : Object.keys(items).find(k => items[k].name === id));
      const item = output && items[output];
      const notes = item && item.wirelessSandboxOnly ? [
        label(output) + ' · 普通模式材料链尚未齐全。' + (item.device ? '沙盒可用 /build ' + output : ''),
        ...(item.nativeWirelessRecipe ? ['原版配方参考 · ' + item.nativeWirelessRecipe] : []),
      ] : [];
      return read(rows(notes.concat(matches
        .map(r => r.id + ' → ' + label(r.out) + ' ×' + r.n * count + '  原料 ' + scaled(r.input) +
          (scaled(r.tools) ? '  工具 ' + scaled(r.tools) : '') + (desc(r.catalysts) ? '  保留 ' + desc(r.catalysts) : '') +
          (r.machine ? '  机器 ' + g.recipeMachineTypes(r).join('/') + ' ' + r.seconds + '秒/批' : '') +
          (r.eut ? ' ' + r.eut + ' EU/t' : '') + (r.steam ? ' 蒸汽 ' + r.steam * count : '') +
          (r.requiresCleanRoom ? ' 需洁净室' : '') + (r.circuit != null ? ' 电路 ' + r.circuit : '') +
          '  ' + (g.craftError(r, count, dim) || '可制造')))));
    }
    case 'craft': case 'auto': case 'plan': {
      if (!recipes.some(r => r.id === id)) throw Error('配方不存在，请用 recipe 查询');
      const n = number(amount ?? 1);
      if (cmd === 'plan') return read(describePlan(g.autoCraftPlan(id, n, dim), items));
      if (cmd === 'craft') g.craft(id, n, dim);
      else {
        const plan = g.autoCraft(id, n, dim);
        if (!plan.completed) throw Error(describePlan(plan, items));
      }
      return write('已提交 ' + id + ' ×' + n);
    }
    case 'jobs': {
      const jobs = s.jobs.map(j => `${j.id} ${j.recipe} · ${j.machines.join('/')} 剩余 ${seconds(j.remaining)} 秒`);
      for (const { id, status, order } of s.devices) {
        if (!order) continue;
        const remaining = order.automatic ? '自动' : order.mode === 'infinite' ? '无限' : `剩余 ${order.remaining} 批`;
        jobs.push(`${id} ${status || ''} · ${order.recipe || '等待配方'} · ${remaining}`);
      }
      return read(jobs.join('\n') || '没有加工任务或机器订单');
    }
    case 'wither': {
      if (!id) {
        const { phase, hp, playerHp } = g.witherBattleInfo();
        return read(`凋灵 ${phase}，生命 ${hp}，玩家生命 ${playerHp}`);
      }
      if (id === 'fight' && amount) return write(fightWither(g, items, amount));
      if (amount || !['claim', 'retry'].includes(id)) throw Error(usage);
      g.witherBattleAction(id);
      return write(id === 'claim' ? '已领取下界之星 ×1' : '已重新召唤，用 wither fight 剑ID 开始战斗');
    }
    case 'space': return read(space() + '\n' + flight(g));
    case 'launch': g.launchMoon(); return write(space());
    case 'quit': return { text: '已关闭 GTOS', close: true };
  }
  if (assembly.includes(cmd)) {
    g.assembleSpace(cmd);
    return write('已完成 ' + cmd + '  ' + space());
  }
  if (['pools','gather','explore','probe','default','collect'].includes(cmd))
    return resources(g, items, dim, cmd, args);
  return factory(api, cmd, args, number);
}
