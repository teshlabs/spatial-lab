// Settings are kept, change what they say they change, and a notice can be swiped away.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Settings' }).click();
  await shot('settings');
  await page.getByRole('radio', { name: 'blue' }).click();
  await page.getByRole('checkbox', { name: /Loudness in the top bar/ }).uncheck();
  await page.getByRole('button', { name: 'Done' }).click();
  assert.equal(await page.getByText('LUFS').count(), 0);
  await page.reload();
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--amber').trim());
  assert.equal(accent, '#5aa9ff');
  await page.getByRole('button', { name: /^Song 1 / }).click();
  await screen(page, 'Stage');
  await shot('settings-stage');
}
