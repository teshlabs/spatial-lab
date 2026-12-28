// Times loading a folder of compressed files in the browser, three times over.
// Usage: node e2e/bench-import.mjs <folder of .mp3 files>, after npm run build.
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { readdirSync } from 'node:fs';
const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => f.endsWith('.mp3')).map((f) => `${dir}/${f}`);
const server = await serve();
const browser = await chromium.launch();
const times = [];
for (let n = 0; n < 3; n++) {
  const context = await browser.newContext({ viewport: { width: 915, height: 412 } });
  await context.addInitScript(() => localStorage.setItem('settings', '{"opening":"off"}'));
  const page = await context.newPage();
  await page.goto(server.url);
  const start = Date.now();
  await page.getByTestId('new-song').setInputFiles(files);
  await page.locator('.load button.open:not([disabled])').waitFor({ timeout: 600000 });
  times.push((Date.now() - start) / 1000);
  await context.close();
}
console.log(times);
await browser.close();
server.close();
