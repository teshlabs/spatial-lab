// Every sound by itself with its plugins printed, from the start of the song, in one ZIP file.
// A stem is as it goes into the sound's fader: not turned, not placed, and without what is sent.
import type { Engine } from '../audio/engine.ts';
import type { Lane } from '../automation.ts';
import type { Effect } from '../effects.ts';
import { freeze } from '../freeze/render.ts';
import type { Wire } from '../patch.ts';
import { dither } from './dither.ts';
import { putSample, waveParts } from './wave.ts';
import { Zip } from './zip.ts';

export interface Stem {
  name: string;
  channels: number;
  inserts: Effect[];
  lanes: Lane[];
  wires: Wire[];
}

/** A file name for a stem that every system takes, numbered so that no two are alike. */
export const stemName = (name: string, index: number): string =>
  `${String(index + 1).padStart(2, '0')} ${name.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim() || 'sound'}.wav`;

/**
 * `audio(i)` gives sound i's clips put together, interleaved and `frames` long. The ZIP goes out
 * through `write` at the positions given.
 */
export async function exportStems(
  engine: Engine,
  stems: readonly Stem[],
  frames: number,
  audio: (index: number) => Promise<Float32Array<ArrayBuffer>>,
  write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void,
  progress: (done: number) => void,
  dithered = false,
): Promise<void> {
  const zip = new Zip(write);
  for (const [index, stem] of stems.entries()) {
    const out = freeze(engine, await audio(index), stem.channels, stem.inserts, stem.lanes, stem.wires);
    // What a boost takes past full scale cannot be written in 24 bits, so the stem is turned down.
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    const gain = peak > 1 ? 1 / peak : 1;
    const name = stemName(stem.name, index);
    zip.add(gain < 1 ? name.replace(/\.wav$/, ` (${(20 * Math.log10(gain)).toFixed(1)} dB).wav`) : name, (give) => {
      const { head, tail } = waveParts({ channels: stem.channels, frames });
      give(head);
      const buffer = new Uint8Array(48000 * 3 * stem.channels);
      let filled = 0;
      for (let i = 0; i < out.length; i++) {
        const noise = dithered ? dither(Math.floor(i / stem.channels), i % stem.channels) : 0;
        filled = putSample(buffer, filled, out[i]! * gain, noise);
        if (filled === buffer.length) {
          give(buffer);
          filled = 0;
        }
      }
      give(buffer.subarray(0, filled));
      give(tail);
    });
    progress((index + 1) / stems.length);
  }
  zip.finish();
}
