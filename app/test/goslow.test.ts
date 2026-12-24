// Go Slow's curve is drawn from the app's own copy of the arithmetic, so it is held against what
// the engine plays.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { GOSLOW, newEffect, stepSamples } from '../src/effects.ts';
import { freeze } from '../src/freeze/render.ts';
import { PRESETS } from '../src/presets.ts';
import { inSong } from '../src/project.ts';
import { pattern } from '../src/ui/faces/goslow.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(new Uint8Array(file('engine.wasm')));

const ramp = (t: number) => t * 1e-6;

test('a step is as long as its note at the song’s tempo', () => {
  assert.deepEqual([stepSamples(1, 120), stepSamples(1, null), stepSamples(3, 90), stepSamples(0, 300), stepSamples(3, 30)],
    [6000, 6000, 32000, 1200, 72000]);
});

test('every preset is played where its curve is drawn', () => {
  for (const preset of PRESETS.goslow!) {
    // Without the gate, which silences part of each step, and with the joins short.
    const p = preset.p.slice();
    p[GOSLOW.gate] = 1;
    p[GOSLOW.smooth] = 1;
    p[GOSLOW.wander] = 0;
    const samples = stepSamples(p[GOSLOW.length]!, 100);
    const drawn = pattern(p, samples);
    const frames = drawn.length * 2;
    const audio = Float32Array.from({ length: frames }, (_, t) => ramp(t));
    const effect = inSong({ ...newEffect('goslow'), p }, { tempo: { bpm: 100, beats: 4, unit: 4 }, key: null });
    const out = freeze(new Engine(module, filters), audio, 1, [effect]);

    const starts = Array.from({ length: GOSLOW.steps + 1 }, (_, k) =>
      Math.floor(k / 2) * 2 * samples + (k % 2 ? p[GOSLOW.swing]! * 2 * samples : 0));

    let worst = 0;
    let checked = 0;
    for (let t = 0; t < frames; t++) {
      const u = t % drawn.length;
      const offset = drawn.offset(u);
      // Not where a join of 48 samples is being crossed, nor where the line between samples is cut.
      const k = starts.findIndex((at) => at > u) - 1;
      const settled = u - starts[k]! > 49 && starts[k + 1]! - u > 2;
      if (!settled || t + offset < 0 || t + offset > frames - 2) continue;
      worst = Math.max(worst, Math.abs(out[t]! - ramp(t + offset)) * 1e6);
      checked++;
    }
    assert.ok(checked > frames / 2, `${preset.name}: only ${checked} of ${frames} samples checked`);
    assert.ok(worst < 0.7, `${preset.name}: ${worst.toFixed(2)} samples from the curve`);
  }
});
