// Places a sound by dragging, sets height and mode, records a movement and hears it.
import assert from 'node:assert/strict';
import { inRoom, lensFor, project as see } from '../src/stage/room.ts';
import { details, newSong, pick, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, size, shot }) {
  await newSong(page, [
    file('vox.wav', wav({ frames: 48000 * 12, sample: tone(440) })),
    file('keys.wav', wav({ channels: 2, frames: 48000 * 12, sample: (i, c) => tone(c ? 660 : 550)(i) })),
  ]);
  const space = page.getByTestId('space');

  // The room: drag the voice along the floor from a metre ahead to two metres on the left.
  await pick(page, /Vox/);
  // The list beside the room has gone and the room has been drawn at its full width again.
  await page.getByRole('list', { name: 'Objects' }).waitFor({ state: 'hidden' });
  await page.waitForTimeout(400);
  const inWindow = async (metres) => {
    const box = await space.boundingBox();
    const [width, height] = await space.evaluate((canvas) => [canvas.offsetWidth, canvas.offsetHeight]);
    const seen = see(lensFor(width, height), inRoom(metres, 3));
    return { x: box.x + (seen.x * box.width) / width, y: box.y + (seen.y * box.height) / height };
  };
  const slide = async (from, to) => {
    const [a, b] = [await inWindow(from), await inWindow(to)];
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
  };
  await slide([1, 0, 0], [0, 2, 0]);
  let placed = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.ok(Math.abs(placed.azimuth - 90) <= 2, `in the room, azimuth ${placed.azimuth}`);
  assert.ok(Math.abs(placed.distance - 2) < 0.08, `in the room, distance ${placed.distance}`);
  assert.equal(placed.elevation, 0, 'sliding keeps the height');
  await details(page);
  await page.getByRole('group', { name: 'Why did you change Vox?' }).waitFor();
  await page.getByRole('button', { name: 'Undo' }).click();
  await shot('room');

  await page.getByRole('button', { name: 'Above', exact: true }).click();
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

  await drag(spot(0, 1), spot(90, 2));
  let vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.ok(Math.abs(vox.azimuth - 90) <= 2, `azimuth ${vox.azimuth}`);
  assert.ok(Math.abs(vox.distance - 2) < 0.08, `distance ${vox.distance}`);
  assert.match((await page.getByTestId('where').innerText()).replace(/\s+/g, ' '), /Angle Left (89|90|91)° Height 0° Distance 2\.0 m/);

  await page.getByLabel('Height of Vox').fill('30');
  await page.getByRole('group', { name: 'Headphone mode' }).getByRole('button', { name: 'Room' }).click();
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.getByLabel('Speaker setup').selectOption('7.1');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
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

  await page.getByRole('button', { name: 'Path', exact: true }).click();
  await page.getByRole('button', { name: 'Slower' }).click();
  const slower = (await saved(page)).sounds.find((s) => s.name === 'Vox').motion;
  assert.ok(slower.at(-1).t > vox.motion.at(-1).t + 1);
  await page.getByRole('button', { name: 'Remove path' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').motion, null);

  // A double tap, a long press and a right click open what can be done with the sound.
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  await look();
  const at = spot(vox.azimuth, vox.distance);
  const menu = page.getByRole('dialog', { name: 'Vox options' });
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await menu.getByRole('button', { name: 'Solo' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').solo, true);
  await shot('menu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Solo: Vox/ }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').solo, false);

  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await menu.waitFor();
  await page.mouse.up();
  await menu.getByRole('button', { name: 'Mute' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').mute, true);
  await menu.getByRole('button', { name: 'Mute' }).click();
  await page.keyboard.press('Escape');

  await page.mouse.click(at.x, at.y, { button: 'right' });
  await menu.getByRole('button', { name: 'Middle', exact: true }).click();

  // A ready pan writes a movement from the playhead, and a ride writes the level.
  const ahead = spot(0, 1);
  const openMenu = () => page.mouse.click(ahead.x, ahead.y, { button: 'right' });
  await openMenu();
  await shot('sound-menu');
  await menu.getByRole('button', { name: 'Move and fade' }).click();
  await menu.getByRole('button', { name: 'Front to back' }).click();
  let song = await saved(page);
  const moved = song.sounds.find((s) => s.name === 'Vox');
  assert.equal(moved.motion.length, 2);
  assert.ok(moved.motion[0].x > 0 && moved.motion[1].x < 0, 'from ahead to behind');
  await openMenu();
  await menu.getByRole('button', { name: 'Move and fade' }).click();
  await menu.getByRole('button', { name: 'Fade in' }).click();
  song = await saved(page);
  assert.ok(song.lanes.some((l) => l.control === 'gain' && l.points.length >= 2), 'the fade is a lane');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  song = await saved(page);
  assert.equal(song.lanes.length, 0);
  assert.equal(song.sounds.find((s) => s.name === 'Vox').motion, null);
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.azimuth, vox.elevation, vox.distance], [0, 0, 1]);

  // A sound can be sent to chosen speakers, and part of it to the subwoofer.
  await openMenu();
  await menu.getByRole('button', { name: 'Speakers', exact: true }).click();
  const setup = menu.getByRole('button', { name: '7.1.4', exact: true });
  let edits = 0;
  if (await setup.isVisible()) {
    await setup.click();
    edits++;
  }
  await menu.getByRole('button', { name: 'Rss' }).click();
  await menu.getByRole('slider', { name: /Subwoofer/ }).press('ArrowRight');
  await shot('speaker-sends');
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.sends, vox.lfe], [{ Rss: 100 }, 5]);
  // The same button takes the speaker off again, and puts it back.
  await menu.getByRole('button', { name: 'Rss' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').sends, undefined);
  await menu.getByRole('button', { name: 'Rss' }).click();
  await menu.getByRole('button', { name: 'Back to its place in the room' }).click();
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').sends, undefined);
  await page.keyboard.press('Escape');
  for (let i = 0; i < edits + 5; i++) await page.getByRole('button', { name: 'Undo' }).click();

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

  // The space has all the window but the rail, the controls and any panel asked for, and a finger on empty room
  // swings it round and over without moving a sound.
  const who = page.locator('.stage .who');
  if ((await who.getAttribute('aria-pressed')) === 'true') await who.click();
  await page.waitForTimeout(300);
  const before = JSON.stringify((await saved(page)).sounds.map((s) => [s.azimuth, s.elevation, s.distance]));
  const full = await space.boundingBox();
  const shown = await page.evaluate(() => window.innerWidth);
  assert.ok(full.width > 0.65 * shown, `the space is ${full.width} of ${shown} wide`);
  assert.ok(await page.getByRole('navigation', { name: 'Screens' }).isVisible(), 'the rail is on the Stage too');
  await page.getByRole('button', { name: /^(Play|Pause)$/ }).waitFor();
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Room' }).click();
  const from = { x: full.x + full.width * 0.2, y: full.y + full.height * 0.4 };
  await drag(from, { x: from.x + 170, y: from.y + 90 }, 5);
  const turn = async () => (await space.getAttribute('data-turn')).split(' ').map(Number);
  const asSeen = await turn();
  await drag(from, { x: from.x + 170, y: from.y + 90 }, 5);
  assert.notDeepEqual(await turn(), asSeen);
  // On and on downwards goes right over the top, until the space is upside down.
  for (let i = 0; i < 2; i++) await drag(from, { x: from.x, y: from.y + 190 }, 5);
  assert.ok((await turn())[8] < 0, `upside down: ${await turn()}`);
  await shot('space-over');
  assert.equal(JSON.stringify((await saved(page)).sounds.map((s) => [s.azimuth, s.elevation, s.distance])), before);
  // Locked, the room stays as it is under the finger while sounds still move.
  const lock = page.getByRole('button', { name: 'Lock room' });
  await lock.click();
  const stood = await turn();
  await drag(from, { x: from.x + 120, y: from.y + 60 }, 5);
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(from.x, from.y);
  assert.deepEqual(await turn(), stood);
  await lock.click();
  await page.waitForTimeout(400);
  // Nothing lies over the room: every control is outside it.
  const shape = await space.boundingBox();
  for (const control of await page.locator('.stage .corner button').all()) {
    const at = await control.boundingBox();
    const over = at && at.x < shape.x + shape.width - 1 && at.x + at.width > shape.x + 1 && at.y < shape.y + shape.height - 1 && at.y + at.height > shape.y + 1;
    assert.ok(!over, `${await control.textContent()} lies over the room`);
  }

  // Two taps on empty room put the view back.
  await page.waitForTimeout(400);
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(from.x, from.y);
  assert.deepEqual(await turn(), [0.79, 0, -0.61, 0, 1, 0, 0.61, 0, 0.79]);
  await screen(page, 'Session');
  await screen(page, 'Stage');
  await details(page);

  // Zooming in keeps the sound in hand where it is, so that it can be put finely.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Show everything' }).click();
  await page.getByRole('button', { name: 'Put straight ahead' }).click();
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.azimuth, vox.elevation], [0, 0]);
  // One tap puts it at a named place.
  await page.getByRole('group', { name: 'Put Vox' }).getByRole('button', { name: 'Back left' }).click();
  vox = (await saved(page)).sounds.find((s) => s.name === 'Vox');
  assert.deepEqual([vox.azimuth, vox.elevation], [135, 0]);
  await page.getByTestId('where').getByRole('button', { name: /Angle/ }).click();
  const pad = page.getByRole('dialog', { name: /Set Angle/ });
  for (const key of ['3', '7']) await pad.getByRole('button', { name: key, exact: true }).click();
  await pad.getByRole('button', { name: 'OK' }).click();
  await pad.waitFor({ state: 'hidden' });
  assert.equal((await saved(page)).sounds.find((s) => s.name === 'Vox').azimuth, 37);
}
