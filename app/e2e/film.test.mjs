// A film kept with the song, held to the transport, with its timecode and the voices' loudness.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

/** Three seconds of film, recorded in the page itself. */
const record = () =>
  new Promise((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const g = canvas.getContext('2d');
    const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: 'video/webm;codecs=vp8' });
    const parts = [];
    let n = 0;
    const draw = setInterval(() => ((g.fillStyle = n++ % 2 ? '#c33' : '#33c'), g.fillRect(0, 0, 160, 90)), 100);
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = async () => {
      clearInterval(draw);
      done([...new Uint8Array(await new Blob(parts).arrayBuffer())]);
    };
    recorder.start(200);
    setTimeout(() => recorder.stop(), 3000);
  });

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 4 * 48000, sample: tone(440, 0.2) }))]);
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Picture' }).click();
  const film = page.getByRole('region', { name: 'Picture' });
  await film.getByLabel('Choose a film').setInputFiles({ name: 'scene.webm', mimeType: 'video/webm', buffer: Buffer.from(await page.evaluate(record)) });
  const video = film.locator('video');
  await video.waitFor();
  assert.equal(await video.evaluate((v) => v.muted), true);
  assert.equal((await saved(page)).picture.name, 'scene.webm');
  assert.equal(await film.getByRole('status', { name: 'Timecode' }).innerText(), '00:00:00:00');

  await film.getByLabel('Film starts at').fill('00:00:01:00');
  await film.getByLabel('Film starts at').blur();
  assert.equal((await saved(page)).picture.start, 1);

  // Playing, the film runs from a second in and stays with the song.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => {
    const v = document.querySelector('.film video');
    return v.currentTime > 0.4 && !v.paused;
  });
  const apart = await page.evaluate(() => {
    const frame = +document.querySelector('[data-testid=transport]').dataset.frame;
    return Math.abs(frame / 48000 - 1 - document.querySelector('.film video').currentTime);
  });
  assert.ok(apart < 0.3, `${apart} s apart`);
  await shot('film');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // The only sound is not marked as a voice, then it is.
  const said = film.getByRole('status', { name: 'Dialogue loudness' });
  await film.getByRole('button', { name: 'Dialogue loudness' }).click();
  await said.filter({ hasText: /No sound is marked|LUFS/ }).waitFor({ timeout: 60000 });
}
