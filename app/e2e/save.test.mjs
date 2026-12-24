// One tap on Master's Binaural makes the file and saves it.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) }))]);
  await screen(page, 'Master');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Binaural, 24-bit WAV' }).click();
  assert.match((await saved).suggestedFilename(), /binaural\.wav$/);
}
