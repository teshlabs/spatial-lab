import assert from 'node:assert/strict';
import { test } from 'node:test';
import { envelope, gainAt, SEGMENT } from '../src/export/limiter.ts';

test('the linked limiter holds every peak under the ceiling and moves slowly', () => {
  const ceiling = 0.89;
  const peaks = Array.from({ length: 400 }, (_, k) => 0.2 + (k % 97 === 0 ? 1.8 : 0) + (k > 200 && k < 210 ? 1 : 0) + (k === 399 ? 3 : 0));
  const gains = envelope(peaks, ceiling);
  assert.equal(gains.length, peaks.length + 1);
  for (let frame = 0; frame < peaks.length * SEGMENT; frame += 7) {
    const k = Math.floor(frame / SEGMENT);
    const g = gainAt(gains, frame);
    assert.ok(g > 0 && g <= 1 && peaks[k]! * g <= ceiling + 1e-9, `segment ${k} reaches ${peaks[k]! * g}`);
  }
  for (let b = 1; b < gains.length; b++) {
    const step = 20 * Math.log10(gains[b]! / gains[b - 1]!);
    // It falls at most 1.5 dB a segment toward a peak that is coming, and rises at most 0.2.
    assert.ok(step > -1.5001 && step < 0.2001, `${step} dB at ${b}`);
  }
  // A segment at the very end is still held, and quiet stretches long after a peak are let be.
  assert.ok(gainAt(gains, 399 * SEGMENT) * peaks[399]! <= ceiling + 1e-9);
  assert.ok(gains[96]! < 1, 'the fall begins ahead of the peak at 97');
  assert.equal(gains[90], 1);
});

test('with nothing over the ceiling the gain is one throughout', () => {
  assert.ok(envelope([0.1, 0.5, 0.89], 0.89).every((g) => g === 1));
});
