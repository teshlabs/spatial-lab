// Head tracking from the Listen screen: in a browser it says where it works.
import { newSong, screen } from './app.mjs';
import { file, tone, wav } from './wav.mjs';

export const sizes = [{ width: 915, height: 412 }];

export default async function ({ page, shot }) {
  await newSong(page, [file('vox.wav', wav({ frames: 48000, sample: tone(440, 0.2) }))]);
  await screen(page, 'Listen');
  await page.getByRole('button', { name: 'Head tracking' }).click();
  await page.getByText('Head tracking needs the Android app.').waitFor();
  await shot('tracking');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Loudspeakers' }).click();
  await page.getByText('needs the Android app and a multichannel').waitFor();
  await page.getByRole('button', { name: 'Done' }).click();
}
