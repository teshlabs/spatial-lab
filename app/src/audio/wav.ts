// Reads WAV headers and samples from slices of a file, so a whole song is never in memory.
import { dither } from '../export/dither.ts';

export interface WavInfo {
  format: 'int' | 'float';
  bits: number;
  channels: number;
  rate: number;
  /** Bytes from one frame to the next. */
  align: number;
  dataStart: number;
  /** Which speaker each channel is for, where the file says (WAVE_FORMAT_EXTENSIBLE). */
  mask?: number;
  frames: number;
}

const text = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

export async function readWavHeader(file: Blob): Promise<WavInfo> {
  const read = async (at: number, n: number) => new DataView(await file.slice(at, at + n).arrayBuffer());
  const head = await read(0, 12);
  if (head.byteLength < 12 || !['RIFF', 'RF64', 'BW64'].includes(text(head, 0)) || text(head, 8) !== 'WAVE') {
    throw new Error('not a WAV file');
  }
  let fmt: Omit<WavInfo, 'dataStart' | 'frames'> | null = null;
  let longDataSize = 0;
  for (let at = 12; at + 8 <= file.size; ) {
    const chunk = await read(at, 8);
    const id = text(chunk, 0);
    let size = chunk.getUint32(4, true);
    if (id === 'ds64') {
      const ds = await read(at + 8, 24);
      longDataSize = Number(ds.getBigUint64(8, true));
    } else if (id === 'fmt ') {
      const f = await read(at + 8, Math.min(size, 40));
      let tag = f.getUint16(0, true);
      const mask = tag === 0xfffe && f.byteLength >= 24 ? f.getUint32(20, true) : 0;
      if (tag === 0xfffe && f.byteLength >= 26) tag = f.getUint16(24, true);
      const bits = f.getUint16(14, true);
      const channels = f.getUint16(2, true);
      const ok = (tag === 1 && [8, 16, 24, 32].includes(bits)) || (tag === 3 && [32, 64].includes(bits));
      if (!ok) throw new Error('only PCM and float WAV files can be read');
      fmt = { format: tag === 3 ? 'float' : 'int', bits, channels, rate: f.getUint32(4, true), align: f.getUint16(12, true), ...(mask ? { mask } : {}) };
      if (channels < 1 || fmt.align !== (channels * bits) / 8) throw new Error('damaged WAV header');
      if (fmt.rate < 8000 || fmt.rate > 384000) throw new Error(`unsupported sample rate ${fmt.rate} Hz`);
    } else if (id === 'data') {
      if (!fmt) throw new Error('damaged WAV header');
      if (size === 0xffffffff && longDataSize) size = longDataSize;
      // Some recorders leave the size wrong. What is in the file is what there is.
      const available = file.size - at - 8;
      if (size === 0 || size > available) size = available;
      return { ...fmt, dataStart: at + 8, frames: Math.floor(size / fmt.align) };
    }
    at += 8 + size + (size & 1);
  }
  throw new Error('the file has no audio in it');
}

/** Decodes one channel of a slice of whole frames into out. */
export function decodeChannel(info: WavInfo, bytes: ArrayBuffer, channel: number, out: Float32Array): number {
  const v = new DataView(bytes);
  const frames = Math.floor(v.byteLength / info.align);
  const width = info.bits / 8;
  // The two usual kinds, read as whole numbers where they lie, many times faster than byte by
  // byte. WAV is little-endian, as is every machine a browser runs on.
  if (width === 2 && info.format !== 'float' && info.align % 2 === 0) {
    const samples = new Int16Array(bytes, 0, bytes.byteLength >> 1);
    const step = info.align / 2;
    for (let i = 0, at = channel; i < frames; i++, at += step) out[i] = samples[at]! / 32768;
    return frames;
  }
  if (width === 3 && info.format !== 'float') {
    const b = new Uint8Array(bytes);
    for (let i = 0, at = channel * 3; i < frames; i++, at += info.align) {
      out[i] = (((b[at]! << 8) | (b[at + 1]! << 16) | (b[at + 2]! << 24)) >> 8) / 8388608;
    }
    return frames;
  }
  for (let i = 0, at = channel * width; i < frames; i++, at += info.align) {
    let x: number;
    if (info.format === 'float') x = width === 4 ? v.getFloat32(at, true) : v.getFloat64(at, true);
    else if (width === 2) x = v.getInt16(at, true) / 32768;
    else if (width === 3) x = (v.getUint16(at, true) | (v.getInt8(at + 2) << 16)) / 8388608;
    else if (width === 4) x = v.getInt32(at, true) / 2147483648;
    else x = (v.getUint8(at) - 128) / 128;
    out[i] = Math.abs(x) < 1e4 ? x : 0;
  }
  return frames;
}

/**
 * Writes one stereo frame as 24-bit samples at `at`, on the scale that import reads; dithered
 * where the frame's place in the file is given.
 */
export function putFrame(out: Uint8Array, at: number, left: number, right: number, frame = -1): void {
  for (const [c, x] of [left, right].entries()) {
    const noise = frame < 0 ? 0 : dither(frame, c);
    const v = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388608 + noise)));
    out[at++] = v;
    out[at++] = v >> 8;
    out[at++] = v >> 16;
  }
}
