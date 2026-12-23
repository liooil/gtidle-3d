import type { IndexedSourceModule, SourceGrepHit, SourceIndexBundle } from './source-index';

// Expand only the query; never inject aliases into evidence or model input.
const concepts = [
  '超频 overclock', '电压 voltage', '能耗 耗电 功耗 eut power', '电力 electric power',
  '机器 设备 machine device', '配方 recipe recipes', '下单 订单 order orders', '自动 automatic auto',
  '合金炉 alloysmelter smelter alloy', '锅炉 boiler', '老化 aging age', '维度 dimension dim',
  '泵 抽水 pump extraction', '集水器 集水 collector', '花园 garden', '岩浆 lava', '流体 fluid',
  '堆叠 stack', '上限 限制 limit', '大小 size', '副产物 byproduct chanceoutputs',
  '丢弃 截断 discard slice', '输出 output outputs', '槽位 slots', '库存 背包 inventory',
  '连接 连线 connect connection', '扳手 wrench', '耐久 durability wear', '电缆 wire cable',
  '管道 pipe', '电路 circuit', '多方块 multiblock structure', '更新日志 changelog',
].map(group => group.split(' '));

const stop = new Set('function const let var return if else this true false null undefined new the is how what to in of and for'.split(' '));

function tokens(text: string): string[] {
  const terms: string[] = [];
  for (const word of text.match(/[a-zA-Z_$][\w$]*|[\u3400-\u9fff]+/g) ?? []) {
    if (word.charCodeAt(0) >= 0x3400) {
      // Overlapping bigrams work even without Intl.Segmenter or a dictionary.
      if (word.length <= 8) terms.push(word);
      if (word.length > 2) {
        for (let i = 1; i < word.length; i++) terms.push(word.slice(i - 1, i + 1));
      }
      continue;
    }
    const whole = word.toLowerCase();
    if (word.length < 2 || stop.has(whole)) continue;
    terms.push(whole);
    for (const part of word.match(/[A-Z]+(?=[A-Z][a-z]|[^a-zA-Z]|$)|[A-Z]?[a-z]+/g) ?? []) {
      const key = part.toLowerCase();
      if (key !== whole && key.length > 1 && !stop.has(key)) terms.push(key);
    }
  }
  return terms;
}

function expand(query: string) {
  const terms = new Map(tokens(query).map(t => [t, 1]));
  for (const group of concepts) {
    if (!group.some(t => terms.has(t) || (t.charCodeAt(0) >= 0x3400 && query.includes(t)))) continue;
    for (const t of group) {
      for (const key of tokens(t)) if (!terms.has(key)) terms.set(key, 0.8);
    }
  }
  return terms;
}

// Lightweight boundaries for classic JS: declarations, assignments, arrows and methods.
function declaration(line: string): string | undefined {
  const s = line.slice(0, 256).trimStart();
  const name = s.match(/^(?:export\s+)?(?:async\s+)?function\s*\*?\s+([\w$]+)/)?.[1]
    ?? s.match(/^(?:export\s+)?(?:(?:const|let|var)\s+)?(?:[\w$]+\.)*([\w$]+)\s*[:=]\s*(?:async\s+)?(?:function\b|(?:\([^)]*\)|[\w$]+)\s*=>)/)?.[1]
    ?? s.match(/^(?:static\s+)?(?:async\s+)?([\w$]+)\s*\([^)]*\)\s*\{/)?.[1];
  return name && !/^(if|switch|for|catch|while)$/.test(name) ? name : undefined;
}

interface Passage {
  mod: IndexedSourceModule;
  start: number;
  end: number;
  symbol?: string;
  freq: Map<string, number>;
  length: number;
}

// The loader replaces rather than mutates a bundle on game updates.
const cache = new WeakMap<SourceIndexBundle, ReturnType<typeof build>>();

function build(index: SourceIndexBundle) {
  const passages: Passage[] = [];
  const df = new Map<string, number>();
  let total = 0;
  for (const mod of index.indexedModules) {
    const { lines } = mod;
    for (let start = 0; start < lines.length;) {
      const symbol = declaration(lines[start]);
      const freq = new Map<string, number>();
      let length = 0;
      let end = start;
      do {
        // Giant generated data lines are not useful function evidence.
        const line = lines[end++];
        for (const term of tokens(line.slice(0, 4096))) {
          freq.set(term, (freq.get(term) ?? 0) + 1);
          length++;
        }
        if (symbol && end === start + 1 && /}[;,]?\s*$/.test(line)) break;
        if (symbol && /^\s*}[;,]?\s*$/.test(line) && line.search(/\S/) <= lines[start].search(/\S/)) break;
      } while (end < lines.length && end - start < (symbol ? 120 : 24) && !declaration(lines[end]));
      if (length) {
        passages.push({ mod, start, end, symbol, freq, length });
        for (const t of freq.keys()) df.set(t, (df.get(t) ?? 0) + 1);
        total += length;
      }
      start = end;
    }
  }
  return { passages, df, average: total / (passages.length || 1) };
}

function rank(index: SourceIndexBundle, query: string) {
  const corpus = cache.get(index) ?? build(index);
  cache.set(index, corpus);
  const { passages, df, average } = corpus;
  const weights = expand(query);
  for (const [term, weight] of weights) {
    const n = df.get(term);
    if (!n) weights.delete(term);
    else weights.set(term, weight * Math.log(1 + (passages.length - n + 0.5) / (n + 0.5)));
  }
  const ranked = [];
  for (const p of passages) {
    let score = 0;
    // BM25 with moderate length normalization for verbose implementations.
    const k = 1.2 * (0.55 + 0.45 * p.length / average);
    for (const [term, weight] of weights) {
      const tf = p.freq.get(term);
      if (tf) score += weight * tf * 2.2 / (tf + k);
    }
    if (!score) continue;
    if (p.symbol) {
      score *= 1.3;
      for (const t of tokens(p.symbol)) {
        score += (weights.get(t) ?? 0) * (t === p.symbol.toLowerCase() ? 2 : 0.65);
      }
    }
    ranked.push({ p, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  return { ranked, weights };
}

function evidence(p: Passage, weights: Map<string, number>): SourceGrepHit {
  const { lines, name } = p.mod;
  let best = p.start;
  let max = 0;
  for (let i = p.start; i < p.end; i++) {
    let score = 0;
    for (const term of new Set(tokens(lines[i].slice(0, 4096)))) score += weights.get(term) ?? 0;
    if (score > max) { best = i; max = score; }
  }
  const head = lines[p.start];
  const line = lines[best];
  // Keep late matches in long HTML or data lines visible, and avoid copying whole modules.
  let excerpt = line;
  if (line.length > 240) {
    const lower = line.slice(0, 4096).toLowerCase();
    let pivot = 0, strongest = 0;
    for (const [term, weight] of weights) {
      const pos = lower.indexOf(term);
      if (pos >= 0 && weight > strongest) { pivot = pos; strongest = weight; }
    }
    if (pivot > 180) excerpt = '…' + line.slice(pivot - 70);
  }
  const context = [excerpt, ...lines.slice(best + 1, Math.min(best + 3, p.end))].join('\n');
  const text = p.symbol && best !== p.start ? `${head.slice(0, 150)}\n…\n${context}` : context;
  return { module: name, line: best + 1, text: text.slice(0, 400) };
}

function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) throw new Error('Invalid vector shape');
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  const sim = dot / Math.sqrt(aa * bb);
  if (!Number.isFinite(sim)) throw new Error('Invalid embedding');
  return sim;
}

export async function searchSource(
  index: SourceIndexBundle,
  query: string,
  limit: number,
  embed?: (texts: string[]) => Promise<number[][]>,
): Promise<SourceGrepHit[]> {
  const q = query.trim().slice(0, 400);
  if (!q || !Number.isFinite(limit) || limit < 1) return [];
  const { ranked, weights } = rank(index, q);
  const count = Math.min(Math.floor(limit), 50);
  const pool = ranked.slice(0, Math.max(count, embed ? 8 : 0)).map(({ p }) => evidence(p, weights));
  if (embed && pool.length > 1) {
    const head = pool.slice(0, 8);
    try {
      const vectors = await embed([q, ...head.map(h => h.text)]);
      if (vectors.length === head.length + 1) {
        const mixed = head.map((hit, i) => ({
          hit,
          score: 0.7 * ranked[i].score / ranked[0].score + 0.3 * cosine(vectors[0], vectors[i + 1]),
        }));
        mixed.sort((a, b) => b.score - a.score);
        pool.splice(0, head.length, ...mixed.map(m => m.hit));
      }
    } catch {
      // Failed model or malformed batch: retain the entire original lexical ranking.
    }
  }
  return pool.slice(0, count);
}
