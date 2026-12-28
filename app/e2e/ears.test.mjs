// Ears: a head is chosen, the check runs through all its turns, the correction takes a file, and
// every place can be heard while the song plays.
import assert from 'node:assert/strict';
import { newSong, screen, transport } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

const EQ = `Preamp: -6.1 dB
Filter 1: ON LSC Fc 105 Hz Gain 6.4 dB Q 0.70
Filter 2: ON PK Fc 8800 Hz Gain 5.1 dB Q 1.42
`;

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 8, sample: tone(220, 0.2) }))]);
  await screen(page, 'Listen');
  await page.getByRole('button', { name: 'Your ears' }).click();
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('ears')));

  await page.getByRole('button', { name: 'Head B' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ears'))?.head === 'H5');

  await page.getByRole('button', { name: 'Start check' }).click();
  const places = ['front', 'front left', 'left', 'back left', 'behind', 'back right', 'right', 'front right'];
  for (let turn = 0; turn < 32; turn++) {
    await page.getByText(`Sound ${turn + 1} of 32`).waitFor();
    await page.getByRole('group', { name: 'Where it was' }).getByRole('button', { name: places[turn % 8], exact: true }).click();
  }
  assert.equal((await kept()).answers.length, 32);
  await page.getByText(/Head [ABCD] suits you best/).waitFor();
  await shot('ears');

  await page.getByRole('button', { name: 'Headphone correction' }).click();
  const dialog = page.getByRole('dialog', { name: 'Headphone correction' });
  await dialog.getByLabel('Bass').fill('3');
  await dialog.getByLabel('Parametric EQ file').setInputFiles(file('hd.txt', Buffer.from(EQ)));
  await dialog.getByText('hd.txt: 2 filters').waitFor();
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal((await kept()).correction.bass, 3);

  // The song plays through every place without a stall, and on into another screen.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  for (const place of ['Car', 'Phone speaker', 'Bluetooth box', 'Club', 'Church hall', 'Living room', 'Small radio', 'Earbuds']) {
    const tile = page.getByRole('region', { name: 'Hear it in' }).getByRole('button', { name: place });
    await tile.click();
    assert.equal(await tile.getAttribute('aria-pressed'), 'true');
    await page.waitForTimeout(250);
  }
  await shot('ears-places');
  await screen(page, 'Session');
  assert.ok(Number(await transport(page, 'frame')) > 48000);
  assert.equal(await transport(page, 'stalls'), '0');
}
