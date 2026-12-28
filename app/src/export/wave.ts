// The parts of a 24-bit 48 kHz WAV file around its samples, which are written as they are made.

export const SOFTWARE = 'Spatial Lab by Tesh Labs';

export interface Wave {
  channels: number;
  frames: number;
  /** Which speaker each channel is for, as WAVE_FORMAT_EXTENSIBLE counts them. */
  mask?: number;
  /** ADM metadata: the track table and the XML of ITU-R BS.2088. */
  chna?: Uint8Array;
  axml?: string;
  /** What a renderer is told (dbmd.ts). */
  dbmd?: Uint8Array;
  /** Where the file starts on the timeline, in samples since midnight; with one, a `bext` chunk is written. */
  timeReference?: number;
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function chunk(id: string, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(8 + body.length + (body.length & 1));
  out.set(ascii(id));
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function format({ channels, mask }: Wave): Uint8Array {
  const body = new Uint8Array(mask === undefined ? 16 : 40);
  const v = new DataView(body.buffer);
  v.setUint16(0, mask === undefined ? 1 : 0xfffe, true);
  v.setUint16(2, channels, true);
  v.setUint32(4, 48000, true);
  v.setUint32(8, 48000 * 3 * channels, true);
  v.setUint16(12, 3 * channels, true);
  v.setUint16(14, 24, true);
  if (mask !== undefined) {
    v.setUint16(16, 22, true);
    v.setUint16(18, 24, true);
    v.setUint32(20, mask, true);
    // The PCM subformat's GUID.
    body.set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 24);
  }
  return body;
}

/** The broadcast extension (EBU Tech 3285): who made the file and where it starts on the timeline. */
function bext(timeReference: number): Uint8Array {
  const body = new Uint8Array(602);
  body.set(ascii('Spatial Lab'), 256);
  const view = new DataView(body.buffer);
  view.setBigUint64(338, BigInt(Math.max(0, Math.round(timeReference))), true);
  view.setUint16(346, 1, true);
  return body;
}

/** What goes before the samples and after them. The samples' bytes are `frames * 3 * channels`. */
export function waveParts(wave: Wave): { head: Uint8Array<ArrayBuffer>; tail: Uint8Array<ArrayBuffer> } {
  const bytes = wave.frames * 3 * wave.channels;
  const info = chunk('LIST', join([ascii('INFO'), chunk('ISFT', ascii(`${SOFTWARE}\0`))]));
  const before = [
    ...(wave.timeReference === undefined ? [] : [chunk('bext', bext(wave.timeReference))]),
    chunk('fmt ', format(wave)),
    ...(wave.chna ? [chunk('chna', wave.chna)] : []),
  ];
  const tail = join([
    ...(bytes & 1 ? [new Uint8Array(1)] : []),
    ...(wave.axml ? [chunk('axml', new TextEncoder().encode(wave.axml))] : []),
    ...(wave.dbmd ? [chunk('dbmd', wave.dbmd)] : []),
    info,
  ]);
  const size = 4 + before.reduce((n, p) => n + p.length, 0) + 8 + bytes + tail.length;
  // Past what 32 bits can count, the sizes go in a ds64 chunk ahead of the rest (EBU Tech 3306;
  // ITU-R BS.2088 calls the same thing BW64 when it carries ADM).
  const long = size > 0xffffffff;
  const ds64 = long ? chunk('ds64', new Uint8Array(28)) : null;
  if (ds64) {
    const v = new DataView(ds64.buffer, 8);
    v.setBigUint64(0, BigInt(size + ds64.length), true);
    v.setBigUint64(8, BigInt(bytes), true);
    v.setBigUint64(16, BigInt(wave.frames), true);
  }
  const form = !long ? 'RIFF' : wave.axml ? 'BW64' : 'RF64';
  const head = join([ascii(form), new Uint8Array(4), ascii('WAVE'), ...(ds64 ? [ds64] : []), ...before, ascii('data'), new Uint8Array(4)]);
  const v = new DataView(head.buffer);
  v.setUint32(4, long ? 0xffffffff : size, true);
  v.setUint32(head.length - 4, long ? 0xffffffff : bytes, true);
  return { head, tail };
}

/** Writes samples as 24-bit at `at`, on the scale that import reads; returns where the next go. */
export function putSample(out: Uint8Array, at: number, x: number, noise = 0): number {
  const v = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388608 + noise)));
  out[at] = v;
  out[at + 1] = v >> 8;
  out[at + 2] = v >> 16;
  return at + 3;
}
