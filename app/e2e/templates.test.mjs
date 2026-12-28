// A setup kept as a template and put back, the lists narrowed by a search, and a timed glide
// between two snapshots.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, ['vox', 'keys'].map((n, i) => file(`${n}.wav`, wav({ frames: 48000, sample: tone(220 * (i + 1), 0.2) }))));
  await screen(page, 'Console');
  const strips = page.getByTestId('sound');
  const muted = () => strips.first().getByRole('button', { name: /^Mute/ }).getAttribute('aria-pressed');

  await page.getByRole('button', { name: 'Templates' }).click();
  const dialog = page.getByRole('dialog', { name: 'Templates' });
  await dialog.getByRole('button', { name: 'Keep this setup' }).click();
  await dialog.getByText(/^Kept as/).waitFor();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await strips.first().getByRole('button', { name: /^Mute/ }).click();
  assert.equal(await muted(), 'true');
  await page.getByRole('button', { name: 'Templates' }).click();
  await dialog.getByRole('button', { name: 'Use' }).click();
  await dialog.getByText(/put on 2 of 2 sounds/).waitFor();
  await shot('templates');
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal(await muted(), 'false');

  await page.getByRole('searchbox', { name: 'Find sounds' }).fill('keys');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=sound]').length === 1);
  await shot('find');
  await page.getByRole('searchbox', { name: 'Find sounds' }).fill('');

  // Kept in A as it is, changed, then glided back to.
  await screen(page, 'Stage');
  await screen(page, 'Console');
  await page.getByRole('button', { name: /^Master/ }).click();
  await page.getByRole('button', { name: 'Snapshot A, empty' }).click();
  await page.getByRole('combobox', { name: 'Glide time' }).selectOption('1');
  await screen(page, 'Console');
  const level = strips.first().getByRole('slider', { name: /^Level of/ });
  await level.fill('400');
  const changed = await level.getAttribute('aria-valuetext');
  assert.notEqual(changed, '0.0 dB');
  await page.getByRole('button', { name: /^Master/ }).click();
  await shot('glide');
  await page.getByRole('button', { name: 'Snapshot A', exact: true }).click();
  await page.locator('[aria-label="Snapshot A"][aria-pressed=true]').waitFor({ timeout: 4000 });
  await screen(page, 'Console');
  assert.equal(await level.getAttribute('aria-valuetext'), '0.0 dB');
}
