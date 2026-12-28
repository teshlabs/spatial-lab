import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bringAlong, centre, pair, paired, scaled, spread, turned, type Vec } from '../src/group-move.ts';
import { fromXyz, toXyz } from '../src/motion.ts';
import { emptyProject, newSound } from '../src/project.ts';

const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]!) < 1e-9, `${a} is not ${b}`));
const group: Vec[] = [[2, 1, 0], [2, -1, 0], [3, 0, 1.5]];

test('turning and scaling a group keep its centre, and undo each other exactly', () => {
  for (const changed of [turned(group, 70), scaled(group, 1.7)]) close(centre(changed), centre(group));
  turned(turned(group, 70), -70).forEach((p, i) => close(p, group[i]!));
  scaled(scaled(group, 2), 0.5).forEach((p, i) => close(p, group[i]!));
  close(turned([[2, 1, 0], [2, -1, 0]], 90)[0]!, [1, 0, 0]);
});

test('spreading widens the angle between sounds and keeps their distances', () => {
  const at = [toXyz({ azimuth: 160, elevation: 0, distance: 2 }), toXyz({ azimuth: -160, elevation: 0, distance: 3 })];
  const wide = spread(at, 1.5).map((p) => fromXyz(...p));
  assert.deepEqual(wide.map((s) => s.distance), [2, 3]);
  const apart = ((wide[1]!.azimuth - wide[0]!.azimuth + 360) % 360);
  assert.equal(apart, 60);   // 40 degrees behind the head, not 320 across the front
});

test('a pair follows: mirrored across the middle, or by the same step', () => {
  const p = emptyProject('Song');
  p.sounds.push(newSound({ id: 'a', channels: 1, frames: 48000 }, 'left'), newSound({ id: 'b', channels: 1, frames: 48000 }, 'right'));
  const [a, b] = p.sounds as [(typeof p.sounds)[0], (typeof p.sounds)[0]];
  a.azimuth = 30;
  pair(p, a.id, b.id, true);
  assert.equal(b.azimuth, -30);
  let before = paired(p);
  b.azimuth = -80;
  b.elevation = 20;
  bringAlong(p, before);
  assert.deepEqual([a.azimuth, a.elevation], [80, 20]);

  pair(p, a.id, b.id, false);
  Object.assign(a, { azimuth: 0, elevation: 0, distance: 2 });
  Object.assign(b, { azimuth: 0, elevation: 0, distance: 3 });
  before = paired(p);
  a.distance = 4;
  bringAlong(p, before);
  assert.equal(b.distance, 5);
  // Moved together, each stays where it was put.
  before = paired(p);
  a.distance = 1;
  b.distance = 9;
  bringAlong(p, before);
  assert.deepEqual([a.distance, b.distance], [1, 9]);
  pair(p, b.id, null, false);
  assert.equal(a.pair, undefined);
});
