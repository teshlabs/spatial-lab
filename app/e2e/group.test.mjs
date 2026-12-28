// Several sounds taken together and moved as one, and a mirrored pair.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, ['vox', 'keys'].map((n, i) => file(`${n}.wav`, wav({ frames: 48000, sample: tone(220 * (i + 1), 0.2) }))));
  await screen(page, 'Stage');
  await page.getByRole('button', { name: 'Sounds', exact: true }).click();
  await page.getByRole('button', { name: 'Several' }).click();
  await page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: /vox/i }).or(page.getByRole('list', { name: 'Objects' }).getByRole('button', { name: /keys/i })).last().click();
  const panel = page.getByRole('region', { name: 'Selected sounds' });
  await panel.getByRole('heading', { name: '2 sounds' }).waitFor();
  await panel.getByRole('button', { name: 'Mute' }).click();
  assert.equal(await panel.getByRole('button', { name: 'Mute' }).getAttribute('aria-pressed'), 'true');
  await panel.getByRole('slider', { name: 'Level of the group' }).fill('-6');
  assert.equal(await page.getByRole('button', { name: 'Undo' }).isDisabled(), false, 'undo');
  await shot('group');
  await panel.getByRole('button', { name: 'Done' }).click();
  await panel.waitFor({ state: 'detached' });
}
