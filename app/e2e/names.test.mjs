// Songs keep distinct names after one is deleted, and a failure to open one is said.
import assert from 'node:assert/strict';
import { file, tone, wav } from './wav.mjs';

export const sizes = [{ width: 915, height: 412 }];

export default async function ({ page }) {
  const make = async () => {
    await page.getByTestId('new-song').setInputFiles([file('vox.wav', wav({ frames: 4800, sample: tone(220, 0.2) }))]);
    // Not the home screen's "Open session", which is there until the new song's screen is.
    await page.locator('.load button.open').click();
    await page.getByTestId('timeline').waitFor();
    await page.waitForTimeout(500);
    await page.reload();
  };
  await make();
  await make();
  await page.getByRole('button', { name: 'More for Song 1' }).click();
  await page.getByRole('button', { name: 'Delete Song 1' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await make();
  await page.locator('.song b').nth(1).waitFor();
  const names = await page.locator('.song b').allInnerTexts();
  assert.deepEqual(names.sort(), ['Song 1', 'Song 2']);

  // The list is on screen; the file under it has since been damaged.
  await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');
    for await (const [, dir] of root.entries()) {
      // A deleted song's folder may still be on its way out.
      const kept = await dir.getFileHandle('project.json').catch(() => null);
      if (!kept) continue;
      const out = await kept.createWritable();
      await out.write('{');
      await out.close();
    }
  });
  await page.getByRole('button', { name: /^Song 1/ }).click();
  await page.getByText(/^not opened: /).waitFor();
}
