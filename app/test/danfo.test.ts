import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { EFFECTS, newEffect } from '../src/effects.ts';
import { nudge, place, valueAt } from '../src/knob.ts';
import { PRESETS } from '../src/presets.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

test('FET compressor tells the face how far it has turned the sound down', () => {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 });
  engine.setEffects(0, [{ ...newEffect('danfo'), p: [...PRESETS.danfo![0]!.p] }]);
  const into = new Float32Array(1);
  const play = (level: number) => {
    let at = 0;
    for (let b = 0; b < 200; b++) {
      for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = level * Math.sin((2 * Math.PI * 200 * at++) / 48000);
      engine.process();
    }
    engine.faceRead(0, 'danfo', into);
    return into[0]!;
  };
  assert.ok(play(0.5) > 6, `a loud sound is turned down ${into[0]} dB`);
  // It lets go over the release, so give it several of those.
  play(0.001);
  play(0.001);
  assert.ok(play(0.001) < 0.01, `and lets go when it is quiet (${into[0]} dB)`);
});

test('every preset sets every control within its range', () => {
  const { controls } = EFFECTS.danfo;
  assert.equal(PRESETS.danfo!.length, 8);
  for (const preset of PRESETS.danfo!) {
    assert.equal(preset.p.length, controls.length);
    preset.p.forEach((v, k) => assert.ok(v >= controls[k]!.min && v <= controls[k]!.max, `${preset.name}, ${controls[k]!.label}: ${v}`));
  }
});

test('attack and release get faster turned clockwise', () => {
  const attack = EFFECTS.danfo.controls[2]!;
  assert.equal(place(attack, 800), 0);
  assert.equal(place(attack, 20), 1);
  assert.equal(valueAt(attack, 1), 20);
  assert.ok(nudge(attack, 200, 1) < 200);
  assert.ok(nudge(attack, 200, -1) > 200);
});
