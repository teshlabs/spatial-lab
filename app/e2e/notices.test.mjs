// A notice lies over the screen, so it can be put away. Playback stepping down is not said;
// only its having nothing left to give up is.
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
          window.tooSlow = () => handle({ data: { type: 'load', load: { average: 0, slow: 100 } } });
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
  const slow = notices.filter({ hasText: 'cannot keep up' });
  // Each report of a slow window steps playback down once, so this goes to the bottom.
  const step = () => page.evaluate(() => window.tooSlow());
  const close = (notice) => notice.getByRole('button', { name: 'Close this notice' }).click();
  await late.waitFor();
  await over.waitFor();
  await step();
  await page.waitForTimeout(400);
  if (await slow.count()) throw new Error('one step down was said as if it were a fault');
  for (let i = 0; i < 4; i++) await step();
  await slow.waitFor();
  await shot('notices');

  for (const notice of [late, over, slow]) await close(notice);
  await page.waitForTimeout(400);
  await step();
  await page.waitForTimeout(400);
  if (await notices.count()) throw new Error('a closed notice came back');
}
