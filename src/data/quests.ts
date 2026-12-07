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

export const QUESTS: QuestDef[] = [
  { id: 'q.prospect', chapter: 1, title: '勘探第一条矿脉', desc: '打开「勘探」面板，在表层丘陵执行一次勘探。', goal: { type: 'prospect', count: 1 }, hint: '矿脉会记入台账，工厂里的采矿机才能绑定它。' },
  { id: 'q.miner', chapter: 1, title: '部署燃煤采矿机', desc: '放置一台燃煤采矿机，并在右侧面板把它绑定到一条矿脉。', goal: { type: 'place', target: 'miner', count: 1 } },
  { id: 'q.wire', chapter: 1, title: '接入物流中枢', desc: '从采矿机拉一根物品管道到物流中枢。', goal: { type: 'wire', count: 1 } },
  { id: 'q.smelt', chapter: 1, title: '第一块铁锭', desc: '放一台石炉，把铁矿石熔成铁锭。', goal: { type: 'produce', target: 'iron_ingot', count: 1 } },
  { id: 'q.plate', chapter: 1, title: '敲出铁板', desc: '先手搓锤子，再把 3 铁锭敲成 2 铁板。', goal: { type: 'own', target: 'iron_plate', count: 1 } },
  { id: 'q.miner2', chapter: 1, title: '第二条矿脉', desc: '再造一台采矿机，绑定铜矿脉。', goal: { type: 'place', target: 'miner', count: 2 } },

  { id: 'q.boiler', chapter: 2, title: '蒸汽锅炉', desc: '造一台蒸汽锅炉，并用水泵给它供水。', goal: { type: 'place', target: 'steam_boiler', count: 1 } },
  { id: 'q.steam', chapter: 2, title: '第一锅蒸汽', desc: '让蒸汽网络里出现蒸汽。', goal: { type: 'steam', count: 100 } },
  { id: 'q.macerator', chapter: 2, title: '蒸汽研磨机', desc: '矿石 → 双倍粉，从此矿石增值。', goal: { type: 'place', target: 'steam_macerator', count: 1 } },
  { id: 'q.alloy', chapter: 2, title: '蒸汽合金炉', desc: '3 铜 + 1 锡 → 4 青铜。', goal: { type: 'place', target: 'steam_alloy_furnace', count: 1 } },
  { id: 'q.bronze', chapter: 2, title: '第一块青铜', desc: '冶炼出青铜锭。', goal: { type: 'produce', target: 'bronze_ingot', count: 1 } },

  { id: 'q.turbine', chapter: 3, title: '蒸汽涡轮', desc: '把蒸汽变成 LV 电力。', goal: { type: 'place', target: 'steam_turbine', count: 1 } },
  { id: 'q.power', chapter: 3, title: '第一度电', desc: '累计发电 1000 EU。', goal: { type: 'power', count: 1000 } },
  { id: 'q.coke', chapter: 4, title: '焦炉', desc: '3×3×3 多方块，把煤炼成焦炭。', goal: { type: 'place', target: 'coke_oven', count: 1 } },
  { id: 'q.coke_prod', chapter: 4, title: '第一块焦炭', desc: '2 煤 → 1 焦炭。', goal: { type: 'produce', target: 'coal_coke', count: 1 } },
  { id: 'q.blast', chapter: 4, title: '砖高炉', desc: '3×3×4 多方块，自动成型。', goal: { type: 'place', target: 'brick_blast_furnace', count: 1 } },
  { id: 'q.steel', chapter: 4, title: '第一炉钢', desc: '2 铁锭 + 1 煤 → 1 钢锭。', goal: { type: 'produce', target: 'steel_ingot', count: 1 } },
  { id: 'q.lv_casing', chapter: 4, title: 'LV 机壳', desc: '8 钢板 + 1 基础电路 → LV 机壳。', goal: { type: 'own', target: 'lv_casing', count: 1 } },
  { id: 'q.bender', chapter: 5, title: 'LV 卷板机', desc: '1 锭 → 1 板，告别锤子。', goal: { type: 'place', target: 'lv_bender', count: 1 } },
  { id: 'q.wiremill', chapter: 5, title: 'LV 线材轧机', desc: '1 锭 → 2 线。', goal: { type: 'place', target: 'lv_wiremill', count: 1 } },
  { id: 'q.assembler', chapter: 5, title: 'LV 组装机', desc: '电路产线的最后一环。', goal: { type: 'place', target: 'lv_assembler', count: 1 } },
  { id: 'q.circuit', chapter: 5, title: '基础电子电路', desc: '自动产出 8 个基础电子电路。v1 的终点。', goal: { type: 'produce', target: 'basic_circuit', count: 8 } },
];

export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(QUESTS.map(q => [q.id, q]));