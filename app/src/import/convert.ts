// Turns one WAV file into the stored format, a slice at a time.
import type { Exports } from '../audio/engine.ts';
import { decodeChannel, readWavHeader, type WavInfo } from '../audio/wav.ts';

export const SLICE_FRAMES = 32768;
const RATE = 48000;

/** Many exports write a mono sound as two identical channels. */
async function isDualMono(file: Blob, info: WavInfo): Promise<boolean> {
  const a = new Float32Array(SLICE_FRAMES);
  const b = new Float32Array(SLICE_FRAMES);
  for (let done = 0; done < info.frames; done += SLICE_FRAMES) {
    const bytes = await slice(file, info, done);
    const n = decodeChannel(info, bytes, 0, a);
    decodeChannel(info, bytes, 1, b);
    for (let i = 0; i < n; i++) if (Math.abs(a[i]! - b[i]!) > 1e-4) return false;
  }
  return true;
}

const slice = (file: Blob, info: WavInfo, from: number) => {
  const to = Math.min(info.frames, from + SLICE_FRAMES);
  return file.slice(info.dataStart + from * info.align, info.dataStart + to * info.align).arrayBuffer();
};

export async function convert(
  wasm: Exports,
  file: Blob,
  write: (interleaved: Float32Array<ArrayBuffer>, channels: number) => Promise<void>,
  progress: (done: number) => void,
): Promise<{ channels: 1 | 2; frames: number }> {
  const info = await readWavHeader(file);
  if (info.channels > 2) throw new Error(`has ${info.channels} channels; export it as mono or stereo`);
  if (info.frames === 0) throw new Error('the file has no audio in it');
  const channels: 1 | 2 = info.channels === 2 && !(await isDualMono(file, info)) ? 2 : 1;

  const decoded = new Float32Array(SLICE_FRAMES);
  const resample = info.rate !== RATE;
  const converters = resample ? Array.from({ length: channels }, () => wasm.sl_resampler_new(info.rate)) : [];
  const inPointer = resample ? wasm.sl_alloc(SLICE_FRAMES) : 0;
  let frames = 0;

  const emit = async (parts: Float32Array[]) => {
    const n = parts[0]!.length;
    if (!n) return;
    const out = new Float32Array(n * channels);
    for (let c = 0; c < channels; c++) for (let i = 0; i < n; i++) out[i * channels + c] = parts[c]![i]!;
    frames += n;
    await write(out, channels);
  };
  const collect = (handle: number, count: number) =>
    new Float32Array(wasm.memory.buffer, wasm.sl_resampler_output(handle), count).slice();

  try {
    for (let done = 0; done < info.frames; done += SLICE_FRAMES) {
      const bytes = await slice(file, info, done);
      const parts: Float32Array[] = [];
      for (let c = 0; c < channels; c++) {
        const n = decodeChannel(info, bytes, c, decoded);
        if (!resample) {
          parts.push(decoded.slice(0, n));
          continue;
        }
        new Float32Array(wasm.memory.buffer, inPointer, n).set(decoded.subarray(0, n));
        const handle = converters[c]!;
        parts.push(collect(handle, wasm.sl_resampler_push(handle, inPointer, n)));
      }
      await emit(parts);
      progress(Math.min(1, (done + SLICE_FRAMES) / info.frames));
    }
    if (resample) await emit(converters.map((h) => collect(h, wasm.sl_resampler_finish(h))));
  } finally {
    for (const handle of converters) wasm.sl_resampler_delete(handle);
    if (inPointer) wasm.sl_free(inPointer);
  }
  return { channels, frames };
}
