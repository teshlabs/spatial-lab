// Shapes a whole take off the main thread and stores it as a new recording. The take itself is
// only read.
import type { Made } from '../project.ts';
import { PeakBuilder } from '../session/peaks.ts';
import { audioFile, audioHandle, savePeaks } from '../storage/opfs.ts';

export interface ShapeRequest {
  projectId: string;
  wasm: ArrayBuffer;
  /** The name to store the result under. */
  id: string;
  channels: 1 | 2;
  made: Made;
}

export type ShapeReply = { type: 'done'; frames: number } | { type: 'failed'; reason: string };

interface Stretch {
  memory: WebAssembly.Memory;
  sl_alloc(floats: number): number;
  sl_stretch_frames(frames: number, stretch: number): number;
  sl_stretch(
    input: number, frames: number, channels: number, stretch: number, pitch: number, throat: number,
    reverse: number, voice: number, out: number,
  ): void;
}

self.onmessage = async (event: MessageEvent<ShapeRequest>) => {
  const { projectId, wasm, id, channels, made } = event.data;
  try {
    const source = new Float32Array(await (await audioFile(projectId, made.of)).arrayBuffer());
    const module = new WebAssembly.Module(wasm);
    // The C++ library imports a few functions that nothing here needs to do anything.
    const imports: WebAssembly.Imports = {};
    for (const { module: from, name } of WebAssembly.Module.imports(module)) (imports[from] ??= {})[name] = () => 0;
    const code = new WebAssembly.Instance(module, imports).exports as unknown as Stretch;
    const frames = source.length / channels;
    const length = code.sl_stretch_frames(frames, made.stretch);
    const input = code.sl_alloc(source.length);
    const output = code.sl_alloc(length * channels);
    if (!input || !output) throw new Error('this take is too long for the phone');
    new Float32Array(code.memory.buffer, input, source.length).set(source);
    code.sl_stretch(input, frames, channels, made.stretch, made.pitch, made.throat, +made.reverse, +made.voice, output);
    // Read from the memory afresh: working it out may have made it grow.
    const result = new Float32Array(code.memory.buffer, output, length * channels);
    const access = await (await audioHandle(projectId, id, true)).createSyncAccessHandle();
    try {
      access.truncate(0);
      if (access.write(new Uint8Array(result.buffer, result.byteOffset, result.byteLength), { at: 0 }) !== result.byteLength) throw new Error('the phone has no room left');
    } finally {
      access.close();
    }
    const peaks = new PeakBuilder(channels);
    peaks.push(result);
    await savePeaks(projectId, id, peaks.finish()).catch(() => {});
    self.postMessage({ type: 'done', frames: length } satisfies ShapeReply);
  } catch (error) {
    const reason = error instanceof WebAssembly.RuntimeError ? 'this take is too long for the phone' : (error as Error).message;
    self.postMessage({ type: 'failed', reason } satisfies ShapeReply);
  }
};
