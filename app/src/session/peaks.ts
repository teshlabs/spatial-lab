// How tall to draw a recording: the highest sample in each short block, worked out once and
// kept beside the audio, so that drawing never reads the audio itself.

/** Frames in a block, 5.3 ms. */
export const PEAK_BLOCK = 256;

/** A level as a byte. The square root leaves room to see quiet playing. */
const encode = (level: number) => Math.round(255 * Math.sqrt(Math.min(1, level)));

export class PeakBuilder {
  private out: number[] = [];
  private highest = 0;
  private frames = 0;
  private readonly channels: number;

  constructor(channels: number) {
    this.channels = channels;
  }

  push(interleaved: Float32Array): void {
    for (let i = 0; i < interleaved.length; i += this.channels) {
      for (let c = 0; c < this.channels; c++) this.highest = Math.max(this.highest, Math.abs(interleaved[i + c]!));
      if (++this.frames === PEAK_BLOCK) this.close();
    }
  }

  private close() {
    this.out.push(encode(this.highest));
    this.highest = 0;
    this.frames = 0;
  }

  finish(): Uint8Array<ArrayBuffer> {
    if (this.frames) this.close();
    return Uint8Array.from(this.out);
  }
}

/** How many blocks of one level make a block of the next, so that far views stay quick. */
const COARSER = 16;

export class Peaks {
  private readonly levels: Uint8Array[];

  constructor(blocks: Uint8Array) {
    this.levels = [blocks];
    for (let i = 0; i < 2; i++) {
      const from = this.levels[i]!;
      const to = new Uint8Array(Math.ceil(from.length / COARSER));
      for (let k = 0; k < from.length; k++) to[(k / COARSER) | 0] = Math.max(to[(k / COARSER) | 0]!, from[k]!);
      this.levels.push(to);
    }
  }

  /** The height, from 0 to 1, of the stretch of the recording from `from` to `to`, in frames. */
  height(from: number, to: number): number {
    let level = 0;
    let size = PEAK_BLOCK;
    while (level < this.levels.length - 1 && to - from >= size * COARSER) {
      level++;
      size *= COARSER;
    }
    const blocks = this.levels[level]!;
    const first = Math.max(0, Math.floor(from / size));
    const last = Math.min(blocks.length, Math.max(first + 1, Math.ceil(to / size)));
    let highest = 0;
    for (let i = first; i < last; i++) if (blocks[i]! > highest) highest = blocks[i]!;
    return highest / 255;
  }
}
