// A frozen sound has to sound like the live one: the render goes where the sound was, in step.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fillInputs, CHUNK } from '../src/audio/chunks.ts';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { numbers } from '../src/contour.ts';
import { newEffect } from '../src/effects.ts';
import { freeze, freezeKey } from '../src/freeze/render.ts';
import { PRESETS } from '../src/presets.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(new Uint8Array(file('engine.wasm')));

const FRAMES = 24000;
const audio = Float32Array.from({ length: FRAMES }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / 48000) * (i < 12000 ? 1 : 0.2));
const inserts = [
  newEffect('eq'),
  // A dip that moves with the level, so that the render has to follow it too.
  { ...newEffect('contour'), p: numbers([{ hz: 220, range: -9, threshold: -20, attack: 3, release: 60 }, { type: 3, hz: 60 }]) },
  newEffect('compressor'),
  { ...newEffect('danfo'), p: [...PRESETS.danfo![0]!.p] },
  { ...newEffect('lagoon'), p: [...PRESETS.lagoon![0]!.p] },
  newEffect('saturator'),
];

/** The sound as export plays it, dry and straight ahead, on song time. */
function play(samples: Float32Array, effects: typeof inserts) {
  const engine = new Engine(module, filters);
  engine.setHighQuality(true);
  engine.setSource(0, 1, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 });
  engine.setEffects(0, effects);
  const chunk = new Float32Array(CHUNK);
  chunk.set(samples);
  const fed = new Int32Array(2);
  const out: number[] = [];
  for (let at = 0; at + BLOCK <= FRAMES; at += BLOCK) {
    assert.ok(fillInputs(engine, [1], () => [chunk], at, FRAMES, null, fed));
    engine.process();
    out.push(...engine.left);
  }
  return out;
}

test('a frozen sound plays as its live inserts did', () => {
  const frozen = freeze(new Engine(module, filters), audio, 1, inserts);
  assert.equal(frozen.length, audio.length);
  const live = play(audio, inserts);
  const rendered = play(frozen, []);
  let worst = 0;
  let loudest = 0;
  for (let i = 0; i < live.length - 512; i++) {
    worst = Math.max(worst, Math.abs(live[i]! - rendered[i]!));
    loudest = Math.max(loudest, Math.abs(live[i]!));
  }
  assert.ok(loudest > 0.05);
  assert.ok(worst < 2 ** -20, `they differ by up to ${worst}`);
});

test('the name of a render follows the audio and the settings', async () => {
  const bytes = audio.buffer as ArrayBuffer;
  const key = await freezeKey(bytes, 1, JSON.stringify(inserts));
  assert.equal(await freezeKey(bytes, 1, JSON.stringify(inserts)), key);
  assert.notEqual(await freezeKey(bytes, 2, JSON.stringify(inserts)), key);
  assert.notEqual(await freezeKey(bytes.slice(4), 1, JSON.stringify(inserts)), key);
  assert.notEqual(await freezeKey(bytes, 1, JSON.stringify(inserts.slice(1))), key);
});
