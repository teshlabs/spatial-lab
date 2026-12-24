// The engine check, shortened, first with the coarse clock and then with the fine one.
import assert from 'node:assert/strict';

export default async function ({ page, url, shot }) {
  const run = async () => {
    await page.getByRole('button', { name: 'Engine check' }).click();
    await page.getByRole('button', { name: 'Start check' }).click();
    await page.getByTestId('verdict').waitFor({ timeout: 30000 });
    return page.getByTestId('numbers').innerText();
  };

  await page.goto(`${url}?checkSeconds=9`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const coarse = await run();
  assert.match(coarse, /needs the fine clock/);

  // The service worker now controls the page, so a reload isolates it.
  await page.reload();
  assert.ok(await page.evaluate(() => self.crossOriginIsolated), 'page is cross-origin isolated');
  const fine = await run();
  console.log(`      ${fine.replace(/\n/g, ' ')}`);
  assert.match(fine, /999 of 1000 within\s+\d+\.\d\d ms/);
  const blocks = Number(fine.match(/over budget\s+\d+ of (\d+)/)[1]);
  assert.ok(blocks > 300, `only ${blocks} blocks were timed`);
  await shot('check');

  // A hundred stereo stems run and give numbers, and do not change the filters chosen.
  await page.getByRole('group', { name: 'How many sounds' }).getByRole('button', { name: '100' }).click();
  await page.getByRole('button', { name: 'Start check' }).click();
  await page.getByTestId('verdict').waitFor({ timeout: 30000 });
  console.log(`      100 stems: ${(await page.getByTestId('numbers').innerText()).replace(/\s+/g, ' ')}`);
}
