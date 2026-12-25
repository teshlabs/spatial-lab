// A recording as it goes into a session file: FLAC at 24 bits in place of the 32-bit floats it is
// worked on in. A file of 16 or 24-bit material comes back bit for bit. Anything finer is rounded
// to 24 bits, 144 dB down. A recording that goes past full scale is left as it is.
import { flac } from '../export/flac.ts';

/** Frames read or given back at a time. */
const PIECE = 1 << 16;
const FULL = 8388608;

/** Null for a recording that 24 bits cannot hold. */
export async function pack(audio: Blob, channels: number): Promise<Blob | null> {
  const width = 4 * channels;
  const frames = audio.size / width;
  if (!Number.isInteger(frames) || !frames) return null;
  const floats = async (from: number, length: number) =>
    new Float32Array(await audio.slice(from * width, (from + length) * width).arrayBuffer());
  for (let at = 0; at < frames; at += PIECE) {
    for (const v of await floats(at, Math.min(PIECE, frames - at))) if (!(v >= -1 && v <= 1)) return null;
  }
  let held = new Float32Array(0);
  let start = 0;
  const parts = await flac(
    async (from, length) => {
      if (from + length > start + held.length / channels) {
        start = from;
        held = await floats(from, Math.min(PIECE, frames - from));
      }
      const bytes = new Uint8Array(length * channels * 3);
      for (let i = 0, o = (from - start) * channels, at = 0; i < length * channels; i++, o++) {
        const v = Math.min(FULL - 1, Math.round(held[o]! * FULL));
        bytes[at++] = v;
        bytes[at++] = v >> 8;
        bytes[at++] = v >> 16;
      }
      return bytes;
    },
    frames,
    channels,
    24,
    'Spatial Lab',
  );
  return new Blob(parts);
}

/** Gives the floats of a recording `pack` made, a piece at a time. Reads nothing but its own kind. */
export async function unpack(packed: Blob, each: (piece: Float32Array<ArrayBuffer>) => Promise<void>): Promise<void> {
  const wrong = () => new Error('not a Spatial Lab session file, or a damaged one');
  let bytes = new Uint8Array(0);
  let from = 0;
  let at = 0;
  let bit = 0;
  /** Makes sure the longest frame there could be is in hand. */
  const fill = async () => {
    if (from + bytes.length >= packed.size || bytes.length - at > 1 << 18) return;
    from += at;
    bytes = new Uint8Array(await packed.slice(from, from + (1 << 20)).arrayBuffer());
    at = 0;
  };
  const read = (n: number): number => {
    let value = 0;
    while (n > 0) {
      if (at >= bytes.length) throw wrong();
      const take = Math.min(n, 8 - bit);
      value = value * (1 << take) + ((bytes[at]! >> (8 - bit - take)) & ((1 << take) - 1));
      bit += take;
      n -= take;
      if (bit === 8) (bit = 0), at++;
    }
    return value;
  };
  const signed = (n: number) => {
    const v = read(n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  };
  const unary = () => {
    let zeros = 0;
    for (;;) {
      if (at >= bytes.length) throw wrong();
      const rest = bytes[at]! & (255 >> bit);
      if (rest) {
        const lead = Math.clz32(rest) - 24 - bit;
        bit += lead + 1;
        if (bit === 8) (bit = 0), at++;
        return zeros + lead;
      }
      zeros += 8 - bit;
      bit = 0;
      at++;
    }
  };

  const channel = (x: Int32Array, bps: number) => {
    const head = read(8);
    if (head === 0) return void x.fill(signed(bps));
    if (head === 2) {
      for (let i = 0; i < x.length; i++) x[i] = signed(bps);
      return;
    }
    const order = (head >> 1) - 8;
    if (head & 1 || order < 0 || order > 4) throw wrong();
    for (let i = 0; i < order; i++) x[i] = signed(bps);
    if (read(2) !== 1) throw wrong();
    const partitions = 1 << read(4);
    const size = x.length / partitions;
    for (let p = 0, i = order; p < partitions; p++) {
      const k = read(5);
      for (; i < (p + 1) * size; i++) {
        const folded = unary() * 2 ** k + (k ? read(k) : 0);
        x[i] = folded % 2 ? -(folded + 1) / 2 : folded / 2;
      }
    }
    for (let i = order; i < x.length; i++) {
      const a = x[i - 1]!, b = x[i - 2]!, c = x[i - 3]!, d = x[i - 4]!;
      x[i]! += order === 1 ? a : order === 2 ? 2 * a - b : order === 3 ? 3 * a - 3 * b + c : order === 4 ? 4 * a - 6 * b + 4 * c - d : 0;
    }
  };

  await fill();
  if (read(32) !== 0x664c6143) throw wrong();
  let count = 0;
  let frames = 0;
  for (let last = 0; !last; ) {
    await fill();
    last = read(1);
    const type = read(7);
    const length = read(24);
    const end = at + length;
    if (type === 0) {
      read(32), read(32), read(16); // block and frame sizes
      read(20);
      count = read(3) + 1;
      read(5);
      frames = read(4) * 2 ** 32 + read(32);
    }
    at = end;
  }
  if (!count) throw wrong();

  let out = new Float32Array(PIECE * count);
  let held = 0;
  for (let done = 0; done < frames; ) {
    await fill();
    if (read(16) !== 0xfff8) throw wrong();
    const sizeCode = read(4);
    read(4);
    const assignment = read(4);
    read(4);
    // The frame number, coded as UTF-8 codes a character.
    for (let lead = read(8); (lead & 0xc0) === 0xc0; lead = (lead << 1) & 255) read(8);
    const n = sizeCode === 12 ? 4096 : read(16) + 1;
    read(8);
    const channels = Array.from({ length: count }, (_, c) => {
      const x = new Int32Array(n);
      const side = (assignment === 8 && c === 1) || (assignment === 9 && c === 0) || (assignment === 10 && c === 1);
      channel(x, side ? 25 : 24);
      return x;
    });
    if (bit) (bit = 0), at++;
    at += 2;
    if (assignment >= 8) {
      const [a, b] = channels as [Int32Array, Int32Array];
      for (let i = 0; i < n; i++) {
        if (assignment === 8) b[i] = a[i]! - b[i]!;
        else if (assignment === 9) a[i]! += b[i]!;
        else {
          const side = b[i]!;
          const sum = 2 * a[i]! + (side & 1);
          a[i] = (sum + side) >> 1;
          b[i] = (sum - side) >> 1;
        }
      }
    }
    for (let i = 0; i < n; i++, held++) for (let c = 0; c < count; c++) out[held * count + c] = channels[c]![i]! / FULL;
    done += n;
    if (held + 4096 > PIECE || done >= frames) {
      await each(out.slice(0, held * count));
      held = 0;
    }
  }
}
