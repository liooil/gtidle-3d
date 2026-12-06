import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const log = [];
const state = () => page.evaluate(() => {
  const g = window.__gtidle.game;
  return {
    machines: g.state.machines.map(m => ({ id: m.id, type: m.type, x: m.x, y: m.y, status: m.status, vein: m.vein })),
    wires: g.state.wires.map(w => ({ id: w.id, a: w.a, b: w.b, medium: w.medium })),
    inv: g.state.inventory,
    veins: g.state.veins.length,
    quests: g.state.quests,
    produced: g.state.stats.produced,
  };
});

const screenOf = (x, y, z = 0) => page.evaluate(([x, y, z]) => {
  const p = window.__gtidle.renderer.worldToScreen(x, y, z);
  return { x: Math.round(p.x), y: Math.round(p.y) };
}, [x, y, z]);

// 1. 勘探
await page.click('[data-open="prospect"]');
await page.waitForTimeout(300);
await page.click('[data-region="surface"]');
await page.waitForTimeout(400);
const afterProspect = await state();
log.push(['prospect', afterProspect.veins]);
await page.click('.modal-close');

// 2. 放采矿机
await page.click('[data-mode="build"]');
await page.waitForTimeout(200);
const cell = await screenOf(3.5, 3.5, 0);
await page.mouse.click(cell.x, cell.y);
await page.waitForTimeout(400);
const afterPlace = await state();
log.push(['place', afterPlace.machines.map(m => m.type)]);

// 3. 连线到中枢
await page.click('[data-mode="wire"]');
await page.waitForTimeout(200);
const minerScreen = await screenOf(3.5, 3.5, 1.2);
await page.mouse.click(minerScreen.x, minerScreen.y);
await page.waitForTimeout(200);
const hubScreen = await screenOf(7.5, 7.5, 1.2);
await page.mouse.click(hubScreen.x, hubScreen.y);
await page.waitForTimeout(400);
const afterWire = await state();
log.push(['wires', afterWire.wires.length]);

// 4. 等待产出
await page.waitForTimeout(6000);
const afterRun = await state();
log.push(['inv_after_6s', Object.entries(afterRun.inv).filter(([k, v]) => v > 0).slice(0, 12)]);

// 5. 放石炉并连中枢
await page.click('[data-mode="build"]');
await page.waitForTimeout(150);
await page.evaluate(() => { window.__gtidle.buildItem = 'stone_furnace'; });
const cell2 = await screenOf(5.5, 3.5, 0);
await page.mouse.click(cell2.x, cell2.y);
await page.waitForTimeout(300);
const furnaceScreen = await screenOf(5.5, 3.5, 1.2);
await page.click('[data-mode="wire"]');
await page.mouse.click(furnaceScreen.x, furnaceScreen.y);
await page.mouse.click(hubScreen.x, hubScreen.y);
await page.waitForTimeout(600);
const afterFurnace = await state();
log.push(['machines2', afterFurnace.machines.map(m => m.type + ':' + m.status)]);

await page.waitForTimeout(32000);
const final = await state();
log.push(['produced', final.produced]);
log.push(['quests', Object.entries(final.quests).filter(([, v]) => v > 0)]);

await page.click('[data-mode="select"]');
await page.screenshot({ path: 'e2e-final.png' });

await page.click('[data-open="quests"]');
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e-quests.png' });
await page.click('.modal-close');

await page.click('[data-open="recipes"]');
await page.waitForTimeout(500);
await page.screenshot({ path: 'e2e-recipes.png' });

console.log(JSON.stringify({ errors, log }, null, 2));
await browser.close();