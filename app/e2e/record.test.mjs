// A recording from the browser's stand-in microphone becomes a sound where the song was.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await page.context().grantPermissions(['microphone']);
  // A tone for an input, whatever the machine has.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const source = context.createOscillator();
      const out = context.createMediaStreamDestination();
      source.connect(out);
      source.start();
      await context.resume();
      return out.stream;
    };
  });
  await page.reload();
  await newSong(page, [file('vox.wav', wav({ frames: 2 * 48000, sample: tone(440, 0.2) }))]);
  await screen(page, 'Console');
  await page.getByRole('button', { name: 'Record a sound' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a sound' });
  await dialog.getByRole('button', { name: 'Record', exact: true }).click();
  // Two whole seconds, well past what the input's delay takes off the start.
  await dialog.getByText(/^Recording, [2-9]/).waitFor();
  await shot('record');
  await dialog.getByRole('button', { name: 'Stop and keep' }).click();
  await dialog.waitFor({ state: 'detached' });
  const { sounds } = await saved(page);
  assert.equal(sounds.length, 2);
  assert.match(sounds[1].name, /^Recording/);
  assert.ok(sounds[1].clips[0].length > 40000, `${sounds[1].clips[0].length} samples`);
}
