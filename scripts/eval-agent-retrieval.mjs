// Node 24+: node scripts/eval-agent-retrieval.mjs ../gtidle-offline/legacy/script.bundle.js ../gtidle-multiplayer/public/script.bundle.js
import { readFileSync } from 'node:fs';
import { grepSourceIndex, parseGtIdleBundleSource } from '../src/agent/source-index.ts';
import { searchSource } from '../src/agent/retrieval.ts';

// Small development set from session questions, not a held-out estimate of answer quality.
// Query, bilingual human keyword regex (grep baseline), target functions.
const cases = [
  ['比较泵和集水器在花园的效率', '泵|集水器|花园|pump|collector|garden', ['worldFluidExtractionInfo', 'environmentDevice']],
  ['合金炉好像没法下单', '合金炉|下单|alloySmelter|order', ['factoryCardOrderControl']],
  ['怎么限制堆叠大小', '堆叠|stackSize|stackLimit', ['configureToolPort']],
  ['MV 机器超频耗电', '超频|耗电|overclock|eut', ['electricRecipePower']],
  ['机器副产物是否会被丢弃', '副产物|丢弃|byproduct|chanceOutputs|discard', ['recipeForMachine']],
  ['连接没有反应，扳手没有耐久', '连接|扳手|耐久|connect|wrench|durability', ['connect']],
];

// Use source locations, not generated excerpt text, to grade both retrieval methods.
function target(index, name) {
  const pattern = new RegExp(`^function ${name}\\(`);
  for (const mod of index.indexedModules) {
    const start = mod.lines.findIndex(line => pattern.test(line));
    if (start < 0) continue;
    const end = mod.lines.findIndex((line, i) => i > start && /^}/.test(line));
    if (end < 0) break;
    return hit => hit.module === mod.name && hit.line >= start + 1 && hit.line <= end + 1;
  }
  throw new Error(`Review target for this bundle: ${name}`);
}

const files = process.argv.slice(2);
if (!files.length) throw new Error('Pass local script.bundle.js path(s)');
for (const file of files) {
  const index = parseGtIdleBundleSource(readFileSync(file, 'utf8'));
  console.log(`\n${file} (${index.indexedModules.length} indexed modules)`);
  const results = [];
  for (const [query, pattern, names] of cases) {
    const grep = grepSourceIndex(index, pattern, { caseInsensitive: true, maxHits: 8 }).hits;
    const hits = await searchSource(index, query, 8);
    for (const name of names) {
      const matches = target(index, name);
      const hit = hits.find(matches);
      results.push({ query, name, grep: grep.findIndex(matches) + 1 || '-',
        bm25: hits.findIndex(matches) + 1 || '-', source: hit ? `${hit.module}:${hit.line}` : '-' });
    }
  }
  console.table(results);
  for (const method of ['grep', 'bm25']) {
    for (const k of [1, 3, 8]) {
      const found = results.filter(row => row[method] <= k);
      const complete = cases.filter(([query, , names]) => found.filter(r => r.query === query).length === names.length);
      console.log(`${method}@${k}: targets ${found.length}/${results.length}, complete questions ${complete.length}/${cases.length}`);
    }
  }
  console.log('Excluded: LV 好像就能出小堆泥 — recipe catalog not indexed; use game_query_recipes.');
}
