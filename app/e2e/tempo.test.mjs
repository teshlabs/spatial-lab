// A change of tempo and time signature part way through: bars are counted through it.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 12, sample: tone(220, 0.2) }))]);
  await screen(page, 'Session');
  await page.getByRole('button', { name: 'Tempo and key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tempo and key' });
  await dialog.getByRole('textbox', { name: 'Beats a minute', exact: true }).fill('120');
  await dialog.getByRole('textbox', { name: 'Beats a minute', exact: true }).press('Enter');
  await dialog.getByRole('button', { name: 'Change tempo or time at bar 2' }).click();
  await dialog.getByRole('textbox', { name: 'Beats a minute from bar 2' }).fill('90');
  await dialog.getByRole('textbox', { name: 'Beats a minute from bar 2' }).press('Enter');
  await dialog.getByRole('combobox', { name: 'Beats in a bar from bar 2' }).selectOption('3');
  await shot('tempo');
  await dialog.getByRole('button', { name: 'Done' }).click();
  // Bar 1 is 2 s at 120; from there, bars of three beats at 90 are 2 s each.
  await page.getByRole('slider', { name: 'Position' }).fill(String(48000 * 5));
  const clock = page.getByRole('button', { name: 'Tempo and key' });
  await clock.getByText('bar 3').waitFor();
  assert.match(await clock.innerText(), /90 BPM/);
  await shot('tempo-session');
}
