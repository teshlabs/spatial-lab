// The timeline's arithmetic, the peaks it draws and the tempo it guesses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeChunk } from '../src/audio/compose.ts';
import { CHUNK } from '../src/audio/chunks.ts';
import { emptyProject, newSound, soundTrack, wholeClip } from '../src/project.ts';
import { PEAK_BLOCK, PeakBuilder, Peaks } from '../src/session/peaks.ts';
import { estimateTempo, Taps } from '../src/session/tempo.ts';
import { barAt, cut, drawPoints, putPoint, rows, snapStep, snapTo, trimEnd, trimStart } from '../src/session/view.ts';

test('peaks hold the loudest sample of each block, of either channel', () => {
  const audio = new Float32Array(PEAK_BLOCK * 3 * 2 + 20);
  audio[10] = 0.25;
  audio[PEAK_BLOCK * 2 + 1] = -1;
  const builder = new PeakBuilder(2);
  // In pieces that do not end on a block.
  builder.push(audio.subarray(0, 300));
  builder.push(audio.subarray(300));
  const blocks = builder.finish();
  assert.deepEqual([...blocks], [128, 255, 0, 0]);
  const peaks = new Peaks(blocks);
  assert.ok(Math.abs(peaks.height(0, PEAK_BLOCK) - 128 / 255) < 1e-9);
  assert.equal(peaks.height(0, PEAK_BLOCK * 4), 1);
  assert.equal(peaks.height(PEAK_BLOCK * 2, PEAK_BLOCK * 3), 0);
});

test('a far view of peaks still finds a single click', () => {
  const blocks = new Uint8Array(100000);
  blocks[70001] = 255;
  const peaks = new Peaks(blocks);
  assert.equal(peaks.height(0, 100000 * PEAK_BLOCK), 1);
  assert.equal(peaks.height(65536 * PEAK_BLOCK, 131072 * PEAK_BLOCK), 1);
  assert.equal(peaks.height(0, 65536 * PEAK_BLOCK), 0);
});

/** The levels of a drum part: strikes on every beat, softer ones between. */
function drums(bpm: number, seconds: number): Uint8Array {
  const levels = new Uint8Array(Math.round((seconds * 48000) / PEAK_BLOCK));
  const step = (48000 * 60) / bpm / 2 / PEAK_BLOCK;
  for (let k = 0; k * step < levels.length; k++) {
    const at = Math.round(k * step);
    const loud = k % 2 ? 90 : k % 4 ? 180 : 250;
    for (let i = 0; i < 12 && at + i < levels.length; i++) levels[at + i] = loud >> (i >> 2);
  }
  return levels;
}

test('the tempo of a drum part is found', () => {
  for (const bpm of [72, 92, 104, 128, 140]) {
    const found = estimateTempo(drums(bpm, 30))!;
    assert.ok(Math.abs(found - bpm) < 0.3, `${bpm} was heard as ${found}`);
  }
});

test('no tempo is claimed for silence, a held note or a scrap', () => {
  assert.equal(estimateTempo(new Uint8Array(6000)), null);
  assert.equal(estimateTempo(new Uint8Array(6000).fill(200)), null);
  assert.equal(estimateTempo(drums(100, 1)), null);
});

test('tapping gives the tempo of the taps and starts again after a pause', () => {
  const taps = new Taps();
  assert.equal(taps.tap(0), null);
  assert.equal(taps.tap(500), 120);
  assert.equal(taps.tap(1000), 120);
  assert.equal(taps.tap(9000), null);
  assert.equal(taps.tap(9600), 100);
});

const clip = (length = 48000) => wholeClip({ id: 'a', channels: 1, frames: length });

test('cut clips sound as the clip did before', async () => {
  const whole = { ...clip(), fadeIn: 1000, fadeOut: 2000, gainDb: -6 };
  const parts = cut(whole, 12345, 'b')!;
  assert.deepEqual(parts.map((c) => [c.start, c.offset, c.length]), [[0, 0, 12345], [12345, 12345, 35655]]);
  const read = async (_: string, __: number, first: number, frames: number) =>
    Float32Array.from({ length: frames }, (_, i) => Math.sin((first + i) / 9));
  const heard = async (clips: (typeof whole)[]) => {
    const s = newSound({ id: 'a', channels: 1, frames: 48000 }, 'a');
    s.clips = clips;
    const out = new Float32Array(CHUNK);
    await composeChunk(soundTrack(s), 0, read, out);
    return out;
  };
  assert.deepEqual(await heard(parts), await heard([whole]));
  assert.equal(cut(whole, 100, 'b'), null);
});

test('trimming keeps the audio where it was in the song', () => {
  const c = { ...clip(), start: 1000, offset: 2000, length: 10000 };
  assert.deepEqual(trimStart(c, 4000), { ...c, start: 4000, offset: 5000, length: 7000 });
  // No earlier than the recording starts, nor than the song does.
  assert.deepEqual([trimStart(c, -5000).start, trimStart(c, -5000).offset], [0, 1000]);
  assert.equal(trimStart(c, 1e9).length, 480);
  assert.equal(trimEnd(c, 2000, 48000).length, 1000);
  assert.equal(trimEnd(c, 1e9, 48000).length, 46000);
});

test('snapping follows the tempo, or time without one', () => {
  const tempo = { bpm: 120, beats: 4, unit: 4 };
  assert.equal(snapStep(tempo, 'bar'), 96000);
  assert.equal(snapStep(tempo, '1/4'), 24000);
  assert.equal(snapStep(tempo, '1/16'), 6000);
  assert.equal(snapStep({ ...tempo, unit: 8, beats: 6 }, '1/8'), 24000);
  assert.equal(snapStep({ ...tempo, bpm: null }, '1 s'), 48000);
  assert.equal(snapTo(13000, 6000), 12000);
  assert.equal(snapTo(-13000, 6000), 0);
  assert.equal(barAt(tempo, 0), 1);
  assert.equal(barAt(tempo, 96000 * 26), 27);
});

test('points are added in order, and a drawn line replaces what is under it', () => {
  const p = (t: number, v: number) => ({ t, v, join: 'line' as const });
  const points = [p(0, 0), p(100, 5), p(300, 1)];
  assert.deepEqual(putPoint(points, p(200, 2)).map((x) => x.t), [0, 100, 200, 300]);
  assert.deepEqual(putPoint(points, p(103, 9), 5).map((x) => [x.t, x.v]), [[0, 0], [103, 9], [300, 1]]);
  const straight = Array.from({ length: 50 }, (_, i) => p(50 + i * 4, i));
  assert.deepEqual(drawPoints(points, straight, 0.5).map((x) => [x.t, x.v]), [[0, 0], [50, 0], [246, 49], [300, 1]]);
});

test('a group is one row until it is opened', () => {
  const p = emptyProject('a');
  p.sounds = ['a', 'b', 'c'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  p.groups = [{ id: 'g', name: 'Drums', gainDb: 0, mute: false, solo: false }];
  p.sounds[0]!.group = p.sounds[2]!.group = 'g';
  const shape = (open: string[], lane: number | null) => rows(p, new Set(open), lane).map((r) => r.kind);
  assert.deepEqual(shape([], null), ['group', 'sound']);
  assert.deepEqual(shape(['g'], 2), ['group', 'sound', 'sound', 'lane', 'sound']);
});
