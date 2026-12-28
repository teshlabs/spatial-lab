import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Held, type Peaks } from '../src/audio/held.ts';

const reading = (ear: number, truePeak = ear): Peaks => ({ ears: [ear, ear], truePeak });

test('a reading is shown the delay after it was made', () => {
  const held = new Held();
  const shown: number[] = [];
  for (let i = 0; i < 20; i++) shown.push(held.read(reading(i), i * 10, 50).ears[0]);
  assert.equal(shown[19], 14);
});

test('with no delay the reading itself is shown', () => {
  const held = new Held();
  held.read(reading(-3), 0, 0);
  assert.equal(held.read(reading(-9), 10, 0).ears[0], -9);
});

test('a peak between two looks is not lost', () => {
  const held = new Held();
  held.read(reading(-20), 0, 100);
  held.read(reading(-1), 10, 100);
  held.read(reading(-30), 20, 100);
  assert.deepEqual(held.read(reading(-40), 200, 100), { ears: [-1, -1], truePeak: -1 });
});

test('a loud reading does not stay on the meter', () => {
  const held = new Held();
  held.read(reading(-1), 0, 30);
  let last = -1;
  for (let i = 1; i < 30; i++) last = held.read(reading(-40), i * 10, 30).ears[0];
  assert.equal(last, -40);
});
