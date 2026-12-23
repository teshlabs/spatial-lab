// Play pressed while the engine is still loading starts the song once it has.
import assert from 'node:assert/strict';

export default async function ({ page }) {
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (url, options) => {
      if (String(url).endsWith('.s16')) await new Promise((done) => setTimeout(done, 1500));
      return real(url, options);
    };
  });
  await page.reload();
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(3500);
  assert.ok(Number(await page.getByTestId('transport').getAttribute('data-frame')) > 24000, 'it is playing');
}
