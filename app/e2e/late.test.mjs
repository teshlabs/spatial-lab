// A meter reading that arrives after its face has closed is thrown away.
import { newSong, screen, tile } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page }) {
  // Holds the engine's readings back, so that one is still on its way when the face closes.
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
    Object.defineProperty(MessagePort.prototype, 'onmessage', {
      ...own,
      set(handle) {
        own.set.call(this, handle && ((e) => (e.data?.type === 'drawn' ? setTimeout(() => handle(e), 300) : handle(e))));
      },
    });
  });
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 8, sample: tone(220, 0.2) }))]);
  await screen(page, 'Rack');
  await tile(page, 'FET compressor');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Back to the rack' }).click();
  await page.waitForTimeout(800);
}
