import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newEffect } from '../src/effects.ts';
import { BED_GROUP, emptyProject, newSound, render } from '../src/project.ts';

test('the bed\'s EQ and compressor go to the sounds in the bed, with one detector', () => {
  const p = emptyProject('Song');
  p.sounds = ['a', 'b', 'c'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  p.sounds[0]!.bed = p.sounds[1]!.bed = true;
  p.groups = [{ id: 'g', name: 'G', gainDb: 0, mute: false, solo: false, glue: newEffect('mainland') } as (typeof p.groups)[number]];
  p.sounds[1]!.group = 'g';
  p.bedBus = { eq: newEffect('bedeq'), glue: newEffect('mainland') };
  const made = render(p, 'space').effects;
  for (const k of [0, 1]) {
    assert.deepEqual(made[k]!.map((e) => e.type), ['bedeq', 'mainland']);
    assert.equal(made[k]![1]!.p.at(-1), BED_GROUP);
  }
  assert.deepEqual(made[2], []);
  // Stereo has no bed; a group's compressor is heard there as before.
  assert.deepEqual(render(p, 'stereo').effects.map((e) => e.map((x) => x.type)), [[], ['mainland'], []]);
});
