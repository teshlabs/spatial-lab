// Turns a WAV impulse response into a room: mono, stereo or first-order ambisonic (AmbiX), at
// 48 kHz, no longer than the engine holds, and of unit energy so that all rooms are as loud.
import type { Exports } from '../audio/engine.ts';
import { decodeChannel, readWavHeader } from '../audio/wav.ts';

const RATE = 48000;
export const ROOM_SECONDS = 6;
const FADE = RATE / 20;

export async function readRoomFile(wasm: Exports, file: Blob): Promise<{ channels: Float32Array<ArrayBuffer>[]; cut: boolean }> {
  const info = await readWavHeader(file);
  if (info.channels !== 1 && info.channels !== 2 && info.channels !== 4) {
    throw new Error(`has ${info.channels} channels; a room is mono, stereo or four-channel ambisonic`);
  }
  if (info.frames === 0) throw new Error('the file has no audio in it');
  // A little past the limit, so that resampling has something to filter from.
  const take = Math.min(info.frames, Math.ceil((ROOM_SECONDS + 0.1) * info.rate));
  const bytes = await file.slice(info.dataStart, info.dataStart + take * info.align).arrayBuffer();
  let channels = Array.from({ length: info.channels }, (_, c) => {
    const out = new Float32Array(take);
    decodeChannel(info, bytes, c, out);
    return out;
  });
  if (info.rate !== RATE) channels = channels.map((c) => resample(wasm, c, info.rate));

  const limit = ROOM_SECONDS * RATE;
  const cut = info.frames / info.rate > ROOM_SECONDS;
  let frames = Math.min(limit, channels[0]!.length);
  let peak = 0;
  for (const c of channels) for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(c[i]!));
  if (!(peak > 0) || !Number.isFinite(peak)) throw new Error('the file has no usable sound in it');
  // What has died away by 90 dB at the end only costs processing.
  const floor = peak * 10 ** (-90 / 20);
  while (frames > 1 && channels.every((c) => Math.abs(c[frames - 1]!) <= floor)) frames--;
  channels = channels.map((c) => c.slice(0, frames));
  if (cut) {
    for (const c of channels) {
      for (let i = 0; i < Math.min(FADE, frames); i++) c[frames - 1 - i]! *= Math.sin(((i / FADE) * Math.PI) / 2) ** 2;
    }
  }

  // Unit energy: of the one channel, the mean of two, or the omni channel of an ambisonic one.
  const counted = channels.length === 4 ? channels.slice(0, 1) : channels;
  let energy = 0;
  for (const c of counted) for (const v of c) energy += v * v;
  if (!(energy > 0)) throw new Error('its first channel is silent');
  const gain = 1 / Math.sqrt(energy / counted.length);
  for (const c of channels) for (let i = 0; i < frames; i++) c[i]! *= gain;
  return { channels, cut };
}

function resample(wasm: Exports, samples: Float32Array, rate: number): Float32Array<ArrayBuffer> {
  const handle = wasm.sl_resampler_new(rate);
  const SLICE = 32768;
  const pointer = wasm.sl_alloc(SLICE);
  const parts: Float32Array[] = [];
  const collect = (count: number) =>
    parts.push(new Float32Array(wasm.memory.buffer, wasm.sl_resampler_output(handle), count).slice());
  try {
    for (let at = 0; at < samples.length; at += SLICE) {
      const n = Math.min(SLICE, samples.length - at);
      new Float32Array(wasm.memory.buffer, pointer, n).set(samples.subarray(at, at + n));
      collect(wasm.sl_resampler_push(handle, pointer, n));
    }
    collect(wasm.sl_resampler_finish(handle));
  } finally {
    wasm.sl_resampler_delete(handle);
    wasm.sl_free(pointer);
  }
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
