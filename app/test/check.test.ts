import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, summarise, Timing } from '../src/check/stats.ts';

test('the summary counts blocks over budget and ignores one stray block in the verdict', () => {
  const timing = new Timing();
  for (let i = 0; i < 9999; i++) timing.add(0.5);
  timing.add(9);
  const s = summarise(timing);
  assert.equal(s.over, 1);
  assert.equal(s.worstMs, 9);
  assert.ok(Math.abs(s.slowMs - 0.51) < 1e-9);
  assert.equal(judge(s, 0, true), 'pass');
  assert.equal(judge(s, 1, true), 'fail');
});

test('a slow engine fails, and the coarse clock judges only the average', () => {
  const timing = new Timing();
  for (let i = 0; i < 1000; i++) timing.add(i % 100 === 0 ? 2 : 1);
  const s = summarise(timing);
  assert.equal(judge(s, 0, true), 'fail');
  assert.equal(judge(s, 0, false), 'pass');
});
