// A newer build takes over on the first screen: by itself on a page not yet touched, so that a
// refresh shows it, and keeping the songs. With a second copy open it waits and says why.
import assert from 'node:assert/strict';
import { newSong } from './app.mjs';
import { serve } from './serve.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, context, shot }) {
  const server = await serve();
  try {
    await page.goto(server.url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
    await page.waitForTimeout(500);
    await page.reload();
    const versions = () => page.evaluate(() => caches.keys());
    const before = await versions();
    const notice = page.getByText('A new version is ready.');
    assert.equal(await notice.count(), 0);

    server.deploy((path, body) => (path === '/sw.js' ? body.toString().replace(/const VERSION = '[^']*'/, "const VERSION = 'next'") : body));
    const second = await context.newPage();
    await second.goto(server.url);
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await page.getByText('Close the other copies of Spatial Lab first.').waitFor();
    await shot('update');
    await second.close();

    let loaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Update now' }).click();
    await loaded;
    await page.getByRole('button', { name: /^Song 1/ }).waitFor();
    assert.notDeepEqual(await versions(), before);
    assert.deepEqual(await versions(), ['spatial-lab-next']);
    assert.equal(await notice.count(), 0);

    // A refresh is all it takes when no other copy is open.
    server.deploy((path, body) => (path === '/sw.js' ? body.toString().replace(/const VERSION = '[^']*'/, "const VERSION = 'third'") : body));
    loaded = page.waitForEvent('load');
    await page.reload();
    await loaded;
    await page.waitForFunction(async () => (await caches.keys()).join() === 'spatial-lab-third');
    await page.getByRole('button', { name: /^Song 1/ }).waitFor();
  } finally {
    server.close();
  }
}
