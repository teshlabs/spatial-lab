// Danfo's face: presets, knobs and ratio by hand, and a meter that reads what the engine does.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen } from './app.mjs';
import { file, wav } from './wav.mjs';

/** Two hits a second, each dying away. */
const snare = (i) => {
  const t = (i % 24000) / 48000;
  return 0.8 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 14);
};

export default async function ({ page, size, shot }) {
  await newSong(page, [file('snare.wav', wav({ frames: 48000 * 30, sample: snare }))]);
  await screen(page, 'Rack');
  await pick(page, /Snare/);
  await page.getByLabel('Add effect').selectOption('danfo');
  await page.getByRole('button', { name: 'Open Danfo' }).click();
  const face = page.getByRole('region', { name: 'Danfo on Snare' });
  const danfo = async () => (await saved(page)).sounds[0].effects.find((e) => e.type === 'danfo');
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());

  await face.getByLabel('Preset', { exact: true }).selectOption('Snare, front seat');
  assert.deepEqual((await danfo()).p.slice(0, 5), [18, -6, 50, 110, 0]);
  await face.getByRole('img', { name: 'Turned down by 0.0 dB' }).waitFor();

  await page.keyboard.press('Space');
  await page.waitForFunction(() => {
    const label = document.querySelector('[aria-label^="Turned down by"]')?.getAttribute('aria-label');
    return Number(label?.match(/[\d.]+/)?.[0]) > 3;
  });
  await shot('danfo');

  // Ratio by its buttons, drive by dragging the knob up.
  await press(face.getByRole('group', { name: 'Ratio' }).getByRole('button', { name: 'All' }));
  assert.equal((await danfo()).p[4], 4);
  const drive = face.getByRole('slider', { name: 'Drive' });
  const box = await drive.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 30, { steps: 6 });
  await page.mouse.up();
  assert.ok((await danfo()).p[0] > 20, `drive is ${(await danfo()).p[0]}`);
  await page.keyboard.press('z');
  assert.equal((await danfo()).p[0], 18);

  // Attack runs from slow to fast, clockwise.
  const attack = face.getByRole('slider', { name: 'Attack' });
  await attack.press('ArrowUp');
  assert.ok((await danfo()).p[2] < 50, 'up is faster');

  // Stopped or switched off, the meter rests at nothing.
  await press(face.getByRole('button', { name: 'Danfo on' }));
  await face.getByRole('img', { name: 'Turned down by 0.0 dB' }).waitFor();
  await page.keyboard.press('Space');

  if (!size.mouse) {
    // Everything that can be touched is big enough to be.
    const small = await face.locator('button, [role="slider"]').evaluateAll((all) =>
      all
        .map((el) => {
          const box = el.getBoundingClientRect(), after = getComputedStyle(el, '::after');
          const grow = after.content === 'none' ? 0 : -parseFloat(after.top) - parseFloat(after.bottom);
          return { name: el.getAttribute('aria-label') ?? el.textContent.trim(), w: box.width, h: box.height + Math.max(0, grow) };
        })
        .filter((b) => b.w > 0 && (b.w < 32 || b.h < 32)),
    );
    assert.deepEqual(small, []);
  }
}
