// Opens the demo song, listens with making space on, and changes how space is made.
import assert from 'node:assert/strict';
import { screen, transport } from './app.mjs';

export default async function ({ page, shot }) {
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByTestId('timeline').waitFor();
  await screen(page, 'Stage');
  await shot('demo-stage');
  await screen(page, 'Master');
  await page.getByRole('button', { name: 'Room and speech' }).click();
  const card = page.getByRole('region', { name: 'Make space' });
  const mode = card.getByLabel('While it talks');
  assert.equal(await mode.inputValue(), 'dipAndAside');
  await shot('demo-room');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(3500);
  assert.ok(Number(await page.getByTestId('lufs').innerText()) > -35, 'the demo is heard');
  await shot('demo-master');
  await page.getByRole('button', { name: 'Room and speech' }).click();
  await mode.selectOption('off');
  assert.equal(await card.getByLabel('Speech is').count(), 0);
  await mode.selectOption('down');
  assert.equal(await card.getByLabel('Speech is').locator('option:checked').innerText(), 'Voice');
  assert.equal(await transport(page, 'stalls'), '0');
}
