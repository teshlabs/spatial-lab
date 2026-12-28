// One tap on Binaural in the Render window makes the file and saves it.
import assert from 'node:assert/strict';
import { newSong, renderWindow } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  await renderWindow(page);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Render Binaural' }).click();
  assert.match((await saved).suggestedFilename(), /binaural\.wav$/);
}
