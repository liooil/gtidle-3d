export type QuestGoalType =
  | 'prospect' | 'place' | 'wire' | 'own' | 'produce' | 'power' | 'steam' | 'run';

export interface QuestGoal {
  type: QuestGoalType;
  target?: string;
  count?: number;
}

export interface QuestDef {
  id: string;
  chapter: number;
  title: string;
  desc: string;
  goal: QuestGoal;
  hint?: string;
}

export const CHAPTERS: Record<number, string> = {
  1: '第一章 · 起步',
  2: '第二章 · 蒸汽',
  3: '第三章 · 电力',
  4: '第四章 · 钢与 LV',
  5: '第五章 · 电路',
};

/** 工业任务书：仅作路线指引，不提供奖励，也不锁定任何制作或勘探。 */
export const QUESTS: QuestDef[] = [
  { id: 'q.prospect', chapter: 1, title: '勘探第一条矿脉', desc: '打开「勘探」面板，在表层丘陵执行一次勘探。', goal: { type: 'prospect', count: 1 }, hint: '矿脉记入台账后，工厂里的采矿机即可绑定抽取。' },
  { id: 'q.miner', chapter: 1, title: '部署燃煤采矿机', desc: '放置一台燃煤采矿机，并在右侧面板绑定一条矿脉。', goal: { type: 'place', target: 'miner', count: 1 } },
  { id: 'q.wire', chapter: 1, title: '接通第一条产线', desc: '用有向物品管道把采矿机连到储物箱或熔炉（点起点 → 点终点）。', goal: { type: 'wire', count: 1 }, hint: '所有储物箱里的库存都会自动汇总到你的手搓与建造中。' },
  { id: 'q.smelt', chapter: 1, title: '第一块铁锭', desc: '放一台熔炉，把铁矿石熔成铁锭。', goal: { type: 'produce', target: 'iron_ingot', count: 1 } },
  { id: 'q.plate', chapter: 1, title: '敲出铁板', desc: '用锤子手搓铁板（3 铁锭 → 2 铁板）。', goal: { type: 'own', target: 'iron_plate', count: 1 } },
  { id: 'q.miner2', chapter: 1, title: '第二条矿脉', desc: '再部署一台采矿机，绑定铜矿脉或煤矿脉。', goal: { type: 'place', target: 'miner', count: 2 } },

  { id: 'q.bronze', chapter: 2, title: '第一块青铜', desc: '用研钵混合 3 铜 + 1 锡 → 青铜粉，熔炼出青铜锭。', goal: { type: 'produce', target: 'bronze_ingot', count: 1 } },
  { id: 'q.prospector1', chapter: 2, title: '青铜地质锤', desc: '手搓青铜地质锤，即可在「勘探」中探索浅层矿脉（红石/橡胶）。', goal: { type: 'own', target: 'bronze_prospector', count: 1 } },
  { id: 'q.boiler', chapter: 2, title: '小型燃煤锅炉', desc: '部署水泵和小型燃煤锅炉，用水管把水送进锅炉。', goal: { type: 'place', target: 'steam_boiler', count: 1 } },
  { id: 'q.steam', chapter: 2, title: '第一锅蒸汽', desc: '让蒸汽系统里产生至少 100 mB 蒸汽。', goal: { type: 'steam', count: 100 } },
  { id: 'q.macerator', chapter: 2, title: '蒸汽研磨机', desc: '矿石 → 双倍粉，大幅提高金属产出。', goal: { type: 'place', target: 'steam_macerator', count: 1 } },
  { id: 'q.alloy', chapter: 2, title: '蒸汽合金炉', desc: '自动化烧制青铜锭与红合金锭。', goal: { type: 'place', target: 'steam_alloy_furnace', count: 1 } },

  { id: 'q.coke', chapter: 3, title: '焦炉', desc: '部署 3×3×3 焦炉，把煤炭炼成焦炭（双倍燃烧时长）。', goal: { type: 'place', target: 'coke_oven', count: 1 } },
  { id: 'q.coke_prod', chapter: 3, title: '第一块焦炭', desc: '焦炉产出 1 块焦炭。', goal: { type: 'produce', target: 'coal_coke', count: 1 } },
  { id: 'q.blast', chapter: 3, title: '砖高炉', desc: '部署 3×3×4 砖高炉，进入炼钢阶段。', goal: { type: 'place', target: 'brick_blast_furnace', count: 1 } },
  { id: 'q.steel', chapter: 3, title: '第一炉钢', desc: '在砖高炉里炼出第一块钢锭。', goal: { type: 'produce', target: 'steel_ingot', count: 1 } },

  { id: 'q.turbine', chapter: 4, title: 'LV 蒸汽涡轮', desc: '64 mB/t 蒸汽 → 32 EU/t（1A @ 32V）。', goal: { type: 'place', target: 'steam_turbine', count: 1 } },
  { id: 'q.power', chapter: 4, title: '第一度电', desc: '累计发电 1000 EU。', goal: { type: 'power', count: 1000 } },
  { id: 'q.lv_casing', chapter: 4, title: 'LV 机壳', desc: '8 钢板 + 1 基础电子电路 → LV 机壳。', goal: { type: 'own', target: 'lv_casing', count: 1 } },
  { id: 'q.bender', chapter: 5, title: 'LV 卷板机', desc: '1 锭 → 1 板，彻底告别手锤。', goal: { type: 'place', target: 'lv_bender', count: 1 } },
  { id: 'q.wiremill', chapter: 5, title: 'LV 线材轧机', desc: '1 锭 → 2 线。', goal: { type: 'place', target: 'lv_wiremill', count: 1 } },
  { id: 'q.assembler', chapter: 5, title: 'LV 组装机', desc: '自动化电阻、真空管、电路板与基础电子电路。', goal: { type: 'place', target: 'lv_assembler', count: 1 } },
  { id: 'q.circuit', chapter: 5, title: '基础电子电路', desc: '自动产出 8 个基础电子电路。v1 的终点。', goal: { type: 'produce', target: 'basic_circuit', count: 8 } },
];

export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map(q => [q.id, q]));
