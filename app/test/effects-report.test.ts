// Every insert effect measured through the engine, at its starting settings: how much later it
// makes a sound, what it does to the level at three frequencies, what it adds to a tone, and what
// falls back below half the sample rate. `WRITE_EFFECTS=1 npm test` writes docs/effects.md.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine, type SourceSettings } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { EFFECTS, isInsert, newEffect, FX, type FxType } from '../src/effects.ts';

const RATE = 48000;
const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

const DRY: SourceSettings = { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 };

/** What comes out of the left ear for this mono signal through this effect, or none. */
function run(type: FxType | null, input: (i: number) => number, frames: number): Float64Array {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, DRY);
  if (type) {
    const effect = newEffect(type);
    // Tape's wobble moves the pitch, which would be counted as if it were distortion.
    if (type === 'festac') effect.p[3] = 0;
    engine.setEffects(0, [effect]);
  }
  const out = new Float64Array(frames);
  // The song is fed early by what the engine says it will be late, as playback does.
  const lead = engine.lead(0);
  for (let at = 0; at < frames; at += BLOCK) {
    for (let i = 0; i < BLOCK; i++) engine.inputs[0]![0][i] = input(at + i + lead);
    engine.process();
    for (let i = 0; i < BLOCK && at + i < frames; i++) out[at + i] = engine.left[i]!;
  }
  return out;
}

const tone = (hz: number, peakDb: number) => (i: number) => 10 ** (peakDb / 20) * Math.sin((2 * Math.PI * hz * i) / RATE);

/** The power of one frequency and of everything else, over the last whole second of `x`. */
function split(x: Float64Array, hz: number): { tone: number; rest: number } {
  const from = x.length - RATE;
  let re = 0;
  let im = 0;
  let all = 0;
  let mean = 0;
  for (let i = from; i < x.length; i++) mean += x[i]! / RATE;
  for (let i = from; i < x.length; i++) {
    const v = x[i]! - mean;
    re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
    all += v * v;
  }
  const power = (2 * (re * re + im * im)) / (RATE * RATE);
  return { tone: power, rest: Math.max(0, all / RATE - power) };
}

const db = (power: number) => 10 * Math.log10(power + 1e-30);

/** How many samples later a click comes out: where it best lines up with the click alone. */
function delay(type: FxType, plain: Float64Array): number {
  const click = (i: number) => (i === 24000 ? 0.25 : 0);
  const out = run(type, click, 48000);
  let best = 0;
  let most = -1;
  for (let lag = -100; lag < 6000; lag++) {
    let sum = 0;
    for (let i = 24500; i < 25100; i++) sum += plain[i]! * out[i + lag]!;
    if (Math.abs(sum) > most) (most = Math.abs(sum)), (best = lag);
  }
  return best;
}

const AT = [100, 1000, 10000];
// Effects whose whole purpose is to move the sound in time or pitch.
const MOVES: readonly FxType[] = ['goslow', 'oriki'];

test('every insert effect stays within its limits, and the published figures are these', () => {
  const seconds = 3 * RATE;
  const plain = run(null, (i) => (i === 24000 ? 0.25 : 0), 48000);
  const level = AT.map((hz) => split(run(null, tone(hz, -30), seconds), hz).tone);
  const rows: string[] = [];
  for (const type of FX.filter((t) => isInsert(t) && t !== 'bedeq' && !MOVES.includes(t))) {
    const late = delay(type, plain);
    const response = AT.map((hz, k) => db(split(run(type, tone(hz, -30), seconds), hz).tone) - db(level[k]!));
    const added = (hz: number, peakDb: number) => {
      const s = split(run(type, tone(hz, peakDb), seconds), hz);
      return db(s.rest) - db(s.tone);
    };
    const distortion = added(1000, -12);
    // Above 12 kHz every harmonic is past half the rate, so what is not the tone has folded back.
    const folded = added(15000, -12);
    const name = EFFECTS[type].name;
    rows.push(`| ${name} | ${late} | ${response.map((v) => v.toFixed(1)).join(' | ')} | ${distortion.toFixed(0)} | ${folded.toFixed(0)} |`);

    assert.ok(response.every((v) => Number.isFinite(v) && v < 24), `${name} level ${response}`);
    // A processor that is meant to colour may add; none may add as much as it keeps.
    assert.ok(distortion < -10, `${name} distortion ${distortion.toFixed(1)}`);
    // Tape's bias is at 48 kHz, and twice a tone above 12 kHz beats with it into hearing
    // (docs/decisions.md).
    assert.ok(folded < (type === 'festac' ? -20 : -30), `${name} aliasing ${folded.toFixed(1)}`);
    assert.ok(late <= 2400, `${name} is ${late} samples late`);
  }
  const report = `# Effects, measured

Each insert effect at the settings it starts with (Tape with its wobble off), run through the engine on a tone or a click.
Written by \`WRITE_EFFECTS=1 npm test\` from app/test/effects-report.test.ts, which also holds the
limits. Late by is in samples at 48 kHz, after the engine has fed each sound early by the delay it
knows of, so nothing but what a processor adds unannounced shows here; a sample or two is a filter's
own phase. Level is the change to a tone at
-30 dBFS. Added is everything that is not the tone, against the tone, with the tone at -12 dBFS;
folded is the same at 15 kHz, where any harmonic lands somewhere it does not belong. Time effects
(Stutter, Pitch correction) are not in the table, and neither are the send effects.

Tape's folded figure is its bias: it runs at 48 kHz, and twice a tone above 12 kHz beats with it
(48 - 2 x 15 = 18 kHz here). It falls with the level of the tone.

| Effect | Late by | 100 Hz, dB | 1 kHz, dB | 10 kHz, dB | Added at 1 kHz, dB | Folded at 15 kHz, dB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${rows.join('\n')}
`;
  const path = new URL('../../docs/effects.md', import.meta.url);
  if (process.env.WRITE_EFFECTS) writeFileSync(path, report);
  assert.ok(readFileSync(path, 'utf8').includes('| Gate and expander |'), 'docs/effects.md is published');
});
