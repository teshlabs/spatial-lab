import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballRadius, hold, lensFor, onPlane, project, ROOM, slide, type Vec } from '../src/stage/room.ts';
import { energy, Meters, SECTORS } from '../src/stage/meters.ts';

const lens = lensFor(497, 412);

test('the room is seen as drawn: ears above their floor point, left on the left', () => {
  const head = project(lens, [0, 0, 0]);
  const floor = project(lens, [0, 0, ROOM.floor]);
  assert.ok(Math.abs(head.x - 248.5) < 0.01 && Math.abs(head.y - 235) < 1.5, `${head.y}`);
  assert.ok(Math.abs(floor.y - 311.5) < 1.5, `${floor.y}`);
  assert.ok(project(lens, [0, 1, 0]).x < head.x);
  assert.ok(project(lens, [2, 0, 0]).y < project(lens, [-2, 0, 0]).y, 'ahead is higher up the screen');
});

test('a place on screen leads back to the place in the room', () => {
  for (const p of [[0, 0, -1], [2.5, 1.5, 0], [-2, -2, 0.5], [1, 0.3, 1]] as Vec[]) {
    const seen = project(lens, p);
    const [x, y] = onPlane(lens, seen.x, seen.y, p[2]);
    assert.ok(Math.hypot(x - p[0], y - p[1]) < 1e-6, `${p} came back as ${x}, ${y}`);
  }
});

test('dragging past the horizon stays far ahead rather than flipping behind', () => {
  const [x] = onPlane(lens, 248, -500, 0);
  assert.ok(x > 20 && Number.isFinite(x), `${x}`);
});

test('a slid sound keeps its height, even one far higher than the view reaches', () => {
  for (const from of [[1, 0, 0], [0.5, 0, 5], [2, 1, -0.5]] as Vec[]) {
    const [x, y] = hold(lens, from, 3);
    const same = slide(lens, x, y, from, 3, 0.3);
    assert.ok(Math.hypot(same[0] - from[0], same[1] - from[1]) < 1e-6, `held still, ${same}`);
    const left = slide(lens, x - 60, y, from, 3, 0.3);
    assert.ok(left[1] > from[1] + 0.3, `pushed left from ${from} it went to ${left}`);
    assert.equal(left[2], from[2]);
    assert.ok(Math.hypot(left[0], left[1]) <= 3 + 1e-9);
  }
  assert.ok(Math.hypot(...slide(lens, 248.5, 311.5, [1, 0, 0], 3, 0.3)) >= 0.3 - 1e-9, 'never inside the head');
});

test('the picture fits a smaller view, and nearer things are drawn larger', () => {
  const small = lensFor(362, 340);
  const wall = project(small, [ROOM.front, ROOM.side, ROOM.floor]);
  assert.ok(wall.x > 0 && wall.x < 181, `${wall.x}`);
  assert.ok(ballRadius(lens, 4) > ballRadius(lens, 8));
});

test('a level shows at once and falls at 24 dB a second', () => {
  const meters = new Meters();
  const report = new Float32Array([1, 0]);
  meters.update(report, 2, 0);
  assert.equal(meters.fill(0), 1);
  assert.equal(meters.fill(1), 0);
  meters.update(report, 2, 0.5);   // the same report again is not a new hit
  assert.ok(Math.abs(meters.fill(0) - 0.75) < 1e-6);
  meters.update(new Float32Array([1, 0]), 2, 0.6);
  assert.equal(meters.fill(0), 1);
});

test('the energy is strongest toward the sound and farther sounds give less', () => {
  const at = (azimuth: number, distance: number) => energy([{ azimuth, distance, fill: 1, lockLevel: false }]);
  const left = at(90, 1);
  assert.equal(left.indexOf(Math.max(...left)), SECTORS / 4);
  assert.ok(left[(SECTORS * 3) / 4]! < left[SECTORS / 4]! - 0.5);
  assert.ok(Math.abs(at(90, 2)[SECTORS / 4]! - (1 - 6.02 / 48)) < 0.01);
  assert.equal(Math.max(...energy([])), 0);
});
