import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barAt, beatFrames, gridLines, snapFrame, spanAt, spans } from '../src/session/view.ts';

// 120 in four to bar 3 (8 beats, 4 s), then 90 in three.
const tempo = { bpm: 120, beats: 4, unit: 4, changes: [{ bar: 3, bpm: 90, beats: 3, unit: 4 }] };
const second = 48000;

test('bars are counted through changes of tempo and time', () => {
  assert.deepEqual(spans(tempo).map((s) => [s.frame, s.bar]), [[0, 1], [4 * second, 3]]);
  assert.deepEqual([0, 2 * second, 4 * second, 6 * second].map((f) => barAt(tempo, f)), [1, 2, 3, 4]);
  assert.equal(spanAt(tempo, 4 * second - 1).bpm, 120);
  assert.equal(spanAt(tempo, 4 * second).bpm, 90);
});

test('snapping and the grid count from the last change', () => {
  const beat = beatFrames(90);
  assert.equal(snapFrame(tempo, '1/4', 4 * second + 1.4 * beat), 4 * second + beat);
  assert.equal(snapFrame(tempo, 'bar', 4 * second + 2 * beat), 4 * second + 3 * beat);
  // A step that would pass the next change stops on it.
  assert.equal(snapFrame({ ...tempo, changes: [{ bar: 2, bpm: 90, beats: 4, unit: 4 }] }, 'bar', 1.9 * second), 2 * second);
  const bars = gridLines(tempo, 0, 8 * second, 1, false);
  assert.deepEqual(bars.map((l) => [l.bar, l.frame / second]), [[1, 0], [2, 2], [3, 4], [4, 6]]);
  assert.equal(gridLines(tempo, 0, 4 * second, 1).filter((l) => l.strong).length, 2);
});
