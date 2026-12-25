import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzip, zipOf } from '../src/session/file.ts';
import { pack, unpack } from '../src/session/pack.ts';

test('what goes into a session file comes out of it, and damage is noticed', async () => {
  const audio = new Uint8Array(3 << 20).map((_, i) => (i * 7) & 255);
  const zip = await zipOf([['project.json', new Blob(['{}'])], ['audio/a.f32', new Blob([audio])]]);
  const found = await unzip(zip);
  assert.deepEqual([...found.keys()], ['project.json', 'audio/a.f32']);
  assert.deepEqual(new Uint8Array(await found.get('audio/a.f32')!.arrayBuffer()), audio);

  const damaged = new Uint8Array(await zip.arrayBuffer());
  damaged[1000]! ^= 1;
  await assert.rejects(unzip(new Blob([damaged])), /damaged/);
  await assert.rejects(unzip(zip.slice(0, zip.size - 5)), /damaged/);
});

async function back(packed: Blob): Promise<number[]> {
  const out: number[] = [];
  await unpack(packed, async (piece) => {
    for (const v of piece) out.push(v);
  });
  return out;
}

test('a recording of 24-bit material comes back from its packing bit for bit', async () => {
  for (const channels of [1, 2]) {
    // Tone, silence, noise at full scale and two sides that differ, over more than one piece.
    let seed = 7;
    const noise = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) % 16777215) - 8388607;
    const audio = Float32Array.from({ length: 150001 * channels }, (_, i) => {
      const frame = Math.floor(i / channels);
      if (frame < 50000) return Math.round(3e6 * Math.sin(frame / (20 + (i % channels)))) / 8388608;
      return frame < 100000 ? 0 : noise() / 8388608;
    });
    const packed = (await pack(new Blob([audio]), channels))!;
    assert.deepEqual(await back(packed), [...audio]);
    assert.ok(packed.size < audio.byteLength * 0.55, `${packed.size} of ${audio.byteLength}`);
  }
});

test('finer material is rounded to 24 bits, and what passes full scale is left alone', async () => {
  const fine = Float32Array.from({ length: 5000 }, (_, i) => 0.3 * Math.sin(i / 9));
  const found = await back((await pack(new Blob([fine]), 1))!);
  assert.ok(found.every((v, i) => Math.abs(v - fine[i]!) <= 0.5 / 8388608 + 1e-12));
  assert.equal(await pack(new Blob([Float32Array.of(0, 1.2)]), 1), null);
});
