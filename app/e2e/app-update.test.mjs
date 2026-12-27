// How the Android app's own updating is shown and answered, against a stand-in for the bridge,
// and that the page says when it must not be interrupted. The app's side is in the emulator test
// and its unit tests.
import assert from 'node:assert/strict';

function stand() {
  const offer = { installed: '1.300', available: '1.301', size: 11_500_000, done: 0, state: 'ask', waiting: false, message: '' };
  const seen = (globalThis.seen = { asked: [], working: [], offer });
  globalThis.SpatialNative = {
    update: () => JSON.stringify(offer),
    checkUpdate: () => seen.asked.push('check'),
    downloadUpdate: () => seen.asked.push('download'),
    installUpdate: () => seen.asked.push('install'),
    working: (working) => seen.working.push(working),
  };
}

export default async function ({ page, shot }) {
  await page.addInitScript(stand);
  await page.reload();
  const says = (offer) =>
    page.evaluate((offer) => {
      Object.assign(globalThis.seen.offer, offer);
      window.dispatchEvent(new Event('spatial-update'));
    }, offer);
  const asked = () => page.evaluate(() => globalThis.seen.asked);

  await page.getByText('Version 1.301, 11.5 MB is out. You are on mobile data.').waitFor();
  await page.getByRole('button', { name: 'Download' }).click();
  await says({ state: 'downloading', done: 0.42 });
  await page.getByText('Downloading version 1.301, 11.5 mb: 42%.', { exact: false }).waitFor();
  await says({ state: 'failed', message: 'There is not enough free space to install the update.' });
  await page.getByText('There is not enough free space to install the update.').waitFor();
  await shot('update-failed');
  await page.getByRole('button', { name: 'Try again' }).click();
  await says({ state: 'ready', message: '' });
  await page.getByRole('button', { name: 'Install' }).click();
  assert.deepEqual(await asked(), ['download', 'install', 'install']);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByText('Installed: version 1.300. Available: 1.301, 11.5 MB').waitFor();
  const check = page.getByRole('dialog').getByRole('button', { name: 'Check now' });
  await check.scrollIntoViewIfNeeded();
  await shot('update-settings');
  await check.click();
  assert.equal((await asked()).at(-1), 'check');
  assert.equal(await page.evaluate(() => globalThis.seen.working.at(-1)), false);
}
