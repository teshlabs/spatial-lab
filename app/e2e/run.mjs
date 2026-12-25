// Runs every *.test.mjs against the built app in headless Chromium.
import { readdir, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const shots = fileURLToPath(new URL('shots', import.meta.url));
await mkdir(shots, { recursive: true });

// The reference phone held sideways, a smaller one, and a desk screen with a mouse.
const sizes = [
  { width: 915, height: 412 },
  { width: 780, height: 340 },
  { width: 1280, height: 720, mouse: true },
];
const only = process.argv[2];
// PART=2/4 runs every fourth file, starting at the second, so that four machines share the work.
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const files = (await readdir(here))
  .filter((f) => f.endsWith('.test.mjs') && (!only || f.includes(only)))
  .sort()
  .filter((_, i) => i % parts === part - 1);
const server = await serve();
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = 0;

for (const file of files) {
  const test = await import(`./${file}`);
  for (const size of test.sizes ?? sizes) {
    const context = await browser.newContext({ viewport: size, hasTouch: !size.mouse, isMobile: !size.mouse, acceptDownloads: true });
    // The opening would stand before every test but its own.
    if (!test.opening) await context.addInitScript(() => localStorage.getItem('settings') ?? localStorage.setItem('settings', '{"opening":"off"}'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const name = `${file.replace('.test.mjs', '')} ${size.width}x${size.height}`;
    const started = Date.now();
    try {
      await page.goto(server.url);
      await test.default({ page, context, url: server.url, size, shot: (label) => page.screenshot({ path: `${shots}/${label}-${size.width}.png` }) });
      if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
      console.log(`ok    ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed++;
      console.log(`FAIL  ${name}\n${error.stack}`);
      await page.screenshot({ path: `${shots}/fail-${file}-${size.width}.png` }).catch(() => {});
    }
    await context.close();
  }
}

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
