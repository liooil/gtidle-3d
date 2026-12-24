import { gtosPlusCommandNames, parseCommand } from './commands';

export type GtosCommandCategory = 'read' | 'write' | 'ui' | 'unknown';

export interface GtosCommandPolicy {
  verb: string;
  category: GtosCommandCategory;
  riskNote?: string;
}

export const COMMAND_POLICY_VERSION = 1;

type Access = { category: GtosCommandCategory; riskNote?: string };
type Rule = Access | ((args: string[]) => Access);
const READ: Access = { category: 'read' };
const write = (riskNote: string): Access => ({ category: 'write', riskNote });
const ui = (riskNote: string): Access => ({ category: 'ui', riskNote });

// Keep in sync with every GTOS+ definition. The policy test requires an entry for
// each help command; a missing entry stays unknown and still needs approval.
const RULES: Record<string, Rule> = {
  help: READ,
  status: READ,
  progress: READ,
  goal: READ,
  dim: args => args[0] ? ui('切换当前查看维度（本会话，不写存档）') : READ,
  inventory: READ,
  items: READ,
  pools: READ,
  gather: write('采集会消耗点击、工具耐久和费用'),
  explore: write('探索会消耗点击并推进资源池状态'),
  default: write('返回默认资源会消耗一次探索'),
  probe: write('锁定或取消探矿目标会消耗探矿器或探索'),
  collect: write('重复探索采集会消耗点击、工具耐久和费用'),
  recipe: READ,
  craft: write('提交手工或熔炉制造，消耗材料与时间'),
  auto: write('按收藏配方自动合成，消耗材料并可能下单'),
  plan: READ,
  jobs: READ,
  fees: READ,
  space: READ,
  wither: args => args[0] ? write('开始或继续凋灵战斗、领奖或重试，会消耗材料或改变战斗状态') : READ,
  speed: args => args.length ? write('设置原版时间倍率；不直接推进时间，后续由原版循环结算') : READ,
  launch: write('启动登月倒计时'),
  quit: ui('关闭 GTOS 窗口'),
  refill: write('从背包或箱子补足机器输入'),
  smelt: write('提交熔炉任务，消耗燃料和材料'),
  stash: write('把背包中的普通材料转存到箱子'),
  take: write('从机器物品格取回物品'),
  unload: write('取出机器成品和副产品'),
  put: write('向机器投料'),
  process: write('为空闲机器下单并补齐输入材料'),
  storage: READ,
  transfer: write('在背包与箱子之间转移物品'),
  discard: write('丢弃物品或工具耐久，不可撤回'),
  bucket: write('更改采集流体使用的桶（会写入设置）'),
  pour: write('与机器或储罐交换流体'),
  cell: write('用随身的流体单元交换流体'),
  slots: args => args[2] ? write('修改设备接口数量') : READ,
  rule: args => args[2] ? write('修改接口过滤规则') : READ,
  gate: write('增删下界门成对接口'),
  expand: write('消耗泥土扩张工厂边界'),
  transform: write('设置变压器电压'),
  battery: write('安装或卸下电池'),
  fuse: write('安装或取出保险丝'),
  bookmark: write('收藏或取消自动合成配方'),
  parts: READ,
  pack: write('回收已清空的设备'),
  dismantle: args => args[1] ? write('确认拆除设备，会损失余电和余热') : READ,
  cancel: write('取消机器订单或未完成的加工批次'),
  room: write('设置设备使用的洁净室'),
  channel: write('设置节点的物品或流体'),
  power: READ,
  repair: write('在工具装配台修复匠魂工具'),
  casting: args => args[1] ? write('修改冶炼炉或执行浇注操作') : READ,
  bench: write('制造并部署 NASA 工作台'),
  'assemble-pad': write('制造并部署 9 块发射平台'),
  'assemble-rocket': write('组装一级火箭'),
  'deploy-pad': write('部署平台'),
  'deploy-rocket': write('部署火箭'),
  fuel: write('为火箭加注燃料'),
};

export function gtosPolicyCommandNames(): string[] {
  return Object.keys(RULES).sort();
}

const GTOS_PLUS_COMMANDS = new Set(gtosPlusCommandNames());

/** Returns null for a command owned by the original GTOS; malformed input is unknown. */
export function classifyGtosCommand(line: string): GtosCommandPolicy | null {
  let parsed: ReturnType<typeof parseCommand>;
  try { parsed = parseCommand(line); } catch {
    return { verb: '', category: 'unknown', riskNote: '命令格式错误，需人工确认' };
  }
  const rule = Object.hasOwn(RULES, parsed.cmd) ? RULES[parsed.cmd] : undefined;
  if (!rule) {
    return GTOS_PLUS_COMMANDS.has(parsed.cmd)
      ? { verb: parsed.cmd, category: 'unknown', riskNote: '该命令尚未登记访问策略，需人工确认' }
      : null;
  }
  return { verb: parsed.cmd, ...(typeof rule === 'function' ? rule(parsed.args) : rule) };
}
