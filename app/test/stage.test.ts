import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballRadius, DOME, hold, lensFor, onDome, onPlane, project, rolled, ROOM, slide, slidesLevel, turnOf, twisted, type Vec } from '../src/stage/room.ts';
import { energy, Meters, SECTORS } from '../src/stage/meters.ts';

const lens = lensFor(497, 412);

test('ears stand above their floor point, left is on the left, ahead is higher up', () => {
  const head = project(lens, [0, 0, 0]);
  const floor = project(lens, [0, 0, ROOM.floor]);
  assert.ok(Math.abs(head.x - 248.5) < 0.01 && floor.y > head.y + 30);
  assert.ok(project(lens, [0, 1, 0]).x < head.x);
  assert.ok(project(lens, [2, 0, 0]).y < project(lens, [-2, 0, 0]).y);
});

test('the whole circle and dome are on screen at every size, however it is turned', () => {
  for (const [width, height] of [[497, 412], [362, 340], [909, 364], [300, 600]] as const) {
    for (const yaw of [0, 1, 2.5, -3]) {
      const turned = lensFor(width, height, turnOf(yaw));
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * 2 * Math.PI;
        for (const p of [[DOME * Math.cos(a), DOME * Math.sin(a), ROOM.floor], onDome(a, 0), onDome(a, 1)] as Vec[]) {
          const seen = project(turned, p);
          assert.ok(seen.x >= 0 && seen.x <= width && seen.y >= 0 && seen.y <= height, `${width}x${height} yaw ${yaw}: ${seen.x}, ${seen.y}`);
        }
      }
    }
  }
});

test('turned any way, everything is still on screen', () => {
  let turn = turnOf();
  for (let step = 0; step < 60; step++) {
    turn = rolled(turn, Math.sin(step) * 0.9, Math.cos(step * 0.7) * 0.9);
    if (step % 5 === 0) turn = twisted(turn, 0.8);
    const swung = lensFor(915, 412, turn);
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * 2 * Math.PI;
      for (const p of [[DOME * Math.cos(a), DOME * Math.sin(a), ROOM.floor], onDome(a, 1)] as Vec[]) {
        const seen = project(swung, p);
        assert.ok(seen.x >= 0 && seen.x <= 915 && seen.y >= 0 && seen.y <= 412, `step ${step}: ${seen.x}, ${seen.y}`);
      }
    }
  }
});

test('a drag turns the space without end, about the axis across it', () => {
  const close = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
  // Downwards it goes right over, upside down and back to where it was.
  let turn = turnOf();
  for (let i = 0; i < 100; i++) {
    turn = rolled(turn, 0, (2 * Math.PI) / 100);
    if (i === 49) assert.ok(turn[8]! < -0.7, 'half way it is upside down');
  }
  assert.ok(close(turn, turnOf()));
  // Straight down from the start is the camera coming up and over.
  assert.ok(close(rolled(turnOf(), 0, 0.3), turnOf(0, 0.96)));
  // A drag there and back leaves no trace, and it stays a rotation however long it goes on.
  assert.ok(close(rolled(rolled(turnOf(), 0.4, -0.2), -0.4, 0.2), turnOf()));
  for (let i = 0; i < 10000; i++) turn = rolled(turn, 0.013, 0.007);
  for (const row of [0, 3, 6]) assert.ok(Math.abs(Math.hypot(turn[row]!, turn[row + 1]!, turn[row + 2]!) - 1) < 1e-9);
});

test('seen from level, a finger moves a sound across and up and down', () => {
  const level = lensFor(915, 412, turnOf(0, 0));
  const from: Vec = [1, 0.5, 0.2];
  assert.ok(!slidesLevel(level, from, 3));
  const [x, y] = hold(level, from, 3);
  const still = slide(level, x, y, from, 3, 0.3);
  assert.ok(Math.hypot(still[0] - 1, still[1] - 0.5, still[2] - 0.2) < 1e-6, `${still}`);
  const moved = slide(level, x - 40, y - 40, from, 3, 0.3);
  assert.ok(Math.abs(moved[0] - 1) < 1e-6 && moved[1] > 0.6 && moved[2] > 0.3, `${moved}`);
});

test('turned a quarter anticlockwise, what was ahead is seen on the left', () => {
  const turned = lensFor(497, 412, turnOf(Math.PI / 2));
  assert.ok(project(turned, [2, 0, 0]).x < project(turned, [0, 0, 0]).x - 40);
});

test('a place on screen leads back to the place in the room', () => {
  for (const p of [[0, 0, -1], [2.5, 1.5, 0], [-2, -2, 0.5], [1, 0.3, 1]] as Vec[]) {
    const turned = lensFor(497, 412, turnOf(p[1]));
    const seen = project(turned, p);
    const [x, y] = onPlane(turned, seen.x, seen.y, p[2]);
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
  const feet = project(lens, [0, 0, 0]);
  assert.ok(Math.hypot(...slide(lens, feet.x, feet.y, [1, 0, 0], 3, 0.3)) >= 0.3 - 1e-9, 'never inside the head');
});

test('the picture fits a smaller view, and nearer things are drawn larger', () => {
  const small = lensFor(362, 340);
  const wall = project(small, [ROOM.front, 2, ROOM.floor]);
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
