// A 5.1 film mix loads as a sound at each speaker, its low channel kept as one.
import assert from 'node:assert/strict';
import { newSong, saved } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('film.wav', wav({ frames: 48000, channels: 6, sample: (i, c) => tone(c === 3 ? 50 : 220 * (c + 1), 0.2)(i) }))]);
  const { sounds } = await saved(page);
  assert.deepEqual(sounds.map((s) => s.name).sort(), ['Film C', 'Film L', 'Film LFE', 'Film Ls', 'Film R', 'Film Rs']);
  const low = sounds.find((s) => s.name === 'Film LFE');
  assert.equal(low.low, true);
  assert.equal(sounds.find((s) => s.name === 'Film Ls').azimuth, 110);
  await shot('multichannel');
}
