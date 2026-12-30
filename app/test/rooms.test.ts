import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENVIRONMENT } from '../src/audio/engine.ts';
import { ENVIRONMENTS, spaceOfEnvironment } from '../src/environments.ts';
import { emptyProject, render } from '../src/project.ts';
import { ROOM_FIGURES } from '../src/roomFigures.ts';

test('a song from before the second room model is given the numbers it always had', () => {
  for (const room of ENVIRONMENTS) {
    if (!room.space) continue;
    assert.deepEqual(spaceOfEnvironment(room.id), room.space);
    assert.equal(room.space.length, 9);
  }
  const old = emptyProject('old');
  delete old.rooms;
  assert.deepEqual(render(old, 'space').environment, ENVIRONMENTS[1].space);
});

test('a song made before the car was measured keeps its car', () => {
  const song = emptyProject('car');
  song.environment = 'car';
  assert.equal(render(song, 'space').environment![9], 5);
  song.rooms = 2;
  assert.equal(render(song, 'space').environment![9], 4);
});

test('a new song has the second model: every number the engine reads, and measured figures', () => {
  const song = emptyProject('new');
  assert.equal(song.rooms, 3);
  for (const room of ENVIRONMENTS) {
    if (!room.space) continue;
    song.environment = room.id;
    const numbers = render(song, 'space').environment!;
    assert.equal(numbers.length, ENVIRONMENT, room.id);
    assert.ok(numbers[9]! >= 1 && numbers[9]! <= 5, room.id);
    assert.ok(ROOM_FIGURES[room.id], `no measured figures for ${room.id}`);
  }
});
