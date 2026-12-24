// Master and Last Bus Stop: the meters while a song plays, the limiter's face, the tone beside a
// reference, and printing.
import assert from 'node:assert/strict';
import { newSong, saved, screen, transport } from './app.mjs';
import { file, wav } from './wav.mjs';

/** A loud kick and a bass note under it, so the limiter has something to hold. */
const beat = (i) => {
  const t = i % 24000;
  return (
    0.8 * Math.exp(-t / 2400) * Math.sin((2 * Math.PI * 60 * t) / 48000) + 0.3 * Math.sin((2 * Math.PI * 110 * i) / 48000)
  );
};
/** Noise with the same numbers on every run, for a reference. */
let state = 7;
const noise = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 8) / 8388608 - 1;

export default async function ({ page, size, shot }) {
  await newSong(page, [file('beat.wav', wav({ frames: 48000 * 30, sample: beat }))]);
  await screen(page, 'Master');
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());
  const master = async () => (await saved(page)).master;
  const reading = async (id) => Number(await page.getByTestId(id).innerText());

  await press(page.getByRole('button', { name: 'Play', exact: true }));
  await page.waitForTimeout(2500);
  assert.ok((await reading('lufs')) > -40, 'the song is measured');
  assert.match(await page.getByRole('region', { name: 'Meters' }).innerText(), /Both ears share \d+%/);

  // A reference of noise is bright beside a kick and a bass note.
  await page.getByTestId('add-reference').setInputFiles([file('bright.wav', wav({ frames: 48000 * 6, sample: () => 0.1 * noise() }))]);
  await page.getByRole('button', { name: 'Remove the references' }).waitFor();
  const match = page.getByRole('button', { name: /^Match:/ });
  await match.waitFor();
  const advice = await match.getAttribute('aria-label');
  assert.match(advice, /Air \+6\.0 dB/, 'the noise has more top');
  await shot('master');
  await press(match);
  assert.equal((await master()).airDb, 6);

  // Width, by its number.
  await press(page.getByRole('button', { name: 'Type Width' }));
  await page.keyboard.type('150');
  await page.keyboard.press('Enter');
  assert.equal((await master()).width, 1.5);

  // The limiter: pushed hard, it says what it holds back.
  await press(page.getByRole('button', { name: 'Last Bus Stop' }));
  const face = page.getByRole('region', { name: 'Last Bus Stop on Headphones' });
  await face.getByLabel('Preset', { exact: true }).selectOption('Owambe loud');
  let now = await master();
  assert.deepEqual([now.pushDb, now.releaseMs, now.style], [9, 0, 2]);
  await press(face.getByRole('button', { name: 'Type Push' }));
  await page.keyboard.type('18');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  const readings = await page.getByTestId('limiter-readings').innerText();
  assert.match(readings, /-\d+\.\d LUFS, -\d+\.\d dB held back/, readings);
  assert.ok(Number(readings.match(/(-\d+\.\d) dB held/)[1]) < -3, readings);
  await shot('lastbusstop');

  // A and B keep their own settings.
  await press(face.getByRole('button', { name: /Compare settings A and B/ }));
  await press(face.getByRole('button', { name: 'Warm' }));
  assert.equal((await master()).style, 1);
  await press(face.getByRole('button', { name: /Compare settings A and B/ }));
  now = await master();
  assert.deepEqual([now.style, now.pushDb, now.side], [2, 18, undefined]);
  await press(face.getByRole('button', { name: 'Release set by the sound' }));
  assert.equal((await master()).releaseMs, 100);
  await press(face.getByRole('button', { name: 'Last Bus Stop on' }));
  assert.equal((await master()).on, false);
  await press(face.getByRole('button', { name: 'Close Last Bus Stop' }));
  assert.equal(await face.count(), 0);
  assert.equal(await transport(page, 'stalls'), '0');

  // It opens from the console as well.
  await screen(page, 'Console');
  await press(page.getByRole('button', { name: 'Last Bus Stop', exact: true }));
  await page.getByRole('region', { name: 'Last Bus Stop on Headphones' }).waitFor();
  await shot('console-limiter');
}
