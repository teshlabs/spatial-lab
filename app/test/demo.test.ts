import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_SECONDS, demoTracks, PHRASES } from '../src/demo.ts';
import { NO_SPACE, spaceSettings } from '../src/make-space.ts';

const rms = (x: Float32Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from * 48000; i < to * 48000; i++) sum += x[i]! ** 2;
  return Math.sqrt(sum / ((to - from) * 48000));
};

test('the demo song is five sounds that do not clip, and the same every time', () => {
  const tracks = demoTracks();
  assert.equal(tracks.length, 5);
  for (const t of tracks) {
    for (const c of t.channels) {
      assert.equal(c.length, DEMO_SECONDS * 48000);
      let peak = 0;
      for (const v of c) peak = Math.max(peak, Math.abs(v));
      assert.ok(peak > 0.02 && peak < 0.9, `${t.name} peaks at ${peak}`);
    }
  }
  assert.deepEqual(demoTracks()[0]!.channels[0], tracks[0]!.channels[0]);
});

test('the demo voice speaks in phrases with silence between', () => {
  const voice = demoTracks()[0]!.channels[0]!;
  for (const [from, to] of PHRASES) assert.ok(rms(voice, from, Math.floor(to)) > 0.0056 * 2);
  assert.equal(rms(voice, 0, 2), 0);
  assert.equal(rms(voice, 7, 8), 0);
});

test('making space is off until there is a voice to make it for', () => {
  assert.equal(spaceSettings({ ...NO_SPACE, mode: 'down' }, ['a']).mode, 'off');
  assert.equal(spaceSettings({ mode: 'down', voice: 'gone', amount: 1 }, ['a']).mode, 'off');
  assert.deepEqual(spaceSettings({ mode: 'dip', voice: 'b', amount: 0.5 }, ['a', 'b']), {
    mode: 'dip', voice: 1, downDb: 4, dipDb: 3, radians: 0.3,
  });
});
