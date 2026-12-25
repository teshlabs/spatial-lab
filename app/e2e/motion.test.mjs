// Sounds sent round a shape together, led by the tempo, by their loudness and by a finger.
import assert from 'node:assert/strict';
import { inRoom, lensFor, project } from '../src/stage/room.ts';
import { details, newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  // The left ear hears the first sound when it is on the left.
  await newSong(page, [
    file('shaker.wav', wav({ frames: 48000 * 20, sample: tone(3000, 0.2) })),
    file('adlib.wav', wav({ frames: 48000 * 20, sample: tone(300, 0.02) })),
  ]);
  await screen(page, 'Stage');
  await details(page);
  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  const view = page.getByTestId('motion-view');
  await view.waitFor();
  const movements = async () => (await saved(page)).movements;

  await page.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Circle' }).click();
  await page.getByRole('button', { name: 'Who' }).click();
  const who = page.getByRole('dialog', { name: 'Who travels' });
  await who.getByRole('button', { name: '2 Shaker' }).click();
  await who.getByRole('button', { name: 'Done' }).click();
  let [m] = await movements();
  assert.deepEqual([m.shape, m.members.length, m.apart, m.driver], ['circle', 2, 180, 'tempo']);
  await page.getByText('Adlib and Shaker share one path').waitFor();
  await page.getByRole('slider', { name: 'Size' }).press('ArrowUp');
  assert.equal((await movements())[0].size, 1.6);

  // With the tempo at 120, a lap of one bar is two seconds: the ears swap over and back.
  await page.getByRole('button', { name: /BPM/ }).click();
  const tempo = page.getByRole('dialog', { name: 'Tempo and key' });
  await tempo.getByLabel('Beats a minute').fill('120');
  await tempo.getByLabel('Beats a minute').press('Enter');
  await tempo.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('group', { name: 'Bars in a lap' }).getByRole('button', { name: '1' }).click();
  await page.locator('.lens').click();
  await screen(page, 'Session');
  const transport = page.getByTestId('transport');
  const sides = await page.evaluate(async () => {
    const at = document.querySelector('[data-testid=transport]');
    const seen = [];
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 70));
      const [left, right] = at.dataset.ears.split(',').map(Number);
      seen.push(left - right);
    }
    return seen;
  });
  assert.ok(Math.max(...sides) > 6 && Math.min(...sides) < -6, `the ears follow it round: ${Math.min(...sides)} to ${Math.max(...sides)}`);
  await page.getByRole('button', { name: 'Pause' }).click();
  await screen(page, 'Stage');
  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  await shot('motion');

  // Loudness: the travel is worked out from the recordings and follows the song.
  await page.getByRole('button', { name: 'Loudness' }).click();
  await page.waitForTimeout(800);
  [m] = await movements();
  const travelled = m.travel.points.at(-1);
  assert.ok(Math.abs(travelled.v - 20) < 1, `a steady sound travels in real time: ${travelled.v}`);

  // A finger leads it round while the song plays.
  await page.getByRole('button', { name: 'Finger' }).click();
  await page.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Circle' }).click();
  const box = await view.boundingBox();
  // The first ball starts straight ahead; pull it round to the left.
  const [width, height] = await view.evaluate((c) => [c.offsetWidth, c.offsetHeight]);
  const ball = project(lensFor(width, height), inRoom([1.6, 0, 0], 3));
  const [bx, by] = [box.x + (ball.x * box.width) / width, box.y + (ball.y * box.height) / height];
  await page.mouse.move(bx, by);
  await page.mouse.down();
  await page.getByRole('button', { name: 'Pause' }).waitFor();
  for (let i = 1; i <= 30; i++) {
    await page.mouse.move(bx - (i / 30) * box.width * 0.3, by + (i / 30) * box.height * 0.08);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  [m] = await movements();
  assert.ok(m.finger.length >= 2, 'the finger is written');
  assert.ok(m.finger.at(-1).v > 0.05, `it went round: ${m.finger.at(-1).v} laps`);
  await page.getByRole('button', { name: 'Pause' }).click();

  // A loop drawn on the floor becomes the path.
  await page.getByRole('button', { name: 'Tempo' }).click();
  await page.getByRole('group', { name: 'Shape' }).getByRole('button', { name: 'Drawn' }).click();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * 2 * Math.PI;
    await page.mouse.move(box.x + box.width * (0.5 + 0.2 * Math.sin(a)), box.y + box.height * (0.65 - 0.15 * Math.cos(a)));
  }
  await page.mouse.up();
  [m] = await movements();
  assert.ok(m.drawn.length > 8 && m.drawn.length <= 64, `drawn with ${m.drawn.length} points`);

  // The Stage shows it there and will not drag it off its path.
  await screen(page, 'Stage');
  await page.getByText(/travels in Motion/).waitFor();
  await page.getByRole('button', { name: 'Motion', exact: true }).click();

  // Stopping takes it off the path.
  await page.getByRole('button', { name: 'Who' }).click();
  await who.getByRole('button', { name: 'Stop moving' }).click();
  assert.deepEqual(await movements(), []);
}
