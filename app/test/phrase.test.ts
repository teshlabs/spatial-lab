// The clip editor's sums: hits and gaps found from a level curve, takes chosen part by part,
// and clips that play the same part of a take whatever shape it is in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseTake, cleanGaps, hits, madeId, PLAIN, reshape, reshaped, splitAt } from '../src/clip/phrase.ts';
import type { AudioRef, Clip } from '../src/project.ts';

const RATE = 48000;
const clip = (start: number, length: number, extra: Partial<Clip> = {}): Clip =>
  ({ id: `c${start}`, audio: 'a', start, offset: start, length, gainDb: 0, fadeIn: 0, fadeOut: 0, ...extra });
let n = 0;
const id = () => `n${n++}`;
/** Half a second of sound at the start of each second, falling away. */
const beats = (from: number) => {
  const into = from % RATE;
  return into < RATE / 2 ? 0.5 * Math.exp(-into / 4800) : 0;
};

test('a hit is where the level jumps, not where it falls', () => {
  const found = hits(beats, { from: 0, to: 4 * RATE });
  assert.equal(found.length, 3);
  found.forEach((at, i) => assert.ok(Math.abs(at - (i + 1) * RATE) <= 256, `${at}`));
});

test('the gaps come out, and what is left is where it was', () => {
  const own = (_: Clip, from: number) => beats(from);
  const kept = cleanGaps([clip(0, 3 * RATE)], own, id);
  assert.equal(kept.length, 3);
  for (const [i, c] of kept.entries()) {
    assert.ok(Math.abs(c.start - i * RATE) <= 0.03 * RATE, `starts at ${c.start}`);
    assert.equal(c.offset, c.start, 'each still plays its own moment');
    assert.ok(c.length > 0.2 * RATE && c.length < 0.5 * RATE, `lasts ${c.length}`);
  }
  assert.deepEqual(cleanGaps([clip(0, RATE)], () => 0.5, id).length, 1);
  // A clip fading out into the next hit ends with its own note, leaving no sliver of the other.
  assert.equal(cleanGaps([clip(0, RATE + 240, { fadeOut: 240 })], own, id).length, 1);
});

test('a part played from another take stays in step, and hands over smoothly', () => {
  const parts = splitAt([clip(0, 3 * RATE)], [RATE, 2 * RATE], id);
  const mixed = chooseTake(parts, { from: RATE, to: 2 * RATE }, 'b', 3 * RATE, id);
  assert.deepEqual(mixed.map((c) => c.audio), ['a', 'b', 'a']);
  assert.deepEqual(mixed.map((c) => [c.start, c.offset]), [[0, 0], [RATE, RATE], [2 * RATE, 2 * RATE]]);
  const cross = 0.005 * RATE;
  assert.deepEqual([mixed[0]!.length, mixed[0]!.fadeOut, mixed[1]!.fadeIn], [RATE + cross, cross, cross]);
  assert.deepEqual([mixed[1]!.length, mixed[1]!.fadeOut, mixed[2]!.fadeIn], [RATE + cross, cross, cross]);
  // Back again leaves three clips of the first take.
  const back = chooseTake(mixed, { from: RATE, to: 2 * RATE }, 'a', 3 * RATE, id);
  assert.deepEqual(back.map((c) => c.audio), ['a', 'a', 'a']);
});

test('a clip plays the same part of its take through any shape and back', () => {
  const c = clip(0, 2000, { offset: 1000 });
  const long = { ...PLAIN, stretch: 2 };
  assert.deepEqual(reshaped(c, PLAIN, long, 10000), { offset: 2000, length: 4000 });
  assert.deepEqual(reshaped(c, PLAIN, { ...PLAIN, reverse: true }, 10000), { offset: 7000, length: 2000 });
  const there = reshaped(c, PLAIN, { ...long, reverse: true }, 10000);
  assert.deepEqual(reshaped({ ...c, ...there }, { ...long, reverse: true }, PLAIN, 10000), { offset: 1000, length: 2000 });
});

test('a stretched phrase stretches its places, and a turned one turns their order', () => {
  const take: AudioRef = { id: 'a', channels: 1, frames: 10 * RATE };
  const clips = [clip(RATE, RATE), clip(3 * RATE, RATE, { fadeIn: 480 })];
  const span = { from: RATE, to: 4 * RATE };
  const made = (s: typeof PLAIN): AudioRef => ({ id: madeId('a', s, false), channels: 1, frames: 10 * RATE * s.stretch, made: { of: 'a', ...s, voice: false } });
  const long = { ...PLAIN, stretch: 1.5 };
  const stretched = reshape(clips, [take, made(long)], long, false, span);
  assert.deepEqual(stretched.clips.map((c) => [c.start, c.length]), [[RATE, 1.5 * RATE], [4 * RATE, 1.5 * RATE]]);
  assert.equal(stretched.span.to, 5.5 * RATE);
  const turned = reshape(clips, [take, made({ ...PLAIN, reverse: true })], { ...PLAIN, reverse: true }, false, span);
  // The later clip now comes first, and its fade in has become its fade out.
  assert.deepEqual(turned.clips.map((c) => [c.start, c.fadeIn, c.fadeOut]), [[RATE, 0, 480], [3 * RATE, 0, 0]]);
  assert.equal(madeId('a', PLAIN, true), 'a', 'left alone it is the take itself');
});
