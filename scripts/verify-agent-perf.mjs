// Run separately from Vitest after build:agent. No game, account or network required.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const script = readFileSync(new URL('../dist/gtidle-agent.user.js', import.meta.url));
const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium',
].find(existsSync);
const fixtures = [
  { name: 'giant', pairs: 5, last: 136, lines: 6 },
  { name: 'tools', pairs: 9, last: 9, lines: 6 },
  { name: 'markdown', pairs: 1, last: 1, lines: 90 },
];
// Revert only the v0.2.11 fold CSS. Keep the same bundle, DOM and visible content.
const baseline = `
  .gtag-disc-body, .gtag-turn-process-wrap {
    content-visibility: visible !important;
    transition: grid-template-rows 180ms cubic-bezier(.4,0,.2,1) !important;
  }`;

async function prepare(page, fixture) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://localhost') return route.abort();
    if (url.pathname === '/agent.user.js') return route.fulfill({ contentType: 'application/javascript', body: script });
    if (url.pathname === '/script.js') return route.fulfill({ contentType: 'application/javascript', body: `
      const modules=["function overclock(){}"];for(const s of modules){}
      const Game={state:{devices:[],containers:[],edges:[]}}, ITEMS={}, ui={dim:'overworld'}, EDITION={version:'test'};
      function runGTOS() {return {text:'ok'}}
    ` });
    if (url.pathname !== '/') return route.abort();
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
      <style>button, input, select { min-height: 43px }</style>
      <main id="app"><div class="topbar"><button class="gtos-launch">GTOS</button></div></main>
      <script src="/script.js"></script><script src="/agent.user.js"></script>` });
  });
  await page.addInitScript(() => {
    window.foldTransitions = 0;
    document.addEventListener('transitionrun', e => {
      if (e.target.matches('.gtag-disc-body, .gtag-turn-process-wrap')) window.foldTransitions++;
    });
    window.gtidle_agent_settings_v1 = JSON.stringify({ apiKey: 'test-only', settingsVersion: 2 });
    window.GM_getValue = k => window[k];
    window.GM_setValue = (k, v) => { window[k] = v; };
    window.GM_xmlhttpRequest = request => {
      let responseText = '';
      window.delta = (delta, done = false) => {
        responseText += 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: done ? 'stop' : null }] }) + '\n\n';
        if (done) responseText += 'data: [DONE]\n\n';
        (done ? request.onload : request.onprogress)({ status: 200, responseText });
      };
      return {};
    };
  });
  await page.goto('http://localhost/');
  await page.locator('.gtag-empty').waitFor({ state: 'attached' });
  await page.evaluate(async ({ pairs, last, lines }) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('gtidle-agent-db-v1');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['messages', 'sessions'], 'readwrite');
    const id = 'perf', now = Date.now() + 1;
    let seq = 0;
    const add = message => tx.objectStore('messages').add({
      ...message, sessionId: id, createdAt: now, seq: ++seq, id: 'm' + seq,
    });
    for (let i = 1; i <= 58; i++) {
      add({ role: 'user', content: '问题' + i });
      for (let k = 0; k < (i === 58 ? last : pairs); k++) {
        const key = i + '-' + k;
        add({ role: 'assistant', reasoning_content: '读取当前生产线电力供给与库存。'.repeat(65), content: '',
          tool_calls: [{ id: key, type: 'function', function: { name: 'save_summary', arguments: JSON.stringify({ i, key }) } }] });
        add({ role: 'tool', tool_call_id: key, tool_name: 'save_summary',
          content: '库存 1000 机器 20 矿石 5000 核算耗电情况。'.repeat(145) });
      }
      add({ role: 'assistant', content: '## 完整答复 ' + i + '\n'
        + '- **生产线** 电力供给与库存，建议检查 `power` 设备用量。\n'.repeat(lines) });
    }
    tx.objectStore('sessions').add({ id, title: id, createdAt: now, updatedAt: now, messageCount: seq });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, fixture);
}

// A user timing mark identifies the renderer thread even when another process
// has long tasks. A tiny layout AFTER the stop mark samples the settled tree.
async function trace(page, cdp, action) {
  const events = [];
  const collect = e => events.push(...e.value);
  cdp.on('Tracing.dataCollected', collect);
  await cdp.send('Tracing.start', {
    categories: 'toplevel,blink.user_timing,devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack',
    transferMode: 'ReportEvents',
  });
  try {
    await page.evaluate(() => performance.mark('perf-start'));
    await action();
    await page.evaluate(() => {
      performance.mark('perf-stop');
      const probe = document.querySelector('main');
      probe.style.width = probe.style.width ? '' : '777px';
      void probe.offsetWidth;
    });
  } finally {
    const complete = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.end');
    await complete;
    cdp.off('Tracing.dataCollected', collect);
  }
  const start = events.find(e => e.name === 'perf-start');
  const end = events.find(e => e.name === 'perf-stop');
  assert.ok(start && end, 'trace markers missing');
  const main = events.filter(e => e.pid === start.pid && e.tid === start.tid && e.ph === 'X' && e.ts >= start.ts);
  const objects = main.find(e => e.name === 'Layout' && e.ts > end.ts)?.args.beginData.totalObjects;
  assert.ok(objects > 0, 'missing settled Layout.beginData.totalObjects');
  const during = name => main.filter(e => e.name === name && e.ts < end.ts);
  const layouts = during('Layout');
  const max = rows => Math.max(0, ...rows.map(e => e.dur)) / 1000;
  const tasks = during('RunTask');
  return {
    maxMs: max(layouts), sumMs: layouts.reduce((n, e) => n + e.dur, 0) / 1000,
    count: layouts.length, objects, prePaintMs: max(during('PrePaint')),
    long: tasks.filter(e => e.dur > 50000).length, taskMs: max(tasks),
    forced: layouts.filter(e => e.args.beginData.stackTrace?.length).length,
  };
}

async function gap(port) {
  return port.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
}

async function measureOpen(page, cdp, fixture, original) {
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.gtag-turn').length === 24);
  if (original) await page.addStyleTag({ content: baseline });
  const port = page.locator('.gtag-messages');
  const { pairs, last, lines } = fixture;
  assert.equal(await port.evaluate(el => el.clientHeight), 0);
  assert.equal(await port.locator('.gtag-turn').last().locator('.gtag-disc-stack > *').count(), 2 * last);
  assert.equal(await port.locator('.gtag-think-body').count(), 23 * pairs + last);
  assert.equal(await port.locator('.gtag-tool-pre').count(), 2 * (23 * pairs + last));
  assert.equal(await port.locator('.gtag-md li').count(), 24 * lines);
  assert.ok((await port.locator('.gtag-tool-pre').last().textContent()).length >= 4000);
  const button = page.locator('.gtag-launch-btn');
  await button.waitFor();
  const metrics = await trace(page, cdp, async () => {
    await button.click();
    await page.waitForTimeout(500); // include panel animation, focus and deferred work
  });
  assert.ok(metrics.count && metrics.sumMs > 0, 'missing opening layouts');
  assert.equal(await page.evaluate(() => window.foldTransitions), 0, 'initial folds must not animate');
  assert.equal(await gap(port), 0);
  assert.equal(await page.locator('.gtag-settings-overlay.open').count(), 0);
  assert.ok(await port.locator('.gtag-turn').last().locator('.gtag-md').evaluate(el => {
    const view = el.closest('.gtag-messages').getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return rect.bottom > view.top && rect.bottom <= view.bottom + 1;
  }));
  return metrics;
}

function median(samples) {
  return Object.fromEntries(Object.keys(samples[0]).map(key => {
    const sorted = samples.map(s => s[key]).sort((a, b) => a - b);
    return [key, +sorted[Math.floor(sorted.length / 2)].toFixed(2)];
  }));
}

function compare(name, control, candidate) {
  const old = median(control), next = median(candidate);
  console.log(name, 'medians (ms, counts)');
  console.table({ original: old, candidate: next });
  if (name === 'markdown') {
    // Visible prose dominates. Expect natural layout work and allow CPU variance.
    assert.ok(next.objects <= old.objects && next.sumMs <= old.sumMs * 1.5 + 15, 'Markdown regression');
    return;
  }
  // Tree size is deterministic. Relative time budgets tolerate host load;
  // the positive control must actually pay for the collapsed descendants.
  assert.ok(old.objects > 10000, 'baseline did not exercise the expensive path');
  assert.ok(next.objects < old.objects * 0.45, 'collapsed subtrees still laid out');
  assert.ok(next.maxMs < old.maxMs * 0.4 && next.sumMs < old.sumMs * 0.5, 'insufficient layout reduction');
  assert.ok(next.count <= old.count * 1.5 + 5, 'excess layout passes');
  assert.equal(next.long, 0, 'long task on typical open');
}

async function checkFolds(page, cdp) {
  const port = page.locator('.gtag-messages');
  const turn = port.locator('.gtag-turn').last();
  const wrap = turn.locator('.gtag-turn-process-wrap');
  const button = turn.locator('.gtag-turn-head');
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await wrap.evaluate(el => getComputedStyle(el).contentVisibility), 'hidden');
  const sample = () => turn.evaluate(async el => {
    const body = el.querySelector('.gtag-turn-process-wrap');
    const heights = [body.offsetHeight];
    el.querySelector('.gtag-turn-head').click();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      heights.push(body.offsetHeight);
    } while (performance.now() - start < 350);
    return heights;
  });
  let opening;
  const expand = await trace(page, cdp, async () => { opening = await sample(); });
  console.log('272-row first expansion', expand);
  assert.equal(expand.long, 0, 'expanding the turn must not lay out all tool bodies');
  assert.equal(opening[0], 0);
  const full = opening.at(-1);
  assert.ok(full > 272 * 24 && opening.some(h => h > 0 && h < full), 'missing expansion frames');
  assert.equal(await gap(port), 0);
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  const detail = turn.locator('.gtag-process').last();
  const body = detail.locator('.gtag-disc-body');
  assert.equal(await body.evaluate(el => getComputedStyle(el).contentVisibility), 'hidden');
  await detail.locator('.gtag-disc-head').click();
  await page.waitForTimeout(300);
  assert.ok(await body.evaluate(el => el.offsetHeight > 0 && getComputedStyle(el).contentVisibility === 'visible'));
  await detail.locator('.gtag-disc-head').click();
  await page.waitForTimeout(300);
  const closing = await sample();
  assert.ok(closing.some(h => h > 0 && h < full), 'missing collapse frames');
  assert.equal(closing.at(-1), 0);
  assert.equal(await gap(port), 0);
  await button.evaluate(async el => {
    el.click();
    await new Promise(resolve => setTimeout(resolve, 70));
    el.click();
  });
  await page.waitForTimeout(300);
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await wrap.evaluate(el => getComputedStyle(el).contentVisibility), 'hidden');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 800 });
  const reduced = await turn.evaluate(el => {
    const body = el.querySelector('.gtag-turn-process-wrap');
    const head = el.querySelector('.gtag-turn-head');
    head.click();
    const height = body.offsetHeight;
    const duration = getComputedStyle(body).transitionDuration;
    head.click();
    return [duration, height > 0, body.offsetHeight];
  });
  assert.deepEqual(reduced, ['0s', true, 0]);
  await page.waitForTimeout(100);
  assert.equal(await gap(port), 0);
}

async function checkStream(page, cdp) {
  const port = page.locator('.gtag-messages');
  await page.locator('[data-role=textarea]').fill('折叠流式更新');
  await page.locator('[data-act=send]').click();
  await page.waitForFunction(() => !!window.delta);
  await page.evaluate(() => window.delta({ reasoning_content: '开始思考。' }));
  const row = port.locator('.gtag-live .gtag-process');
  const body = row.locator('.gtag-think-body');
  await row.locator('.gtag-disc-summary').waitFor();
  await page.waitForTimeout(300);
  const hiddenUpdates = () => trace(page, cdp, async () => {
    await page.evaluate(async () => {
      for (let i = 0; i < 12; i++) {
        window.delta({ reasoning_content: '\n计算机器的电力与库存。'.repeat(400) });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }
    });
  });
  const metrics = await hiddenUpdates();
  console.log('12 hidden reasoning deltas', metrics);
  assert.equal((await body.textContent()).length, 57605);
  assert.equal(metrics.forced, 0, 'hidden deltas forced layout');
  assert.equal(metrics.long, 0);
  assert.equal(await gap(port), 0);
  const toggle = row.locator('.gtag-disc-head');
  await toggle.click();
  await page.waitForTimeout(300);
  assert.equal(await gap(body), 0, 'first reveal follows the live reasoning');
  const reading = await body.evaluate(el => { el.scrollTop = 125; return el.scrollTop; });
  assert.equal(reading, 125);
  await toggle.click();
  await page.waitForTimeout(300);
  await page.evaluate(() => window.delta({ reasoning_content: '新内容' }));
  await toggle.click();
  await page.waitForTimeout(300);
  assert.equal(await body.evaluate(el => el.scrollTop), reading, 'inner reader retains position');
  const group = port.locator('.gtag-live .gtag-process-group > .gtag-disc-head');
  await group.click();
  await page.waitForTimeout(300);
  assert.equal(await group.getAttribute('aria-expanded'), 'false');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await row.locator('.gtag-disc-body').evaluate(el => getComputedStyle(el).contentVisibility), 'hidden');
  const foldedGroup = await hiddenUpdates();
  console.log('12 deltas with open row inside closed group', foldedGroup);
  assert.equal(foldedGroup.forced, 0, 'closed parent forced layout');
  assert.equal(foldedGroup.long, 0);
  assert.equal((await body.textContent()).length, 115208);
  await group.click();
  await page.waitForTimeout(300);
  assert.equal(await body.evaluate(el => el.scrollTop), reading);
  await page.evaluate(() => window.delta({ content: '已结束' }, true));
  await port.locator('.gtag-live').waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(await gap(port), 0);
}

const browser = await chromium.launch({ executablePath, headless: true });
console.log('Chromium', browser.version());
try {
  for (const fixture of fixtures) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await prepare(page, fixture);
    const cdp = await page.context().newCDPSession(page);
    const control = [], candidate = [];
    for (let round = 0; round < 3; round++) {
      for (const original of round % 2 ? [false, true] : [true, false]) {
        (original ? control : candidate).push(await measureOpen(page, cdp, fixture, original));
      }
    }
    compare(fixture.name, control, candidate);
    if (fixture.name === 'giant') await checkFolds(page, cdp);
    if (fixture.name === 'tools') await checkStream(page, cdp);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
