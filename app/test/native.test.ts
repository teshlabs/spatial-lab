// The Android app's native host against the browser's engine, on the demo song: the same
// records the app sends, played by engine/native/host.cpp.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHUNK, type Chunk } from '../src/audio/chunks.ts';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { inPieces, SPAN, toBase64 } from '../src/native/device.ts';
import { pack } from '../src/motion.ts';
import { bedded, exportSurround, settle } from '../src/export/surround.ts';
import { fileSetup } from '../src/setups.ts';
import { FEEDS } from '../src/audio/engine.ts';
import { renderBlocks } from '../src/audio/offline.ts';
import { exportWav, TAIL } from '../src/export/render.ts';
import { DEMO_PARTS, LOOP } from '../src/demo.ts';
import { setOut } from '../src/demo/song.ts';
import { Encoder } from '../src/native/node.ts';
import { emptyProject, render, songFrames, tracks } from '../src/project.ts';

const tool = fileURLToPath(new URL('../../build/render_native', import.meta.url));
const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));

test('the native host plays the demo as the browser does', { skip: !existsSync(tool) && 'build/render_native is not built' }, async () => {
  const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
  const project = emptyProject('Demo');
  setOut(project, DEMO_PARTS.map((_, i) => `take-${i}`));
  const mix = render(project, 'space');
  const song = tracks(project);
  const length = songFrames(project);
  const loops = DEMO_PARTS.map((p) => p.render());
  // Past the singer's entry, so that everything is at work.
  const frames = 13 * 48000;

  const engine = new Engine(new WebAssembly.Module(file('engine.wasm')), filters);
  const web = new Float32Array(2 * frames);
  const chunk = async (index: number): Promise<Chunk> =>
    DEMO_PARTS.map((part, s) => {
      const out = new Float32Array(CHUNK);
      for (let i = 0; i < CHUNK; i++) {
        const at = index * CHUNK + i;
        const bar = Math.floor(at / (LOOP / 4));
        if (part.plays.some(([from, to]) => bar >= from && bar < to)) out[i] = loops[s]![at % LOOP]!;
      }
      return out;
    });
  await renderBlocks([engine], [mix], song.map((t) => t.channels), length, chunk, 0, frames, (position) => {
    for (let i = 0; i < BLOCK && position + i < frames; i++) {
      web[2 * (position + i)] = engine.left[i]!;
      web[2 * (position + i) + 1] = engine.right[i]!;
    }
  });

  const dir = mkdtempSync(join(tmpdir(), 'native-'));
  try {
    loops.forEach((loop, i) => writeFileSync(join(dir, `take-${i}`), loop));
    const records: Uint8Array[] = [];
    const encoder = new Encoder(filters, (bytes) => records.push(bytes));
    encoder.setTracks(song);
    encoder.post({ type: 'load', generation: 1, channels: song.map((t) => t.channels), length });
    encoder.post({ type: 'master', reverb: mix.reverb, master: mix.master, spaces: mix.spaces });
    encoder.post({ type: 'layout', layout: mix.layout });
    encoder.post({ type: 'environment', space: mix.environment });
    encoder.post({ type: 'sources', settings: mix.settings });
    mix.effects.forEach((effects, index) => encoder.post({ type: 'effects', index, effects }));
    encoder.post({ type: 'automation', moves: mix.moves });
    // A long drag while nothing plays: far more changes than the host's queue holds, the last
    // of which leaves things as they were.
    for (let i = 0; i < 600; i++) {
      encoder.post({ type: 'sources', settings: mix.settings.map((v) => ({ ...v, gain: i < 599 ? 0 : v.gain })) });
    }
    encoder.settle();
    encoder.post({ type: 'play' });
    writeFileSync(join(dir, 'records'), Buffer.concat(records));
    const said = execFileSync(tool, [dir, join(dir, 'records'), String(frames), join(dir, 'out')], { encoding: 'utf8', timeout: 120000 });
    assert.match(said, /stalls 0/);
    const out = readFileSync(join(dir, 'out'));
    const native = new Float32Array(out.buffer, out.byteOffset, out.length / 4);
    let signal = 0, difference = 0;
    for (let i = 0; i < 2 * frames; i++) {
      signal += web[i]! ** 2;
      difference += (web[i]! - native[i]!) ** 2;
    }
    const db = 10 * Math.log10(difference / signal);
    console.log(`# native differs from the browser by ${db.toFixed(1)} dB`);
    assert.ok(signal > 1 && db < -60, `${db} dB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the native render of the demo is the web render within 24-bit rounding', { skip: !existsSync(tool) && 'build/render_native is not built' }, async () => {
  const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
  const project = emptyProject('Demo');
  setOut(project, DEMO_PARTS.map((_, i) => `take-${i}`));
  const mix = render(project, 'space');
  const song = tracks(project);
  // One sound walks past the head while the render runs.
  mix.paths[1] = [{ t: 0, x: -2, y: 1, z: 0 }, { t: 8, x: 2, y: 1, z: 0.5 }, { t: 20, x: 0.4, y: -1.5, z: 0 }];
  // Twenty seconds: past the singer's entry, and short enough to render twice in a test.
  const length = 20 * 48000;
  const loops = DEMO_PARTS.map((p) => p.render());
  const chunk = async (index: number): Promise<Chunk> =>
    DEMO_PARTS.map((part, s) => {
      const out = new Float32Array(CHUNK);
      for (let i = 0; i < CHUNK; i++) {
        const at = index * CHUNK + i;
        const bar = Math.floor(at / (LOOP / 4));
        if (part.plays.some(([from, to]) => bar >= from && bar < to)) out[i] = loops[s]![at % LOOP]!;
      }
      return out;
    });
  const engine = new Engine(new WebAssembly.Module(file('engine.wasm')), filters);
  engine.setHighQuality(true);
  const meter = engine.delivery();
  const parts: Uint8Array[] = [];
  await exportWav([engine], [mix], song.map((t) => t.channels), length, chunk, (_, bytes) => parts.push(bytes.slice()), () => {}, [], () => meter.add(false));
  const web = Buffer.concat(parts);

  const dir = mkdtempSync(join(tmpdir(), 'native-'));
  try {
    loops.forEach((loop, i) => {
      // The app's recordings stop with the song, as the web's chunks do here.
      const whole = new Float32Array(length);
      for (let at = 0; at < length; at++) {
        const bar = Math.floor(at / (LOOP / 4));
        if (DEMO_PARTS[i]!.plays.some(([from, to]) => bar >= from && bar < to)) whole[at] = loop[at % LOOP]!;
      }
      writeFileSync(join(dir, `take-${i}`), whole);
    });
    const records: Uint8Array[] = [];
    const encoder = new Encoder(filters, (bytes) => records.push(bytes));
    const clips = song.map((t, i) => ({ ...t, clips: [{ audio: `take-${i}`, start: 0, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0 }] }));
    encoder.setTracks(clips);
    encoder.tail = TAIL + 4096;
    encoder.post({ type: 'load', generation: 1, channels: song.map((t) => t.channels), length });
    encoder.post({ type: 'master', reverb: mix.reverb, master: mix.master, spaces: mix.spaces });
    encoder.post({ type: 'layout', layout: mix.layout });
    encoder.post({ type: 'environment', space: mix.environment });
    encoder.post({ type: 'sources', settings: mix.settings });
    mix.paths.forEach((path, index) => {
      if (path?.length) encoder.post({ type: 'path', index, packed: pack(path), through: mix.through[index] ?? false });
    });
    mix.effects.forEach((effects, index) => encoder.post({ type: 'effects', index, effects }));
    encoder.post({ type: 'automation', moves: mix.moves });
    encoder.settle();
    encoder.post({ type: 'play' });
    writeFileSync(join(dir, 'records'), Buffer.concat(records));
    execFileSync(tool, [dir, join(dir, 'records'), String(length), join(dir, 'out.wav'), 'wav'], { timeout: 120000 });
    const native = readFileSync(join(dir, 'out.wav'));
    assert.equal(native.length, web.length);
    assert.equal(native.length, 44 + (length + TAIL) * 6 + 46);
    let worst = 0, signal = 0, difference = 0;
    for (let at = 44; at < 44 + (length + TAIL) * 6; at += 3) {
      const a = web.readIntLE(at, 3), b = native.readIntLE(at, 3);
      worst = Math.max(worst, Math.abs(a - b));
      signal += a * a;
      difference += (a - b) ** 2;
    }
    console.log(`# furthest apart ${worst} steps of 24 bits, ${(10 * Math.log10(difference / signal)).toFixed(1)} dB below the mix`);
    assert.ok(worst <= 16 && 10 * Math.log10(difference / signal) < -110, 'the renders differ by more than rounding');
    execFileSync(tool, [dir, join(dir, 'records'), String(length), join(dir, 'again.wav'), 'wav'], { timeout: 120000 });
    assert.ok(native.equals(readFileSync(join(dir, 'again.wav'))), 'two renders of one song differ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the native speaker and ADM renders of the demo are the web ones', { skip: !existsSync(tool) && 'build/render_native is not built' }, async () => {
  const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
  const project = emptyProject('Demo');
  setOut(project, DEMO_PARTS.map((_, i) => `take-${i}`));
  project.layout = '5.1';
  const mix = render(project, 'space');
  const song = tracks(project);
  const length = 6 * 48000;
  const loops = DEMO_PARTS.map((p) => p.render());
  const takes = DEMO_PARTS.map((part, s) => {
    const whole = new Float32Array(length);
    for (let at = 0; at < length; at++) {
      const bar = Math.floor(at / (LOOP / 4));
      if (part.plays.some(([from, to]) => bar >= from && bar < to)) whole[at] = loops[s]![at % LOOP]!;
    }
    return whole;
  });
  const channels = song.map((t) => t.channels);
  const chunk = async (index: number): Promise<Chunk> =>
    takes.map((take) => {
      const out = new Float32Array(CHUNK);
      out.set(take.subarray(index * CHUNK, Math.min(length, (index + 1) * CHUNK)));
      return out;
    });
  const dir = mkdtempSync(join(tmpdir(), 'native-'));
  try {
    takes.forEach((take, i) => writeFileSync(join(dir, `take-${i}`), take));
    const records: Uint8Array[] = [];
    const encoder = new Encoder(filters, (bytes) => records.push(bytes));
    const clips = song.map((t, i) => ({ ...t, clips: [{ audio: `take-${i}`, start: 0, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0 }] }));
    encoder.setTracks(clips);
    encoder.tail = TAIL + 4096;
    encoder.post({ type: 'load', generation: 1, channels, length });
    encoder.post({ type: 'master', reverb: mix.reverb, master: mix.master, spaces: mix.spaces });
    encoder.post({ type: 'layout', layout: mix.layout });
    encoder.post({ type: 'environment', space: mix.environment });
    encoder.post({ type: 'sources', settings: mix.settings });
    mix.effects.forEach((effects, index) => encoder.post({ type: 'effects', index, effects }));
    encoder.post({ type: 'automation', moves: mix.moves });
    encoder.settle();
    encoder.post({ type: 'play' });
    writeFileSync(join(dir, 'records'), Buffer.concat(records));

    for (const kind of ['speakers', 'adm'] as const) {
      const job = { render: mix, channels, length, load: chunk, setup: fileSetup(mix.layout), names: DEMO_PARTS.map((_, i) => `sound ${i}`), song: 'Demo' };
      const web: Uint8Array[] = [];
      const engine = new Engine(new WebAssembly.Module(file('engine.wasm')), filters);
      const webReport = await exportSurround(engine, job, kind, (bytes) => web.push(bytes.slice()), () => {});

      const objects = kind === 'adm';
      const bed = objects ? bedded(channels, mix) : [];
      const list = (of: readonly number[], each = 1) => [of.length / each, ...of];
      let limiter: number[] = [];
      const run = (pass: number, out: [number, number][], ...more: string[]) => {
        const feed = FEEDS.indexOf(pass === 1 ? 'check' : objects ? 'objects' : 'speakers');
        const spec = [pass, feed, objects ? 10 : job.setup.channels, ...list(pass === 1 ? [] : bed), ...list(pass === 0 && objects ? channels : []), ...list(out.flat(), 2), ...list(limiter.map((g) => Math.floor(g * 1e9)))];
        const said = execFileSync(tool, [dir, join(dir, 'records'), String(length), join(dir, `${kind}.wav`), 'surround', spec.join(), ...more], { timeout: 120000 });
        return JSON.parse(said.toString());
      };
      const look = run(0, []);
      const check = run(1, []);
      const held = {
        peak: look.peak,
        peaks: look.peaks,
        objects: (look.heard as [number, [number, number, number][][]][]).map(([source, each]) => ({
          source,
          blocks: each.map((blocks) => blocks.map(([frame, azimuth, elevation]) => ({ frame, azimuth, elevation }))),
        })),
      };
      const settled = settle(job, kind, held, check);
      limiter = [...(settled.limiter ?? [])];
      writeFileSync(join(dir, 'head'), settled.head);
      writeFileSync(join(dir, 'tail'), settled.tail);
      run(2, settled.sources, String(settled.gain), join(dir, 'head'), join(dir, 'tail'));

      const a = Buffer.concat(web), b = readFileSync(join(dir, `${kind}.wav`));
      assert.equal(b.length, a.length, kind);
      assert.equal(settled.report.channels, webReport.channels, kind);
      assert.ok(Math.abs(settled.report.lufs - webReport.lufs) < 0.01 && Math.abs(settled.report.peak - webReport.peak) < 0.01, `${kind} measures differently`);
      const data = a.indexOf('data') + 8;
      const end = data + (length + TAIL) * 3 * settled.report.channels;
      let worst = 0;
      for (let at = data; at < end; at += 3) worst = Math.max(worst, Math.abs(a.readIntLE(at, 3) - b.readIntLE(at, 3)));
      console.log(`# ${kind}: furthest apart ${worst} steps of 24 bits over ${settled.report.channels} channels`);
      assert.ok(worst <= 16, `${kind} differs by more than rounding`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('records too long for one Java string cross the bridge in pieces that decode alone', () => {
  const records = new Uint8Array(3 * SPAN).map((_, i) => i * 7);
  const got: [string, boolean][] = [];
  inPieces(toBase64(records), (piece, more) => got.push([piece, more]));
  assert.ok(got.every(([piece]) => piece.length <= SPAN));
  assert.deepEqual(got.map(([, more]) => more), [true, true, true, false]);
  assert.ok(Buffer.concat(got.map(([piece]) => Buffer.from(piece, 'base64'))).equals(records));
});
