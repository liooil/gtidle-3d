// Local fixture runner. No real player profile, remote scripts or multiplayer server.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const mp = fileURLToPath(new URL('../../gtidle-multiplayer/', import.meta.url));
const publicDir = join(mp, 'public');
const dist = {}, stripped = {};
for (const id of ['gtidle-3d', 'gtos-plus']) {
  dist[id] = readFileSync(new URL('../dist/' + id + '.user.js', import.meta.url), 'utf8');
  stripped[id] = dist[id].replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
  assert.ok(stripped[id] && stripped[id] !== dist[id], 'Invalid userscript header for ' + id);
  assert.doesNotMatch(dist[id], /\bnode:(?:fs|path|child_process)\b|\.tick\s*\(/);
}
assert.doesNotMatch(dist['gtidle-3d'], /GTOS\+|gtosPlus|__GTIDLE_GTOS_PLUS__|#quick-command-form|advancePaid|nativeStarter/);
assert.doesNotMatch(dist['gtos-plus'], /__GTIDLE_3D|gt3d-|@resource|atlas\.png|GtIdle3DWidget/);
assert.doesNotMatch(dist['gtos-plus'], /\.advanceTime\s*\(|advancePaid|stopSpeed|停止加速/);
assert.match(dist['gtos-plus'], /\.setTimeRate\s*\(/);
const gamePath = process.argv[2] || join(publicDir, 'script.bundle.js');
const assets = process.argv[3] || publicDir;
const script = readFileSync(gamePath);
const hash = createHash('sha256').update(script).digest('hex');
const latest = hash === 'f9b5ee49242d47f842f23fe6e772329d1d0f681084a0d353197a23447df1e15f';
assert.ok(latest || hash === '263e7d0e295fa05bd41ebe17144381b0da781c1388446525ca7cba92e2dc2ac1', 'Unknown GTIdle bundle');
const version = latest ? '0.13.12' : '0.13.11';
console.log('Game', gamePath, hash);
const template = readFileSync(join(publicDir, 'index.html'), 'utf8')
  .replace('<script src="mp-client.js"></script>', '')
  .replace('src="script.bundle.js"', 'src="script.js"');
const launch = {
  headless: true, args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(existsSync),
};
const mv3 = !!process.env.GTOS_MV3;
const browser = mv3 ? null : await chromium.launch(launch);

async function check(mobile, plugins, context) {
  const plus = plugins.includes('gtos-plus'), three = plugins.includes('gtidle-3d');
  const full = !mobile && plugins[0] === 'gtidle-3d' && plus;
  const name = [version, mobile ? 'mobile' : 'desktop', plugins.join(' → '), mv3 ? 'MV3' : ''].join(' ');
  // Keep the standalone crafting plugin's 3D bridge out of GTOS+-only tests.
  const fixture = three ? template : template.replace('<script src="gtidle-craft.js"></script>', '');
  const html = fixture.replace('<script src="gtidle-3d.js"></script>',
    mv3 ? '' : plugins.map(id => '<script src="' + id + '.js"></script>').join('\n'));
  const errors = [];
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const atlas = [];
  page.on('request', req => { if (req.url().includes('atlas.')) atlas.push(req.url()); });
  page.on('pageerror', e => { console.error(e.stack); errors.push(e.message); });
  page.on('console', m => { if (m.type() === 'error') { console.error(m.text()); errors.push(m.text()); } });
  await page.route('**/*', async route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'localhost') return route.abort();
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (pathname === '/script.js') return route.fulfill({ contentType: 'application/javascript', body: script });
    const plugin = pathname.slice(1, -3);
    if (Object.hasOwn(dist, plugin)) return route.fulfill({
      contentType: 'application/javascript', body: (mobile ? stripped : dist)[plugin],
    });
    if (!/^\/(?:images\/|audio\/)?[\w.-]+$/.test(pathname)) return route.abort();
    const path = [assets, publicDir].map(dir => join(dir, pathname)).find(existsSync);
    if (!path) { console.error('Missing fixture', pathname); return route.fulfill({ status: 404 }); }
    return route.fulfill({ path });
  });
  await page.goto('http://localhost/');
  const ready = async () => {
    await page.waitForFunction(({plus, three, mv3}) =>
      (!three || window.__GTIDLE_3D_WIDGET__) && (!plus || window.__GTIDLE_GTOS_PLUS__) &&
      (!mv3 || document.documentElement.dataset.extId), { plus, three, mv3 });
    assert.equal(await page.evaluate(() => EDITION.version), version);
    assert.equal(await page.evaluate(() => !!window.__GTIDLE_3D_BRIDGE__), three);
    assert.equal(await page.evaluate(() => !!window.__GTIDLE_GTOS_PLUS__), plus);
    if (plus) {
      assert.equal(await page.evaluate(() => window.__GTIDLE_GTOS_PLUS__.version), '1.1.1');
      const policy = await page.evaluate(() => {
        const api = window.__GTIDLE_GTOS_PLUS__.commandPolicy;
        return {
          version: api?.version,
          status: api?.classify('status')?.category,
          speed: api?.classify('speed')?.category,
          write: api?.classify('speed 5x')?.category,
          slots: api?.classify('slots d1 wire:eu:in')?.category,
          slotsWrite: api?.classify('slots d1 wire:eu:in 2')?.category,
          legacyIsNull: api?.classify('find') === null,
          malformed: api?.classify('status\ngather forest')?.category,
        };
      });
      assert.deepEqual(policy, { version: 1, status: 'read', speed: 'read', write: 'write', slots: 'read', slotsWrite: 'write', legacyIsNull: true, malformed: 'unknown' });
    }
    assert.equal(await page.locator('.gtos-launch').count(), 1);
    assert.equal(await page.locator('#gt3d-dock + .gtos-launch').count(), +three);
    await page.evaluate(() => {
      window.submitWrites = 0;
      const save = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (window.event?.type === 'submit' && this === localStorage && typeof value === 'string' &&
            value.includes('"timeBottle"') && value.includes('"environment"')) window.submitWrites++;
        return save.call(this, key, value);
      };
      window.addEventListener('submit', () => { window.submitWrites = 0; }, true);
    });
  };
  await ready();
  if (plus && three && !mv3) {
    await page.evaluate(() => { window.firstMount = window.__GTIDLE_GTOS_PLUS__; });
    await page.addScriptTag({ content: dist['gtos-plus'] });
    assert.ok(await page.evaluate(() => window.firstMount === window.__GTIDLE_GTOS_PLUS__));
  }
  const input = page.locator('#quick-command-input');
  const log = page.locator('#quick-command-result > span').filter({ hasText: /^> / }).last();
  const open = async (button = mobile) => {
    if (button) await page.locator('.gtos-launch')[mobile ? 'tap' : 'click']();
    else await page.keyboard.press('Backquote');
    await page.waitForSelector(plus ? '#quick-command-form[data-gtos-plus]' : '#quick-command-form:not([data-gtos-plus])');
    assert.equal(await page.locator('dialog[open]').count(), 1);
    assert.match(await page.locator('#dialog h2').textContent(), plus ? /GTOS\+.*暂停/ : /GTOS(?!\+).*暂停/);
  };
  const command = async (line, expected, fail = false) => {
    await input.fill(line);
    if (mobile) await page.locator('#quick-command-form button').tap();
    else await input.press('Enter');
    if (line === 'quit') {
      await page.waitForSelector('dialog[open] #quick-command-form', { state: 'detached' });
      return;
    }
    const result = await log.textContent();
    if (process.env.VERBOSE) console.log(line, result.slice(0, 140));
    assert.ok(result.startsWith('> ' + line + '\n'), result.slice(0, 200));
    assert.equal(await log.evaluate(el => el.classList.contains('gtos-error')), fail, result);
    if (expected) assert.match(result, expected);
    return result;
  };
  const clock = () => page.evaluate(() => Game.state.environment.elapsed);
  const bottle = () => page.evaluate(() => Game.state.timeBottle);
  const craftWithPanel = async () => {
    const click = mobile ? 'tap' : 'click';
    if (await page.locator('dialog[open] #quick-command-form').count()) await command('quit');
    await page.evaluate(() => {
      Game.sandbox({ powerGrid: false });
      ui.dim = 'overworld';
      Game.setDimension(ui.dim);
      Game.discard('plank', 64, ui.dim);
      render();
    });
    const count = () => page.evaluate(() => Game.count('plank'));
    const before = await count();
    await page.locator('#gt3d-chk-fab')[click]();
    await page.locator('#gt3d-checklist button[data-view="atlas"]')[click]();
    await page.locator('.ca-filters [data-filter="all"]')[click]();
    const search = page.locator('.ca-index input');
    await search.fill('木板');
    await search.press('Enter');
    await page.locator('.ca-list [data-gt3d-item="plank"]')[click]();
    await page.locator('.ca-card[data-rid="plank"] [data-make]')[click]();
    assert.equal(await count(), before + 2);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    console.log(name, 'craft center produced two planks OK');
  };
  // Seed a test balance only in this disposable context. Neither plugin mints credit.
  const seed = seconds => page.evaluate(seconds => {
    Object.assign(Game.state.timeBottle, { seconds, rate: 1 });
  }, seconds);
  // Test driver only. The configuration dialog pauses the wall clock. Give
  // the real engine bounded intervals, checking its own debit and exhaustion.
  const exhaustAtTen = async amount => {
    const t = await clock(), info = await bottle();
    assert.equal(info.seconds, amount);
    await command('speed 10x', /原版倍率 10x/);
    assert.equal((await bottle()).seconds, amount);
    assert.equal(await clock(), t);
    const { spent, simulated } = await page.evaluate(amount => {
      let spent = 0, simulated = 0;
      for (let real = amount / 9; real > 1e-9; real -= 30) {
        const step = Game.advanceTime(Math.min(30, real));
        spent += step.spent;
        simulated += step.simulated;
      }
      Game.save();
      return { spent, simulated };
    }, amount);
    const after = await bottle();
    assert.equal(after.seconds, 0);
    assert.equal(after.rate, 1);
    assert.equal(after.totalOffline, info.totalOffline);
    assert.ok(Math.abs(spent - amount) < 1e-6);
    assert.ok(Math.abs(simulated - amount * 10 / 9) < 1e-6);
    assert.ok(Math.abs((await clock()) - t - simulated) < 1e-6);
    console.log(name, 'native 10x, spent', amount, 'OK');
  };
  if (three) {
    const click = mobile ? 'tap' : 'click';
    await page.locator('#gt3d-chk-fab')[click]();
    await page.locator('#gt3d-checklist button[data-view="atlas"]')[click]();
    await page.locator('.ca-index input').waitFor();
    await page.locator('#gt3d-chk-close')[click]();
    await page.locator('#gt3d-fab')[click]();
    await page.waitForFunction(() => window.__GTIDLE_3D_WIDGET__.open);
    await page.locator('#gt3d-btn-close')[click]();
    await page.waitForFunction(() => !window.__GTIDLE_3D_WIDGET__.open);
    assert.equal(await page.locator('dialog[open]').count(), 0);
  }
  await open();
  const paused = await clock();
  if (!plus) {
    await input.fill('stock');
    await input.press('Enter');
    assert.match(await page.locator('#quick-command-result').textContent(), /stock/);
    await input.fill('collect forest log 2');
    await input.press('Enter');
    assert.ok(await page.locator('#quick-command-result .gtos-error').count());
    await page.waitForTimeout(400);
    assert.equal(await clock(), paused);
    await page.locator('#dialog-cancel').click();
    await page.waitForFunction(t => Game.state.environment.elapsed > t, paused);
    await page.reload();
    await ready();
    await open(!mobile);
    await page.keyboard.press('Escape');
    await craftWithPanel();
    assert.deepEqual(errors, []);
    console.log(name, 'original GTOS, 3D and crafting only OK');
    await page.close();
    return;
  }
  await page.locator('#gtos-help').click();
  assert.match(await log.textContent(), /GTOS\+.*[\s\S]+原版 GTOS/);
  assert.doesNotMatch(await log.textContent(), /\b(wait|clock)\b/);
  await command('status', new RegExp(version + '.*普通'));
  await command('help config', latest ? /target=设备[\s\S]*mode=模式[\s\S]*overclock/ : /config/);
  await command('craft bench', /材料不足/, true);
  await command('wait 10', /实时时钟/, true);
  await command('collect forest log 2', /开局额度消耗 6，剩余 794/);
  assert.equal(await page.evaluate(() => window.submitWrites), 1, 'one save per collect');
  await command('inventory log', /×2/);
  await page.locator('#gtos-prev').click();
  assert.equal(await input.inputValue(), 'inventory log');
  await input.press('ArrowUp');
  assert.equal(await input.inputValue(), 'collect forest log 2');
  await command('collect forest log 4000', /不足|满/, true);
  assert.equal(await page.evaluate(() => window.submitWrites), 0, 'failed command cannot save');
  await command('fees', /794\/800/);
  await command('stock');
  await page.waitForTimeout(600);
  assert.equal(await clock(), paused);
  await command('help speed', /1x.*2x.*5x.*10x.*每额外推进 1 游戏秒耗 1 瓶秒/);
  assert.equal(await page.getByRole('button', {name:'停止加速'}).count(), 0);
  await seed(0);
  await command('speed 2x', /空瓶/, true);
  assert.equal(await page.evaluate(() => window.submitWrites), 0);
  await seed(100);
  await page.evaluate(() => Game.setTimeRate(3));
  await command('speed', /原版倍率 3x.*剩余 100 秒/);
  for (const invalid of ['on','开启','使用','3','4x','6','9','11']) {
    await command('speed ' + invalid, /请指定原版档位/, true);
    assert.equal(await page.evaluate(() => window.submitWrites), 0);
    assert.equal((await bottle()).rate, 3);
  }
  for (const rate of [1,2,5,10]) {
    const before = await bottle(), start = await clock();
    await command('speed ' + rate + 'X', new RegExp('原版倍率 ' + rate + 'x'));
    assert.equal(await page.evaluate(() => window.submitWrites), 1);
    await command('speed ' + rate);
    assert.equal(await page.evaluate(() => window.submitWrites), 0);
    assert.equal((await bottle()).seconds, before.seconds);
    assert.equal((await bottle()).rate, rate);
    assert.equal(await clock(), start);
    // Yield after one 0.25 game-second step. No billing of remaining real time.
    const step = await page.evaluate(() => Game.advanceTime(1, () => false));
    const paid = 0.25 * (rate - 1) / rate;
    assert.ok(Math.abs(step.simulated - 0.25) < 1e-8);
    assert.ok(Math.abs(step.remaining - (1 - 0.25 / rate)) < 1e-8);
    assert.ok(Math.abs(step.spent - paid) < 1e-8);
    assert.ok(Math.abs((await clock()) - start - 0.25) < 1e-8);
    assert.ok(Math.abs(before.seconds - (await bottle()).seconds - paid) < 1e-8);
  }
  await command('speed off', /原版倍率 1x/);
  await seed(600.375);
  await exhaustAtTen(600.375);
  await command('speed 5', /空瓶/, true);
  await command('speed off', /原版倍率 1x/);
  const done = await clock();
  await page.waitForTimeout(400);
  assert.equal(await clock(), done);
  await command('quit');
  await page.waitForFunction(t => Game.state.environment.elapsed > t, done);
  await page.reload();
  await ready();
  await open(!mobile);
  assert.ok(await clock() >= done);
  assert.ok((await bottle()).seconds < 30);
  await command('inventory log', /×2/);
  await command('fees', /794\/800/);
  for (const cmd of ['goal', 'status', 'progress'])
    await command(cmd, /主线 \d+\/34 · 非可选 \d+\/51 · 全节点 \d+\/64/);
  if (latest && !three && process.env.GTOS_SCREENSHOTS)
    await page.locator('#dialog').screenshot({ path: 'docs/assets/gtos-plus-' + (mobile ? 'mobile' : 'desktop') + '.png' });
  await command('help order', /下单|订单|批/);
  await command('give log 3', /沙盒/, true);
  if (!three) {
    await seed(1000);
    const before = await clock();
    await command('speed 5x', /原版倍率 5x/);
    await page.waitForTimeout(400);
    assert.equal((await bottle()).seconds, 1000);
    assert.equal(await clock(), before);
    await page.locator('#dialog-cancel')[mobile ? 'tap' : 'click']();
    await page.waitForFunction(() => Game.state.timeBottle.seconds < 999);
    await open();
    const running = await bottle();
    assert.equal(running.rate, 5);
    assert.ok(Math.abs((await clock()) - before - (1000 - running.seconds) * 5 / 4) < 1e-5);
    await command('speed', /原版倍率 5x/);
    await command('speed off', /原版倍率 1x/);
    const normal = await bottle(), t = await clock();
    await command('quit');
    await page.waitForFunction(start => Game.state.environment.elapsed > start, t);
    await open();
    assert.equal((await bottle()).seconds, normal.seconds);
  }
  if (latest) {
    await command('recipe wirelessChargerUHV', /材料链[\s\S]*原版配方/);
    await command('/build wirelessChargerLV', /没有该建造结构|沙盒/, true);
    for (const tier of ['lv','mv','hv']) await command('recipe transmissionComponent' + tier.toUpperCase(), new RegExp('gtpp_transmission_component_' + tier));
  }
  console.log(name, 'pause, resume, reload, history, rollback, help OK');
  if (full) {
    const start = await clock();
    for (const cmd of ['goal', 'pools', 'plan bench', 'recipe furnace', 'storage inventory', 'space',
      'collect cave stone 7', 'collect cave coal 1', 'collect river gravel 15', 'craft flint 5',
      'craft bench', 'deploy bench', 'craft furnace', 'deploy furnace', 'smelt smoothStone']) await command(cmd);
    await command('fees', /额度 0\/800/);
    await command('gather forest 100', /时间之瓶不足/, true);
    assert.equal(await clock(), start);
    console.log('Ordinary opening credit to first furnace and real-time job OK');
    await page.locator('#dialog-cancel').click();
    await page.evaluate(() => {
      const b = window.__GTIDLE_3D_BRIDGE__;
      b.Game.sandbox({ powerGrid: false });
      for (const item of ['log', 'flint', 'plank', 'stick']) b.Game.discard(item, 64, 'overworld');
      b.Game.suspendTimeBottle();
      b.Game.resumeTimeBottle(b.Game.state.timeBottle.seenAt + 200000);
      b.render();
    });
    await open();
    await command('status', /沙盒/);
    await command('config d7 circuit=2', /配置已更新/);
    await command('info d7', /circuit/);
    await command('power d7', /electric/);
    await command('slots d7');
    await command('storage inventory', /已用/);
    await command('bookmark plank');
    await command('plan sticks', /合成/);
    await command('auto sticks');
    await command('bookmark plank off');
    const t = await clock();
    await command('smelt smoothStone', /已提交/);
    await command('jobs', /smoothStone/);
    assert.equal(await clock(), t);
    await exhaustAtTen(200);
    assert.equal(await page.evaluate(() => Game.state.jobs.length), 0);
    await command('speed off', /原版倍率 1x/);
    await command('unload furnace', /smoothStone/);
    const time = await clock();
    const orderState = () => page.evaluate(() => {
      const game = window.__GTIDLE_3D_BRIDGE__.Game;
      const { order, itemBuffer } = game.state.devices.find(d => d.type === 'furnace');
      return { order, itemBuffer, stone: game.count('stone') };
    });
    const beforeOrder = await orderState();
    await command('process furnace smoothStone 999', /缺|满|超过|空间|批/, true);
    assert.deepEqual(await orderState(), beforeOrder);
    await command('process furnace smoothStone 2', /已下单/);
    await command('jobs', /smoothStone/);
    assert.equal(await clock(), time);
    console.log('Real-time smelt, bottle debit, unload, process OK');
    if (latest) {
      const chargers = ['LV','MV','HV','EV','IV','LuV','ZPM','UV','UHV'].map(t => 'wirelessCharger' + t);
      const wireless = ['hvMicrowaveTransmitter', ...chargers];
      for (const type of wireless) await command('/build ' + type, /已建造/);
      for (const mode of ['long','local','mixed']) await command('config wirelessChargerHV mode=' + mode, /配置已更新/);
      await command('config wirelessChargerHV mode=fast', /模式/, true);
      await command('info wirelessChargerHV', /mode=mixed/);
      await command('config hvMicrowaveTransmitter target=wirelessChargerHV', /配置已更新/);
      await command('config hvMicrowaveTransmitter target=wirelessChargerLV', /512|目标/, true);
      await command('power hvMicrowaveTransmitter', /送电目标/);
      await command('info hvMicrowaveTransmitter', /送电目标/);
      await command('ports wirelessChargerUHV', /euIn/);
      await command('config hvMicrowaveTransmitter target=off', /配置已更新/);
      await command('info hvMicrowaveTransmitter', /未指定受电设备/);
      await command('/give solderingIronLV 1');
      await command('inventory solderingIronLV', /电量 100000\/100000 EU/);
      await input.fill('config hvMicrowaveTransmitter');
      await input.press('Enter');
      await page.locator('#wireless-search').waitFor();
      assert.equal(await page.locator('dialog[open]').count(), 1);
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      console.log('Wireless: ten devices, mode/target/ports and native configuration OK');
    } else {
      await command('quit');
    }
    await open();
    await command('/tp overworld');
    for (const cmd of ['bench', 'assemble-pad', 'assemble-rocket', 'deploy-pad', 'deploy-rocket', 'fuel', 'launch']) {
      await command(cmd);
    }
    await seed(100);
    await exhaustAtTen(100);
    await command('quit');
    await page.locator('#victory-continue').click({ timeout: 30000 });
    await page.reload();
    await ready();
    await open();
    await command('space', /已在月面着陆/);
    await command('quit');
    console.log('Sandbox assembly through paid landing, reload OK');
    // Use only known acceptance snapshots, in this temporary browser context.
    const fixture = async (name, seconds) => {
      const raw = readFileSync(join(mp, 'gtos-cli', 'acceptance', 'route18', name + '.json'), 'utf8');
      await page.evaluate(({ raw, seconds }) => {
        const b = window.__GTIDLE_3D_BRIDGE__;
        const s = JSON.parse(raw);
        Object.assign(s.timeBottle, { seconds: seconds ?? s.timeBottle.seconds, seenAt: Date.now(), rate: 1 });
        b.Game.importSave(JSON.stringify(s));
        b.ui.dim = 'overworld';
        b.render();
      }, { raw, seconds });
      await open();
    };
    if (existsSync(join(mp, 'gtos-cli/acceptance/route18/skulls.json'))) {
      await fixture('skulls', 59);
      await command('wither fight tconSteelSword', /时间之瓶不足/, true);
      await command('wither', /idle/);
      await command('speed', /剩余 59 秒/);
      await command('quit');
      await fixture('skulls', 60);
      const beforeFight = await clock();
      await command('wither fight tconSteelSword', /胜利.*反击 5 次[\s\S]*耗瓶 60 秒/);
      assert.equal(await clock(), beforeFight);
      await command('wither claim', /下界之星/);
      await command('wither claim', /没有凋灵/, true);
      await command('inventory netherStar', /×1/);
      await command('quit');
      console.log('Wither: insufficient balance rolled back, five rounds paid, reward only once');
      // Use the original balance, host time steps and the actual speed controls.
      await fixture('flightcone');
      const factoryStart = await clock(), factoryBalance = (await bottle()).seconds;
      const until = async (type = null) => {
        await command('speed 10x', /原版倍率 10x/);
        await page.evaluate(type => {
          for (let i = 0; i < 2000; i++) {
            const machine = type && Game.state.devices.find(d => d.type === type);
            if (type ? !machine.active && !machine.order && Object.values(machine.itemBuffer.out).some(n => n > 0)
                     : Game.state.space.moonLanded) return;
            if (Game.state.timeBottle.rate !== 10) throw Error('Lost 10x during factory test');
            Game.advanceTime(0.1);
          }
          throw Error('Factory did not finish ' + type);
        }, type);
        await command('speed off', /原版倍率 1x/);
        const left = (await bottle()).seconds;
        assert.ok(left > 0 && Math.abs((await clock()) - factoryStart - (factoryBalance - left) * 10 / 9) < 1e-5);
      };
      await command('progress', /主线 31\/34 · 非可选 47\/51/);
      await command('assemble-rocket');
      await command('refill steam12 coal 64');
      await command('config lvBender circuit=1');
      for (const [machine, recipe, batches] of [
        ['lvBender', 'lv_plate_Iron', 3], ['lvBender', 'lv_plate_Bronze', 7],
        ['lvBender', 'lv_plate_Tin', 7], ['lvCompressor', 'lv_upgrade_advancedAlloy', 7],
        ['lvCompressor', 'lv_upgrade_ironBlock', 7], ['lvCompressor', 'lv_upgrade_ironBlock', 2],
      ]) {
        if (recipe === 'lv_upgrade_advancedAlloy') await command('craft mixedMetal 7');
        await command('process ' + machine + ' ' + recipe + ' ' + batches, /已下单/);
        await until(machine);
        await command('unload ' + machine);
      }
      for (const cmd of ['assemble-pad', 'deploy-pad', 'deploy-rocket', 'fuel']) await command(cmd);
      await command('progress', /主线 33\/34 · 非可选 50\/51/);
      await command('launch');
      await command('space', /任务进行中/);
      await until();
      await command('progress', /主线 34\/34 · 非可选 51\/51 · 全节点 52\/64 · 已登月/);
      if (latest && process.env.GTOS_SCREENSHOTS)
        await page.locator('#dialog').screenshot({ path: 'docs/assets/gtos-plus-moon.png' });
      await command('quit');
      await page.locator('#victory-continue').click({ timeout: 45000 });
      await page.reload();
      await ready();
      await open();
      await command('progress', /主线 34\/34 · 非可选 51\/51 · 全节点 52\/64 · 已登月/);
      await command('dim moon', /\* moon/);
      await command('status', /moon/);
      console.log('Ordinary flightcone 31/34 → 34/34, manufacturing, landing, reload, dim moon OK');
    }
  }
  if (!three) {
    await page.evaluate(() => {
      Object.assign(Game.state.tools, { axe: 1 });
      Game.state.settings.gatherTools = { axe: 'axe', pick: 'hand', sword: 'hand', shovel: 'hand', bucket: 'hand' };
      Game.tinkersTools();
      Object.assign(Game.pool('overworld', 'forest'), { item: 'stick', n: 2, hits: 0, work: 0 });
    });
    assert.equal(await page.evaluate(() => actualGatherTool('log')), 'axe');
    await command('collect forest log 1 hand', /点击 3/);
    assert.equal(await page.evaluate(() => Game.state.tools.axe), 1);
    // Keep the last click on logs even if the seek rolled the minimum pool size.
    await page.evaluate(() => { Game.pool('overworld', 'forest').n = 3; });
    await command('gather forest 2', /点击 2/);
    assert.deepEqual(await page.evaluate(() => [
      Game.state.tools.axe, actualGatherTool('log'), Game.pool('overworld', 'forest').work,
    ]), [0, 'hand', 1]);
    console.log(name, 'gather presets, hand override and fallback OK');
    assert.deepEqual(atlas, []);
  } else await craftWithPanel();
  assert.deepEqual(errors, []);
  await page.close();
}
const matrix = mv3 ? [['gtos-plus']] : [
  ['gtos-plus'], ['gtidle-3d'], ['gtos-plus','gtidle-3d'], ['gtidle-3d','gtos-plus'],
];

async function testContext(mobile, plugins) {
  const options = { isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 375, height: 760 } : { width: 1360, height: 900 } };
  if (!mv3) {
    const context = await browser.newContext(options);
    try { await check(mobile, plugins, context); } finally { await context.close(); }
    return;
  }
  // Real unpacked extension, no grant emulation. The marker in ISOLATED
  // verifies the extension actually loaded. The release script runs in MAIN.
  const dir = mkdtempSync(join(tmpdir(), 'gtos-plus-mv3-'));
  try {
    const matches = ['http://localhost/*'];
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      manifest_version: 3, version: '1.1.1', name: 'Local GTOS+ smoke',
      content_scripts: [
        { matches, js: ['marker.js'], world: 'ISOLATED', run_at: 'document_idle' },
        { matches, js: ['gtos-plus.js'], world: 'MAIN', run_at: 'document_idle' },
      ],
    }));
    writeFileSync(join(dir, 'marker.js'), 'document.documentElement.dataset.extId=chrome.runtime.id;');
    writeFileSync(join(dir, 'gtos-plus.js'), dist['gtos-plus']);
    const context = await chromium.launchPersistentContext('', { ...launch, ...options,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [...launch.args, '--disable-extensions-except=' + dir, '--load-extension=' + dir] });
    try { await check(mobile, plugins, context); } finally { await context.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  for (const plugins of matrix) {
    if (process.env.GTOS_ONLY && plugins.join(',') !== process.env.GTOS_ONLY) continue;
    for (const mobile of [false, true]) await testContext(mobile, plugins);
  }
} finally { await browser?.close(); }
