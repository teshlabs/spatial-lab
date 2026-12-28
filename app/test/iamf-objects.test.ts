import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { IamfObjects, type Place } from '../src/export/iamf.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';

/** AOMedia's reference decoder, where it has been built (docs/decisions.md says how). */
const DECODER = process.env.IAMFDEC;
const FRAMES = 48000;

const measured = { lufs: -20, peak: -10, truePeak: -10 };

function made(boxed: boolean[], place: (k: number, frame: number) => Place): Uint8Array {
  const parts: [number, Uint8Array][] = [];
  const out = new IamfObjects('Test', boxed, { stereo: measured, full: measured }, place, (bytes, at) => parts.push([at, bytes.slice()]));
  const silent = new Float32Array(FRAMES);
  // Each object's tone at its own pitch, so that it can be told apart after.
  const amp = boxed.length > 4 ? 0.05 : 0.25;
  const tones = boxed.map((_, k) => Float32Array.from({ length: FRAMES }, (_, i) => amp * Math.sin((2 * Math.PI * 500 * (k + 1) * i) / 48000)));
  out.push(Array.from({ length: 10 }, () => silent), tones, FRAMES, () => 1);
  out.finish();
  const size = parts.reduce((m, [at, b]) => Math.max(m, at + b.length), 0);
  const file = new Uint8Array(size);
  for (const [at, b] of parts) file.set(b, at);
  return file;
}

async function decoded(file: Uint8Array, layout: string): Promise<Float32Array[]> {
  const dir = mkdtempSync(join(tmpdir(), 'iamf-'));
  const [from, to] = [join(dir, 'a.iamf'), join(dir, 'a.wav')];
  writeFileSync(from, file);
  execFileSync(DECODER!, ['-i0', '-o3', to, `-s${layout}`, '-d', '24', from], { stdio: 'ignore' });
  const wav = new Blob([readFileSync(to)]);
  const info = await readWavHeader(wav);
  const bytes = await wav.slice(info.dataStart).arrayBuffer();
  return Array.from({ length: info.channels }, (_, c) => {
    const x = new Float32Array(info.frames);
    decodeChannel(info, bytes, c, x);
    return x;
  });
}

/** How strong `hz` is in `x` between two times. */
const level = (x: Float32Array, hz: number, from: number, to: number) => {
  let re = 0;
  let im = 0;
  for (let i = from; i < to; i++) {
    re += x[i]! * Math.cos((2 * Math.PI * hz * i) / 48000);
    im += x[i]! * Math.sin((2 * Math.PI * hz * i) / 48000);
  }
  return (2 * Math.hypot(re, im)) / (to - from);
};

test('the reference decoder puts each object where the file says, and follows it when it moves', { skip: !DECODER || !existsSync(DECODER) }, async () => {
  // 7.1.4 as BS.2051 orders it (4+7+0): L R C LFE Lss Rss Lrs Rrs Ltf Rtf Ltb Rtb.
  const channel = { L: 0, R: 1, C: 2, leftSide: 4, rightSide: 5 };
  // In the room's box: one hard left at the front, one crossing from front left to front right.
  const boxed = await decoded(made([true, true], (k, frame) => ({ azimuth: 0, elevation: 0, at: k === 0 ? [-1, 1, 0] : [frame < FRAMES / 2 ? -1 : 1, 1, 0] })), '9');
  assert.equal(boxed.length, 12);
  assert.ok(level(boxed[channel.L]!, 500, 4800, 20000) > 0.2, 'left');
  assert.ok(level(boxed[channel.R]!, 500, 4800, 20000) < 0.01, 'not right');
  assert.ok(level(boxed[channel.L]!, 1000, 4800, 20000) > 0.2, 'first on the left');
  assert.ok(level(boxed[channel.R]!, 1000, 30000, 46000) > 0.2, 'then on the right');
  assert.ok(level(boxed[channel.L]!, 1000, 30000, 46000) < 0.01);
  // By angle: straight ahead, and 30 degrees to the right.
  const polar = await decoded(made([false, false], (k) => ({ azimuth: k === 0 ? 0 : -30, elevation: 0 })), '9');
  assert.ok(level(polar[channel.C]!, 500, 4800, 40000) > 0.2, 'centre');
  assert.ok(level(polar[channel.L]!, 500, 4800, 40000) < 0.01);
  assert.ok(level(polar[channel.R]!, 1000, 4800, 40000) > 0.2, 'right');
  assert.ok(level(polar[channel.C]!, 1000, 4800, 40000) < 0.01);
});

test('sixteen objects beside the bed keep their substreams apart', { skip: !DECODER || !existsSync(DECODER) }, async () => {
  const file = made(Array.from({ length: 16 }, () => true), (k) => ({ azimuth: 0, elevation: 0, at: [k % 2 ? 1 : -1, 1, 0] }));
  const out = await decoded(file, '9');
  for (let k = 0; k < 16; k++) assert.ok(level(out[k % 2]!, 500 * (k + 1), 4800, 40000) > 0.04, `object ${k + 1}`);
});
