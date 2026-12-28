// A song's card on the first screen renames, copies and backs it up, and a new song starts with
// the speakers its purpose calls for.
import assert from 'node:assert/strict';
import { menu, newSong, saved } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'Atmos music' }).click();
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  assert.equal((await saved(page)).layout, '7.1.4');
  await menu(page, 'Songs');

  await page.getByRole('button', { name: 'More for Song 1' }).click();
  await page.getByLabel('Name').fill('Harmattan');
  await page.getByLabel('Name').press('Enter');
  await page.getByRole('button', { name: 'More for Harmattan' }).waitFor();

  await page.getByRole('button', { name: 'Copy' }).click();
  await page.getByRole('button', { name: 'More for Harmattan copy' }).waitFor();
  await shot('home-cards');

  await page.getByRole('button', { name: 'More for Harmattan', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up' }).click();
  assert.equal((await downloading).suggestedFilename(), 'Harmattan.spatiallab');
}
