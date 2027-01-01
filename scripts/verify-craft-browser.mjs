import {checkStarfield} from './verify-craft-starfield.mjs';
import { checkUnified, checkUnifiedManual } from './verify-craft-unified.mjs';
import { checkEcho, seedEcho } from './verify-craft-echo.mjs';
import { checkQuantities } from './verify-craft-quantities.mjs';
import { checkGraph } from './verify-craft-graph.mjs';
import { checkPin } from './verify-craft-pin.mjs';
// Only local fixtures, disposable browser contexts and in-memory game profiles.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Keep old automation from silently running only the default suite.
const verifyQuantities = process.argv.includes('--colors') || process.argv.includes('--quantities') || process.argv.includes('--names');
const assets = process.argv.slice(2).find(arg => !arg.startsWith('--')) || process.env.GTIDLE_LEGACY_PUBLIC;
if (!assets) throw Error('0.13.x only: supply the legacy asset directory or set GTIDLE_LEGACY_PUBLIC');
const template = readFileSync(join(assets, 'index.html'), 'utf8')
  .replace(/<script src="(?:mp-client|gtidle-craft|gtos-plus|gtidle-agent)\.js"><\/script>/g, '');
const launchOptions = {
  headless: true, args: ['--enable-unsafe-swiftshader'],
  executablePath: process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find(existsSync),
};
const browser = await chromium.launch(launchOptions);

async function auditPanel(panel) {
  const problems = await panel.evaluate(root => {
    const issues = [];
    for (const el of root.querySelectorAll('.gt3d-chk-body,.gt3d-chk-sec,.gt3d-chk-step-main,.gt3d-chk-mat,.gt3d-chk-target,.ca-card,.ca-flow,.ca-row,.ca-index,.ca-detail,button')) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility !== 'visible') continue;
      if (el.scrollWidth > el.clientWidth + 1) issues.push(['overflow', el.className, el.outerHTML.slice(0, 100)]);
      if (el.tagName !== 'BUTTON') continue;
      if (!(el.innerText.trim() || el.getAttribute('aria-label'))) issues.push(['name', el.outerHTML.slice(0, 100)]);
      const x = r.left + r.width / 2;
      const clip = el.closest('.ca-detail,.gt3d-chk-body,.gt3d-chk-pick-list')?.getBoundingClientRect();
      // The last card can straddle the viewport. Test a physical pixel inside the visible part.
      const top = Math.max(0, r.top, clip?.top ?? 0);
      const bottom = Math.min(innerHeight, r.bottom, clip?.bottom ?? innerHeight);
      if (bottom - top < 2) continue;
      const y = Math.floor((top + bottom) / 2);
      if (root.querySelector('.gt3d-chk-picker.open') && !el.closest('.gt3d-chk-picker')) continue;
      if (!el.disabled && !el.contains(document.elementFromPoint(x, y))) issues.push(['covered', x, y, clip?.bottom, document.elementFromPoint(x, y)?.outerHTML.slice(0, 100), el.outerHTML.slice(0, 100)]);
    }
    return issues;
  });
  assert.deepEqual(problems, []);
}

async function chooseCategory(panel, group) {
  const button = panel.locator('.ca-group');
  await button.click();
  await panel.getByRole('option', { name: group || '全部分类', exact: true }).click();
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await button.getAttribute('value'), group);
  assert.equal(await button.innerText(), group || '全部分类');
}

async function checkCategoryRow(panel) {
  const button = panel.locator('.ca-group');
  assert.equal(await button.getAttribute('aria-haspopup'), 'listbox');
  await button.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  const report = await panel.evaluate(async root => {
    const row = root.querySelector('.ca-filters');
    const controls = [...row.querySelectorAll('.ca-group,[data-filter]')];
    const list = row.querySelector('[role=listbox]');
    const options = [...list.querySelectorAll('[role=option]')];
    await Promise.all(options.map(option => option.querySelector('img')?.decode()));
    const groups = ['', ...new Set(Object.values(ITEMS).map(i => i.group).filter(Boolean))];
    const fits = el => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
        el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    };
    const icon = el => {
      const image = el.querySelector('span img,span svg');
      return image?.getBoundingClientRect().width >= 16 && (image.src || image.outerHTML);
    };
    const selected = options.filter(o => o.getAttribute('aria-selected') === 'true');
    const rect = row.getBoundingClientRect(), input = root.querySelector('.ca-index input').getBoundingClientRect();
    return {
      groups, values: options.map(o => o.value), labels: options.map(o => o.innerText),
      icons: options.map(icon), current: selected.map(o => o.value), value: controls[0].value,
      trigger: selected.length === 1 && icon(controls[0]) === icon(selected[0]),
      aligned: controls.length === 4 && controls.every((el, i) => el.getBoundingClientRect().top === rect.top &&
        (!i || el.getBoundingClientRect().left >= controls[i - 1].getBoundingClientRect().right)),
      fullWidth: input.width === rect.width && input.bottom <= rect.top,
      fits: [row, list, ...controls, ...options].every(fits),
      forbidden: row.querySelectorAll('[title],[data-tooltip]').length,
    };
  });
  assert.deepEqual(report.values, report.groups);
  assert.deepEqual(report.labels, report.groups.map(g => g || '全部分类'));
  assert.equal(new Set(report.icons.filter(Boolean)).size, report.groups.length);
  assert.deepEqual(report.current, [report.value]);
  assert.ok(report.trigger && report.aligned && report.fullWidth && report.fits && !report.forbidden, JSON.stringify(report));
  await button.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
}

async function checkTooltips(page) {
  const panel = page.locator('#gt3d-checklist');
  const first = s => panel.locator(s).first();
  const click = s => first(s).click();
  const launch = page.locator('#gtidle-craft-launch');
  const tip = page.locator('body > .gtidle-craft-tip');
  const hidden = async () => assert.equal(await tip.count(), 0);
  const search = async query => {
    const field = first('.ca-index input');
    await field.fill(query);
    await field.press('Enter');
  };
  const verify = async (control, pattern) => {
    assert.equal(await page.locator('#item-tooltip').count(), 0);
    assert.equal(await page.locator(':is(#gtidle-craft-launch,.gt3d-add-chk-btn,#gt3d-checklist,#gt3d-checklist *,.gtidle-craft-tip):is([title],[data-tooltip])').count(), 0);
    assert.ok(await control.getAttribute('aria-label'));
    const expected = await control.getAttribute('data-craft-tip');
    assert.match(expected, pattern);
    assert.equal(await tip.count(), 1, expected);
    assert.equal(await tip.textContent(), expected);
    const report = await tip.evaluate(el => {
      const r = el.getBoundingClientRect();
      const hit = () => document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const transparent = getComputedStyle(el).pointerEvents === 'none' && hit() !== el;
      // Temporarily enable hit testing without changing stacking order.
      el.style.pointerEvents = 'auto';
      const onTop = hit() === el;
      el.style.removeProperty('pointer-events');
      return {
        transparent, onTop,
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        fits: el.clientWidth > 0 && el.clientHeight > 0 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
      };
    });
    assert.deepEqual(report, { transparent: true, onTop: true, inside: true, fits: true }, expected);
  };
  const probe = async (selector, pattern, shot) => {
    const control = first(selector);
    await control.hover();
    await verify(control, pattern);
    if (shot && process.env.CRAFT_TIP_SHOTS) await page.screenshot({ path: join(process.env.CRAFT_TIP_SHOTS, shot + '.png') });
    await first('.gt3d-chk-head strong').hover();
    await hidden();
    await control.focus();
    await verify(control, pattern);
    await control.blur();
    await hidden();
  };

  await launch.waitFor();
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    Game.setDimension(ui.dim = 'overworld');
    Game.discard('plank', 64, ui.dim);
  });
  await launch.hover();
  await verify(launch, /Shift\+C/);
  await launch.click();
  await click('button[data-view=plan]');
  await first('#gt3d-chk-qty').fill('128');
  await first('#gt3d-chk-search').fill('木板');
  await click('[data-add-item=plank]');
  await click('button[data-view=atlas]');
  for (const theme of ['classic', 'ae', 'endfield']) {
    await page.evaluate(t => { Game.state.settings.uiTheme = t; applyUITheme(); }, theme);
    assert.equal(await page.locator('html').getAttribute('data-ui-theme'), theme);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const mini of [false, true]) {
        const name = [theme, width, mini ? 'mini' : 'normal'].join('-');
        if (mini) {
          await click('#gt3d-chk-mini');
          await click('button[data-pane=index]');
        }
        await search('沙砾');
        await probe('.ca-group', /^物品分类 · 全部分类$/);
        await click('.ca-group');
        const option = first('.ca-category [role=option][value="工具"]');
        await option.hover();
        await verify(option, /^筛选 · 工具$/);
        await option.focus();
        await verify(option, /^筛选 · 工具$/);
        const menu = await first('.ca-category [role=listbox]').boundingBox(), box = await tip.boundingBox();
        assert.ok(box.y >= menu.y + menu.height || box.y + box.height <= menu.y);
        await page.keyboard.press('Escape');
        assert.equal(await first('.ca-group').getAttribute('aria-expanded'), 'false');
        await probe('[data-filter=manual]', /手工/);
        const gravel = '.ca-grid [data-gt3d-item=gravel]';
        await probe(gravel, /^沙砾 · 持有 \d+$/, name + '-gravel');
        await first(gravel + ' img').hover();
        await verify(first(gravel), /^沙砾 · 持有 \d+$/);
        await search('铁锭');
        assert.equal(await tip.filter({ hasText: '沙砾' }).count(), 0);
        await click('.ca-grid [data-gt3d-item=iron]');
        await probe('[data-back]', /^返回上一物品$/);
        await click('[data-back]');
        await probe('[data-forward]', /^前进下一物品$/);
        await click('[data-forward]');
        await probe('[data-rid=iron] .ca-slot', /需要 .*持有/, name + '-slot');
        await probe('[data-rid=iron] [data-machine=locate]', /^定位机器$/);
        await click('button[data-view=plan]');
        if (!mini) {
          await probe('#gt3d-chk-plan-sel', /切换或管理计划/);
          await probe('#gt3d-chk-pin', /固定此刻的清单需求/);
          await click('#gt3d-chk-plan-sel');
          await first('#gt3d-chk-new').hover();
          await verify(first('#gt3d-chk-new'), /新建计划/);
          await first('#gt3d-chk-ren').focus();
          await verify(first('#gt3d-chk-ren'), /重命名当前计划/);
          await first('#gt3d-chk-del').hover();
          await verify(first('#gt3d-chk-del'), /清空清单/);
          await click('#gt3d-chk-ren');
          await hidden();
          await page.keyboard.press('Escape');
          assert.ok(await panel.isVisible());
        }
        if (await first('[data-section=targets]').getAttribute('aria-expanded') === 'false') await click('[data-section=targets]');
        if (await first('[data-section=materials]').getAttribute('aria-expanded') === 'false') await click('[data-section=materials]');
        await probe('[data-trem=plank]', /移除目标/);
        await probe('.gt3d-chk-mat [data-lookup]', /持有 .*需求/, name + '-material');
        if (name === 'classic-1440-mini') {
          // Force a real list replacement while the material tooltip has keyboard focus.
          const material = first('.gt3d-chk-mat [data-lookup=log]');
          await material.focus();
          const old = await material.elementHandle();
          await page.evaluate(() => Game.discard('log', 1, ui.dim));
          await old.waitForElementState('hidden');
          assert.ok(await material.evaluate(el => el === document.activeElement));
          await verify(material, /持有 .*需求/);
        }
        await click('button[data-view=atlas]');
        if (mini) await click('#gt3d-chk-mini');
        console.log('OK hover + focus, host absent, on top, inside, fits', name);
      }
    }
  }
  const star = first('[data-bookmark-item=iron]');
  await first('[data-mode=makes]').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await star.evaluate(el => document.activeElement === el));
  // Exercise an entire 500 ms inventory refresh without losing keyboard focus.
  await page.waitForTimeout(600);
  assert.ok(await star.evaluate(el => document.activeElement === el));
  await verify(star, /收藏/);
  await page.setViewportSize({ width: 400, height: 844 });
  await tip.waitFor({ state: 'detached' });
  const detail = first('.ca-detail');
  await star.hover();
  await verify(star, /收藏/);
  await detail.evaluate(el => { el.scrollTop = 50; });
  await page.waitForFunction(() => document.querySelector('.ca-detail').scrollTop > 0 && !document.querySelector('.gtidle-craft-tip'));
  await first('.gt3d-chk-head strong').hover();
  await detail.evaluate(el => { el.scrollTop = 0; });
  await star.hover();
  await verify(star, /收藏/);
  await page.keyboard.press('Escape');
  await tip.waitFor({ state: 'detached' });
  await hidden();
  assert.ok(!await panel.isVisible());
  console.log('OK tooltip Tab, resize, scroll, Escape', browser.version());
  if (await page.evaluate(() => !!window.__GTIDLE_3D_WIDGET__)) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press('F9');
    await page.waitForFunction(() => window.__GTIDLE_3D_WIDGET__.open);
    await page.keyboard.press('Shift+c');
    await probe('.ca-grid button', /持有/);
    console.log('OK tooltip over open 3D overlay');
  }
}

async function openPlan(page) {
  await page.locator('#gtidle-craft-launch').click();
  await page.locator('#gt3d-checklist button[data-view=plan]').click();
}

async function checkPlanControls(page) {
  await page.setViewportSize({ width: 651, height: 1167 });
  const panel = page.locator('#gt3d-checklist');
  const find = selector => panel.locator(selector);
  const select = find('#gt3d-chk-plan-sel');
  const create = find('#gt3d-chk-new');
  const choices = find('[role=menuitemradio]');
  const currentId = () => select.evaluate(el => el.value);
  const switchPlan = async id => {
    await select.click();
    await find('[role=menuitemradio][value="' + id + '"]').click();
    assert.equal(await currentId(), id);
    await focused(select);
  };
  const dialog = find('#gt3d-plan-dialog');
  const input = dialog.locator('input');
  const accept = dialog.locator('[data-accept]');
  const cancel = dialog.locator('[data-cancel]');
  const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('gtidle3d.checklists.v1')));
  const focused = async el => assert.ok(await el.evaluate(node => node === document.activeElement), String(el));
  const key = k => page.keyboard.press(k);
  const action = async id => {
    await select.click();
    assert.equal(await select.getAttribute('aria-expanded'), 'true');
    await find('#gt3d-chk-' + id).click();
    assert.equal(await select.getAttribute('aria-expanded'), 'false');
    assert.ok(await dialog.isVisible());
  };
  const selected = async (name, count) => {
    assert.equal(await find('[role=menuitemradio][aria-checked=true]').locator('strong').textContent(), name);
    assert.equal(await find('.gt3d-chk-sel strong').textContent(), name);
    assert.equal(await find('.gt3d-chk-sel span').textContent(), count + ' 项');
    assert.equal(await find('#gt3d-target-count').textContent(), String(count));
  };
  const addTarget = async () => {
    await find('#gt3d-chk-search').fill('木板');
    await find('[data-add-item=plank]').click();
  };
  const reopen = async () => {
    await page.reload();
    await openPlan(page);
  };
  const assertSelectedText = async name => {
    await focused(input);
    assert.deepEqual(await input.evaluate(i => [i.value, i.selectionStart, i.selectionEnd]), [name, 0, name.length]);
  };
  await openPlan(page);
  await page.evaluate(() => {
    for (const method of ['prompt','confirm','alert']) {
      window[method] = () => { throw new Error('Blocked native ' + method); };
    }
  });
  await selected('默认清单', 0);
  const oldId = await currentId();
  await select.click();
  await key('Escape');
  await focused(select);
  assert.equal(await select.getAttribute('aria-expanded'), 'false');
  await select.click();
  await find('#gt3d-chk-search').click();
  assert.equal(await select.getAttribute('aria-expanded'), 'false');
  await focused(find('#gt3d-chk-search'));
  await select.press('ArrowDown');
  await focused(choices.first());
  await key('End');
  await focused(find('#gt3d-chk-del'));
  await key('ArrowLeft');
  await focused(find('#gt3d-chk-ren'));
  await key('Tab');
  await focused(find('#gt3d-chk-pin'));
  assert.equal(await select.getAttribute('aria-expanded'), 'false');
  await key('Shift+Tab');
  await focused(select);
  await key('Space');
  await key('Home');
  await key('ArrowDown');
  await focused(create);
  await key('Enter');
  await assertSelectedText('计划 2');
  await key('Shift+Tab');
  await focused(accept);
  await key('Tab');
  await focused(input);
  await input.fill('草稿');
  await page.waitForTimeout(650);
  await focused(input);
  assert.equal(await input.inputValue(), '草稿');
  await key('Escape');
  await focused(select);
  assert.ok(await panel.isVisible());
  await action('new');
  await page.mouse.click(5, 5);
  await focused(select);
  assert.ok(await dialog.isHidden());
  assert.equal(await choices.count(), 1);
  await action('new');
  await assertSelectedText('计划 2');
  for (const [name, message] of [['   ', /请输入/], [' 默认清单 ', /同名/], ['名'.repeat(33), /32/]]) {
    await input.fill(name);
    await key('Enter');
    assert.match(await dialog.getByRole('alert').textContent(), message);
    assert.ok(await accept.isDisabled());
    assert.ok(await dialog.isVisible());
  }
  await input.fill('名'.repeat(32));
  assert.ok(await accept.isEnabled());
  await cancel.click();
  await action('new');
  await input.dispatchEvent('compositionstart');
  await key('Enter');
  assert.ok(await dialog.isVisible());
  await input.dispatchEvent('compositionend');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.ok(await dialog.isVisible());
  await key('Enter');
  await focused(select);
  await selected('计划 2', 0);
  const newId = await currentId();
  assert.notEqual(newId, oldId);
  assert.equal((await store()).activeId, newId);
  await addTarget();
  await selected('计划 2', 1);
  await switchPlan(oldId);
  await selected('默认清单', 0);
  assert.ok((await store()).plans.every(p => p.deductStock));
  await switchPlan(newId);
  assert.equal(await find('#gt3d-chk-deduct').count(), 0);
  const before = await store();
  await action('ren');
  await assertSelectedText('计划 2');
  await input.fill('不保存');
  await key('Escape');
  await focused(select);
  assert.deepEqual(await store(), before);
  await action('ren');
  const name = '木板'.repeat(16);
  await input.fill('  ' + name + '  ');
  await accept.click();
  await focused(select);
  await selected(name, 1);
  for (const [width, height] of [[390,844],[960,670],[651,1167]]) {
    await page.setViewportSize({ width, height });
    await auditPanel(panel);
    assert.ok(await find('.gt3d-chk-sel').evaluate(el =>
      el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  }
  before.plans[1].name = name;
  assert.deepEqual(await store(), before);
  await action('del');
  await focused(cancel);
  await key('Shift+Tab');
  await focused(accept);
  await key('Tab');
  await focused(cancel);
  assert.equal(await accept.textContent(), '删除计划');
  assert.ok((await dialog.locator('p').textContent()).includes('「' + name + '」含 1 个目标'));
  await cancel.click();
  assert.deepEqual(await store(), before);
  await action('del');
  await accept.click();
  await focused(select);
  await selected('默认清单', 0);
  const remaining = { activeId: oldId, plans: [before.plans[0]] };
  assert.deepEqual(await store(), remaining);
  await reopen();
  assert.equal(await currentId(), oldId);
  assert.equal(await choices.count(), 1);
  await addTarget();
  await find('[data-step-check=plank]').check();
  const populated = await store();
  assert.ok(populated.plans[0].checkedSteps.length);
  await action('del');
  assert.equal(await accept.textContent(), '清空清单');
  assert.match(await dialog.locator('p').textContent(), /默认清单.*1 个目标.*保留/);
  await key('Escape');
  assert.deepEqual(await store(), populated);
  await action('del');
  await accept.click();
  assert.deepEqual(await store(), remaining);
  await reopen();
  await selected('默认清单', 0);
  assert.equal(await currentId(), oldId);
  assert.equal(await find('#gt3d-chk-deduct').count(), 0);
  await action('new');
  await input.fill('  临时计划  ');
  await key('Enter');
  await selected('临时计划', 0);
  await action('ren');
  await input.fill('计划 3');
  await key('Enter');
  const middle = await currentId();
  await action('new');
  await assertSelectedText('计划 4');
  await key('Enter');
  const third = await currentId();
  await switchPlan(middle);
  await action('del');
  await accept.click();
  assert.equal(await currentId(), oldId);
  assert.deepEqual((await store()).plans.map(p => p.id), [oldId, third]);
  await action('del');
  await accept.click();
  assert.equal(await currentId(), third);
  await selected('计划 4', 0);
  await action('new');
  await key('Enter');
  await action('ren');
  // Another tab removes the plan while its rename dialog is open.
  await page.evaluate(id => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const key = 'gtidle3d.checklists.v1';
    const data = JSON.parse(localStorage[key]);
    data.plans = data.plans.filter(p => p.id === id);
    data.activeId = id;
    frame.contentWindow.localStorage.setItem(key, JSON.stringify(data));
    frame.remove();
  }, third);
  await dialog.waitFor({state:'hidden'});
  assert.equal(await currentId(), third);
  assert.ok(await dialog.isHidden());
  await action('new');
  await find('button[data-view=atlas]').evaluate(el => el.click());
  assert.ok(await dialog.isHidden());
  // Scroll only the plan list. The active name, commands and search remain accessible.
  await page.evaluate(() => {
    const plans = Array.from({length:18}, (_,i) => ({
      id:'long' + i, name:'月球基地'.repeat(7) + (i + 1), deductStock:false,
      targets:[], recipeOverrides:{}, stopItems:[], checkedSteps:[],
    }));
    localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({activeId:'long17',plans}));
  });
  await page.setViewportSize({width:390,height:844});
  await reopen();
  await select.press('Enter');
  await focused(choices.last());
  assert.ok(await find('.gt3d-plan-list').evaluate(list => {
    const row = list.lastElementChild.getBoundingClientRect(), box = list.getBoundingClientRect();
    return list.scrollTop > 0 && list.scrollWidth <= list.clientWidth && row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
  }));
  for (const el of [select,create,find('#gt3d-chk-ren'),find('#gt3d-chk-del'),find('#gt3d-chk-search')]) {
    assert.ok(await el.evaluate(b => {
      const r = b.getBoundingClientRect();
      return b.scrollWidth <= b.clientWidth && b.contains(document.elementFromPoint(r.left + r.width/2,r.top + r.height/2));
    }));
  }
  if (process.env.CRAFT_PLAN_SHOTS) await page.screenshot({path:join(process.env.CRAFT_PLAN_SHOTS,'many-390.png')});
  await key('Home');
  await focused(choices.first());
  await key('Space');
  await focused(select);
  assert.equal(await currentId(),'long0');
  assert.ok((await store()).plans.every(p => p.deductStock === true));
  await reopen();
  assert.equal(await currentId(),'long0');
  console.log('OK plan controls, blocked native dialogs, focus, IME, validation, switch, persistence, delete and clear');
}

async function checkPlanLayout(page) {
  const panel = page.locator('#gt3d-checklist');
  const find = selector => panel.locator(selector);
  const click = selector => find(selector).click();
  const shot = async name => {
    if (process.env.CRAFT_PLAN_SHOTS) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: join(process.env.CRAFT_PLAN_SHOTS, name + '.png') });
    }
  };
  const measure = async selector => {
    const boxes = await panel.locator(selector).evaluateAll(elements => elements.map(el => {
      const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
      return { left, top, right, bottom, width, height, id: el.id || el.tagName,
        hit: el.contains(document.elementFromPoint(left + width / 2, top + height / 2)),
        fits: el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1 &&
          left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight };
    }));
    assert.ok(boxes.length);
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.fits && b.hit && b.width >= 44 && b.height >= 36, JSON.stringify(b));
      for (const a of boxes.slice(0, i)) {
        assert.ok(b.bottom <= a.top || a.bottom <= b.top || a.right <= b.left || b.right <= a.left,
          JSON.stringify([a, b]));
      }
    }
    return boxes;
  };
  await openPlan(page);
  await find('#gt3d-chk-search').fill('木板');
  await click('[data-add-item=plank]');
  await page.waitForFunction(() => !document.querySelector('.gt3d-feedback').textContent);
  for (const theme of ['classic','ae','endfield']) {
    await page.evaluate(t => { Game.state.settings.uiTheme = t; applyUITheme(); }, theme);
    assert.equal(await page.locator('html').getAttribute('data-ui-theme'), theme);
    for (const [width, height] of [[960,670],[651,1167],[390,844]]) {
      await page.setViewportSize({ width, height });
      const name = theme + '-' + width;
      await shot('after-' + name);
      await auditPanel(panel);
      assert.ok(await panel.evaluate(el => [el, el.querySelector('.gt3d-plan-bar')].every(n => n.scrollWidth <= n.clientWidth)));
      const boxes = await measure('.gt3d-plan-bar button:visible');
      assert.deepEqual(boxes.map(b => b.id), ['gt3d-chk-plan-sel','gt3d-chk-pin']);
      const [primary, lock] = boxes;
      assert.ok(primary.width >= lock.width * 5 && primary.top === lock.top && primary.right < lock.left);
      assert.ok(width > 500 || (primary.height >= 44 && lock.height >= 44));
      assert.equal(await find('#gt3d-chk-manage,#gt3d-chk-deduct').count(), 0);
      assert.equal(await find('#gt3d-chk-pin').innerText(), '');
      assert.equal(await find('#gt3d-chk-pin svg').count(), 1);
      await click('#gt3d-chk-pin');
      assert.equal(await find('#gt3d-chk-pin').getAttribute('aria-pressed'), 'true');
      await shot('locked-' + name);
      await click('#gt3d-chk-pin');
      const menu = async () => {
        await click('#gt3d-chk-plan-sel');
        const controls = await measure('.gt3d-plan-bar button');
        assert.equal(controls.length, 5 + await find('[role=menuitemradio]').count());
        assert.equal(await find('#gt3d-plan-actions [role=menuitem]').count(), 3);
        const [search, qty] = await find('#gt3d-chk-search,#gt3d-chk-qty').evaluateAll(nodes => nodes.map(el => {
          const r = el.getBoundingClientRect();
          return { top:r.top, hit:document.elementFromPoint(r.left + r.width/2, r.top + r.height/2) === el };
        }));
        assert.ok(search.hit && qty.hit && controls.every(c => c.bottom <= search.top));
      };
      await menu();
      await click('#gt3d-chk-search');
      assert.ok(await find('#gt3d-chk-search').evaluate(el => el === document.activeElement));
      assert.ok(await find('#gt3d-plan-actions').isHidden());
      await menu();
      assert.match(await find('#gt3d-chk-new').innerText(), /新建计划/);
      await click('#gt3d-chk-new');
      assert.equal(await page.locator('.gtidle-craft-tip').count(), 0);
      await measure('#gt3d-plan-dialog input,#gt3d-plan-dialog button');
      assert.ok(await find('#gt3d-plan-dialog').evaluate(d =>
        d.getBoundingClientRect().top >= document.querySelector('#gt3d-chk-search').getBoundingClientRect().bottom));
      await shot('dialog-' + name);
      await page.keyboard.press('Escape');
      await menu();
      await click('#gt3d-chk-del');
      await measure('#gt3d-plan-dialog button');
      await shot('clear-' + name);
      await click('#gt3d-plan-dialog [data-cancel]');
      await menu();
      await click('#gt3d-chk-new');
      const field = find('#gt3d-plan-dialog input');
      await field.fill('火箭备料');
      await field.press('Enter');
      await menu();
      await click('#gt3d-chk-ren');
      await field.fill('月球基地');
      await field.press('Enter');
      await menu();
      await shot('menu-' + name);
      await find('[role=menuitemradio]').first().click();
      assert.equal(await find('#gt3d-chk-plan-sel strong').innerText(), '默认清单');
      await menu();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await find('#gt3d-chk-plan-sel strong').innerText(), '月球基地');
      await menu();
      await click('#gt3d-chk-del');
      await click('#gt3d-plan-dialog [data-accept]');
      assert.equal(await find('#gt3d-chk-plan-sel strong').innerText(), '默认清单');
      await click('#gt3d-chk-mini');
      assert.ok(await find('.gt3d-plan-bar').isHidden());
      await auditPanel(panel);
      await shot('mini-' + name);
      await click('#gt3d-chk-mini');
      assert.ok(await find('.gt3d-plan-bar').isVisible());
      console.log('OK plan layout', name, 'selector', Math.round(primary.width), 'x', primary.height);
    }
  }
  // 状态徽标同时包含 img 和 SVG 机器图标，二者都必须限制为 18px，不能把徽标撑高。
  await page.setViewportSize({ width: 390, height: 844 });
  await find('#gt3d-chk-search').fill('多晶硅');
  await click('[data-add-item=siliconSGHotIngot]');
  const svgBadge = find('.gt3d-chk-step .ca-badge svg').first();
  await svgBadge.waitFor();
  const checkBadgeIcons = async mode => {
    const rows = await find('.gt3d-chk-step .ca-badge').evaluateAll(nodes => nodes.map(el => {
      const icon = el.querySelector('img,svg');
      const rect = icon?.getBoundingClientRect(), box = el.getBoundingClientRect();
      return { text: el.textContent, tag: icon?.tagName, icon: rect ? [rect.width, rect.height] : null, height: box.height };
    }));
    const badge = rows.find(row => row.tag === 'svg');
    assert.ok(badge, mode + ': expected an SVG machine badge: ' + JSON.stringify(rows));
    assert.deepEqual(badge.icon, [18, 18], mode + ': svg icon');
    assert.ok(badge.height <= 27, mode + ': badge height ' + badge.height);
    for (const row of rows) if (row.icon) assert.ok(row.icon[0] <= 18.01 && row.icon[1] <= 18.01, JSON.stringify(row));
    console.log('OK step badge icons', mode, JSON.stringify(badge));
  };
  await checkBadgeIcons('normal');
  await click('#gt3d-chk-mini');
  assert.ok(await find('.gt3d-plan-bar').isHidden());
  await checkBadgeIcons('mini');
}

async function checkScrollingSteps(page) {
  await page.evaluate(() => {
    const recipeOverrides = {};
    function expand(id, depth) {
      if (!depth || recipeOverrides[id]) return;
      const recipe = Catalog.recipes(id, 'makes')[0];
      if (!recipe) return;
      recipeOverrides[id] = recipe.id;
      for (const input of Object.keys(recipe.input || {})) expand(input, depth - 1);
    }
    expand('rocket', 5);
    const targets = ['siliconSGHotIngot','rocket','plank','iron'].map(itemId =>
      ({ itemId, qty: itemId === 'siliconSGHotIngot' ? 4 : 64, recipeId: Catalog.recipes(itemId, 'makes')[0].id }));
    localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({ activeId:'long', plans:[
      { id:'long', name:'火箭计划', deductStock:false, checkedSteps:[], stopItems:[], targets, recipeOverrides },
    ] }));
  });
  await page.reload();
  await page.locator('#gtidle-craft-launch').waitFor();
  await page.evaluate(() => {
    Game.sandbox({ powerGrid:false });
    Game.state.mode = 'normal';
    Game.state.inventory = {log:100};
    render();
  });
  await openPlan(page);
  const panel = page.locator('#gt3d-checklist');
  const toggle = panel.locator('#gt3d-chk-mini');
  const feed = panel.locator('.gt3d-chk-step[data-gt3d-item=siliconSGHotIngot] [data-toggle-feed]');
  const name = '太阳能级硅（多晶硅）热锭';
  for (const attr of ['aria-label']) assert.ok((await feed.getAttribute(attr)).includes(name));
  assert.equal(await feed.locator('strong').innerText(), '×4');
  assert.equal(await feed.locator('.ca-badge').innerText(), '无设备');
  assert.equal(await feed.evaluate(b => !!(b.title || b.querySelector('[title],svg title'))), false);
  for (const [width,height] of [[443,628],[390,844],[960,670]]) {
    await page.setViewportSize({width,height});
    for (const mini of [false,true]) {
      if (mini) await toggle.click();
      const result = await panel.evaluate(panel => {
        const body = panel.querySelector('.gt3d-chk-body');
        const button = body.querySelector('.gt3d-chk-step[data-gt3d-item=siliconSGHotIngot] [data-toggle-feed]');
        const rows = [...body.querySelectorAll('.gt3d-chk-step-main')];
        const invalid = [];
        for (const row of rows) {
          const feed = row.querySelector('[data-toggle-feed]');
          const box = row.getBoundingClientRect();
          if ([row,feed].some(e => e.scrollWidth > e.clientWidth + 1)) invalid.push(row.innerText);
          for (const el of [...row.children,...feed.children]) {
            const r = el.getBoundingClientRect();
            if (!r.width || Math.abs(r.top + r.height/2 - box.top - box.height/2) > 1 ||
              r.left < box.left - 1 || r.right > box.right + 1 ||
              (!el.matches('b') && el.scrollWidth > el.clientWidth + 1)) invalid.push(el.outerHTML.slice(0,120));
          }
        }
        button.scrollIntoView({block:'center'});
        const b = button.querySelector('b');
        return {
          rows:rows.length, invalid:invalid.slice(0,5), width:panel.clientWidth,
          scroll:body.scrollHeight > body.clientHeight && body.offsetWidth > body.clientWidth,
          ellipsis:getComputedStyle(b).textOverflow === 'ellipsis' && b.scrollWidth > b.clientWidth,
          mini:panel.classList.contains('mini'),
        };
      });
      assert.deepEqual(result.invalid, [], JSON.stringify(result));
      assert.ok(result.rows >= 25 && result.scroll && result.mini === mini, JSON.stringify(result));
      if (mini && width === 960) assert.ok(result.width <= 340 && result.ellipsis);
      await feed.click();
      assert.equal(await feed.getAttribute('aria-expanded'),'true');
      await feed.click();
    }
    await toggle.click();
  }
  // 每次求解构造一个实时库存读取器。打开计划星心只应读一份快照。
  const reads = await panel.evaluate(panel => {
    const button = panel.querySelector('[data-sky=target][data-item=rocket]');
    let calls = 0, native = 0;
    const reader = Game.craftQuantityReader;
    Game.craftQuantityReader = function(...args) { // A new 2D history entry can also render the native catalog behind the dialog.
      if (new Error().stack.includes('at craftingRecipeMarkup ')) native++;
      else calls++; return reader.apply(this,args); };
    try { button.click(); } finally { Game.craftQuantityReader = reader; }
    return {calls,native};
  });
  assert.equal(reads.calls, 1);
  assert.ok(reads.native<=1);
  assert.equal(await page.evaluate(()=>craftView.selected),'rocket');
  assert.match(await page.locator('[data-star="0"] .cs-ratio').innerText(), /\/64$/);
  await page.locator('[data-cs=skip]').click();
  assert.equal(await page.locator('#craft-stars.growing').count(),0);
  await page.keyboard.press('Escape');
  console.log('OK scrolling silicon ×4, ellipsis, step controls and one plan snapshot');
}

async function checkPlan(page, panel) {
  const find = s => panel.locator(s);
  const click = s => find(s).first().click();
  const search = find('#gt3d-chk-search');
  const mini = () => click('#gt3d-chk-mini');
  await click('button[data-view=plan]');
  await find('#gt3d-chk-qty').fill('128');
  await search.fill('木板');
  await click('[data-add-item=plank]');
  await click('[data-section=targets]');
  assert.equal(await find('[data-tqty=plank]').inputValue(), '144');
  await click('[data-section=materials]');
  await click('[data-stock]');
  assert.match(await find('.ca-stock-info').first().innerText(), /持有.*需求/);
  await click('[data-toggle-feed=plank]');
  const feed = '[data-step-rid=plank] .gt3d-chk-feed';
  await click(feed + ' [data-find-item]');
  assert.equal(await page.evaluate(() => ui.inventoryQuery), '原木');
  await mini();
  assert.ok(await find(feed).isVisible());
  await mini();
  assert.ok(await find('.ca-stock-info').first().isVisible());
  await click('[data-step-check=plank]');
  assert.ok(await find('.st-done [data-step-check=plank]').isChecked());
  await click('[data-step-check=plank]');
  await click(feed + ' [data-pick-rec]');
  await page.keyboard.press('Escape');
  assert.ok(await panel.isVisible() && !await find('.gt3d-chk-picker').isVisible());
  await click(feed + ' [data-pick-rec]');
  const alt = find('[data-choose-item=plank][data-choose-rid]:not([data-choose-rid=plank])').first();
  const rid = await alt.getAttribute('data-choose-rid');
  await alt.click();
  assert.ok(await find('[data-step-rid="' + rid + '"]').isVisible());
  await click('[data-tqty=plank] ~ [data-pick-rec]');
  await click('[data-choose-rid=plank]');
  await click(feed + ' [data-stop-item]');
  assert.equal(await find('[data-step-rid=plank]').count(), 0);
  await click('.gt3d-chk-mat [data-pick-rec=plank]');
  await click('[data-choose-rid=plank]');
  const before = await page.evaluate(() => Game.count('plank'));
  await click('[data-craft-step=plank]');
  await click('[data-step-rid=plank] [data-n="1"]');
  await click('[data-step-rid=plank] [data-make]');
  assert.ok(await page.evaluate(() => Game.count('plank')) > before);
  await search.fill('铁锭');
  await click('[data-add-item=iron]');
  await click('[data-order-rec=iron]');
  assert.equal(await find('[data-step-rid=iron] [data-batch]').inputValue(),'64');
  await click('[data-step-rid=iron] [data-cs=native]');
  await page.locator('#dialog[open]').waitFor();
  assert.equal(await page.locator('#factory-order-n').inputValue(), '64');
  await page.keyboard.press('Escape');
  await page.locator('#dialog[open]').waitFor({ state: 'detached' });
  await click('[data-step-rid=iron] [data-machine=locate]');
  await click('[data-step-rid=iron] [data-cs=locate]');
  assert.equal(await page.evaluate(() => ui.factorySub), '连接');
  await page.locator('#gt3d-checklist[data-paused=true]').waitFor({state:'attached'});
  await page.keyboard.press('Shift+c');
  await click('[data-trem=iron]');
  assert.equal(await find('[data-tqty=iron]').count(), 0);
  // Coke produces a creosote byproduct in the 0.13.12 fixture.
  await find('#gt3d-chk-qty').fill('9999');
  await search.fill('焦煤');
  await click('[data-add-item=coke]');
  await click('[data-section=byproducts]');
  await click('.gt3d-chk-byp [data-lookup=creosote]');
  assert.equal(await find('.ca-heading b').getAttribute('data-gt3d-item'), 'creosote');
  console.log('OK mini plan: add, stock, feed, check, switch, stop, expand, craft, order, locate, remove, byproduct');
}

async function checkHistory(page, panel, clickNative, craftOnly) {
  const click = selector => panel.locator(selector).click();
  const back = () => click('[data-back]');
  const forward = () => click('[data-forward]');
  const nativeBack = () => clickNative('[data-catalog-history=back]');
  const nativeForward = () => clickNative('[data-catalog-history=forward]');
  const query = async value => {
    const input = panel.locator('.ca-index input');
    await input.fill(value);
    await input.press('Enter');
  };
  const check = async (id, mode, past, future, root = '') => {
    assert.deepEqual(await page.evaluate(() => {
      const view = window.__GTIDLE_3D_BRIDGE__.craftView;
      return [view === craftView, view.selected, view.mode, view.history.length, view.future.length, view.flowRoot,
        document.querySelector('#app .catalog-selected-item small').textContent,
        document.querySelector('#app [data-catalog-mode].active').dataset.catalogMode,
        document.querySelector('#app [data-catalog-history=back]').disabled,
        document.querySelector('#app [data-catalog-history=forward]').disabled];
    }), [true, id, mode, past, future, root, id, mode, !past, !future]);
    // Allow one 500 ms refresh plus scheduling overhead after a native click.
    await page.waitForFunction(({ id, mode, past, future }) => {
      const find = selector => document.querySelector('#gt3d-checklist ' + selector);
      return find('.ca-heading b')?.dataset.gt3dItem === id &&
        find('[data-mode][aria-pressed=true]')?.dataset.mode === (mode === 'uses' ? 'uses' : 'makes') &&
        find('[data-back]').disabled === !past && find('[data-forward]').disabled === !future;
    }, { id, mode, past, future }, { timeout: 950 });
  };
  await check('plank', 'makes', 1, 0);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await nativeBack();
  await page.locator('#gtidle-craft-launch').click();
  await check('bench', 'makes', 0, 1);
  await forward();
  await check('plank', 'makes', 1, 0);
  const input = panel.locator('[data-rid=plank] .ca-flow > div:first-child .ca-slot').first();
  const material = await input.getAttribute('data-gt3d-item');
  assert.notEqual(material, 'plank');
  await input.click();
  await check(material, 'makes', 2, 0);
  await back();
  await check('plank', 'makes', 1, 1);
  await forward();
  await check(material, 'makes', 2, 0);
  await back();
  await nativeForward();
  await check(material, 'makes', 2, 0);
  await nativeBack();
  await check('plank', 'makes', 1, 1);
  await click('.ca-grid [data-gt3d-item=plank]');
  await check('plank', 'makes', 1, 1);
  const snapshot = () => page.evaluate(() => structuredClone(craftView));
  const seedPages = () => page.evaluate(() => {
    Object.assign(craftView, { recipePage: 2, flowPage: 3, flowStep: 'step', flowAll: true, flowQuery: 'iron' });
  });
  await seedPages();
  const beforeTab = await snapshot();
  await click('[data-mode=uses]');
  await check('plank', 'uses', 1, 1);
  const craftUses = await snapshot();
  assert.deepEqual(craftUses, { ...beforeTab, mode: 'uses', recipePage: 0, flowPage: 0, flowStep: '' });
  await click('[data-mode=makes]');
  await check('plank', 'makes', 1, 1);
  await seedPages();
  await clickNative('[data-catalog-mode=uses]');
  await check('plank', 'uses', 1, 1);
  assert.deepEqual(await snapshot(), craftUses);
  await forward();
  await check(material, 'makes', 2, 0);
  await back();
  await check('plank', 'uses', 1, 1);
  await click('[data-mode=makes]');
  // Keep both stacks populated while filtering out the selected plank.
  await query('');
  const beforeCategory = await snapshot();
  const trigger = panel.locator('.ca-group');
  const currentPage = () => panel.locator('.ca-index .ca-pages').evaluate(el => Number(el.textContent.match(/\d+/g)[1]));
  const focused = () => panel.locator('[role=option]:focus').getAttribute('value');
  const press = key => page.keyboard.press(key);
  await click('[data-items="1"]');
  assert.equal(await currentPage(), 2);
  await chooseCategory(panel, '流体');
  assert.equal(await currentPage(), 1);
  await checkCategoryRow(panel);
  assert.ok(await panel.locator('.ca-grid button').evaluateAll(nodes => nodes.length > 0 &&
    nodes.every(n => ITEMS[n.dataset.gt3dItem].group === '流体')));
  await click('[data-items="1"]');
  await chooseCategory(panel, '流体');
  assert.equal(await currentPage(), 2);
  await trigger.press('Space');
  assert.equal(await focused(), '流体');
  await press('ArrowDown');
  assert.equal(await focused(), '工具');
  await press('ArrowUp');
  assert.equal(await focused(), '流体');
  await press('End');
  assert.equal(await focused(), '材料');
  await press('Escape');
  assert.ok(await trigger.evaluate(el => document.activeElement === el && el.ariaExpanded === 'false'));
  assert.equal(await currentPage(), 2);
  await press('Enter');
  await press('Home');
  await press('ArrowDown');
  await press('Enter');
  assert.equal(await trigger.getAttribute('value'), '物品');
  assert.equal(await currentPage(), 1);
  await trigger.click();
  await click('.ca-index input');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await snapshot(), beforeCategory);
  await query('zzzz-no-results');
  await click('[data-filter=manual]');
  await check('plank', 'makes', 1, 1);
  await click('[data-reset]');
  assert.equal(await trigger.getAttribute('value'), '');
  assert.equal(await panel.locator('[data-filter=all]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#catalog-search').inputValue(), '');
  assert.equal(await currentPage(), 1);
  await check('plank', 'makes', 1, 1);
  console.log('OK category icons, keyboard, dismiss, paging, history, reset');
  await query('铁锭');
  await check('plank', 'makes', 1, 1);
  await click('.ca-grid [data-gt3d-item=iron]');
  await check('iron', 'makes', 2, 0);
  await page.locator('#catalog-search').fill('木板');
  await check('iron', 'makes', 2, 0);
  await clickNative('#catalog-grid [data-catalog-item=plank]');
  await check('plank', 'makes', 3, 0);
  await clickNative('#catalog-recipes [data-recipe=plank] [data-catalog-item="' + material + '"]');
  await check(material, 'makes', 4, 0);
  await nativeBack();
  await check('plank', 'makes', 3, 1);
  await nativeForward();
  await check(material, 'makes', 4, 0);
  await clickNative('[data-catalog-mode=uses]');
  await check(material, 'uses', 4, 0);
  await back();
  await check('plank', 'makes', 3, 1);
  await forward();
  await check(material, 'uses', 4, 0);

  const [machine, mineral, root] = await page.evaluate(() => {
    const machine = Object.keys(ITEMS).find(id => catalogRunningRecipes(id).length);
    const mineral = Object.keys(ITEMS).find(id => MineralFlow.rootsFor(id).length > 1);
    const root = MineralFlow.rootsFor(mineral).at(-1);
    selectCatalogItem(machine, 'runs');
    return [machine, mineral, root];
  });
  await check(machine, 'runs', 5, 0);
  await page.evaluate(([id, root]) => selectCatalogItem(id, 'mineral', true, root), [mineral, root]);
  await check(mineral, 'mineral', 6, 0, root);
  await back();
  await check(machine, 'runs', 5, 1, root);
  const afterBack = await snapshot();
  await forward();
  await check(mineral, 'mineral', 6, 0, root);
  assert.deepEqual((await snapshot()).history.at(-1), { id: machine, mode: 'runs', flowRoot: root });
  await nativeBack();
  await check(machine, 'runs', 5, 1, root);
  assert.deepEqual(await snapshot(), afterBack);
  await click('.ca-grid [data-gt3d-item=plank]');
  await check('plank', 'makes', 6, 0, root);
  if (craftOnly) {
    await page.evaluate(() => {
      for (let i = 0; i < 100; i++) selectCatalogItem(i % 2 ? 'plank' : 'bench');
    });
    await check('plank', 'makes', 100, 0, root);
    await input.click();
    await check(material, 'makes', 100, 0, root);
    await back();
    await check('plank', 'makes', 99, 1, root);
    assert.equal(await page.evaluate(() => craftView.history[0].id), 'bench');
    console.log('OK native 100-entry cap and oldest-entry eviction');
  }
  console.log('OK shared history, 2D clicks, filters, uses, runs, mineral', machine, mineral, root);
}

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
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    ui.dim = 'overworld';
    Game.setDimension(ui.dim);
    Game.discard('plank', 64, ui.dim);
  });
  await launch();
  const initial = await inspect('default');
  assert.deepEqual(initial.size, [960, 670]);
  assert.equal(initial.capacity, 32);
  const next = '[data-items="1"]';
  const beforePaging = await selected();
  const pos = await find(next).boundingBox();
  await click(next);
  const second = await inspect('next');
  assert.ok(initial.ids.includes(beforePaging));
  assert.equal(second.current, initial.current + 1);
  assert.equal(await selected(), beforePaging);
  assert.deepEqual(second.ids, await page.evaluate(({ capacity, current }) =>
    Catalog.search('').slice(capacity * current, capacity * (current + 1)), initial));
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
      await checkCategoryRow(panel);
      await click(next);
      await mini();
      assert.ok(!await find('.ca-resize').isVisible());
      await click('button[data-pane=index]');
      await inspect('mini-' + theme + width);
      await checkCategoryRow(panel);
      await click('.ca-grid button');
      assert.ok(await find('.ca-detail').isVisible());
      await click('[data-mode=uses]');
      await click('[data-back]');
      await auditPanel(panel);
      await click('[data-forward]');
      assert.equal(await find('[data-mode=uses]').getAttribute('aria-pressed'), 'true');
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
  await chooseCategory(panel, group);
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
  await click('[data-rid=plank] [data-facts]');
  const batch = find('[data-batch=plank]');
  const mode = await page.evaluate(() => {
    const original = Game.state.mode;
    Game.state.mode = 'normal';
    return original;
  });
  await batch.fill('999');
  assert.ok(await find('[data-rid=plank] [data-make]').isDisabled());
  assert.match(await find('[data-rid=plank] .ca-facts').innerText(), /材料不足/);
  assert.equal(await find('[data-rid=plank] .ca-badge').innerText(), '缺料');
  await page.evaluate(mode => { Game.state.mode = mode; }, mode);
  await batch.fill('3');
  assert.ok(await find('[data-rid=plank] [data-make]').isEnabled());
  assert.equal(await find('[data-rid=plank] .ca-flow > div:last-child b').innerText(), '×6');
  await click('[data-rid=plank] .ca-presets button:last-child');
  assert.equal(Number(await batch.inputValue()), await page.evaluate(() => Math.min(999, Game.craftMax('plank', ui.dim))));
  for (const n of [16, 32, 64, 8]) {
    await click('[data-rid=plank] [data-n="' + n + '"]');
    assert.equal(await find('[data-batch=plank]').inputValue(), String(n));
    assert.match(await find('[data-rid=plank] .ca-facts').innerText(), /持有.*需要/);
    assert.equal(await find('[data-rid=plank] .ca-flow > div:last-child b').innerText(), '×' + (n * 2));
  }
  await auditPanel(panel);
  await mini();
  assert.equal(await find('.ca-index input').inputValue(), '木板');
  assert.equal(await find('.ca-group').getAttribute('value'), group);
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
  for (const filter of ['all', 'manual', 'ready']) {
    await click('[data-filter=' + filter + ']');
    assert.equal((await inspect(filter)).ids[0], 'plank');
    assert.match(await find('.ca-grid button').first().innerText(), /★/);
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
  await checkPlan(page, panel);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
}

async function checkFavorites(page, panel, snap) {
  const find = s => panel.locator(s);
  const click = s => find(s).click();
  const filter = id => click('[data-filter="' + id + '"]');
  const search = find('.ca-index input');
  const query = async value => { await search.fill(value); await search.press('Enter'); };
  const grid = () => find('.ca-grid button').evaluateAll(nodes => nodes.map(n => n.dataset.gt3dItem));
  const cards = () => find('[data-rid]').evaluateAll(nodes => nodes.map(n => n.dataset.rid));
  const marks = () => page.evaluate(() => Game.state.bookmarks);
  const item = '[data-bookmark-item=pipe]';
  const select = '.ca-grid [data-gt3d-item=pipe]';
  const recipe = '[data-bookmark-recipe=mv_extrude_pipeSmallBronze]';
  const filters = ['all', 'manual', 'ready'];
  assert.deepEqual(await find('[data-filter]').evaluateAll(nodes => nodes.map(n => n.dataset.filter)), filters);
  await query('');
  const first = await grid();
  await click('[data-items="1"]');
  const second = await grid();
  assert.ok(second.indexOf('pipe') > 0);
  await click(select);
  await click(item);
  assert.deepEqual(await grid(), ['pipe', ...first.slice(0, -1)]);
  assert.deepEqual(await marks(), { items: ['pipe'], recipes: [] });
  assert.equal(await find(select).getAttribute('aria-pressed'), 'true');
  assert.match(await find(select).getAttribute('data-craft-tip'), /已收藏/);
  await click(item);
  assert.deepEqual(await grid(), second);
  assert.equal(await find(select).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await marks(), { items: [], recipes: [] });

  const unfiltered = await cards();
  await click(recipe);
  for (const mode of ['manual', 'ready', 'all']) {
    await filter(mode);
    assert.equal((await cards())[0], 'mv_extrude_pipeSmallBronze');
  }
  await click(recipe);
  assert.deepEqual(await cards(), unfiltered);

  const group = await page.evaluate(() => ITEMS.pipe.group);
  await chooseCategory(panel, group);
  await query('管');
  for (const mode of filters) {
    await filter(mode);
    const natural = await grid();
    assert.ok(natural.indexOf('pipe') > 0);
    await click(select);
    await click(item);
    assert.deepEqual(await grid(), ['pipe', ...natural.filter(id => id !== 'pipe')]);
    assert.equal(await search.inputValue(), '管');
    assert.equal(await find('.ca-group').getAttribute('value'), group);
    assert.equal(await find('[data-filter=' + mode + ']').getAttribute('aria-pressed'), 'true');
    await click(item);
    assert.deepEqual(await grid(), natural);
  }

  await filter('all');
  const naturalCards = await cards();
  const rid = 'mv_extrude_pipeSmallBronze';
  assert.ok(naturalCards.indexOf(rid) > 0);
  await click(recipe);
  assert.deepEqual(await marks(), { items: [], recipes: [rid] });
  assert.equal((await grid())[0], 'itemPipe');
  await click(item);
  for (const mode of filters) {
    await filter(mode);
    assert.deepEqual(await cards(), [rid, ...naturalCards.filter(id => id !== rid)]);
    assert.equal(await find(recipe).getAttribute('aria-pressed'), 'true');
    assert.equal((await grid())[0], 'pipe');
  }
  await snap?.('favorites');
  await click('#gt3d-chk-mini');
  await click('button[data-pane=index]');
  assert.equal((await grid())[0], 'pipe');
  await snap?.('favorites-mini-index');
  await click(select);
  assert.equal((await cards())[0], rid);
  await snap?.('favorites-mini-detail');
  await click(recipe);
  assert.deepEqual(await cards(), naturalCards);
  assert.deepEqual(await marks(), { items: ['pipe'], recipes: [] });
  await click(item);
  await click('#gt3d-chk-mini');
  await filter('all');
  await chooseCategory(panel, '');
  await query('wire');
  await click('.ca-grid button:first-child');
  const wire = await cards();
  await click('[data-recipes="1"]');
  const later = await cards();
  const laterStar = '[data-bookmark-recipe="' + later.at(-1) + '"]';
  await click(laterStar);
  assert.deepEqual(await cards(), [later.at(-1), ...wire.slice(0, -1)]);
  await click(laterStar);
  assert.deepEqual(await cards(), wire);
  await click('[data-recipes="1"]');
  assert.deepEqual(await cards(), later);
  await query('木板');
  await click('.ca-grid [data-gt3d-item=plank]');
  await click('[data-mode=uses]');
  const uses = await cards();
  const useStar = '[data-bookmark-recipe="' + uses.at(-1) + '"]';
  await click(useStar);
  // Catalog itself may prioritize bookmarks. Do not apply the makes ranking to uses.
  assert.deepEqual(await cards(), await page.evaluate(() => Catalog.recipes('plank', 'uses')
    .filter(r => !r.blocked && !r.buildingOnly && (!Game.state.settings.strict || r.audited)).slice(0, 4).map(r => r.id)));
  await click(useStar);
  assert.deepEqual(await cards(), uses);
  assert.deepEqual(await marks(), { items: [], recipes: [] });
  await click('[data-mode=makes]');
  console.log('OK favorites: page 2 -> 1 -> 2, category + search, all/manual/ready, mini, recipe paging, native uses');
}

async function captureViews(page) {
  const root = page.locator('#gt3d-checklist');
  const click = s => root.locator(s).first().click();
  const mini = () => click('#gt3d-chk-mini');
  const snap = async name => {
    await page.mouse.move(0, 0);
    await root.evaluate(async el => {
      await Promise.all([...el.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await root.screenshot({ path: join(process.env.CRAFT_SHOTS, name + '.png') });
    await auditPanel(root);
    console.log('OK screenshot', name);
  };
  await page.locator('#gtidle-craft-launch').waitFor();
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    Game.setDimension(ui.dim = 'overworld');
    Game.discard('plank', 64, ui.dim);
  });
  await page.locator('#gtidle-craft-launch').click();
  await snap('default');
  await checkFavorites(page, root, snap);
  await root.locator('.ca-index input').fill('');
  await root.locator('.ca-index input').press('Enter');
  await click('.ca-grid button');
  await mini();
  await snap('mini-detail');
  await click('.ca-card:nth-of-type(2) [data-facts]');
  await snap('mini-facts');
  assert.match(await root.locator('.ca-facts').innerText(), /催化剂/);
  await click('.ca-card:nth-of-type(2) [data-facts]');
  await root.locator('.ca-detail').evaluate(el => { el.scrollTop = 0; });
  await click('button[data-pane=index]');
  await snap('mini-index');
  await click('button[data-pane=detail]');
  await mini();
  for (const name of ['工作台','铁锭','木板']) {
    await click('button[data-view=plan]');
    await root.locator('#gt3d-chk-qty').fill('128');
    await root.locator('#gt3d-chk-search').fill(name);
    await click('[data-add-item]');
  }
  await page.waitForFunction(() => !document.querySelector('.gt3d-feedback').textContent);
  for (const theme of ['classic','ae','endfield']) {
    await page.evaluate(t => { Game.state.settings.uiTheme = t; applyUITheme(); }, theme);
    for (const [width, height] of [[1440,900],[390,844]]) {
      await page.setViewportSize({width,height});
      for (const view of ['atlas','plan']) {
        await click('button[data-view=' + view + ']');
        await snap(theme + '-' + width + '-' + view);
        if (width === 390 && view === 'atlas') {
          const detail = root.locator('.ca-detail');
          const rid = await detail.locator('.ca-card').last().getAttribute('data-rid');
          const last = detail.locator('[data-rid="' + rid + '"]');
          await last.locator('[data-facts]').click();
          assert.ok(await detail.evaluate(el => el.scrollTop > 0));
          await last.locator('[data-bookmark-recipe]').click();
          assert.equal(await last.locator('[data-bookmark-recipe]').getAttribute('aria-pressed'), 'true');
          await last.locator('[data-bookmark-recipe]').click();
          await last.locator('[data-facts]').click();
          await detail.evaluate(el => { el.scrollTop = 0; });
        }
        if (width === 1440) {
          await mini();
          await snap(theme + '-mini-' + view);
          if (view === 'plan') {
            await click('[data-toggle-feed=plank]');
            await snap(theme + '-feed');
            await click('[data-toggle-feed=plank]');
          }
          await mini();
        }
      }
    }
  }
}

async function checkStarMap(page) {
  const panel = page.locator('#gt3d-checklist');
  const launch = panel.locator('[data-starmap]');
  const map = page.locator('#craft-stars[open]');
  const node = i => map.locator('[data-star="' + i + '"]');
  const action = name => map.locator('[data-cs=' + name + ']');
  const key = k => page.keyboard.press(k);
  const focused = async locator => assert.ok(await locator.evaluate(el => el === document.activeElement), String(locator));
  const snap = async (name, cropNote = false) => {
    if (!process.env.CRAFT_STAR_SHOTS) return;
    // 让浏览器释放开场与视口切换的临时合成层，再截取像素图标。
    if (!name.includes('growth')) await page.waitForTimeout(280);
    const clip = cropNote ? { x: 1120, y: 156, width: 320, height: 560 } : undefined;
    await page.screenshot({ path: join(process.env.CRAFT_STAR_SHOTS, name + '.png'), clip });
  };
  const center = async () => node(0).boundingBox();
  const disc = () => map.locator('.cs-stage').evaluate(el=>el.clientWidth);
  const wheel = async (ticks,scale) => {
    const box=await map.locator('.cs-stage').boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    for(let i=0;i<Math.abs(ticks);i++) await page.mouse.wheel(0,-Math.sign(ticks)*100);
    await page.waitForFunction(w=>Math.abs(document.querySelector('.cs-world').getBoundingClientRect().width-w)<.1,await disc()*scale);
  };
  const itemPin = map.locator('[data-bookmark-item]');
  const recipePin = map.locator('[data-bookmark-recipe]');
  const marks = () => page.evaluate(() => Game.state.bookmarks);
  const checkStar = async (i, item, recipe) => {
    const b = node(i);
    for (const [kind, label, active, part] of [['item', '物品', item, 'before'], ['recipe', '配方', recipe, 'after']]) {
      assert.equal(await b.getAttribute('data-favorite-' + kind) !== null, active);
      assert.equal((await b.getAttribute('aria-label')).includes('已收藏' + label), active);
      if (active) assert.ok(await b.evaluate((el, pseudo) => {
        const style = getComputedStyle(el, '::' + pseudo);
        return style.content !== 'none' && style.backgroundImage !== 'none' && style.pointerEvents === 'none' &&
          parseFloat(style.width) > 0 && parseFloat(style.height) > 0 && Number(style.opacity) > 0;
      }, part));
    }
  };
  const checkNote = async (i, item, recipe) => {
    await checkStar(i, item, recipe);
    assert.equal(await node(i).getAttribute('aria-pressed'), 'true');
    for (const [pin, label, active] of [[itemPin, '物品', item], [recipePin, '配方', recipe]]) {
      assert.equal(await pin.innerText(), (active ? '已收藏' : '收藏') + label);
      assert.equal(await pin.getAttribute('aria-pressed'), String(active));
      assert.equal(await pin.getAttribute('data-craft-tip'), active ? '取消' + label + '收藏' : '收藏' + label);
    }
  };
  const fit = async () => {
    assert.equal(await map.locator('.cs-legend,.cs-name,[data-star][data-craft-tip],.cs-tools,[data-cs=view],[data-cs=in],[data-cs=out]').count(),0);
    assert.doesNotMatch(await map.evaluate(el=>[el.ariaDescription,...[...el.querySelectorAll('button:not(.cs-inline)')].flatMap(b=>[b.innerText,b.ariaLabel,b.dataset.craftTip])].join('|')),/近看|全图|加减缩放|放大|缩小|[＋−]/);
    assert.match(await map.getAttribute('aria-description'),/滚轮缩放/);
    assert.deepEqual(await map.evaluate(el => {
      const report = [];
      if (!el.matches(':modal') || el.clientWidth !== innerWidth || el.clientHeight !== innerHeight ||
          !el.contains(document.elementFromPoint(2, 2))) report.push('viewport');
      if (document.querySelector('#item-tooltip') || el.querySelector('[title],svg title,[data-tooltip]')) report.push('host tooltip');
      const icons = [...el.querySelectorAll('.cs-pins button')].map(s => getComputedStyle(s, '::before').backgroundImage);
      if (icons.includes('none') || icons[0] === icons[1]) report.push('pins');
      for (const b of el.querySelectorAll('button,.cs-title,.cs-caption')) {
        const r = b.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (el.matches('.panned')) report.push('not in overview');
        if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight ||
            b.matches('button') && !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
          report.push([b.outerHTML.slice(0, 80), r.x, r.y]);
      }
      return report.slice(0, 5);
    }), []);
  };
  await page.evaluate(() => {
    Game.sandbox({ powerGrid: false });
    Game.state.settings.uiTheme = 'classic';
    applyUITheme();
    Game.state.bookmarks = {
      items: ['rocketControlComputerT1', 'stainlessSteelScrew', 'heavyDutyPlateT1', 'steelPlate'],
      recipes: ['rocket', 'rocketControlComputerT1', 'display', 'heavyDutyPlateT1'].map(id => Catalog.recipes(id, 'makes')[0].id),
    };
    selectCatalogItem('rocket');
  });
  await page.locator('#gtidle-craft-launch').click();
  await launch.waitFor();
  await auditPanel(panel);
  await page.evaluate(() => {
    const controller = new AbortController();
    const growth = window.growth = { blooms:[], beams:0, other:[], canceled:0, frames:[], stop:() => controller.abort() };
    document.addEventListener('animationcancel', e => {
      if (e.animationName.startsWith('cs-')) growth.canceled++;
    }, {signal:controller.signal});
    document.addEventListener('animationend', e => {
      if (!e.target.closest('#craft-stars.growing')) return;
      if (e.animationName === 'cs-bloom') growth.blooms.push(Number(e.target.dataset.star));
      else if (e.animationName === 'cs-beam') growth.beams++;
      else if (e.animationName.startsWith('cs-')) growth.other.push(e.target.getAttribute('class'));
    }, {signal:controller.signal});
    document.querySelector('[data-starmap]').addEventListener('click', () => {
      const start = performance.now();
      requestAnimationFrame(function sample() {
        const root = document.querySelector('#craft-stars.growing');
        if (!root) return;
        const style = getComputedStyle(root.querySelector('[data-star="215"]'));
        const center = getComputedStyle(root.querySelector('[data-star="0"]'));
        growth.frames.push([performance.now()-start, Number(style.opacity), new DOMMatrix(style.transform).a, Number(center.opacity)]);
        requestAnimationFrame(sample);
      });
    }, {once:true});
  });
  await launch.click();
  await page.mouse.move(4, 4);
  assert.equal(await map.getAttribute('role'), 'dialog');
  assert.equal(await map.getAttribute('aria-modal'), 'true');
  await focused(node(0));
  assert.equal(await map.locator('[data-star]').count(), 216);
  assert.equal(await map.locator('[data-ray]').count(), 255);
  assert.match(await map.locator('.cs-caption strong').innerText(), /火箭/);
  assert.equal(await action('back').isEnabled(),await page.evaluate(()=>!!craftView.history.length));
  assert.ok(await action('skip').isVisible());
  const input = await page.evaluate(() => Object.keys(Catalog.recipes('rocket','makes')[0].input));
  assert.deepEqual(await map.locator('[data-depth="1"] [data-recipe-item]').evaluateAll(els => els.map(e => e.dataset.recipeItem)), input);
  await page.waitForFunction(() => {
    const visible = n => Number(getComputedStyle(document.querySelector('[data-star="' + n + '"]')).opacity);
    return visible(45) > .5 && visible(215) < .9;
  });
  await snap('01-classic-growth-1440');
  await action('skip').waitFor({ state: 'hidden' });
  const growth = await page.evaluate(() => {
    window.growth.stop();
    const {stop, ...report} = window.growth;
    return report;
  });
  assert.deepEqual(growth.blooms.sort((a,b) => a-b), Array.from({length:216}, (_,i) => i));
  assert.equal(growth.beams, 255);
  assert.equal(growth.canceled, 0);
  assert.deepEqual(growth.other.sort(), ['cs-islands','cs-note']);
  const frames = growth.frames;
  assert.ok(frames.some(([,outer,,center]) => outer === 0 && center > 0 && center < 1));
  assert.ok(frames.filter(([,opacity]) => opacity > 0 && opacity < 1).length >= 4);
  assert.ok(frames.some(([,opacity,scale]) => opacity === 1 && scale > 1.05));
  assert.ok(Math.abs(frames.at(-1)[2] - 1) < .01);
  console.log('OK 216 blooms, 255 beams, dust', frames.length, 'frames, first/last ms',
    Math.round(frames[0][0]), Math.round(frames.at(-1)[0]));
  assert.equal(await map.evaluate(el => el.getAnimations({ subtree:true }).length), 0);
  await checkNote(0, false, true);
  await checkStar(1, false, false);
  await checkStar(2, true, true);
  await checkStar(20, true, false);
  await checkStar(68, true, false);
  await fit();
  await snap('02-classic-1440');
  await snap('note-recipe', true);
  await wheel(9,4);
  assert.deepEqual(await map.evaluate(el=>{
    const missed=[];
    for(let i=1;i<=216;i++) {
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
      const b=el.querySelector('[data-star][aria-pressed=true]');
      for (const t of [b,...b.querySelectorAll('.cs-ratio')]) {
        const r=t.getBoundingClientRect();
        if(Number(b.dataset.star)!==i%216 || !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
          missed.push(i);
      }
    }
    return missed;
  }),[]);
  await key('0');
  await fit();
  const pointAt = async i => {
    await node(i).evaluate(b=>b.focus({preventScroll:true}));
    await key('ArrowLeft');
    await key('ArrowRight');
    await node(i).click();
  };
  await pointAt(20);
  await checkNote(20, true, false);
  await page.mouse.move(4, 4);
  await snap('note-item', true);
  // Screws share a continuation. Heavy plates at different depth boundaries still sync.
  assert.equal(await map.locator('[data-ray="20"]').count(),2);
  const copies = async (id, kind) => map.locator('[data-star]:has([data-recipe-item="' + id + '"])')
    .evaluateAll((nodes, kind) => nodes.map(b => b.hasAttribute('data-favorite-' + kind)), kind);
  await itemPin.click();
  assert.equal((await marks()).items.includes('stainlessSteelScrew'), false);
  await checkNote(20, false, false);
  assert.deepEqual(await copies('stainlessSteelScrew', 'item'), [false]);
  await key('Space');
  await focused(itemPin);
  await checkNote(20, true, false);
  assert.deepEqual(await copies('stainlessSteelScrew', 'item'), [true]);
  await pointAt(5);
  await checkNote(5, true, true);
  const plate = await recipePin.getAttribute('data-bookmark-recipe');
  await recipePin.click();
  assert.equal((await marks()).recipes.includes(plate), false);
  assert.deepEqual(await copies('heavyDutyPlateT1', 'recipe'), [false,false]);
  await checkNote(5, true, false);
  await key('Enter');
  await focused(recipePin);
  assert.deepEqual(await copies('heavyDutyPlateT1', 'recipe'), [true,true]);
  await checkNote(5, true, true);
  await checkStar(1, false, false);
  await pointAt(2);
  await node(2).hover();
  await focused(node(2));
  assert.match(await map.locator('.cs-caption').innerText(), /火箭控制电脑/);
  assert.equal(await map.locator('.lit').count(), 1);
  assert.equal(await page.locator('#item-tooltip').count(), 0);
  await checkNote(2, true, true);
  assert.match(await node(2).getAttribute('aria-label'), /已收藏物品，已收藏配方/);
  await page.mouse.move(4, 4);
  await snap('note-both', true);
  await snap('03-annotation');
  await key('ArrowDown');
  assert.equal(await map.locator('.lit').count(), 2);
  await key('ArrowUp');
  await focused(node(2));
  await key('Tab');
  assert.ok(await map.evaluate(el => el.contains(document.activeElement)));
  await key('Shift+Tab');
  await focused(node(2));
  await wheel(1,Math.exp(.168));
  const world=map.locator('.cs-world');
  const snapshot=await world.boundingBox();
  for(const k of ['+','=','-','NumpadAdd','NumpadSubtract']) {
    await key(k);
    await page.waitForTimeout(45);
    assert.deepEqual(await world.boundingBox(),snapshot);
  }
  console.log('OK wheel only, no zoom controls or keyboard zoom');
  const before = await center();
  await page.mouse.move(330, 275);
  await page.mouse.down();
  await page.mouse.move(400, 305, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs((await center()).x - before.x - 70) < 1);
  await checkNote(2, true, true);
  const zoomed = await center();
  const original = await node(2).elementHandle();
  await recipePin.click();
  await checkNote(2, true, false);
  assert.deepEqual(await center(), zoomed);
  assert.ok(await original.evaluate(el => el.isConnected));
  await recipePin.click();
  await checkNote(2, true, true);
  await page.mouse.move(4, 4);
  await snap('zoom-drag');
  await key('a');
  assert.ok((await center()).x > before.x + 100);
  await action('reset').click();
  await fit();
  await action('root').click();
  await action('skip').click();
  assert.match(await map.locator('.cs-caption strong').innerText(), /火箭控制电脑/);
  await page.mouse.move(2, 2);
  await fit();
  await snap('04-new-center');
  await node(1).dblclick();
  await action('back').click();
  assert.match(await node(0).getAttribute('aria-label'), /火箭控制电脑/);
  await focused(node(0));
  await key('Backspace');
  await focused(node(0));
  await key('Shift+Backspace');
  assert.equal(await page.evaluate(()=>craftView.selected),'rocketControlComputerT1');
  await key('Backspace');
  await key('ArrowRight');
  await key('ArrowRight');
  await page.mouse.move(2, 2);
  await snap('05-return');
  await key('Enter');
  await key('Tab');
  assert.ok(await map.evaluate(el => el.contains(document.activeElement)));
  await action('back').click();
  await focused(node(0));
  await pointAt(0);
  await page.mouse.move(4, 4);
  await snap('toggle-before');
  await itemPin.click();
  await checkNote(0, true, true);
  assert.ok((await marks()).items.includes('rocket'));
  await page.mouse.move(4, 4);
  await snap('toggle-after');
  await key('Escape');
  await focused(launch);
  assert.equal(await map.count(), 0);
  assert.ok(await panel.isVisible());
  assert.equal(await page.evaluate(() => craftView.selected), 'rocket');
  assert.equal(await panel.locator('[data-bookmark-item=rocket]').getAttribute('aria-pressed'), 'true');
  const pinned = await panel.locator('.ca-grid button:has(i)').evaluateAll(btns => btns.map(b => b.dataset.gt3dItem));
  assert.deepEqual(pinned.sort(), (await marks()).items.sort());
  const firstPage = await panel.locator('.ca-grid button').evaluateAll(nodes => nodes.map(n => n.dataset.gt3dItem));
  assert.deepEqual(firstPage.slice(0, pinned.length).sort(), pinned);
  // 中断开场时，待执行的帧不能再启动旧动画或改写选择。
  await launch.click();
  await key('ArrowRight');
  await focused(node(1));
  assert.ok(await action('skip').isHidden());
  await key('Escape');
  await launch.click();
  await page.mouse.move(330,275);
  await page.mouse.down();
  await page.mouse.move(400,305);
  await page.mouse.up();
  assert.ok(await map.evaluate(el => el.matches('.panned:not(.growing)') && !el.getAnimations({subtree:true}).length));
  await key('Escape');
  await launch.click();
  await page.emulateMedia({ reducedMotion:'reduce' });
  await action('skip').waitFor({state:'hidden'});
  assert.equal(await node(215).evaluate(el => getComputedStyle(el).opacity), '1');
  await key('Escape');
  for (const theme of ['ae','endfield','classic']) {
    for (const [width,height] of [[1440,900],[960,670],[651,844],[390,844]]) {
      await page.evaluate(t => { Game.state.settings.uiTheme = t; applyUITheme(); }, theme);
      await page.setViewportSize({ width, height });
      assert.ok(await launch.isVisible());
      await launch.click();
      assert.equal(await map.evaluate(el => el.getAnimations({ subtree:true }).length), 0);
      await checkNote(0, true, true);
      await node(2).click();
      await checkNote(2, true, true);
      await page.mouse.move(3, 3);
      await fit();
      await snap(theme + '-' + width);
      await wheel(1,Math.exp(.168));
      await wheel(-1,1);
      await fit();
      await action('close').click();
      await focused(launch);
    }
  }
  await panel.locator('#gt3d-chk-mini').click();
  await launch.click();
  await checkNote(0, true, true);
  await key('ArrowRight');
  await focused(node(1));
  if(await action('fold').isVisible())await action('fold').click();
  await action('lookup').click();
  assert.equal(await map.count(), 0);
  assert.equal(await page.evaluate(() => craftView.selected), input[0]);
  await panel.locator('[data-back]').click();
  assert.equal(await page.evaluate(() => craftView.selected), 'rocket');
  await page.evaluate(() => selectCatalogItem('collector'));
  await panel.locator('[data-bookmark-item=collector]').waitFor();
  await launch.click();
  assert.equal(await node(0).locator('svg').count(), 1);
  await page.setViewportSize({width:1440,height:900});
  await fit();
  await snap('svg-collector');
  await key('Escape');
  await focused(launch);
  await page.evaluate(() => selectCatalogItem('moltenSolderingAlloy'));
  await panel.locator('[data-bookmark-item=moltenSolderingAlloy]').waitFor();
  await launch.click();
  assert.match(await map.locator('.cs-caption strong').innerText(), /mB/);
  await fit();
  await snap('fluid');
  await key('Escape');
  await page.evaluate(() => selectCatalogItem('iron'));
  await panel.locator('[data-bookmark-item=iron]').waitFor();
  const detail = panel.locator('.ca-detail');
  const scroll = await detail.evaluate(el => { el.scrollTop = 18; return el.scrollTop; });
  assert.ok(scroll > 0);
  await launch.click();
  await key('Escape');
  assert.equal(await detail.evaluate(el => el.scrollTop), scroll);
  await focused(launch);
  // The atlas can promote a different recipe. Toggling it in the map changes only
  // the decoration until the next new center. History reopens the current recipe.
  await page.evaluate(() => selectCatalogItem('plank'));
  const saw = panel.locator('[data-bookmark-recipe=sawPlank]');
  await saw.click();
  await launch.click();
  assert.equal(await recipePin.getAttribute('data-bookmark-recipe'), 'sawPlank');
  await checkNote(0, false, true);
  await recipePin.click();
  assert.equal(await recipePin.getAttribute('data-bookmark-recipe'), 'sawPlank');
  await checkNote(0, false, false);
  await node(1).dblclick();
  await action('back').click();
  await focused(node(0));
  await node(0).click();
  assert.equal(await recipePin.getAttribute('data-bookmark-recipe'), 'plank');
  await key('Escape');
  assert.equal(await saw.getAttribute('aria-pressed'), 'false');
  assert.equal(await panel.locator('[data-rid]').first().getAttribute('data-rid'), 'plank');
  await launch.click();
  assert.equal(await recipePin.getAttribute('data-bookmark-recipe'), 'plank');
  await checkNote(0, false, false);
  await key('Escape');
  await page.evaluate(() => selectCatalogItem('water'));
  await panel.locator('[data-bookmark-recipe=pumpWater]').click();
  await launch.click();
  assert.equal(await map.locator('[data-ray]').count(), 0);
  await checkNote(0, false, true);
  await recipePin.click();
  await checkNote(0, false, false);
  await key('Escape');
  await page.evaluate(() => selectCatalogItem('log'));
  await panel.locator('[data-bookmark-item=log]').waitFor();
  await launch.click();
  assert.equal(await recipePin.count(), 0);
  await itemPin.click();
  await checkStar(0, true, false);
  await key('Escape');
  console.log('OK starmap favorites, native sync, growth, branches, controls, history, themes, mini, resize and focus', browser.version());
}

async function check(plugins, planTest, engine = browser) {
  const page = await engine.newPage({ hasTouch: planTest === checkGraph||planTest===checkStarfield,...(planTest===checkStarfield?{isMobile:true,deviceScaleFactor:3}:{}), viewport: { width: 1440, height: 900 } });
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
    if ((planTest === checkQuantities || planTest === checkUnified || planTest === checkPin) && pathname === '/gtidle-craft.user.js') {
      const body = readFileSync(path,'utf8').replace(/function solveCraftingChecklist\([^)]*\) \{/,
        '$& window.quantitySolves = (window.quantitySolves || 0) + 1;');
      return route.fulfill({contentType:'application/javascript',body});
    }
    return existsSync(path) ? route.fulfill({ path }) : route.abort();
  });
  if (planTest === checkEcho) await page.addInitScript(seedEcho);
  await page.goto('http://localhost/');
  assert.equal(await page.evaluate(() => EDITION.version), '0.13.12');
  assert.deepEqual(await page.evaluate(() => [...document.scripts].filter(s => s.src).map(s => new URL(s.src).pathname)),
    ['/script.bundle.js', ...plugins.map(name => '/gtidle-' + name + '.user.js')]);
  if (planTest) {
    await planTest(page);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
  if (process.argv.includes('--tooltip')) {
    console.log('Checking tooltips', plugins.join(' + '));
    await checkTooltips(page);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
  if (process.env.CRAFT_SHOTS && plugins.length === 1) {
    await captureViews(page);
    assert.deepEqual(errors, []);
    await page.close();
    return;
  }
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
  await checkHistory(page, panel, clickNative, plugins.length === 1);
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
    const natural = await grid();
    await panel.locator(item).click();
    assert.deepEqual(await marks(), { items: ['plank'], recipes: [] });
    assert.equal(await panel.locator(item).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await grid(), natural);
    await panel.locator(recipe).click();
    assert.deepEqual(await marks(), { items: ['plank'], recipes: ['plank'] });
    assert.ok(await page.evaluate(() => window.writes >= 2));
    assert.equal(await page.locator('#app [data-bookmarked-recipe="plank"]').count(), 1);
    assert.equal(await panel.locator(recipe).getAttribute('aria-pressed'), 'true');
    await clickNative(item);
    assert.deepEqual(await marks(), { items: [], recipes: ['plank'] });
    assert.deepEqual(await grid(), natural);
    assert.equal(await panel.locator(item).getAttribute('aria-pressed'), 'false');
    await clickNative(recipe);
    assert.deepEqual(await marks(), { items: [], recipes: [] });
    assert.deepEqual(await grid(), natural);
    const plankCards = () => panel.locator('[data-rid]').evaluateAll(nodes => nodes.map(n => n.dataset.rid));
    const saw = '[data-bookmark-recipe="sawPlank"]';
    assert.deepEqual(await plankCards(), ['plank', 'sawPlank']);
    await clickNative(saw);
    assert.deepEqual(await marks(), { items: [], recipes: ['sawPlank'] });
    assert.deepEqual(await plankCards(), ['sawPlank', 'plank']);
    assert.equal(await panel.locator(saw).getAttribute('aria-pressed'), 'true');
    await clickNative(saw);
    assert.deepEqual(await plankCards(), ['plank', 'sawPlank']);
    await search.fill('');
    await search.press('Enter');
    const unmarked = await grid();
    assert.ok(unmarked.indexOf('plank') > 0);
    await clickNative(item);
    assert.deepEqual(await grid(), ['plank', ...unmarked.filter(id => id !== 'plank')]);
    await clickNative(item);
    assert.deepEqual(await grid(), unmarked);
    await checkFavorites(page, panel);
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
    await panel.locator('.ca-grid [data-gt3d-item=iron]').click();
    const iron = panel.locator('[data-rid="iron"]');
    await iron.locator('[data-machine=order]').click();
    await iron.locator('[data-cs=native]').click();
    await page.locator('#dialog[open]').waitFor();
    assert.match(await page.locator('#dialog h2').innerText(), /添加订单/);
    assert.equal(await page.locator('#factory-order-n').inputValue(), '1');
    await page.locator('#factory-order-confirm').click();
    await page.locator('#dialog[open]').waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => Game.state.devices.some(d =>
      [d.order, ...(d.queue || [])].some(order => order?.recipe === 'iron'))));
    await iron.locator('[data-machine=locate]').click();
    await iron.locator('[data-cs=locate]').click();
    assert.deepEqual(await page.evaluate(() => [ui.tab, ui.factorySub, ui.boardExpanded]), ['factory', '连接', true]);
    await page.locator('#gt3d-checklist[data-paused=true]').waitFor({state:'attached'});
    await launch.press('Enter');
    await search.waitFor();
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
    const entry = panel.locator('[data-starmap]');
    await entry.click();
    assert.ok(await page.evaluate(() => document.querySelector('#craft-stars:modal').contains(
      document.elementFromPoint(innerWidth/2, innerHeight/2))));
    await key('Escape');
    assert.ok(await entry.evaluate(el => el === document.activeElement));
    assert.ok(await page.evaluate(() => window.__GTIDLE_3D_WIDGET__.open));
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
    await album.waitFor({ state: 'visible' });
    assert.equal(await album.getAttribute('role'), 'button');
    assert.equal(await album.getAttribute('tabindex'), '0');
    assert.match(await album.getAttribute('aria-label'), /机器全家福.*黑色剪影为未收集/);
    assert.equal(await album.locator('canvas').count(), 1);
    assert.equal(await album.locator('input,button,select,[tabindex]').count(), 0);
    // 3D 0.20.3 起全家福为铺满视口的沉浸式 canvas，不再有文字图例或固定像素采样。
    for (const [width, height] of [[1440, 900], [390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(({ width, height }) => {
        const box = document.querySelector('.ma-album')?.getBoundingClientRect();
        return box && Math.abs(box.width - width) < 2 && Math.abs(box.height - height) < 2;
      }, { width, height });
      const rect = await album.locator('canvas').evaluate(el => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, bitmap: [el.width, el.height] };
      });
      assert.ok(rect.width > 0 && rect.height > 0 && rect.x >= 0 && rect.y >= 0 &&
        rect.x + rect.width <= width + 0.5 && rect.y + rect.height <= height + 0.5, JSON.stringify(rect));
      assert.ok(rect.bitmap[0] > 0 && rect.bitmap[1] > 0, JSON.stringify(rect));
    }
    await key('Escape');
    await album.waitFor({ state: 'hidden' });
    // The current compact 3D toolbar hides the album button in landscape.
    await page.setViewportSize({width:1440,height:900});
    await page.locator('#gt3d-btn-guide').click();
    // navigation.occupied() guards the album. F9 resumes once the user dismisses it.
    await album.waitFor({state:'visible'});
    await key('F9');
    assert.ok(await album.isVisible());
    assert.ok(await page.evaluate(() => window.__GTIDLE_3D_WIDGET__.open));
    await key('Escape');
    await album.waitFor({state:'hidden'});
    await key('F9');
    await page.waitForFunction(() => !window.__GTIDLE_3D_WIDGET__.open);
    assert.ok(await album.evaluate(el => el.hidden));
  }
  assert.deepEqual(errors, []);
  console.log('OK', await page.evaluate(() => EDITION.version), plugins.join(' + '));
  await page.close();
}

try {
  if(process.argv.includes('--starfield')) await check(['craft'],checkStarfield);
  else if (process.argv.includes('--unified')) {
    await check(['craft'],checkUnifiedManual);
    await check(['craft'],checkUnified);
  }
  else if (process.argv.includes('--graph')) await check(['craft'],checkGraph);
  else if (process.argv.includes('--pin')) await check(['craft'], checkPin);
  else if (verifyQuantities) await check(['craft'], checkQuantities);
  else if (process.argv.includes('--echo')) await check(['craft'], checkEcho);
  else if (process.argv.includes('--starmap')) await check(['craft'], checkStarMap);
  else if (process.argv.includes('--layout')) {
    // Headless 默认隐藏滚动条。仅此用例恢复滚动条，保留原布局测试的视口基准。
    const scrolling = await chromium.launch({...launchOptions, ignoreDefaultArgs:['--hide-scrollbars']});
    try { await check(['craft'], checkScrollingSteps, scrolling); }
    finally { await scrolling.close(); }
    await check(['craft'], checkPlanLayout);
  }
  else if (!process.argv.includes('--tooltip')) await check(['craft'], checkPlanControls);
  if (!process.argv.includes('--starfield') && !process.argv.includes('--unified') && !process.argv.includes('--graph') && !process.argv.includes('--pin') && !process.argv.includes('--echo') && !process.argv.includes('--starmap') && !verifyQuantities) {
    const solo = process.argv.includes('--craft-only') || process.argv.includes('--layout');
    for (const plugins of solo ? [['craft']] : [['craft'], ['craft', '3d'], ['3d', 'craft']]) await check(plugins);
  }
} finally {
  await browser.close();
}
