// The bed's EQ and compressor, set from the Console, and the dither switch beside the render.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, ['vox', 'keys'].map((n, i) => file(`${n}.wav`, wav({ frames: 48000, sample: tone(220 * (i + 1), 0.2) }))));
  await screen(page, 'Console');
  await page.getByRole('button', { name: 'Bed', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Bed' });
  await dialog.getByText(/^No sound is in the bed/).waitFor();
  await dialog.getByRole('button', { name: 'Compressor' }).click();
  await dialog.getByRole('slider', { name: 'Bed Compressor Threshold' }).fill('-30');
  await dialog.getByRole('button', { name: 'EQ', exact: true }).click();
  await shot('bed');
  await dialog.getByRole('button', { name: 'Done' }).click();
  const bus = (await saved(page)).bedBus;
  assert.equal(bus.glue.p[0], -30);
  assert.equal(bus.eq.on, true);
  assert.equal((await saved(page)).dither, true);
}
