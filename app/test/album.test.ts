import assert from 'node:assert/strict';
import { test } from 'node:test';
import { albumZip } from '../src/export/album.ts';
import { putSample, waveParts } from '../src/export/wave.ts';

const TAIL = 24000;

/** A song's file: `frames` of `level`, then the tail at a quarter of it. */
function song(frames: number, level: number): Blob {
  const { head, tail } = waveParts({ channels: 2, frames: frames + TAIL });
  const data = new Uint8Array((frames + TAIL) * 6);
  for (let i = 0, at = 0; i < (frames + TAIL) * 2; i++) at = putSample(data, at, i < frames * 2 ? level : level / 4);
  return new Blob([head, data, tail]);
}

/** The first channel of each file in a stored ZIP, with its name. */
function files(zip: Buffer): { name: string; samples: number[] }[] {
  const out = [];
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
    const size = zip.readUInt32LE(at + 18);
    const named = zip.readUInt16LE(at + 26);
    const name = zip.subarray(at + 30, at + 30 + named).toString();
    const wav = zip.subarray(at + 30 + named, at + 30 + named + size);
    const data = wav.indexOf('data') + 8;
    const length = wav.readUInt32LE(data - 4) / 6;
    out.push({ name, samples: Array.from({ length }, (_, i) => wav.readIntLE(data + i * 6, 3) / 8388608) });
    at += 30 + named + size;
  }
  return out;
}

test('a joined song ends where it does, and what rings on starts the next', async () => {
  const zip = Buffer.from(
    await (
      await albumZip([
        { name: 'One', wav: song(48000, 0.4), frames: 48000, joined: true },
        { name: 'Two: the rest', wav: song(48000, 0.2), frames: 48000, joined: false },
        { name: 'Three', wav: song(100, 0.1), frames: 100, joined: true },
      ])
    ).arrayBuffer(),
  );
  const [one, two, three] = files(zip);
  assert.deepEqual([one!.name, two!.name, three!.name], ['01 One.wav', '02 Two  the rest.wav', '03 Three.wav']);
  assert.equal(one!.samples.length, 48000, 'no half second of its own after it');
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
  near(two!.samples[0]!, 0.3);
  near(two!.samples[TAIL - 1]!, 0.3);
  near(two!.samples[TAIL]!, 0.2);
  // Not joined: its tail stays with it and the next starts clean.
  assert.equal(two!.samples.length, 48000 + TAIL);
  near(three!.samples[0]!, 0.1);
  // The last has nowhere to run into, so it keeps its tail.
  assert.equal(three!.samples.length, 100 + TAIL);
});
