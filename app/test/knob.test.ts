import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nudge, place, snap, valueAt } from '../src/knob.ts';

const gain = { min: -15, max: 15, step: 0.5 };
const freq = { min: 20, max: 20000, step: 1, log: true };

test('a place along the turn and its value agree', () => {
  assert.equal(place(gain, 0), 0.5);
  assert.equal(valueAt(gain, 0.5), 0);
  assert.equal(valueAt(freq, 1 / 3), 200);
  for (const v of [20, 440, 20000]) assert.equal(valueAt(freq, place(freq, v)), v);
});

test('values stay on their steps and inside their ends', () => {
  assert.equal(valueAt(gain, -1), -15);
  assert.equal(valueAt(gain, 2), 15);
  assert.equal(snap(gain, 1.3), 1.5);
  assert.equal(snap({ min: 0, max: 1, step: 0.01 }, 0.1 + 0.2), 0.3);
});

test('arrow keys always move, also low on a ratio scale', () => {
  assert.equal(nudge(gain, 0, 1), 0.5);
  assert.equal(nudge(gain, 15, 1), 15);
  assert.equal(nudge(freq, 20, 1), 21);
  assert.equal(nudge(freq, 21, -1), 20);
  assert.ok(nudge(freq, 1000, 1) > 1060);
});
