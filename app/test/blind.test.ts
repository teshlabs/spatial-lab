import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answered, csv, finished, interval, report, sitting, tally, verdict, type Answer, type BlindTest, type Said } from '../src/blind/test.ts';
import { captureMix, emptyProject } from '../src/project.ts';

const mix = captureMix(emptyProject('t'));
const make = (planned: number, self = false): BlindTest => ({
  id: 'abc', title: 'A "change", of sorts', created: '2026-01-01', from: 0, to: 48000, self, planned, answers: [], entry: null,
  versions: [{ label: 'Before', mix, renderer: 'heads' }, { label: 'After', mix, renderer: 'heads' }],
});

/** Every listener picks `version` on the real pair, and hears nothing on the identical one. */
function answer(t: BlindTest, listeners: number, version: (listener: number) => 0 | 1 | 'none') {
  for (let listener = answered(t) + 1; listener <= listeners; listener++) {
    for (const trial of sitting(t, listener)) {
      const wanted = version(listener);
      const said: Said = trial.same || wanted === 'none' ? 'none' : trial.x === wanted ? 'x' : 'y';
      t.answers.push({ ...trial, listener, prefer: said, clearer: said, easier: 'none' } satisfies Answer);
    }
  }
  return t;
}

test('every four listeners meet each version as X and each trial first, equally often', () => {
  const t = make(16);
  for (let block = 0; block < 4; block++) {
    const ways = [0, 1, 2, 3].map((i) => {
      const trials = sitting(t, 4 * block + i + 1);
      assert.equal(trials.length, 2);
      const real = trials.find((x) => !x.same)!;
      const same = trials.find((x) => x.same)!;
      assert.notEqual(real.x, real.y);
      assert.equal(same.x, same.y);
      return `${real.x}${trials[0]!.same}`;
    });
    assert.equal(new Set(ways).size, 4);
  }
  assert.deepEqual(sitting(t, 3), sitting(t, 3), 'the order is the same each time it is asked for');
});

test('the exact interval matches published values', () => {
  const close = (got: [number, number], want: [number, number]) =>
    got.forEach((v, i) => assert.ok(Math.abs(v - want[i]!) < 5e-4, `${got} is not ${want}`));
  close(interval(8, 10), [0.4439, 0.9748]);
  close(interval(0, 10), [0, 0.3085]);
  close(interval(10, 10), [0.6915, 1]);
  close(interval(50, 100), [0.3983, 0.6017]);
  close(interval(0, 0), [0, 1]);
});

test('listeners move a standing only when the whole interval is past one half', () => {
  const clear = answer(make(12), 12, (l) => (l <= 10 ? 1 : 0));
  assert.ok(finished(clear));
  assert.equal(verdict(clear, 'hunch'), 'supported');
  assert.deepEqual([tally(clear, 'prefer').first, tally(clear, 'prefer').second], [2, 10]);
  assert.equal(verdict(answer(make(12), 12, (l) => (l <= 9 ? 1 : 0)), 'hunch'), null);
  assert.equal(verdict(answer(make(12), 12, (l) => (l <= 10 ? 0 : 1)), 'supported'), 'rejected');
  assert.equal(verdict(answer(make(12), 12, () => 'none'), 'hunch'), null);
  assert.equal(verdict(answer(make(12), 11, () => 1), 'hunch'), null, 'not before every listener has answered');
});

test('a self check needs the same pick every time, and settles nothing listeners have', () => {
  const always = answer(make(4, true), 4, () => 1);
  const never = answer(make(4, true), 4, () => 0);
  assert.equal(verdict(always, 'hunch'), 'repeated');
  assert.equal(verdict(always, 'supported'), null);
  assert.equal(verdict(never, 'repeated'), 'rejected');
  assert.equal(verdict(never, 'supported'), null);
  assert.equal(verdict(answer(make(4, true), 4, (l) => (l === 2 ? 0 : 1)), 'hunch'), null);
});

test('names stay hidden until the last answer is in', () => {
  const t = answer(make(8), 7, () => 1);
  const early = JSON.stringify(report(t)) + csv(t);
  assert.ok(!early.includes('Before') && !early.includes('After') && !early.includes('identical'), early);
  answer(t, 8, () => 1);
  const full = report(t);
  assert.ok(full.complete);
  const rows = csv(t).trim().split('\n');
  assert.equal(rows.length, 17);
  assert.equal(rows[0], 'listener,pair,x,y,prefer,clearer,easier');
  assert.ok(rows.some((r) => r.includes('different,Before,After') || r.includes('different,After,Before')));
});
