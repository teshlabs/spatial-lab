import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUDGET_MS, judgeLoad } from '../src/audio/governor.ts';

test('a late block now and then is made up from the buffer, so nothing is given up', () => {
  assert.equal(judgeLoad({ average: 0.3 * BUDGET_MS, slow: 1.4 * BUDGET_MS }, true), 'hold');
  assert.equal(judgeLoad({ average: 0.3 * BUDGET_MS, slow: 1.6 * BUDGET_MS }, true), 'down');
});

test('a high average gives way whether or not blocks are timed', () => {
  assert.equal(judgeLoad({ average: 0.71 * BUDGET_MS, slow: 0.9 * BUDGET_MS }, true), 'down');
  assert.equal(judgeLoad({ average: 0.71 * BUDGET_MS, slow: null }, false), 'down');
  assert.equal(judgeLoad({ average: 0.69 * BUDGET_MS, slow: null }, false), 'hold');
});

test('a middling average asks for the blocks to be timed', () => {
  assert.equal(judgeLoad({ average: 0.4 * BUDGET_MS, slow: null }, true), 'hold');
  assert.equal(judgeLoad({ average: 0.5 * BUDGET_MS, slow: null }, true), 'time it');
});
