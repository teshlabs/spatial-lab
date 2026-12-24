// The clip editor: opened from the session, a phrase is cut at its hits, a part taken from a
// second take, the gaps cleaned, a fade made, the phrase turned round and stretched, all of it
// undone, and it plays.
import assert from 'node:assert/strict';
import { newSong, saved, screen, transport } from './app.mjs';
import { file, wav } from './wav.mjs';

/** Four notes, a second apart, each dying away. */
const notes = (hz) => (i) => {
  const into = i % 48000;
  return into < 24000 ? 0.4 * Math.exp(-into / 6000) * Math.sin((2 * Math.PI * hz * i) / 48000) : 0;
};

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 192000, sample: notes(330) }))]);
  await screen(page, 'Session');
  const sound = async () => (await saved(page)).sounds[0];
  const clips = async () => (await sound()).clips.toSorted((a, b) => a.start - b.start);

  // Tap the clip on the timeline: the middle of the first row, one second in.
  const timeline = page.getByTestId('timeline');
  const box = await timeline.boundingBox();
  const read = async (name) => Number(await timeline.getAttribute(`data-${name}`));
  const k = box.width / (await timeline.evaluate((el) => el.clientWidth));
  const [left, perPx, row] = [await read('left'), await read('per-px'), await read('row')];
  const RULER = 24;
  await page.mouse.click(box.x + k * ((48000 - left) / perPx), box.y + k * (RULER + row / 2));
  await page.getByRole('button', { name: 'Edit clip' }).click();
  await page.getByRole('heading', { name: 'Vox' }).waitFor();
  await page.getByRole('status').filter({ hasText: 'Take 1, 4.0 s' }).waitFor();

  // Cut at the three hits after the first.
  await page.getByRole('button', { name: 'Split at hits' }).click();
  assert.equal((await clips()).length, 4);

  // A second take, and the second part played from it.
  await page.getByTestId('add-take').setInputFiles(file('again.wav', wav({ frames: 192000, sample: notes(440) })));
  await page.getByRole('button', { name: 'Take 2, part 2' }).click();
  await page.locator('[aria-label="Take 2, part 2"][aria-pressed="true"]').waitFor();
  let now = await sound();
  assert.equal(now.takes.length, 2);
  assert.equal((await clips())[1].audio, now.takes[1].id);
  await shot('clip-takes');

  await page.getByRole('button', { name: 'Clean gaps' }).click();
  const cleaned = await clips();
  assert.equal(cleaned.length, 4);
  assert.ok(cleaned.every((c) => c.length < 40000), 'each part ends where its note does');

  await page.getByRole('slider', { name: 'Fade in' }).press('ArrowRight');
  await page.getByRole('slider', { name: 'Fade in' }).press('ArrowRight');
  assert.equal((await clips())[0].fadeIn, 960);
  await page.getByRole('slider', { name: 'Level' }).press('ArrowDown');
  assert.ok((await clips()).every((c) => c.gainDb === -0.1));

  // Backwards: the takes are worked out afresh and the order turns round. The takes stay.
  await page.getByRole('button', { name: 'Reverse' }).click();
  await page.locator('button[aria-pressed="true"]', { hasText: 'Reverse' }).waitFor();
  now = await sound();
  const made = now.takes.filter((t) => t.made);
  assert.equal(made.length, 2);
  assert.ok((await clips()).every((c) => c.audio.startsWith('made-') && c.audio.endsWith('_1')));
  assert.equal(now.takes.filter((t) => !t.made).length, 2);

  await page.getByRole('slider', { name: 'Stretch' }).press('PageUp');
  await page.getByRole('status').filter({ hasText: 'Take 1, 4.4 s' }).waitFor();
  assert.ok((await clips())[0].audio.includes('_1100_'));
  await page.getByRole('slider', { name: 'Pitch' }).press('ArrowUp');
  await page.waitForFunction(() => !document.querySelector('[role="slider"][aria-label="Pitch"]').matches('[aria-disabled="true"]'));
  await page.waitForTimeout(900);
  await page.getByRole('status').filter({ hasText: /^Take/ }).waitFor();
  assert.ok((await clips())[0].audio.includes('_1100_1000_'));
  // The second take's part is still the second take's.
  now = await sound();
  const second = now.takes.filter((t) => !t.made)[1].id;
  assert.equal((await clips()).filter((c) => now.takes.find((t) => t.id === c.audio).made.of === second).length, 1);
  await shot('clip');

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1500);
  assert.ok(Number(await transport(page, 'frame')) > 24000);
  assert.equal(await transport(page, 'stalls'), '0');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByTestId('timeline').waitFor();
  for (let i = 0; i < 40 && (await page.getByRole('button', { name: 'Undo' }).isEnabled()); i++) {
    await page.getByRole('button', { name: 'Undo' }).click();
  }
  const after = await sound();
  assert.deepEqual([after.clips.length, after.takes.length, after.clips[0].audio], [1, 1, after.takes[0].id]);
}
