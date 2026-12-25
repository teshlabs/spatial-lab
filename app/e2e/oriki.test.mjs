// Oriki on a sung phrase: the roll draws it, a note can be switched off, the key is the song's,
// and it plays.
import assert from 'node:assert/strict';
import { newSong, pick, saved, screen, transport } from './app.mjs';
import { file, wav } from './wav.mjs';

/** Seven notes with vibrato, each a little off, with a breath between. */
function phrase() {
  const notes = [62.3, 64.4, 66.6, 67.2, 64.7, 62.6, 59.4];
  let phase = 0;
  return (i) => {
    const t = i / 48000;
    const n = Math.floor(t / 1.1);
    const within = t - 1.1 * n;
    if (n >= notes.length || within > 0.9) return 0;
    const note = notes[n] + 0.3 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, within * 2);
    phase += (2 * Math.PI * 440 * 2 ** ((note - 69) / 12)) / 48000;
    const fade = Math.min(1, within * 40, (0.9 - within) * 40);
    return 0.15 * fade * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
  };
}

export default async function ({ page, shot }) {
  await newSong(page, [file('vocal.wav', wav({ frames: 48000 * 8, sample: phrase() }))]);
  await screen(page, 'Rack');
  await pick(page, /Vocal/);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('button', { name: 'Add Pitch correction', exact: true }).click();
  const oriki = async () => (await saved(page)).sounds[0].effects.find((e) => e.type === 'oriki').p;
  const line = page.locator('.roll path.line');
  const drawn = () => page.waitForFunction(() => (document.querySelector('.roll path.line')?.getAttribute('d') ?? '').length > 500);
  await drawn();
  const redrawn = (was) =>
    page.waitForFunction((was) => document.querySelector('.roll path.line')?.getAttribute('d') !== was, was);

  // With no key every note is a row; in D major only the key's are.
  await page.getByRole('combobox', { name: 'Key of the song' }).selectOption('D major');
  await page.getByRole('button', { name: 'F#, on' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^F, / }).count(), 0);
  assert.equal((await saved(page)).key, 'D major');
  await drawn();

  // A note switched off is one the line no longer goes to.
  const before = await line.getAttribute('d');
  await page.getByRole('button', { name: 'E, on' }).click();
  await page.getByRole('button', { name: 'E, off' }).waitFor();
  assert.equal((await oriki())[6 + 4], 1);
  await redrawn(before);
  const without = await line.getAttribute('d');
  await page.getByRole('button', { name: 'E, off' }).click();
  await redrawn(without);

  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Straight to the note');
  assert.deepEqual((await oriki()).slice(0, 3), [0, 0, 0]);
  // Straight to the note draws level lines; the singer's own movement comes back with the other.
  await redrawn(before);
  const level = await line.getAttribute('d');
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('Honest singer');
  await redrawn(level);

  // A face covers the transport, so playing starts from the rack.
  const back = page.getByRole('button', { name: 'Back to the rack' });
  const face = page.getByRole('button', { name: 'Open Pitch correction', exact: true });
  await back.click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await face.click();
  await page.locator('.roll circle.now').waitFor();
  await shot('oriki');
  await back.click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  assert.equal(await transport(page, 'stalls'), '0');
}
