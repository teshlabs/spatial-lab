import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueAt } from '../src/curve.ts';
import { fromXyz, pathAt } from '../src/motion.ts';
import { MOVES, movePath, ride } from '../src/moves.ts';

const spot = { azimuth: 30, elevation: 0, distance: 2 };

test('every move starts when asked, lasts as long as asked and only goes forward', () => {
  for (const [move] of MOVES) {
    const path = movePath(move, spot, 4, 2);
    assert.equal(path[0]!.t, 4, move);
    assert.equal(path.at(-1)!.t, 6, move);
    assert.ok(path.every((p, i) => !i || p.t > path[i - 1]!.t), move);
    assert.ok(path.length <= 256);
  }
});

test('front to back keeps the distance and passes round the head, not through it', () => {
  const path = movePath('front-back', spot, 0, 2);
  assert.equal(fromXyz(...pathAt(path, 0)).azimuth, 0);
  assert.equal(Math.abs(fromXyz(...pathAt(path, 2)).azimuth), 180);
  assert.equal(fromXyz(...pathAt(path, 1)).distance, 2);
});

test('a circle goes clockwise and comes home', () => {
  const path = movePath('circle', spot, 0, 4);
  assert.equal(fromXyz(...pathAt(path, 1)).azimuth, -60);
  assert.equal(fromXyz(...pathAt(path, 4)).azimuth, 30);
});

test('a ride holds the level before it, and its end after it', () => {
  const lane = ride([], -6, -36, 0, 48000, 96000);
  assert.equal(valueAt(lane, 100), -6);
  assert.equal(valueAt(lane, 48000), -36);
  assert.equal(valueAt(lane, 72000), -18);
  assert.equal(valueAt(lane, 200000), 0);
  // A second ride over the first replaces only its own stretch.
  const again = ride(lane, -6, 0, -20, 120000, 144000);
  assert.equal(valueAt(again, 72000), -18);
  assert.equal(valueAt(again, 144000), -20);
});
