import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestsBed } from '../src/project.ts';

test('ambience and wide layers are suggested for the bed, parts with a place are not', () => {
  for (const name of ['03 Drum_Room.wav', 'OH.wav', 'warm pad.flac', 'Crowd.mp3', 'Vox reverb.wav']) assert.ok(suggestsBed(name), name);
  for (const name of ['Lead vox.wav', 'Kick.wav', 'Ohene guitar.wav', 'Bathroom sax.wav']) assert.ok(!suggestsBed(name), name);
});
