// Forty-two sounds with long names that start alike: nothing is cut short by its box, and each
// can still be told from the next by the end of its name.
import assert from 'node:assert/strict';
import { newSong, screen } from './app.mjs';
import { measure } from './rules.mjs';
import { file, tone, wav } from './wav.mjs';

export const sizes = [{ width: 915, height: 412 }, { width: 780, height: 340 }];

export default async function ({ page, shot }) {
  const files = Array.from({ length: 42 }, (_, i) =>
    file(`Lead vocal double harmony take ${i + 1}.wav`, wav({ frames: 4800, sample: tone(200 + i) })));
  await newSong(page, files);
  const broken = [];
  for (const name of ['Session', 'Stage', 'Console', 'Rack', 'Listen']) {
    await screen(page, name);
    await page.waitForTimeout(500);
    await shot(`long-${name.toLowerCase()}`);
    broken.push(...(await measure(page)).map((line) => `${name}: ${line}`));
  }
  assert.deepEqual([...new Set(broken)], []);
}
