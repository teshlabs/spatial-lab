// Contour's face: presets, bands added, dragged and removed by hand, and the engine hearing it.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen } from './app.mjs';
import { file, wav } from './wav.mjs';

/** A buzz with many harmonics and a little noise, the same on every run. */
function voice() {
  let seed = 1;
  return (i) => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    let v = 0;
    for (let k = 1; k <= 24; k++) v += Math.sin((2 * Math.PI * 180 * k * i) / 48000) / k;
    return 0.12 * v + 0.05 * (seed / 2147483648 - 1);
  };
}

export default async function ({ page, size, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 30, sample: voice() }))]);
  await screen(page, 'Rack');
  await pick(page, /Vox/);
  await page.getByLabel('Add effect').selectOption('contour');
  await page.getByRole('button', { name: 'Open Contour' }).click();
  const face = page.getByRole('region', { name: 'Contour on Vox' });
  const contour = async () => (await saved(page)).sounds[0].effects.find((e) => e.type === 'contour');
  const band = async (i) => {
    const [on, type, hz, db, q, slope, threshold, range] = (await contour()).p.slice(11 * i);
    return { on, type, hz, db, q, slope, threshold, range };
  };
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());

  await face.getByText('No bands yet').waitFor();
  await face.getByLabel('Preset', { exact: true }).selectOption('Vocal, clear front');
  assert.equal(await face.getByRole('button', { name: /^Band \d/ }).count(), 5);
  await press(face.getByRole('button', { name: /^Band 4, dynamic bell/ }));
  await face.getByText('Dips up to 6.0 dB when this part is loud').waitFor();

  // Play, and the spectrum comes from the engine.
  const lit = () =>
    face.locator('canvas').evaluate((c) => {
      const { data } = c.getContext('2d').getImageData(0, Math.round(c.height * 0.55), c.width, Math.round(c.height * 0.3));
      let n = 0;
      // The spectrum's shade is warm and solid where the graph behind it is not.
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 30 && data[i] > 100 && data[i] > data[i + 2] + 30) n++;
      return n;
    });
  const empty = await lit();
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  const heard = await lit();
  assert.ok(heard > empty + 2000, `the spectrum is drawn (${empty} then ${heard})`);
  await shot('contour');

  // Dragging a band moves its frequency and gain; undo puts it back in one step.
  const dot = face.getByRole('button', { name: /^Band 3, bell/ });
  const box = await dot.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y - 20, { steps: 8 });
  await page.mouse.up();
  const moved = await band(2);
  assert.ok(moved.hz > 3200 && moved.db > 4, `dragged to ${moved.hz} Hz, ${moved.db} dB`);
  assert.equal(await face.getByLabel('Preset', { exact: true }).inputValue(), '', 'the preset is marked as changed');
  await page.keyboard.press('z');
  assert.equal((await band(2)).hz, 2800);
  assert.equal(await face.getByLabel('Preset', { exact: true }).inputValue(), 'Vocal, clear front');

  // Two fingers set the width.
  if (!size.mouse) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const now = await dot.boundingBox();
    const a = { x: now.x + now.width / 2, y: now.y + now.height / 2, id: 1 };
    const b = { x: a.x + 60, y: a.y, id: 2 };
    await touch('touchStart', [a]);
    await touch('touchStart', [a, b]);
    for (const spread of [80, 100, 120]) await touch('touchMove', [a, { ...b, x: a.x + spread }]);
    await touch('touchEnd', []);
    const q = (await band(2)).q;
    assert.ok(Math.abs(q - 0.45) < 0.03, `fingers twice as far apart halve Q: ${q}`);
    await page.keyboard.press('z');
  }

  // Tapping twice on empty curve adds a band there, and the cross takes it away.
  const graph = await face.getByRole('group', { name: /^Curve/ }).boundingBox();
  const spot = { x: graph.x + graph.width * 0.16, y: graph.y + graph.height * 0.3 };
  if (size.mouse) await page.mouse.dblclick(spot.x, spot.y);
  else for (let i = 0; i < 2; i++) await page.touchscreen.tap(spot.x, spot.y);
  const added = await band(5);
  assert.ok(added.on === 1 && added.hz > 40 && added.hz < 80 && added.db > 3, JSON.stringify(added));
  await press(face.getByRole('button', { name: 'Remove band 6' }));
  assert.equal((await band(5)).on, 0);

  // Shapes and knobs.
  await press(face.getByRole('button', { name: /^Band 5/ }));
  await press(face.getByRole('button', { name: 'Cut', exact: true }));
  assert.equal((await band(4)).type, 4, 'high up, Cut is a high cut');
  await face.getByRole('slider', { name: 'Slope' }).press('ArrowUp');
  assert.equal((await band(4)).slope, 18);
  await press(face.getByRole('button', { name: 'High cut', exact: true }));
  assert.equal((await band(4)).type, 3);
  await press(face.getByRole('button', { name: 'Bell', exact: true }));
  await face.getByRole('slider', { name: 'Range' }).press('ArrowDown');
  assert.equal((await band(4)).range, -0.5);

  // The arrows go on from the preset the bands were last set from.
  await press(face.getByRole('button', { name: 'Next preset' }));
  assert.equal(await face.getByLabel('Preset', { exact: true }).inputValue(), 'Kick with weight');
  await press(face.getByRole('button', { name: 'Previous preset' }));
  assert.equal((await contour()).preset, 'Vocal, clear front');

  // Holding the button plays the band alone.
  const hold = face.getByRole('button', { name: 'Hold to hear' });
  const h = await hold.boundingBox();
  await page.mouse.move(h.x + 10, h.y + 10);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  // Freezing renders the sound through it, and the face waits for Unfreeze.
  await press(face.getByRole('button', { name: 'Freeze' }));
  await face.getByRole('button', { name: 'Unfreeze' }).waitFor();
  assert.ok((await saved(page)).sounds[0].frozen);
  assert.equal(await face.getByLabel('Preset', { exact: true }).isDisabled(), true);
  assert.equal(await face.getByRole('slider', { name: 'Frequency' }).getAttribute('aria-disabled'), 'true');
  await press(face.getByRole('button', { name: 'Unfreeze' }));
  await face.getByRole('button', { name: 'Freeze' }).waitFor();

  await press(face.getByRole('button', { name: 'Back to the rack' }));
  await page.getByRole('button', { name: 'Open Contour' }).waitFor();
}
