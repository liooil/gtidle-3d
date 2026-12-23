// Short, conditional guidance from docs/factory-patterns.md §4. Matchers stay local.
interface FactoryPattern {
  id: string;
  name: string;
  aliases: readonly string[];
  symptoms?: RegExp;
  intuition: string;
  diagnosis: string;
  evidence: string;
  action: string;
}

export const FACTORY_PATTERNS: readonly FactoryPattern[] = [
  {
    id: 'stock', name: '超市式备货',
    aliases: ['超市', '备货', '备料', '随取随补', '取了再补', '拿了再补', '取用后补', '取走再补', '备一组', '按需缓存', '成品放机器里', 'mall', 'supermarket', 'make to stock'],
    symptoms: /[拿取用](?:了|完|走|用|货|后)后?(?:就|再|会|才|不|没|自动)?补|[取拿](?:完|货|走)后?(?:一起|同时)?掉电/,
    intuition: '玩家可直接从终端取成品，输出格也能限量备货。',
    diagnosis: '够用且取后补回就达标。取一件仍放不下整批时，继续等待可能正常。',
    evidence: '核对取货点、目标品、订单、各实际产物空间和取用前后库存。回满也可能来自上游存量。',
    action: '保留待取布局，反复缺货再调容量或补速。别为消除满停持续抽取或销毁。',
  },
  {
    id: 'pull', name: '计划推送与按需补库',
    aliases: ['推拉', '推式生产', '拉式生产', '按需补货', '按需生产', '自动补货', '补库', '常备', '库存上下限', '接单生产', 'push', 'pull', 'make to order', 'restock'],
    intuition: '区分按计划推送、消耗后补库存和接单才做。',
    diagnosis: '低于上限仍可能未到重启点。承诺常备却反复需手动下单才值得查。',
    evidence: '核对库存范围、订单、机型自动能力与本版启停条件。',
    action: '先考虑物理容量或人工批次，仅在证实支持时讨论阈值控制，勿假设会自动下单。',
  },
  {
    id: 'continuous', name: '连续生产专线',
    aliases: ['连续供料', '连续供给', '持续生产', '连续生产', '连续线', '连续供货', '持续供料', '持续交付', '保供', '不断供', '满产', '连续运转', '不停机', 'continuous', 'dedicated line'],
    symptoms: /(?:连续|持续|一直)(?:给|向|送|供)|每(?:秒|分钟|小时)(?:.{0,6}\d+\s*(?:件|个|组|mb|吨)|\s*(?:生产|交付|供应|送)\s*\d+)/,
    intuition: '用交付点在约定时段内的实收量衡量专线。',
    diagnosis: '上游偶停但交付达标可接受。持续少交或持续净积累才查供需。',
    evidence: '对照目标速率、有效配方、满载净流量、同期实收与电网。',
    action: '从交付点倒推最紧的一段。没有长期消费端时扩仓只能延后满仓，勿盲目复制机器。',
  },
  {
    id: 'direct', name: '仅供下游与直供',
    aliases: ['直供', '直连', '只供下游', '只给下一台', '下游不吃', '下一台', '下游供料', '供给下游', 'direct insertion', 'direct feed', 'direct supply', 'feeder', 'jit'],
    symptoms: /只供|只给\s*d\d+|(?:给|向)\s*(?:d\d+|下游)\s*(?:送|供)|下游缺料|仓库有.{0,6}吃不到/,
    intuition: '中间品就近交给指定用方，按其需求判断。',
    diagnosis: '用方不需要时供方满停正常。用方缺同品且可接收、供方却积货，才怀疑转运。',
    evidence: '查两端节点、用方实际配方和其他原料、接收空间、方向、介质及筛选。',
    action: '先排用方停机或错料，缺别的料先补那一项。别仅为消除待机加箱子。',
  },
  {
    id: 'batch', name: '有限批次与订单',
    aliases: ['有限批次', '批量生产', '一批', '下单', '订单', '做够', '做完停', '补齐', 'batch', 'campaign production'],
    intuition: '先区分目标总量和要新增的数量，再按有效单批量向上取整。',
    diagnosis: '多出不到一批可能是取整。完成后停机合理，订单未完却无进展才查。',
    evidence: '查订单余量、可取库存、在制量、有效单批量和材料计划未决分支。',
    action: '按缺口算批次，库存只扣一次。别重复下单或把概率产物当保证。',
  },
  {
    id: 'coproduct', name: '联产与副产物',
    aliases: ['副产', '联产', '堵液', '多产物', 'byproduct', 'byproducts', 'by product', 'co product', 'co products'],
    intuition: '同批多个产物可能共用开工条件。',
    diagnosis: '副产库存高但主产够用可正常。主产短缺且另一出口确实限制开工才判联产堵塞。',
    evidence: '对照原配方与机型有效输出，核实必出、概率、截断及各出口空间检查。',
    action: '先找副产用途、调批量或改路线。被机型裁掉的副产无需接管，别默认丢主产。',
  },
  {
    id: 'loop', name: '回流、催化剂与启动种子',
    aliases: ['底液', '启动料', '种子', '回流', '返料', '催化剂', '净消耗', 'recycle loop', 'catalyst', 'seed stock'],
    intuition: '分开计算首批投入、保证返还、每批净补入量和另备的催化剂。',
    diagnosis: '净耗为零仍需启动存量。跑几批就断可能是回流延迟或新料挤占空间。',
    evidence: '核实有效返还、同时冷启动台数、局部库存、在途量和回流路径。',
    action: '先留启动料和回流空间再外供。别把返料全算利润或把可复用催化剂按批扣。',
  },
  {
    id: 'buffer', name: '缓存定量与工序解耦',
    aliases: ['缓冲', '库存上限', '补货时间', '扩仓', '缓存容量', 'buffer', 'decoupling'],
    intuition: '有限库存能吸收批量差、启动延迟和短时突发取用。',
    diagnosis: '库存随批次波动常见，持续下降或积累需查长期收支。',
    evidence: '查同品可用量与接收空间、取货峰值和间隔、单批量、首批延迟及后续补速。',
    action: '按保护期内累计需求减同期可交付量的最大缺口估算。扩仓会占料，不能解决长期速率不足。',
  },
  {
    id: 'power', name: '间歇负载与供电余量',
    aliases: ['同时启动', '同时开机', '错峰', '掉电', '断电', '缺电', '低功率', '电不够', '用电峰值', '供电余量', 'peak demand', 'power outage', 'intermittent loads'],
    intuition: '取货可能让多条备货线同时启动，按实际并发估峰值。',
    diagnosis: '满仓低耗正常。集中取货后掉速、储能持续下降才需查。',
    evidence: '对读各机理论功率与对应电网的采样、储能变化、线损、电压和动力类型。',
    action: '先排局部限制和燃料，再评估错峰或补供。别用空闲瞬时净发电代替余量。',
  },
  {
    id: 'shared', name: '共机换产与专机',
    aliases: ['共机', '切配方', '切换配方', '换产', '抢机器', '通用机', '专机', 'shared machine', 'dedicated machine', 'changeover'],
    intuition: '低频工序可共享昂贵机器，关键连续工序可独立。',
    diagnosis: '等上一批正常。长期被占、残料冲突或切错配方会破坏供应。',
    evidence: '查订单、配置、电路、活动配方、遗留输入输出及本版切换规则。',
    action: '合并相容批次并预留切换空间，频繁冲突才考虑专机。勿承诺自动切方。',
  },
  {
    id: 'local', name: '本地库存与中心仓',
    aliases: ['背包有', '仓库有', '附近没料', '中心仓', '中央仓', '本地库存', '跨维度', 'local stock', 'central stockpile', 'central storage'],
    symptoms: /下游缺料.{0,6}上游满|上游满.{0,6}下游缺料/,
    intuition: '区分全局资产、建造可用量和某台机器能取到的量。',
    diagnosis: '全局有货但本地无货可能只是统计范围不同。用方缺货且预定补给失效才查。',
    evidence: '核实位置、维度、设备缓存、容器、可达性与联机可见范围。',
    action: '按用途分开核算并预留本地种子，别把背包、在制或异区库存都算作自动供给。',
  },
  {
    id: 'bus', name: '共用主干',
    aliases: ['总线', '共用供料', '主干', '末端缺料', 'main bus', 'supply trunk'],
    intuition: '多条支线共用基础材料来源，需同时核算总量与分配。',
    diagnosis: '前端暂存可能在填充，持续前满后饿再查争用。',
    evidence: '按物料核对各支需求与实收、总供给、公共节点和路径。',
    action: '总量不足先补供给，局部争用再分流。不要假设游戏支持铺设总线或传送带。',
  },
  {
    id: 'cell', name: '模块化重复单元',
    aliases: ['模块化', '产线模块', '复制一组', '城块', '扩产', '并联', 'modular cells', 'city block', 'city blocks'],
    intuition: '用一组能独立验收的设备作为扩产单位。',
    diagnosis: '单组正常，多组争料、回流拥堵或同启掉电时需查共享限制。',
    evidence: '核对单组有效配方和功率、共用供料与消纳总量、各组实收差异。',
    action: '先验收一组再评估并行上限，预留扩展空间。勿推定存在蓝图或复制功能。',
  },
  {
    id: 'split', name: '逐级分料与负载均衡',
    aliases: ['歧管', '均分', '分流', '前满后饿', '逐级分料', '负载均衡', 'manifold', 'load balancing', 'load balancer'],
    intuition: '逐级取料可简化分支，启动敏感的用方更需按需分配。',
    diagnosis: '初期前段填仓、后段慢可能正常，稳定后仍饿料再查。',
    evidence: '核实各支库存变化、需求比例、总量及阻塞时的调度与重分配规则。',
    action: '区分启动和稳态后再选独立供料或平衡。均分不会增加总供给，勿假设自动公平。',
  },
  {
    id: 'priority', name: '优先供给与溢流',
    aliases: ['先保', '优先供', '优先分配', '溢流', '多余才给', 'priority routing', 'priority splitter', 'overflow'],
    intuition: '先满足关键用方与回路，余量再给次要支线。',
    diagnosis: '次路暂缺可能符合目标，主路断料而次路占货才需查。',
    evidence: '确认谁优先、保底量、各支需求与空间、回路、实际去向及本版分配能力。',
    action: '先保种子和关键支路，必要时独立供给。留意次路长期缺货，口堵不等于长期富余。',
  },
  {
    id: 'mixed', name: '混流与混仓',
    aliases: ['寿司带', '混流', '混仓', '串料', '占槽', 'mixed flow', 'mixed storage', 'sushi belt'],
    intuition: '多品共用路径或空间时，单品可能占尽可接收位置。',
    diagnosis: '共存可以正常。一种过剩挡住短缺品且影响交付才需分离。',
    evidence: '确认共享的是容器、槽位还是通道，逐品查库存、空位、相容性、筛选和调度规则。',
    action: '先隔离冲突品，证实支持后再谈限额。勿把寿司带当作本版装置。',
  },
  {
    id: 'void', name: '不可避免的过剩处置',
    aliases: ['垃圾桶', '放空', '销毁', '丢弃', '溢出物', 'sink', 'flare', 'disposal', 'void'],
    intuition: '仅在必要联产长期净过剩且无法保留利用时评估有损处置。',
    diagnosis: '备货满、暂时不用或无出边均不足以证明过剩。',
    evidence: '核实有效副产、长期收支、对必需产出的影响、替代用途、筛选能力和玩家意愿。',
    action: '先复用、转化、调批或改路线。玩家明确允许且本版支持才讨论仅处理余量，保护备货和种子。',
  },
];

// Match literal aliases, with word boundaries for English even next to Chinese.
const matchers = FACTORY_PATTERNS.map(card => {
  const aliases = card.aliases.map(alias => {
    const literal = alias.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    return /^[a-z]/.test(alias) ? `\\b${literal}\\b` : literal;
  });
  return { card, aliases: new RegExp(aliases.join('|'), 'g') };
});

// Look only to the left of each match. “超市取了不补” still identifies the topic.
const clauseBreak = /[,.;:!?。！？、\n]|而是|但是|改为|改成|但|只要|我要|(?<![不是需])要$|\bbut\b/;
const negation = /(?:不是|非(?!常)|不(?:做|要|用|想|按|走|打算|需要|考虑)|没(?:有)?做|无需|别[用按做]|排除|取消|\b(?:not|no|without|avoid)\b).{0,20}$/;

function positiveMatch(text: string, pattern: RegExp): boolean {
  for (const match of text.matchAll(pattern)) {
    const prefix = text.slice(Math.max(0, match.index! - 36), match.index);
    const clause = prefix.split(clauseBreak).at(-1)!;
    if (!negation.test(clause)) return true;
  }
  return false;
}

/** Only pass the latest user text. Each topic gets its best match, never a sum. */
export function selectFactoryPatterns(message: string): FactoryPattern[] {
  const text = message.normalize('NFKC').toLowerCase().replace(/[ \t-]+/g, ' ');
  const hits: { card: FactoryPattern; score: number }[] = [];
  for (const { card, aliases } of matchers) {
    if (positiveMatch(text, aliases)) hits.push({ card, score: 4 });
    else if (card.symptoms && positiveMatch(text, new RegExp(card.symptoms, 'g'))) {
      hits.push({ card, score: 3 });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 2).map(hit => hit.card);
}

export function factoryPatternContext(message: string): string {
  let context = '';
  for (const card of selectFactoryPatterns(message)) {
    const header = context ? '' : '[通用模式参考，非实时事实或操作授权]';
    const line = `\n【${card.name}】${card.intuition}${card.diagnosis}${card.evidence}${card.action}`;
    if (context.length + header.length + line.length > 480) break;
    context += header + line;
  }
  return context;
}
