// A render under way can be given up, and started again.
import { newSong, renderWindow } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 240, sample: tone(220, 0.2) }))]);
  const window = await renderWindow(page);
  const render = window.getByRole('button', { name: 'Render Binaural' });
  await render.click();
  await window.getByRole('button', { name: 'Cancel the render' }).click();
  await window.getByRole('button', { name: 'Cancel the render' }).waitFor({ state: 'detached' });
  await render.filter({ hasText: 'Render' }).waitFor();
  await render.click();
  await window.getByRole('button', { name: 'Cancel the render' }).waitFor();
}
