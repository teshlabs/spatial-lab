import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMidi } from '../src/control/midi.ts';
import { scaled } from '../src/control/targets.ts';

test('knobs and keys are read, through running status and clock bytes', () => {
  const found = parseMidi(new Uint8Array([0xb0, 7, 127, 0xf8, 10, 0, 0x91, 60, 100, 60, 0, 0x80, 60, 0, 0xc0, 5, 0xb2, 1, 64]));
  assert.deepEqual(found.map((m) => [m.source, Math.round(m.value * 127), m.press]), [
    ['cc 1:7', 127, false], ['cc 1:10', 0, false], ['note 2:60', 100, true], ['cc 3:1', 64, false],
  ]);
});

test('a cut-off message and system bytes are passed over', () => {
  assert.deepEqual(parseMidi(new Uint8Array([0xb0, 7])), []);
  assert.deepEqual(parseMidi(new Uint8Array([0xf0, 1, 2, 3, 0xf7, 9, 9])), []);
});

test('a knob covers its range, with its middle straight ahead', () => {
  assert.equal(scaled('gain', 0), -60);
  assert.equal(scaled('gain', 1), 12);
  assert.equal(scaled('azimuth', 64 / 127), 0);
  assert.equal(scaled('azimuth', 0), 180);
  assert.equal(scaled('azimuth', 1), -180);
});
