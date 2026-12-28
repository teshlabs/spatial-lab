// The design rules held on every main screen, at both phone sizes and a tablet's: no text under 14 px, no control
// under 40 real px, nothing faint and nothing cut short.
import assert from 'node:assert/strict';
import { screen, menu } from './app.mjs';
import { measure } from './rules.mjs';

export const sizes = [
  { width: 915, height: 412 },
  { width: 780, height: 340 },
  { width: 1280, height: 800 },
];

export default async function ({ page, shot }) {
  const broken = [];
  const check = async (name) => {
    await page.waitForTimeout(400);
    await shot(`design-${name}`);
    broken.push(...(await measure(page)).map((line) => `${name}: ${line}`));
  };
  await check('home');
  await page.getByRole('button', { name: 'Play the demo' }).click();
  await page.getByTestId('timeline').waitFor();
  await check('session');
  for (const name of ['Stage', 'Console', 'Rack', 'Master']) {
    await screen(page, name);
    await check(name.toLowerCase());
  }
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await check('render');
  await page.getByRole('button', { name: 'Done' }).click();
  await menu(page, 'Settings');
  await check('settings');
  assert.deepEqual([...new Set(broken)], []);
}
