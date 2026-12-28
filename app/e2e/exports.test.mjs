// Stems, 7.1.4 and ADM from Master: each is made, saved under the song's name, and the same the
// second time.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newSong, screen, renderWindow } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [
    file('vox.wav', wav({ frames: 48000 * 3, sample: tone(220, 0.2) })),
    file('keys.wav', wav({ frames: 48000 * 2, channels: 2, sample: tone(330, 0.2) })),
  ]);
  await renderWindow(page);
  const make = async (label, exact = false) => {
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: label, exact }).click();
    const download = await saved;
    return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
  };

  const stems = await make('Render Stems');
  assert.match(stems.name, /stems\.zip$/);
  assert.equal(stems.bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(stems.bytes.readUInt16LE(stems.bytes.length - 12), 2, 'two stems');

  const speakers = await make('Render 7.1.4 speakers');
  assert.match(speakers.name, /7\.1\.4\.wav$/);
  assert.equal(speakers.bytes.readUInt16LE(22), 12);

  const adm = await make('Render ADM BWF');
  assert.match(adm.name, /ADM\.wav$/);
  assert.ok(adm.bytes.includes('audioProgramme'));
  assert.ok(adm.bytes.includes('audioObjectName="vox"') || adm.bytes.includes('audioObjectName="Vox"'));
  assert.deepEqual((await make('Render ADM BWF')).bytes, adm.bytes);
  await shot('exports');

  const stereo = await make('Render Binaural');
  assert.equal(stereo.bytes.readUInt16LE(22), 2);
  assert.ok(stereo.bytes.includes('Spatial Lab by Tesh Labs'));

  // The same window from the top bar gives the same files.
  await page.getByRole('button', { name: 'Done' }).click();
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await shot('render');
  const master = await make('Render ADM BWF');
  assert.match(master.name, /ADM\.wav$/);
  assert.deepEqual(master.bytes, adm.bytes);
  const phones = await make('Render Binaural');
  assert.deepEqual(phones.bytes, stereo.bytes);
  // The same mix as FLAC and as MP3.
  const formats = page.getByRole('group', { name: 'Format of Binaural and Stereo' });
  await formats.getByRole('button', { name: 'FLAC' }).click();
  const lossless = await make('Render Binaural');
  assert.match(lossless.name, /binaural\.flac$/);
  assert.equal(lossless.bytes.subarray(0, 4).toString(), 'fLaC');
  assert.ok(lossless.bytes.length < stereo.bytes.length);
  await formats.getByRole('button', { name: 'MP3' }).click();
  const small = await make('Render Stereo');
  assert.match(small.name, /stereo\.mp3$/);
  assert.equal(small.bytes[0], 0xff);
  await formats.getByRole('button', { name: 'WAV' }).click();

  // Each render says what it measures, and the ADM file whether it may be delivered.
  const delivery = page.getByRole('list', { name: 'Delivery check, ADM BWF' });
  assert.match(await delivery.innerText(), /✓ Loudness -[\d.]+ LUFS, limit -18\s+✓ True peak -?[\d.]+ dBTP, limit -1/);
  assert.match(await page.getByRole('list', { name: 'Delivery check, Binaural' }).innerText(), /Loudness -[\d.]+ LUFS/);
  await delivery.scrollIntoViewIfNeeded();
  await shot('delivery');
  // The check before rendering measures the song as it stands, and each failure mends at a press.
  await page.getByRole('button', { name: 'Check for delivery' }).click();
  const checks = page.getByRole('list', { name: 'Check before rendering' });
  await checks.waitFor({ timeout: 60000 });
  for (const name of ['Loudness', 'True peak', 'Length', 'Format', 'Low channel', 'Headphones']) assert.match(await checks.innerText(), new RegExp(name));
  while (await checks.getByRole('button').count()) await checks.getByRole('button').first().click();
  assert.doesNotMatch(await checks.innerText(), /✗/, 'every failure was mended');
  await shot('delivery-check');
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last();
  if (await undo.isVisible()) await undo.click();
  const sphere = await make('Render Ambisonics');
  assert.match(sphere.name, /AmbiX\.wav$/);
  assert.equal(sphere.bytes.readUInt16LE(22), 16);

  // IAMF holds the samples of the 7.1.4 WAV: its first stream is that file's left and right.
  // Version 2 with objects: the profile says so, and there is a bed and an element for the sound.
  const objects = await make('Render IAMF objects');
  assert.match(objects.name, /objects\.iamf$/);
  assert.equal(objects.bytes.toString('latin1', 2, 6), 'iamf');
  assert.deepEqual([objects.bytes[6], objects.bytes[7]], [5, 5]);

  const iamf = await make('Render IAMF', true);
  assert.match(iamf.name, /7\.1\.4\.iamf$/);
  assert.equal(iamf.bytes.subarray(2, 6).toString(), 'iamf');
  const wavData = speakers.bytes.indexOf('data') + 8;
  const first = Buffer.concat(Array.from({ length: 1024 }, (_, i) => speakers.bytes.subarray(wavData + 36 * i, wavData + 36 * i + 6)));
  assert.ok(iamf.bytes.includes(first), 'left and right, sample for sample');
  // The whole song to one file, and back from it beside the first.
  const session = await make('Save session file');
  assert.match(session.name, /\.spatiallab$/);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Back to songs' }).click();
  await page.getByTestId('open-file').setInputFiles({ name: session.name, mimeType: 'application/zip', buffer: session.bytes });
  await page.getByTestId('timeline').waitFor();
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  assert.deepEqual((await make('Render ADM BWF')).bytes, adm.bytes, 'the reopened song renders the same');

  // The master itself opens as a song, a sound for each channel that holds any.
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Back to songs' }).click();
  await page.getByTestId('new-song').setInputFiles({ name: master.name, mimeType: 'audio/wav', buffer: master.bytes });
  await page.locator('.load button.open').click();
  await page.getByTestId('timeline').waitFor();
  // The newest of the songs kept.
  const names = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 700));
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    let newest = null;
    for await (const [, dir] of root.entries()) {
      const file = await (await dir.getFileHandle('project.json')).getFile();
      if (!newest || file.lastModified > newest.lastModified) newest = file;
    }
    return JSON.parse(await newest.text()).sounds.map((s) => s.name.toLowerCase());
  });
  assert.ok(names.includes('vox') && names.some((n) => n.startsWith('keys')), `opened ${names}`);
}
