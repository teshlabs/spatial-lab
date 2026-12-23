// Places a sound by dragging, sets height and mode, records a movement and hears it.
import assert from 'node:assert/strict';
import { newSong, pick, saved } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, size, shot }) {
  await newSong(page, [
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(440) })),
    file('keys.wav', wav({ channels: 2, frames: 48000 * 12, sample: (i, c) => tone(c ? 660 : 550)(i) })),
  ]);
  const space = page.getByTestId('space');
  let centre;
  let radius;
  // Where the view is, and how far out its ring reaches, in the window's own units.
  const look = async () => {
    const box = await space.boundingBox();
    const scale = box.width / (await space.evaluate((canvas) => canvas.offsetWidth));
    centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    radius = Math.min(box.width, box.height) / 2 - 16 * scale;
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

  await pick(page, /Vox/);
  await drag(spot(0, 1), spot(90, 2));
  let vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.ok(Math.abs(vox.azimuth - 90) <= 2, `azimuth ${vox.azimuth}`);
  assert.ok(Math.abs(vox.distance - 2) < 0.08, `distance ${vox.distance}`);
  assert.match((await page.getByTestId('where').innerText()).replace(/\s+/g, ' '), /Angle Left (89|90|91)° Height 0° Distance 2\.0 m/);

  await page.getByLabel('Height of Vox').fill('30');
  await page.getByRole('button', { name: 'Room', exact: true }).click();
  await page.getByLabel('Speaker layout').selectOption('7.1');
  let project = await saved(page);
  vox = project.sounds.find((s) => s.name === 'Vox');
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
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.ok(vox.motion && vox.motion.length >= 3, 'a path was recorded');
  assert.ok(vox.motion.at(-1).y < -1.2 && vox.motion[0].y > 1.2, 'from the left to the right');
  assert.ok(Math.min(...vox.motion.map((p) => p.x)) < -1.2, 'by way of behind');
  const start = vox.motion[0];
  const held = vox.motion.filter((p) => p.t < start.t + 0.5);
  assert.ok(held.every((p) => Math.hypot(p.x - start.x, p.y - start.y) < 0.2), 'the pause was recorded');
  assert.ok(vox.motion.every((p, i) => !i || p.t > vox.motion[i - 1].t), 'times rise');
  await shot('recorded');

  await page.getByRole('button', { name: 'Slower' }).click();
  const slower = (await saved(page)).sounds.find((s) => s.name === 'Vox').motion;
  assert.ok(slower.at(-1).t > vox.motion.at(-1).t + 1);
  await page.getByRole('button', { name: 'Remove path' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').motion, null);

  // Double-tap puts the sound back in front.
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  await look();
  const at = spot(vox.azimuth, vox.distance);
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.azimuth, vox.elevation, vox.distance], [0, 0, 1]);

  // Held upright the app asks to be turned, and carries on once it is.
  if (size.mouse) return;
  // A window that has taken the whole screen cannot be resized by the test.
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await page.setViewportSize({ width: size.height, height: size.width });
  await page.getByRole('button', { name: 'Turn your phone sideways' }).waitFor();
  await shot('upright');
  await page.setViewportSize(size);
  await space.waitFor();
  await page.waitForTimeout(300);
  await look();
  const back = spot(0, 1);
  await drag(back, spot(-90, 2));
  assert.ok(Math.abs((await saved(page)).sounds.find((s) => s.name === 'Vox').azimuth + 90) <= 2, 'the view still works');
}
