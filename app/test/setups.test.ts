import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYOUTS } from '../src/audio/engine.ts';
import { ORDER, SETUPS } from '../src/setups.ts';

test('every setup is offered, and names each channel of its file', () => {
  assert.deepEqual([...ORDER].sort(), [...LAYOUTS].sort());
  for (const [id, s] of Object.entries(SETUPS)) {
    assert.equal(s.order.split(' ').length, s.channels, id);
    // A mask says one speaker per bit.
    if (s.mask) assert.equal(s.mask.toString(2).replaceAll('0', '').length, s.channels, id);
  }
});
