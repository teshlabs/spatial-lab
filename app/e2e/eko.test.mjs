// Èkó's face: a preset, the map dragged, note values from the tempo, and playback that keeps up
// with sixteen echoes.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen, transport } from './app.mjs';
import { file, wav } from './wav.mjs';

const hit = (i) => (i % 48000 < 2400 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000) : 0);

export default async function ({ page, size, shot }) {
  await newSong(page, [file('adlib.wav', wav({ frames: 48000 * 30, sample: hit }))]);
  await screen(page, 'Rack');
  await pick(page, /Adlib/);
  await page.getByLabel('Add effect').selectOption('delay');
  await page.getByRole('button', { name: 'Open Èkó' }).click();
  const face = page.getByRole('region', { name: 'Èkó on Adlib' });
  const eko = async () => (await saved(page)).sounds[0].effects.find((e) => e.type === 'delay').p;
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());

  await face.getByLabel('Preset', { exact: true }).selectOption('Around the block');
  assert.deepEqual((await eko()).slice(0, 6), [216, 0.62, 0.35, 72, 4800, 9]);
  assert.equal(await face.getByRole('slider', { name: /^Echo \d: turn/ }).count(), 9);
  await shot('eko');

  // Drag the first echo behind the listener.
  const first = face.getByRole('slider', { name: 'Echo 1: turn' });
  const box = await face.locator('svg.map').boundingBox();
  const from = await first.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs((await eko())[3]) > 150, `turn is ${(await eko())[3]}`);

  await press(face.getByRole('button', { name: 'Jump' }));
  assert.equal((await eko())[13], 1);

  // Note values need a tempo.
  const note = face.getByLabel('Time in');
  assert.ok(await note.isDisabled());
  await press(face.getByRole('button', { name: 'Back to the rack' }));
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Tempo and key' }).click();
  await page.getByLabel('Beats a minute').fill('120');
  await page.getByLabel('Beats a minute').press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();
  await screen(page, 'Rack');
  await page.getByRole('button', { name: 'Open Èkó' }).click();
  await face.getByLabel('Time in').selectOption({ label: '1/8' });
  await face.getByText('250 ms at 120 BPM').waitFor();
  assert.equal((await eko())[14], 6);

  await face.getByLabel('Preset', { exact: true }).selectOption('Owambe throw');
  assert.equal((await eko())[14], 6, 'a preset keeps the note value');
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  assert.equal(await transport(page, 'stalls'), '0');
  await shot('eko-playing');
}
