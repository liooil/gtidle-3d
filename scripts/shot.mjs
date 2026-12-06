import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const out = process.argv[3] ?? 'shot.png';
const actions = process.argv[4] ?? '';

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

if (actions) {
  const steps = JSON.parse(actions);
  for (const s of steps) {
    if (s.click) await page.mouse.click(s.click[0], s.click[1]);
    if (s.key) await page.keyboard.press(s.key);
    if (s.wait) await page.waitForTimeout(s.wait);
    if (s.eval) await page.evaluate(s.eval);
    if (s.clickSel) await page.click(s.clickSel);
  }
  await page.waitForTimeout(1200);
}

await page.screenshot({ path: out });
console.log(JSON.stringify({ errors, title: await page.title() }, null, 2));
await browser.close();
