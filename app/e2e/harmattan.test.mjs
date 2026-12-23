// Harmattan: added as a send, shaped on its face, made the sound's own, and kept on the console
// as a return.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen } from './app.mjs';
import { file, wav } from './wav.mjs';

/** A short click every second, so that the reverb is what is heard between them. */
const clicks = (i) => (i % 48000 < 480 ? 0.6 * Math.sin((2 * Math.PI * 1000 * i) / 48000) : 0);

export default async function ({ page, size, shot }) {
  await newSong(page, [file('drum.wav', wav({ frames: 48000 * 30, sample: clicks }))]);
  await screen(page, 'Rack');
  await pick(page, /Drum/);
  await page.getByLabel('Add effect').selectOption('harmattan');
  await page.getByRole('button', { name: 'Open Harmattan' }).click();
  const face = page.getByRole('region', { name: 'Harmattan on Drum' });
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());
  const song = () => saved(page);
  const back = async () => (await song()).returns.find((r) => r.id === 'space1');
  const effect = async () => (await song()).sounds[0].effects.find((e) => e.type === 'harmattan');

  // It starts as a send to a return that is made for it.
  assert.equal((await effect()).p[22], 1);
  assert.ok(await back(), 'the return is there');

  await face.getByLabel('Preset', { exact: true }).selectOption('Dry season hall');
  assert.equal((await back()).space.p[10], 3.5);
  assert.equal((await back()).space.p[8], 1, 'a preset leaves the blend');

  await press(face.getByRole('button', { name: 'Chamber' }));
  assert.equal((await back()).space.p[0], 1);

  // A handle pulled outwards makes its side ring longer.
  const front = face.getByRole('slider', { name: 'Front decay' });
  const box = await front.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 30, { steps: 6 });
  await page.mouse.up();
  const longer = (await back()).space.p[9];
  assert.ok(longer > 2.4, `front is ${longer}`);
  await front.press('ArrowDown');
  assert.ok((await back()).space.p[9] < longer);

  const highs = face.getByRole('slider', { name: 'Decay at 5k Hz' });
  const before = (await back()).space.p[16];
  await highs.press('ArrowUp');
  assert.ok((await back()).space.p[16] > before);

  await press(face.getByRole('button', { name: 'Hold the tail' }));
  assert.equal((await back()).space.p[21], 1);
  await press(face.getByRole('button', { name: 'Hold the tail' }));

  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  await shot('harmattan');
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

  // A loaded room takes the place of the tail; what shapes only the tail is left alone.
  let noise = 1;
  const dying = (i) => ((noise = (noise * 48271) % 2147483647) / 1073741824 - 1) * Math.exp(-i / 9600);
  await face.getByTestId('load-room').setInputFiles(file('stairwell.wav', wav({ rate: 44100, channels: 2, frames: 44100, sample: dying })));
  await face.getByText('1.0 s, stereo').waitFor();
  const { room } = (await back()).space;
  assert.equal(room.channels, 2);
  assert.ok(Math.abs(room.frames - 48000) < 100, `${room.frames} frames`);
  assert.equal(await face.getByRole('slider', { name: 'Size' }).getAttribute('aria-disabled'), 'true');
  assert.equal(await face.getByRole('slider', { name: 'Front decay' }).count(), 0);
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  await shot('harmattan-room');
  await page.keyboard.press('Space');
  await press(face.getByRole('button', { name: 'Hall' }));
  assert.equal((await back()).space.room, undefined);
  assert.equal(await face.getByRole('slider', { name: 'Front decay' }).count(), 1);
  await page.keyboard.press('z');
  assert.equal((await back()).space.room.name, 'Stairwell');

  // Its own: the settings come with it, at a blend that keeps the drum in front.
  await press(face.getByRole('button', { name: 'Its own' }));
  assert.equal((await effect()).p[22], 0);
  assert.equal((await effect()).p[10], 3.5);
  assert.equal((await effect()).p[8], 0.3);
  await press(face.getByRole('button', { name: 'Space 1' }));
  assert.equal((await effect()).p[22], 1);

  // The return has its own strip, which opens its face.
  await press(face.getByRole('button', { name: 'Back to the rack' }));
  await screen(page, 'Console');
  const strip = page.getByTestId('return').filter({ hasText: 'Space 1' });
  await strip.getByTitle('1 sending').waitFor();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => {
    const bar = [...document.querySelectorAll('[data-meter="space0"]')][0];
    const clip = bar?.style.clipPath.match(/inset\(([\d.]+)%/);
    return clip && Number(clip[1]) < 90;
  });
  await page.keyboard.press('Space');
  await press(strip.getByRole('button', { name: 'Harmattan of Space 1' }));
  await page.getByRole('region', { name: 'Harmattan on Space return 1' }).waitFor();
  await shot('harmattan-return');
}
