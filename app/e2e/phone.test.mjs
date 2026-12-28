// The phone check, quick, against the stand-in for the app: one tap must load its song, render it
// every way, play it, leave the songs as they were and write a report with every figure in it.
import assert from 'node:assert/strict';
import { stand } from './native.test.mjs';

export default async function ({ page }) {
  await page.addInitScript(stand);
  await page.goto(`${page.url().split('?')[0]}?phoneCheck=quick`);
  const skip = page.getByRole('button', { name: /skip/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.getByRole('button', { name: 'Phone check' }).click();
  await page.getByRole('button', { name: 'Start phone check' }).click();
  await page.getByTestId('phone-report').waitFor({ timeout: 300000 });
  await page.getByText(/^Saved to Downloads: Spatial Lab phone check .*\.json$/).waitFor();
  const lines = await page.getByTestId('phone-report').locator('li').allTextContents();
  assert.ok(!lines.some((l) => /failed|not done|not rendered|Stopped/.test(l)), lines.join('\n'));
  for (const kind of ['binaural and stereo', 'adm', 'speakers', 'ambisonics', 'iamf', 'stems', 'binaural as FLAC', 'binaural as MP3', 'session file']) {
    assert.ok(lines.some((l) => l.startsWith(`${kind}: `)), `${kind} is not in the report:\n${lines.join('\n')}`);
  }
  assert.ok(lines.some((l) => l.startsWith('Playback ')), lines.join('\n'));
  const seen = await page.evaluate(() => globalThis.seen.asked.filter((a) => a.startsWith('awake')));
  assert.deepEqual(seen, ['awake true', 'awake false']);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByText('None yet').waitFor();
}
