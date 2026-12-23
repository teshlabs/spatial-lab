import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Automator } from '../src/automation.ts';
import { RATE, type Engine, type SourceSettings } from '../src/audio/engine.ts';
import { newMovement, phaseAt, placeAt, SHAPES, travelOf, type Figure } from '../src/movement.ts';
import { applyMix, captureMix, emptyProject, newSound, render, upgrade } from '../src/project.ts';

const at = (f: Figure, phase: number, who = 0, seconds = 0): number[] => {
  const out = new Float64Array(3);
  placeAt(f, phase, who, seconds, out);
  return [...out];
};
const near = (got: number[], want: number[], within = 1e-9) =>
  assert.ok(got.every((v, k) => Math.abs(v - want[k]!) < within), `${got} is not ${want}`);

test('a circle starts ahead, goes left, and spaces its sounds along it', () => {
  const circle = { ...newMovement('m', 'circle', ['a', 'b']), size: 2 };
  near(at(circle, 0), [2, 0, 0]);
  near(at(circle, 0.25), [0, 2, 0]);
  assert.equal(circle.apart, 180);
  near(at(circle, 0, 1), [-2, 0, 0]);
  near(at({ ...circle, tilt: 90 }, 0.25), [0, 0, 2]);
  near(at({ ...circle, height: 1, stretch: 0.5 }, 0), [1, 0, 1]);
});

test('every shape closes on itself without jumps and keeps clear of the head', () => {
  const drawn: [number, number][] = [[1, 0], [0, 1], [-1, -1]];
  for (const shape of SHAPES) {
    for (const size of [0.6, 1.5, 3]) {
      const f = { ...newMovement('m', shape, ['a']), shape, size, drawn };
      for (let who = 0; who < 3; who++) {
        let last = at(f, 0.9999, who);
        for (let i = 0; i <= 2000; i++) {
          const p = at(f, i / 2000, who);
          const step = Math.hypot(p[0]! - last[0]!, p[1]! - last[1]!, p[2]! - last[2]!);
          assert.ok(step < 0.2, `${shape} ${size} jumps ${step.toFixed(2)} m at ${i / 2000}`);
          assert.ok(Math.hypot(...p) > 0.499, `${shape} ${size} goes through the head`);
          last = p;
        }
      }
    }
  }
});

test('wandering is the same every time and stays near the path', () => {
  const f = { ...newMovement('m', 'circle', ['a']), wander: 1 };
  near(at(f, 0.2, 0, 7.5), at(f, 0.2, 0, 7.5));
  const [x, y, z] = at(f, 0, 0, 7.5);
  assert.ok(Math.hypot(x! - 1.5, y!, z!) < 0.8);
});

test('the tempo times a lap; a finger and loudness have their own points', () => {
  const m = { ...newMovement('m', 'circle', ['a']), bars: 2 as const };
  // Two bars of four at 120 are four seconds.
  assert.equal(phaseAt(travelOf(m, 0, 4, 120), 6 * RATE), 1.5);
  assert.equal(travelOf(m, 0, 4, null).lap, ((2 * 4 * 60) / 100) * RATE);
  const led = { ...m, driver: 'finger' as const, finger: [{ t: 0, v: 0, join: 'line' as const }, { t: RATE, v: 0.5, join: 'line' as const }] };
  assert.equal(phaseAt(travelOf(led, 0, 4, 120), RATE / 2), 0.25);
  assert.equal(phaseAt(travelOf(led, 0, 4, 120), 9 * RATE), 0.5, 'it stays where the finger left it');
  const loud = { ...m, driver: 'loudness' as const, travel: { from: '', points: [{ t: 0, v: 0, join: 'line' as const }, { t: 8 * RATE, v: 8, join: 'line' as const }] } };
  assert.equal(phaseAt(travelOf(loud, 0, 4, 120), 2 * RATE), 0.5, 'two seconds of travel is half a lap of four');
});

test('playing moves a sound along, over its recorded path and position lanes', () => {
  const p = emptyProject('song');
  p.tempo.bpm = 120;
  const sound = newSound({ id: 'a', channels: 1, frames: 8 * RATE }, 'keys');
  sound.motion = [{ t: 0, x: 1, y: 0, z: 0 }, { t: 1, x: 0, y: 1, z: 0 }];
  p.sounds.push(sound);
  p.lanes.push({ target: 'a', control: 'azimuth', points: [{ t: 0, v: 45, join: 'line' }] });
  p.movements.push({ ...newMovement('m', 'circle', ['a']), bars: 2 });
  const r = render(p, 'space');
  assert.deepEqual(r.paths, [null]);
  assert.deepEqual(r.moves[0]!.lanes, []);
  const seen: SourceSettings[] = [];
  const engine = { setSource: (_: number, __: number, s: SourceSettings) => seen.push({ ...s }), setEffects: () => {} } as unknown as Engine;
  const automator = new Automator();
  automator.setSettings(r.settings);
  automator.setMoves(r.moves);
  automator.apply(engine, [1], RATE);
  near([seen.at(-1)!.azimuth, seen.at(-1)!.elevation, seen.at(-1)!.distance], [90, 0, 1.5], 1e-6);
  automator.apply(engine, [1], RATE);
  assert.equal(seen.length, 1, 'nothing is said while nothing moves');
  assert.equal(render(p, 'stereo').moves.length, 0);
});

test('a kept mix brings back its movements and leaves those of later sounds', () => {
  const p = emptyProject('song');
  for (const id of ['a', 'b']) p.sounds.push(newSound({ id, channels: 1, frames: 96 }, id));
  p.movements.push(newMovement('m', 'circle', ['a']));
  const kept = captureMix(p);
  p.movements[0]!.shape = 'square';
  p.sounds.push(newSound({ id: 'c', channels: 1, frames: 96 }, 'c'));
  p.movements[0]!.members.push('c');
  applyMix(p, kept);
  assert.deepEqual(p.movements.map((m) => [m.shape, m.members]), [['circle', ['a', 'c']]]);
  const old = structuredClone(p) as unknown as { movements?: unknown };
  delete old.movements;
  assert.deepEqual(upgrade(old as never).movements, []);
});
