import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueAt, type Point } from '../src/automation.ts';
import { commit, RETURN, thin } from '../src/write.ts';

const s = 48000;
const at = (t: number, v: number, join: Point['join'] = 'line'): Point => ({ t: t * s, v, join });

/** A finger moving a level every 16 ms. */
const ride = (from: number, to: number, f: (seconds: number) => number): Point[] => {
  const out: Point[] = [];
  for (let t = from; t <= to + 1e-9; t += 0.016) out.push(at(t, f(t)));
  return out;
};

test('a straight ride thins to its ends and stays close when it bends', () => {
  assert.equal(thin('gain', ride(0, 2, (t) => -20 + 5 * t)).length < 8, true);
  const wavy = ride(0, 4, (t) => -12 + 6 * Math.sin(3 * t));
  const kept = thin('gain', wavy);
  assert.ok(kept.length < wavy.length / 4, `${kept.length} of ${wavy.length}`);
  for (const p of wavy) assert.ok(Math.abs(valueAt(kept, p.t) - p.v) < 0.6, `off at ${p.t / s}`);
});

test('turning past the back is not thinned into a turn the other way', () => {
  const round = ride(0, 1, (t) => ((150 + 60 * t + 180) % 360) - 180);
  const kept = thin('azimuth', round);
  for (const p of round) {
    const off = valueAt(kept, p.t, 360) - p.v;
    assert.ok(Math.abs(off - 360 * Math.round(off / 360)) < 3, `off at ${p.t / s}`);
  }
});

test('writing into an empty lane leaves the rest of the song at the set value', () => {
  const lane = commit('gain', [], ride(2, 3, () => -20), 0, 3 * s);
  assert.equal(valueAt(lane, 0), 0);
  assert.equal(valueAt(lane, 1.9 * s), 0);
  assert.equal(valueAt(lane, 2.5 * s), -20);
  assert.equal(valueAt(lane, 3 * s + RETURN), 0);
  assert.equal(valueAt(lane, 60 * s), 0);
});

test('writing over a lane keeps it before and after', () => {
  const old = [at(0, -30), at(10, 0, 'step'), at(20, -6)];
  const lane = commit('gain', old, ride(4, 5, () => 3), 0, 5 * s);
  for (const t of [0, 1, 3.9, 6, 12, 19, 25]) {
    assert.ok(Math.abs(valueAt(lane, t * s) - valueAt(old, t * s)) < 0.01, `changed at ${t}`);
  }
  assert.equal(valueAt(lane, 4.5 * s), 3);
});

test('held to the stop, the last value lasts to it', () => {
  const lane = commit('gain', [], ride(1, 2, () => -10), 0, 8 * s);
  assert.equal(valueAt(lane, 7.9 * s), -10);
  assert.equal(valueAt(lane, 8 * s + RETURN), 0);
});

test('nothing taken changes nothing', () => {
  const old = [at(1, -3)];
  assert.deepEqual(commit('gain', old, [], 0, 5 * s), old);
});
