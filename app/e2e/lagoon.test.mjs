// Lagoon's face: presets, knobs and switches by hand, and a lamp and memory that read the cell.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen } from './app.mjs';
import { file, wav } from './wav.mjs';

/** A sung note that swells and rests every two seconds. */
const voice = (i) => {
  const t = (i % 96000) / 48000;
  return (t < 1.4 ? 0.6 : 0.03) * (Math.sin((2 * Math.PI * 220 * i) / 48000) + 0.3 * Math.sin((2 * Math.PI * 660 * i) / 48000));
};

export default async function ({ page, size, shot }) {
  await newSong(page, [file('vocal.wav', wav({ frames: 48000 * 30, sample: voice }))]);
  await screen(page, 'Rack');
  await pick(page, /Vocal/);
  await page.getByLabel('Add effect').selectOption('lagoon');
  await page.getByRole('button', { name: 'Open Lagoon' }).click();
  const face = page.getByRole('region', { name: 'Lagoon on Vocal' });
  const lagoon = async () => (await saved(page)).sounds[0].effects.find((e) => e.type === 'lagoon');
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());

  await face.getByLabel('Preset', { exact: true }).selectOption('Vocal, evening');
  assert.deepEqual((await lagoon()).p.slice(0, 4), [46, 8, 0, 0]);
  await face.getByRole('img', { name: 'Turned down by 0.0 dB' }).waitFor();
  await face.getByText('at rest').waitFor();

  await page.keyboard.press('Space');
  await page.waitForFunction(() => {
    const label = document.querySelector('[aria-label^="Turned down by"]')?.getAttribute('aria-label');
    return Number(label?.match(/[\d.]+/)?.[0]) > 3;
  });
  await face.getByText(/lets go in \d+\.\d s/).waitFor();
  await page.waitForTimeout(800);
  await shot('lagoon');

  await press(face.getByRole('button', { name: 'Limit' }));
  await press(face.getByRole('button', { name: 'Speech' }));
  assert.deepEqual((await lagoon()).p.slice(2, 4), [1, 1]);
  const squeeze = face.getByRole('slider', { name: 'Squeeze' });
  const box = await squeeze.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 30, { steps: 6 });
  await page.mouse.up();
  assert.ok((await lagoon()).p[0] > 55, `squeeze is ${(await lagoon()).p[0]}`);
  await page.keyboard.press('z');
  assert.equal((await lagoon()).p[0], 46);

  await press(face.getByRole('button', { name: 'Lagoon on' }));
  await face.getByRole('img', { name: 'Turned down by 0.0 dB' }).waitFor();
  await page.keyboard.press('Space');

  if (!size.mouse) {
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
