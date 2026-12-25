import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bedded } from '../src/export/surround.ts';
import type { Render } from '../src/project.ts';

const render = (gains: number[], moving: number[] = []) =>
  ({
    settings: gains.map((gain) => ({ gain })),
    paths: gains.map((_, i) => (moving.includes(i) ? [{ t: 0, x: 1, y: 0, z: 0 }] : null)),
  }) as unknown as Render;

test('every sound is an object while the file has room', () => {
  assert.deepEqual(bedded([2, 1, 2], render([1, 1, 1]), 5), []);
});

test('past that, still sounds later in the song go into the bed, and silent ones take no room', () => {
  assert.deepEqual(bedded([2, 2, 2, 1], render([1, 0, 1, 1]), 4), [3]);
  // The moving sound keeps its place ahead of earlier still ones.
  assert.deepEqual(bedded([2, 2, 2], render([1, 1, 1], [2]), 4), [1]);
});
