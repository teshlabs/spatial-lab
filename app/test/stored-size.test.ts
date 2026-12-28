import assert from 'node:assert/strict';
import { test } from 'node:test';
import { megabytes, storedBytes } from '../src/import/space.ts';
import { wav } from '../e2e/wav.mjs';

test('the room a WAV will take is worked out from its header', async () => {
  const file = new File([new Uint8Array(wav({ frames: 48000, channels: 2, sample: () => 0.1 }))], 'a.wav');
  const { size } = file;
  const own = await storedBytes(file, false);
  assert.equal(own, 48000 * 2 * 4);
  // The app keeps the file's own bits, so it needs what the file holds, less the header.
  assert.ok((await storedBytes(file, true)) <= size);
  assert.equal(await storedBytes(new File([new Uint8Array(1000)], 'b.mp3'), true), 8000);
  assert.equal(megabytes(2_500_000_000), '2.5 GB');
  assert.equal(megabytes(12_300_000), '12 MB');
});
