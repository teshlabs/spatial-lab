// Harmattan's routing, presets and room files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { instantiate, RATE } from '../src/audio/engine.ts';
import { HARMATTAN, newEffect } from '../src/effects.ts';
import { readRoomFile, ROOM_SECONDS } from '../src/import/room.ts';
import { fromPreset, PRESETS, presetOf } from '../src/presets.ts';
import { applyMix, captureMix, emptyProject, newSound, ownSpace, render, settleSpaces } from '../src/project.ts';
import { wav } from '../e2e/wav.mjs';

const wasm = instantiate(new WebAssembly.Module(new Uint8Array(readFileSync(new URL('../public/engine.wasm', import.meta.url)))));
const read = (options: Parameters<typeof wav>[0]) => readRoomFile(wasm, new Blob([new Uint8Array(wav(options))]));
const energy = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0);
const dying = (i: number) => Math.sin(i * 1.7) * Math.exp(-i / 4000) * 0.5;

test('a return is made when a sound first sends to it, and one sound has its own', () => {
  const p = emptyProject('song');
  p.sounds = [0, 1].map((i) => newSound({ id: `${i}`, channels: 1, frames: RATE }, `s${i}`));
  for (const s of p.sounds) s.effects = [newEffect('harmattan')];
  settleSpaces(p);
  assert.deepEqual(p.returns.map((r) => r.id), ['room', 'space1']);
  for (const s of p.sounds) s.effects[0]!.p[HARMATTAN.goes] = 0;
  settleSpaces(p);
  assert.equal(ownSpace(p), p.sounds[0]);
  assert.equal(p.sounds[1]!.effects[0]!.p[HARMATTAN.goes], 1);
  p.sounds[1]!.effects[0]!.p[HARMATTAN.goes] = 2;
  settleSpaces(p);
  assert.deepEqual(p.returns.map((r) => r.id), ['room', 'space1', 'space2']);
});

test('the rooms of a render are the two returns and then the sound that has its own', () => {
  const p = emptyProject('song');
  p.sounds = [newSound({ id: '0', channels: 1, frames: RATE }, 's')];
  const own = newEffect('harmattan');
  own.p[HARMATTAN.goes] = 0;
  own.room = { id: 'r', channels: 1, frames: 100, name: 'Stairs' };
  p.sounds[0]!.effects = [own];
  assert.deepEqual(render(p, 'space').rooms, [null, null, own.room]);
});

test('recalling a kept mix keeps one lane to a control and one Directional reverb of a sound’s own', () => {
  const p = emptyProject('song');
  p.sounds = [0, 1].map((i) => newSound({ id: `${i}`, channels: 1, frames: RATE }, `s${i}`));
  p.sounds[0]!.effects = [newEffect('harmattan')];
  settleSpaces(p);
  p.lanes = [{ target: 'space1', control: 'gain', points: [{ t: 0, v: -3, join: 'line' }] }];
  const own = newEffect('harmattan');
  own.p[HARMATTAN.goes] = 0;
  p.sounds[0]!.effects = [own];
  const kept = captureMix(p);
  p.sounds[0]!.effects = [newEffect('harmattan')];
  p.sounds[1]!.effects = [{ ...own, p: [...own.p] }];
  applyMix(p, kept);
  assert.equal(p.lanes.length, 1);
  assert.equal(p.sounds.filter((s) => s.effects.some((e) => e.p[HARMATTAN.goes] === 0)).length, 1);
});

test('a preset leaves the blend and the routing alone', () => {
  const effect = newEffect('harmattan');
  effect.p[HARMATTAN.blend] = 0.7;
  effect.p[HARMATTAN.goes] = 2;
  effect.p[HARMATTAN.send] = -20;
  for (const preset of PRESETS.harmattan!) {
    effect.p = fromPreset(effect, preset);
    assert.deepEqual([HARMATTAN.blend, HARMATTAN.goes, HARMATTAN.send].map((k) => effect.p[k]), [0.7, 2, -20]);
    assert.deepEqual(presetOf(effect), { at: preset.name, changed: false });
  }
});

test('a room file comes in at 48 kHz and unit energy', async () => {
  const mono = await read({ rate: 44100, frames: 22050, sample: dying });
  assert.equal(mono.channels.length, 1);
  assert.ok(Math.abs(mono.channels[0]!.length - 24000) < 100);
  assert.ok(Math.abs(energy(mono.channels[0]!) - 1) < 1e-4);
  const stereo = await read({ channels: 2, frames: 24000, sample: (i, c) => dying(i) * (c ? 0.5 : 1) });
  const [left, right] = stereo.channels;
  assert.ok(Math.abs((energy(left!) + energy(right!)) / 2 - 1) < 1e-4, 'the mean of two');
  assert.ok(Math.abs(energy(right!) / energy(left!) - 0.25) < 1e-3, 'their balance is kept');
  const four = await read({ channels: 4, frames: 24000, sample: (i, c) => dying(i) / (c + 1) });
  assert.ok(Math.abs(energy(four.channels[0]!) - 1) < 1e-4, 'the omni channel');
});

test('a long room is cut and faded, and a silent tail dropped', async () => {
  const long = await read({ rate: 8000, frames: 8000 * 8, sample: (i) => Math.sin(i) * 0.5 });
  assert.equal(long.cut, true);
  assert.equal(long.channels[0]!.length, ROOM_SECONDS * RATE);
  assert.equal(long.channels[0]!.at(-1), 0);
  const short = await read({ frames: 48000, sample: (i) => (i < 1000 ? 0.5 : 0) });
  assert.equal(short.cut, false);
  assert.equal(short.channels[0]!.length, 1000);
});

test('what is not a room is refused', async () => {
  await assert.rejects(read({ channels: 3, frames: 100, sample: dying }), /3 channels/);
  await assert.rejects(read({ frames: 100, sample: () => 0 }), /no usable sound/);
});
