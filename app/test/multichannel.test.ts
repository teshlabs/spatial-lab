import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';
import { harmonics } from '../src/export/ambisonics.ts';
import { waveParts, putSample } from '../src/export/wave.ts';
import { layoutOf, takeApart } from '../src/import/multichannel.ts';

function mix(name: string, frames: number, channels: number, mask: number, sample: (c: number, i: number) => number): File {
  const { head, tail } = waveParts({ channels, frames, mask });
  const data = new Uint8Array(frames * channels * 3);
  for (let i = 0, at = 0; i < frames; i++) for (let c = 0; c < channels; c++) at = putSample(data, at, sample(c, i));
  return new File([head, data, tail], name);
}

const samples = async (wav: Blob) => {
  const info = await readWavHeader(wav);
  const out = new Float32Array(info.frames);
  decodeChannel(info, await wav.slice(info.dataStart).arrayBuffer(), 0, out);
  return out;
};

test('a 5.1 file comes apart into its speakers, silent ones left out, the low channel marked', async () => {
  // Every channel but the right surround at a level of its own.
  const parts = (await takeApart(mix('film.wav', 1000, 6, 0x3f, (c) => (c === 5 ? 0 : (c + 1) / 10))))!;
  assert.deepEqual(parts.map((p) => p.name), ['film L', 'film R', 'film C', 'film LFE', 'film Ls']);
  assert.deepEqual(parts.map((p) => [p.spot.azimuth, p.low, p.bed]), [[30, false, true], [-30, false, true], [0, false, true], [0, true, true], [110, false, true]]);
  for (const [k, p] of parts.entries()) assert.ok(Math.abs((await samples(p.wav))[500]! - (k + 1) / 10) < 1e-6);
});

test('the sounds of an ambisonic file encode back to the file', async () => {
  for (const order of [1, 2, 3]) {
    const n = (order + 1) ** 2;
    const from = harmonics(72, 31);
    const parts = (await takeApart(mix('field.wav', 64, n, 0, (c) => 0.3 * from[c]!)))!;
    const back = new Array<number>(n).fill(0);
    for (const p of parts) {
      const x = (await samples(p.wav))[10]!;
      const to = harmonics(p.spot.azimuth, p.spot.elevation);
      for (let c = 0; c < n; c++) back[c]! += x * to[c]!;
    }
    back.forEach((v, c) => assert.ok(Math.abs(v - 0.3 * from[c]!) < 1e-5, `order ${order}, channel ${c}: ${v}`));
  }
});

test('what a file holds is read from its channels, its mask and, for 16, its name', () => {
  const info = (channels: number, mask?: number) => ({ format: 'int' as const, bits: 24, channels, rate: 48000, align: channels * 3, dataStart: 44, frames: 1, mask });
  const name = (channels: number, mask?: number, file = 'a.wav') => {
    const found = layoutOf(info(channels, mask), file);
    return found && ('channels' in found ? found.name : `order ${found.order}`);
  };
  assert.deepEqual(
    [name(1), name(2), name(4), name(4, 0x33), name(8, 0x503f), name(8, 0x63f), name(10, 0x2d03f), name(12), name(16), name(16, 0, 'x 9.1.6.wav')],
    [null, null, 'order 1', 'Quad', '5.1.2', '7.1', '5.1.4', '7.1.4', 'order 3', '9.1.6'],
  );
});

test('a low-only sound goes to the LFE of a speaker mix and nowhere else', async () => {
  const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
  const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
  const engine = new Engine(new WebAssembly.Module(file('engine.wasm')), filters);
  // A song for headphones, whose file for speakers is 7.1.4.
  engine.setLayout('free');
  engine.setFeed('speakers');
  engine.setSource(0, 1, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 0, bass: 2 });
  const level = new Array<number>(4).fill(0);
  for (let block = 0; block < 200; block++) {
    for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = Math.sin((2 * Math.PI * 50 * (block * BLOCK + i)) / 48000);
    engine.process();
    if (block > 100) for (let c = 0; c < 4; c++) for (const v of engine.feed(c)) level[c] = Math.max(level[c]!, Math.abs(v));
  }
  assert.ok(level[3]! > 0.1, `LFE ${level[3]}`);
  assert.deepEqual(level.slice(0, 3), [0, 0, 0]);
});
