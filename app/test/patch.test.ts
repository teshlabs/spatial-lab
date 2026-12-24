// The patch bay: sources stay in their ranges and depend on the song's time alone, and a cable
// adds to what a control is set to, or to its lane, inside the control's ends.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Automator, effectLanes } from '../src/automation.ts';
import { BLOCK, Engine, type SourceSettings } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { renderBlocks } from '../src/audio/offline.ts';
import { newEffect, type Effect } from '../src/effects.ts';
import { followLevels } from '../src/follow.ts';
import { emptyPatch, signalInto, signalOf, SOURCES, type Patch, type SourceId } from '../src/patch.ts';
import { emptyProject, madeFrom, newSound, render } from '../src/project.ts';
import { Peaks } from '../src/session/peaks.ts';

const RATE = 48000;

function signalAt(s: Parameters<typeof signalInto>[0], frame: number, tilt: number): number {
  const out = new Float64Array(1);
  signalInto(s, frame, new Float64Array([tilt]), out);
  return out[0]!;
}

test('every source stays in range and is the same every time', () => {
  const patch = emptyPatch();
  patch.macros = [1, -1, 0.25, 0];
  const levels = Uint8Array.from({ length: 100 }, (_, i) => (i * 37) % 256);
  for (const from of SOURCES) {
    const s = signalOf(patch, from, 120, levels);
    for (let frame = 0; frame < 20 * RATE; frame += 4111) {
      const v = signalAt(s, frame, 0.3);
      assert.ok(v >= -1 && v <= 1, `${from} gave ${v}`);
      assert.equal(signalAt(s, frame, 0.3), v);
    }
  }
  // Two beats at 120 is a second: a quarter of the way round a sine is its top.
  assert.ok(Math.abs(signalAt(signalOf(patch, 'slow', 120, null), RATE / 4, 0) - 1) < 1e-9);
  assert.equal(signalAt(signalOf(patch, 'steps', 120, null), 0, 0), 1);
  assert.equal(signalAt(signalOf(patch, 'steps', 120, null), RATE / 8, 0), 0);
  assert.equal(signalAt(signalOf(patch, 'follow', 120, null), 5000, 0), 0, 'with nothing followed it is silent');
});

function song(cable: { from: SourceId; control: string; amount: number }, change?: (patch: Patch) => void) {
  const p = emptyProject('song');
  p.tempo.bpm = 120;
  p.sounds.push(newSound({ id: 's', channels: 1, frames: 10 * RATE }, 'voice'));
  p.sounds[0]!.effects.push(newEffect('danfo'));
  p.patch = emptyPatch();
  p.patch.macros = [1, 0, 0, 0];
  p.patch.cables.push({ target: 's', ...cable });
  change?.(p.patch);
  return p;
}

/** The settings and effects the engine is given at `frame`. */
function at(p: ReturnType<typeof song>, frame: number) {
  const r = render(p, 'space');
  let settings: SourceSettings | null = null;
  let effects: readonly Effect[] = r.effects[0]!;
  const engine = {
    setSource: (_: number, __: number, s: SourceSettings) => (settings = { ...s }),
    setEffects: (_: number, e: readonly Effect[]) => (effects = e.map((x) => ({ ...x, p: [...x.p] }))),
  } as unknown as Engine;
  const automator = new Automator();
  automator.setEffects(0, r.effects[0]!);
  automator.setSettings(r.settings);
  automator.setMoves(r.moves);
  automator.apply(engine, [1], frame);
  return { settings: settings ?? r.settings[0]!, effects };
}

test('a cable adds to what is set, and to a lane, inside the ends', () => {
  const half = song({ from: 'macro1', control: 'gain', amount: 0.5 });
  half.sounds[0]!.gainDb = -20;
  assert.ok(Math.abs(20 * Math.log10(at(half, 0).settings.gain) + 14) < 1e-9, 'half of 12 dB up from -20');
  half.lanes.push({ target: 's', control: 'gain', points: [{ t: 0, v: -30, join: 'line' }] });
  assert.ok(Math.abs(20 * Math.log10(at(half, 0).settings.gain) + 24) < 1e-9, 'and from the lane once there is one');

  const round = song({ from: 'macro1', control: 'azimuth', amount: 1 });
  round.sounds[0]!.azimuth = 90;
  assert.equal(at(round, 0).settings.azimuth, -90, 'the way round wraps');

  const far = song({ from: 'macro1', control: 'distance', amount: 1 });
  far.sounds[0]!.distance = 20;
  assert.ok(at(far, 0).settings.distance <= 30, 'and distance stops at its end');

  const knob = song({ from: 'macro1', control: 'fx.danfo.0', amount: 1 });
  const set = knob.sounds[0]!.effects[0]!.p[0]!;
  assert.ok(at(knob, 0).effects[0]!.p[0]! > set, 'a plugin knob turns up');
});

test('a freeze is turned by the same cables, and is redone when they change', () => {
  const p = song({ from: 'slow', control: 'fx.danfo.0', amount: 0.3 });
  const r = render(p, 'space');
  const effects = r.effects[0]!.map((e) => ({ ...e, p: [...e.p] }));
  const move = effectLanes([], r.moves[0]!.wires, r.effects[0]!);
  for (const frame of [0, 12000, 36000, 100000]) {
    move(effects, frame);
    assert.equal(effects[0]!.p[0], at(p, frame).effects[0]!.p[0], `at ${frame}`);
  }
  const before = madeFrom(p, p.sounds[0]!);
  p.patch!.cables[0]!.amount = 0.6;
  assert.notEqual(madeFrom(p, p.sounds[0]!), before);
  p.patch!.cables = [];
  assert.equal(JSON.parse(madeFrom(p, p.sounds[0]!)).length, 3, 'with none, as songs frozen before the patch bay were');
});

test('a follower reads loudness, quick to rise and slower to fall', () => {
  // A second of blocks: loud for the first tenth, then silent.
  const blocks = new Uint8Array(188).map((_, i) => (i < 19 ? 200 : 0));
  const clip = { id: 'c', audio: 'a', start: 0, offset: 0, length: RATE, gainDb: 0, fadeIn: 0, fadeOut: 0 };
  const levels = followLevels({ clips: [clip] }, () => new Peaks(blocks));
  assert.equal(levels[0], 255);
  const after = levels[Math.round((0.1 * RATE + 0.2 * RATE) / 512)]!;
  assert.ok(after > 60 && after < 130, `a time constant later it is about a third: ${after}`);
});

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

test('through the engine, a cable to the angle moves the sound and renders the same twice', async () => {
  const render2 = async (amount: number) => {
    const p = song({ from: 'macro1', control: 'azimuth', amount });
    p.sounds[0]!.effects = [];
    const r = render(p, 'space');
    // One steady tone through a room is louder at one ear than the other by where its waves meet;
    // the cable is judged without one.
    r.environment = null;
    const length = 96000;
    const tone = Float32Array.from({ length }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 1000 * i) / RATE));
    const out = [new Float32Array(48000), new Float32Array(48000)] as const;
    const engine = new Engine(module, filters);
    await renderBlocks([engine], [r], [1], length, async () => [tone], 0, 48000, (at) => {
      out[0].set(engine.left, at);
      out[1].set(engine.right, at);
    });
    assert.equal(BLOCK, 128);
    const level = out.map((c) => Math.sqrt(c.subarray(9600).reduce((a, v) => a + v * v, 0) / 38400));
    return { out, leftOver: 20 * Math.log10(level[0]! / level[1]!) };
  };
  const still = await render2(0);
  const left = await render2(0.5);
  assert.ok(Math.abs(still.leftOver) < 1, `ahead is even: ${still.leftOver} dB`);
  assert.ok(left.leftOver > 6, `a quarter turn left is louder on the left: ${left.leftOver} dB`);
  assert.deepEqual((await render2(0.5)).out, left.out);
});
