import assert from 'node:assert/strict';
import test from 'node:test';
import { Iamf, leb128, Loudness, SUBSTREAMS } from '../src/export/iamf.ts';

/** The units of a file: type, whether samples are dropped, and what each holds. */
function units(file: Uint8Array) {
  const out: { type: number; trim: number; data: Uint8Array }[] = [];
  let at = 0;
  const number = () => {
    let value = 0;
    for (let by = 1; ; by *= 128) {
      const byte = file[at++]!;
      value += (byte & 127) * by;
      if (byte < 128) return value;
    }
  };
  while (at < file.length) {
    const head = file[at++]!;
    const size = number();
    const end = at + size;
    const dropped = head >> 3 >= 6 && head >> 3 < 24 && head & 2 ? number() : 0;
    if (dropped) assert.equal(number(), 0, 'nothing is dropped from the start');
    out.push({ type: head >> 3, trim: dropped, data: file.subarray(at, end) });
    at = end;
  }
  return out;
}

test('numbers are written seven bits at a time, the low ones first', () => {
  assert.deepEqual(leb128(0), [0]);
  assert.deepEqual(leb128(1024), [0x80, 0x08]);
  assert.deepEqual(leb128(48000), [0x80, 0xf7, 0x02]);
});

test('a tone at -23 dBFS in both channels measures -23 LUFS, and its peaks are found', () => {
  const meter = new Loudness([1, 1]);
  const amplitude = 10 ** (-23 / 20);
  for (let i = 0; i < 48000 * 5; i++) {
    const v = amplitude * Math.sin((2 * Math.PI * 997 * i) / 48000);
    meter.push([v, v]);
  }
  const read = meter.read();
  assert.ok(Math.abs(read.lufs - -23) < 0.1, `${read.lufs}`);
  assert.ok(Math.abs(read.truePeak - -23) < 0.1, `${read.truePeak}`);
  // A quarter of the sample rate, caught between its crests, peaks 3 dB over its samples.
  const between = new Loudness([1]);
  for (let i = 0; i < 4800; i++) between.push([0.5 * Math.sin((Math.PI / 2) * i + Math.PI / 4)]);
  const found = between.read();
  assert.ok(Math.abs(found.truePeak - found.peak - 3) < 0.2, `${found.truePeak} over ${found.peak}`);
});

test('every sample of the twelve channels comes back from the file, and no more', () => {
  const frames = 2500;
  const pcm = new Uint8Array(frames * 12 * 3);
  let seed = 7;
  for (let i = 0; i < pcm.length; i++) pcm[i] = (seed = (seed * 1664525 + 1013904223) % 4294967296) >>> 24;
  let file = new Uint8Array(0);
  const iamf = new Iamf('Song', (bytes, at) => {
    const grown = new Uint8Array(Math.max(file.length, at + bytes.length));
    grown.set(file);
    grown.set(bytes, at);
    file = grown;
  });
  // In pieces that fall across the frames.
  for (let at = 0; at < pcm.length; at += 999 * 36) iamf.push(pcm.subarray(at, at + 999 * 36));
  iamf.finish();

  const all = units(file);
  assert.deepEqual(all.slice(0, 4).map((u) => u.type), [31, 0, 1, 2]);
  const audio = all.slice(4);
  assert.equal(audio.length, 3 * SUBSTREAMS.length);
  const back = new Uint8Array(pcm.length);
  SUBSTREAMS.forEach((channels, id) => {
    let sample = 0;
    for (const unit of audio.filter((u) => u.type === 6 + id)) {
      const held = unit.data.length / (3 * channels.length);
      assert.equal(held, 1024);
      for (let i = 0; i < held - unit.trim; i++, sample++) {
        channels.forEach((c, n) => back.set(unit.data.subarray(3 * (channels.length * i + n), 3 * (channels.length * i + n) + 3), 3 * (12 * sample + c)));
      }
    }
    assert.equal(sample, frames);
  });
  assert.deepEqual(back, pcm);
});
