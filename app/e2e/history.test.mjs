// Undo, redo and the list of steps, which holding Undo opens.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(220, 0.2) })), file('keys.wav', wav({ frames: 48000, sample: tone(330, 0.2) }))]);
  await screen(page, 'Session');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  assert.ok(await redo.isDisabled());
  const muted = async (button) => (await button.getAttribute('aria-pressed')) === 'true';
  const mute = page.getByRole('button', { name: /^Mute/ }).first();
  await mute.click();
  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: /^Mute/ }).nth(1).click();
  await shot('history-bar');
  await undo.click();
  assert.equal(await muted(page.getByRole('button', { name: /^Mute/ }).nth(1)), false);
  await redo.click();
  assert.equal(await muted(page.getByRole('button', { name: /^Mute/ }).nth(1)), true);

  await undo.click({ delay: 700 });
  const list = page.getByRole('dialog', { name: 'History' });
  await list.waitFor();
  const rows = list.getByRole('listitem');
  assert.deepEqual(await rows.allInnerTexts(), ['Mute on Vox', 'Mute on Keys', 'The earliest kept']);
  await shot('history');
  await rows.last().getByRole('button').click();
  assert.equal(await muted(mute), false);
  await rows.first().getByRole('button').click();
  await list.getByRole('button', { name: 'Done' }).click();
  assert.equal(await muted(page.getByRole('button', { name: /^Mute/ }).nth(1)), true);
}
