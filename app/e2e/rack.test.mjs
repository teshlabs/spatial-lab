// The rack: its tiles, what each does to a sound, a group and a space return, and what it
// says when it cannot.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen, tile } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(440, 0.2) }))]);
  await screen(page, 'Rack');
  await pick(page, /Vox/);
  // The three made for recording voices wait behind More.
  assert.equal(await page.locator('.tile:not(.more)').count(), 15);
  await page.getByRole('button', { name: /^More/ }).click();
  assert.equal(await page.locator('.tile:not(.more)').count(), 18);
  // A kind shows only its own, and a search finds an effect wherever it is kept.
  await page.getByRole('button', { name: 'Repair', exact: true }).click();
  assert.equal(await page.locator('.tile').count(), 2);
  await page.getByLabel('Search effects').fill('stutter');
  assert.equal(await page.locator('.tile').count(), 1);
  await page.getByRole('button', { name: 'All', exact: true }).click();

  const chosen = page.getByRole('button', { name: 'Effects on Vox' });
  const back = page.getByRole('button', { name: 'Back to the rack' });
  const refused = page.getByRole('status');

  // A tap adds and opens; the tile is lit after, and opens without adding another.
  for (const name of ['Parametric EQ', 'Optical compressor']) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await back.click();
    await tile(page, name);
    await back.click();
  }
  assert.deepEqual((await saved(page)).sounds[0].effects.map((e) => e.type), ['contour', 'lagoon']);
  assert.equal(await chosen.innerText(), 'Parametric EQ, Optical compressor');
  assert.equal(await page.locator('.tile.here').count(), 2);
  await shot('rack-tiles');

  // Six in line at most.
  for (const name of ['FET compressor', 'Tube EQ', 'Multiband saturator', 'Tape']) {
    await tile(page, name);
    await back.click();
  }
  await tile(page, 'Transient shaper');
  await refused.filter({ hasText: '6 plugins' }).waitFor();
  await tile(page, 'Bus compressor');
  await refused.filter({ hasText: 'Choose a group' }).waitFor();

  // A group, made on the console.
  await screen(page, 'Console');
  await page.getByTestId('sound').locator('.plate').click();
  const sheet = page.getByRole('dialog', { name: /^Sound/ });
  await sheet.getByLabel('Group of Vox').selectOption('new');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await screen(page, 'Rack');
  const menu = page.getByRole('combobox', { name: 'Add to' });
  const group = (await saved(page)).groups[0];
  await menu.selectOption(`g:${group.id}`);
  await tile(page, 'Parametric EQ');
  await refused.filter({ hasText: 'stay apart' }).waitFor();
  await tile(page, 'Bus compressor');
  await back.click();
  await menu.selectOption(`g:${group.id}`);
  await page.getByRole('button', { name: 'Open Bus compressor' }).waitFor();
  assert.ok((await saved(page)).groups[0].glue);

  // A space return takes Harmattan.
  await menu.selectOption('r:1');
  await tile(page, 'FET compressor');
  await refused.filter({ hasText: 'takes Directional reverb' }).waitFor();
  await tile(page, 'Directional reverb');
  await back.click();
  assert.ok((await saved(page)).returns.some((r) => r.id === 'space2' && r.space));

  // Last Bus Stop is the master's.
  await tile(page, 'Limiter');
  await page.getByRole('slider', { name: 'Ceiling' }).waitFor();
}
