#!/usr/bin/env node
/**
 * GTIdle 无浏览器存档模拟器 / 基准工具（Node.js，零外部依赖）。
 *
 * 它直接读取项目当前使用的 GTIDLE_LEGACY_BUNDLE：
 *   1. 在数据前缀和内嵌脚本数组外搭一个最小 VM 环境；
 *   2. 只加载数据模块和核心模块（不执行 100 多个浏览器 UI 模块）；
 *   3. 用游戏自己的 importSave / advanceTime / exportSave 处理存档。
 *
 * 用法：
 *   node native/scripts/simulate-save.mjs simulate <save.json> --seconds 900 --out simulated.json
 *   node native/scripts/simulate-save.mjs benchmark [save.json] --seconds 900 --repeat 3
 *   node native/scripts/simulate-save.mjs help
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_BUNDLE_PATH = process.env.GTIDLE_LEGACY_BUNDLE || path.join(ROOT, 'fixtures', 'script.bundle.js');
const MAX_ADVANCE_SLICE = 30; // Game.advanceTime 每次最多接受 30 个时钟秒。

const HELP = `GTIdle 无浏览器存档模拟器

用法:
  node native/scripts/simulate-save.mjs simulate <save.json> [选项]
  node native/scripts/simulate-save.mjs benchmark [save.json] [选项]
  node native/scripts/simulate-save.mjs help

simulate 选项:
  --seconds <秒>     要喂给 Game.advanceTime 的时钟秒数（默认 60；内部按 30 秒切片）
  --rate <1-10>      时间之瓶倍率（默认 1；没有瓶内时间时游戏会自动保持 1）
  --out <文件>       模拟后的存档路径（默认 <输入名>.simulated.json）
  --repair           先用游戏内置 repairSave 修复旧/损坏存档，再模拟
  --report <文件>    把完整 JSON 报告写入文件
  --json             把完整 JSON 报告打印到 stdout（不打印人读摘要）
  --bundle <文件>    游戏包路径（默认 GTIDLE_LEGACY_BUNDLE）
  --seed <整数>      覆盖 Math.random 的种子（默认随机并写入报告）
  --now <时间>       冻结 Date.now()，可填毫秒时间戳或 ISO 时间
  --quiet            禁止进度输出

benchmark 选项:
  --seconds <秒>     每个样本的模拟时长（默认 900）
  --repeat <次数>    正式样本数（默认 3）
  --warmup <次数>    预热样本数（默认 1）
  --rate <1-10>      时间之瓶倍率（默认 1）
  --repair           先修复输入存档，再做基准（修复耗时单列，不计入样本）
  --report <文件>    把完整 JSON 报告写入文件
  --json             只把完整 JSON 报告打印到 stdout
  --bundle <文件>    游戏包路径
  --seed <整数>      随机种子（benchmark 默认 1592594996）
  --now <时间>       冻结时钟（benchmark 默认取启动时毫秒时间戳）

不提供存档时，benchmark 会用游戏内置 Game.sandbox() 生成一份确定性的代表性存档。
`;

const CODE_FILE = fileURLToPath(import.meta.url);

function nowMs() { return performance.now(); }
function round(value, digits = 3) {
  if (!Number.isFinite(value)) return value;
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}
function mib(bytes) { return round(bytes / 1024 / 1024, 2); }
function sha256(text) { return crypto.createHash('sha256').update(text, 'utf8').digest('hex'); }
function isMain() {
  try { return path.resolve(process.argv[1] || '') === path.resolve(CODE_FILE); }
  catch { return false; }
}

/* --------------------------------------------------------------------------
 * 1. 解析 GTIDLE_LEGACY_BUNDLE，在 VM 中启动纯核心
 * ------------------------------------------------------------------------ */

/**
 * 当前游戏包结构：数据前缀 + (()=>{const modules=["...", ...]; ...})()。
 * 返回去掉启动 IIFE 前缀的 preamble 和内嵌源码字符串数组。
 */
export function extractGtIdleBundle(bundleText) {
  if (typeof bundleText !== 'string' || !bundleText.includes('const Game')) {
    throw new Error('不是可识别的 GTIdle 游戏包');
  }
  const marker = 'const modules=';
  const mIdx = bundleText.indexOf(marker);
  if (mIdx < 0) throw new Error('游戏包缺少 const modules=，无法提取核心源码');
  const preamble = bundleText.slice(0, mIdx).replace(/\(\(\)\s*=>\s*\{\s*$/, '');
  if (!preamble || preamble.endsWith('=>{')) throw new Error('游戏包前缀结构异常，无法执行');
  const tail = bundleText.slice(mIdx);
  const arrStart = tail.indexOf('[');
  if (arrStart < 0) throw new Error('游戏包缺少 modules 数组');
  let depth = 0, inStr = false, esc = false, arrEnd = -1;
  for (let i = arrStart; i < tail.length; i++) {
    const ch = tail[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) { arrEnd = i; break; }
    }
  }
  if (arrEnd < 0) throw new Error('modules 数组没有闭合');
  let modules;
  try { modules = JSON.parse(tail.slice(arrStart, arrEnd + 1)); }
  catch (error) { throw new Error('modules 数组不是合法 JSON: ' + error.message, { cause: error }); }
  if (!Array.isArray(modules) || modules.length < 7 || modules.some((s) => typeof s !== 'string')) {
    throw new Error('modules 数组内容异常');
  }
  if (!/function\s+createGame\s*\(/.test(modules[6]) || !/advanceTime\s*\(/.test(modules[6])) {
    throw new Error('第 7 段不是可识别的 GTIdle 模拟核心');
  }
  return { preamble, modules };
}

export function normalizeSeed(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error('seed 必须是整数或可转为整数的字符串');
  const seed = Number(n) >>> 0;
  if (!Number.isFinite(seed)) throw new Error('seed 不能是 NaN 或 Infinity');
  return seed >>> 0;
}

/** Mulberry32: 小型、快速、可复现的 32 位种子 PRNG。 */
function mulberry32(seed) {
  let a = seed >>> 0;
  function random() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  random.position = () => a;
  return random;
}

export function parseNow(value) {
  if (value === undefined || value === null || value === '') return null;
  let ms;
  if (typeof value === 'number') ms = value;
  else if (/^\d+(?:\.\d+)?$/.test(String(value).trim())) ms = Number(value);
  else ms = Date.parse(String(value));
  if (!Number.isFinite(ms)) throw new Error('now 必须是毫秒时间戳或可解析的日期字符串');
  return Math.trunc(ms);
}

function makeFixedDateClass(nowValue) {
  return class FixedDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowValue);
      else super(...args);
    }
    static now() { return nowValue; }
  };
}

function makeNoopLocalStorage() {
  // 关键点：getItem 永远返回 null，createGame(false) 每次读到新档不会串档；
  // importSave 内部写的备份槽不需要保留，因为这里不负责浏览器持久化。
  return {
    getItem() { return null; },
    setItem() {},
    removeItem() {},
    clear() {},
    key() { return null; },
    get length() { return 0; },
  };
}

/**
 * 启动一个无浏览器 GTIdle 核心。只执行数据前缀和模块 0..6；不执行 UI 的 init/boot。
 * 返回值中的 game 就是游戏自己的核心 Game 对象（importSave/advanceTime/exportSave 等都可用）。
 */
export function bootGtIdle({ bundlePath = DEFAULT_BUNDLE_PATH, seed, now, onCoreReady } = {}) {
  const t0 = nowMs();
  if (!fs.existsSync(bundlePath)) throw Error('Legacy 0.13.x only: set GTIDLE_LEGACY_BUNDLE to an extracted script.bundle.js');
  const sourcePath = path.resolve(bundlePath);
  const bundle = fs.readFileSync(sourcePath, 'utf8');
  const tRead = nowMs();
  const parsed = extractGtIdleBundle(bundle);
  const tParse = nowMs();

  const actualSeed = seed === undefined || seed === null ? crypto.randomBytes(4).readUInt32LE(0) : normalizeSeed(seed);
  const fixedNow = parseNow(now);
  let rng = mulberry32(actualSeed);

  const sandbox = {
    console,
    performance,
    crypto: crypto.webcrypto,
    structuredClone,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: makeNoopLocalStorage(),
    navigator: { userAgent: 'gtidle-headless-simulator' },
    location: { href: 'http://gtidle.local/', origin: 'http://gtidle.local', search: '', pathname: '/' },
    document: {
      hidden: false,
      documentElement: { dataset: {} },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getElementById() { return null; },
    },
    addEventListener() {},
    removeEventListener() {},
    __nextRandom: () => rng(),
  };
  if (fixedNow !== null) sandbox.Date = makeFixedDateClass(fixedNow);
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext('Math.random = __nextRandom; delete globalThis.__nextRandom;', ctx);

  const run = (code, filename, timeout = 120000) =>
    new vm.Script(code, { filename }).runInContext(ctx, { timeout });
  run(parsed.preamble, 'gtidle:bundle-prefix');
  for (let i = 0; i <= 6; i++) run(parsed.modules[i], 'gtidle:module-' + i);
  // Optional trusted adapter, e.g. the terminal's original GTOS modules.
  onCoreReady?.(parsed.modules, run, () => {
    const position = rng.position();
    return () => { rng = mulberry32(position); };
  });

  const game = vm.runInContext('Game', ctx);
  if (!game || typeof game.importSave !== 'function' || typeof game.advanceTime !== 'function') {
    throw new Error('游戏核心没有暴露预期的 Game API');
  }
  const version = vm.runInContext('typeof EDITION !== "undefined" && EDITION.version ? EDITION.version : ""', ctx);
  const itemCount = vm.runInContext('typeof ITEMS !== "undefined" ? Object.keys(ITEMS).length : 0', ctx);
  const tDone = nowMs();

  const runtime = {
    bundlePath: sourcePath,
    bundleBytes: fs.statSync(sourcePath).size,
    version,
    itemCount,
    moduleCount: parsed.modules.length,
    seed: actualSeed,
    fixedNow,
    game,
    // The native plan compiler reads these tables once, outside the simulation loop.
    catalog: vm.runInContext('({items: ITEMS, fuels: ELECTRIC.fuels})', ctx),
    boot: {
      totalMs: round(tDone - t0),
      readMs: round(tRead - t0),
      parseMs: round(tParse - tRead),
      evaluateMs: round(tDone - tParse),
    },
    resetRandom(nextSeed = actualSeed) {
      const n = normalizeSeed(nextSeed);
      if (n === undefined) throw new Error('resetRandom 需要有效 seed');
      rng = mulberry32(n);
      runtime.seed = n;
      return n;
    },
  };
  return runtime;
}

/* --------------------------------------------------------------------------
 * 2. 存档导入 / 推进 / 校验
 * ------------------------------------------------------------------------ */

function numericTotal(map) {
  if (!map || typeof map !== 'object') return 0;
  let sum = 0;
  for (const value of Object.values(map)) if (Number.isFinite(value) && value > 0) sum += value;
  return round(sum, 6);
}

export function summarizeState(s) {
  const devices = Array.isArray(s?.devices) ? s.devices : [];
  const containers = Array.isArray(s?.containers) ? s.containers : [];
  const edges = Array.isArray(s?.edges) ? s.edges : [];
  const groups = Array.isArray(s?.groups) ? s.groups : [];
  let energy = 0;
  for (const d of devices) if (Number.isFinite(d?.energy)) energy += d.energy;
  return {
    mode: s?.mode ?? null,
    devices: devices.length,
    deployedDevices: devices.filter((d) => d && d.deployed).length,
    activeDevices: devices.filter((d) => d && d.active).length,
    containers: containers.length,
    deployedContainers: containers.filter((c) => c && c.deployed).length,
    edges: edges.length,
    networks: Array.isArray(s?.networks) ? s.networks.length : 0,
    jobs: Array.isArray(s?.jobs) ? s.jobs.length : 0,
    queuedOrders: groups.reduce((n, g) => n + (Array.isArray(g?.queue) ? g.queue.length : 0), 0),
    historyDistinct: Object.values(s?.history || {}).filter((n) => Number.isFinite(n) && n > 0).length,
    historyTotal: numericTotal(s?.history),
    energy: round(energy, 6),
    timeBottleSeconds: round(Number(s?.timeBottle?.seconds) || 0, 6),
  };
}

function historyDeltas(before, after, limit = 8) {
  const ids = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const gains = [];
  const losses = [];
  for (const id of ids) {
    const delta = (Number(after?.[id]) || 0) - (Number(before?.[id]) || 0);
    if (delta > 1e-9) gains.push({ id, delta: round(delta, 6) });
    else if (delta < -1e-9) losses.push({ id, delta: round(delta, 6) });
  }
  gains.sort((a, b) => b.delta - a.delta || a.id.localeCompare(b.id));
  losses.sort((a, b) => a.delta - b.delta || a.id.localeCompare(b.id));
  return { gains: gains.slice(0, limit), losses: losses.slice(0, limit), gainCount: gains.length, lossCount: losses.length };
}

function repairInfo(result, ms) {
  const changes = Array.isArray(result?.changes) ? result.changes : [];
  return {
    applied: true,
    ms: round(ms),
    count: changes.length,
    preview: changes.slice(0, 12).map((c) => ({ path: c.path, action: c.action })),
  };
}

function loadSaveInto(runtime, raw, { repair = false } = {}) {
  let baseline = raw;
  let repairResult = null;
  const t0 = nowMs();
  if (repair) {
    const r0 = nowMs();
    try { repairResult = runtime.game.repairSave(raw); }
    catch (error) { throw new Error('存档修复失败：' + error.message, { cause: error }); }
    baseline = repairResult.raw;
    repairResult._ms = nowMs() - r0;
  }
  const t1 = nowMs();
  try { runtime.game.importSave(baseline); }
  catch (error) {
    const hint = repair ? '' : ' 若为较旧/损坏存档，可加 --repair 尝试游戏内置修复。';
    throw new Error('存档无法导入：' + error.message + hint, { cause: error });
  }
  return {
    baseline,
    inputBytes: Buffer.byteLength(raw, 'utf8'),
    inputSha256: sha256(raw),
    importMs: round(nowMs() - t1),
    repairMs: repairResult ? round(repairResult._ms) : 0,
    repair: repairResult ? repairInfo(repairResult, repairResult._ms) : { applied: false, count: 0 },
  };
}

/**
 * 驱动 Game.advanceTime，绕开它单次最多 30 秒的截断。
 * --seconds 是“喂给 advanceTime 的时钟秒”；时间之瓶倍率 >1 时，
 * simulatedSeconds 会更大（来自存档里已经积累的时间之瓶秒数）。
 */
export function advanceGame(game, seconds, { rate = 1, onProgress = null } = {}) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('seconds 必须是 >= 0 的有限数字');
  if (!Number.isInteger(rate) || rate < 1 || rate > 10) throw new Error('rate 必须是 1–10 的整数');

  const bottleBefore = { ...(game.state.timeBottle || {}) };
  game.setTimeRate(rate);
  const rateStart = game.state.timeBottle?.rate ?? 1;
  let left = seconds;
  let simulatedSeconds = 0, spentSeconds = 0, advanceCalls = 0;
  const t0 = nowMs();
  let lastProgress = t0;

  while (left > 1e-9) {
    const chunk = Math.min(MAX_ADVANCE_SLICE, left);
    const result = game.advanceTime(chunk);
    advanceCalls++;
    const simulated = Number(result?.simulated) || 0;
    const spent = Number(result?.spent) || 0;
    const realConsumed = Math.max(0, simulated - spent);
    simulatedSeconds += simulated;
    spentSeconds += spent;
    left = Math.max(0, left - realConsumed);
    if (realConsumed <= 1e-12) {
      throw new Error('Game.advanceTime 没有推进（可能时间之瓶处于暂停状态）');
    }
    if (onProgress) {
      const t = nowMs();
      if (t - lastProgress >= 2000) {
        lastProgress = t;
        onProgress({ clockSecondsConsumed: round(seconds - left), simulatedSeconds: round(simulatedSeconds), advanceCalls });
      }
    }
  }
  const elapsed = nowMs() - t0;
  return {
    requestedClockSeconds: seconds,
    clockSecondsConsumed: round(seconds - left, 9),
    simulatedSeconds: round(simulatedSeconds, 9),
    spentTimeBottleSeconds: round(spentSeconds, 9),
    advanceCalls,
    rateRequested: rate,
    rateStart,
    rateEnd: game.state.timeBottle?.rate ?? 1,
    timeBottleSecondsBefore: round(Number(bottleBefore.seconds) || 0, 6),
    timeBottleSecondsAfter: round(Number(game.state.timeBottle?.seconds) || 0, 6),
    ms: round(elapsed),
  };
}

export function runSimulation(runtime, raw, options = {}) {
  const seconds = options.seconds === undefined ? 60 : Number(options.seconds);
  const rate = options.rate === undefined ? 1 : Number(options.rate);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('seconds 必须是 >= 0 的有限数字');
  if (options.seed !== undefined && options.seed !== null) runtime.resetRandom(options.seed);

  const totalStart = nowMs();
  const load = loadSaveInto(runtime, raw, { repair: !!options.repair });
  const beforeState = runtime.game.state;
  const before = summarizeState(beforeState);
  const historyBefore = { ...(beforeState.history || {}) };
  const simulation = advanceGame(runtime.game, seconds, { rate, onProgress: options.onProgress || null });

  const tFinal = nowMs();
  const saved = runtime.game.save();
  const finalizeMs = nowMs() - tFinal;

  const tExport = nowMs();
  const output = runtime.game.exportSave();
  const exportMs = nowMs() - tExport;

  const tValidate = nowMs();
  runtime.game.inspectSave(output); // 用游戏自己的校验器做一次完整往返校验，不合法会抛错。
  const validateMs = nowMs() - tValidate;

  const after = summarizeState(runtime.game.state);
  const produced = historyDeltas(historyBefore, runtime.game.state.history || {});
  const timings = {
    repairMs: load.repairMs,
    importMs: load.importMs,
    simulateMs: simulation.ms,
    finalizeMs: round(finalizeMs),
    exportMs: round(exportMs),
    validateMs: round(validateMs),
    totalMs: round(nowMs() - totalStart),
  };
  const report = {
    kind: 'gtidle-simulation',
    seed: runtime.seed,
    fixedNow: runtime.fixedNow,
    input: { bytes: load.inputBytes, sha256: load.inputSha256 },
    repair: load.repair,
    simulation,
    timings,
    before,
    after,
    history: produced,
    output: { bytes: Buffer.byteLength(output, 'utf8'), sha256: sha256(output) },
    validation: { passed: true, method: 'Game.inspectSave(exportSave())' },
    persistCalled: !!saved,
  };
  return { output, report };
}

/* --------------------------------------------------------------------------
 * 3. 性能基准
 * ------------------------------------------------------------------------ */

function stats(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return { min: null, median: null, mean: null, max: null };
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mid = Math.floor(sorted.length / 2);
  return {
    min: round(sorted[0]),
    median: round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2),
    mean: round(sum / sorted.length),
    max: round(sorted[sorted.length - 1]),
  };
}

function environmentInfo() {
  const cpus = os.cpus();
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpuModel: cpus[0]?.model?.trim() || 'unknown',
    cpuCount: cpus.length,
    totalMemoryMiB: round(os.totalmem() / 1024 / 1024, 1),
    rssMiB: mib(process.memoryUsage().rss),
  };
}

/**
 * benchmark 的底层执行器。调用方负责准备 baselineRaw（例如 Game.sandbox() 导出的档）。
 */
export function runBenchmark(runtime, baselineRaw, options = {}) {
  const seconds = options.seconds === undefined ? 900 : Number(options.seconds);
  const rate = options.rate === undefined ? 1 : Number(options.rate);
  const repeat = options.repeat === undefined ? 3 : Number(options.repeat);
  const warmup = options.warmup === undefined ? 1 : Number(options.warmup);
  const seed = options.seed === undefined ? runtime.seed : normalizeSeed(options.seed);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('benchmark seconds 必须是正数');
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error('repeat 必须是 >= 1 的整数');
  if (!Number.isInteger(warmup) || warmup < 0) throw new Error('warmup 必须是 >= 0 的整数');
  if (!Number.isInteger(rate) || rate < 1 || rate > 10) throw new Error('rate 必须是 1–10 的整数');
  if (seed === undefined) throw new Error('benchmark 需要可复现的 seed');

  const start = nowMs();
  const warmups = [];
  for (let i = 0; i < warmup; i++) {
    warmups.push(runSimulation(runtime, baselineRaw, { seconds, rate, seed }).report);
  }
  const samples = [];
  for (let i = 0; i < repeat; i++) {
    samples.push(runSimulation(runtime, baselineRaw, { seconds, rate, seed }).report);
  }

  const metrics = ['importMs', 'simulateMs', 'finalizeMs', 'exportMs', 'validateMs', 'totalMs'];
  const timingStats = {};
  for (const metric of metrics) timingStats[metric] = stats(samples.map((r) => r.timings[metric]));

  const simSeconds = samples.map((r) => r.simulation.simulatedSeconds);
  const medianSimSeconds = stats(simSeconds).median ?? 0;
  const medianSimMs = timingStats.simulateMs.median ?? null;
  const medianTotalMs = timingStats.totalMs.median ?? null;
  const hashes = [...new Set(samples.map((r) => r.output.sha256))];
  const mem = process.memoryUsage();

  return {
    kind: 'gtidle-headless-benchmark',
    generatedAt: new Date().toISOString(),
    environment: environmentInfo(),
    bundle: {
      path: runtime.bundlePath,
      bytes: runtime.bundleBytes,
      version: runtime.version,
      itemCount: runtime.itemCount,
      moduleCount: runtime.moduleCount,
    },
    options: {
      seconds, rate, repeat, warmup, seed,
      fixedNow: runtime.fixedNow,
      fixedNowIso: runtime.fixedNow === null ? null : new Date(runtime.fixedNow).toISOString(),
    },
    boot: runtime.boot,
    baseline: {
      bytes: Buffer.byteLength(baselineRaw, 'utf8'),
      sha256: sha256(baselineRaw),
      summary: summarizeState(JSON.parse(baselineRaw)),
    },
    warmupCount: warmups.length,
    samples,
    aggregate: {
      count: samples.length,
      timingMs: timingStats,
      simulatedSeconds: stats(simSeconds),
      throughput: medianSimMs && medianSimSeconds
        ? {
            simulatedSecondsPerWallSecond: round(medianSimSeconds / (medianSimMs / 1000), 2),
            wallMsPerSimulatedHour: round(medianSimMs / (medianSimSeconds / 3600), 2),
          }
        : null,
      fullCycleThroughput: medianTotalMs && medianSimSeconds
        ? {
            simulatedSecondsPerWallSecond: round(medianSimSeconds / (medianTotalMs / 1000), 2),
            wallMsPerSimulatedHour: round(medianTotalMs / (medianSimSeconds / 3600), 2),
          }
        : null,
    },
    deterministic: {
      sameSeedAndClock: true,
      uniqueOutputHashes: hashes.length,
      outputHashes: hashes,
    },
    benchmarkWallMs: round(nowMs() - start),
    memoryMiB: { rss: mib(mem.rss), heapUsed: mib(mem.heapUsed), heapTotal: mib(mem.heapTotal), external: mib(mem.external) },
  };
}

/* --------------------------------------------------------------------------
 * 4. 命令行
 * ------------------------------------------------------------------------ */

const BOOLEAN_OPTIONS = new Set(['repair', 'json', 'quiet', 'help']);
const VALUE_OPTIONS = new Set(['seconds', 'rate', 'out', 'report', 'bundle', 'seed', 'now', 'repeat', 'warmup']);

function parseCli(argv) {
  const positionals = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h') { options.help = true; continue; }
    if (!arg.startsWith('--')) { positionals.push(arg); continue; }
    let keyValue = arg.slice(2);
    let inline;
    const eq = keyValue.indexOf('=');
    if (eq >= 0) { inline = keyValue.slice(eq + 1); keyValue = keyValue.slice(0, eq); }
    if (BOOLEAN_OPTIONS.has(keyValue)) {
      if (inline !== undefined) throw new Error('选项 --' + keyValue + ' 不需要值');
      options[keyValue] = true;
    } else if (VALUE_OPTIONS.has(keyValue)) {
      if (inline !== undefined) options[keyValue] = inline;
      else {
        if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('选项 --' + keyValue + ' 缺少值');
        options[keyValue] = argv[++i];
      }
    } else {
      throw new Error('未知选项 --' + keyValue);
    }
  }
  return { positionals, options };
}

function numberOption(value, name, fallback) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('--' + name + ' 必须是数字');
  return n;
}

function defaultSimulatedPath(inputPath) {
  const ext = path.extname(inputPath);
  const base = path.basename(inputPath, ext);
  return path.join(path.dirname(inputPath), base + '.simulated' + (ext || '.json'));
}

function writeText(filePath, text) {
  const absolute = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text, 'utf8');
  return absolute;
}

function formatMs(ms) { return ms === null || ms === undefined ? 'n/a' : (ms >= 1000 ? (ms / 1000).toFixed(2) + ' s' : ms.toFixed(1) + ' ms'); }
function formatBytes(n) { return n.toLocaleString('en-US'); }

function printSimulationSummary(report, inputPath, outputPath) {
  const s = report.simulation;
  const t = report.timings;
  console.log('GTIdle 无浏览器模拟完成');
  console.log('  游戏包: v' + (report.bundleVersion || '?') + ' / ' + formatBytes(report.bundleBytes || 0) + ' bytes');
  console.log('  存档: ' + inputPath + ' → ' + outputPath);
  console.log('  设备: ' + report.before.devices + ' 台（active ' + report.before.activeDevices + '）; 容器 ' + report.before.containers + '; 连接 ' + report.before.edges + '; 历史物品种类 ' + report.before.historyDistinct);
  console.log('  推进: 时钟 ' + s.clockSecondsConsumed + ' s → 模拟 ' + s.simulatedSeconds + ' s（advanceTime ' + s.advanceCalls + ' 次; 时间之瓶消耗 ' + s.spentTimeBottleSeconds + ' s; rate ' + s.rateStart + ' → ' + s.rateEnd + '）');
  console.log('  耗时: 导入 ' + formatMs(t.importMs) + ' | 模拟 ' + formatMs(t.simulateMs) + ' | 保存 ' + formatMs(t.finalizeMs) + ' | 导出 ' + formatMs(t.exportMs) + ' | 校验 ' + formatMs(t.validateMs) + ' | 合计 ' + formatMs(t.totalMs));
  if (s.simulateThroughput !== undefined) console.log('  吞吐: ' + s.simulateThroughput + '× 实时');
  if (report.repair.applied) console.log('  修复: 使用 repairSave 修复 ' + report.repair.count + ' 项，耗时 ' + formatMs(report.repair.ms));
  if (report.history.gains.length) console.log('  产物增量: ' + report.history.gains.map((x) => x.id + ' +' + x.delta).join(', '));
  console.log('  输出摘要: ' + report.output.sha256 + ' / ' + formatBytes(report.output.bytes) + ' bytes');
  console.log('  校验: ' + (report.validation.passed ? '通过' : '失败') + '（' + report.validation.method + '）');
}

function printBenchmarkSummary(report) {
  const a = report.aggregate;
  const baseline = report.baseline.summary;
  console.log('GTIdle 无浏览器性能基准 (v' + report.bundle.version + ')');
  console.log('  环境: ' + report.environment.cpuModel + ' × ' + report.environment.cpuCount + ' | ' + report.environment.node + ' | ' + report.environment.platform + '/' + report.environment.arch);
  console.log('  基线: ' + baseline.devices + ' 设备（active ' + baseline.activeDevices + '）/ ' + baseline.containers + ' 容器 / ' + baseline.edges + ' 连接; ' + report.baseline.bytes + ' bytes');
  console.log('  方案: 每样本时钟 ' + report.options.seconds + ' s; 正式 ' + report.options.repeat + ' 次 + 预热 ' + report.options.warmup + ' 次; rate ' + report.options.rate + '; seed ' + report.options.seed + '; 冻结时间 ' + (report.options.fixedNowIso || '否'));
  console.log('  冷启动: ' + formatMs(report.boot.totalMs) + '（读 ' + formatMs(report.boot.readMs) + ' / 解析 ' + formatMs(report.boot.parseMs) + ' / 求值 ' + formatMs(report.boot.evaluateMs) + '）');
  for (const [label, key] of [['导入', 'importMs'], ['模拟', 'simulateMs'], ['保存', 'finalizeMs'], ['导出', 'exportMs'], ['校验', 'validateMs'], ['样本合计', 'totalMs']]) {
    const st = a.timingMs[key];
    console.log('  ' + label + ': 中位 ' + formatMs(st.median) + '（最小 ' + formatMs(st.min) + ' / 最大 ' + formatMs(st.max) + '，均值 ' + formatMs(st.mean) + '）');
  }
  console.log('  模拟模拟秒: 中位 ' + a.simulatedSeconds.median + ' s/样本; 墙钟耗时: 中位 ' + formatMs(a.timingMs.simulateMs.median));
  if (a.throughput) {
    console.log('  纯模拟吞吐: ' + a.throughput.simulatedSecondsPerWallSecond + '× 实时; 每模拟 1 小时墙钟 ' + formatMs(a.throughput.wallMsPerSimulatedHour));
  }
  if (a.fullCycleThroughput) {
    console.log('  含导入/校验/导出整轮吞吐: ' + a.fullCycleThroughput.simulatedSecondsPerWallSecond + '× 实时; 每模拟 1 小时墙钟 ' + formatMs(a.fullCycleThroughput.wallMsPerSimulatedHour));
  }
  console.log('  可复现: ' + (report.deterministic.uniqueOutputHashes === 1 ? '是（' + report.options.repeat + ' 个样本哈希一致）' : '否（' + report.deterministic.uniqueOutputHashes + ' 个不同哈希）'));
  console.log('  进程内存: RSS ' + report.memoryMiB.rss + ' MB / heap ' + report.memoryMiB.heapUsed + ' MB');
  console.log('  基准墙钟合计: ' + formatMs(report.benchmarkWallMs));
}

async function main(argv) {
  if (!argv.length) { console.log(HELP); return; }
  const command = argv[0];
  if (command === 'help' || command === '--help' || command === '-h') { console.log(HELP); return; }
  if (command !== 'simulate' && command !== 'benchmark') throw new Error('未知命令: ' + command + '\n\n' + HELP);
  const { positionals, options } = parseCli(argv.slice(1));
  if (options.help) { console.log(HELP); return; }

  if (command === 'simulate') {
    if (positionals.length !== 1) throw new Error('simulate 需要且只能提供一个存档文件路径');
    if (options.repeat !== undefined || options.warmup !== undefined) throw new Error('simulate 不支持 --repeat/--warmup，请使用 benchmark');
    const inputPath = path.resolve(positionals[0]);
    const raw = fs.readFileSync(inputPath, 'utf8');
    const outputPath = path.resolve(options.out || defaultSimulatedPath(inputPath));
    if (outputPath === inputPath) throw new Error('--out 不能与输入存档相同，以免覆盖原档');
    const seconds = numberOption(options.seconds, 'seconds', 60);
    const rate = numberOption(options.rate, 'rate', 1);
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('--seconds 必须是 >= 0 的数字');
    if (!Number.isInteger(rate) || rate < 1 || rate > 10) throw new Error('--rate 必须是 1–10 的整数');
    const runtime = bootGtIdle({ bundlePath: options.bundle || DEFAULT_BUNDLE_PATH, seed: options.seed, now: options.now });
    if (!options.quiet) process.stderr.write('[simulate] 已启动核心 v' + runtime.version + '；开始导入存档\n');
    let lastPrinted = 0;
    const onProgress = options.quiet ? null : (p) => {
      const t = nowMs();
      if (t - lastPrinted > 5000) {
        lastPrinted = t;
        process.stderr.write('[simulate] 时间 ' + p.clockSecondsConsumed + ' / ' + seconds + ' s; 模拟 ' + p.simulatedSeconds + ' s\n');
      }
    };
    const result = runSimulation(runtime, raw, { seconds, rate, seed: runtime.seed, repair: !!options.repair, onProgress });
    writeText(outputPath, result.output);
    const report = {
      ...result.report,
      bundleVersion: runtime.version,
      bundleBytes: runtime.bundleBytes,
      inputPath,
      outputPath,
    };
    const simReport = report.simulation;
    if (simReport && simReport.ms > 0) {
      report.simulation = { ...simReport, simulateThroughput: round(simReport.simulatedSeconds / (simReport.ms / 1000), 2) };
    }
    if (options.report) {
      const rp = writeText(options.report, JSON.stringify(report, null, 2) + '\n');
      if (!options.quiet) process.stderr.write('[simulate] 报告已写入 ' + rp + '\n');
    }
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else printSimulationSummary(report, inputPath, outputPath);
    return;
  }

  if (options.out !== undefined) throw new Error('benchmark 不写模拟存档，不接受 --out');
  if (positionals.length > 1) throw new Error('benchmark 最多接收一个存档文件路径');
  const seconds = numberOption(options.seconds, 'seconds', 900);
  const rate = numberOption(options.rate, 'rate', 1);
  const repeat = numberOption(options.repeat, 'repeat', 3);
  const warmup = numberOption(options.warmup, 'warmup', 1);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('--seconds 必须是正数');
  if (!Number.isInteger(rate) || rate < 1 || rate > 10) throw new Error('--rate 必须是 1–10 的整数');
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 100) throw new Error('--repeat 必须是 1–100 的整数');
  if (!Number.isInteger(warmup) || warmup < 0 || warmup > 20) throw new Error('--warmup 必须是 0–20 的整数');

  const seed = options.seed === undefined ? 0x5EED1234 : normalizeSeed(options.seed);
  const fixedNow = options.now === undefined ? Date.now() : parseNow(options.now);
  const bundlePath = options.bundle || DEFAULT_BUNDLE_PATH;
  const runtime = bootGtIdle({ bundlePath, seed, now: fixedNow });

  let baselineRaw;
  let source;
  let prepareMs = 0;
  let prepareRepair = null;
  if (positionals.length === 1) {
    source = path.resolve(positionals[0]);
    let raw = fs.readFileSync(source, 'utf8');
    if (options.repair) {
      const r0 = nowMs();
      const rr = runtime.game.repairSave(raw);
      prepareMs = nowMs() - r0;
      prepareRepair = repairInfo(rr, prepareMs);
      raw = rr.raw;
    }
    baselineRaw = raw;
  } else {
    source = 'Game.sandbox()';
    runtime.resetRandom(seed);
    const r0 = nowMs();
    runtime.game.sandbox();
    if (typeof runtime.game.exportSave !== 'function') throw new Error('内置沙盒不可用');
    baselineRaw = runtime.game.exportSave();
    prepareMs = nowMs() - r0;
  }

  // 保证从同一个随机起点开始；runSimulation 每次也会 resetRandom。
  const report = runBenchmark(runtime, baselineRaw, { seconds, rate, repeat, warmup, seed });
  report.source = source;
  report.baseline.prepareMs = round(prepareMs);
  report.baseline.repair = prepareRepair;
  report.bundle.path = path.relative(ROOT, bundlePath) || path.basename(bundlePath);
  if (options.report) {
    const rp = writeText(options.report, JSON.stringify(report, null, 2) + '\n');
    if (!options.quiet) process.stderr.write('[benchmark] 报告已写入 ' + rp + '\n');
  }
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else printBenchmarkSummary(report);
}

if (isMain()) {
  main(process.argv.slice(2)).catch((error) => {
    console.error('错误: ' + (error?.message || error));
    if (process.env.GTIDLE_DEBUG) console.error(error?.stack || error);
    process.exitCode = 1;
  });
}

export { main as _main, stats, historyDeltas };
