import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, fromXyz, pathAt, simplify, smooth, stretch, toXyz, type MotionPoint } from '../src/motion.ts';

test('positive azimuth is left and positive elevation is up', () => {
  const [x, y, z] = toXyz({ azimuth: 90, elevation: 0, distance: 2 });
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y - 2) < 1e-9 && z === 0);
  assert.ok(toXyz({ azimuth: 0, elevation: 45, distance: 1 })[2] > 0);
  assert.deepEqual(fromXyz(...toXyz({ azimuth: -48, elevation: 20, distance: 1.4 })), { azimuth: -48, elevation: 20, distance: 1.4 });
  assert.equal(describe({ azimuth: -48, elevation: 20, distance: 1.4 }), 'right 48, up 20, 1.4 m');
});

// Half a circle from the front, over the left, to behind, sampled like a finger at 60 Hz.
const trail: MotionPoint[] = Array.from({ length: 121 }, (_, i) => {
  const a = (i / 120) * Math.PI;
  return { t: i / 60, x: 2 * Math.cos(a), y: 2 * Math.sin(a), z: 0 };
});

test('a trail becomes a few points that still follow it', () => {
  const points = simplify(trail);
  assert.ok(points.length > 3 && points.length < 20, `${points.length} points`);
  for (const p of trail) {
    const [x, y] = pathAt(points, p.t);
    assert.ok(Math.hypot(x - p.x, y - p.y) < 0.121);
  }
});

test('holding still and then moving is kept as recorded', () => {
  const held: MotionPoint[] = Array.from({ length: 181 }, (_, i) => {
    const moved = Math.max(0, i - 120) / 60;
    return { t: i / 60, x: 2 - 2 * moved, y: 2 * moved, z: 0 };
  });
  const points = simplify(held);
  for (const p of held) {
    const [x, y] = pathAt(points, p.t);
    assert.ok(Math.hypot(x - p.x, y - p.y) < 0.121, `${Math.hypot(x - p.x, y - p.y)} m off at ${p.t} s`);
  }
});

test('the curve passes through its points and holds at the ends', () => {
  const points = simplify(trail);
  for (const p of points) assert.deepEqual(pathAt(points, p.t).map((v) => v.toFixed(6)), [p.x, p.y, p.z].map((v) => v.toFixed(6)));
  assert.deepEqual(pathAt(points, -1), pathAt(points, 0));
});

test('stretching doubles the time and smoothing keeps the ends', () => {
  const points = simplify(trail);
  assert.equal(stretch(points, 2).at(-1)!.t, 4);
  const soft = smooth(points);
  assert.deepEqual(soft[0], points[0]);
  assert.deepEqual(soft.at(-1), points.at(-1));
});

test('a path goes round the head, as the engine plays it, unless it goes through', () => {
  const across = [{ t: 0, x: 1, y: 0, z: 0 }, { t: 2, x: -1, y: 0, z: 0 }];
  const near = (got: number[], want: number[]) => got.every((v, k) => Math.abs(v - want[k]!) < 1e-9);
  assert.ok(near(pathAt(across, 1), [0, 0, 1]), 'front to back goes over the top');
  assert.ok(near(pathAt(across, 1, true), [0, 0, 0]));
  const past = [{ t: 0, x: 1, y: 0.2, z: 0 }, { t: 1, x: -2, y: 0.2, z: 0 }];
  const [from, to] = [Math.hypot(1, 0.2), Math.hypot(2, 0.2)];
  for (let i = 0; i <= 20; i++) {
    const [x, y, z] = pathAt(past, i / 20);
    assert.ok(y > 0 && Math.abs(z) < 1e-9, 'it stays on the side it passes');
    assert.ok(Math.abs(Math.hypot(x, y) - (from + (i / 20) * (to - from))) < 1e-9);
  }
  const clear = [{ t: 0, x: 1, y: 0, z: 0 }, { t: 1, x: 0, y: 1, z: 0 }];
  assert.deepEqual(pathAt(clear, 0.5), pathAt(clear, 0.5, true));
});
