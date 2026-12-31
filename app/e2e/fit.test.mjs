// The same rules as design.test.mjs, on the sheets and screens behind the main ones.
import assert from 'node:assert/strict';
import { screen, menu } from './app.mjs';
import { measure } from './rules.mjs';

export { sizes } from './design.test.mjs';

export default async function ({ page, shot }) {
  const broken = [];
  const check = async (name) => {
    await page.waitForTimeout(400);
    await shot(`fit-${name}`);
    broken.push(...(await measure(page)).map((line) => `${name}: ${line}`));
  };
  const shut = async () => {
    // The limiter takes the whole screen and has its own way back.
    const back = page.getByRole('button', { name: 'Close Limiter' });
    if (await back.count()) await back.first().click();
    for (let i = 0; i < 3 && (await page.locator('dialog[open]').count()); i++) await page.keyboard.press('Escape');
  };
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByTestId('timeline').waitFor();
  await screen(page, 'Listen');
  await check('listen');
  for (const [from, label] of [
    ['Listen', 'Loudspeakers'],
    ['Listen', 'Head tracking'],
    ['Console', 'Templates'],
    ['Console', 'Bed'],
    ['Console', 'Record a sound'],
    ['Console', 'Limiter'],
    ['Session', 'Tempo and key'],
  ]) {
    await screen(page, from);
    const button = page.getByRole('button', { name: label, exact: true }).first();
    if (!(await button.count())) continue;
    await button.click();
    await check(label.toLowerCase().replaceAll(' ', '-'));
    await shut();
  }
  // No name in the rack runs out of its tile or into the drawing above it.
  await screen(page, 'Rack');
  const clashes = await page.locator('button.tile').evaluateAll((tiles) =>
    tiles.flatMap((tile) => {
      const title = tile.querySelector('.title');
      const art = tile.querySelector('svg');
      const out = title.getBoundingClientRect().right > tile.getBoundingClientRect().right + 0.5;
      const under = art && art.getBoundingClientRect().bottom > title.getBoundingClientRect().top + 2;
      return out || under ? [`${title.textContent} ${out ? 'runs out of its tile' : 'is under its drawing'}`] : [];
    }),
  );
  broken.push(...clashes);
  await screen(page, 'Stage');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.getByRole('button', { name: 'Choose the room' }).click();
  const sheet = page.getByRole('dialog', { name: 'Rooms' });
  await check('rooms');
  await sheet.getByRole('button', { name: 'Car', exact: true }).click();
  assert.equal(await sheet.getByRole('button', { name: 'Car', exact: true }).getAttribute('aria-pressed'), 'true');
  // The room is heard without leaving the sheet.
  await sheet.getByRole('button', { name: 'Listen', exact: true }).click();
  await sheet.getByRole('button', { name: 'Stop', exact: true }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Choose the room' }).filter({ hasText: 'Car' }).waitFor();
  for (const name of ['Notes', 'Learn', 'Settings', 'Songs']) {
    await menu(page, name);
    await check(`menu-${name.toLowerCase()}`);
    await shut();
  }
  assert.deepEqual([...new Set(broken)], []);
}
