// A MIDI knob learnt and then moving a sound, with the bytes handed in as the Android app hands them.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await page.addInitScript(() => (navigator.requestMIDIAccess = async () => ({ inputs: new Map() })));
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(440, 0.2) }))]);
  await screen(page, 'Session');
  const send = (...bytes) => page.evaluate((b) => dispatchEvent(new CustomEvent('midi', { detail: btoa(String.fromCharCode(...b)) })), bytes);
  await page.getByRole('button', { name: /Settings/ }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('checkbox', { name: 'MIDI' }).check();
  await settings.getByLabel('What to control').selectOption({ label: 'Vox: Level' });
  await settings.getByRole('button', { name: 'Learn' }).click();
  await send(0xb0, 7, 100);
  await settings.getByText('cc 1:7 moves Vox: Level').waitFor();
  await shot('controllers');
  await send(0xb0, 7, 0);
  await settings.getByRole('button', { name: 'Done' }).click();
  assert.equal((await saved(page)).sounds[0].gainDb, -60);
}
