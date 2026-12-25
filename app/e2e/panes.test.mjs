// A wide screen has two flat views beside the room: one moves a sound on the floor, the other
// raises it. A phone has the room alone.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, size, shot }) {
  await newSong(page, [file('Vox.wav', wav({ frames: 96000, sample: tone(220) }))]);
  await screen(page, 'Stage');
  const above = page.getByRole('application', { name: /^From above/ });
  if (size.width < 1200) return assert.equal(await above.count(), 0, 'no flat views on a phone');
  const vox = async () => (await saved(page)).sounds[0];
  const drag = async (view, dx, dy) => {
    const box = await view.locator('[data-sound="0"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 });
    await page.mouse.up();
  };

  await drag(above, -60, 0);
  let sound = await vox();
  assert.ok(sound.azimuth > 20, `moved left, azimuth ${sound.azimuth}`);
  assert.equal(sound.elevation, 0, 'from above keeps the height');

  const flat = sound.azimuth;
  await drag(page.getByRole('application', { name: /^From the front/ }), 0, -50);
  sound = await vox();
  assert.ok(sound.elevation > 15, `raised, elevation ${sound.elevation}`);
  assert.ok(sound.azimuth >= flat - 2, 'still on the left');

  const before = sound.elevation;
  await page.getByTestId('space').hover();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 100);
  await page.keyboard.up('Shift');
  assert.ok((await vox()).elevation < before, 'Shift and the wheel lower it');
  await shot('panes');
}
