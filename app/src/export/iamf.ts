// An IAMF file: the open immersive format of the Alliance for Open Media, holding the 7.1.4 mix as
// 24-bit PCM. Written to https://aomediacodec.github.io/iamf/, Simple profile, one channel-based
// element and one mix.
const RATE = 48000;
const CHANNELS = 12;
/** Samples of each channel in one audio frame. */
const FRAME = 1024;

/**
 * The substreams in the order the format asks (3.6.2.3): the pairs first, sides before backs and
 * the ear level before the heights, then the centre and the low channel. Each names its channels
 * as the 7.1.4 WAV has them: L R C LFE Lrs Rrs Lss Rss Ltf Rtf Ltb Rtb.
 */
export const SUBSTREAMS = [[0, 1], [6, 7], [4, 5], [8, 9], [10, 11], [2], [3]] as const;

const OBU = { codecConfig: 0, audioElement: 1, mixPresentation: 2, audioFrame: 6, sequenceHeader: 31 };

export interface Measure {
  lufs: number;
  peak: number;
  truePeak: number;
}

export function leb128(value: number): number[] {
  const out: number[] = [];
  do {
    const low = value % 128;
    value = Math.floor(value / 128);
    out.push(value ? low | 0x80 : low);
  } while (value);
  return out;
}

const text = (s: string) => [...new TextEncoder().encode(s), 0];
const u32 = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
/** A level in dB as a signed number with eight bits after the point. */
const q78 = (v: number) => {
  const n = Math.max(-32768, Math.min(32767, Number.isNaN(v) ? -32768 : Math.round(v * 256)));
  return [(n >> 8) & 255, n & 255];
};

const obu = (type: number, payload: number[], flags = 0) => [(type << 3) | flags, ...leb128(payload.length), ...payload];

/** A gain that never changes: its definition, with no blocks to follow. */
const still = (id: number) => [...leb128(id), ...leb128(RATE), 0x80, ...q78(0)];

/**
 * What comes before the audio. Its length does not depend on the loudness figures, so it can be
 * written first with any and again once they are known.
 */
export function descriptors(title: string, stereo: Measure, full: Measure): Uint8Array<ArrayBuffer> {
  const coupled = SUBSTREAMS.filter((s) => s.length === 2).length;
  // Layout type 2 is a loudspeaker setup of ITU-R BS.2051: 0 is stereo, 9 is 4+7+0, which is 7.1.4.
  const loudness = (system: number, m: Measure) => [0x80 | (system << 2), 1, ...q78(m.lufs), ...q78(m.peak), ...q78(m.truePeak)];
  return new Uint8Array([
    ...obu(OBU.sequenceHeader, [...new TextEncoder().encode('iamf'), 0, 0]),
    ...obu(OBU.codecConfig, [
      ...leb128(0), ...new TextEncoder().encode('ipcm'), ...leb128(FRAME), 0, 0,
      1, 24, ...u32(RATE),   // little-endian, 24 bits
    ]),
    ...obu(OBU.audioElement, [
      ...leb128(1), 0, ...leb128(0),
      ...leb128(SUBSTREAMS.length), ...SUBSTREAMS.flatMap((_, id) => leb128(id)),
      ...leb128(0),
      // One layer, the 7.1.4 layout.
      1 << 5, 7 << 4, SUBSTREAMS.length, coupled,
    ]),
    ...obu(OBU.mixPresentation, [
      ...leb128(2), ...leb128(1), ...text('en-us'), ...text(title),
      ...leb128(1), ...leb128(1), ...leb128(1), ...text('7.1.4'), 0, 0, ...still(1),
      ...still(2),
      ...leb128(2), ...loudness(0, stereo), ...loudness(9, full),
    ]),
  ]);
}

/**
 * Integrated loudness to ITU-R BS.1770 and the largest sample and true peak, of 48 kHz sound
 * given a sample at a time across its channels, each counted by its weight.
 */
export class Loudness {
  private readonly weights: readonly number[];
  private readonly state: Float64Array;
  private readonly steps: number[] = [];
  private readonly windows: number[] = [];
  private readonly history: Float64Array;
  private sum = 0;
  private count = 0;
  private at = 0;
  private sample = 0;
  private between = 0;

  constructor(weights: readonly number[]) {
    this.weights = weights;
    this.state = new Float64Array(4 * weights.length);
    this.history = new Float64Array(TAPS * weights.length);
  }

  push(frame: ArrayLike<number>): void {
    const s = this.state;
    for (let c = 0; c < this.weights.length; c++) {
      const x = frame[c]!;
      // The two filters of BS.1770: a high shelf for the head, then a high-pass.
      const k = 4 * c;
      const a = x - (-1.69065929318241 * s[k]! + 0.73248077421585 * s[k + 1]!);
      const y = 1.53512485958697 * a - 2.69169618940638 * s[k]! + 1.19839281085285 * s[k + 1]!;
      s[k + 1] = s[k]!;
      s[k] = a;
      const b = y - (-1.99004745483398 * s[k + 2]! + 0.99007225036621 * s[k + 3]!);
      const z = b - 2 * s[k + 2]! + s[k + 3]!;
      s[k + 3] = s[k + 2]!;
      s[k + 2] = b;
      this.sum += this.weights[c]! * z * z;

      this.sample = Math.max(this.sample, Math.abs(x));
      this.history[TAPS * c + this.at] = x;
      // Three points between each pair of samples.
      for (const phase of PHASES) {
        let v = 0;
        for (let i = 0; i < TAPS; i++) v += phase[i]! * this.history[TAPS * c + ((this.at + 1 + i) % TAPS)]!;
        this.between = Math.max(this.between, Math.abs(v));
      }
    }
    this.at = (this.at + 1) % TAPS;
    if (++this.count === STEP) {
      this.steps.push(this.sum / STEP);
      this.sum = this.count = 0;
      if (this.steps.length === 4) {
        this.windows.push((this.steps[0]! + this.steps[1]! + this.steps[2]! + this.steps[3]!) / 4);
        this.steps.shift();
      }
    }
  }

  read(): Measure {
    const power = (lufs: number) => 10 ** ((lufs + 0.691) / 10);
    const lufs = (p: number) => -0.691 + 10 * Math.log10(p);
    const over = (gate: number) => {
      const kept = this.windows.filter((w) => w > gate);
      return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 0;
    };
    const absolute = power(-70);
    const relative = power(lufs(over(absolute)) - 10);
    const db = (v: number) => 20 * Math.log10(v);
    return { lufs: lufs(over(Math.max(absolute, relative))), peak: db(this.sample), truePeak: db(Math.max(this.sample, this.between)) };
  }
}

const STEP = RATE / 10;
const TAPS = 16;
const PHASES = [0.25, 0.5, 0.75].map((offset) => {
  const taps = Array.from({ length: TAPS }, (_, i) => {
    const t = i - (TAPS / 2 - 1) - offset;
    return (Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos((Math.PI * t) / (TAPS / 2)));
  });
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((v) => v / sum);
});

/** The stereo fold the loudness figure is measured on: the centre and every surround at -3 dB. */
const FOLD = Math.SQRT1_2;
const LEFT = [1, 0, FOLD, 0, FOLD, 0, FOLD, 0, FOLD, 0, FOLD, 0];
const RIGHT = [0, 1, FOLD, 0, 0, FOLD, 0, FOLD, 0, FOLD, 0, FOLD];
/** BS.1770 weights for 7.1.4: the sides count more, the low channel not at all. */
const WEIGHTS = [1, 1, 1, 0, 1, 1, 1.41, 1.41, 1, 1, 1, 1];

/** Takes the 7.1.4 mix as a WAV holds it, 24-bit interleaved, and writes the IAMF file. */
export class Iamf {
  private readonly stereo = new Loudness([1, 1]);
  private readonly full = new Loudness(WEIGHTS);
  private readonly block = new Uint8Array(FRAME * CHANNELS * 3);
  private readonly values = new Float64Array(CHANNELS);
  private filled = 0;
  private position: number;
  private readonly title: string;
  private readonly write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void;

  constructor(title: string, write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void) {
    this.title = title;
    this.write = write;
    const head = this.head();
    write(head, 0);
    this.position = head.length;
  }

  private head() {
    return descriptors(this.title, this.stereo.read(), this.full.read());
  }

  /** Whole samples across all twelve channels. */
  push(pcm: Uint8Array): void {
    for (let at = 0; at < pcm.length; ) {
      const n = Math.min(pcm.length - at, this.block.length - this.filled);
      this.block.set(pcm.subarray(at, at + n), this.filled);
      this.filled += n;
      at += n;
      if (this.filled === this.block.length) this.frame(0);
    }
  }

  private frame(trim: number) {
    const block = this.block;
    const samples = FRAME - trim;
    let left = 0;
    let right = 0;
    const pair = [0, 0];
    for (let i = 0; i < samples; i++) {
      left = right = 0;
      for (let c = 0; c < CHANNELS; c++) {
        const at = 3 * (CHANNELS * i + c);
        const v = (((block[at]! | (block[at + 1]! << 8) | (block[at + 2]! << 16)) << 8) >> 8) / 8388608;
        this.values[c] = v;
        left += LEFT[c]! * v;
        right += RIGHT[c]! * v;
      }
      pair[0] = left;
      pair[1] = right;
      this.stereo.push(pair);
      this.full.push(this.values);
    }
    const out: number[] = [];
    SUBSTREAMS.forEach((channels, id) => {
      const data = new Uint8Array(FRAME * channels.length * 3);
      let to = 0;
      for (let i = 0; i < FRAME; i++) {
        for (const c of channels) {
          const at = 3 * (CHANNELS * i + c);
          data[to++] = block[at]!;
          data[to++] = block[at + 1]!;
          data[to++] = block[at + 2]!;
        }
      }
      // Bit 1 says samples are to be dropped: from the end, then from the start.
      const extra = trim ? [...leb128(trim), 0] : [];
      out.push(((OBU.audioFrame + id) << 3) | (trim ? 2 : 0), ...leb128(extra.length + data.length), ...extra);
      for (const byte of data) out.push(byte);
    });
    this.write(new Uint8Array(out), this.position);
    this.position += out.length;
    this.filled = 0;
  }

  /** Writes what is left, and the figures into the head. Returns them for stereo. */
  finish(): { stereo: Measure; full: Measure } {
    if (this.filled) {
      const trim = FRAME - this.filled / (CHANNELS * 3);
      this.block.fill(0, this.filled);
      this.frame(trim);
    }
    this.write(this.head(), 0);
    return { stereo: this.stereo.read(), full: this.full.read() };
  }
}

// IAMF 2.0 with objects (Advanced-2 profile): the 7.1.4 bed as a channel element, and each sound
// as an object element that says where it is, frame by frame.

/** The most mono objects beside the bed: the profile carries 28 channels and the bed takes 12. */
export const IAMF_OBJECTS = 16;

/** Where an object is, as ADM has it: the room's x right, y front and z up, or degrees. */
export interface Place {
  azimuth: number;
  elevation: number;
  at?: readonly [number, number, number];
}

const PARAMETER_BLOCK = 3;
const AUDIO_FRAME_ID = 5;
const POLAR = 3;
const CART16 = 5;
const BED_ELEMENT = 1;
const OUTPUT_GAIN = 2;

/** A place in the bits of its kind: three bytes of angles, or three 16-bit coordinates. */
function placed(place: Place, boxed: boolean): number[] {
  if (boxed) {
    return (place.at ?? [0, 1, 0]).flatMap((v) => {
      const n = Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff;
      return [n >> 8, n & 255];
    });
  }
  const az = Math.round(Math.max(-180, Math.min(180, place.azimuth)));
  const el = Math.round(Math.max(-90, Math.min(90, place.elevation)));
  // Nine bits of azimuth, eight of elevation and seven of distance, on the unit sphere.
  const bits = ((az & 0x1ff) << 15) | ((el & 0xff) << 7) | 127;
  return [(bits >> 16) & 255, (bits >> 8) & 255, bits & 255];
}

const bedSubstreams = SUBSTREAMS.length;
const element = (k: number) => 10 + k;
const positionId = (k: number) => 200 + k;

export function objectDescriptors(title: string, boxed: readonly boolean[], stereo: Measure, full: Measure): Uint8Array<ArrayBuffer> {
  const coupled = SUBSTREAMS.filter((s) => s.length === 2).length;
  const loudness = (system: number, m: Measure) => [0x80 | (system << 2), 1, ...q78(m.lufs), ...q78(m.peak), ...q78(m.truePeak)];
  // Heard on headphones in the room, not turning with the head.
  const rendering = (parameters: number[]) => [0x40, ...leb128(parameters.length), ...parameters];
  return new Uint8Array([
    ...obu(OBU.sequenceHeader, [...new TextEncoder().encode('iamf'), 5, 5]),
    ...obu(OBU.codecConfig, [...leb128(0), ...new TextEncoder().encode('ipcm'), ...leb128(FRAME), 0, 0, 1, 24, ...u32(RATE)]),
    ...obu(OBU.audioElement, [
      ...leb128(BED_ELEMENT), 0, ...leb128(0),
      ...leb128(bedSubstreams), ...SUBSTREAMS.flatMap((_, id) => leb128(id)),
      ...leb128(0),
      1 << 5, 7 << 4, bedSubstreams, coupled,
    ]),
    ...boxed.flatMap((_, k) =>
      // Type 2, object based: one substream, no parameters here, one object.
      obu(OBU.audioElement, [...leb128(element(k)), 2 << 5, ...leb128(0), ...leb128(1), ...leb128(bedSubstreams + k), ...leb128(0), ...leb128(1), 1]),
    ),
    ...obu(OBU.mixPresentation, [
      ...leb128(2), ...leb128(1), ...text('en-us'), ...text(title),
      ...leb128(1), ...leb128(1 + boxed.length),
      ...leb128(BED_ELEMENT), ...text('Bed'), 0, 0, ...still(1),
      ...boxed.flatMap((box, k) => [
        ...leb128(element(k)), ...text(`Object ${k + 1}`),
        ...rendering([
          ...leb128(1), ...leb128(box ? CART16 : POLAR),
          // Its blocks say how long they are.
          ...leb128(positionId(k)), ...leb128(RATE), 0x80,
          ...placed({ azimuth: 0, elevation: 0 }, box),
        ]),
        ...still(100 + k),
      ]),
      ...still(OUTPUT_GAIN),
      ...leb128(2), ...loudness(0, stereo), ...loudness(9, full),
    ]),
  ]);
}

/**
 * Writes the objects file a frame at a time: `push` takes the bed as the engine feeds it (L R C LFE
 * Lrs Rrs Lss Rss Ltm Rtm) and one channel for each object, already at the level of the file.
 */
export class IamfObjects {
  private readonly bed = Array.from({ length: CHANNELS }, () => new Int32Array(FRAME));
  private readonly objects: Int32Array[];
  private filled = 0;
  private done = 0;
  private position: number;
  private readonly boxed: readonly boolean[];
  private readonly place: (object: number, frame: number) => Place;
  private readonly write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void;

  constructor(
    title: string,
    boxed: readonly boolean[],
    measured: { stereo: Measure; full: Measure },
    place: (object: number, frame: number) => Place,
    write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void,
  ) {
    this.boxed = boxed;
    this.place = place;
    this.write = write;
    this.objects = boxed.map(() => new Int32Array(FRAME));
    const head = objectDescriptors(title, boxed, measured.stereo, measured.full);
    write(head, 0);
    this.position = head.length;
  }

  push(bed: readonly ArrayLike<number>[], objects: readonly ArrayLike<number>[], count: number, gain: (i: number) => number, noise?: (i: number, channel: number) => number): void {
    const step = (x: number, i: number, c: number) => Math.max(-8388608, Math.min(8388607, Math.round(x * 8388608 + (noise?.(i, c) ?? 0))));
    for (let i = 0; i < count; i++) {
      const g = gain(i);
      for (let c = 0; c < CHANNELS; c++) {
        // The bed's two top sides are shared between the front and back heights of 7.1.4.
        const x = c < 8 ? bed[c]![i]! : bed[8 + (c & 1)]![i]! * Math.SQRT1_2;
        this.bed[c]![this.filled] = step(x * g, i, c);
      }
      objects.forEach((x, k) => (this.objects[k]![this.filled] = step(x[i]! * g, i, CHANNELS + k)));
      if (++this.filled === FRAME) this.frame(0);
    }
  }

  private frame(trim: number): void {
    const out: number[] = [];
    this.boxed.forEach((box, k) => {
      // A step at each frame, a fiftieth of a second.
      const block = [...leb128(positionId(k)), ...leb128(FRAME), ...leb128(FRAME), ...leb128(0), ...placed(this.place(k, this.done), box)];
      for (const byte of obu(PARAMETER_BLOCK, block)) out.push(byte);
    });
    const audio = (id: number, channels: Int32Array[]) => {
      const trimmed = trim ? [...leb128(trim), 0] : [];
      // Substreams past the eighteenth say which they are inside the frame.
      const named = id > 17 ? leb128(id) : [];
      const size = trimmed.length + named.length + FRAME * channels.length * 3;
      out.push(((id > 17 ? AUDIO_FRAME_ID : OBU.audioFrame + id) << 3) | (trim ? 2 : 0), ...leb128(size), ...trimmed, ...named);
      for (let i = 0; i < FRAME; i++) {
        for (const x of channels) out.push(x[i]! & 255, (x[i]! >> 8) & 255, (x[i]! >> 16) & 255);
      }
    };
    SUBSTREAMS.forEach((channels, id) => audio(id, channels.map((c) => this.bed[c]!)));
    this.objects.forEach((x, k) => audio(bedSubstreams + k, [x]));
    this.write(new Uint8Array(out), this.position);
    this.position += out.length;
    this.done += FRAME - trim;
    this.filled = 0;
  }

  finish(): void {
    if (!this.filled) return;
    const trim = FRAME - this.filled;
    for (const x of [...this.bed, ...this.objects]) x.fill(0, this.filled);
    this.frame(trim);
  }
}
