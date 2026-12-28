import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export async function checkPin(page) {
  const dir = process.env.CRAFT_PIN_SHOTS;
  if (dir) mkdirSync(dir, { recursive:true });
  const $ = selector => page.locator(selector);
  const click = selector => $(selector).click();
  const panel = $('#gt3d-checklist');
  const pin = $('#gt3d-chk-pin');
  const plan = '#gt3d-chk-plan-sel';
  const switchPlan = async id => {
    await click(plan);
    await click('[role=menuitemradio][value="' + id + '"]');
    assert.equal(await $(plan).getAttribute('aria-expanded'), 'false');
  };
  const launch = '#gtidle-craft-launch';
  const open = async () => { await click(launch); await click('button[data-view=plan]'); };
  const shot = async name => { if (dir) await panel.screenshot({path:join(dir, name + '.png')}); };
  const tick = () => page.waitForTimeout(650);
  const focused = el => el.evaluate(b => b === document.activeElement);
  const saved = () => page.evaluate(() => JSON.parse(localStorage['gtidle3d.checklists.v1']));
  const key = k => page.keyboard.press(k);
  const solves = () => page.evaluate(() => window.quantitySolves);
  const pressed = async yes => assert.equal(await pin.getAttribute('aria-pressed'), String(yes));
  const demand = () => panel.evaluate(p => ({
    targets:[...p.querySelectorAll('[data-tqty]')].map(e => [e.dataset.tqty,e.value,e.previousElementSibling.getAttribute('aria-label')]),
    progress:p.querySelector('progress').value,
    materials:[...p.querySelectorAll('.gt3d-chk-mat .ca-link')].map(b => [b.innerText,b.getAttribute('aria-label')]),
    steps:[...p.querySelectorAll('[data-toggle-feed]')].map(b => [b.innerText,b.getAttribute('aria-label')]),
    byproducts:p.querySelector('.gt3d-chk-byp')?.innerText,
  }));
  await $(launch).waitFor();
  await open();
  await pressed(false);
  assert.equal(await pin.getAttribute('aria-disabled'), 'true');
  assert.match(await pin.getAttribute('aria-label'), /添加目标/);
  await page.evaluate(() => {
    const first = { id:'a',name:'备料',deductStock:true,checkedSteps:[],stopItems:['log','flint'],
      recipeOverrides:{plank:'plank'}, targets:[
        {itemId:'plank',qty:6,recipeId:'plank'}, {itemId:'stick',qty:2,recipeId:'sticks'},
        {itemId:'iron',qty:3,recipeId:'iron'},
      ] };
    const second = { ...first, id:'b',name:'备用',targets:[first.targets[0]] };
    localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({activeId:'a',plans:[first,second]}));
  });
  await page.reload();
  await $(launch).waitFor();
  const furnace = await page.evaluate(() => {
    Game.sandbox({powerGrid:false});
    const s = Game.state;
    s.mode = 'normal';
    s.inventory = {log:2,flint:1};
    s.gardens = {nextId:2,realms:[{id:'garden1',name:'花园 #1',portal:null}]};
    s.containers = [];
    s.devices = s.devices.filter(d => ['bench','furnace'].includes(d.type));
    s.edges = [];
    s.groups = [];
    s.bookmarks = {items:[],recipes:[]};
    Game.setDimension(ui.dim = 'overworld');
    render();
    return s.devices.find(d => d.type === 'furnace').id;
  });
  await open();
  const before = await saved();
  const unlocked = await pin.locator('path').getAttribute('d');
  assert.equal(await pin.innerText(), '');
  assert.equal(await pin.getAttribute('aria-label'), '固定此刻的清单需求');
  assert.deepEqual(await panel.evaluate(root => {
    const b = root.querySelector('#gt3d-chk-pin'), d = root.querySelector('#gt3d-chk-plan-sel');
    const rb = b.getBoundingClientRect(), rd = d.getBoundingClientRect();
    return { inSearch: !!b.closest('#gt3d-chk-add'), inPlan: !!b.closest('.gt3d-plan-bar'),
      beside: b.previousElementSibling === d, right: rb.left >= rd.right - 1,
      center: Math.abs((rb.top + rb.bottom - rd.top - rd.bottom) / 2) <= 1,
      icons: b.querySelectorAll('svg').length, text: b.innerText.trim() };
  }), { inSearch:false, inPlan:true, beside:true, right:true, center:true, icons:1, text:'' });
  assert.ok(await $('[data-craft-all-ready]').isVisible());
  const feed = $('[data-toggle-feed=plank]');
  const make = $('[data-craft-step=plank]');
  const check = $('[data-step-check=plank]');
  const order = '[data-order-rec=iron]';
  const confirm = '[data-step-rid=iron] [data-cs=order]';
  const submit = $('[data-step-rid=plank] [data-make]');
  const orders = () => page.evaluate(id => {
    const d = Game.node(id);
    return [d.order?.recipe ?? null, d.order?.batch ?? null, d.queue?.length ?? 0];
  }, furnace);
  await feed.click();
  await click('[data-stock]');
  // Inventory changed between paint and click. Pin the painted figures, but offer the new legal amount.
  await pin.evaluate(b => { Game.state.inventory.log = 4; b.click(); });
  assert.match(await feed.getAttribute('aria-label'), /当时可做 2\/4 批/);
  await make.click();
  assert.equal(await $('[data-step-rid=plank] [data-batch]').inputValue(),'4');
  assert.ok(await submit.isEnabled());
  assert.match(await $('.ca-pin-stock').innerText(), /本地现有 · 原木 4/);
  await pin.evaluate(b => { Game.state.inventory.log = 2; b.click(); });
  await pin.focus();
  await key('Space');
  await pressed(true);
  assert.equal(await pin.innerText(), '');
  assert.equal(await pin.locator('svg').count(), 1);
  assert.notEqual(await pin.locator('path').getAttribute('d'), unlocked);
  assert.ok(await pin.evaluate(el => el.classList.contains('active')));
  const tip = await pin.getAttribute('aria-label');
  assert.equal(await pin.getAttribute('data-craft-tip'), tip);
  assert.equal(tip, '已固定 · 来源：主世界 · 再点解除');
  await key('Shift+Tab');
  await key('Tab');
  assert.ok(await focused(pin));
  assert.equal(await $('.gtidle-craft-tip').innerText(), tip);
  await pin.hover();
  assert.equal(await $('.gtidle-craft-tip').innerText(), tip);
  assert.equal(await $('[data-craft-all-ready]').count(), 0);
  assert.deepEqual(await saved(), before);
  const frozen = await demand();
  const count = await solves();
  assert.ok(count > 0 && frozen.steps.length >= 3 && frozen.materials.length);
  assert.match(await feed.getAttribute('aria-label'), /当时可做 2\/4 批/);
  assert.match(await $('.ca-step-facts').innerText(), /当时持有/);
  assert.ok(frozen.materials.some(([name]) => name.includes('当时缺 2')));
  await page.mouse.move(5, 5);
  await shot('01-pinned');
  await tick();
  assert.equal(await solves(), count);
  await make.click();
  assert.equal(await $('[data-step-rid=plank] [data-batch]').inputValue(),'4');
  assert.ok(await submit.isDisabled());
  assert.match(await $('[data-step-rid=plank] .ca-context').innerText(),/本地可做 2 批/);
  await feed.focus();
  await feed.evaluate(b => { window.initialFeed = b; });
  await tick();
  assert.ok(await feed.evaluate(b => b === window.initialFeed && b === document.activeElement));
  await click('[data-step-rid=plank] .ca-presets button:last-child');
  assert.ok(await submit.isEnabled());
  await submit.evaluate(b => { Game.state.inventory.log = 0; b.click(); });
  assert.equal(await page.evaluate(() => Game.count('plank')), 0);
  assert.ok(await submit.isDisabled());
  await tick();
  assert.match(await $('.ca-pin-stock').innerText(), /原木 0/);
  await page.evaluate(() => { Game.state.inventory.plank = 8; });
  await tick();
  assert.ok(await $('[data-craft-step=sticks]').isVisible());
  assert.deepEqual(await demand(), frozen);
  assert.equal(await solves(), count);
  await $('[data-craft-step=sticks]').click();
  await click('[data-step-rid=sticks] [data-make]');
  assert.equal(await page.evaluate(() => Game.count('stick')), 2);
  assert.match(await $('[data-step-rid=sticks] .ca-receipt').innerText(), /已合成 1 批/);
  assert.deepEqual(await demand(), frozen);
  await page.evaluate(() => { Game.state.inventory.log = 1; });
  await make.waitFor();
  await tick();
  await make.click();
  await click('[data-step-rid=plank] .ca-presets button:last-child');
  assert.equal(await $('[data-step-rid=plank] [data-batch]').inputValue(),'1');
  await submit.click();
  const receipt = $('[data-step-rid=plank] .ca-receipt');
  await tick();
  assert.match(await receipt.innerText(), /已合成 1 批/);
  assert.deepEqual(await demand(), frozen);
  assert.deepEqual((await saved()).plans[0].checkedSteps, []);
  await page.evaluate(() => { Game.state.inventory.log = 3; });
  await submit.click();
  assert.match(await submit.innerText(), /确认/);
  assert.equal(await page.evaluate(() => Game.count('log')), 3);
  await check.focus();
  await key('Space');
  assert.ok(await check.isChecked() && await focused(check));
  assert.deepEqual(await demand(), frozen);
  assert.deepEqual((await saved()).plans[0].checkedSteps, ['plank']);
  await key('Space');
  assert.equal(await check.isChecked(), false);
  assert.deepEqual(await saved(), before);
  console.log('OK snapshot, inventory, manual validation, receipt, repeat warning and marks');

  for (const selector of ['[data-trem=plank]','[data-stop-item=plank]','.gt3d-chk-target [data-pick-rec=plank]']) {
    await click(selector);
    assert.ok(await focused(pin));
    assert.match(await $('.gt3d-feedback').innerText(), /解除固定/);
    assert.deepEqual(await saved(), before);
  }
  assert.ok(await $('[data-tqty=plank]').evaluate(b => b.readOnly));
  await $('#gt3d-chk-search').fill('木板');
  await click('[data-add-item=plank]');
  assert.deepEqual(await saved(), before);
  assert.ok(await focused(pin));
  assert.equal(await solves(), count);
  assert.deepEqual(await orders(), [null,null,0]);
  await click(order);
  await $(confirm).evaluate(b => {
    const submit = Game.order;
    try { Game.order = () => {}; b.click(); } finally { Game.order = submit; }
  });
  assert.deepEqual(await orders(), [null,null,0]);
  assert.match(await $('[data-step-rid=iron] .ca-receipt').innerText(), /未确认，请核对设备/);
  await $(confirm).evaluate((b,id) => { Game.node(id).paused = true; b.click(); }, furnace);
  assert.deepEqual(await orders(), [null,null,0]);
  await page.evaluate(id => { Game.node(id).paused = false; }, furnace);
  await tick();
  await $(confirm).evaluate(b => { Game.setDimension(ui.dim = 'garden1'); b.click(); });
  assert.deepEqual(await orders(), [null,null,0]);
  await tick();
  assert.equal(await $(confirm).count(), 0);
  assert.equal(await $('[data-step-rid=iron] [data-cs=locate]').count(), 0);
  await click(order);
  assert.deepEqual(await demand(), frozen);
  assert.equal(await pin.getAttribute('aria-label'), tip);
  await page.evaluate(() => { Game.setDimension(ui.dim = 'overworld'); });
  await click(order);
  await key('Escape');
  assert.ok(await focused($(order)));
  await click(order);
  await $(confirm).waitFor();
  assert.match(await $(confirm).innerText(), /下单 3 批/);
  await $(confirm).click();
  assert.match(await $(confirm).innerText(),/确认/);
  await shot('02-order');
  await $(confirm).click();
  assert.deepEqual(await orders(), ['iron',3,0]);
  assert.match(await $('[data-step-rid=iron] .ca-receipt').innerText(), /已接单 3 批，未确认交付/);
  await $(confirm).click();
  assert.match(await $('[data-step-rid=iron] .ca-result').innerText(), /请核对上次操作/);
  await key('Escape');
  await page.evaluate(id => { Game.node(id).itemBuffer.out.iron = 5; }, furnace);
  await tick();
  assert.deepEqual(await demand(), frozen);
  assert.equal(await solves(), count);
  await page.evaluate(() => { Game.state.inventory.log = 5; });
  await tick();
  await feed.focus();
  await feed.evaluate(b => { window.initialFeed = b; Game.state.inventory.log = 7; });
  await tick();
  assert.match(await $('.ca-pin-stock').innerText(), /原木 7/);
  assert.ok(await feed.evaluate(b => b === window.initialFeed && b === document.activeElement));
  await page.evaluate(() => { Game.state.inventory.log = 3; });
  await tick();
  await shot('03-receipts');
  console.log('OK edit guards, stale machine/world, verified order, buffer and frozen demand without solving');

  await click('[data-sky=step][data-rid=plank]');
  await $('#craft-stars').waitFor();
  await click('[data-cs=close]');
  assert.ok(await focused($('[data-sky=step][data-rid=plank]')));
  await click('[data-lookup=plank]');
  assert.equal(await panel.getAttribute('data-view'), 'atlas');
  await click('button[data-view=plan]');
  assert.deepEqual(await demand(), frozen);
  await key('Escape');
  assert.ok(await panel.isHidden());
  await click(launch);
  await pressed(true);
  assert.equal(await pin.getAttribute('aria-label'), tip);
  assert.deepEqual(await demand(), frozen);
  await switchPlan('b');
  await pressed(false);
  await pin.click();
  await pressed(true);
  await switchPlan('a');
  await pressed(true);
  assert.deepEqual(await demand(), frozen);
  assert.match(await receipt.innerText(), /已合成/);
  await switchPlan('b');
  await pressed(true);
  await click(plan);
  await click('#gt3d-chk-del');
  await click('#gt3d-plan-dialog [data-accept]');
  assert.equal((await saved()).plans.length, 1);
  await pressed(true);
  assert.deepEqual(await demand(), frozen);
  await click(plan);
  await click('#gt3d-chk-del');
  await click('#gt3d-plan-dialog [data-accept]');
  assert.deepEqual(await demand(), frozen);
  assert.equal((await saved()).plans[0].targets.length, 3);
  console.log('OK starmap, atlas, close/reopen, independent plans and deletion');

  const fit = async () => {
    const issues = await panel.evaluate(root => {
      const bad = [];
      for (const el of root.querySelectorAll('.gt3d-chk-add,.gt3d-plan-bar,#gt3d-chk-pin,.gt3d-chk-body,.gt3d-chk-step-main,[data-toggle-feed],.gt3d-chk-step-main button,.ca-receipt')) {
        if (el.scrollWidth > el.clientWidth + 1) bad.push(el.outerHTML.slice(0, 100));
      }
      for (const row of root.querySelectorAll('.gt3d-chk-step-main')) {
        const r = row.getBoundingClientRect();
        for (const el of row.querySelectorAll(':scope > *,[data-toggle-feed] > *')) {
          const b = el.getBoundingClientRect();
          if (!b.width || Math.abs(b.top+b.height/2-r.top-r.height/2)>1 || b.left<r.left-1 || b.right>r.right+1)
            bad.push(el.outerHTML.slice(0, 100));
        }
      }
      const button = root.querySelector('#gt3d-chk-pin'), r = button.getBoundingClientRect();
      if (r.width && r.height && !button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))) bad.push('covered');
      if (root.querySelector('[title],[data-tooltip]')) bad.push('native tooltip');
      return bad;
    });
    assert.deepEqual(issues, []);
  };
  for (const theme of ['classic','ae','endfield']) {
    await page.evaluate(t => { Game.state.settings.uiTheme = t; applyUITheme(); }, theme);
    for (const [width,height] of [[390,844],[960,670]]) {
      await page.setViewportSize({width,height});
      await fit();
      await click('#gt3d-chk-mini');
      assert.equal(await pin.isVisible(), false);
      assert.equal(await pin.getAttribute('aria-label'), tip);
      await fit();
      await feed.focus();
      await key('Enter');
      assert.equal(await feed.getAttribute('aria-expanded'), 'false');
      await key('Space');
      assert.equal(await feed.getAttribute('aria-expanded'), 'true');
      assert.ok(await focused(feed));
      if (width === 960) {
        await feed.blur();
        await page.mouse.move(5, 5);
        await shot('mini-' + theme);
      }
      await click('#gt3d-chk-mini');
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await pin.press('Enter');
  await pressed(false);
  assert.equal(await $('.ca-receipt').count(), 0);
  assert.equal(await feed.count(), 0);
  assert.equal(await $('[data-step-rid=iron]').count(), 0);
  assert.equal(await $('progress').first().evaluate(p => p.value), 3);
  console.log('OK themes, mini, one-line controls, keyboard focus, immediate recomputation');

  await page.evaluate(() => { Game.state.inventory.plank = 0; });
  await $('[data-craft-all-ready]').waitFor();
  await pin.click();
  await pressed(true);
  await make.evaluate(b => { Game.state.bookmarks.recipes.push('plank'); b.click(); });
  assert.equal(await page.evaluate(() => Game.count('log')), 3);
  assert.match(await $('.ca-pin-warning').innerText(), /计划已变/);
  assert.equal(await make.count(), 0);
  await pin.click();
  await pressed(false);
  await pin.click();
  await page.evaluate(() => { Game.state.settings.strict = !Game.state.settings.strict; });
  await $('.ca-pin-warning').waitFor();
  await pin.click();
  await page.evaluate(() => { Game.setDimension(ui.dim = 'garden1'); });
  await tick();
  await pin.click();
  await pressed(true);
  assert.match(await pin.getAttribute('aria-label'), /来源：花园 #1/);
  await page.evaluate(() => { Game.setDimension(ui.dim = 'overworld'); });
  await tick();
  assert.match(await pin.getAttribute('aria-label'), /来源：花园 #1/);
  await click(order);
  assert.ok(await $('[data-step-rid=iron] [data-cs=locate]').isVisible());
  await click(order);
  // A second same-origin document changes the persisted plan, including its inventory policy.
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const key = 'gtidle3d.checklists.v1';
    const store = JSON.parse(localStorage[key]);
    store.plans[0].targets[0].qty = 22;
    store.plans[0].deductStock = false;
    frame.contentWindow.localStorage.setItem(key, JSON.stringify(store));
    frame.remove();
  });
  await $('.ca-pin-warning').waitFor();
  assert.equal(await $('[data-tqty=plank]').inputValue(), '6');
  assert.equal(await $('#gt3d-chk-deduct').count(), 0);
  assert.equal(await make.count(), 0);
  await pin.click();
  assert.equal(await $('[data-tqty=plank]').inputValue(), '22');
  assert.equal(await $('[data-step-rid=iron]').count(), 0);
  assert.doesNotMatch(await panel.innerText(), /理论用量|扣库存/);
  await check.check();
  assert.equal((await saved()).plans[0].deductStock, true);
  await pin.click();
  await pressed(true);
  await page.evaluate(() => { Game.sandbox({powerGrid:false}); });
  await tick();
  await pressed(false);
  await pin.click();
  await pressed(true);
  await key('Escape');
  await page.evaluate(() => { Game.importSave(JSON.stringify(Game.state)); });
  await click(launch);
  await pressed(false);
  await pin.click();
  await pressed(true);
  await page.reload();
  await open();
  await pressed(false);
  assert.equal(await $('.ca-receipt').count(), 0);
  console.log('OK bookmark, strict and external plan changes, state replacement, import while closed and page reload');

  // v6 acceptance example. Two missing diodes require one batch of four.
  const diode = await page.evaluate(() => {
    const recipe = Catalog.recipes('diode', 'makes').find(r => r.n === 4 && r.audited && !r.blocked);
    const targets = [{itemId:'diode',qty:2,recipeId:recipe.id}];
    localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({activeId:'garden',plans:[
      {id:'garden',name:'花园备料',targets,deductStock:true,checkedSteps:[],stopItems:[],recipeOverrides:{}},
    ]}));
    return recipe.id;
  });
  await page.reload();
  await $(launch).waitFor();
  await page.evaluate(() => {
    const s = Game.state;
    s.inventory = {};
    s.containers = [];
    s.devices = [];
    s.gardens = {nextId:2,realms:[{id:'garden1',name:'花园 #1',portal:null}]};
    Game.setDimension(ui.dim = 'garden1');
  });
  await open();
  await pin.click();
  const garden = await demand();
  assert.match(garden.targets[0][2], /当时还需 2/);
  const batch = $('[data-toggle-feed="' + diode + '"]');
  assert.match(await batch.getAttribute('aria-label'), /二极管 ×4 · 计划 1批/);
  await page.evaluate(() => { Game.state.inventory.diode = 2; });
  await tick();
  assert.deepEqual(await demand(), garden);
  await page.evaluate(() => { Game.setDimension(ui.dim = 'overworld'); });
  await tick();
  assert.deepEqual(await demand(), garden);
  await page.mouse.move(5, 5);
  await shot('04-garden-diode');
  await pin.click();
  assert.equal(await batch.count(), 0);
  assert.equal(await panel.locator('progress').evaluate(p => p.value), 1);
  console.log('OK garden diodes: 2 missing, 1 batch of 4, replenish locally, return to overworld, unpin');
}
