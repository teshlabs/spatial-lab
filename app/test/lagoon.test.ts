import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { EFFECTS, newEffect } from '../src/effects.ts';
import { PRESETS } from '../src/presets.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

test("Optical compressor tells the face what its cell is doing", () => {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 });
  engine.setEffects(0, [{ ...newEffect('lagoon'), p: [...PRESETS.lagoon![0]!.p] }]);
  const into = new Float32Array(3);
  let at = 0;
  const play = (level: number, seconds: number) => {
    for (let b = 0; b < (seconds * 48000) / BLOCK; b++) {
      for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = level * Math.sin((2 * Math.PI * 200 * at++) / 48000);
      engine.process();
    }
    engine.faceRead(0, 'lagoon', into);
    return [...into] as [number, number, number];
  };
  const [reduction, memory, release] = play(0.8, 2);
  assert.ok(reduction > 3, `a loud note is turned down ${reduction} dB`);
  assert.ok(memory > 0 && release > 0.5 && release < 5, `memory ${memory} dB, slow release ${release} s`);
  play(0.8, 20);
  const long = play(0.8, 1);
  assert.ok(long[1] > memory && long[2] > release, 'lit for longer, it lets go more slowly');
});

test('every preset sets every control within its range', () => {
  const { controls } = EFFECTS.lagoon;
  assert.equal(PRESETS.lagoon!.length, 8);
  for (const preset of PRESETS.lagoon!) {
    assert.equal(preset.p.length, controls.length);
    preset.p.forEach((v, k) => assert.ok(v >= controls[k]!.min && v <= controls[k]!.max, `${preset.name}, ${controls[k]!.label}: ${v}`));
  }
});
