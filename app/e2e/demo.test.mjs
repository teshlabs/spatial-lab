// Opens the demo song, listens with making space on, and changes how space is made.
import assert from 'node:assert/strict';

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'Demo song' }).click();
  await page.getByRole('button', { name: 'Play' }).waitFor();
  await shot('demo-space');
  await page.getByRole('button', { name: 'Effects', exact: true }).click();
  const card = page.getByRole('region', { name: 'Make space' });
  await card.scrollIntoViewIfNeeded();
  const mode = card.getByLabel('While it talks');
  assert.equal(await mode.inputValue(), 'dipAndAside');
  await shot('demo-make-space');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(3500);
  assert.ok(Number(await page.getByTestId('lufs').innerText()) > -35, 'the demo is heard');
  await mode.selectOption('off');
  assert.equal(await card.getByLabel('Speech is').count(), 0);
  await mode.selectOption('down');
  assert.equal(await card.getByLabel('Speech is').locator('option:checked').innerText(), 'voice');
  assert.equal(await page.getByTestId('transport').getAttribute('data-stalls'), '0');
}
