import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readWavHeader } from '../src/audio/wav.ts';
import { waveParts } from '../src/export/wave.ts';

/** A file of this size that holds only its two ends, so that 6 GB need not be made. */
function ends(head: Uint8Array<ArrayBuffer>, size: number): Blob {
  return {
    size,
    slice: (from: number, to: number) => {
      const out = new Uint8Array(Math.max(0, Math.min(to, size) - from));
      out.set(head.subarray(from, from + out.length));
      return new Blob([out]);
    },
  } as unknown as Blob;
}

test('a WAV past 4 GB is written as RF64 and reads back', async () => {
  const wave = { channels: 12, frames: 48000 * 3600 };
  const { head, tail } = waveParts(wave);
  assert.equal(String.fromCharCode(...head.subarray(0, 4)), 'RF64');
  const bytes = wave.frames * 36;
  const info = await readWavHeader(ends(head, head.length + bytes + tail.length));
  assert.deepEqual([info.channels, info.bits, info.frames, info.dataStart], [12, 24, wave.frames, head.length]);
  assert.equal(Number(new DataView(head.buffer).getBigUint64(20, true)), head.length - 8 + bytes + tail.length);
});

test('with ADM in it, the long form is BW64; a short file stays RIFF', () => {
  const adm = waveParts({ channels: 10, frames: 48000 * 3600, axml: '<a/>', chna: new Uint8Array(4) });
  assert.equal(String.fromCharCode(...adm.head.subarray(0, 4)), 'BW64');
  assert.equal(String.fromCharCode(...waveParts({ channels: 2, frames: 48000 }).head.subarray(0, 4)), 'RIFF');
});
