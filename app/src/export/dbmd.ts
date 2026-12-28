// The `dbmd` chunk of a delivery file: what a renderer is told about how to play it on headphones
// and how to fold it down. The chunk, its segments and their checksum are as EBU Tech 3285
// Supplement 6 has them. The layout of the two segments that supplement leaves reserved (9, the
// programme; 10, each channel) is as the MIT project SakuzyPeng/MacinFormat-ADM-Core documents it
// (third_party/macinformat). Spatial Lab is named as what made the file; nothing says that Dolby
// equipment did.

/** How a channel is rendered for headphones. */
export const HEADPHONE_MODES = ['off', 'near', 'mid', 'far'] as const;
export type HeadphoneMode = (typeof HEADPHONE_MODES)[number];
export const FRAME_RATES = ['23.976', '24', '25', '29.97 drop', '29.97', '30'] as const;
export type FrameRate = (typeof FRAME_RATES)[number];
export const DOWNMIXES = ['not indicated', 'Lo/Ro', 'Lt/Rt Pro Logic II'] as const;
export type Downmix = (typeof DOWNMIXES)[number];

/** What a renderer takes off the centre, surrounds and heights when folding down, in dB. */
export interface Trim {
  centre: number;
  surround: number;
  height: number;
}

export interface Programme {
  frameRate: FrameRate;
  downmix: Downmix;
  /** Set by hand for a stereo or 5.1 playback; without one the renderer chooses. */
  stereo?: Trim;
  surround?: Trim;
}

export interface Dbmd extends Programme {
  /** One for each channel of the file, in order. */
  channels: HeadphoneMode[];
}

const VERSION = [0x06, 0x00, 0x00, 0x01];
const SYNC = [0xbd, 0x6f, 0x72, 0xf8];
/** The nine speaker arrangements trims are kept for: the blocks of 2.0 and 5.1, and those that are left to the renderer. */
const STEREO = 0;
const FIVE_ONE = 1;
const AUTOMATIC = new Set([STEREO, FIVE_ONE, 3, 5, 6, 8]);
const RATE_CODE: Record<FrameRate, number> = { '23.976': 0x21, '24': 0x22, '25': 0x23, '29.97 drop': 0x24, '29.97': 0x25, '30': 0x26 };
const DOWNMIX_CODE: Record<Downmix, number> = { 'not indicated': 0, 'Lo/Ro': 1, 'Lt/Rt Pro Logic II': 3 };
// Near 1, far 2, mid 3, as the segment has them.
const MODE_CODE: Record<HeadphoneMode, number> = { off: 0, near: 1, far: 2, mid: 3 };

function segment(out: number[], id: number, payload: Uint8Array): void {
  // The checksum is the two's complement of the size's low byte and the payload.
  const sum = payload.reduce((s, b) => (s + b) & 0xff, payload.length & 0xff);
  out.push(id, payload.length & 0xff, payload.length >> 8, ...payload, -sum & 0xff);
}

const ascii = (into: Uint8Array, at: number, width: number, text: string) =>
  into.set(Uint8Array.from(text.slice(0, width), (c) => c.charCodeAt(0) & 0x7f), at);

export function writeDbmd(metadata: Dbmd, version: [number, number, number] = [1, 0, 0]): Uint8Array {
  const out: number[] = [...VERSION];

  // Segment 7, Dolby Digital Plus: the values an encoder is to start from.
  const plus = new Uint8Array(96);
  for (const [at, value] of [[1, 0x47], [5, 0x60], [8, 0x24], [9, 0x24], [14, 0x02], [15, 0x02]] as const) plus[at] = value;
  segment(out, 7, plus);

  const programme = new Uint8Array(248);
  ascii(programme, 0, 32, 'Created by Spatial Lab');
  ascii(programme, 32, 64, 'Spatial Lab');
  programme.set(version, 96);
  programme[111] = RATE_CODE[metadata.frameRate];
  programme[112] = 0xff; // no first frame of action
  programme[118] = 0x03;
  programme[134] = 0xf0;
  programme[135] = 0x08; // the bed is 7.1.2
  programme[139] = (DOWNMIX_CODE[metadata.downmix] << 4) | 0x03; // phase shift not indicated
  programme[152] = 0x80 | (metadata.downmix === 'Lo/Ro' ? 3 : 4);
  for (const at of [168, 184, 200]) programme[at] = 0xf0, (programme[at + 2] = 0x08);
  segment(out, 9, programme);

  const count = metadata.channels.length;
  const each = new Uint8Array(142 + 2 * count);
  const view = new DataView(each.buffer);
  each.set(SYNC);
  view.setUint16(4, count, true);
  for (let config = 0; config < 9; config++) {
    const at = 7 + config * 15;
    const trim = config === STEREO ? metadata.stereo : config === FIVE_ONE ? metadata.surround : undefined;
    if (trim) {
      [trim.centre, trim.surround, trim.height].forEach((value, i) => view.setFloat32(at + 1 + i * 4, value, true));
      each[at + 13] = each[at + 14] = 0x80; // front and back as they are
    } else if (AUTOMATIC.has(config)) {
      each[at] = 1;
    } else {
      each[at + 13] = each[at + 14] = 0x80;
    }
  }
  // Trim bypass stays clear; then how each channel is heard, staying with the head.
  metadata.channels.forEach((mode, i) => (each[142 + count + i] = MODE_CODE[mode]));
  segment(out, 10, each);

  out.push(0);
  if (out.length & 1) out.push(0);
  return Uint8Array.from(out);
}

/** What a `dbmd` chunk says, or null if it is not one that can be read. Checksums are held to. */
export function readDbmd(bytes: Uint8Array): Dbmd | null {
  if (bytes.length < 5 || bytes[3] !== 0x01 || bytes[1] || bytes[2]) return null;
  const found = new Map<number, Uint8Array>();
  for (let at = 4; ; ) {
    const id = bytes[at];
    if (id === undefined) return null;
    if (!id) break;
    const size = (bytes[at + 1]! | (bytes[at + 2]! << 8)) || 0xffff;
    const payload = bytes.subarray(at + 3, at + 3 + size);
    const check = bytes[at + 3 + size];
    if (payload.length < size || check === undefined) return null;
    if (((payload.reduce((s, b) => (s + b) & 0xff, size & 0xff) + check) & 0xff) !== 0) return null;
    found.set(id, payload.slice());
    at += 4 + size;
  }
  const programme = found.get(9);
  const each = found.get(10);
  if (!programme || programme.length < 248 || !each || each.length < 142 || SYNC.some((b, i) => each[i] !== b)) return null;
  const view = new DataView(each.buffer);
  const count = view.getUint16(4, true);
  if (each.length < 142 + 2 * count) return null;
  const code = (value: number) => (Object.keys(MODE_CODE) as HeadphoneMode[]).find((m) => MODE_CODE[m] === (value & 7)) ?? 'mid';
  const trim = (config: number): Trim | undefined => {
    const at = 7 + config * 15;
    if (each[at]! & 1) return undefined;
    const [centre, surround, height] = [0, 1, 2].map((i) => view.getFloat32(at + 1 + i * 4, true)) as [number, number, number];
    return { centre, surround, height };
  };
  return {
    frameRate: FRAME_RATES.find((r) => (RATE_CODE[r] & 15) === (programme[111]! & 15)) ?? '24',
    downmix: DOWNMIXES.find((d) => DOWNMIX_CODE[d] === ((programme[139]! >> 4) & 7)) ?? 'not indicated',
    stereo: trim(STEREO),
    surround: trim(FIVE_ONE),
    channels: Array.from({ length: count }, (_, i) => code(each[142 + count + i]!)),
  };
}
