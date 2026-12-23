// After one visit the app opens and plays with the server gone, and Chrome would install it.
import assert from 'node:assert/strict';
import { screen } from './app.mjs';
import { serve } from './serve.mjs';

export default async function ({ page, context, shot }) {
  // Its own server, so that it can be switched off.
  const server = await serve();
  await page.goto(server.url);
  await page.evaluate(() => navigator.serviceWorker.ready);

  const devtools = await context.newCDPSession(page);
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
  // A test window is private, which by itself rules installing out.
  assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), []);
  const manifest = await devtools.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors, []);

  server.close();
  // Files that are pages of their own, such as the licence, open as themselves.
  await page.goto(`${server.url}filters/LICENSE.txt`);
  assert.doesNotMatch(await page.content(), /id="app"/);
  assert.match(await page.innerText('body'), /Redistribution|License/i);
  await page.goto(`${server.url}index.html`);
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(2500);
  assert.equal(await page.getByTestId('transport').getAttribute('data-stalls'), '0');
  assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  await shot('offline');
  await screen(page, 'Master');
  assert.ok(Number(await page.getByTestId('lufs').innerText()) > -35, 'it is playing');
}
