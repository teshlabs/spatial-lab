// Contour on the app's side: the curve on screen is what the engine plays, the presets are
// sound, and the spectrum reads true.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, CONTOUR_VALUES, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { BANDS, bandAt, curve, FIELDS, numbers, slotOf } from '../src/contour.ts';
import { EFFECTS, newEffect, swapSides } from '../src/effects.ts';
import { presetOf, PRESETS } from '../src/presets.ts';
import type { Sound } from '../src/project.ts';
import { laneChoices, laneName } from '../src/session/lanes.ts';
import { SIZE, spectrum } from '../src/spectrum.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

/** The level of a sine through a dry sound with these Contour numbers, or without Contour. */
function level(hz: number, p: number[] | null): number {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, {
    azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 0,
  });
  engine.setEffects(0, p ? [{ type: 'contour', on: true, p }] : []);
  let energy = 0;
  for (let b = 0; b < 400; b++) {
    for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = 0.02 * Math.sin((2 * Math.PI * hz * (b * BLOCK + i)) / 48000);
    engine.process();
    if (b >= 200) for (const v of engine.left) energy += v * v;
  }
  return 10 * Math.log10(energy);
}

test('the curve drawn is the curve heard', () => {
  const p = numbers([
    { type: 3, hz: 80, slope: 24 },
    { type: 1, hz: 200, db: 4 },
    { type: 0, hz: 900, db: -8, q: 2 },
    { type: 0, hz: 3500, db: 6, q: 1 },
    { type: 2, hz: 7000, db: -5 },
  ]);
  const hz = [50, 120, 500, 900, 2000, 3500, 7000, 12000];
  const drawn = curve(p, hz, () => 0);
  hz.forEach((f, i) => {
    const heard = level(f, p) - level(f, null);
    assert.ok(Math.abs(heard - drawn[i]!) < 0.1, `${f} Hz: drawn ${drawn[i]!.toFixed(2)} dB, heard ${heard.toFixed(2)} dB`);
  });
});

test('the engine says what went in, what came out and how far a moving band has gone', () => {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, {
    azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 0,
  });
  engine.setEffects(0, [{ type: 'contour', on: true, p: numbers([{ hz: 1500, range: -9, threshold: -30, attack: 1 }]) }]);
  const values = new Float32Array(CONTOUR_VALUES);
  engine.contourRead(0, values);
  for (let b = 0; b < 200; b++) {
    for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = 0.25 * Math.sin((2 * Math.PI * 1500 * (b * BLOCK + i)) / 48000);
    engine.process();
  }
  engine.contourRead(0, values);
  const peak = (from: number) => Math.max(...values.subarray(from, from + SIZE));
  assert.ok(Math.abs(peak(0) - 0.25) < 0.001, `in ${peak(0)}`);
  assert.ok(Math.abs(20 * Math.log10(peak(SIZE) / 0.25) + 9) < 0.2, `out ${peak(SIZE)}`);
  assert.ok(Math.abs(values[2 * SIZE]! + 9) < 0.01, `moved ${values[2 * SIZE]}`);
  assert.deepEqual([...values.subarray(2 * SIZE + 1)], Array(BANDS - 1).fill(0));
});

test('each band has a control for each of its numbers', () => {
  assert.equal(EFFECTS.contour.controls.length, BANDS * FIELDS.length);
  const rest = newEffect('contour');
  for (let i = 0; i < BANDS; i++) assert.equal(bandAt(rest.p, i).on, 0);
});

test('presets stay inside the controls and are told apart', () => {
  const presets = PRESETS.contour!;
  assert.ok(presets.length >= 7);
  assert.equal(new Set(presets.map((each) => each.name)).size, presets.length);
  for (const preset of presets) {
    preset.p.forEach((v, k) => {
      const c = EFFECTS.contour.controls[k]!;
      assert.ok(v >= c.min && v <= c.max, `${preset.name}: ${c.label} ${v}`);
    });
  }
  const effect = { ...newEffect('contour'), preset: presets[1]!.name, p: [...presets[1]!.p] };
  assert.deepEqual(presetOf(effect), { at: presets[1]!.name, changed: false });
  effect.p[3] = 1.5;
  assert.deepEqual(presetOf(effect), { at: presets[1]!.name, changed: true });
});

test('lanes are offered for the controls a band is using', () => {
  const preset = PRESETS.contour!.find((each) => each.name === 'Vocal, clear front')!;
  const sound = { effects: [{ ...newEffect('contour'), p: [...preset.p] }] } as unknown as Sound;
  const offered = laneChoices(sound).filter((c) => c.startsWith('fx.'));
  const slot = (band: number, field: (typeof FIELDS)[number]) => `fx.contour.${slotOf(band, field)}`;
  assert.ok(offered.includes(slot(3, 'threshold')) && offered.includes(slot(3, 'range')));
  assert.ok(offered.includes(slot(1, 'db')) && offered.includes(slot(1, 'hz')));
  assert.ok(!offered.includes(slot(0, 'db')), 'a cut has no gain');
  assert.ok(!offered.includes(slot(1, 'attack')), 'a steady band has no timing');
  assert.ok(!offered.includes(slot(5, 'hz')), 'a band that is off has nothing');
  assert.equal(laneName(slot(3, 'threshold')), 'Parametric EQ band 4 threshold');
});

test('each side of A|B remembers its preset', () => {
  const effect = { ...newEffect('contour'), preset: 'one' };
  swapSides(effect);
  assert.equal(effect.preset, 'one', 'the first swap copies');
  effect.preset = 'two';
  swapSides(effect);
  assert.equal(effect.preset, 'one');
  swapSides(effect);
  assert.equal(effect.preset, 'two');
});

test('a full-scale sine reads 0 dB on the spectrum, and nothing else comes near it', () => {
  const bin = 200;
  const samples = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * bin * i) / SIZE));
  const out = new Float32Array(SIZE / 2);
  spectrum(samples, out);
  assert.ok(Math.abs(out[bin]!) < 0.01, `${out[bin]}`);
  assert.ok(Math.max(...out.subarray(0, bin - 4), ...out.subarray(bin + 5)) < -100);
});
