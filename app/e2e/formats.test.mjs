// The sound files other than WAV that are taken: each comes in at its length and level, and the
// picked file is only read. AAC depends on the browser having the codec, which test builds of
// Chromium do not.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saved } from './app.mjs';

export const sizes = [{ width: 915, height: 412 }];

const sound = (name) => ({ name, mimeType: '', buffer: readFileSync(new URL(`./sounds/${name}`, import.meta.url)) });

export default async function ({ page }) {
  const aac = await page.evaluate(() => new Audio().canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '');
  const names = ['alac.m4a', 'flac.flac', 'mp3.mp3', ...(aac ? ['aac.m4a'] : [])];
  await page.getByTestId('new-song').setInputFiles(names.map(sound));
  await page.getByText(`${names.length} files, all start together`).waitFor();
  await page.getByRole('button', { name: 'Open session' }).click();
  await page.getByTestId('timeline').waitFor();
  const frames = Object.fromEntries((await saved(page)).sounds.map((s) => [s.file, s.takes[0].frames]));
  for (const name of names) assert.ok(Math.abs(frames[name] - 24000) < 2500, `${name}: ${frames[name]} frames`);
  assert.equal(frames['alac.m4a'], 24000, 'lossless to the sample');
}
