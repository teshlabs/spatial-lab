// The export against playback: the audio thread's own code, run here block by block.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK, type Chunk } from '../src/audio/chunks.ts';
import { composeChunk, type ReadAudio } from '../src/audio/compose.ts';
import { BLOCK, instantiate, Engine, RATE } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { inStep, lateMemory, LateServer } from '../src/audio/late.ts';
import type { ReaderToWorklet, ToWorklet, WorkletToReader } from '../src/audio/messages.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';
import { HARMATTAN, newEffect } from '../src/effects.ts';
import { PRESETS } from '../src/presets.ts';
import { exportWav, TAIL } from '../src/export/render.ts';
import { pack } from '../src/motion.ts';
import { emptyProject, newSound, render, settleSpaces, songFrames, tracks, type Project } from '../src/project.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const wasm = new Uint8Array(file('engine.wasm')).buffer;

/** Loads worklet.ts with stand-ins for the audio thread's globals. */
async function audioThread() {
  let Processor: any;
  const port = { onmessage: (_: { data: ToWorklet }) => {}, postMessage: () => {} };
  Object.assign(globalThis, {
    AudioWorkletProcessor: class { port = port; },
    registerProcessor: (_: string, made: unknown) => (Processor = made),
  });
  await import('../src/audio/worklet.ts');
  const node = new Processor({ processorOptions: { wasm, filters } });
  return { node, send: (data: ToWorklet) => port.onmessage({ data }) };
}

// Two and a half seconds, so that the song spans two stored pieces.
const frames = 2.5 * RATE;
function noise(seed: number, channels: number) {
  const out = new Float32Array(frames * channels);
  for (let i = 0; i < out.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = 0.08 * ((seed >>> 8) / 8388608 - 1);
  }
  return out;
}

const audio = [noise(1, 1), noise(2, 2)];
/** Reads the two recordings from memory, as the workers read them from storage. */
const read: ReadAudio = async (id, channels, first, count) => audio[Number(id)]!.slice(first * channels, (first + count) * channels);
const loader = (p: Project) => async (index: number): Promise<Chunk> =>
  Promise.all(tracks(p).map(async (track) => {
    const out = new Float32Array(CHUNK * track.channels);
    await composeChunk(track, index * CHUNK, read, out);
    return out;
  }));

// A stereo room: two different runs of noise dying away, long enough to reach the later stage.
const rooms: Record<string, Float32Array[]> = {
  hall: [3, 4].map((seed) => noise(seed, 1).slice(0, 12000).map((v, i) => v * Math.exp(-i / 3000) * 0.5)),
};

// Everything that can make the two differ: movement, lanes, a group, cut and faded clips,
// inserts, sends, both kinds of Harmattan with a loaded room, a speaker layout and making space.
function song(): Project {
  const p = emptyProject('song');
  // Compared sample for sample, so without the dither that only a render has.
  delete p.dither;
  p.sounds = [1, 2].map((channels, i) => newSound({ id: `${i}`, channels: channels as 1 | 2, frames }, `s${i}`));
  Object.assign(p.sounds[0]!, { mode: 'room', elevation: 20 });
  p.sounds[0]!.motion = [{ t: 0, x: 0, y: 1.5, z: 0 }, { t: 1.2, x: -1.5, y: 0, z: 0.5 }, { t: 2.4, x: 0, y: -1.5, z: 0 }];
  Object.assign(p.sounds[1]!, { mode: 'far', width: 120, azimuth: -50, distance: 4, gainDb: -4, group: 'g' });
  // Two clips of the second recording, crossfaded across the seam of the stored pieces.
  const clip = p.sounds[1]!.clips[0]!;
  p.sounds[1]!.clips = [
    { ...clip, id: 'a', length: CHUNK + 2400, fadeIn: 480, fadeOut: 4800 },
    { ...clip, id: 'b', start: CHUNK - 2400, offset: 1000, length: frames - CHUNK + 2400, fadeIn: 4800, gainDb: -2 },
  ];
  p.groups = [{ id: 'g', name: 'Keys', gainDb: -1.5, mute: false, solo: false }];
  p.returns[0]!.gainDb = -2;
  p.layout = '7.1.4';
  const contour = { ...newEffect('contour'), p: [...PRESETS.contour![1]!.p] };
  const danfo = { ...newEffect('danfo'), p: [...PRESETS.danfo![5]!.p] };
  const lagoon = { ...newEffect('lagoon'), p: [...PRESETS.lagoon![0]!.p] };
  p.sounds[0]!.effects = [contour, newEffect('compressor'), newEffect('saturator'), danfo, lagoon, newEffect('reverb')];
  p.sounds[1]!.effects = [newEffect('eq'), newEffect('cut'), newEffect('delay')];
  p.sounds[0]!.effects[0]!.p[0] = -40;
  const points = (a: number, b: number) => [{ t: 24000, v: a, join: 'curve' as const }, { t: 96000, v: b, join: 'line' as const }];
  p.lanes = [
    { target: '0', control: 'gain', points: points(0, -6) },
    { target: '0', control: 'fx.saturator.0', points: points(2, 18) },
    { target: '0', control: 'fx.reverb.0', points: points(-30, -12) },
    { target: '1', control: 'azimuth', points: points(-170, 170) },
    { target: '1', control: 'room', points: points(1, 0.2) },
    { target: 'g', control: 'gain', points: points(0, -3) },
  ];
  // Hard into Last Bus Stop, rounding and releasing by the sound, with the tone controls up.
  Object.assign(p.master, { pushDb: 14, style: 1, releaseMs: 0, punch: 0.7, widthKept: 0.6, width: 1.3, lowsDb: 2, airDb: -3 });
  p.giveWay = { type: 'giveway', on: true, lead: p.sounds[0]!.id, p: [-8, -6, 2000, 34, -45, 300, 70, 600] };
  // A send to a return with a loaded room, and a Harmattan of one sound's own.
  const send = newEffect('harmattan');
  send.p[HARMATTAN.send] = -6;
  const own = newEffect('harmattan');
  own.p[HARMATTAN.goes] = 0;
  p.sounds[0]!.effects.push(send);
  p.sounds[1]!.effects.push(own);
  settleSpaces(p);
  p.returns.find((r) => r.id === 'space1')!.space!.room = { id: 'hall', channels: 2, frames: 12000, name: 'Hall' };
  p.lanes.push({ target: 'space1', control: 'fx.harmattan.8', points: points(1, 0.5) });
  return p;
}

async function exported(p: Project) {
  const module = new WebAssembly.Module(wasm);
  const parts: Uint8Array[] = [];
  const engine = new Engine(module, filters);
  const r = render(p, 'space');
  for (const [space, ref] of r.rooms.entries()) engine.setRoom(space, ref ? rooms[ref.id]! : null);
  await exportWav([engine], [r], tracks(p).map((t) => t.channels), songFrames(p), loader(p),
    (_, bytes) => parts.push(bytes.slice()), () => {}, [inStep(engine, module, filters)]);
  return new Blob(parts as BlobPart[]);
}

test('the export is what playback plays', async () => {
  const p = song();
  const wav = await exported(p);
  const info = await readWavHeader(wav);
  assert.deepEqual([info.rate, info.bits, info.channels, info.frames], [RATE, 24, 2, frames + TAIL]);
  const bytes = await wav.slice(info.dataStart).arrayBuffer();
  const written = [0, 1].map((c) => {
    const out = new Float32Array(info.frames);
    decodeChannel(info, bytes, c, out);
    return out;
  });

  const { node, send } = await audioThread();
  const reader = {
    onmessage: (_: { data: ReaderToWorklet }) => {},
    postMessage: (message: WorkletToReader) => {
      if (message.type !== 'need') return;
      void loader(p)(message.index).then((data) => reader.onmessage({ data: { generation: 1, index: message.index, data } }));
    },
  };
  send({ type: 'reader', port: reader as unknown as MessagePort });
  // Playback leaves the end of the room's tail to a second thread, stepped here by hand.
  const memory = lateMemory();
  const { directLeft, directRight, ambientLeft, ambientRight } = filters;
  const tail = new LateServer(instantiate(new WebAssembly.Module(wasm)), [directLeft, directRight, ambientLeft, ambientRight], memory);
  send({ type: 'late', memory });
  send({ type: 'load', generation: 1, channels: [1, 2], length: frames });
  const { environment, settings, paths, through, layout, effects, reverb, spaces, rooms: wanted, master, moves } = render(p, 'space');
  wanted.forEach((ref, k) => send({ type: 'room', space: k, channels: ref ? rooms[ref.id]! : null }));
  send({ type: 'sources', settings });
  send({ type: 'layout', layout });
  send({ type: 'environment', space: environment });
  send({ type: 'master', reverb, master, spaces });
  effects.forEach((list, index) => send({ type: 'effects', index, effects: list }));
  paths.forEach((path, index) => send({ type: 'path', index, packed: pack(path ?? []), through: through[index] ?? false }));
  send({ type: 'automation', moves });

  const output = [[new Float32Array(BLOCK), new Float32Array(BLOCK)]];
  const step = async () => {
    node.process([], output);
    while (tail.step());
    await new Promise((r) => setImmediate(r));   // let the pieces asked for arrive
  };
  // The page is open for a moment before play is pressed.
  for (let i = 0; i < 200; i++) await step();
  send({ type: 'play' });

  // Only the limiter's look-ahead: the saturator's delay is made up by reading its sound early.
  const late = new Engine(new WebAssembly.Module(wasm), filters).latency;
  assert.equal(late, 702);
  let worst = 0;
  let loudest = 0;
  for (let position = 0; position < frames; position += BLOCK) {
    await step();
    for (let ear = 0; ear < 2; ear++) {
      for (let i = 0; i < BLOCK; i++) {
        const frame = position + i - late;
        if (frame < 0) continue;
        worst = Math.max(worst, Math.abs(output[0]![ear]![i]! - written[ear]![frame]!));
        loudest = Math.max(loudest, Math.abs(written[ear]![frame]!));
      }
    }
  }
  assert.ok(loudest > 0.05, `loudest ${loudest}`);
  // Half a step of 24-bit rounding, and nothing else.
  assert.ok(worst < 2 ** -23, `they differ by up to ${worst}`);
});

test('the same project gives the same file', async () => {
  const [a, b] = await Promise.all([exported(song()), exported(song())]);
  assert.deepEqual(new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer()));
});

test('a dithered render is within a step of the plain one, and the same every time', async () => {
  const dithered = { ...song(), dither: true };
  const [plain, one, two] = await Promise.all([exported(song()), exported(dithered), exported(dithered)]);
  const [a, b, c] = await Promise.all([plain, one, two].map(async (w) => new Uint8Array(await w.arrayBuffer())));
  assert.deepEqual(b, c);
  const info = await readWavHeader(plain);
  let apart = 0;
  for (let at = info.dataStart; at < info.dataStart + info.frames * 6; at += 3) {
    const value = (x: Uint8Array) => ((x[at]! | (x[at + 1]! << 8) | (x[at + 2]! << 16)) << 8) >> 8;
    const step = Math.abs(value(a!) - value(b!));
    assert.ok(step <= 1, `${step} steps apart`);
    apart += step;
  }
  assert.ok(apart > 0);
});
