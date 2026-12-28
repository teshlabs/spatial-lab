// A DAWproject or an AAF opens as a song: its tracks as sounds with their clips in place, and a
// list of what was left behind.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { saved } from './app.mjs';
import { tone, wav } from './wav.mjs';
import { zipped } from '../test/zipped.ts';

const XML = `<Project version="1.0">
  <Transport><Tempo value="96"/><TimeSignature numerator="4" denominator="4"/></Transport>
  <Structure><Track id="t" name="Talking drum"><Channel role="regular"><Volume value="1"/><Pan value="1"/><Devices/></Channel></Track></Structure>
  <Arrangement><Lanes timeUnit="seconds"><Lanes track="t"><Clips>
    <Clip time="1" duration="2"><Audio><File path="audio/hit.wav"/></Audio></Clip>
  </Clips></Lanes></Lanes><Markers><Marker time="1" name="Call"/></Markers></Arrangement>
</Project>`;

export default async function ({ page, shot }) {
  const zip = zipped({ 'project.xml': Buffer.from(XML), 'audio/hit.wav': wav({ frames: 48000 * 3, sample: tone(220, 0.3) }) }, true);
  await page.getByTestId('new-song').setInputFiles({ name: 'Tune.dawproject', mimeType: 'application/zip', buffer: Buffer.from(await zip.arrayBuffer()) });
  await page.getByText('Plugins and devices were not carried over.').waitFor();
  const song = await saved(page);
  assert.equal(song.name, 'Tune');
  assert.equal(song.tempo.bpm, 96);
  assert.deepEqual(song.sections.map((s) => [s.name, s.start]), [['Call', 48000]]);
  const [drum] = song.sounds;
  assert.deepEqual([drum.name, drum.azimuth], ['Talking drum', -30]);
  assert.deepEqual(drum.clips.map((c) => [c.start, c.offset, c.length]), [[48000, 0, 96000]]);
  await shot('dawproject');

  await page.reload();
  const aaf = gunzipSync(readFileSync(new URL('../test/fixtures/mix-4096.aaf.gz', import.meta.url)));
  const shaker = { name: 'Shaker Loop.wav', mimeType: 'audio/wav', buffer: wav({ frames: 48000, sample: tone(500, 0.3) }) };
  await page.getByTestId('new-song').setInputFiles([{ name: 'Mix.aaf', mimeType: 'application/octet-stream', buffer: aaf }, shaker]);
  await page.getByText('Effects, level changes and automation were not carried over.').waitFor();
  // Both songs are kept, so the second is found by having sounds of these names.
  const mix = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 500));
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      const song = JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
      if (song.sounds.some((s) => s.name === 'Shaker')) return song;
    }
  });
  assert.deepEqual(mix.sounds.map((s) => [s.name, s.clips.length]), [['Drum', 3], ['Shaker', 1]]);
  assert.equal(mix.sounds[1].clips[0].start, 96000);
}
