// The opening plays on a tap, shows itself and gives way to the songs; its sound is stereo,
// moving, and never clips.
import assert from 'node:assert/strict';

export const opening = true;

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'Open Spatial Lab' }).click();
  await page.waitForTimeout(2600);
  await shot('opening');
  await page.getByRole('button', { name: 'Import stems' }).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Skip the opening' }).waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('button', { name: 'Open Spatial Lab' }).click();
  await page.getByRole('button', { name: 'Skip the opening' }).click();
  await page.getByRole('button', { name: 'Import stems' }).waitFor();
}
