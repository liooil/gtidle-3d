import { chromium } from 'playwright-core';
import fs from 'node:fs';

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const app = window.__gtidle;
  const atlas = app.renderer.atlas;
  return {
    uvPlatform: atlas.uvOf('platform_tile'),
    uvWhite: atlas.uvOf('__white'),
    uvHub: atlas.uvOf('hub'),
    uvMiner: atlas.uvOf('miner'),
    dataUrl: atlas.canvas.toDataURL(),
    zoom: app.renderer.zoom,
    center: app.renderer.center,
  };
});
fs.writeFileSync('atlas.png', Buffer.from(info.dataUrl.split(',')[1], 'base64'));
console.log(JSON.stringify({ ...info, dataUrl: undefined }, null, 2));
await browser.close();
