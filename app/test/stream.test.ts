// WAV decoding, and copying blocks across piece boundaries and the loop seam.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHUNK, fillInputs, type Chunk, type Loop } from '../src/audio/chunks.ts';
import type { Engine } from '../src/audio/engine.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';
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
  const out = new Float32Array(CHUNK * 2);
  for (let i = 0; i < CHUNK && index * CHUNK + i < length; i++) {
    out[i] = index * CHUNK + i;
    out[CHUNK + i] = -(index * CHUNK + i);
  }
  return [out];
};
const chunks = [chunk(0), chunk(1), chunk(2)];
// Stands in for the engine: one stereo sound, read `ahead` samples early.
let ahead = 0;
const primed: number[] = [];
const times: number[] = [];
const engine = {
  inputs: [[new Float32Array(128), new Float32Array(128)]],
  lead: () => ahead,
  keyAhead: () => -1,
  setFeedTime: (_: number, time: number) => void times.push(time),
  runInserts: (_: number, count: number) => void primed.push(...engine.inputs[0]![0].subarray(0, count)),
} as unknown as Engine;
const fed = new Int32Array(2);
const whole = { from: 0, to: length, wrapped: false };
const fill = (position: number, loop: boolean | Loop, have = [0, 1, 2]) =>
  fillInputs(engine, [2], (i) => (have.includes(i) ? chunks[i]! : null), position, length, loop === true ? whole : loop || null, fed);

test('a block that straddles two pieces is continuous', () => {
  assert.ok(fill(CHUNK - 50, false));
  for (let i = 0; i < 128; i++) {
    assert.equal(engine.inputs[0]![0][i], CHUNK - 50 + i);
    assert.equal(engine.inputs[0]![1][i], -(CHUNK - 50 + i));
  }
});

// The stored values are their own positions, so what was read can be told from what came out.
const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 0.01 + want * 1e-6, `${got} is not ${want}`);

test('the end of the song wraps when looping and is silent when not', () => {
  assert.ok(fill(length - 100, true));
  const out = engine.inputs[0]![0];
  assert.equal(out[2], length - 98, 'as stored, away from the join');
  near(out[99]!, (length - 1) * (0.5 / 96));
  near(out[52]!, (length - 48) * (47.5 / 96));
  assert.ok(fill(length - 10, true));
  near(engine.inputs[0]![0][10 + 100]!, 100);
  near(engine.inputs[0]![0][10 + 48]!, 48 * (48.5 / 96));
  assert.ok(fill(length - 10, false));
  assert.deepEqual([...engine.inputs[0]![0].slice(8, 12)], [length - 2, length - 1, 0, 0]);
});

test('a loop inside the song jumps back from its end to its start, eased on both sides', () => {
  const loop = { from: 1000, to: CHUNK + 500, wrapped: false };
  assert.ok(fill(loop.to - 30, loop));
  const out = engine.inputs[0]![0];
  near(out[29]!, (loop.to - 1) * (0.5 / 96));
  near(out[30]!, loop.from * (0.5 / 96));
  near(out[127]!, (loop.from + 97));
  // The first time through, the start of the loop is just part of the song.
  assert.ok(fill(1000, loop));
  assert.equal(engine.inputs[0]![0][0], 1000);
  loop.wrapped = true;
  assert.ok(fill(1000, loop));
  near(engine.inputs[0]![0][0]!, 1000 * (0.5 / 96));
  // Past the loop the song plays on to its end.
  assert.ok(fill(CHUNK + 600, loop));
  assert.equal(engine.inputs[0]![0][0], CHUNK + 600);
  // A join needs the piece the loop starts in.
  assert.equal(fill(loop.to - 30, loop, [1, 2]), false);
});

test('nothing is copied until every needed piece has arrived', () => {
  assert.equal(fill(CHUNK - 50, false, [0]), false);
  assert.equal(fill(length - 10, true, [2]), false);
});

test('a sound read ahead is first primed with what that skips, once', () => {
  ahead = 200;
  fed.fill(0);
  primed.length = 0;
  times.length = 0;
  assert.ok(fill(CHUNK - 100, false));
  assert.equal(primed.length, 200);
  // Each piece fed is said to be at the song time it was taken from.
  assert.deepEqual(times, [CHUNK - 100, CHUNK + 28, CHUNK + 100]);
  assert.ok(primed.every((v, i) => v === CHUNK - 100 + i));
  assert.equal(engine.inputs[0]![0][0], CHUNK + 100);
  assert.ok(fill(CHUNK + 28, false));
  assert.equal(primed.length, 200);
  assert.equal(engine.inputs[0]![0][0], CHUNK + 228);
  // Reading ahead needs the pieces ahead.
  assert.equal(fill(CHUNK - 300, false, [0]), false);
  assert.ok(fill(length - 100, false));
  assert.equal(engine.inputs[0]![0][0], 0);
  // Round a loop, reading ahead carries on from its start.
  fed.fill(ahead);
  assert.ok(fill(CHUNK - 100, { from: 0, to: CHUNK, wrapped: false }));
  near(engine.inputs[0]![0][127]!, 227);
  ahead = 0;
});

test('what Give Way listens to is read ahead into its own buffers, after the blocks that skips', () => {
  const heard: number[] = [];
  const listening = {
    inputs: [[new Float32Array(128), new Float32Array(128)]],
    keys: [[new Float32Array(128), new Float32Array(128)]],
    lead: () => 0,
    keyAhead: () => 256,
    setFeedTime: () => {},
    pushKey: () => void heard.push(listening.keys[0]![0][0]!),
  };
  const marks = new Int32Array(2);
  const at = (position: number) =>
    fillInputs(listening as unknown as Engine, [2], (i) => chunks[i]!, position, length, null, marks);
  assert.ok(at(1000));
  assert.deepEqual(heard, [1000, 1128], 'the two blocks before the one listened to');
  assert.equal(listening.keys[0]![0][0], 1256);
  assert.equal(listening.inputs[0]![0][0], 1000, 'while the sound plays at the song time');
  assert.ok(at(1128));
  assert.deepEqual([heard.length, listening.keys[0]![0][0]], [2, 1384]);
});
