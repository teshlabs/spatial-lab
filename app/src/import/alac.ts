// Apple Lossless in an MP4 file, which browsers do not decode. Follows Apple's reference decoder
// (github.com/macosforge/alac, Apache 2.0): adaptive Golomb codes, an adaptive linear predictor,
// and a matrix between the two channels of a pair.

export interface Pcm {
  rate: number;
  channels: number;
  bits: number;
  /** One array a channel, in the file's own integers. */
  samples: Int32Array[];
}

interface Config {
  frameLength: number;
  bits: number;
  pb: number;
  mb: number;
  kb: number;
  channels: number;
  rate: number;
}

interface Track {
  config: Config;
  /** Where each packet lies in the file. */
  packets: { at: number; size: number }[];
}

const damaged = () => new Error('the M4A file is damaged');

/** The ALAC track of an MP4 file, or null if it has none. */
export function alacTrack(file: Uint8Array): Track | null {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const type = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  function* boxes(from: number, to: number) {
    for (let at = from; at + 8 <= to; ) {
      let size = v.getUint32(at);
      let head = 8;
      if (size === 1) [size, head] = [Number(v.getBigUint64(at + 8)), 16];
      else if (size === 0) size = to - at;
      if (size < head || at + size > to) return;
      yield { type: type(at + 4), body: at + head, end: at + size };
      at += size;
    }
  }
  const find = (from: number, to: number, name: string) => {
    for (const b of boxes(from, to)) if (b.type === name) return b;
    return null;
  };
  const moov = find(0, file.length, 'moov');
  if (!moov) return null;
  for (const trak of boxes(moov.body, moov.end)) {
    if (trak.type !== 'trak') continue;
    let box: { body: number; end: number } | null = trak;
    for (const name of ['mdia', 'minf', 'stbl']) box = box && find(box.body, box.end, name);
    if (!box) continue;
    const stbl = box;
    const stsd = find(stbl.body, stbl.end, 'stsd');
    if (!stsd || type(stsd.body + 12) !== 'alac') continue;
    // The entry's own fields are 28 bytes; its settings are in a box of the same name after them.
    const inner = find(stsd.body + 16 + 28, stsd.end, 'alac');
    if (!inner || inner.end - inner.body < 28) throw damaged();
    const c = inner.body + 4;
    const config: Config = {
      frameLength: v.getUint32(c), bits: v.getUint8(c + 5), pb: v.getUint8(c + 6), mb: v.getUint8(c + 7),
      kb: v.getUint8(c + 8), channels: v.getUint8(c + 9), rate: v.getUint32(c + 20),
    };
    if (![16, 20, 24, 32].includes(config.bits) || !config.frameLength || config.frameLength > 1 << 16) throw damaged();

    const table = (name: string) => find(stbl.body, stbl.end, name);
    const stsz = table('stsz'), stsc = table('stsc'), stco = table('stco'), co64 = table('co64');
    if (!stsz || !stsc || !(stco || co64)) throw damaged();
    const fixed = v.getUint32(stsz.body + 4), count = v.getUint32(stsz.body + 8);
    const chunks = v.getUint32((stco ?? co64!).body + 4);
    const chunkAt = (i: number) =>
      stco ? v.getUint32(stco.body + 8 + 4 * i) : Number(v.getBigUint64(co64!.body + 8 + 8 * i));
    const runs = v.getUint32(stsc.body + 4);
    const packets: Track['packets'] = [];
    for (let run = 0, chunk = 0; chunk < chunks && packets.length < count; chunk++) {
      while (run + 1 < runs && v.getUint32(stsc.body + 8 + 12 * (run + 1)) <= chunk + 1) run++;
      let at = chunkAt(chunk);
      for (let i = v.getUint32(stsc.body + 12 + 12 * run); i > 0 && packets.length < count; i--) {
        const size = fixed || v.getUint32(stsz.body + 12 + 4 * packets.length);
        if (at + size > file.length) throw damaged();
        packets.push({ at, size });
        at += size;
      }
    }
    return { config, packets };
  }
  return null;
}

class Bits {
  at = 0;
  private readonly data: Uint8Array;
  constructor(data: Uint8Array) {
    this.data = data;
  }
  /** The next 32 bits, without moving on; past the end there are zeros. */
  peek(): number {
    const i = this.at >>> 3, d = this.data, s = this.at & 7;
    const word = ((d[i]! << 24) | (d[i + 1]! << 16) | (d[i + 2]! << 8) | d[i + 3]!) >>> 0;
    return s ? ((word << s) | (d[i + 4]! >>> (8 - s))) >>> 0 : word;
  }
  read(n: number): number {
    if (n === 0) return 0;
    const value = this.peek() >>> (32 - n);
    this.at += n;
    if (this.at > this.data.length * 8) throw damaged();
    return value;
  }
}

/** The residuals of one channel, as adaptive Golomb codes. */
function golomb(bits: Bits, out: Int32Array, count: number, config: Config, pb: number, width: number): void {
  let mb = config.mb;
  let zmode = 0;
  const wb = (1 << config.kb) - 1;
  for (let c = 0; c < count; ) {
    let k = Math.min(config.kb, 31 - Math.clz32((mb >>> 9) + 3));
    let prefix = Math.clz32(~bits.peek());
    let n: number;
    if (prefix >= 9) {
      bits.at += 9;
      n = bits.read(width);
    } else {
      bits.at += prefix + 1;
      n = prefix;
      if (k !== 1) {
        const v = bits.peek() >>> (32 - k);
        bits.at += k - 1;
        n = prefix * ((1 << k) - 1);
        if (v >= 2) {
          n += v - 1;
          bits.at += 1;
        }
      }
    }
    const folded = n + zmode;
    out[c++] = folded & 1 ? -((folded + 1) >>> 1) : folded >>> 1;
    mb = pb * folded + mb - ((pb * mb) >> 9);
    // As Apple's decoder has it. ffmpeg's own encoder tests the value before the one taken off
    // after a run of zeros, which differs for a single value of a single step.
    if (n > 0xffff) mb = 0xffff;
    zmode = 0;
    // Quiet enough that a run of zeros is coded next.
    if (mb << 2 < 512 && c < count) {
      zmode = 1;
      k = Math.clz32(mb) - 24 + ((mb + 16) >> 6);
      const m = ((1 << k) - 1) & wb;
      prefix = Math.clz32(~bits.peek());
      let zeros: number;
      if (prefix >= 9) {
        bits.at += 9;
        zeros = bits.read(16);
      } else {
        bits.at += prefix + 1;
        const v = k ? bits.peek() >>> (32 - k) : 0;
        bits.at += k;
        zeros = prefix * m + v - 1;
        if (v < 2) {
          zeros = prefix * m;
          bits.at -= 1;
        }
      }
      if (c + zeros > count) throw damaged();
      out.fill(0, c, c + zeros);
      c += zeros;
      if (zeros >= 65535) zmode = 0;
      mb = 0;
    }
    if (bits.at > 8 * config.frameLength * 64) throw damaged();
  }
}

/** Undoes the predictor, which learns as it goes: its weights move with each residual's sign. */
function predict(residual: Int32Array, out: Int32Array, count: number, weights: Int16Array, order: number, width: number, shift: number): void {
  const drop = 32 - width;
  const half = shift ? 1 << (shift - 1) : 0;
  out[0] = residual[0]!;
  if (order === 0) {
    out.set(residual.subarray(1, count), 1);
    return;
  }
  // Order 31 is a plain running sum, as is the start of every other.
  const plain = order === 31 ? count : Math.min(count, order + 1);
  for (let j = 1; j < plain; j++) out[j] = ((residual[j]! + out[j - 1]!) << drop) >> drop;
  for (let j = plain; j < count; j++) {
    const top = out[j - order - 1]!;
    let sum = 0;
    for (let k = 0; k < order; k++) sum = (sum + Math.imul(weights[k]!, out[j - 1 - k]! - top)) | 0;
    let left = residual[j]!;
    const sign = Math.sign(left);
    out[j] = ((((left + top) | 0) + ((sum + half) >> shift)) << drop) >> drop;
    for (let k = order - 1; sign && k >= 0; k--) {
      const d = top - out[j - 1 - k]!;
      const step = Math.sign(d) * sign;
      weights[k] = weights[k]! - step;
      left -= (order - k) * ((step * d) >> shift);
      if (sign > 0 ? left <= 0 : left >= 0) break;
    }
  }
}

export function decodeAlac(file: Uint8Array, track: Track): Pcm {
  const { config, packets } = track;
  if (config.channels < 1 || config.channels > 2) throw new Error(`has ${config.channels} channels; export it as mono or stereo`);
  const length = config.frameLength;
  const out = Array.from({ length: config.channels }, () => new Int32Array(packets.length * length));
  const residual = new Int32Array(length);
  const mixed = [new Int32Array(length), new Int32Array(length)];
  const low = [new Int32Array(length), new Int32Array(length)];
  let frames = 0;

  for (const packet of packets) {
    const bits = new Bits(file.subarray(packet.at, packet.at + packet.size));
    let channel = 0;
    let samples = length;
    // What follows the last channel is only the end mark.
    while (channel < config.channels) {
      const tag = bits.read(3);
      if (tag === 7) break;
      if (tag === 4) {   // data the file carries beside the sound
        bits.at += 4;
        const align = bits.read(1);
        let n = bits.read(8);
        if (n === 255) n += bits.read(8);
        if (align) bits.at = (bits.at + 7) & ~7;
        bits.at += 8 * n;
        continue;
      }
      if (tag === 6) {   // filler
        let n = bits.read(4);
        if (n === 15) n += bits.read(8) - 1;
        bits.at += 8 * n;
        continue;
      }
      if (tag !== 0 && tag !== 1 && tag !== 3) throw damaged();
      const pair = tag === 1 ? 2 : 1;
      if (channel + pair > config.channels) throw damaged();
      bits.at += 4;
      if (bits.read(12) !== 0) throw damaged();
      const partial = bits.read(1), shifted = bits.read(2), verbatim = bits.read(1);
      if (shifted === 3) throw damaged();
      if (partial) samples = bits.read(16) * 65536 + bits.read(16);
      if (samples > length) throw damaged();
      const shift = 8 * shifted;

      let mixBits = 0, mixWeight = 0;
      if (verbatim) {
        for (let i = 0; i < samples; i++)
          for (let c = 0; c < pair; c++) mixed[c]![i] = (bits.read(config.bits) << (32 - config.bits)) >> (32 - config.bits);
      } else {
        const width = config.bits - shift + pair - 1;
        mixBits = bits.read(8);
        mixWeight = (bits.read(8) << 24) >> 24;
        const heads = Array.from({ length: pair }, () => {
          const mode = bits.read(4), denShift = bits.read(4), factor = bits.read(3), order = bits.read(5);
          const weights = Int16Array.from({ length: order }, () => bits.read(16));
          return { mode, denShift, factor, order, weights };
        });
        // The low bytes left out of the prediction are stored as they are, ahead of the rest.
        let kept = bits.at;
        bits.at += shift * pair * samples;
        heads.forEach((h, c) => {
          golomb(bits, residual, samples, config, Math.floor((config.pb * h.factor) / 4), width);
          if (h.mode !== 0) predict(residual, residual, samples, h.weights, 31, width, 0);
          predict(residual, mixed[c]!, samples, h.weights, h.order, width, h.denShift);
        });
        const after = bits.at;
        bits.at = kept;
        for (let i = 0; shift && i < samples; i++) for (let c = 0; c < pair; c++) low[c]![i] = bits.read(shift);
        kept = bits.at;
        bits.at = after;
      }

      const [u, w] = mixed as [Int32Array, Int32Array];
      for (let i = 0; pair === 2 && mixWeight && i < samples; i++) {
        const left = u[i]! + w[i]! - ((mixWeight * w[i]!) >> mixBits);
        w[i] = left - w[i]!;
        u[i] = left;
      }
      for (let c = 0; c < pair; c++) {
        const to = out[channel + c]!;
        for (let i = 0; i < samples; i++)
          to[frames + i] = !verbatim && shift ? (mixed[c]![i]! << shift) | low[c]![i]! : mixed[c]![i]!;
      }
      channel += pair;
    }
    if (channel !== config.channels) throw damaged();
    frames += samples;
  }
  return { rate: config.rate, channels: config.channels, bits: config.bits, samples: out.map((s) => s.subarray(0, frames)) };
}
