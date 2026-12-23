// Freezing a sound: it says so, its inserts are fixed, it still plays, and unfreezing gives
// them back. After a reload the tail of the room runs on a thread of its own.
import assert from 'node:assert/strict';

export default async function ({ page, shot }) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole('button', { name: 'Demo song' }).click();
  await page.getByRole('button', { name: 'Effects', exact: true }).click();
  await page.getByRole('button', { name: 'bass', exact: true }).click();
  await page.getByLabel('Add effect').selectOption('saturator');
  const drive = page.getByRole('region', { name: 'Saturation' }).getByRole('slider', { name: 'Drive' });
  assert.ok(await drive.isEnabled());
  await page.getByRole('button', { name: 'Freeze bass' }).click();
  await page.getByText('bass is frozen').waitFor();
  assert.ok(await drive.isDisabled());
  await shot('frozen');

  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(3000);
  const transport = page.getByTestId('transport');
  assert.ok(Number(await transport.getAttribute('data-frame')) > 48000, 'it plays');
  assert.equal(await transport.getAttribute('data-stalls'), '0');
  // -1 would mean the audio thread is doing the whole tail. A busy machine may miss a piece.
  const late = Number(await transport.getAttribute('data-late'));
  console.log(`      late tail pieces: ${late}`);
  assert.ok(late >= 0 && late <= 1, 'the tail is on its own thread and keeps up');
  assert.ok(Number(await page.getByTestId('lufs').innerText()) > -35, 'it is heard');

  await page.getByRole('button', { name: 'Unfreeze' }).click();
  await page.getByRole('button', { name: 'Freeze bass' }).waitFor();
  assert.ok(await drive.isEnabled());
}
