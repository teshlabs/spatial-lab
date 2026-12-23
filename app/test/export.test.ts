// The export against playback: the audio thread's own code, run here block by block.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK, type Chunk } from '../src/audio/chunks.ts';
import { BLOCK, instantiate, Engine, RATE } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { lateMemory, LateServer } from '../src/audio/late.ts';
import type { ReaderToWorklet, ToWorklet, WorkletToReader } from '../src/audio/messages.ts';
import { decodeChannel, readWavHeader } from '../src/audio/wav.ts';
import { newEffect } from '../src/effects.ts';
import { exportWav, TAIL } from '../src/export/render.ts';
import { pack } from '../src/motion.ts';
import { newSound, render, songFrames, tracks, upgrade, type Project } from '../src/project.ts';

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
const load = async (index: number): Promise<Chunk> =>
  audio.map((data) => {
    const channels = data.length / frames;
    const out = new Float32Array(CHUNK * channels);
    for (let c = 0; c < channels; c++) {
      for (let i = 0; i < CHUNK && index * CHUNK + i < frames; i++) out[c * CHUNK + i] = data[(index * CHUNK + i) * channels + c]!;
    }
    return out;
  });

function song(): Project {
  const p = upgrade({
    sounds: [1, 2].map((channels, i) => newSound({ id: `${i}`, channels: channels as 1 | 2, frames }, `s${i}`)),
    reference: null,
  } as unknown as Project);
  Object.assign(p.sounds[0]!, { mode: 'room', elevation: 20 });
  p.sounds[0]!.motion = [{ t: 0, x: 0, y: 1.5, z: 0 }, { t: 1.2, x: -1.5, y: 0, z: 0.5 }, { t: 2.4, x: 0, y: -1.5, z: 0 }];
  Object.assign(p.sounds[1]!, { mode: 'wide', azimuth: -50, distance: 2, gainDb: -4 });
  p.layout = '7.1.4';
  p.sounds[0]!.effects = [newEffect('compressor'), newEffect('saturator'), newEffect('reverb')];
  p.sounds[1]!.effects = [newEffect('eq'), newEffect('cut'), newEffect('delay')];
  p.sounds[0]!.effects[0]!.p[0] = -40;
  p.master.pushDb = 6;
  p.makeSpace = { mode: 'dipAndAside', voice: p.sounds[0]!.id, amount: 1 };
  return p;
}

async function exported(p: Project) {
  const module = new WebAssembly.Module(wasm);
  const parts: Uint8Array[] = [];
  await exportWav([new Engine(module, filters)], [render(p, 'space')], tracks(p).map((t) => t.channels), songFrames(p), load,
    (_, bytes) => parts.push(bytes.slice()), () => {});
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
      void load(message.index).then((data) => reader.onmessage({ data: { generation: 1, index: message.index, data } }));
    },
  };
  send({ type: 'reader', port: reader as unknown as MessagePort });
  // Playback leaves the end of the room's tail to a second thread, stepped here by hand.
  const memory = lateMemory();
  const { directLeft, directRight, ambientLeft, ambientRight } = filters;
  const tail = new LateServer(instantiate(new WebAssembly.Module(wasm)), [directLeft, directRight, ambientLeft, ambientRight], memory);
  send({ type: 'late', memory });
  send({ type: 'load', generation: 1, channels: [1, 2], length: frames });
  const { settings, paths, layout, effects, reverb, master, space } = render(p, 'space');
  send({ type: 'sources', settings });
  send({ type: 'layout', layout });
  send({ type: 'master', reverb, master });
  send({ type: 'space', space });
  effects.forEach((list, index) => send({ type: 'effects', index, effects: list }));
  paths.forEach((path, index) => send({ type: 'path', index, packed: pack(path ?? []) }));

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
  assert.equal(late, 263);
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
