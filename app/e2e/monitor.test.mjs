// Listen: the mix heard as another setup, a speaker cut and soloed with its meter still reading,
// loudness while playing, and a sound behind the head named as quieter in stereo.
import assert from 'node:assert/strict';
import { newSong, saved, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000 * 20, sample: tone(440, 0.2) }))]);
  await screen(page, 'Listen');
  await page.getByRole('button', { name: '7.1.4', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const meter = (name) => page.getByRole('meter', { name: `Level of ${name}`, exact: true });
  const reads = async (name, over) => {
    await page.waitForFunction(
      ([label, floor]) => +document.querySelector(`[aria-label="${label}"]`).getAttribute('aria-valuenow') > floor,
      [`Level of ${name}`, over],
    );
  };
  // A sound ahead is the centre speaker's.
  await reads('C', -40);
  const value = async (name) => +(await meter(name).getAttribute('aria-valuenow'));
  assert.ok((await value('Rtr')) < (await value('C')) - 10, 'and hardly the rear height');
  await page.getByRole('button', { name: 'Mute C', exact: true }).click();
  await reads('C', -40);
  await page.getByRole('button', { name: 'All on' }).click();
  await page.getByRole('button', { name: 'Heights only' }).click();
  assert.equal(await page.getByRole('button', { name: 'Solo Ltf' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Heights only' }).click();
  await page.waitForFunction(() => /-?\d/.test(document.querySelector('[data-testid=integrated]').textContent));
  await page.getByText('Nothing loses more than 2 dB').waitFor();
  await shot('listen');
  // Listening changes nothing in the song.
  assert.equal((await saved(page)).layout, 'free');
}
