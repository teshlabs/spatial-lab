import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyse, BANDS, centre, suggest, together } from '../src/tone.ts';

const RATE = 48000;

/** The same noise on every run. */
function noise(n: number): Float32Array {
  let state = 1;
  return Float32Array.from({ length: n }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) / 8388608 - 1;
  });
}

test('white noise rises a dB a third of an octave, as its bands widen', () => {
  const bands = analyse([noise(RATE * 8)], RATE)!;
  assert.equal(bands.length, BANDS);
  const slope = (bands[24]! - bands[9]!) / 15;
  assert.ok(Math.abs(slope - 1) < 0.05, `slope ${slope}`);
});

test('a tone lands in its band', () => {
  const tone = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / RATE));
  const bands = analyse([tone, tone], RATE)!;
  const loudest = bands.indexOf(Math.max(...bands));
  assert.ok(Math.abs(Math.log2(centre(loudest) / 1000)) < 1 / 6);
});

test('level does not change the tone, and silence has none', () => {
  const x = noise(RATE);
  assert.deepEqual(analyse([x.map((v) => v / 8)], RATE), analyse([x], RATE));
  assert.equal(analyse([new Float32Array(RATE)], RATE), null);
});

test('the suggestion lifts or cuts the ends towards the references', () => {
  const flat = new Array(BANDS).fill(0) as number[];
  const mix = flat.map((_, i) => (centre(i) < 130 ? 3 : centre(i) > 7000 ? -2 : 0));
  assert.deepEqual(suggest(mix, flat), { lows: -3, air: 2 });
  assert.deepEqual(suggest(flat, flat), { lows: 0, air: 0 });
  assert.deepEqual(suggest(flat.map((v) => v + 40), flat), { lows: -6, air: -6 });
});

test('references average, with their spread', () => {
  const low = new Array(BANDS).fill(-6) as number[];
  const high = new Array(BANDS).fill(6) as number[];
  const both = together([low, high]);
  assert.equal(both.mean[3], 0);
  assert.equal(both.spread[3], 6);
  assert.equal(together([low]).spread[0], 2);
});
