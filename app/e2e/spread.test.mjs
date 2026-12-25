// Sounds arrive piled on one spot: one press fans them out, at the same distance, and Undo
// puts them back.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, ['a', 'b', 'c'].map((n) => file(`${n}.wav`, wav({ frames: 48000, sample: tone(440, 0.2) }))));
  await screen(page, 'Stage');
  const placed = async () => (await saved(page)).sounds.map((s) => [s.azimuth, s.distance]);
  await page.getByRole('button', { name: 'Spread out' }).click();
  assert.deepEqual(await placed(), [[0, 1], [30, 1], [-30, 1]]);
  await shot('spread');
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.deepEqual(await placed(), [[0, 1], [0, 1], [0, 1]]);
}
