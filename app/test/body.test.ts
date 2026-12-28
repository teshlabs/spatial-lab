import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyProject, newSound, render } from '../src/project.ts';

test('a song says nothing of a sound\'s shape unless it was asked for', () => {
  const p = emptyProject('Song');
  p.sounds.push(newSound({ id: 'a', channels: 1, frames: 48000 }, 'vox'));
  // New songs hear a sound close to the head as near.
  assert.equal(render(p, 'space').settings[0]!.body?.near, true);
  delete p.near;
  // As a song made before this was.
  assert.equal(render(p, 'space').settings[0]!.body, undefined);
  Object.assign(p.sounds[0]!, { facing: 90, muffle: 0.5 });
  assert.deepEqual(render(p, 'space').settings[0]!.body, { facing: 90, opening: 360, muffle: 0.5, doppler: false, near: false });
  assert.equal(render(p, 'stereo').settings[0]!.body, undefined);
});
