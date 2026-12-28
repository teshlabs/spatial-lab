// Two songs made into one album: a ZIP with a file for each, in order, the first running into the
// second.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  for (const [name, hz] of [['first.wav', 220], ['second.wav', 330]]) {
    await newSong(page, [file(name, wav({ frames: 48000 * 2, sample: tone(hz, 0.2) }))]);
    await screen(page, 'Session');
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Back to songs' }).click();
  }
  await page.getByRole('button', { name: 'Album' }).click();
  const dialog = page.getByRole('dialog', { name: 'Album' });
  const rows = dialog.getByRole('listitem');
  assert.equal(await rows.count(), 2);
  for (const row of await rows.all()) await row.getByRole('checkbox').first().check();
  await rows.first().getByRole('checkbox', { name: /runs into the next/ }).check();
  await shot('album');
  const saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Render album' }).click();
  const download = await saved;
  assert.equal(download.suggestedFilename(), 'Album stereo.zip');
  const zip = await readFile(await download.path());
  assert.equal(zip.readUInt16LE(zip.length - 12), 2, 'two files');
  const sizes = [];
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; at += 30 + zip.readUInt16LE(at + 26) + sizes.at(-1)) sizes.push(zip.readUInt32LE(at + 18));
  // The first ends with its song; the second keeps its half second.
  assert.equal(sizes[1] - sizes[0], 24000 * 6);
}
