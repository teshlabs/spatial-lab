import assert from 'node:assert/strict';
import { test } from 'node:test';
import { place, type Box } from '../src/stage/labels.ts';

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('names of sounds that crowd together do not cover each other, the balls or the buttons', () => {
  const sounds = Array.from({ length: 24 }, (_, i) => ({ index: i, x: 200 + (i % 6) * 34, y: 180 + Math.floor(i / 6) * 34, radius: 12, across: 40 }));
  const button = { x: 0, y: 0, width: 120, height: 150 };
  const names = place(sounds, [button], 500, 400);
  assert.ok(names.length >= 18, `${names.length} of 24 named`);
  assert.equal(names[0]!.index, 0);
  for (const a of names) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= 500 && a.y + a.height <= 400);
    assert.ok(!overlaps(a, button));
    for (const b of names) if (a !== b) assert.ok(!overlaps(a, b), `${a.index} and ${b.index}`);
    for (const s of sounds) assert.ok(!overlaps(a, { x: s.x - 12, y: s.y - 12, width: 24, height: 24 }));
  }
});
