import { checkAgentModes } from './verify-agent-modes.mjs';
import { chromium } from 'playwright-core';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL(path, import.meta.url));
// Opt in only for isolated workspaces without access to the sibling game's CSS.
const mockCss = process.argv.includes('--local-mp') && process.env.GTIDLE_AGENT_MOCK_CSS === '1';
if (mockCss) console.log('Using mock host CSS (43px minimum for controls)');
const css = mockCss ? 'button, select, input { min-height: 43px; }' : read('../../gtidle-multiplayer/public/style.css');
const userscript = read('../dist/gtidle-agent.user.js');
const native = read(process.argv.includes('--local-mp') ? '../dist/gtidle-agent.mp.js' : '../../gtidle-multiplayer/public/gtidle-agent.js');

const call = (id, name = 'save_analyze_power', args = {}, index = 0) =>
  ({ index, id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
function sse(delta, reason = delta.tool_calls ? 'tool_calls' : 'stop', usage) {
  const chunk = JSON.stringify({ choices: [{ delta, finish_reason: reason }] });
  const events = usage ? [chunk, JSON.stringify({ choices: [], usage })] : [chunk];
  if (reason !== null) events.push('[DONE]');
  return { contentType: 'text/event-stream', body: events.map(data => `data: ${data}\n\n`).join('') };
}

const commentary = '我先查看一下基地现在的实时状态，再给出建议。';
const timelineOrder = ['检查基地', commentary, 'save_summary', '分析电源', 'save_analyze_power', 'calc_math', '整理建议', '建议先补足发电。'];
const readTimeline = root => root.locator('.gtag-think-body, .gtag-md, .gtag-tool-call-name').allTextContents();
const timelineTurn = panel => panel.locator('.gtag-turn').filter({ hasText: '接下来应该做什么' });

async function holdStream(page, mp) {
  // route.fulfill delivers the whole body at once. Hold the first response open
  // so we can check actual animation frames between deltas on both transports.
  await page.evaluate(mp => {
    if (mp) {
      const fetch = window.fetch;
      window.fetch = (url, init) => {
        if (url !== 'https://api.deepseek.com/chat/completions') return fetch(url, init);
        window.fetch = fetch;
        return Promise.resolve(new Response(new ReadableStream({
          start(controller) {
            window.pushChunk = (data, done) => {
              controller.enqueue(new TextEncoder().encode(data));
              if (done) controller.close();
            };
          },
        })));
      };
    } else {
      const xhr = window.GM_xmlhttpRequest;
      window.GM_xmlhttpRequest = opts => {
        window.GM_xmlhttpRequest = xhr;
        let responseText = '';
        window.pushChunk = (data, done) => {
          responseText += data;
          (done ? opts.onload : opts.onprogress)({ status: 200, responseText });
        };
        return {};
      };
    }
  }, mp);
  return (delta, done = false, reason = 'tool_calls') => page.evaluate(({ data, done }) => window.pushChunk(data, done), {
    data: sse(delta, done ? reason : null).body, done,
  });
}

async function checkTimeline(page, panel, send, mp) {
  const push = await holdStream(page, mp);
  const finish = Promise.withResolvers();
  await send('接下来应该做什么', i => i === 1 ? sse({
    reasoning_content: '分析电源',
    tool_calls: [call('again'), call('math', 'calc_math', { expressions: ['3+9'] }, 1)],
  }) : finish.promise);
  const live = panel.locator('.gtag-live');
  await page.waitForFunction(() => !!window.pushChunk);
  await push({ reasoning_content: '检查基地' });
  const first = live.locator('.gtag-process').first();
  await first.locator('.gtag-disc-summary').filter({ hasText: '检查基地' }).waitFor();
  assert.deepEqual(await readTimeline(live), timelineOrder.slice(0, 1));
  await first.locator('.gtag-disc-head').click();
  await push({ content: commentary.slice(0, 5) });
  const text = live.locator('.gtag-md');
  await text.filter({ hasText: commentary.slice(0, 5) }).waitFor();
  const node = await text.elementHandle();
  await push({ content: commentary.slice(5) });
  await text.filter({ hasText: commentary }).waitFor();
  assert.deepEqual(await readTimeline(live), timelineOrder.slice(0, 2));
  await push({ tool_calls: [call('again', 'save_summary')] }, true);
  await live.locator('.gtag-tool-call-status').nth(2).filter({ hasText: '字符返回' }).waitFor({ state: 'attached' });
  const replies = root => root.locator('.gtag-tool-call .gtag-tool-pre:last-child').allTextContents();
  const results = await replies(live);
  assert.equal(results.length, 3);
  assert.notEqual(results[0], results[1], 'reused ID has two distinct results');
  assert.match(results[2], /3\+9/);
  assert.deepEqual(await readTimeline(live), timelineOrder.slice(0, 6));
  assert.ok(await node.evaluate(el => el.isConnected), 'commentary survives the step transition');
  assert.equal(await first.locator('.gtag-disc-head').getAttribute('aria-expanded'), 'true');
  assert.equal(await live.locator('[data-streaming]').count(), 0);
  assert.equal(await live.locator('.gtag-process-group').count(), 2);
  assert.ok(await live.evaluate(el => el.lastElementChild.matches('.gtag-running-row')));
  finish.resolve(sse({ reasoning_content: '整理建议', content: '建议先补足发电。' }));
  const turn = timelineTurn(panel);
  const toggle = turn.locator('.gtag-turn-head');
  await toggle.waitFor();
  assert.match(await toggle.textContent(), /已完成，用时/);
  assert.deepEqual(await readTimeline(turn), timelineOrder);
  assert.deepEqual(await replies(turn), results);
  const visible = () => turn.locator('.gtag-md, .gtag-process > .gtag-disc-head').evaluateAll(rows =>
    rows.filter(row => getComputedStyle(row).visibility === 'visible')
      .map(row => row.querySelector('.gtag-disc-title')?.textContent ?? row.textContent));
  const answers = [commentary, timelineOrder.at(-1)];
  assert.deepEqual(await visible(), answers);
  await toggle.click();
  assert.deepEqual(await visible(), ['思考', commentary, '工具调用', '思考', '工具调用 ×2', '思考', answers[1]]);
  const groups = turn.locator('.gtag-process-group');
  assert.equal(await groups.count(), 2);
  await groups.last().locator(':scope > .gtag-disc-head').click();
  assert.deepEqual(await visible(), ['思考', ...answers]);
  await toggle.click();
  assert.deepEqual(await visible(), answers);
  console.log('Streaming reasoning, commentary, two tool batches, final answer and independent folding OK');
}

async function checkLayout(page, width) {
  await page.setViewportSize({ width, height: 800 });
  const turn = page.locator('.gtag-turn');
  const toggle = turn.locator('.gtag-turn-head');
  const group = turn.locator('.gtag-process-group');
  const header = group.locator(':scope > .gtag-disc-head');
  const wrap = turn.locator('.gtag-turn-process-wrap');
  const height = loc => loc.evaluate(el => el.getBoundingClientRect().height);
  const gap = () => turn.evaluate(el => el.querySelector('.gtag-answer').getBoundingClientRect().top
    - el.querySelector('.gtag-turn-header').getBoundingClientRect().bottom);
  assert.equal(await height(wrap), 0);
  assert.equal(await gap(), 12);
  await toggle.click();
  const metrics = await page.evaluate(() => {
    const rect = sel => document.querySelector(sel).getBoundingClientRect();
    const group = rect('.gtag-process-group > .gtag-disc-head');
    const rows = [...document.querySelectorAll('.gtag-process > .gtag-disc-head')].map(el => el.getBoundingClientRect());
    const messages = document.querySelector('.gtag-messages');
    return {
      host: rect('#host-control').height,
      buttons: ['.gtag-launch-btn', '[data-act=sessions]', '.gtag-send-btn', '.gtag-turn-head'].map(s => rect(s).height),
      heights: [group, ...rows].map(r => r.height),
      gaps: rows.map((r, i) => r.top - (rows[i - 1] ?? group).bottom),
      indent: rows[0].left - group.left,
      overflow: messages.scrollWidth - messages.clientWidth,
    };
  });
  console.log(width + 'px', JSON.stringify(metrics));
  assert.deepEqual(metrics, {
    host: 43, buttons: [34, width <= 820 ? 44 : 28, 32, 24], heights: [24, 24, 24, 24, 24], gaps: [4, 4, 4, 4], indent: 22, overflow: 0,
  });
  const detail = group.locator('.gtag-process').nth(1);
  const replies = await group.locator('.gtag-tool-call .gtag-tool-pre:last-child').allTextContents();
  assert.doesNotMatch(replies[0], /3\+9/);
  assert.match(replies[1], /3\+9/);
  await detail.locator('.gtag-disc-head').click();
  assert.ok(await height(detail.locator('.gtag-disc-body')) > 0);
  assert.equal(await detail.evaluate(el => el.querySelector('.gtag-tool-calls-detail').getBoundingClientRect().left
    - el.getBoundingClientRect().left), 22);
  await detail.locator('.gtag-disc-head').click();
  assert.equal(await height(detail), 24);
  await header.click();
  assert.equal(await height(group), 24);
  assert.equal(await detail.evaluate(el => getComputedStyle(el).visibility), 'hidden');
  await header.click();
  assert.equal(await height(group), 136);
  await toggle.click();
  assert.equal(await height(wrap), 0);
  assert.equal(await gap(), 12);
}

// Real object stores, independent fixtures and byte accounting, including shared and repeated Blob references.
async function sessionSnapshot(page, mp, seed = false) {
  return page.evaluate(async ({ mp, seed }) => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('gtidle-agent-db-v1' + (mp ? ':mp:demo:A' : '')));
    const tx = db.transaction(['sessions', 'messages', 'attachments'], seed ? 'readwrite' : 'readonly');
    const sessions = tx.objectStore('sessions');
    const messages = tx.objectStore('messages');
    const attachments = tx.objectStore('attachments');
    if (seed === 'scroll') {
      for (const [id, count] of [['history', 58], ['other', 30]]) {
        const updatedAt = Date.now() + count;
        sessions.add({ id, title: id, createdAt: updatedAt, updatedAt, messageCount: count * 2 });
        for (let i = 1; i <= count; i++) {
          const key = id + '-' + i;
          const row = { sessionId: id, createdAt: updatedAt };
          messages.add({ ...row, id: key, seq: i * 2 - 1, role: 'user', content: key });
          messages.add({ ...row, id: 'answer-' + key, seq: i * 2, role: 'assistant',
            reasoning_content: '分析'.repeat(30), content: '完整答复 ' + key });
        }
      }
    } else if (seed) {
      for (const [id, hours, attachmentIds] of [
        ['oldest', 96, ['private', 'private', 'pair', 'shared']],
        ['older', 48, ['pair']], ['keep', 2, ['shared']],
      ]) {
        const updatedAt = Date.now() - hours * 3600_000;
        const title = id === 'oldest' ? '<旧会话>' + 'W'.repeat(90) : id;
        sessions.add({ id, title, createdAt: updatedAt - 86400_000, updatedAt, messageCount: 1 });
        messages.add({ id: 'msg-' + id, sessionId: id, role: 'user', content: '保留中文🙂' + id, seq: 1, createdAt: updatedAt, attachmentIds });
      }
      for (const [id, length] of [['private', 1024], ['pair', 2048], ['shared', 4096]]) {
        const blob = new Blob([new Uint8Array(length)], { type: 'image/webp' });
        attachments.add({ id, blob, size: 1, width: 1, height: 1, mime: blob.type, createdAt: Date.now() });
      }
    }
    const [s, m, a] = await Promise.all([sessions, messages, attachments].map(store => read(store.getAll())));
    db.close();
    return { sessions: s, messages: m, attachments: a.map(({ blob, ...meta }) => ({ meta, length: blob.size })) };
  }, { mp, seed });
}

function sessionBytes(snapshot) {
  const bytes = record => Buffer.byteLength(JSON.stringify(record));
  return [...snapshot.sessions, ...snapshot.messages].reduce((sum, row) => sum + bytes(row), 0)
    + snapshot.attachments.reduce((sum, { meta, length }) => sum + bytes(meta) + length, 0);
}

async function deleteSelection(page, action, accept = true) {
  const dialog = page.waitForEvent('dialog');
  const click = action('delete-selected').click();
  const warning = await dialog;
  if (accept) await warning.accept();
  else await warning.dismiss();
  await click;
  return warning.message();
}

async function checkCleanup(page, mp, original, open, action, role) {
  const reload = async () => {
    await page.reload();
    if (mp) await page.evaluate(() => window.setScope('demo:A'));
    await open();
    await action('sessions').click();
    await page.waitForSelector('[data-act=cleanup]:enabled');
  };
  const before = await sessionSnapshot(page, mp, true);
  const sessions = role('session-select');
  const total = role('session-total');
  const boxes = page.locator('.gtag-session-row input');
  const all = role('select-all');
  const expectTotal = async snapshot => {
    await page.waitForSelector('[data-act=cleanup]:enabled');
    assert.equal((await total.getAttribute('title')).split(' ')[0], String(sessionBytes(snapshot)));
    assert.match(await total.textContent(), new RegExp('全部 ' + snapshot.sessions.length + ' 个会话 · 约 '));
  };
  await page.setViewportSize({ width: 320, height: 680 });
  await reload();
  await expectTotal(before);
  assert.deepEqual(await sessions.locator('option').allTextContents(), [
    '分析花园电网 · 刚刚', 'keep · 2小时前', 'older · 2天前', '<旧会话>' + 'W'.repeat(90) + ' · 4天前',
  ]);
  await sessions.selectOption('oldest');
  await page.locator('.gtag-session-time').filter({ hasText: '4天前' }).waitFor();
  assert.ok(await page.locator('.gtag-session-picker').evaluate(el => el.scrollWidth <= el.clientWidth));
  await sessions.selectOption('keep');
  await page.locator('.gtag-session-time').filter({ hasText: '2小时前' }).waitFor();
  await role('session-cost').filter({ hasText: '¥0.0000' }).waitFor();
  await action('cleanup').click();
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(node => node.value)), ['oldest', 'older', 'keep', original]);
  assert.match(await page.locator('.gtag-session-row').nth(2).textContent(), /当前 · .*KiB/);
  assert.equal(await action('delete-selected').isDisabled(), true);
  assert.deepEqual(await page.locator('.gtag-head,.gtag-sessions-overlay,.gtag-sessions-card,.gtag-cleanup,.gtag-session-list,.gtag-session-row')
    .evaluateAll(nodes => nodes.filter(el => el.scrollWidth > el.clientWidth).map(el => el.className)), []);
  await all.check();
  assert.equal(await page.locator('.gtag-session-row input:checked').count(), 4);
  await all.uncheck();
  assert.equal(await action('delete-selected').isDisabled(), true);
  await boxes.first().check();
  await action('cancel-cleanup').click();
  await action('cleanup').click();
  assert.equal(await page.locator('.gtag-session-row input:checked').count(), 0);
  await boxes.first().check();
  await boxes.nth(1).check();
  const remaining = {
    sessions: before.sessions.filter(s => [original, 'keep'].includes(s.id)),
    messages: before.messages.filter(m => [original, 'keep'].includes(m.sessionId)),
    attachments: before.attachments.filter(a => a.meta.id === 'shared'),
  };
  const freed = ((sessionBytes(before) - sessionBytes(remaining)) / 1024).toFixed(1) + ' KiB';
  assert.equal(await role('cleanup-summary').textContent(), '已选 2 个 · 预计释放 ' + freed);
  const warning = await deleteSelection(page, action, false);
  assert.match(warning, /永久删除 2 个会话[\s\S]*无法撤销/);
  assert.ok(warning.includes(freed) && !warning.includes('含当前会话'));
  assert.deepEqual(await sessionSnapshot(page, mp), before);
  await deleteSelection(page, action);
  await all.waitFor({ state: 'hidden' });
  await expectTotal(remaining);
  assert.equal(await sessions.inputValue(), 'keep');
  assert.deepEqual(await sessionSnapshot(page, mp), remaining);
  await reload();
  await expectTotal(remaining);
  assert.deepEqual(await sessionSnapshot(page, mp), remaining);
  assert.equal(await sessions.inputValue(), original);
  // Another tab appended a message after the user reviewed the selection.
  await action('cleanup').click();
  await all.check();
  await page.evaluate(mp => new Promise((resolve, reject) => {
    const req = indexedDB.open('gtidle-agent-db-v1' + (mp ? ':mp:demo:A' : ''));
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['sessions', 'messages'], 'readwrite');
      const get = tx.objectStore('sessions').get('keep');
      get.onsuccess = () => {
        tx.objectStore('sessions').put({ ...get.result, messageCount: 2, updatedAt: Date.now() });
        tx.objectStore('messages').add({ id: 'new', sessionId: 'keep', seq: 2, role: 'assistant', content: '新消息', createdAt: Date.now() });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), mp);
  const changed = await sessionSnapshot(page, mp);
  await deleteSelection(page, action);
  await total.filter({ hasText: '会话已发生变化' }).waitFor();
  assert.deepEqual(await sessionSnapshot(page, mp), changed);
  await action('cleanup').click();
  await all.check();
  assert.match(await deleteSelection(page, action), /永久删除 2 个会话（含当前会话）/);
  await all.waitFor({ state: 'hidden' });
  const empty = await sessionSnapshot(page, mp);
  assert.equal(empty.sessions.length, 1);
  assert.equal(empty.sessions[0].title, '新对话');
  assert.deepEqual([empty.messages, empty.attachments], [[], []]);
  await expectTotal(empty);
  await reload();
  assert.equal(await sessions.inputValue(), empty.sessions[0].id);
  await expectTotal(empty);
  const download = page.waitForEvent('download');
  await action('export-json').click();
  const buffer = readFileSync(await (await download).path());
  assert.equal(JSON.parse(buffer).format, 'gtidle-agent-export-v1');
  await role('json-input').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer });
  await page.locator('.gtag-session-title').filter({ hasText: '新对话 (导入)' }).waitFor();
  assert.notEqual(await sessions.inputValue(), empty.sessions[0].id);
  await expectTotal(await sessionSnapshot(page, mp));
  console.log('Relative labels, byte totals, 320px cleanup, shared images, cancellation, multi-delete, stale selection, empty fallback and JSON round trip OK');
}

// The billing tests install page.clock. Wait for a real layout delivery
// before sampling, even when the test clock advances rAF ahead of paint.
async function scrollMetrics(port) {
  return port.evaluate(async el => {
    await new Promise(resolve => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        requestAnimationFrame(resolve);
      });
      observer.observe(el);
    });
    const { scrollTop: top, clientHeight: height, scrollHeight } = el;
    const last = el.querySelector('.gtag-transcript').lastElementChild.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    return { top, height, gap: scrollHeight - top - height, lastVisible: last.bottom > view.top && last.bottom <= view.bottom + 1 };
  });
}

async function expectTail(port) {
  const metrics = await scrollMetrics(port);
  assert.ok(metrics.height > 0 && metrics.top > 0 && Math.abs(metrics.gap) <= 1 && metrics.lastVisible,
    'expected visible tail: ' + JSON.stringify(metrics));
  return metrics.top;
}

async function checkScroll(page, mp, action, role, send) {
  const before = await sessionSnapshot(page, mp, 'scroll');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  if (mp) await page.evaluate(() => window.setScope('demo:A'));
  const port = role('messages');
  const turns = port.locator('.gtag-turn');
  const last = port.getByText('完整答复 history-58', { exact: true });
  await last.waitFor({ state: 'attached' });
  assert.equal(await port.evaluate(el => el.clientHeight), 0);
  if (mp) await page.keyboard.press('F8');
  else await page.locator('.gtag-launch-btn').click();
  await action('open-settings').click();
  await role('api-key').fill('test-only');
  await action('save-key').click();
  await page.keyboard.press('F8');
  const initial = await expectTail(port);
  assert.ok(initial > 3 * (await scrollMetrics(port)).height);
  assert.equal(await turns.count(), 24);
  assert.equal(await port.getByText('history-1', { exact: true }).count(), 0);
  console.log('Hidden history opened at tail', await scrollMetrics(port));

  // Full exports must include turns which have never been mounted.
  await action('sessions').click();
  const download = page.waitForEvent('download');
  await action('export-json').click();
  const bundle = JSON.parse(readFileSync(await (await download).path()));
  assert.equal(bundle.messages.length, 116);
  assert.equal(bundle.messages[0].content, 'history-1');
  await action('close-sessions').click();

  const wheel = async dy => {
    const box = await port.boundingBox();
    await page.mouse.move(box.x + 12, box.y + box.height / 2);
    await page.mouse.wheel(0, dy);
  };
  const up = async () => {
    await wheel(-400);
    await action('to-bottom').waitFor();
    const pos = await scrollMetrics(port);
    assert.ok(pos.gap > 300);
    return pos.top;
  };
  await up();
  await action('close').click();
  await page.keyboard.press('F8');
  await expectTail(port);
  await up();
  await role('session-select').selectOption('other');
  await port.getByText('完整答复 other-30').waitFor();
  await expectTail(port);
  await up();
  await action('new-session').click();
  await port.locator('.gtag-empty').waitFor();
  assert.equal(await action('to-bottom').isVisible(), false);
  await role('session-select').selectOption('history');
  await last.waitFor();
  await expectTail(port);
  await wheel(-12);
  await action('to-bottom').waitFor();
  const nearBottom = await scrollMetrics(port);
  assert.ok(nearBottom.gap > 1 && nearBottom.gap < 24, 'small gesture pauses following');
  await turns.last().locator('.gtag-turn-head').click();
  assert.equal((await scrollMetrics(port)).top, nearBottom.top, 'fold growth leaves reader alone');
  await turns.last().locator('.gtag-turn-head').click();
  await action('to-bottom').click();
  await expectTail(port);

  // Actual wheel at the top, then a click with the button just in view.
  const offset = row => row.evaluate(el => el.getBoundingClientRect().top - el.closest('.gtag-messages').getBoundingClientRect().top);
  const first = await turns.first().elementHandle();
  const topOffset = await offset(first) + (await scrollMetrics(port)).top;
  await wheel(-100000);
  await port.getByText('history-11', { exact: true }).waitFor();
  assert.equal(await turns.count(), 48);
  assert.ok(Math.abs(await offset(first) - topOffset) <= 1, 'wheel prepend preserves anchor');
  const anchor = await turns.first().elementHandle();
  await port.evaluate(el => { el.scrollTop = 10; });
  await scrollMetrics(port);
  const y = await offset(anchor);
  await action('older').click();
  await port.getByText('history-1', { exact: true }).waitFor();
  assert.ok(Math.abs(await offset(anchor) - y) <= 1, 'button prepend preserves anchor');
  assert.equal(await turns.count(), 58);
  assert.ok(await action('older').isDisabled());
  const after = await sessionSnapshot(page, mp);
  assert.deepEqual(after.messages, before.messages);
  assert.deepEqual(after.sessions.filter(s => ['history', 'other'].includes(s.id)),
    before.sessions.filter(s => ['history', 'other'].includes(s.id)));

  await action('to-bottom').click();
  await expectTail(port);
  await turns.last().locator('.gtag-turn-head').click();
  await expectTail(port);
  await turns.last().locator('.gtag-process .gtag-disc-head').click();
  await expectTail(port);
  await turns.last().locator('.gtag-turn-head').click();
  await expectTail(port);
  await action('open-settings').click();
  await role('docked').click();
  await page.keyboard.press('F8');
  await page.setViewportSize({ width: 1000, height: 640 });
  await expectTail(port);
  await action('open-settings').click();
  await role('docked').click();
  await page.keyboard.press('F8');
  await expectTail(port);
  const handle = await page.locator('.gtag-resizer').boundingBox();
  await page.mouse.move(handle.x + handle.width - 1, handle.y + 100);
  await page.mouse.down();
  await page.mouse.move(handle.x - 100, handle.y + 100);
  await page.mouse.up();
  assert.ok((await port.boundingBox()).width > 500);
  const oldTop = await expectTail(port);
  await last.evaluate(async el => {
    const img = new Image();
    el.append(img);
    await new Promise(resolve => requestAnimationFrame(resolve));
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="160"/>');
    await img.decode();
  });
  assert.ok(await expectTail(port) > oldTop + 100);
  await port.locator('.gtag-bubble').evaluateAll(rows => rows.forEach(el => el.style.fontSize = '20px'));
  await expectTail(port);

  await up();
  const push = await holdStream(page, mp);
  await send('滚动验证', () => { throw Error('expected held stream'); });
  await page.waitForFunction(() => !!window.pushChunk);
  const live = port.locator('.gtag-live');
  const start = await expectTail(port);
  const chunk = '连续增长的回答'.repeat(160);
  await push({ content: chunk });
  await live.getByText(chunk, { exact: true }).waitFor();
  assert.ok(await expectTail(port) > start + 300);
  const reading = await up();
  await push({ content: chunk });
  await live.getByText(chunk.repeat(2), { exact: true }).waitFor();
  assert.equal((await scrollMetrics(port)).top, reading, 'stream leaves reader alone');
  await action('to-bottom').click();
  const resumed = await expectTail(port);
  await push({ content: chunk });
  await live.getByText(chunk.repeat(3), { exact: true }).waitFor();
  assert.ok(await expectTail(port) > resumed);
  await up();
  await wheel(100000);
  await action('to-bottom').waitFor({ state: 'hidden' });
  const bottom = await expectTail(port);
  await push({ content: chunk });
  await live.getByText(chunk.repeat(4), { exact: true }).waitFor();
  assert.ok(await expectTail(port) > bottom);
  await up();
  const paused = await offset(live.locator('.gtag-answer'));
  await push({ content: '结束' }, true, 'stop');
  await live.waitFor({ state: 'detached' });
  assert.ok((await scrollMetrics(port)).gap > 300, 'settling does not take over scrolling');
  assert.ok(Math.abs(await offset(turns.last().locator('.gtag-answer')) - paused) <= 1,
    'settling preserves the text being read');
  await action('to-bottom').click();
  await expectTail(port);
  console.log('Reopen, switch, prepend anchors, full export, fold, resize, image, font and streaming scroll ownership OK');
}


// A settled reply must locate immediately. The jump is harmless on its own;
// the regular locate result (or error notice) is the only feedback needed.
async function checkHistoricalNodeChip(page, mp, open, role) {
  const title = '历史定位回归';
  await page.evaluate(async ({ mp, title }) => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open('gtidle-agent-db-v1' + (mp ? ':mp:demo:A' : '')));
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'messages'], 'readwrite');
      const now = Date.now();
      tx.objectStore('sessions').put({ id: 'histchip', title, createdAt: now - 1000, updatedAt: now, messageCount: 2 });
      const messages = tx.objectStore('messages');
      messages.put({ id: 'histchip-u', sessionId: 'histchip', seq: 1, role: 'user', content: '看看旧对话里的编号', createdAt: now - 1000 });
      messages.put({ id: 'histchip-a', sessionId: 'histchip', seq: 2, role: 'assistant', content: '请点 `histNode` 查看。', createdAt: now - 500 });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  }, { mp, title });
  await page.reload();
  if (mp) await page.evaluate(() => window.setScope('demo:A'));
  await page.evaluate(() => {
    Game.state.devices.push({ id: 'histNode', type: 'mvElectrolyzer', dim: 'overworld' });
    Game.node = id => [...Game.state.devices, ...Game.state.containers].find(n => n.id === id);
  });
  await open();
  await role('session-select').selectOption('histchip');
  const chip = page.locator('.gtag-chip-node[data-gtag-node="histNode"]');
  await chip.waitFor();
  await page.evaluate(() => {
    window.__confirmCalls = 0;
    window.confirm = () => { window.__confirmCalls++; return false; };
    window.__locates = [];
    document.addEventListener('gtidle:locate:v1', event => window.__locates.push(JSON.parse(event.detail)));
  });
  await chip.click();
  await page.waitForFunction(() => window.__locates?.length > 0, null, { timeout: 3000 });
  const state = await page.evaluate(() => ({ confirms: window.__confirmCalls, locates: window.__locates.map(request => request.nodeId) }));
  assert.deepEqual(state, { confirms: 0, locates: ['histNode'] });
  console.log('Historical node chip locates without confirmation OK');
}

const exe = process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(existsSync);
const browser = await chromium.launch({executablePath: exe, headless: true});
try {
  for (const mp of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 420, height: 800 }, reducedMotion: 'reduce' });
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    console.log(mp ? 'Testing native MP' : 'Testing userscript');
    const script = mp ? 'script.bundle.js' : 'script.js';
    // Classic lexical globals exercise the bridge probe. MP uses the pre-patched bridge.
    const game = `
      const modules=["function overclock(){}"];for(const s of modules){}
      const Game = {state:{devices:[],containers:[],edges:[]}}, ITEMS = {}, ui = {dim:'overworld'}, EDITION = {version:'test'};
      window.executions = 0;
      function runGTOS() { window.executions++; return {text:'ok'}; }
      if (${mp}) window.__GTIDLE_3D_BRIDGE__ = {__agentPatched:true, Game, ITEMS, ui, EDITION, runGTOS};
    `;
    const requests = [];
    let respond;
    await page.route('**/*', async route => {
      const req = route.request(); const url = new URL(req.url());
      if (url.hostname === 'api.deepseek.com') {
        requests.push(req.postDataJSON());
        return route.fulfill(await respond(requests.length));
      }
      if(url.hostname !== 'localhost') return route.abort();
      const js = body => route.fulfill({ contentType: 'application/javascript; charset=utf-8', body });
      if (url.pathname === '/style.css') return route.fulfill({ contentType: 'text/css; charset=utf-8', body: css });
      if (url.pathname === '/agent.user.js') return js(userscript);
      if (url.pathname === '/gtidle-agent.js') return js(native);
      if (url.pathname === '/mp-client.js') return js('');
      if (url.pathname === '/' + script) return js(game);
      if (url.pathname !== '/') return route.abort();
      // Without a charset Chromium can decode the UTF-8 script as Windows-1252 before main().
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
        <meta charset="utf-8"><link rel="stylesheet" href="/style.css">
        <div id="app"><div class="topbar"><button class="gtos-launch">GTOS</button></div>
        <button data-action="tab" data-id="settings" onclick="this.classList.add('active')">设置</button>
        <main><div class="subtabs"><button data-action="settings-sub" class="active">存档</button></div></main></div>
        <button id="host-control">原版</button><script src="/${script}"></script>
        ${mp ? '<script src="/mp-client.js"></script><script src="/gtidle-agent.js"></script>' : ''}
        <script src="/agent.user.js"></script>` });
    });
    await page.addInitScript(mp => {
      if (!mp) {
        window.gtidle_agent_settings_v1 = JSON.stringify({maxToolRounds: 5, settingsVersion: 2});
        window.GM_getValue = k => window[k];
        window.GM_setValue = (k, v) => { window[k] = v; };
        window.GM_xmlhttpRequest = opts => {
          const xhr = new XMLHttpRequest();
          xhr.open(opts.method, opts.url);
          for (const [k, v] of Object.entries(opts.headers)) xhr.setRequestHeader(k, v);
          xhr.timeout = opts.timeout;
          xhr.onprogress = () => opts.onprogress?.(xhr);
          xhr.onload = () => opts.onload(xhr);
          xhr.onerror = opts.onerror;
          xhr.ontimeout = opts.ontimeout;
          xhr.onabort = opts.onabort;
          xhr.send(opts.data);
          return xhr;
        };
      }
      window.setScope = scope => {
        const ctx = {scope, isActive:()=>window.__GTIDLE_AGENT_MP__===ctx};
        window.__GTIDLE_AGENT_MP__=scope?ctx:undefined; window.dispatchEvent(new Event('gtidle-agent-scope'));
      };
    },mp);
    await page.clock.setFixedTime(new Date('2026-12-23T11:58:00+08:00'));
    await page.goto('http://localhost/');
    assert.equal(await page.evaluate(() => document.characterSet), 'UTF-8');
    assert.equal(await page.evaluate(() => !!window.__GTIDLE_AGENT_WIDGET__), !mp, 'userscript mount guard');
    assert.ok(await page.evaluate(() => window.__GTIDLE_3D_BRIDGE__?.__agentPatched && !!window.__GTIDLE_3D_BRIDGE__.Game.state));
    const panel = page.locator('.gtag-panel'); const action = a => page.locator(`[data-act=${a}]`).first();
    const role = r => page.locator(`[data-role=${r}]`);
    if (mp) {assert.equal(await panel.count(),0); await page.evaluate(()=>window.setScope('demo:A'));}
    const launcher = page.locator('.gtag-launch-btn');
    assert.equal(await launcher.locator('kbd').count(), 0, 'F8 must not be a visible keycap');
    assert.equal((await launcher.innerText()).trim(), 'AI', 'launcher label stays icon + AI');
    assert.match(await launcher.getAttribute('title') ?? '', /F8/, 'F8 belongs in the hover hint');
    assert.equal(await launcher.getAttribute('aria-keyshortcuts'), 'F8');
    const open = async()=>{await page.locator('.gtag-launch-btn').click();await page.waitForSelector('.gtag-panel.open');};
    await open();
    assert.equal(await role('max-rounds').count(), 0);
    await action('close').click();
    await page.keyboard.press('F8');
    await page.waitForSelector('.gtag-panel.open');
    assert.ok(await page.locator('.gtag-panel').evaluate(el => el.classList.contains('open')), 'F8 global hotkey still opens the panel');
    const send = async (query, reply) => {
      requests.length = 0;
      respond = reply;
      await role('textarea').fill(query);
      await action('send').click();
    };
    await role('textarea').fill('超频'); await action('lookup').click();
    await panel.locator('.gtag-notice .gtag-disc-head').first().waitFor({timeout:5000}); assert.equal(requests.length,0);
    await action('open-settings').click(); await role('notes').fill('*花园只发电'); await role('recall').check();
    assert.equal(await role('thinking-select').inputValue(), 'high');
    await checkAgentModes(page, role, mp);
    await action('save-notes').click();
    await role('notes-state').filter({hasText:'已保存'}).waitFor();
    await role('api-key').fill('test-only');await action('save-key').click();
    await page.keyboard.press('F8');
    if (!mp) assert.ok(await page.evaluate(() => !('maxToolRounds' in JSON.parse(window.gtidle_agent_settings_v1))));
    // A provider can reuse the same ID on a later step. Each row must show its own reply.
    const total = role('session-cost');
    const expectCost = value => total.filter({ hasText: `本会话 ¥${value}` }).waitFor();
    await expectCost('0.0000');
    // First request starts at peak and finishes off-peak. Two subsequent steps start off-peak.
    await page.clock.setFixedTime(new Date('2026-12-23T11:59:59+08:00'));
    const usage = { prompt_tokens: 20000, prompt_cache_hit_tokens: 10000, completion_tokens: 1000 };
    await send('分析花园电网', async i => {
      if (i === 1) await page.clock.setFixedTime(new Date('2026-12-23T12:00:00+08:00'));
      if (i === 2) assert.equal(await total.textContent(), '本会话 ¥0.0284');
      if (i > 2) return sse({ content: '测试回答' }, 'stop', usage);
      const tool = i === 1 ? call('same') : call('same', 'calc_math', { expressions: ['3+9'] });
      return sse({ reasoning_content: '检查电网'.repeat(50), tool_calls: [tool] }, 'tool_calls', usage);
    });
    await panel.locator('.gtag-turn').getByText('测试回答', { exact: true }).waitFor();
    await expectCost('0.0568');
    assert.doesNotMatch(JSON.stringify(requests), /requestedAt|prompt_cache_hit_tokens/);
    assert.deepEqual(requests[0].thinking, { type: 'enabled' });
    assert.equal(requests[0].reasoning_effort, 'max');
    assert.equal(requests.length,3); assert.match(requests[0].messages.at(-1).content,/花园只发电/);
    assert.equal(requests[1].messages.at(-1).role,'tool'); assert.doesNotMatch(JSON.stringify(requests),/test-only/);
    await checkLayout(page, 420);
    await checkLayout(page, 1280);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.ok(await panel.locator('.gtag-head').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.setViewportSize({ width: 1280, height: 800 });
    const sessions = role('session-select');
    const original = await sessions.inputValue();
    assert.equal(await sessions.locator('option:checked').textContent(), '分析花园电网 · 刚刚');
    await page.clock.setFixedTime(new Date('2026-12-23T12:01:00+08:00'));
    await sessions.dispatchEvent('pointerdown');
    assert.equal(await sessions.locator('option:checked').textContent(), '分析花园电网 · 1分钟前');
    await action('new-session').click();
    await expectCost('0.0000');
    const empty = await sessions.inputValue();
    await sessions.selectOption(original);
    await expectCost('0.0568');
    await sessions.selectOption(empty);
    await expectCost('0.0000');
    await action('sessions').click();
    await action('cleanup').click();
    await panel.locator(`.gtag-session-row input[value="${empty}"]`).check();
    assert.match(await deleteSelection(page, action), /永久删除 1 个会话（含当前会话）/);
    await expectCost('0.0568');
    assert.equal(await sessions.inputValue(), original);
    await action('close-sessions').click();

    await send('溢出恢复', i => {
      if (i === 1) return sse({ tool_calls: [call('before')] });
      if (i === 2) return { contentType: 'text/event-stream', body: 'data: {"error":{"code":"context_window_exceeded"}}\n\n' };
      if (i === 3) return sse({ tool_calls: [call('after')] });
      return sse({ content: '恢复完成' });
    });
    await panel.locator('.gtag-turn').getByText('恢复完成', { exact: true }).waitFor();
    assert.equal(requests.length, 4);
    const ids = req => req.messages.filter(m => m.role === 'tool').map(m => m.tool_call_id);
    assert.deepEqual(requests.slice(1).map(ids), [['same', 'same', 'before'], ['before'], ['before', 'after']]);

    await checkTimeline(page, panel, send, mp);

    // Cross both the former default and the largest legacy setting within one user task.
    const final = Promise.withResolvers();
    const ready = page.waitForRequest(req => req.url() === 'https://api.deepseek.com/chat/completions'
      && req.postDataJSON().messages.at(-1).tool_call_id === 'step81', { timeout: 30000 });
    await send('长任务', i => {
      if (i <= 81) return sse({ reasoning_content: '核对'.repeat(350) + i, tool_calls: [call('step' + i)] });
      return final.promise;
    });
    await ready;
    const live = panel.locator('.gtag-live');
    await expectTail(role('messages'));
    assert.equal(await live.locator('.gtag-process').count(), 162);
    assert.deepEqual(await live.evaluate(el => {
      const last = el.querySelector('.gtag-process:last-child').getBoundingClientRect();
      const status = el.querySelector('.gtag-running-row').getBoundingClientRect();
      return [last.height, status.top - last.bottom, status.height];
    }), [24, 4, 24]);
    final.resolve(sse({ content: '长任务完成' }));
    await panel.locator('.gtag-turn').getByText('长任务完成', { exact: true }).waitFor();
    assert.equal(requests.length, 82);
    const last = requests.at(-1).messages;
    // 81 steps exceed the old character budget but still fit the model.
    assert.ok(last.some(m => m.role === 'user' && m.content.includes('长任务')));
    assert.deepEqual(ids(requests.at(-1)).filter(id => /^step\d+$/.test(id)),
      Array.from({ length: 81 }, (_, i) => 'step' + (i + 1)));
    assert.equal(last.at(-1).tool_call_id, 'step81');
    assert.ok(last.at(-2).reasoning_content.endsWith('81'));
    for (const { messages } of requests) {
      const calls = messages.flatMap(m => m.tool_calls?.map(tc => tc.id) ?? []);
      assert.deepEqual(calls, messages.filter(m => m.role === 'tool').map(m => m.tool_call_id));
    }
    console.log('81 tool batches retained, 82 requests, natural stop OK');

    const find = call('find1', 'gtos_execute', { commands: ['find'] });
    await send('截断', () => sse({ content: '未完', tool_calls: [find] }, 'length'));
    await panel.locator('.gtag-notice.error').filter({ hasText: '模型输出长度限制' }).waitFor();
    assert.match(await panel.locator('.gtag-turn-head').last().textContent(), /输出已截断/);
    assert.equal(requests.length, 1);
    assert.equal(await page.evaluate(() => window.executions), 0);

    const write = call('pause1', 'gtos_execute', { commands: ['pause d1'] });
    const selectMode = async mode => {
      await action('open-settings').click();
      if (mode === 'full') page.once('dialog', dialog => dialog.accept());
      await role('permission-select').selectOption(mode);
      assert.equal(await role('permission-select').inputValue(), mode);
      await page.keyboard.press('F8');
    };
    const attemptWrite = async mode => {
      await selectMode(mode);
      const done = mode + ' 命令完成';
      await send(mode + ' 暂停', i => i === 1 ? sse({ tool_calls: [write] }) : sse({ content: done }));
      await panel.locator('.gtag-turn').getByText(done, { exact: true }).waitFor();
      assert.equal(requests.length, 2);
      assert.equal(await panel.locator('.gtag-approval-card').count(), 0);
      return JSON.parse(requests[1].messages.at(-1).content);
    };
    if (mp) {
      assert.match((await attemptWrite('full')).error, /联机版 GTOS 仅允许只读/);
      assert.equal(await page.evaluate(() => window.executions), 0);
      await send('联机只读', i => i === 1 ? sse({ tool_calls: [find] }) : sse({ content: '联机查询完成' }));
      await panel.locator('.gtag-turn').getByText('联机查询完成', { exact: true }).waitFor();
      assert.equal(JSON.parse(requests[1].messages.at(-1).content).autoApprovedReadOnly, true);
      assert.equal(await page.evaluate(() => window.executions), 1);
    } else {
      assert.equal((await attemptWrite('readonly')).blocked, true);
      assert.equal(await page.evaluate(() => window.executions), 0);
      const result = await attemptWrite('full');
      assert.equal(result.autoApproved, true);
      assert.ok(result.snapshotId);
      assert.equal(await page.evaluate(() => window.executions), 1);
      await selectMode('workspace');
      // No reasoning in this step. The first visible row must be commentary,
      // followed by the pending batch and its approval, even when stopped.
      const beforeApproval = '先确认一下要执行的修改。';
      await send('审批中停止', () => sse({ content: beforeApproval, tool_calls: [write, { ...find, id: 'find2', index: 1 }] }));
      await panel.locator('.gtag-approval-card').waitFor();
      const interruptedOrder = [beforeApproval, 'gtos_execute', 'gtos_execute'];
      assert.deepEqual(await readTimeline(live), interruptedOrder);
      assert.ok(await live.locator('.gtag-answer + .gtag-turn-process-wrap + .gtag-approval-card').isVisible());
      await action('stop').click();
      await panel.getByText('已停止本次生成。', { exact: true }).waitFor();
      const interrupted = panel.locator('.gtag-turn').last();
      assert.deepEqual(await readTimeline(interrupted), interruptedOrder);
      assert.ok(await interrupted.getByText(beforeApproval, { exact: true }).isVisible());
      assert.match(await interrupted.locator('.gtag-turn-head').textContent(), /已中断/);
      assert.equal(requests.length, 1);
      assert.equal(await page.evaluate(() => window.executions), 1);
    }
    console.log('Settings, thinking and GTOS permission checks OK');

    const delayed = Promise.withResolvers();
    const started = page.waitForRequest('https://api.deepseek.com/chat/completions');
    await send('等待响应', () => delayed.promise);
    const resumed = (await started).postDataJSON().messages;
    if (!mp) assert.ok(resumed.some(m => m.tool_call_id === 'find2' && m.content.includes('执行状态未知')));
    if (mp) {
      await page.evaluate(()=>window.setScope(null)); assert.equal(await panel.count(),0);
      await page.evaluate(()=>window.setScope('demo:B')); await open(); await action('open-settings').click(); await page.waitForSelector('[data-role=notes]:enabled'); assert.equal(await role('notes').inputValue(),'');
      delayed.resolve(sse({ content: '过期响应' }));
      assert.equal(await panel.locator('.gtag-bubble').count(),0);
      await page.evaluate(()=>window.setScope('demo:A')); await open(); await action('open-settings').click(); await page.waitForSelector('[data-role=notes]:enabled'); assert.equal(await role('notes').inputValue(),'*花园只发电');
      assert.equal(await role('key-mask').textContent(),'未配置'); assert.equal(await panel.count(),1);
    } else {
      await action('stop').click();
      await panel.getByText('已停止本次生成。', { exact: true }).waitFor();
      delayed.resolve(sse({ content: '过期响应' }));
      assert.ok(await action('send').isEnabled());
    }
    assert.equal(await panel.getByText('过期响应').count(), 0);
    await page.reload();
    if (mp) await page.evaluate(() => window.setScope('demo:A'));
    await open();
    await expectCost('0.0568');
    assert.deepEqual(await readTimeline(timelineTurn(panel)), timelineOrder, 'saved timeline after reload');
    console.log('Peak boundary, live session total, switching, deletion and reload OK');
    await checkCleanup(page, mp, original, open, action, role);
    await checkScroll(page, mp, action, role, send);
    await checkHistoricalNodeChip(page, mp, open, role);
    assert.deepEqual(errors,[]); await page.close(); console.log(mp?'MP scope switch OK':'Userscript OK');
  }
} finally { await browser.close(); }
