import assert from 'node:assert/strict';
import { test } from 'node:test';
import { History } from '../src/history.ts';
import { emptyProject, newSound } from '../src/project.ts';
import { stepName } from '../src/step-name.ts';

test('a step undone can be redone, until something else is changed', () => {
  const history = new History<number>();
  let value = 0;
  for (const next of [1, 2, 3]) {
    history.record('', next * 5000, () => value);
    value = next;
  }
  const back = () => {
    const previous = history.undo()!;
    history.undone(value);
    value = previous;
  };
  back();
  back();
  assert.equal(value, 1);
  assert.deepEqual([history.size, history.ahead], [1, 2]);
  assert.deepEqual(history.all(value), [0, 1, 2, 3]);
  value = history.redo(value)!;
  assert.equal(value, 2);
  history.record('', 90000, () => value);
  value = 9;
  assert.equal(history.ahead, 0);
  assert.equal(history.redo(value), undefined);
  back();
  assert.equal(value, 2);
});

test('each step is named for what it changed', () => {
  const before = emptyProject('Song');
  before.sounds.push(newSound({ id: 'a', channels: 1, frames: 48000 }, 'vox'), newSound({ id: 'b', channels: 1, frames: 48000 }, 'keys'));
  const after = (change: (p: typeof before) => void) => {
    const p = structuredClone(before);
    change(p);
    return stepName(before, p);
  };
  assert.equal(after((p) => (p.sounds[0]!.azimuth = 40)), 'Moved vox');
  assert.equal(after((p) => p.sounds.forEach((s) => (s.gainDb = -3))), 'Level of 2 sounds');
  assert.equal(after((p) => (p.sounds[1]!.mute = true)), 'Mute on keys');
  assert.equal(after((p) => p.sounds.pop()), 'Removed keys');
  assert.equal(after((p) => (p.tempo = { ...p.tempo, bpm: 90 })), 'Tempo changed');
  assert.equal(after((p) => (p.environment = 'cathedral')), 'Space changed');
});
