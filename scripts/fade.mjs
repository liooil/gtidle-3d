import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.evaluate(async () => { localStorage.clear(); indexedDB.deleteDatabase('gtidle3d'); });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
await page.evaluate(() => {
  const app = window.__gtidle;
  app.game.state.inventory['brick_blast_furnace'] = 1;
  app.game.deploy('brick_blast_furnace', 4, 6);
  app.renderer.center = [6, 6];
  app.renderer.zoom = 1.2;
  app.renderer.updateCamera();
  app.needsRebuild = true;
});
await page.waitForTimeout(900);
const occl = await page.evaluate(() => {
  const app = window.__gtidle;
  return {
    behind: [...app.renderer.occluders(app.game.state, 5, 7)],
    front: [...app.renderer.occluders(app.game.state, 8, 9)],
  };
});
console.log(JSON.stringify(occl));
// 悬停到高炉"背后"的格子
const p = await page.evaluate(() => window.__gtidle.renderer.worldToScreen(5.5, 7.5, 0));
await page.mouse.move(Math.round(p.x), Math.round(p.y));
await page.waitForTimeout(800);
await page.screenshot({ path: 'fade.png' });
await browser.close();
