import assert from 'node:assert/strict';
import { test } from 'node:test';
import { putFrame } from '../src/audio/wav.ts';
import { dither } from '../src/export/dither.ts';

test('dither is one step either way, the same every time, and the engine\'s own numbers', () => {
  // The same numbers as engine/tests/test_gate.cpp expects of engine/core/dither.h.
  const first = [dither(0, 0), dither(1, 0), dither(12345, 3), dither(100000000, 23)];
  assert.deepEqual(first.map((v) => v.toFixed(9)), ['-0.408349082', '0.042224269', '-0.237676231', '0.147811892']);
  let sum = 0;
  let square = 0;
  const n = 100000;
  for (let i = 0; i < n; i++) {
    const v = dither(i, 1);
    assert.ok(v > -1 && v < 1);
    assert.equal(v, dither(i, 1));
    sum += v;
    square += v * v;
  }
  assert.ok(Math.abs(sum / n) < 0.01, 'no offset');
  // Triangular over two steps: a variance of a sixth.
  assert.ok(Math.abs(square / n - 1 / 6) < 0.005);
});

test('without a place in the file nothing is added', () => {
  const a = new Uint8Array(6);
  putFrame(a, 0, 0.25, -0.25);
  assert.deepEqual([...a], [0, 0, 0x20, 0, 0, 0xe0]);
});
