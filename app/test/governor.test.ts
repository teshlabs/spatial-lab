import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUDGET_MS, judgeLoad } from '../src/audio/governor.ts';

test('timed blocks decide on the slowest in a thousand', () => {
  assert.equal(judgeLoad({ average: 0.5, slow: 0.59 * BUDGET_MS }, true), 'hold');
  assert.equal(judgeLoad({ average: 0.5, slow: 0.61 * BUDGET_MS }, true), 'down');
});

test('a high average asks for the blocks to be timed', () => {
  assert.equal(judgeLoad({ average: 0.2 * BUDGET_MS, slow: null }, true), 'hold');
  assert.equal(judgeLoad({ average: 0.25 * BUDGET_MS, slow: null }, true), 'time it');
});

test('without a fine clock the average decides alone', () => {
  assert.equal(judgeLoad({ average: 0.35 * BUDGET_MS, slow: null }, false), 'hold');
  assert.equal(judgeLoad({ average: 0.45 * BUDGET_MS, slow: null }, false), 'down');
});
