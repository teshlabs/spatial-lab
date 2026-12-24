// The pitch sung and the pitch Oriki makes of it, over a whole phrase, as the engine works them
// out while playing.
import { instantiate } from '../audio/engine.ts';

/** Samples between one pair of notes in a curve and the next (engine/effects/oriki). */
export const HOP = 256;

/**
 * `audio` is interleaved and `p` is Oriki's numbers as the engine takes them. Returns two notes
 * a hop, sung and heard, as MIDI numbers with fractions, 0 where there is none.
 */
export function curveOf(module: WebAssembly.Module, audio: Float32Array, channels: number, p: readonly number[]): Float32Array<ArrayBuffer> {
  const wasm = instantiate(module);
  const frames = audio.length / channels;
  const hops = Math.ceil(frames / HOP);
  const [mono, params, out] = [wasm.sl_alloc(frames), wasm.sl_alloc(p.length), wasm.sl_alloc(2 * hops)];
  if (!mono || !params || !out) throw new Error('This sound is too long to draw.');
  const heard = new Float32Array(wasm.memory.buffer, mono, frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += audio[i * channels + c]!;
    heard[i] = sum / channels;
  }
  new Float32Array(wasm.memory.buffer, params, p.length).set(p);
  wasm.sl_tune_curve(mono, frames, params, out);
  return new Float32Array(wasm.memory.buffer, out, 2 * hops).slice();
}
