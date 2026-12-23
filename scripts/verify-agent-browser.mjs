import { chromium } from 'playwright-core';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL(path, import.meta.url));
const css = read('../../gtidle-multiplayer/public/style.css');
const userscript = read('../dist/gtidle-agent.user.js');
const native = read(process.argv.includes('--local-mp') ? '../dist/gtidle-agent.mp.js' : '../../gtidle-multiplayer/public/gtidle-agent.js');

const call = (id, name = 'save_analyze_power', args = {}, index = 0) =>
  ({ index, id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
function sse(delta, reason = delta.tool_calls ? 'tool_calls' : 'stop', usage) {
  const chunk = JSON.stringify({ choices: [{ delta, finish_reason: reason }] });
  const events = usage ? [chunk, JSON.stringify({ choices: [], usage })] : [chunk];
  return { contentType: 'text/event-stream', body: [...events, '[DONE]'].map(data => `data: ${data}\n\n`).join('') };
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
      buttons: ['.gtag-launch-btn', '[data-act=settings]', '.gtag-send-btn', '.gtag-turn-head'].map(s => rect(s).height),
      heights: [group, ...rows].map(r => r.height),
      gaps: rows.map((r, i) => r.top - (rows[i - 1] ?? group).bottom),
      indent: rows[0].left - group.left,
      overflow: messages.scrollWidth - messages.clientWidth,
    };
  });
  console.log(width + 'px', JSON.stringify(metrics));
  assert.deepEqual(metrics, {
    host: 43, buttons: [24, 28, 32, 24], heights: [24, 24, 24, 24, 24], gaps: [4, 4, 4, 4], indent: 22, overflow: 0,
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
        <main id="app"><div class="topbar"><button class="gtos-launch">GTOS</button></div></main>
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
    await page.goto('http://localhost/');
    assert.equal(await page.evaluate(() => document.characterSet), 'UTF-8');
    assert.equal(await page.evaluate(() => !!window.__GTIDLE_AGENT_WIDGET__), !mp, 'userscript mount guard');
    assert.ok(await page.evaluate(() => window.__GTIDLE_3D_BRIDGE__?.__agentPatched && !!window.__GTIDLE_3D_BRIDGE__.Game.state));
    const panel = page.locator('.gtag-panel'); const action = a => panel.locator(`[data-act=${a}]`).first();
    const role = r => panel.locator(`[data-role=${r}]`);
    if (mp) {assert.equal(await panel.count(),0); await page.evaluate(()=>window.setScope('demo:A'));}
    const open = async()=>{await page.locator('.gtag-launch-btn').click();await page.waitForSelector('[data-role=notes]:enabled');};
    await open();
    assert.equal(await role('max-rounds').count(), 0);
    const send = async (query, reply) => {
      requests.length = 0;
      respond = reply;
      await role('textarea').fill(query);
      await action('send').click();
    };
    await action('close-settings').click(); await role('textarea').fill('超频'); await action('lookup').click();
    await panel.locator('.gtag-notice .gtag-disc-head').first().waitFor({timeout:5000}); assert.equal(requests.length,0);
    await action('settings').click(); await role('notes').fill('*花园只发电'); await role('recall').check();
    await role('api-key').fill('test-only');await action('save-settings').click();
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
    await panel.getByText('测试回答',{exact:true}).waitFor({timeout:5000});
    await expectCost('0.0568');
    assert.doesNotMatch(JSON.stringify(requests), /requestedAt|prompt_cache_hit_tokens/);
    assert.equal(requests.length,3); assert.match(requests[0].messages.at(-1).content,/花园只发电/);
    assert.equal(requests[1].messages.at(-1).role,'tool'); assert.doesNotMatch(JSON.stringify(requests),/test-only/);
    await checkLayout(page, 420);
    await checkLayout(page, 1280);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.ok(await panel.locator('.gtag-head').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.setViewportSize({ width: 1280, height: 800 });
    const sessions = role('session-select');
    const original = await sessions.inputValue();
    await action('new-session').click();
    await expectCost('0.0000');
    const empty = await sessions.inputValue();
    await sessions.selectOption(original);
    await expectCost('0.0568');
    await sessions.selectOption(empty);
    await expectCost('0.0000');
    await action('settings').click();
    page.once('dialog', dialog => dialog.accept());
    await action('del-session').click();
    await expectCost('0.0568');
    await action('close-settings').click();

    await send('溢出恢复', i => {
      if (i === 1) return sse({ tool_calls: [call('before')] });
      if (i === 2) return { contentType: 'text/event-stream', body: 'data: {"error":{"code":"context_window_exceeded"}}\n\n' };
      if (i === 3) return sse({ tool_calls: [call('after')] });
      return sse({ content: '恢复完成' });
    });
    await panel.getByText('恢复完成', { exact: true }).waitFor();
    assert.equal(requests.length, 4);
    const ids = req => req.messages.filter(m => m.role === 'tool').map(m => m.tool_call_id);
    assert.deepEqual(requests.slice(1).map(ids), [['same', 'same', 'before'], ['before'], ['before', 'after']]);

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
    assert.equal(await live.locator('.gtag-process').count(), 162);
    assert.deepEqual(await live.evaluate(el => {
      const last = el.querySelector('.gtag-process:last-child').getBoundingClientRect();
      const status = el.querySelector('.gtag-running-row').getBoundingClientRect();
      return [last.height, status.top - last.bottom, status.height];
    }), [24, 4, 24]);
    final.resolve(sse({ content: '长任务完成' }));
    await panel.getByText('长任务完成', { exact: true }).waitFor();
    assert.equal(requests.length, 82);
    const last = requests.at(-1).messages;
    assert.ok(last.some(m => m.role === 'user' && m.content.includes('本轮检查点') && m.content.includes('长任务')));
    assert.equal(last.at(-1).tool_call_id, 'step81');
    assert.ok(last.at(-2).reasoning_content.endsWith('81'));
    for (const { messages } of requests) {
      const calls = messages.flatMap(m => m.tool_calls?.map(tc => tc.id) ?? []);
      assert.deepEqual(calls, messages.filter(m => m.role === 'tool').map(m => m.tool_call_id));
    }
    console.log('81 tool batches, compacted context, 82 requests, natural stop OK');

    const find = call('find1', 'gtos_execute', { commands: ['find'] });
    await send('截断', () => sse({ content: '未完', tool_calls: [find] }, 'length'));
    await panel.locator('.gtag-notice.error').filter({ hasText: '模型输出长度限制' }).waitFor();
    assert.match(await panel.locator('.gtag-turn-head').last().textContent(), /输出已截断/);
    assert.equal(requests.length, 1);
    assert.equal(await page.evaluate(() => window.executions), 0);

    await action('settings').click();
    await role('auto-ro').uncheck();
    await action('save-settings').click();
    await send('审批中停止', () => sse({ tool_calls: [find, { ...find, id: 'find2', index: 1 }] }));
    await panel.locator('.gtag-approval-card').waitFor();
    await action('stop').click();
    await panel.getByText('已停止本次生成。', { exact: true }).waitFor();
    assert.equal(requests.length, 1);
    assert.equal(await page.evaluate(() => window.executions), 0);

    const delayed = Promise.withResolvers();
    const started = page.waitForRequest('https://api.deepseek.com/chat/completions');
    await send('等待响应', () => delayed.promise);
    const resumed = (await started).postDataJSON().messages;
    assert.ok(resumed.some(m => m.tool_call_id === 'find2' && m.content.includes('执行状态未知')));
    if (mp) {
      await page.evaluate(()=>window.setScope(null)); assert.equal(await panel.count(),0);
      await page.evaluate(()=>window.setScope('demo:B')); await open(); assert.equal(await role('notes').inputValue(),'');
      delayed.resolve(sse({ content: '过期响应' }));
      assert.equal(await panel.locator('.gtag-bubble').count(),0);
      await page.evaluate(()=>window.setScope('demo:A')); await open(); assert.equal(await role('notes').inputValue(),'*花园只发电');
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
    console.log('Peak boundary, live session total, switching, deletion and reload OK');
    assert.deepEqual(errors,[]); await page.close(); console.log(mp?'MP scope switch OK':'Userscript OK');
  }
} finally { await browser.close(); }
