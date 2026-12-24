// Only local fixtures, disposable browser contexts and in-memory game profiles.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const assets = process.argv[2] || '../gtidle-multiplayer/public';
const template = readFileSync(join(assets, 'index.html'), 'utf8').replace('<script src="mp-client.js"></script>', '');
const browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(existsSync),
});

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
    assert.deepEqual(await grid(), await page.evaluate(() => Catalog.search('木板').slice(0, 32)));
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
  for (const plugins of [['craft'], ['craft', '3d'], ['3d', 'craft']]) await check(plugins);
} finally {
  await browser.close();
}
