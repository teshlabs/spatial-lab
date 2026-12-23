// Writing a lane from a fader while the song plays: touch, latch and read.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('keys.wav', wav({ frames: 48000 * 30, sample: tone(300, 0.1) }))]);
  await screen(page, 'Console');
  const mode = page.getByRole('button', { name: /^Automation/ });
  const fader = page.getByLabel('Level of Keys', { exact: true });
  const lanes = async () => (await saved(page)).lanes;
  const level = async () => (await saved(page)).sounds[0].gainDb;
  const transport = page.getByTestId('transport');
  const frame = async () => Number(await transport.getAttribute('data-frame'));
  const at = (seconds) => page.waitForFunction(
    (frames) => Number(document.querySelector('[data-testid=transport]').dataset.frame) >= frames, seconds * 48000, { timeout: 20000 });

  /** Takes the cap where it is, pulls it down by a share of the groove and holds it there. */
  async function pull(share) {
    const box = await fader.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + 20 + (box.height - 40) * (1 - Number(await fader.inputValue()) / 1000);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + box.height * share, { steps: 6 });
  }

  await mode.click();
  assert.equal(await mode.getAttribute('aria-label'), 'Automation: Touch');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await at(1);
  const peak = async () => Number(await transport.getAttribute('data-peak'));
  const loud = await peak();
  await pull(0.25);
  await page.waitForTimeout(800);
  const quiet = await peak();
  assert.ok(loud - quiet > 6, `heard while it is written: ${loud} then ${quiet}`);
  await page.mouse.up();
  let [lane] = await lanes();
  assert.equal(lane.control, 'gain');
  assert.equal(await level(), 0, 'the set level is kept');
  const low = Math.min(...lane.points.map((p) => p.v));
  assert.ok(low < -6, `written down to ${low}`);
  assert.equal(lane.points.at(-1).v, 0, 'and back once let go');
  const released = lane.points.at(-1).t;
  assert.ok(released > 48000 * 1.5 && released < (await frame()) + 48000, `returned at ${released / 48000} s`);
  await page.waitForTimeout(500);
  assert.equal(await fader.inputValue(), '750', 'the cap is back where the lane has it');

  // Latch holds the last value until the song stops.
  await mode.click();
  assert.equal(await mode.getAttribute('aria-label'), 'Automation: Latch');
  await at(4);
  await pull(0.15);
  await page.mouse.up();
  await page.waitForTimeout(700);
  const held = Number(await fader.inputValue());
  assert.ok(held < 700, `still held after the finger left: ${held}`);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(300);
  [lane] = await lanes();
  assert.equal(lane.points.at(-1).v, 0);
  assert.ok(lane.points.at(-2).v < -3, 'held to the stop');
  assert.ok(lane.points.at(-2).t > 48000 * 4.5);

  // In read the lane has the fader, which says so instead of pretending to move.
  await mode.click();
  const before = await lanes();
  await fader.fill('400');
  await page.getByText('This follows its lane.').waitFor();
  assert.deepEqual(await lanes(), before);
  assert.equal(await level(), 0);
  await shot('automation');

  // One undo takes back the whole of the latched pass, and another the touched one.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal((await lanes()).length, 1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.deepEqual(await lanes(), []);
  assert.equal(await level(), 0);
}
