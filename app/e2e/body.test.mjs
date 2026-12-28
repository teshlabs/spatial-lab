// A sound's shape: where it faces, how wide it speaks, muffling and Doppler, and the song's
// near-head switch.
import assert from 'node:assert/strict';
import { newSong, screen, transport } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 4, sample: tone(220, 0.2) }))]);
  await screen(page, 'Stage');
  await page.getByRole('button', { name: 'Setup' }).click();
  const near = page.getByRole('button', { name: 'Near the head' });
  assert.equal(await near.getAttribute('aria-pressed'), 'true');
  await near.click();
  assert.equal(await near.getAttribute('aria-pressed'), 'false');
  await near.click();
  await page.getByRole('button', { name: 'Setup' }).click();
  // Seen from above, the one sound stands a metre ahead: a third of the way out of the 3 m view.
  await page.getByRole('button', { name: 'Above', exact: true }).click();
  const space = page.getByTestId('space');
  const box = await space.boundingBox();
  const scale = box.width / (await space.evaluate((canvas) => canvas.offsetWidth));
  const radius = Math.min(box.width, box.height) / 2 - 16 * scale;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - radius / 3, { button: 'right' });
  const menu = page.getByRole('dialog', { name: /options$/ });
  await menu.getByRole('button', { name: 'Shape' }).click();
  await menu.getByRole('slider', { name: 'Faces' }).fill('180');
  await menu.getByRole('slider', { name: 'Opening' }).fill('90');
  await menu.getByRole('slider', { name: 'Muffle' }).fill('0.5');
  await menu.getByRole('button', { name: 'Doppler' }).click();
  await menu.getByText('away', { exact: true }).waitFor();
  await shot('shape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => +document.querySelector('[data-testid=transport]').dataset.frame > 48000);
  assert.equal(await transport(page, 'stalls'), '0');
}
