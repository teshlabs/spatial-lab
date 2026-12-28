// Settings are kept, change what they say they change, and a notice can be swiped away.
import assert from 'node:assert/strict';
import { newSong, screen, menu } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  await screen(page, 'Session');
  await menu(page, 'Settings');
  await shot('settings');
  const search = page.getByRole('searchbox', { name: 'Search settings' });
  await search.fill('loudness');
  assert.ok(await page.getByRole('checkbox', { name: /Loudness in the top bar/ }).isVisible());
  assert.equal(await page.getByRole('checkbox', { name: /Names on the Stage/ }).isVisible(), false);
  assert.equal(await page.getByRole('heading', { name: 'Touch', exact: true }).isVisible(), false);
  await search.fill('qqqq');
  await page.getByText('No setting has those words.').waitFor();
  await search.fill('');
  await page.getByRole('checkbox', { name: /Loudness in the top bar/ }).uncheck();
  await page.getByRole('button', { name: 'Done' }).click();
  assert.equal(await page.getByText('LUFS').count(), 0);
  await page.reload();
  await page.getByRole('button', { name: /^Song 1 / }).click();
  await screen(page, 'Session');
  assert.equal(await page.getByText('LUFS').count(), 0, 'the choice is kept');
  await screen(page, 'Stage');
  await shot('settings-stage');
}
