import assert from 'node:assert/strict';
import test from 'node:test';
import { bakeKey, type BakeJob } from '../src/native/bake.ts';

test('a timeline is made again only when something that moves has changed', () => {
  const lane = { control: 'azimuth', points: [{ t: 0, v: 0, join: 'line' }] };
  const job = (): BakeJob => ({
    state: {
      settings: [{ azimuth: 10 }, { azimuth: 20 }] as never,
      effects: [[], []],
      spaces: [null, null, null],
      moves: [{ source: 1, lanes: [lane] }] as never,
    },
    channels: [1, 2],
    length: 48000,
    tilt: 0,
  });
  const before = bakeKey(job());

  const still = job();
  (still.state.settings[0] as { azimuth: number }).azimuth = 90;
  assert.equal(bakeKey(still), before, 'a sound that stays put was dragged');

  const moving = job();
  (moving.state.settings[1] as { azimuth: number }).azimuth = 90;
  assert.notEqual(bakeKey(moving), before);
});
