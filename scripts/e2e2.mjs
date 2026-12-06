import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(async () => { localStorage.clear(); indexedDB.deleteDatabase('gtidle3d'); });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const log = [];
const snap = () => page.evaluate(() => {
  const app = window.__gtidle;
  const g = app.game;
  return {
    machines: g.state.machines.map(m => ({ type: m.type, x: m.x, y: m.y, status: m.status, vein: !!m.vein })),
    wires: g.state.wires.length,
    inv: Object.fromEntries(Object.entries(g.state.inventory).filter(([, v]) => v > 0)),
    produced: g.state.stats.produced,
    quests: Object.entries(g.state.quests).filter(([, v]) => v > 0).map(([k]) => k),
    nextQuest: document.getElementById('next-quest')?.textContent?.trim().slice(0, 40),
  };
});

log.push(['boot', (await snap()).nextQuest]);

// 1. 勘探
await page.click('[data-open="prospect"]');
await page.waitForTimeout(300);
await page.click('[data-region="surface"]');
await page.waitForTimeout(500);
await page.click('.modal-close');
const afterProspect = await snap();
log.push(['veins_after_prospect', afterProspect.nextQuest]);

// 2. 建造模式放采矿机
await page.click('[data-mode="build"]');
await page.waitForTimeout(200);
const cellAt = (x, y, z = 0) => page.evaluate(([x, y, z]) => {
  const p = window.__gtidle.renderer.worldToScreen(x, y, z);
  return { x: Math.round(p.x), y: Math.round(p.y) };
}, [x, y, z]);
const c1 = await cellAt(3.5, 3.5);
await page.mouse.click(c1.x, c1.y);
await page.waitForTimeout(400);

// 3. 连线
await page.click('[data-mode="wire"]');
await page.waitForTimeout(150);
const m1 = await cellAt(3.5, 3.5, 1.3);
const hub = await cellAt(7.5, 7.5, 1.3);
await page.mouse.click(m1.x, m1.y);
await page.waitForTimeout(150);
await page.mouse.click(hub.x, hub.y);
await page.waitForTimeout(400);
log.push(['after_wire', (await snap()).wires]);

// 4. 配方图鉴里手搓石炉
await page.click('[data-open="recipes"]');
await page.waitForTimeout(400);
await page.fill('#recipe-search', '石炉');
await page.waitForTimeout(300);
const craftBtn = page.locator('[data-craft="bench.stone_furnace"]');
log.push(['craft_enabled', await craftBtn.isEnabled()]);
await craftBtn.click();
await page.waitForTimeout(500);
await page.click('.modal-close');
const afterCraft = await snap();
log.push(['furnaces_in_inv', afterCraft.inv['stone_furnace'] ?? 0]);

// 5. 放石炉并连线
await page.click('[data-mode="build"]');
await page.waitForTimeout(200);
await page.evaluate(() => { window.__gtidle.buildItem = 'stone_furnace'; window.__gtidle.refreshPalette?.(); });
const c2 = await cellAt(5.5, 3.5);
await page.mouse.click(c2.x, c2.y);
await page.waitForTimeout(300);
await page.click('[data-mode="wire"]');
await page.waitForTimeout(150);
const m2 = await cellAt(5.5, 3.5, 1.3);
await page.mouse.click(m2.x, m2.y);
await page.waitForTimeout(150);
await page.mouse.click(hub.x, hub.y);
await page.waitForTimeout(300);

// 6. 等熔炼
await page.waitForTimeout(30000);
const final = await snap();
log.push(['produced', final.produced]);
log.push(['machines', final.machines.map(m => m.type + ':' + m.status)]);
log.push(['quests', final.quests]);

await page.click('[data-mode="select"]');
await page.screenshot({ path: 'e2e2-final.png' });

// 7. 刷新验证存档
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const reloaded = await snap();
log.push(['after_reload_machines', reloaded.machines.length]);
log.push(['after_reload_inv_iron', reloaded.inv['iron_ingot'] ?? 0]);

console.log(JSON.stringify({ errors, log }, null, 1));
await browser.close();
