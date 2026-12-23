// The WebAssembly build, checked against plain convolution done here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine, type Renderer } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

const LIMITER_DELAY = 263;
const FIELD_GAIN = 1.059254;

function render(renderer: Renderer, azimuth: number, input: Float32Array) {
  const engine = new Engine(module, filters);
  engine.setRenderer(renderer);
  engine.setSource(0, 1, {
    azimuth, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'near', lockLevel: false, room: 0,
  });
  const left = new Float32Array(input.length);
  const right = new Float32Array(input.length);
  for (let at = 0; at < input.length; at += BLOCK) {
    engine.inputs[0]![0].set(input.subarray(at, at + BLOCK));
    engine.process();
    left.set(engine.left, at);
    right.set(engine.right, at);
  }
  return { left, right };
}

function noise(frames: number) {
  const x = new Float32Array(frames);
  let state = 1;
  for (let i = 0; i < frames; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    x[i] = 0.02 * ((state >>> 8) / 8388608 - 1);
  }
  return x;
}

/** How far `got` is from `input` through `taps`, in dB, with the one level that fits best. */
function errorAgainst(got: Float32Array, input: Float32Array, taps: ArrayLike<number>) {
  const want: number[] = [];
  const at: number[] = [];
  for (let i = 0; i + LIMITER_DELAY < input.length; i += 3) {
    let sum = 0;
    for (let k = 0; k < 256 && k <= i; k++) sum += taps[k]! * input[i - k]!;
    want.push(sum);
    at.push(got[i + LIMITER_DELAY]!);
  }
  const gain = at.reduce((s, v, i) => s + v * want[i]!, 0) / want.reduce((s, v) => s + v * v, 0);
  const error = at.reduce((s, v, i) => s + (v - gain * want[i]!) ** 2, 0);
  const signal = want.reduce((s, v) => s + (gain * v) ** 2, 0);
  return { db: 10 * Math.log10(error / signal), gain };
}

const energy = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0);

test('the field renderer matches plain convolution with its filters', () => {
  const input = noise(64 * BLOCK);
  const out = render('field', 90, input);
  // At 90 degrees only these channels are not zero: W, Y, and the even terms in y.
  const gains = [1, 1, 0, 0, 0, 0, -0.5, 0, -Math.sqrt(3) / 2, -Math.sqrt(5 / 8), 0, -Math.sqrt(3 / 8), 0, 0, 0, 0];
  for (const [ear, taps] of [[out.left, filters.directLeft], [out.right, filters.directRight]] as const) {
    const sum = Float64Array.from({ length: 256 }, (_, k) => gains.reduce((s, g, c) => s + g * taps[c * 256 + k]!, 0));
    const { db, gain } = errorAgainst(ear, input, sum);
    assert.ok(db < -100, `error ${db} dB`);
    assert.ok(Math.abs(gain - FIELD_GAIN) < 1e-4, `level ${gain}`);
  }
  assert.ok(energy(out.left) > 10 * energy(out.right));
});

test('a source on the left is heard through the measured filters for the left', () => {
  const { directions, taps, scale } = filters.head;
  let left = 0;
  for (let d = 1; d < directions.length / 3; d++) {
    if (directions[d * 3 + 1]! > directions[left * 3 + 1]!) left = d;
  }
  const input = noise(64 * BLOCK);
  const out = render('heads', 90, input);
  const gains: number[] = [];
  for (const [ear, got] of [out.left, out.right].entries()) {
    const pair = Array.from(taps.subarray((left * 2 + ear) * 256, (left * 2 + ear + 1) * 256), (v) => v * scale);
    const { db, gain } = errorAgainst(got, input, pair);
    assert.ok(db < -100, `error ${db} dB`);
    gains.push(gain);
  }
  assert.ok(Math.abs(gains[0]! / gains[1]! - 1) < 1e-4, 'both ears at one level');
  assert.ok(energy(out.left) > 10 * energy(out.right));
});
