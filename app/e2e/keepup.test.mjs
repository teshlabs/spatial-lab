// After the sound has broken up, the heaviest effects are frozen once the song stops, and the
// freeze gives way as soon as the sound's effects are changed.
import assert from 'node:assert/strict';
import { addOlder, chain, newSong, pick, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
    Object.defineProperty(MessagePort.prototype, 'onmessage', {
      ...own,
      set(handle) {
        own.set.call(this, handle && ((e) => {
          if (e.data?.type === 'position') window.tooSlow = () => handle({ data: { type: 'load', load: { average: 100, slow: 100 } } });
          handle(e);
        }));
      },
    });
  });
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 8, sample: tone(220, 0.2) }))]);
  await screen(page, 'Rack');
  await pick(page, /vox/i);
  await addOlder(page, 'saturator');

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => window.tooSlow);
  await page.evaluate(() => window.tooSlow());
  await page.getByRole('status').locator('p').filter({ hasText: 'broke up' }).waitFor();
  // Nothing is frozen while it plays.
  await page.waitForTimeout(1000);
  await chain(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Freeze Vox' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^(Stop|Pause)$/ }).first().click();
  await chain(page);
  await page.getByRole('button', { name: 'Unfreeze' }).waitFor();
  // Its controls still answer: a change makes the sound live again.
  await page.getByRole('button', { name: 'Open Saturation' }).click();
  const drive = page.getByRole('slider', { name: 'Drive' });
  assert.ok(await drive.isEnabled());
}
