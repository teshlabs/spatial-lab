// A notice lies over the screen, so it can be put away. Playback stepping down is not said,
// however far it goes: only the sound actually breaking up is.
import { newSong } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  // Lets the test speak for the engine, and have its own reports say what a slow phone's would.
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
    Object.defineProperty(MessagePort.prototype, 'onmessage', {
      ...own,
      set(handle) {
        own.set.call(this, handle && ((e) => {
          if (e.data?.type !== 'position') return handle(e);
          window.tooSlow = (average) => handle({ data: { type: 'load', load: { average, slow: 100 } } });
          handle({ data: { ...e.data, lateMisses: 5, overflow: 2 } });
        }));
      },
    });
  });
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 8, sample: tone(220, 0.2) }))]);
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  const notices = page.getByRole('status').locator('p');
  const late = notices.filter({ hasText: 'faded out' });
  const over = notices.filter({ hasText: 'past the voice pool' });
  const slow = notices.filter({ hasText: 'broke up' });
  // Each report of a slow window steps playback down once. A block that takes longer on
  // average than it lasts is a break in a browser, which counts no breaks of its own.
  const step = (average = 0) => page.evaluate((a) => window.tooSlow(a), average);
  const close = (notice) => notice.getByRole('button', { name: 'Close this notice' }).click();
  await late.waitFor();
  await over.waitFor();
  for (let i = 0; i < 5; i++) await step();
  await page.waitForTimeout(400);
  if (await slow.count()) throw new Error('stepping down was said as if the sound had broken');
  await step(100);
  await slow.waitFor();
  await shot('notices');

  for (const notice of [late, over, slow]) await close(notice);
  await page.waitForTimeout(400);
  await step(100);
  await page.waitForTimeout(400);
  if (await notices.count()) throw new Error('a closed notice came back');
}
