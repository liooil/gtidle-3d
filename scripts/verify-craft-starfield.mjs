import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
// Archived 1.11 assembler scenario. Keep stock and recipe choices local to
// the disposable browser, with no dependency on the design files.
const assembler = {
  inventory: {
    copperBolt: 28,
    circuitIntegratedGood: 2,
    circuitChipRam: 96,
    tinFineWire: 24,
    advancedCircuit: 1,
    circuitPartsTransistor: 0,
    electrumFineWire: 176,
    siliconSG: 0,
    siliconSGPlate: 0,
    emitterHV: 0,
    circuitChipILC: 8,
    robotArmHV: 1,
    moltenPlastic: 47936,
    circuitEV: 1,
    copperFineWire: 44,
    hvCircuitAssembler: 0,
    moltenSolderingAlloy: 31968,
    diode: 2,
    goldCable1: 11,
    hullHV: 0,
    conveyorModuleHV: 2,
    platinumBolt: 112,
    galliumArsenideSmallDust: 4,
    casingHV: 1,
    circuitBoardPlasticAdvanced: 131,
    copper: 2048,
  },
  books: [
    'hv_lv_craft_MetaGeneratedItem01_4294',
    'hv_lv_core_CircuitAssemblerRecipes_736',
    'hv_lv_craft_MetaGeneratedItem01_4260',
    'lv_gt_AssemblerRecipes_2850',
    'lv_cable_Gold1',
    'lv_core_CircuitAssemblerRecipes_650',
    'lv_core_AssemblerRecipes_4281',
    'lv_fine_Copper',
    'lv_partSplit_dustSmallGalliumArsenide',
    'nativeParts_cut_bolt_Copper_distilledWater',
    'lv_core_AssemblerRecipes_4395',
    'mv_plate_SiliconSG',
    'nativeParts_extrude_bolt_ingot_Platinum',
    'lv_melt_SolderingAlloy',
    'hv_lv_craft_MetaGeneratedItem01_4147',
    'hv_lv_craft_MetaGeneratedItem01_4183',
    'mv_extrude_stickStainlessSteel',
    'mv_extrude_stickSteel',
    'lv_polarize_Steelstick',
    'mv_packWire_Electrum4',
    'mv_wire_Electrum',
    'lv_wire_Gold',
    'lv_cable_Silver2',
    'lv_wirePack_Silver2',
    'lv_wire_Silver',
    'nativeRubber_solid_plate',
  ],
};
async function open(page, depth = 4, mode = 'fixed') {
  const plan = await page.evaluate(
    ({ depth, mode }) => {
      const root = mode === 'wood' ? 'oakDrawer' : 'hvCircuitAssembler',
        id = mode === 'wood' ? 'oakDrawer' : 'hv_lv_craft_MTERecipeLoader_467',
        books = [],
        seen = new Set();
      let level = [root];
      for (let i = 0; i <= depth; i++) {
        const next = [];
        for (const k of level) {
          if (seen.has(k)) continue;
          seen.add(k);
          const r = Catalog.recipes(k, 'makes').find((r) => r.audited && !Object.keys(r.input || {}).includes(k));
          if (!r) continue;
          if (k !== root) books.push(r.id);
          next.push(...Object.keys(r.input || {}));
        }
        level = next;
      }
      const inventory = {
        copper: 2048,
        gold: 50,
        aluminium: 416,
        steelRod: 18,
        diode: 2,
        coalDust: 675,
        resistor: 164,
        redAlloyWire1: 28,
        vacuumTube: 86,
      };
      if (depth === 2)
        Object.assign(inventory, {
          robotArmHV: 1,
          circuitEV: 1,
          emitterHV: 1,
          conveyorModuleHV: 2,
          hullHV: 1,
          goldCable1: 1,
          goldWire1: 44,
          aluminium: 112,
        });
      const plan = {
        id: 'a',
        name: '默认清单',
        targets: mode === 'free' ? [] : [{ itemId: root, qty: 1, recipeId: id }],
        recipeOverrides: {},
        stopItems: [],
        checkedSteps: [],
        deductStock: true,
      };
      localStorage.setItem('gtidle3d.checklists.v1', JSON.stringify({ activeId: 'a', plans: [plan] }));
      return {
        root,
        inventory,
        books: mode === 'wood' ? ['oakDrawer', 'woodSlab', 'chest', 'plank', 'flint'] : mode === 'free' ? [] : books,
      };
    },
    { depth, mode },
  );
  if (mode === 'plate') Object.assign(plan, assembler);
  await page.reload();
  await page.locator('#gtidle-craft-launch').waitFor();
  await page.evaluate(({ root, books, inventory }) => {
    Game.sandbox({ powerGrid: false });
    const s = Game.state;
    Object.assign(s, {
      mode: 'normal',
      inventory,
      containers: [],
      devices: s.devices.filter((d) => d.type === 'bench'),
      edges: [],
      groups: [],
      bookmarks: { items: [root, 'diode', 'glassDust'], recipes: books },
    });
    s.settings.strict = true;
    render();
    selectCatalogItem('log', 'uses', false);
    craftView.history.length = craftView.future.length = 0;
    if (!books.length) selectCatalogItem(root);
  }, plan);
  const tap = (sel) => page.locator(sel).first().tap();
  await tap('#gtidle-craft-launch');
  if (mode === 'free') {
    await tap('button[data-view=atlas]');
    await tap('[data-starmap]');
  } else {
    await tap('button[data-view=plan]');
    if (mode === 'fixed') await tap('#gt3d-chk-pin');
    await tap('[data-sky=target]');
  }
  await page.locator('#craft-stars:not(.growing)').waitFor();
  await page.waitForTimeout(530);
  return plan;
}

// Fingerprints of ordered instances and every directed parent edge, captured
// from the same assembler fixtures in 1.12.1. No positions enter the digest.
const topology = {
  25: 'b233491d52c6fc20b0a46e075d54635d3f90899faec7a9aa9a13c047f49dd1cc',
  58: '792808908ea0c41e729abed8d2a3326697aedf6ce99f79d5f429f00cee58b8a7',
  110: '4ef3c617f01afc8597132c82e67bc475c94c990f74de640e80a67d340d758411',
  216: '2fcc58cd2f1c825d87197a71ae89c9bb2207b258426e572cddb646bc80f183d2',
};

async function geometry(p) {
  const data = await p.evaluate(() => {
    const root = document.querySelector('#craft-stars'),
      q = (s) => root.querySelector(s),
      all = (s) => [...root.querySelectorAll(s)];
    const world = q('.cs-world').getBoundingClientRect(),
      ox = world.left + world.width / 2,
      oy = world.top + world.height / 2;
    const scale = world.width / 1100;
    const v = all('[data-star]').map((e, i) => {
      const r = e.getBoundingClientRect(),
        u = e.querySelector('.cs-ratio'),
        t = u?.getBoundingClientRect();
      const hit = (b) =>
        document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[data-star]') === e;
      return {
        i,
        id: e.querySelector('[data-recipe-item]')?.dataset.recipeItem,
        txt: u?.textContent || '',
        island: +e.dataset.island,
        diameter: world.width,
        depth: +e.dataset.depth,
        x: r.left + r.width / 2 - ox,
        y: r.top + r.height / 2 - oy,
        size: r.width,
        hit: hit(r),
        stretch: +e.style.getPropertyValue('--stretch') || 1,
        textHit: t && hit(t),
        box: t && { x: t.left - ox, y: t.top - oy, w: t.width, h: t.height },
      };
    });
    const seen = new Set();
    const edges = all('[data-ray]').map((e) => {
      const a = +e.dataset.from,
        b = +e.dataset.ray,
        length = e.getTotalLength(),
        ps = [],
        steps = Math.ceil((length * scale) / .9);
      for (let j = 0; j <= steps; j++) {
        const p = e.getPointAtLength((length * j) / steps);
        ps.push({ x: p.x * scale, y: p.y * scale });
      }
      const alt = seen.has(b);
      seen.add(b);
      return { a, b, alt, elbow:e.getAttribute('d').includes('L'), length: length * scale, ps };
    });
    return { v, edges };
  });

  const { v, edges } = data;
  if (topology[v.length]) {
    const signature = JSON.stringify([v.map(p => p.id), edges.map(e => [e.a, e.b]).sort()]);
    assert.equal(createHash('sha256').update(signature).digest('hex'), topology[v.length]);
    assert.equal(new Set(v.map(p=>p.island)).size, Math.round(.8*Math.sqrt(v.length)));
  }
  let minimum=Infinity;
  for (const p of v) for (const q of v.slice(0,p.i)) {
    const distance=Math.hypot(p.x-q.x,p.y-q.y);
    assert.ok(distance >= (p.size+q.size)/2, 'colliding stars '+p.i+' and '+q.i);
    minimum=Math.min(minimum,distance);
  }
  if(v.length===216){
    const {width,height}=p.viewportSize();
    if(width===390 && height===844)assert.ok(minimum>=22, 'phone separation '+minimum);
    if(width===1440)assert.ok(minimum>=37, 'desktop separation '+minimum);
  }
  const endpoints = edges.every(({ a, b, ps }) =>
    [a, b].every((i, j) => Math.hypot(ps.at(-j).x - v[i].x, ps.at(-j).y - v[i].y) < 1),
  );
  // Each curve is sampled at most 0.9 CSS px apart. Its endpoints are the only permitted stars.
  for (const { a, b, ps } of edges) {
    for (const p of v) {
      if (p.i === a || p.i === b) continue;
      const r = p.box;
      const crossed = ps.some(
        ({ x, y }) =>
          (x - p.x) ** 2 + (y - p.y) ** 2 < (p.size / 2) ** 2 ||
          (r && x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h),
      );
      assert.ok(!crossed, `wire ${a}→${b} obscured by star ${p.i}`);
    }
  }
  const labels = v.filter((i) => i.box),
    overlaps = [];
  for (const p of labels)
    for (const q of v)
      if (p !== q) {
        const l = p.box;
        for (const r of [q.box, { x: q.x - q.size / 2, y: q.y - q.size / 2, w: q.size, h: q.size }])
          if (r && l.x < r.x + r.w && l.x + l.w > r.x && l.y < r.y + r.h && l.y + l.h > r.y) overlaps.push([p.i, q.i]);
      }
  return {
    ...data,
    info: {
      endpoints,
      overlaps,
      hit: v.filter((i) => i.hit).length,
      nums: labels.length,
      digits: v.filter((i) => i.textHit).length,
    },
  };
}
export async function checkStarfield(page) {
  const out = process.env.CRAFT_FIELD_SHOTS;
  const $ = (s) => page.locator('#craft-stars ' + s);
  const act = (key) => $('[data-cs="' + key + '"]');
  const snap = async (name) => {
    if (out) await page.screenshot({ path: join(out, name + '.png'), scale: 'css', timeout: 30000 });
  };
  const move = async (w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(260);
  };
  const stack = () =>
    page.evaluate(() => ({
      id: craftView.selected,
      mode: craftView.mode,
      h: craftView.history.map((e) => e.id + ':' + e.mode),
      f: craftView.future.map((e) => e.id + ':' + e.mode),
    }));
  const shot = async (name) => {
    await page.waitForTimeout(120);
    await snap(name);
  };
  await page.addInitScript(() => localStorage.removeItem('idle-greg-save-v081-moon'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await move(390, 844);
  const cases = [];
  for (const [mode, depth, n, m, l] of [
    ['fixed', 2, 56, 72, 35],
    ['fixed', 3, 110, 146, 104],
    ['free', 0, 216, 245, 9],
    ['wood', 1, 7, 8, 7],
  ]) {
    await open(page, depth, mode);
    if (mode === 'free') assert.equal(await $('.cs-switch').isVisible(), false);
    else {
      assert.equal(await $('button[data-display=demand]').getAttribute('aria-pressed'), 'true');
      assert.equal(await $('[data-star]').count(), l);
      assert.equal(await $('.cs-ratio').count(),l);
      if (mode==='fixed') assert.equal(await $('.cs-stamp').count(),1);
      await $('button[data-display=all]').tap();
    }
    const positive = await $('[data-star]').evaluateAll(nodes => nodes.filter(b =>
      Game.count(b.querySelector('[data-recipe-item]').dataset.recipeItem,ui.dim)>0).length);
    assert.equal(await $('[data-short],.cs-ratio b').count(),0);
    for (const [w, h] of [
      [390, 844],
      [376, 794],
      [390, 667],
      [360, 800],
      [651, 844],
      [960, 670],
      [1440, 900],
    ]) {
      await move(w, h);
      const k = n + '-' + w + 'x' + h;
      await snap(k);
      if (out && n===216 && (w===1440||w===390&&h===844)) {
        for(const theme of ['ae','endfield','classic']){
          await page.evaluate(t=>{Game.state.settings.uiTheme=t;applyUITheme()},theme);
          if(theme!=='classic')await shot(k+'-'+theme);
        }
      }
      const g = await geometry(page),
        notice = await $('.cs-note').boundingBox();
      console.log(k, g.v.length, g.edges.length, g.info, notice.height);
      if (out) writeFileSync(join(out, k + '.json'), JSON.stringify(g));
      assert.equal(g.v.length, n);
      assert.equal(g.edges.length, m);
      assert.deepEqual(g.info, { hit: n, digits: positive, nums: positive, endpoints: true, overlaps: [] });
      assert.equal(await $('.cs-title').isVisible(), w > 890);
      assert.equal(await act('reset').isVisible(), false);
      assert.equal(await $('.cs-pins').isVisible(), w > 890);
      assert.equal(await act('fold').isVisible(), w <= 890);
      if (w <= 890) {
        assert.equal(await $('.cs-note .cs-items:visible').count(), 0);
        assert.equal(await act('lookup').isVisible(), false);
        assert.equal(await $('.cs-note .cs-stamp:visible').count(), 0);
        assert.ok(Math.abs(notice.height - (h < 711 ? 116 : 127)) <= 2);
      }
      const bounds = await page.evaluate(() => {
        const note = document.querySelector('.cs-note').getBoundingClientRect();
        const bad = [...document.querySelectorAll('[data-star],.cs-ratio')].filter((e) => {
          const b = e.getBoundingClientRect();
          return (
            b.x < 0 ||
            b.y < 0 ||
            b.right > innerWidth ||
            b.bottom > innerHeight ||
            (b.right > note.left && b.bottom > note.top && b.left < note.right && b.top < note.bottom)
          );
        });
        return bad.map((e) => e.outerHTML.slice(0, 90));
      });
      assert.deepEqual(bounds, []);
      const tall = await $('[data-star] img').evaluateAll((images) =>
        images
          .filter((i) => i.naturalHeight > i.naturalWidth * 2)
          .map((i) => {
            const box = i.getBoundingClientRect(),
              outer = i.closest('[data-star]').getBoundingClientRect();
            return [
              i.naturalWidth,
              i.naturalHeight,
              box.width,
              box.height,
              outer.height,
              getComputedStyle(i).objectFit,
            ];
          }),
      );
      for (const [, , w, h, outer, fit] of tall) {
        assert.ok(Math.abs(w - h) < 0.1 && h < outer);
        assert.equal(fit, 'cover');
      }
      if (tall.length && w === 390 && h === 844) console.log('cropped', tall);
      cases.push(k);
    }
    await move(390, 844);
    if (n === 56) {
      const root=$('[data-star="0"]');
      const label=root.locator('.cs-ratio');
      assert.equal(await label.count(),0);
      const original=await root.elementHandle();
      const set=async qty=>{
        await page.evaluate(q=>Game.state.inventory.hvCircuitAssembler=q,qty);
        await page.waitForFunction(q=>document.querySelector('[data-star="0"]').ariaLabel.includes('拥有 '+q),qty);
        assert.ok(await original.evaluate(b=>b.isConnected));
        assert.equal(await root.textContent(),qty?String(qty):'');
        assert.match(await $('.cs-reading').innerText(), new RegExp('持有\\s*'+qty));
      };
      await set(7);
      await $('button[data-display=demand]').tap();
      assert.equal(await label.innerText(),'0/1');
      assert.match(await $('.cs-stamp').innerText(),/固定时/);
      await shot('fixed-demand');
      assert.deepEqual(await $('button[data-display=all]').evaluate(b=>{
        b.click();
        const star=document.querySelector('[data-star="0"]');
        return [star.textContent,star.ariaLabel.includes('拥有 7'),!!star.querySelector('b')];
      }),['7',true,false]);
      await shot('fixed-explore');
      assert.equal(await $('.cs-stamp').count(),0);
      assert.equal(await $('.cs-lock').textContent(),'');
      const stable=await root.elementHandle();
      await page.evaluate(()=>Game.state.inventory.hvCircuitAssembler=0);
      await page.waitForFunction(()=>document.querySelector('[data-star="0"]').ariaLabel.includes('拥有 0'));
      assert.equal(await label.count(),0);
      assert.ok(await stable.evaluate(b=>b.isConnected));
      const first = await stack();
      assert.deepEqual(first, { id: 'hvCircuitAssembler', mode: 'makes', h: ['log:uses'], f: [] });
      assert.equal(await act('fold').getAttribute('aria-expanded'), 'false');
      assert.match(await act('back').getAttribute('aria-label'), /返回上一物品.*用途/);
      await act('fold').tap();
      await shot('details');
      assert.equal(await act('fold').getAttribute('aria-expanded'), 'true');
      const expanded = await $('.cs-note').boundingBox();
      console.log('expanded', expanded.height);
      assert.ok(expanded.height < 286);
      assert.ok(await act('preview').isVisible());
      await act('preview').tap();
      await shot('action');
      assert.match(await $('.cs-face').innerText(),/本次 1 批 · 固定清单预填/);
      assert.equal(await act('back').isVisible(), false);
      assert.equal(await $('.ca-operation [data-batch]').inputValue(), '1');
      assert.deepEqual(
        await $('.ca-operation .ca-slot :is(img,svg)').evaluateAll((list) =>
          list.filter((e) => e.getBoundingClientRect().width > 23).map((e) => e.outerHTML.slice(0, 50)),
        ),
        [],
      );
      await gestures(page, snap, true);
      await act('dismiss').tap();
      await act('fold').tap();
      await $('[data-star="1"]').tap();
      await act('fold').tap();
      assert.deepEqual(await stack(), first);
      await act('root').tap();
      await shot('arm');
      assert.equal((await stack()).id, 'robotArmHV');
      assert.equal((await stack()).h.length, 2);
      await act('back').tap();
      assert.equal((await stack()).id, first.id);
      await page.keyboard.press('ArrowRight');
      assert.equal((await stack()).f.length, 1);
      await page.keyboard.press('Home');
      assert.equal(await $('[data-star="0"]').getAttribute('aria-pressed'), 'true');
      await page.keyboard.press('Shift+Backspace');
      assert.equal((await stack()).id, 'robotArmHV');
      await page.keyboard.press('Backspace');
      await act('back').tap();
      assert.equal((await stack()).mode, 'uses');
      assert.equal(await act('back').isDisabled(), true);
      await act('forward').tap();
      await $('[data-star="2"]').tap();
      await page.keyboard.press('Enter');
      assert.equal((await stack()).f.length, 0);
      assert.ok(await act('forward').isDisabled());
      const last = await stack();
      await act('close').tap();
      assert.deepEqual(await stack(), last);
      await page.evaluate(() => {
        selectCatalogItem('log', 'makes');
        selectCatalogItem('log', 'uses');
      });
      await page.locator('button[data-view=atlas]').click();
      await page.locator('[data-starmap]').click();
      assert.equal((await stack()).mode, 'uses');
      await act('back').tap();
      assert.equal((await stack()).mode, 'makes');
      await act('forward').tap();
      assert.equal((await stack()).mode, 'uses');
      await act('close').tap();
      assert.equal(await page.locator('.ca-pages [data-mode=uses]').getAttribute('aria-pressed'), 'true');
    } else {
      if (n === 7) {
        await page.evaluate(() => {
          ITEMS.plank.name = '加长的木板 · Long Plank for a Workshop with a Very Long Name';
        });
        await $('[data-star]:has([data-recipe-item=plank])').tap();
        await shot('long-name');
        assert.match(await $('.cs-name-line').innerText(), /Long Plank/);
        assert.ok(await $('.cs-note').evaluate((e) => e.scrollWidth <= e.clientWidth));
        await act('fold').tap();
        await page.keyboard.press('Escape');
        assert.equal(await act('fold').getAttribute('aria-expanded'), 'false');
      }
      if (n === 216 || n === 110) await gestures(page, snap, false);
      if (n === 216) {
        for (const [width,height] of [[390,844],[1440,900]]) {
          await move(width,height);
          await page.keyboard.press('0');
          const before=await geometry(page);
          assert.equal(before.v[92].id,'resistor');
          await $('[data-star="92"]').tap();
          assert.deepEqual(await $('.cs-rays .lit').evaluateAll(lines=>lines.map(l=>+l.dataset.ray)),[1,11,44,92]);
          await shot('trace-'+width);
          const original=await page.evaluate(()=>{
            const stock={...Game.state.inventory};
            for(const e of document.querySelectorAll('[data-star] [data-recipe-item]'))
              Game.state.inventory[e.dataset.recipeItem] ||= 123;
            Game.state.inventory.resistor=12345678;
            return stock;
          });
          await page.waitForFunction(()=>document.querySelectorAll('.cs-ratio').length===216);
          const full=await geometry(page);
          assert.deepEqual(full.info,{hit:216,digits:216,nums:216,endpoints:true,overlaps:[]});
          const coords=g=>g.v.map(p=>[p.x,p.y]);
          assert.deepEqual(coords(full),coords(before));
          assert.equal(await $('[data-star="92"] .cs-ratio').innerText(),'12345678');
          await shot('full-'+width);
          if(out)writeFileSync(join(out,'full-'+width+'.json'),JSON.stringify(full));
          await page.evaluate(s=>Game.state.inventory=s,original);
          await page.waitForFunction(()=>document.querySelectorAll('.cs-ratio').length===9);
          assert.deepEqual((await geometry(page)).edges,before.edges);
        }
        await move(390,844);
      }
      if (n === 110) {
        await $('button[data-display=demand]').tap();
        assert.equal(await $('[data-star]').count(), 104);
        await page.evaluate(() => Game.state.bookmarks.recipes.push('plank'));
        await $('.cs-lock').filter({ hasText: '计划已变' }).waitFor({ timeout: 4500 });
        assert.equal(await act('fold').getAttribute('aria-expanded'), 'false');
        await shot('stale');
        assert.ok((await $('.cs-note').boundingBox()).height <= 127);
        assert.equal((await geometry(page)).info.digits, positive);
        assert.equal(await $('.cs-switch').isVisible(), false);
        assert.equal(await $('[data-star]').count(), n);
        console.log('OK stale snapshot visible on folded tag');
      }
      await act('close').tap();
    }
  }
  console.log('OK geometry, tap, history, two fingers', cases.length);
  await checkPlate(page, { move, stack, shot, out });
}
async function gestures(p, snap, isolated) {
  const c = await p.context().newCDPSession(p);
  const send = async (type, ...points) => {
    await c.send('Input.dispatchTouchEvent', {
      type: 'touch' + type,
      touchPoints: points.map(([x, y], i) => ({ id: i + 1, x, y })),
    });
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  };
  const pair = (x, y, d) => [
    [x - d / 2, y],
    [x + d / 2, y],
  ];
  const sample = () =>
    p.evaluate(() => {
      const b = document.querySelector('.cs-world').getBoundingClientRect();
      return {
        x: b.left,
        y: b.top,
        z: b.width / 390,
        i: document.querySelector('[data-star][aria-pressed=true]').dataset.star,
        l: document.querySelectorAll('.cs-ratio').length,
      };
    });
  const before = await sample();
  if (isolated) {
    await send('Start', ...pair(180, 641, 70));
    await send('Move', ...pair(180, 644, 140));
    await send('End');
    assert.deepEqual(await sample(), before);
    await c.detach();
    return;
  }
  await send('Start', ...pair(186, 371, 80));
  await send('Move', ...pair(187, 372, 81));
  if (await p.locator('[data-star]').count() === 110) {
    await p.locator('button[data-display=demand]').evaluate((b) => b.click());
    assert.equal(await p.locator('[data-star]').count(), 110);
  }
  assert.deepEqual(await sample(), before);
  for (let i = 1; i <= 12; i++) {
    const x = 186 + i,
      y = 371 + 2 * i;
    await send('Move', ...pair(x, y, 80 + i * 14));
    const v = await sample();
    assert.equal(v.l, before.l);
    assert.equal(v.i, before.i);
    assert.ok(Math.abs(v.z - 1 - (i * 14) / 80) < 0.001);
    assert.ok(Math.hypot(v.x + v.z * (186 - before.x) - x, v.y + v.z * (371 - before.y) - y) < 1);
  }
  await send('End');
  const pinch = await sample();
  assert.ok(Math.abs(pinch.z - 3.1) < 0.001);
  await snap('pinch-' + before.l);
  assert.equal(await p.locator('.cs-caption strong').isVisible(), true);
  assert.equal(
    await p.locator('[data-cs=fold]').evaluate((b) => getComputedStyle(b).backgroundColor),
    'rgba(0, 0, 0, 0)',
  );
  await send('Start', [195, 381]);
  await send('Move', [245, 401]);
  await send('End');
  const pan = await sample();
  assert.ok(Math.abs(pan.x - pinch.x - 50) < 1);
  await p.locator('[data-cs=reset]').tap();
  await p.waitForTimeout(130);
  assert.deepEqual(await sample(), before);
  await send('Start', ...pair(195, 370, 48));
  await send('Move', ...pair(195, 370, 300));
  await send('End');
  assert.equal((await sample()).z, 5);
  await send('Start', ...pair(195, 370, 300));
  await send('Move', ...pair(195, 370, 35));
  await send('End');
  assert.deepEqual(await sample(), before);
  await send('Start', ...pair(180, 360, 72));
  await send('Move', ...pair(180, 360, 130));
  await send('Cancel');
  assert.equal((await sample()).i, before.i);
  await p.keyboard.press('0');
  assert.deepEqual(await sample(), before);
  // A second finger landing almost on the first must not amplify sensor noise.
  await send('Start', ...pair(150, 320, 8));
  await send('Move', ...pair(150, 320, 14));
  await send('End');
  assert.deepEqual(await sample(), before);
  const touch = await p.evaluate(() => {
    const e = [...document.querySelectorAll('.cs-ratio')].find((e) => e.closest('[data-star]').dataset.star !== '0');
    const t = e.getBoundingClientRect();
    return [t.x + t.width / 2, t.y + t.height / 2, e.closest('[data-star]').dataset.star];
  });
  await p.touchscreen.tap(touch[0], touch[1]);
  assert.equal((await sample()).i, touch[2]);
  console.log('OK pinch', before, pinch, pan);
  await c.detach();
}

async function checkPlate(page, { move, stack, shot, out }) {
  const $ = (s) => page.locator('#craft-stars ' + s);
  const button = (name) => $('button[data-display=' + name + ']');
  const selected = (id) => $('[aria-pressed=true][data-star]:has([data-recipe-item="' + id + '"])');
  const star = (id) => $('[data-star]:has([data-recipe-item="' + id + '"])');
  const camera = () => $('.cs-world').evaluate((e) => e.style.transform);
  const activate = async (name, key) => {
    const b = button(name);
    const r = await b.boundingBox();
    assert.ok(r.width >= 44 && r.height >= 44);
    if (key) {
      await b.press(key);
      assert.ok(await b.evaluate((b) => document.activeElement === b));
    } else await b.tap();
    assert.equal(await b.getAttribute('aria-pressed'), 'true');
  };
  await open(page, 0, 'plate');
  const initial = await stack();
  assert.equal(await button('demand').getAttribute('aria-pressed'), 'true');
  assert.equal(await star('copper').count(), 0);
  assert.equal(await star('copperFineWire').locator('.cs-ratio').innerText(), '44/4');
  await star('diode').tap();
  await page.keyboard.press('w');
  const offset = await camera();
  await activate('all', 'Enter');
  assert.notEqual(await camera(), offset);
  assert.ok(await selected('diode').count());
  await activate('demand', 'Space');
  assert.equal(await camera(), offset);
  await page.keyboard.press('0');
  for (const [w, h] of [
    [360, 800],
    [390, 844],
    [651, 844],
    [960, 670],
    [1440, 900],
  ]) {
    await move(w, h);
    let demand, demandEdges;
    for (const [mode, n, m] of [
      ['demand', 25, 33],
      ['all', 58, 77],
    ]) {
      await activate(mode);
      await page.evaluate(() => document.activeElement.blur());
      assert.equal(await selected('diode').count(), 1);
      assert.equal(await $('.cs-dial').count(), 0);
      assert.equal(await $('.cs-rays .lit').count(), 2);
      const g = await geometry(page);
      const labels = mode === 'all' ? 20 : 25;
      assert.deepEqual(g.info, { hit: n, digits: labels, nums: labels, endpoints: true, overlaps: [] });
      assert.equal(g.edges.length, m);
      const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      const crosses = (a, b) => {
        for (let i = 1; i < a.length; i++)
          for (let j = 1; j < b.length; j++) {
            const p = a[i - 1],
              q = a[i],
              r = b[j - 1],
              s = b[j];
            if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return true;
          }
        return false;
      };
      let crossings = 0;
      for (const [i, e] of g.edges.entries())
        for (const t of g.edges.slice(0, i)) {
          if ([t.a, t.b].includes(e.a) || [t.a, t.b].includes(e.b)) continue;
          if (crosses(e.ps, t.ps)) crossings++;
        }
      assert.ok(crossings <= (n === 25 ? 6 : 32), 'unexpected crossing pairs: ' + crossings);
      const key = 'plate-' + mode + '-' + w;
      if (mode === 'demand') demand=new Set(g.v.map(v=>v.id));
      const visible = g.edges
        .filter((e) => demand.has(g.v[e.a].id) && demand.has(g.v[e.b].id))
        .map((e) => g.v[e.a].id + '>' + g.v[e.b].id)
        .sort();
      if (mode === 'demand') demandEdges = visible;
      else assert.deepEqual(visible, demandEdges);

      const count = await $('[data-star]').evaluateAll(bs=>new Set(bs.map(b=>b.dataset.island)).size);
      assert.equal(count,Math.round(.8*Math.sqrt(n)));
      assert.ok(await $('.cs-rays .bridge').count());
      assert.equal(await $('.cs-islands').count(),1);
      if (out) writeFileSync(join(out, key + '.json'), JSON.stringify(g));
      console.log(key, n, m, g.info, 'groups', count,'crossings',crossings);
      for (const theme of ['classic', 'ae', 'endfield']) {
        await page.evaluate((t) => {
          Game.state.settings.uiTheme = t;
          applyUITheme();
        }, theme);
        assert.equal(await $('.cs-ratio b').count(), mode==='all'?0:9);
        if(mode==='all'){
          assert.equal(await star('copper').locator('.cs-ratio').innerText(),'2048');
          assert.match(await $('.cs-caption').innerText(),/持有\s*2/);
          assert.doesNotMatch(await $('.cs-caption').textContent(),/默认清单|计划|固定时|清单缺/);
          assert.deepEqual(await $('[data-star]').evaluateAll(nodes=>nodes.flatMap(b=>{
            const id=b.querySelector('[data-recipe-item]').dataset.recipeItem;
            const n=Game.craftQuantityReader?.(ui.dim)?.owned(id)??Game.count(id,ui.dim);
            const span=b.querySelector('.cs-ratio');
            return (span?.textContent??'')===(n>0?String(n):'') &&
              (!span||getComputedStyle(span).color==='rgb(228, 239, 255)') &&
              !/低于需求|计划外|固定时|需求/.test(b.ariaLabel) && b.ariaLabel.includes('拥有 '+n)
                ? [] : [[id,n,span?.textContent,span&&getComputedStyle(span).color,b.ariaLabel]];
          })),[]);
        }else assert.equal(await star('diode').locator('.cs-ratio').innerText(),'2/4');
        await shot(key + '-' + theme);
      }
    }
    await activate('demand');
  }
  await activate('all');
  await star('copper').click();
  await activate('demand', 'Enter');
  assert.equal(await selected('copperFineWire').count(), 1);
  assert.deepEqual(await stack(), initial);
  await page.evaluate(() => {
    Game.state.inventory.copperFineWire = 0;
  });
  await star('copper').waitFor({ timeout: 6000 });
  assert.equal(await star('copper').locator('.cs-ratio').innerText(), '2048/1');
  await page.evaluate(() => {
    Game.state.inventory.copperFineWire = 44;
  });
  await star('copper').waitFor({ state: 'detached', timeout: 6000 });
  await $('[data-cs=close]').click();
  // An unrelated atlas root has no readings at all. It starts in exploration.
  await page.evaluate(() => selectCatalogItem('chest'));
  await page.locator('button[data-view=atlas]').click();
  await page.locator('[data-starmap]').click();
  assert.equal(await button('all').getAttribute('aria-pressed'), 'true');
  assert.equal(await $('.cs-ratio').count(), 0);
  assert.ok((await $('[data-star]').count()) > 1);
  await activate('demand');
  assert.equal(await $('[data-star]').count(), 1);
  assert.equal(await selected('chest').count(), 1);
  assert.ok(await $('[data-cs=lookup]').isVisible());
  await activate('all');
  await star('plank').click();
  await $('[data-cs=root]').click();
  assert.equal(await button('all').getAttribute('aria-pressed'), 'true');
  await $('[data-cs=back]').click();
  assert.equal(await selected('chest').count(), 1);
  assert.equal(await button('all').getAttribute('aria-pressed'), 'true');
  await $('[data-cs=close]').click();
  console.log('OK blank membership, snapshot-independent live stock, history, cameras, focus and selection');
}
