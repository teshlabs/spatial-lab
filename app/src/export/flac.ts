// FLAC (RFC 9639) from 16 or 24-bit samples: fixed predictors and Rice coding, a frame at a time,
// so a long file never has to be held twice.
import { Md5 } from './md5.ts';

export const FLAC_BLOCK = 4096;

class Bits {
  bytes = new Uint8Array(1 << 16);
  at = 0;
  private held = 0;
  private count = 0;

  /** The low `n` bits of `value`, at most 32, most significant first. */
  put(value: number, n: number): void {
    if (n > 24) {
      this.put(Math.floor(value / 0x1000000), n - 24);
      n = 24;
    }
    this.held = ((this.held << n) | (value & ((1 << n) - 1))) >>> 0;
    this.count += n;
    while (this.count >= 8) {
      this.count -= 8;
      this.byte((this.held >>> this.count) & 255);
    }
  }

  /** `zeros` 0 bits and then a 1. */
  unary(zeros: number): void {
    for (; zeros >= 24; zeros -= 24) this.put(0, 24);
    this.put(1, zeros + 1);
  }

  align(): void {
    if (this.count) this.put(0, 8 - this.count);
  }

  private byte(b: number): void {
    if (this.at === this.bytes.length) {
      const more = new Uint8Array(this.at * 2);
      more.set(this.bytes);
      this.bytes = more;
    }
    this.bytes[this.at++] = b;
  }
}

function crc(bytes: Uint8Array, width: 8 | 16, poly: number): number {
  const top = 1 << (width - 1);
  const mask = (1 << width) - 1;
  let out = 0;
  for (const b of bytes) {
    out ^= b << (width - 8);
    for (let i = 0; i < 8; i++) out = ((out & top ? (out << 1) ^ poly : out << 1) & mask) >>> 0;
  }
  return out;
}

/** What one channel of a block is written as, and how many bits that takes. */
interface Coded {
  bits: number;
  write(out: Bits): void;
}

/** Signed residuals as the unsigned numbers Rice coding takes. */
const fold = (v: number) => (v >= 0 ? 2 * v : -2 * v - 1);

/** The fixed predictor whose residual is smallest, and that residual's size; one pass for all five. */
function predictor(x: Int32Array): [order: number, size: number] {
  const sums = [0, 0, 0, 0, 0];
  // Each order's residual is the difference of the one below it.
  let a = x[3]!, b = x[3]! - x[2]!, c = b - (x[2]! - x[1]!), d = c - (x[2]! - 2 * x[1]! + x[0]!);
  for (let i = 4; i < x.length; i++) {
    const e0 = x[i]!, e1 = e0 - a, e2 = e1 - b, e3 = e2 - c, e4 = e3 - d;
    sums[0]! += e0 < 0 ? -e0 : e0;
    sums[1]! += e1 < 0 ? -e1 : e1;
    sums[2]! += e2 < 0 ? -e2 : e2;
    sums[3]! += e3 < 0 ? -e3 : e3;
    sums[4]! += e4 < 0 ? -e4 : e4;
    (a = e0), (b = e1), (c = e2), (d = e3);
  }
  let order = 0;
  const most = Math.min(4, x.length - 1);
  for (let o = 1; o <= most; o++) if (sums[o]! < sums[order]!) order = o;
  return [order, sums[order]!];
}

function channel(x: Int32Array, bps: number): Coded {
  const n = x.length;
  const first = x[0]!;
  let flat = true;
  for (let i = 1; flat && i < n; i++) flat = x[i] === first;
  if (flat) return { bits: 8 + bps, write: (out) => (out.put(0, 8), out.put(first, bps)) };
  const [order] = predictor(x);
  const best = Int32Array.from(x);
  for (let o = 1; o <= order; o++) for (let i = n - 1; i >= o; i--) best[i]! -= best[i - 1]!;
  const folded = new Uint32Array(n);
  for (let i = order; i < n; i++) folded[i] = fold(best[i]!);

  // The number of equal partitions that codes it shortest. The sums of the finest are added in
  // pairs for each coarser one, and a partition's length in bits is worked out from its sum.
  let most = 0;
  while (most < 6 && n % (2 << most) === 0 && n >> (most + 1) > order) most++;
  const sums = new Float64Array(1 << most);
  for (let p = 0, i = order; p < sums.length; p++) {
    for (const end = (p + 1) * (n >> most); i < end; i++) sums[p]! += folded[i]!;
  }
  let chosen: { po: number; ks: number[]; bits: number } | null = null;
  for (let po = most; po >= 0; po--) {
    const size = n >> po;
    const ks: number[] = [];
    let bits = 0;
    for (let p = 0; p < 1 << po; p++) {
      const count = p ? size : size - order;
      const sum = sums[p]!;
      const near = sum > count ? Math.floor(Math.log2(sum / count)) : 0;
      let k = 0;
      let least = Infinity;
      for (let t = Math.max(0, near - 1); t <= Math.min(30, near + 1); t++) {
        const length = count * (t + 1) + Math.floor(sum / 2 ** t);
        if (length < least) (least = length), (k = t);
      }
      ks.push(k);
      bits += least + 5;
    }
    if (!chosen || bits < chosen.bits) chosen = { po, ks, bits };
    for (let p = 0; p < 1 << po >> 1; p++) sums[p] = sums[2 * p]! + sums[2 * p + 1]!;
  }
  const { po, ks, bits } = chosen!;
  const total = 8 + order * bps + 6 + bits;
  if (total >= 8 + n * bps) {
    return { bits: 8 + n * bps, write: (out) => (out.put(2, 8), x.forEach((v) => out.put(v, bps))) };
  }
  return {
    bits: total,
    write: (out) => {
      out.put((8 + order) << 1, 8);
      for (let i = 0; i < order; i++) out.put(x[i]!, bps);
      // Five-bit parameters, which reach any 24-bit residual.
      out.put(1, 2);
      out.put(po, 4);
      const size = n >> po;
      ks.forEach((k, p) => {
        out.put(k, 5);
        const low = 2 ** k;
        for (let i = p ? p * size : order; i < (p + 1) * size; i++) {
          const v = folded[i]!;
          out.unary((v / low) | 0);
          if (k) out.put(v, k);
        }
      });
    },
  };
}

/** A frame number, coded as UTF-8 codes a character. */
function numbered(out: Bits, v: number): void {
  if (v < 128) return out.put(v, 8);
  let extra = 1;
  while (v >= 2 ** (5 * extra + 6)) extra++;
  out.put(((0xff00 >> (extra + 1)) & 255) | Math.floor(v / 64 ** extra), 8);
  for (let i = extra - 1; i >= 0; i--) out.put(0x80 | (Math.floor(v / 64 ** i) & 63), 8);
}

function frame(channels: Int32Array[], bps: number, number: number): Uint8Array {
  const n = channels[0]!.length;
  let assignment = channels.length - 1;
  let coded: Coded[];
  if (channels.length === 2 && n > 4) {
    // Left and right share most of what they hold, so one of them or both may go as a difference.
    // Which is judged by the size of the residuals, and only the two chosen are coded.
    const [l, r] = channels as [Int32Array, Int32Array];
    const side = l.map((v, i) => v - r[i]!);
    const mid = l.map((v, i) => (v + r[i]!) >> 1);
    const size = [l, r, mid, side].map((x) => predictor(x)[1]);
    const ways: [number, Int32Array, Int32Array, number][] = [
      [1, l, r, size[0]! + size[1]!],
      [8, l, side, size[0]! + size[3]!],
      [9, side, r, size[3]! + size[1]!],
      [10, mid, side, size[2]! + size[3]!],
    ];
    const [chosen, x, y] = ways.reduce((best, way) => (way[3] < best[3] ? way : best));
    assignment = chosen;
    coded = [channel(x, chosen === 9 ? bps + 1 : bps), channel(y, chosen === 8 || chosen === 10 ? bps + 1 : bps)];
  } else {
    coded = channels.map((c) => channel(c, bps));
  }
  const out = new Bits();
  out.put(0xfff8, 16);
  out.put(n === FLAC_BLOCK ? 12 : 7, 4);
  out.put(10, 4); // 48 kHz
  out.put(assignment, 4);
  out.put(bps === 24 ? 6 : 4, 3);
  out.put(0, 1);
  numbered(out, number);
  if (n !== FLAC_BLOCK) out.put(n - 1, 16);
  out.put(crc(out.bytes.subarray(0, out.at), 8, 0x07), 8);
  for (const c of coded) c.write(out);
  out.align();
  out.put(crc(out.bytes.subarray(0, out.at), 16, 0x8005), 16);
  return out.bytes.slice(0, out.at);
}

/**
 * A 48 kHz FLAC file of `frames` samples in each of `count` channels. `read(from, length)` gives
 * that stretch as the source's little-endian PCM bytes, interleaved, which is also what the
 * file's checksum is of.
 */
export async function flac(
  read: (from: number, length: number) => Promise<Uint8Array>,
  frames: number,
  count: number,
  bps: 16 | 24,
  vendor: string,
  progress: (done: number) => void = () => {},
): Promise<Uint8Array<ArrayBuffer>[]> {
  if (count > 8) throw new Error('FLAC holds eight channels at most');
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const md5 = new Md5();
  const width = bps / 8;
  for (let at = 0, n = 0; at < frames; at += FLAC_BLOCK, n++) {
    const length = Math.min(FLAC_BLOCK, frames - at);
    const pcm = await read(at, length);
    md5.update(pcm);
    const channels = Array.from({ length: count }, (_, c) => {
      const x = new Int32Array(length);
      for (let i = 0; i < length; i++) {
        const o = (i * count + c) * width;
        x[i] = width === 3
          ? ((pcm[o]! | (pcm[o + 1]! << 8) | (pcm[o + 2]! << 16)) << 8) >> 8
          : ((pcm[o]! | (pcm[o + 1]! << 8)) << 16) >> 16;
      }
      return x;
    });
    parts.push(frame(channels, bps, n) as Uint8Array<ArrayBuffer>);
    if (n % 16 === 0) progress(at / frames);
  }

  const info = new Bits();
  info.put(FLAC_BLOCK, 16);
  info.put(FLAC_BLOCK, 16);
  info.put(0, 24);
  info.put(0, 24);
  info.put(48000, 20);
  info.put(count - 1, 3);
  info.put(bps - 1, 5);
  info.put(Math.floor(frames / 2 ** 32), 4);
  info.put(frames % 2 ** 32, 32);
  for (const b of md5.digest()) info.put(b, 8);
  const name = new TextEncoder().encode(vendor);
  const comment = new Uint8Array(8 + name.length);
  new DataView(comment.buffer).setUint32(0, name.length, true);
  comment.set(name, 4);
  // STREAMINFO, then a last block with the writer's name.
  const head = new Uint8Array(4 + 4 + 34 + 4 + comment.length);
  head.set([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 34]);
  head.set(info.bytes.subarray(0, 34), 8);
  head.set([0x84, 0, 0, comment.length], 42);
  head.set(comment, 46);
  return [head, ...parts];
}
