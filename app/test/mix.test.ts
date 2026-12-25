import assert from 'node:assert/strict';
import { test } from 'node:test';
import { History } from '../src/history.ts';
import { applyMix, captureMix, emptyProject, newSound, render, sameMix, trimmed, type Project } from '../src/project.ts';
import { setPoints } from '../src/session/view.ts';

const song = (): Project => ({
  ...emptyProject('Song'),
  sounds: ['vox', 'keys'].map((name) => newSound({ id: name, channels: 1, frames: 48000 }, name)),
});

test('a kept mix comes back, apart from names and roles', () => {
  const p = song();
  const kept = captureMix(p);
  p.sounds[0]!.azimuth = 40;
  p.sounds[0]!.role = 'others';
  p.sounds[0]!.motion = [{ t: 0, x: 1, y: 0, z: 0 }];
  p.layout = '7.1';
  assert.ok(!sameMix(captureMix(p), kept));
  applyMix(p, kept);
  assert.ok(sameMix(captureMix(p), kept));
  assert.equal(p.sounds[0]!.role, 'others');
});

test('one gesture is one step of undo', () => {
  const history = new History<number>();
  history.record('drag', 0, () => 1);
  history.record('drag', 500, () => 2);
  history.record('drag', 1400, () => 3);
  history.record('drag', 5000, () => 4);      // a new one: too long after
  history.record('', 5001, () => 5);
  history.record('', 5002, () => 6);          // changes with no key never join
  history.record('held', 6000, () => 7, Infinity);
  history.record('held', 60000, () => 8, Infinity);
  assert.deepEqual([history.undo(), history.undo(), history.undo(), history.undo(), history.undo(), history.undo()], [7, 6, 5, 4, 1, undefined]);
});

test('Stereo plays the stereo mix alone, or the sounds with nothing placed', () => {
  const p = song();
  p.sounds[0]!.azimuth = 90;
  p.sounds[0]!.motion = [{ t: 0, x: 0, y: 1, z: 0 }];
  p.sounds[1]!.gainDb = -20;
  p.layout = '5.1';

  const stems = render(p, 'stereo', -6);
  assert.equal(stems.layout, 'free');
  assert.deepEqual(stems.paths, [null, null]);
  assert.deepEqual(stems.settings.map((s) => [s.azimuth, s.mode]), [[0, 'dry'], [0, 'dry']]);
  // A mono file is at its own level in both channels, not shared out between them.
  assert.ok(Math.abs(stems.settings[1]!.gain - 10 ** (-26 / 20) * Math.SQRT2) < 1e-9);

  p.reference = { id: 'mix', channels: 2, frames: 48000 };
  assert.deepEqual(render(p, 'stereo').settings.map((s) => s.gain), [0, 0, 1]);
  p.reference.channels = 1;
  assert.equal(render(p, 'stereo').settings[2]!.gain, Math.SQRT2);
  const space = render(p, 'space');
  assert.equal(space.layout, '5.1');
  assert.equal(space.settings[2]!.gain, 0);
  assert.equal(space.settings[0]!.azimuth, 90);
  assert.ok(space.paths[0]);
});

test('a render given the trim afterwards is the render made with it, automated sounds and all', () => {
  const p = song();
  setPoints(p, p.sounds[0]!.id, 'gain', [{ t: 0, v: -6, join: 'line' }, { t: 48000, v: 0, join: 'line' }]);
  const after = trimmed(render(p, 'space'), 4);
  const made = render(p, 'space', 4);
  assert.ok(made.moves.length > 0);
  assert.deepEqual(after.moves.map((m) => m.scale), made.moves.map((m) => m.scale));
  assert.deepEqual(after.settings.map((s) => s.gain.toFixed(9)), made.settings.map((s) => s.gain.toFixed(9)));
});
