// WAV decoding, and copying blocks across piece boundaries and the loop seam.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHUNK, deinterleave, fillInputs, type Chunk } from '../src/audio/chunks.ts';
import type { Engine } from '../src/audio/engine.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';
// @ts-expect-error plain JavaScript helper shared with the browser tests
import { wav } from '../e2e/wav.mjs';

for (const [bits, float] of [[8, false], [16, false], [24, false], [32, false], [32, true]] as const) {
  test(`reads ${bits}-bit ${float ? 'float' : 'integer'} WAV`, async () => {
    const values = [0, 0.5, -0.5, 0.25];
    let bytes: Buffer = wav({ bits: bits === 8 ? 16 : bits, float, channels: 2, frames: 2, sample: (i: number, c: number) => values[i * 2 + c]! });
    if (bits === 8) {
      bytes = Buffer.concat([bytes.subarray(0, 44), Buffer.from(values.map((v) => 128 + v * 128))]);
      bytes.writeUInt16LE(2, 32);
      bytes.writeUInt16LE(8, 34);
      bytes.writeUInt32LE(4, 40);
    }
    const blob = new Blob([new Uint8Array(bytes)]);
    const info = await readWavHeader(blob);
    assert.equal(info.frames, 2);
    assert.equal(info.channels, 2);
    const data = await blob.slice(info.dataStart).arrayBuffer();
    const out = new Float32Array(2);
    decodeChannel(info, data, 1, out);
    assert.ok(Math.abs(out[0]! - 0.5) < 0.01 && Math.abs(out[1]! - 0.25) < 0.01, `${out}`);
  });
}

test('a file that is not WAV is refused', async () => {
  await assert.rejects(readWavHeader(new Blob(['ID3 not a wave file at all'])), /not a WAV/);
});

// A song of 2.5 pieces whose every sample is its own position.
const length = CHUNK * 2 + 48000;
const chunk = (index: number): Chunk => {
  const interleaved = new Float32Array(Math.max(0, Math.min(CHUNK, length - index * CHUNK)) * 2);
  for (let i = 0; i < interleaved.length / 2; i++) {
    interleaved[i * 2] = index * CHUNK + i;
    interleaved[i * 2 + 1] = -(index * CHUNK + i);
  }
  const out = new Float32Array(CHUNK * 2);
  deinterleave(interleaved, 2, out);
  return [out];
};
const chunks = [chunk(0), chunk(1), chunk(2)];
// Stands in for the engine: one stereo sound, read `ahead` samples early.
let ahead = 0;
const primed: number[] = [];
const engine = {
  inputs: [[new Float32Array(128), new Float32Array(128)]],
  lead: () => ahead,
  runInserts: (_: number, count: number) => void primed.push(...engine.inputs[0]![0].subarray(0, count)),
} as unknown as Engine;
const fed = new Int32Array(1);
const fill = (position: number, loop: boolean, have = [0, 1, 2]) =>
  fillInputs(engine, [2], (i) => (have.includes(i) ? chunks[i]! : null), position, length, loop, fed);

test('a block that straddles two pieces is continuous', () => {
  assert.ok(fill(CHUNK - 50, false));
  for (let i = 0; i < 128; i++) {
    assert.equal(engine.inputs[0]![0][i], CHUNK - 50 + i);
    assert.equal(engine.inputs[0]![1][i], -(CHUNK - 50 + i));
  }
});

test('the end of the song wraps when looping and is silent when not', () => {
  assert.ok(fill(length - 10, true));
  assert.deepEqual([...engine.inputs[0]![0].slice(8, 13)], [length - 2, length - 1, 0, 1, 2]);
  assert.ok(fill(length - 10, false));
  assert.deepEqual([...engine.inputs[0]![0].slice(8, 12)], [length - 2, length - 1, 0, 0]);
});

test('nothing is copied until every needed piece has arrived', () => {
  assert.equal(fill(CHUNK - 50, false, [0]), false);
  assert.equal(fill(length - 10, true, [2]), false);
});

test('a sound read ahead is first primed with what that skips, once', () => {
  ahead = 200;
  fed.fill(0);
  primed.length = 0;
  assert.ok(fill(CHUNK - 100, false));
  assert.equal(primed.length, 200);
  assert.ok(primed.every((v, i) => v === CHUNK - 100 + i));
  assert.equal(engine.inputs[0]![0][0], CHUNK + 100);
  assert.ok(fill(CHUNK + 28, false));
  assert.equal(primed.length, 200);
  assert.equal(engine.inputs[0]![0][0], CHUNK + 228);
  // Reading ahead needs the pieces ahead.
  assert.equal(fill(CHUNK - 300, false, [0]), false);
  assert.ok(fill(length - 100, false));
  assert.equal(engine.inputs[0]![0][0], 0);
  ahead = 0;
});
