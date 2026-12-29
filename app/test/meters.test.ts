import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PeakHold, QUIET } from '../src/stage/meters.ts';

test('a peak is held and then let down, and a higher one takes its place', () => {
  const hold = new PeakHold();
  assert.equal(hold.update(0.8, 10), 0.8);
  assert.equal(hold.update(0.2, 11.4), 0.8);
  const fallen = hold.update(0.2, 11.9);
  assert.ok(fallen < 0.8 && fallen > 0.2, `held too long or dropped at once: ${fallen}`);
  assert.ok(Math.abs(0.8 - fallen - (0.5 * 24) / -QUIET) < 1e-9);
  assert.equal(hold.update(0.9, 12), 0.9);
});
