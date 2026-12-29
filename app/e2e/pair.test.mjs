// The song's own stereo mix and the spatial one, saved together for comparing.
import assert from 'node:assert/strict';
import { newSong, renderWindow } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 3, sample: tone(220, 0.2) }))]);
  const window = await renderWindow(page);
  await page.getByTestId('pair-mix').setInputFiles(file('mix.wav', wav({ channels: 2, frames: 48000 * 3, sample: tone(330, 0.3) })));
  const names = [];
  page.on('download', (d) => names.push(d.suggestedFilename()));
  await window.getByRole('button', { name: 'Save before and after' }).click();
  await shot('pair');
  for (let waited = 0; names.length < 2 && waited < 300; waited++) await page.waitForTimeout(200);
  assert.deepEqual(names.map((n) => n.replace(/^.* (\w+\.wav)$/, '$1')), ['original.wav', 'spatial.wav']);
}
