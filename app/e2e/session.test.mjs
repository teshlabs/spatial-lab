// Lays out a song on the session screen: tempo, sections, a loop, cuts and moves, a lane,
// zooming and a folded group, checking what is saved and what is heard.
import assert from 'node:assert/strict';
import { saved, screen, transport } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

const RATE = 48000;
const RULER = 34;

export default async function ({ page, context, size, shot }) {
  // A drum that strikes twice a second, so 120 beats a minute, and a held note.
  const strike = (i) => (i % 24000 < 960 ? 0.8 * Math.sin(i / 3) * (1 - (i % 24000) / 960) : 0);
  await page.getByTestId('new-song').setInputFiles([
    file('keys.wav', wav({ frames: RATE * 12, sample: tone(330) })),
    file('kick.wav', wav({ frames: RATE * 12, sample: strike })),
  ]);
  await page.getByRole('button', { name: /Kick/ }).click();
  await page.getByRole('button', { name: 'Drum', exact: true }).click();
  await page.getByRole('button', { name: 'Open session' }).click();
  const timeline = page.getByTestId('timeline');
  await timeline.waitFor();

  // ---- Tempo and key
  await page.getByRole('button', { name: 'Tempo and key' }).click();
  const tempo = page.getByRole('dialog', { name: 'Tempo and key' });
  await tempo.getByRole('button', { name: 'Use 120 from the drums' }).click();
  await tempo.getByLabel('Key').selectOption('D major');
  await tempo.getByRole('button', { name: 'Done' }).click();
  let song = await saved(page);
  assert.deepEqual([song.tempo.bpm, song.key], [120, 'D major']);
  await page.getByText('2 objects, D major').waitFor();

  // Where things are on the canvas, in the window's units.
  const view = async () => {
    const box = await timeline.boundingBox();
    const read = async (name) => Number(await timeline.getAttribute(`data-${name}`));
    const [left, perPx, row] = [await read('left'), await read('per-px'), await read('row')];
    const k = box.width / (await timeline.evaluate((el) => el.clientWidth));
    return {
      perPx, row, left,
      at: (seconds, y) => ({ x: box.x + k * ((seconds * RATE - left) / perPx), y: box.y + k * y }),
      middle: (index) => RULER + index * row + row / 2,
    };
  };
  const tap = async (p, hold = 0) => {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.up();
  };
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  // Long enough that the next tap is not read as the second of two.
  const apart = () => page.waitForTimeout(400);
  const clips = async (name) => (await saved(page)).sounds.find((s) => s.name === name).clips;
  const seconds = (frames) => Number((frames / RATE).toFixed(3));

  // ---- Sections, added by holding the ruler
  let v = await view();
  await tap(v.at(0.05, RULER - 8), 700);
  let dialog = page.getByRole('dialog', { name: 'New section' });
  await dialog.getByRole('button', { name: 'Verse', exact: true }).click();
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await tap(v.at(10, RULER - 8), 700);
  await dialog.getByLabel(/New section at/).fill('Hook');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  song = await saved(page);
  assert.deepEqual(song.sections.map((s) => [s.name, seconds(s.start)]), [['Verse', 0], ['Hook', 10]]);
  await tap(v.at(10.1, RULER - 8), 700);
  dialog = page.getByRole('dialog', { name: 'Section' });
  await dialog.getByLabel(/Section at/).fill('Chorus');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  assert.deepEqual((await saved(page)).sections.map((s) => s.name), ['Verse', 'Chorus']);

  // ---- A swipe along the ruler marks nothing. A part is asked for, fitted by its grips, and
  // is what playing goes round.
  await drag(v.at(2, RULER - 8), v.at(4, RULER - 8));
  assert.equal((await saved(page)).loop.to, 0, 'a swipe makes no part');
  v = await view();
  await apart();
  await tap(v.at(2, RULER - 8));
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('[data-testid=transport]').dataset.frame) - 2 * 48000) < 480);
  await page.getByRole('button', { name: 'Loop part', exact: true }).click();
  // A slow machine may not have written the part down yet.
  for (let i = 0; i < 20 && !(song = await saved(page)).loop.to; i++);
  assert.equal(seconds(song.loop.from), 2);
  await drag(v.at(seconds(song.loop.to), RULER - 10), v.at(4, RULER - 10));
  song = await saved(page);
  assert.deepEqual([song.loop.on, seconds(song.loop.from), seconds(song.loop.to)], [true, 2, 4]);
  await tap(v.at(2.5, RULER - 8));
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const heard = [];
  for (let i = 0; i < 25; i++) {
    await page.waitForTimeout(200);
    heard.push(seconds(Number(await transport(page, 'frame'))));
  }
  assert.ok(heard.every((t) => t >= 2 && t < 4), `stayed in the loop: ${heard}`);
  assert.ok(heard.some((t, i) => i && t < heard[i - 1]), 'and went round');
  await page.getByRole('button', { name: 'Clear loop part' }).click();
  assert.deepEqual([(await saved(page)).loop.from, (await saved(page)).loop.to], [0, 0]);
  await page.getByRole('button', { name: 'Loop', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=transport]').dataset.frame) > 4.3 * 48000, null, { timeout: 10000 });

  // ---- Cutting and moving while the song plays on
  await page.getByRole('button', { name: 'Cut', exact: true }).click();
  v = await view();
  await tap(v.at(6.02, v.middle(1)));
  let kick = await clips('Kick');
  assert.deepEqual(kick.map((c) => [seconds(c.start), seconds(c.offset), seconds(c.length)]), [[0, 0, 6], [6, 6, 6]], 'cut on the beat');
  const before = Number(await transport(page, 'frame'));
  await page.waitForTimeout(600);
  assert.notEqual(Number(await transport(page, 'frame')), before, 'still playing after the cut');
  assert.equal(await transport(page, 'stalls'), '0', 'without a gap');
  await page.getByRole('button', { name: 'Pause' }).click();

  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await drag(v.at(8, v.middle(1)), v.at(9.02, v.middle(1)));
  kick = await clips('Kick');
  assert.deepEqual(kick.map((c) => seconds(c.start)), [0, 7], 'moved a second, onto the grid');
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.deepEqual((await clips('Kick')).map((c) => seconds(c.start)), [0, 6]);

  // Trimming: the end of the picked clip.
  v = await view();
  await tap(v.at(3, v.middle(1)));
  const end = v.at(6, v.middle(1));
  await drag({ x: end.x - 5, y: end.y }, { x: v.at(5, 0).x - 5, y: end.y });
  kick = await clips('Kick');
  assert.equal(seconds(kick[0].length), 5);
  await page.getByRole('button', { name: 'Copy clip' }).click();
  assert.deepEqual((await clips('Kick')).map((c) => [seconds(c.start), seconds(c.length)]), [[0, 5], [6, 6], [5, 5]]);
  await page.getByRole('button', { name: 'Delete clip' }).click();
  assert.equal((await clips('Kick')).length, 2);

  // ---- One lane under the picked sound
  await page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: /^Keys/ }).click();
  await page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: /^Keys/ }).click();
  const lane = page.getByLabel('Lane of Keys');
  assert.equal(await lane.inputValue(), 'azimuth');
  await lane.selectOption('gain');
  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  v = await view();
  const points = async () => (await saved(page)).lanes.find((l) => l.control === 'gain')?.points ?? [];
  const inLane = (t, share) => v.at(t, RULER + v.row + 6 + share * (v.row - 12));
  await tap(inLane(2, 0));
  await apart();
  await tap(inLane(8, 1));
  let drawn = await points();
  assert.deepEqual(drawn.map((p) => [seconds(p.t), p.v]), [[2, 12], [8, -48]]);
  // A point is dragged; two taps take it away.
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await apart();
  await drag(inLane(8, 1), inLane(9, 0.2));
  drawn = await points();
  assert.equal(seconds(drawn[1].t), 9);
  assert.ok(Math.abs(drawn[1].v - 0) < 1.5, `raised to ${drawn[1].v}`);
  await apart();
  await tap(inLane(9, 0.2));
  await tap(inLane(9, 0.2));
  assert.equal((await points()).length, 1);
  // A line drawn freehand takes the place of what is under it.
  await apart();
  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await page.mouse.move(...Object.values(inLane(1, 0.5)));
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(...Object.values(inLane(1 + i / 4, 0.5 + 0.3 * Math.sin(i / 3))));
  await page.mouse.up();
  drawn = await points();
  assert.ok(drawn.length >= 5 && drawn.length < 20, `${drawn.length} points`);
  assert.deepEqual([seconds(drawn[0].t), seconds(drawn.at(-1).t)], [1, 6]);
  await shot('session');

  // ---- Zooming: two fingers on a phone, Ctrl and the wheel on a desk
  v = await view();
  const centre = v.at(6, v.middle(2));
  if (size.mouse) {
    await page.mouse.move(centre.x, centre.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
  } else {
    const touch = await context.newCDPSession(page);
    const fingers = (spread, up) =>
      [-1, 1].map((side, id) => ({ x: centre.x + side * spread, y: centre.y + side * up, id }));
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40, 30) });
    for (let i = 1; i <= 10; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(40 + 8 * i, 30 + 3 * i) });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
  }
  await page.waitForTimeout(200);
  const after = await view();
  assert.ok(after.perPx < v.perPx / 1.8, `zoomed in: ${v.perPx} to ${after.perPx}`);
  if (!size.mouse) assert.ok(after.row > v.row * 1.4, `rows grew: ${v.row} to ${after.row}`);
  assert.equal((await points()).length, drawn.length, 'and nothing was drawn by the fingers');
  await shot('session-zoomed');

  // ---- A group is one row until tapped. Nothing makes groups yet, so one is put in storage.
  await screen(page, 'Stage');
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Back to songs' }).click();
  await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      const handle = await dir.getFileHandle('project.json');
      const song = JSON.parse(await (await handle.getFile()).text());
      song.groups = [{ id: 'g', name: 'Band', gainDb: 0, mute: false, solo: false }];
      for (const s of song.sounds) s.group = 'g';
      const out = await handle.createWritable();
      await out.write(JSON.stringify(song));
      await out.close();
    }
  });
  await page.reload();
  await page.getByRole('button', { name: /^Song 1/ }).click();
  const group = page.getByRole('button', { name: /^Band/ });
  assert.match(await group.innerText(), /2 objects/);
  assert.equal(await group.getAttribute('aria-expanded'), 'false');
  await shot('session-group');
  await group.click();
  assert.match(await group.innerText(), /2 objects, open/);
  await page.getByRole('button', { name: 'Mute Band' }).click();
  assert.equal((await saved(page)).groups[0].mute, true);
}
