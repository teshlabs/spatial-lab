// A phone's Back: one step at a time, and false only where the app may close.
import assert from 'node:assert/strict';
import { menu, newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  const back = () => page.evaluate(() => window.spatialBack());
  await page.getByRole('button', { name: 'Play the demo' }).waitFor();
  assert.equal(await back(), false, 'at home there is nowhere to go');

  // A sheet is shut before anything else.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Renderer licence' }).click();
  await page.getByRole('dialog', { name: 'Renderer licence' }).waitFor();
  assert.equal(await back(), true);
  await page.getByRole('dialog', { name: 'Renderer licence' }).waitFor({ state: 'detached' });
  await page.getByRole('dialog', { name: 'Settings' }).waitFor();
  assert.equal(await back(), true);
  await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'detached' });

  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220) }))]);
  await screen(page, 'Console');
  await screen(page, 'Rack');
  const current = () => page.locator('nav[aria-label=Screens] button[aria-current=true]').textContent();
  assert.equal(await back(), true);
  assert.equal((await current()).trim(), 'Console');
  assert.equal(await back(), true);
  assert.equal((await current()).trim(), 'Stage');

  // The menu shuts, and the screen stays.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  assert.equal(await back(), true);
  await page.getByRole('group', { name: 'Menu' }).waitFor({ state: 'detached' });
  assert.equal((await current()).trim(), 'Stage');

  // Back through the screens ends at the songs, and there the app may close.
  for (let i = 0; i < 5 && (await back()); i++) await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Play the demo' }).waitFor();
  assert.equal(await back(), false);
}
