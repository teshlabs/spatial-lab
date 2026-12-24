// The patch bay: a target brought up, a cable tapped on and another pulled, their sizes set, a
// plugin knob wired from its face, a follower chosen, and it plays with them all.
import assert from 'node:assert/strict';
import { newSong, saved, screen, tile, transport } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 8, sample: tone(220, 0.2) }))]);
  await screen(page, 'Rack');
  const patch = async () => (await saved(page)).patch;
  await page.getByRole('button', { name: 'Patch bay' }).click();
  const add = async (control) => {
    await page.getByRole('button', { name: 'Add target' }).click();
    await page.getByRole('dialog', { name: 'Add a target' }).getByRole('button', { name: control, exact: true }).click();
  };

  // Tap a source and then a target.
  await add('Angle');
  await page.getByRole('button', { name: 'Cable from Slow wave' }).click();
  await page.getByRole('button', { name: 'Plug into Vox angle' }).click();
  assert.deepEqual((await patch()).cables.map((c) => [c.from, c.control, c.amount]), [['slow', 'azimuth', 0.5]]);

  // Pull a cable from one jack to another.
  await add('Level');
  const from = await page.getByRole('button', { name: 'Cable from Steps' }).boundingBox();
  const onto = await page.getByRole('button', { name: 'Plug into Vox level' }).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(onto.x + onto.width / 2, onto.y + onto.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.equal((await patch()).cables.length, 2);

  await page.getByRole('slider', { name: 'Slow wave to Vox angle' }).press('ArrowUp');
  assert.equal((await patch()).cables[0].amount, 0.51);

  // A wave's rate and shape, and a follower's sound.
  await page.getByRole('button', { name: 'Set Slow wave' }).click();
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('saw');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Set Follower' }).click();
  await page.getByRole('combobox', { name: 'Listens to' }).selectOption({ label: 'Vox' });
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  assert.equal((await patch()).slow.shape, 'saw');
  await page.getByRole('button', { name: 'Cable from Vox' }).click();
  await page.getByRole('button', { name: 'Plug into Vox level' }).click();
  assert.equal((await patch()).cables.length, 3);

  // A macro is a knob of one's own.
  await page.getByRole('button', { name: 'Macros' }).click();
  await page.getByRole('button', { name: 'Set Macro 1' }).click();
  await page.getByRole('slider', { name: 'Macro 1' }).press('End');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  assert.equal((await patch()).macros[0], 1);
  await page.getByRole('button', { name: 'Macros' }).click();
  await page.getByRole('button', { name: 'Rack', exact: true }).last().click();

  // From a plugin's face, and its knob then shows a ring.
  await tile(page, 'FET compressor');
  await page.getByRole('button', { name: 'Wire' }).click();
  await add('FET compressor drive');
  await page.getByRole('button', { name: 'Cable from Drift' }).click();
  await page.getByRole('button', { name: 'Plug into FET compressor drive' }).click();
  await shot('patch');
  assert.equal((await patch()).cables.at(-1).control, 'fx.danfo.0');
  await page.getByRole('button', { name: 'Unplug Steps from Vox level' }).click();
  assert.equal((await patch()).cables.length, 3);

  await page.getByRole('button', { name: 'Rack', exact: true }).last().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(2000);
  assert.ok(Number(await transport(page, 'frame')) > 48000);
  assert.equal(await transport(page, 'stalls'), '0');
  await tile(page, 'FET compressor');
  await page.locator('.ring').first().waitFor();
  await page.getByRole('button', { name: 'Back to the rack' }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await page.getByRole('button', { name: 'Patch bay' }).click();
  await page.getByRole('button', { name: 'Clear' }).click();
  assert.equal((await patch()).cables.length, 0);
}
