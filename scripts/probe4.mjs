import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await page.click('[data-open="recipes"]');
await page.waitForTimeout(500);
const info = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.recipe-row')];
  return rows.slice(0, 8).map(r => ({
    out: r.getAttribute('data-out'),
    cls: r.className,
    display: getComputedStyle(r).display,
    dir: getComputedStyle(r).flexDirection,
    wrap: getComputedStyle(r).flexWrap,
    children: [...r.children].map(c => c.tagName + '.' + c.className),
    nested: r.querySelectorAll('.recipe-row').length,
    h: Math.round(r.getBoundingClientRect().height),
    w: Math.round(r.getBoundingClientRect().width),
  }));
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
