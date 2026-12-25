// FLAC gives back every sample; MP3 comes out as long and as loud as what went in.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compressed } from '../src/export/compressed.ts';
import { Md5 } from '../src/export/md5.ts';
import { putSample, waveParts } from '../src/export/wave.ts';

let ffmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  ffmpeg = false;
}

/** Music-like, then noise at full scale, then silence, then a square at both limits. */
function wav(frames: number): Uint8Array<ArrayBuffer> {
  const { head, tail } = waveParts({ channels: 2, frames });
  const data = new Uint8Array(frames * 6);
  let seed = 1;
  const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  let at = 0;
  for (let i = 0; i < frames; i++) {
    const quarter = Math.floor((4 * i) / frames);
    const tone = 0.4 * Math.sin(i / 13) + 0.001 * noise();
    const l = quarter === 0 ? tone : quarter === 1 ? noise() : quarter === 2 ? 0 : i & 64 ? 1 : -1;
    const r = quarter === 0 ? 0.8 * tone : quarter === 1 ? noise() : quarter === 2 ? 0 : -l;
    at = putSample(data, at, l);
    at = putSample(data, at, r);
  }
  return new Uint8Array(Buffer.concat([head, data, tail]));
}

test('MD5 is the sum the standard library makes, however the bytes are fed in', () => {
  const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i * 7);
  for (const step of [1, 55, 64, 1000]) {
    const md5 = new Md5();
    for (let at = 0; at < bytes.length; at += step) md5.update(bytes.subarray(at, at + step));
    assert.equal(Buffer.from(md5.digest()).toString('hex'), createHash('md5').update(bytes).digest('hex'));
  }
});

test('FLAC decodes to the very samples of the WAV, and keeps their sum', { skip: !ffmpeg && 'needs ffmpeg' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flac-'));
  // Past 128 blocks, so that frame numbers take two bytes, and ending on a short one.
  const source = wav(130 * 4096 + 1001);
  const out = new Uint8Array(await (await compressed(new Blob([source]), 'flac')).arrayBuffer());
  writeFileSync(join(dir, 'a.flac'), out);
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', join(dir, 'a.flac'), '-f', 's24le', join(dir, 'a.raw')]);
  const data = Buffer.from(source).indexOf('data') + 8;
  const audio = source.subarray(data, data + (130 * 4096 + 1001) * 6);
  assert.ok(readFileSync(join(dir, 'a.raw')).equals(Buffer.from(audio)), 'sample for sample');
  assert.equal(Buffer.from(out.subarray(26, 42)).toString('hex'), createHash('md5').update(audio).digest('hex'));
  assert.ok(out.length < source.length, `${out.length} of ${source.length}`);
});

test('MP3 is 320 kbps at 48 kHz and as loud as what went in', { skip: !ffmpeg && 'needs ffmpeg' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mp3-'));
  const frames = 3 * 48000;
  const { head, tail } = waveParts({ channels: 2, frames });
  const data = new Uint8Array(frames * 6);
  for (let i = 0, at = 0; i < frames; i++) {
    at = putSample(data, at, 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000));
    at = putSample(data, at, 0.25 * Math.sin((2 * Math.PI * 1000 * i) / 48000));
  }
  const out = await compressed(new Blob([head, data, tail]), 'mp3');
  assert.ok(Math.abs(out.size - 3 * 40000) < 3000, `${out.size} bytes for three seconds`);
  writeFileSync(join(dir, 'a.mp3'), new Uint8Array(await out.arrayBuffer()));
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', join(dir, 'a.mp3'), '-f', 'f32le', join(dir, 'a.raw')]);
  const raw = readFileSync(join(dir, 'a.raw'));
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const rms = (side: number) => {
    let sum = 0;
    for (let i = 48000; i < 96000; i++) sum += x[2 * i + side]! ** 2;
    return Math.sqrt(sum / 48000);
  };
  assert.ok(Math.abs(rms(0) - 0.5 / Math.SQRT2) < 0.005 && Math.abs(rms(1) - 0.25 / Math.SQRT2) < 0.005, `${rms(0)} ${rms(1)}`);
});
