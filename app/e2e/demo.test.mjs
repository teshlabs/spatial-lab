// Opens the demo song, where the music gives way to the voice, and works Give Way's face.
import assert from 'node:assert/strict';
import { saved, screen, transport } from './app.mjs';

export default async function ({ page, size, shot }) {
  const press = async (locator) => (size.mouse ? locator.click() : locator.tap());
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByTestId('timeline').waitFor({ timeout: 60000 });
  await shot('demo-session');
  await screen(page, 'Stage');
  await shot('demo-stage');
  await screen(page, 'Master');
  await press(page.getByRole('button', { name: 'Room and voice' }));
  await press(page.getByRole('button', { name: 'Open Give Way' }));
  const face = page.getByRole('region', { name: 'Give Way on Whole mix' });
  const give = async () => (await saved(page)).giveWay;
  assert.equal(await face.getByLabel('Gives way to').locator('option:checked').innerText(), 'Lead voice');
  await face.getByRole('img', { name: /^31 sounds give way, 0% of the way/ }).waitFor();

  await face.getByLabel('Preset', { exact: true }).selectOption('Radio jingle');
  assert.deepEqual((await give()).p.slice(0, 4), [-10, -4, 2000, 0]);
  await face.getByRole('slider', { name: 'Move aside' }).press('ArrowUp');
  assert.equal((await give()).p[3], 1);
  await face.getByLabel('Preset', { exact: true }).selectOption('Voice note over a song');

  await page.keyboard.press('Space');
  // The singer comes in with the verse, after four bars.
  await face.getByRole('img', { name: /sounds give way, (100|9\d)% of the way/ }).waitFor({ timeout: 20000 });
  await shot('giveway');
  assert.equal(await transport(page, 'stalls'), '0');

  await press(face.getByRole('button', { name: 'Give Way on' }));
  assert.equal((await give()).on, false);
  await face.getByRole('img', { name: /sounds give way, 0% of the way/ }).waitFor();
}
