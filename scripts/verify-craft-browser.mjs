// Only local fixtures, disposable browser contexts and in-memory game profiles.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const assets = process.argv.slice(2).find(arg => !arg.startsWith('--')) || '../gtidle-multiplayer/public';
const template = readFileSync(join(assets, 'index.html'), 'utf8')
  .replace(/<script src="(?:mp-client|gtidle-craft)\.js"><\/script>/g, '');
const browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(existsSync),
});

async function checkLayout(page) {
  const panel = page.locator('#gt3d-checklist');
  const find = selector => panel.locator(selector);
  const click = selector => find(selector).first().click();
  const selected = () => find('.ca-heading b').getAttribute('data-gt3d-item');
  const mini = () => click('#gt3d-chk-mini');
  const launch = () => page.locator('#gtidle-craft-launch').click();
  const fill = async value => {
    const query = find('.ca-index input');
    await query.fill(value);
    await query.press('Enter');
  };
  const drag = async (selector, dx, dy) => {
    const box = await find(selector).boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  const inspect = async label => {
    const m = await panel.evaluate(async root => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const get = s => root.querySelector(s);
      const list = get('.ca-list'), grid = get('.ca-grid'), rect = list.getBoundingClientRect();
      const buttons = [...grid.children];
      const style = getComputedStyle(grid);
      const cols = style.gridTemplateColumns.split(' ').length;
      const row = parseFloat(style.gridAutoRows), gap = parseFloat(style.rowGap);
      const capacity = cols * Math.floor((rect.height + gap) / (row + gap));
      const pager = get('.ca-index .ca-pages');
      const [total, current, pages] = pager.textContent.match(/\d+/g).map(Number);
      const box = root.getBoundingClientRect();
      const overflow = [...root.querySelectorAll('.ca-index,.ca-detail,.ca-row,.gt3d-chk-head,.ca-list,.ca-card')].filter(el =>
        el.scrollWidth > el.clientWidth || (el.matches('.ca-index,.ca-list') && el.scrollHeight > el.clientHeight)
      ).map(el => [el.className, el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]);
      return {
        size: [box.width, box.height], cols, capacity, height: rect.height, count: buttons.length,
        scroll: [list.scrollHeight, list.clientHeight, list.scrollTop], total, current, pages, overflow,
        ids: buttons.map(b => b.dataset.gt3dItem),
        fits: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight &&
          pager.getBoundingClientRect().bottom <= rect.top && buttons.every(b => {
            const r = b.getBoundingClientRect();
            return r.top >= rect.top && r.bottom <= rect.bottom && r.left >= rect.left && r.right <= rect.right;
          }),
      };
    });
    const { ids, ...report } = m;
    console.log(label, JSON.stringify(report));
    assert.ok(m.fits && m.capacity > 0 && m.scroll[2] === 0);
    assert.deepEqual(m.overflow, []);
    assert.equal(m.pages, Math.max(1, Math.ceil(m.total / m.capacity)));
    assert.ok(m.current >= 1 && m.current <= m.pages);
    assert.equal(ids.length, Math.min(m.capacity, m.total - (m.current - 1) * m.capacity));
    return m;
  };
  assert.equal(await page.evaluate(() => EDITION.version), '0.13.12');
  assert.deepEqual(await page.evaluate(() => [...document.scripts].filter(s => s.src).map(s => new URL(s.src).pathname)),
    ['/script.bundle.js', '/gtidle-craft.user.js']);
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    ui.dim = 'overworld';
    Game.setDimension(ui.dim);
    Game.discard('plank', 64, ui.dim);
  });
  await launch();
  const initial = await inspect('default');
  assert.deepEqual(initial.size, [960, 670]);
  const next = '[data-items="1"]';
  const pos = await find(next).boundingBox();
  await click(next);
  const second = await inspect('next');
  assert.equal(second.current, 2);
  assert.equal(await selected(), second.ids[0]);
  assert.deepEqual(second.ids, await page.evaluate(n => Catalog.search('').slice(n, n * 2), initial.capacity));
  assert.deepEqual(await find(next).boundingBox(), pos);
  await click('.ca-grid button:last-child');
  const anchor = await selected();
  await mini();
  const small = await inspect('mini');
  assert.deepEqual(small.size, [340, 480]);
  assert.equal(await panel.getAttribute('data-view'), 'atlas');
  assert.ok(small.ids.includes(anchor) && await find('.ca-detail').isVisible());
  await click('button[data-pane=index]');
  assert.ok(await find('.ca-index input').isVisible());
  await mini();
  assert.deepEqual((await inspect('expanded')).ids, second.ids);
  assert.equal(await selected(), anchor);

  await drag('.gt3d-chk-head strong', -250, -20);
  assert.equal((await panel.boundingBox()).x, 1440 - 18 - 960 - 250);
  await drag('.ca-resize', 160, 140);
  const large = await inspect('large');
  assert.deepEqual(large.size, [1120, 810]);
  assert.ok(large.capacity > initial.capacity && large.ids.includes(anchor));
  await page.keyboard.press('Escape');
  await launch();
  assert.deepEqual((await inspect('reopen')).size, large.size);
  await page.reload();
  await launch();
  assert.deepEqual((await inspect('reload')).size, large.size);
  await page.setViewportSize({ width: 1024, height: 700 });
  assert.deepEqual((await inspect('clamp')).size, [1000, 676]);
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.deepEqual((await inspect('restore')).size, large.size);
  await drag('.ca-resize', -500, -500);
  const minimum = await inspect('minimum');
  assert.deepEqual(minimum.size, [760, 420]);
  assert.ok(minimum.capacity < initial.capacity);
  await find('.ca-resize').press('ArrowRight');
  assert.equal((await panel.boundingBox()).width, 780);
  await drag('.ca-resize', 180, 250);
  await panel.evaluate(el => { el.style.fontSize = '22px'; });
  assert.ok((await inspect('font')).capacity < initial.capacity);
  await panel.evaluate(el => { el.style.fontSize = ''; });
  assert.equal((await inspect('font-reset')).capacity, initial.capacity);

  // Send actual touch input through Edge's compositor to test pointer capture.
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const grip = await find('.ca-resize').boundingBox();
  const touch = (type, delta) => session.send('Input.dispatchTouchEvent', { type, touchPoints:
    type === 'touchEnd' ? [] : [{ x: grip.x + 12, y: grip.y + 12 + delta }] });
  await touch('touchStart', 0);
  await touch('touchMove', -80);
  await touch('touchEnd');
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await session.detach();
  assert.deepEqual((await inspect('touch')).size, [960, 590]);
  await drag('.ca-resize', 0, 80);

  await fill('木板');
  await click('.ca-grid [data-gt3d-item=plank]');
  await click('[data-mode=uses]');
  await click('[data-recipes="1"]');
  const cards = () => find('[data-rid]').evaluateAll(nodes => nodes.map(n => n.dataset.rid));
  const pageTwo = await cards();
  assert.equal(pageTwo.length, 4);
  await mini();
  assert.deepEqual(await cards(), pageTwo);
  await click('button[data-pane=index]');
  await click('button[data-pane=detail]');
  await mini();
  assert.deepEqual(await cards(), pageTwo);
  assert.equal((await inspect('recipes-page-2')).current, 1);
  await fill('');
  for (const theme of ['classic', 'ae', 'endfield']) {
    await page.evaluate(theme => { Game.state.settings.uiTheme = theme; applyUITheme(); }, theme);
    assert.equal(await page.locator('html').getAttribute('data-ui-theme'), theme);
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      const regular = await inspect(theme + width);
      assert.deepEqual(regular.size, width === 390 ? [390, 844] : [960, 670]);
      assert.equal(await find('.ca-resize').isVisible(), width > 820);
      await click(next);
      await mini();
      assert.ok(!await find('.ca-resize').isVisible());
      await click('button[data-pane=index]');
      await inspect('mini-' + theme + width);
      await click('.ca-grid button');
      assert.ok(await find('.ca-detail').isVisible());
      await mini();
      await click('[data-filter=all]');
    }
  }
  for (const [width, height] of [[820, 600], [844, 390], [390, 360]]) {
    await page.setViewportSize({ width, height });
    await inspect('short-' + width);
    assert.equal(await find('.ca-resize').isVisible(), width > 820);
    await mini();
    await click('button[data-pane=index]');
    await inspect('mini-short-' + width);
    await mini();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    ui.dim = 'overworld';
    Game.setDimension(ui.dim);
    Game.discard('plank', 64, ui.dim);
  });
  const group = await page.evaluate(() => ITEMS.plank.group);
  await find('.ca-index select').selectOption(group);
  const filtered = await inspect('category');
  assert.equal(filtered.total, await page.evaluate(g => Catalog.search('', g).length, group));
  await mini();
  await click('button[data-pane=index]');
  await fill('zzzz-no-match');
  assert.equal((await inspect('empty')).total, 0);
  await fill('木板');
  await click('[data-filter=ready]');
  const ready = await inspect('ready');
  assert.ok(ready.ids.includes('plank') && ready.current === 1);
  await click('.ca-grid [data-gt3d-item=plank]');
  await click('[data-bookmark-item=plank]');
  await click('[data-bookmark-recipe=plank]');
  await click('[data-rid=plank] [data-n="8"]');
  await mini();
  assert.equal(await find('.ca-index input').inputValue(), '木板');
  assert.equal(await find('.ca-index select').inputValue(), group);
  assert.equal(await find('[data-filter=ready]').getAttribute('aria-pressed'), 'true');
  assert.equal(await selected(), 'plank');
  await mini();
  assert.equal(await find('[data-batch=plank]').inputValue(), '8');
  const count = () => page.evaluate(() => Game.count('plank'));
  const before = await count();
  await click('[data-rid=plank] [data-make]');
  assert.equal(await count(), before + 16);
  console.log('mini craft plank', before, '->', await count());
  await click('button[data-pane=index]');
  for (const filter of ['items', 'recipes']) {
    await click('[data-filter=' + filter + ']');
    assert.deepEqual((await inspect(filter)).ids, ['plank']);
  }
  await click('.ca-grid button');
  await click('[data-rid=plank] [data-plan]');
  assert.equal(await panel.getAttribute('data-view'), 'plan');
  assert.ok(await find('.gt3d-chk-mini-bar').isVisible());
  await drag('.gt3d-chk-head strong', -500, 600);
  const planBox = await panel.boundingBox();
  assert.equal(planBox.x, 6);
  assert.ok(planBox.y + planBox.height <= 900);
  await click('button[data-view=atlas]');
  await inspect('after-plan-drag');
  assert.equal(await selected(), 'plank');
  assert.equal(await find('#gt3d-chk-mini').textContent(), '展开');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
}

async function check(plugins) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error); });
  const html = template.replace('<script src="gtidle-3d.js"></script>', plugins.map(name =>
    '<script src="gtidle-' + name + '.user.js"></script>').join('\n'));
  await page.route('**/*', route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'localhost') return route.abort();
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (!/^\/(images\/)?[\w.-]+$/.test(pathname)) return route.abort();
    const path = join(pathname.endsWith('.user.js') ? 'dist' : assets, pathname);
    return existsSync(path) ? route.fulfill({ path }) : route.abort();
  });
  await page.goto('http://localhost/');
  if (plugins.length === 1 && process.argv.includes('--layout')) {
    await page.locator('#gtidle-craft-launch').waitFor();
    await checkLayout(page);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('OK layout', browser.version());
    return;
  }
  const panel = page.locator('#gt3d-checklist');
  const search = panel.locator('.ca-index input');
  const launch = page.locator('#app .topbar #gtidle-craft-launch');
  const original = page.locator('#catalog-search');
  const key = k => page.keyboard.press(k);
  const grid = () => panel.locator('.ca-grid button').evaluateAll(nodes => nodes.map(n => n.dataset.gt3dItem));
  const marks = () => page.evaluate(() => Game.state.bookmarks);
  const filter = id => panel.locator('[data-filter="' + id + '"]').click();
  const clickNative = selector => page.locator('#app ' + selector).first().evaluate(el => el.click());
  await launch.waitFor();
  assert.equal(await page.evaluate(() => !!window.__GTIDLE_3D_WIDGET__), plugins.includes('3d'));
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    ui.dim = 'overworld';
    Game.setDimension(ui.dim);
    Game.discard('plank', 64, ui.dim);
    selectCatalogItem('plank');
  });
  await original.fill('木板');
  await launch.click();
  await search.waitFor();
  assert.equal(await search.inputValue(), '木板');
  assert.ok((await grid()).includes('plank'));
  assert.equal(await panel.count(), 1);
  if (plugins.length === 1) {
    const craft = panel.locator('[data-rid="plank"] [data-make]');
    const count = () => page.evaluate(() => Game.count('plank'));
    const before = await count();
    await craft.click();
    assert.equal(await count(), before + 2);
    await page.evaluate(() => {
      window.writes = 0;
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (...args) { window.writes++; return write.apply(this, args); };
    });
    const item = '[data-bookmark-item="plank"]', recipe = '[data-bookmark-recipe="plank"]';
    await panel.locator(item).click();
    assert.deepEqual(await marks(), { items: ['plank'], recipes: [] });
    assert.equal(await panel.locator(item).getAttribute('aria-pressed'), 'true');
    await filter('recipes');
    assert.match(await panel.locator('.ca-list').innerText(), /暂无匹配的配方收藏/);
    await filter('items');
    assert.deepEqual(await grid(), ['plank']);
    await panel.locator(recipe).click();
    assert.deepEqual(await marks(), { items: ['plank'], recipes: ['plank'] });
    assert.ok(await page.evaluate(() => window.writes >= 2));
    assert.equal(await page.locator('#app [data-bookmarked-recipe="plank"]').count(), 1);
    assert.equal(await panel.locator(recipe).getAttribute('aria-pressed'), 'true');
    await clickNative(item);
    assert.deepEqual(await marks(), { items: [], recipes: ['plank'] });
    assert.match(await panel.locator('.ca-list').innerText(), /暂无匹配的物品收藏/);
    await filter('recipes');
    assert.deepEqual(await grid(), ['plank']);
    assert.equal(await panel.locator(item).getAttribute('aria-pressed'), 'false');
    await clickNative(recipe);
    assert.deepEqual(await marks(), { items: [], recipes: [] });
    assert.deepEqual(await grid(), []);
    await filter('all');
    await launch.waitFor();
    await page.evaluate(() => {
      window.originalField = document.querySelector('#catalog-search');
      craftView.itemPage = 3;
      craftView.recipePage = 5;
    });
    await search.fill('铁锭');
    assert.deepEqual(await page.evaluate(() => [
      craftView.query, craftView.itemPage, craftView.recipePage,
      window.originalField === document.querySelector('#catalog-search'),
      document.activeElement === document.querySelector('.ca-index input'),
      document.querySelector('#catalog-grid [data-catalog-item]')?.dataset.catalogItem === 'iron',
    ]), ['铁锭', 0, 0, true, true, true]);
    assert.equal(await original.inputValue(), '铁锭');
    const iron = panel.locator('[data-rid="iron"]');
    await iron.locator('[data-machine=order]').click();
    const choose = panel.locator('[data-mchoose-rid=iron]');
    if (await choose.count()) await choose.first().locator('[data-mbtn-act=order]').click();
    await page.locator('#dialog[open]').waitFor();
    assert.match(await page.locator('#dialog h2').innerText(), /添加订单/);
    assert.equal(await page.locator('#factory-order-n').inputValue(), '1');
    await page.locator('#factory-order-confirm').click();
    await page.locator('#dialog[open]').waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => Game.state.devices.some(d =>
      [d.order, ...(d.queue || [])].some(order => order?.recipe === 'iron'))));
    await iron.locator('[data-machine=locate]').click();
    if (await choose.count() && await choose.first().isVisible()) await choose.first().locator('[data-mbtn-act=locate]').click();
    assert.deepEqual(await page.evaluate(() => [ui.tab, ui.factorySub, ui.boardExpanded]), ['factory', '连接', true]);
    await page.evaluate(() => selectCatalogItem('plank'));
    await original.fill('木板');
    assert.equal(await search.inputValue(), '木板');
    assert.deepEqual(await grid(), await page.evaluate(() => Catalog.search('木板')));
    for (const [source, target, final] of [[search, original, '铜'], [original, search, '铁']]) {
      const previous = await target.inputValue();
      await source.evaluate(el => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        el.value = 'pin';
        el.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }));
      });
      assert.equal(await target.inputValue(), previous);
      await source.evaluate((el, final) => {
        el.value = final;
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      }, final);
      assert.equal(await target.inputValue(), final);
    }
    await search.fill('');
    // 0.13.12 renders a separate tinkersPage. Exercise the host's conditional
    // refresh branch with a mounted catalog, then its actual standalone page.
    await page.evaluate(() => { ui.sub = '匠魂'; });
    const recipes = page.locator('#catalog-recipes');
    const previous = await recipes.innerHTML();
    await search.fill('zzzzz-no-results');
    assert.notEqual(await recipes.innerHTML(), previous);
    assert.equal(await recipes.locator('[data-recipe]').count(), 0);
    await page.evaluate(() => render());
    await search.fill('木板');
    assert.equal(await page.evaluate(() => craftView.query), '木板');
    await page.evaluate(() => selectCatalogItem('plank'));
    assert.equal(await original.inputValue(), '木板');
    await clickNative('#catalog-recipes [data-recipe="plank"] .gt3d-add-chk-btn');
    await panel.locator('.gt3d-chk-target').first().waitFor();
    await panel.locator('#gt3d-chk-mini').click();
    assert.equal(await panel.evaluate(el => el.classList.contains('mini')), true);
    await key('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.evaluate(() => document.querySelector('.gtos-launch').closest('.topbar').remove());
    await page.locator('#gtidle-craft-launch.floating').waitFor();
    await page.evaluate(() => render());
    await launch.waitFor();
  } else {
    await key('Escape');
    await key('F9');
    await page.waitForFunction(() => window.__GTIDLE_3D_WIDGET__.open);
    await key('Shift+c');
    await panel.locator('.ca-grid [data-gt3d-item="plank"]').hover();
    await key('u');
    assert.equal(await panel.locator('[data-mode="uses"]').getAttribute('aria-pressed'), 'true');
    await key('r');
    assert.equal(await panel.locator('[data-mode="makes"]').getAttribute('aria-pressed'), 'true');
    await key('Escape');
    await panel.waitFor({ state: 'hidden' });
    assert.ok(await page.evaluate(() => window.__GTIDLE_3D_WIDGET__.open));
    await key('b');
    const cell = page.locator('#gt3d-bag-grid .gt3d-cell.filled').first();
    await cell.hover();
    const lookup = plugins[0] === '3d' ? 'u' : 'r';
    await key(lookup);
    await page.waitForFunction(() => !window.__GTIDLE_3D_WIDGET__.open);
    assert.equal(await page.evaluate(() => craftView.mode), lookup === 'u' ? 'uses' : 'makes');
    await key('F9');
    await page.waitForFunction(() => window.__GTIDLE_3D_WIDGET__.open);
    await page.locator('#gt3d-btn-guide').click();
    const album = page.locator('.ma-album');
    await album.getByText(/黑色为未拥有/).waitFor();
    assert.equal(await album.locator('input,button,select,[tabindex]').count(), 1);
    // Observe an actual inventory change in the disposable sandbox and the next repaint.
    await page.evaluate(() => {
      const context = document.querySelector('.ma-album canvas').getContext('2d');
      window.furnacePixel = () => Array.from(context.getImageData(1345, 1323, 1, 1).data).slice(0, 3).join(',');
      if (window.furnacePixel() === '0,0,0') throw Error('Expected a lit furnace');
      Game.state.devices = Game.state.devices.filter(d => !['furnace', 'autoFurnace'].includes(d.type));
    });
    await page.waitForFunction(() => window.furnacePixel() === '0,0,0');
    await page.evaluate(() => { Game.state.inventory.furnace = 1; });
    await page.waitForFunction(() => window.furnacePixel() !== '0,0,0');
    for (const [width, height] of [[1440, 900], [390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      const rect = await album.locator('canvas').boundingBox();
      assert.ok(rect.width > 0 && rect.height > 0 && rect.x >= 0 && rect.y >= 0 &&
        rect.x + rect.width <= width && rect.y + rect.height <= height);
      assert.equal(await album.locator('canvas').evaluate(el => getComputedStyle(el).objectFit), 'contain');
    }
    await key('Escape');
    await album.waitFor({ state: 'hidden' });
    await page.locator('#gt3d-btn-guide').click();
    await key('F9');
    assert.ok(await album.evaluate(el => el.hidden));
  }
  assert.deepEqual(errors, []);
  console.log('OK', await page.evaluate(() => EDITION.version), plugins.join(' + '));
  await page.close();
}

try {
  for (const plugins of process.argv.includes('--craft-only') || process.argv.includes('--layout') ? [['craft']] : [['craft'], ['craft', '3d'], ['3d', 'craft']]) await check(plugins);
} finally {
  await browser.close();
}
