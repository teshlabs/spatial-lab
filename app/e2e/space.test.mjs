// Places a sound by dragging, sets height and mode, records a movement and hears it.
import assert from 'node:assert/strict';
import { file, tone, wav } from './wav.mjs';

const saved = (page) =>
  page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 500));
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      return JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());
    }
  });

export default async function ({ page, shot }) {
  await page.getByTestId('new-song').setInputFiles([
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(440) })),
    file('keys.wav', wav({ channels: 2, frames: 48000 * 12, sample: (i, c) => tone(c ? 660 : 550)(i) })),
  ]);
  const space = page.getByTestId('space');
  await space.waitFor();
  let centre;
  let radius;
  // The screen may have scrolled to reach a control, so look again before touching the view.
  const look = async () => {
    await space.scrollIntoViewIfNeeded();
    const box = await space.boundingBox();
    centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    radius = box.width / 2 - 16;
  };
  await look();
  // A point on screen for an azimuth (positive left) and a distance in the 3 m view.
  const spot = (azimuth, metres) => ({
    x: centre.x - (metres / 3) * radius * Math.sin((azimuth * Math.PI) / 180),
    y: centre.y - (metres / 3) * radius * Math.cos((azimuth * Math.PI) / 180),
  });
  const drag = async (from, to, steps = 8) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
  };

  await page.getByRole('button', { name: 'vox' }).click();
  await drag(spot(0, 1), spot(90, 2));
  let vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  assert.ok(Math.abs(vox.azimuth - 90) <= 2, `azimuth ${vox.azimuth}`);
  assert.ok(Math.abs(vox.distance - 2) < 0.08, `distance ${vox.distance}`);
  assert.match(await page.getByTestId('where').innerText(), /vox: left (89|90|91), 2\.0 m/);

  await page.getByLabel('Height of vox').fill('30');
  await page.getByRole('button', { name: 'Room', exact: true }).click();
  await page.getByLabel('Speaker layout').selectOption('7.1');
  let project = await saved(page);
  vox = project.sounds.find((s) => s.name === 'vox');
  assert.equal(vox.elevation, 30);
  assert.equal(vox.distance.toFixed(1), '2.0', 'height does not change distance');
  assert.equal(vox.mode, 'room');
  assert.equal(project.layout, '7.1');
  await shot('space');

  // Record a sweep from the left to the right behind the head while the song plays.
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await look();
  await page.mouse.move(...Object.values(spot(90, 2)));
  await page.mouse.down();
  await page.waitForTimeout(700);   // held still first
  for (let a = 90; a <= 270; a += 6) {
    const p = spot(a, 2);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(50);
  }
  await page.mouse.up();
  vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  assert.ok(vox.motion && vox.motion.length >= 3, 'a path was recorded');
  assert.ok(vox.motion.at(-1).y < -1.2 && vox.motion[0].y > 1.2, 'from the left to the right');
  assert.ok(Math.min(...vox.motion.map((p) => p.x)) < -1.2, 'by way of behind');
  const start = vox.motion[0];
  const held = vox.motion.filter((p) => p.t < start.t + 0.5);
  assert.ok(held.every((p) => Math.hypot(p.x - start.x, p.y - start.y) < 0.2), 'the pause was recorded');
  assert.ok(vox.motion.every((p, i) => !i || p.t > vox.motion[i - 1].t), 'times rise');
  await shot('recorded');

  await page.getByRole('button', { name: 'Slower' }).click();
  const slower = (await saved(page)).sounds.find((s) => s.name === 'vox').motion;
  assert.ok(slower.at(-1).t > vox.motion.at(-1).t + 1);
  await page.getByRole('button', { name: 'Remove path' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'vox').motion, null);

  // Double-tap puts the sound back in front.
  vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  await look();
  const at = spot(vox.azimuth, vox.distance);
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  vox = (await saved(page)).sounds.find((s) => s.name === 'vox');
  assert.deepEqual([vox.azimuth, vox.elevation, vox.distance], [0, 0, 1]);
}
