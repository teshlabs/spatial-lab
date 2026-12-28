import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAT, trimsOf } from '../src/control/speaker-out.ts';

test('kept speaker trims are read within their ranges, and damage is set aside', () => {
  const kept = JSON.stringify({ '5.1': [{ delayMs: 500, gainDb: -3 }, { gainDb: 'loud' }] });
  const trims = trimsOf(kept, '5.1', 6);
  assert.equal(trims.length, 6);
  assert.deepEqual(trims[0], { ...FLAT, delayMs: 100, gainDb: -3 });
  assert.deepEqual(trims[1], FLAT);
  assert.deepEqual(trimsOf('{', '7.1.4', 12)[11], FLAT);
});
