// Imports files of several kinds, checks what was stored, and plays across piece boundaries.
import assert from 'node:assert/strict';
import { file, tone, wav } from './wav.mjs';

const stored = (page) =>
  page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      const project = JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
      const audio = await dir.getDirectoryHandle('audio');
      const files = {};
      for (const sound of project.sounds) {
        const data = new Float32Array(await (await (await audio.getFileHandle(`${sound.id}.f32`)).getFile()).arrayBuffer());
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v));
        files[sound.name] = { channels: sound.channels, frames: sound.takes[0].frames, samples: data.length, peak };
      }
      return { project, files };
    }
  });

export default async function ({ page, shot }) {
  const seconds = 7;
  await page.getByTestId('new-song').setInputFiles([
    file('bass 44k.wav', wav({ rate: 44100, bits: 16, frames: 44100 * seconds, sample: tone(100, 0.3, 44100) })),
    file('vox float.wav', wav({ bits: 32, float: true, frames: 48000 * seconds, sample: tone(440) })),
    file('keys.wav', wav({ channels: 2, frames: 48000 * seconds, sample: (i, c) => tone(c ? 660 : 550)(i) })),
    file('dual mono.wav', wav({ channels: 2, frames: 48000, sample: tone(300) })),
    file('broken.wav', Buffer.from('this is not audio')),
  ]);
  await page.getByRole('button', { name: 'Mix', exact: true }).click();
  await page.getByTestId('sound').nth(3).waitFor();
  await page.getByText('broken: not a WAV file').waitFor();
  await page.getByRole('button', { name: 'OK' }).click();

  const { files } = await stored(page);
  assert.equal(files['bass 44k'].frames, 48000 * seconds, '44.1 kHz is converted to 48 kHz');
  assert.ok(Math.abs(files['bass 44k'].peak - 0.3) < 0.003);
  assert.equal(files['keys'].channels, 2);
  assert.equal(files['keys'].samples, 2 * 48000 * seconds);
  assert.equal(files['dual mono'].channels, 1, 'two identical channels are stored once');
  await shot('song');

  const transport = page.getByTestId('transport');
  const read = async (name) => Number(await transport.getAttribute(`data-${name}`));
  await page.getByRole('button', { name: 'Play' }).click();
  // Past the second boundary at four seconds, so three pieces have been used.
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid=transport]').dataset.frame) > 48000 * 4.5,
    null,
    { timeout: 15000 },
  );
  assert.ok((await read('peak')) > -30, 'sound is coming out');
  assert.equal(await read('stalls'), 0, 'no piece arrived late');
  // Round the loop to the start again.
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid=transport]').dataset.frame) < 48000 * 2,
    null,
    { timeout: 15000 },
  );
  assert.equal(await read('stalls'), 0, 'looping does not stall');
  await page.getByRole('button', { name: 'Pause' }).click();

  await page.getByTestId('add-mix').setInputFiles(file('mix.wav', wav({ channels: 2, frames: 48000, sample: (i, c) => tone(c ? 200 : 250)(i) })));
  await page.getByText('Replace stereo mix').waitFor();

  // Everything is still there after a reload.
  await page.reload();
  await page.getByText('4 sounds, 0:07').click();
  await page.getByRole('button', { name: 'Mix', exact: true }).click();
  await page.getByTestId('sound').nth(3).waitFor();
}
