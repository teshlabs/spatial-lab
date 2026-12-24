// Freezing a sound: it says so, its inserts are fixed, it still plays, and unfreezing gives
// them back. After a reload the tail of the room runs on a thread of its own.
import assert from 'node:assert/strict';
import { addOlder, chain, done, pick, screen, transport } from './app.mjs';

export default async function ({ page, shot }) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await screen(page, 'Rack');
  await pick(page, /Bass/);
  await addOlder(page, 'saturator');
  const back = page.getByRole('button', { name: 'Back to the rack' });
  const open = async () => {
    await chain(page);
    await page.getByRole('button', { name: 'Open Saturation' }).click();
  };
  const drive = page.getByRole('slider', { name: 'Drive' });
  await open();
  assert.ok(await drive.isEnabled());
  await back.click();
  await chain(page);
  await page.getByRole('button', { name: 'Freeze Bass' }).click();
  await page.getByText('Bass is frozen').waitFor();
  await done(page);
  await open();
  assert.ok(await drive.isDisabled());
  await shot('frozen');
  await back.click();

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await screen(page, 'Master');
  await page.waitForTimeout(3000);
  assert.ok(Number(await transport(page, 'frame')) > 48000, 'it plays');
  assert.equal(await transport(page, 'stalls'), '0');
  // -1 would mean the audio thread is doing the whole tail. A busy machine may miss a piece.
  const late = Number(await transport(page, 'late'));
  console.log(`      late tail pieces: ${late}`);
  assert.ok(late >= 0 && late <= 1, 'the tail is on its own thread and keeps up');
  assert.ok(Number(await page.getByTestId('lufs').innerText()) > -35, 'it is heard');

  await screen(page, 'Rack');
  await chain(page);
  await page.getByRole('button', { name: 'Unfreeze' }).click();
  await page.getByRole('button', { name: 'Freeze Bass' }).waitFor();
  await done(page);
  await open();
  assert.ok(await drive.isEnabled());
}
