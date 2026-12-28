// Makes the comparison pack: eight dry generated sounds, where each stands, and this app's ADM and
// 7.1.4 renders of them, so that someone with another renderer can play the ADM file there and set
// it against the speaker file here.
//
//   node --experimental-strip-types tools/comparison-pack.ts out.zip
//
// The engine must be built first (tools/build-engine.sh).
import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';
import { Engine } from '../app/src/audio/engine.ts';
import { readFilters } from '../app/src/audio/filters.ts';
import { exportSurround } from '../app/src/export/surround.ts';
import { waveParts, putSample } from '../app/src/export/wave.ts';
import { Zip } from '../app/src/export/zip.ts';
import { atBox, emptyProject, newSound, render } from '../app/src/project.ts';
import { SETUPS } from '../app/src/setups.ts';

const RATE = 48000;
const SECONDS = 8;
const file = (path: string) => readFileSync(new URL(`../app/public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

// The same numbers every time, so that two packs are the same bytes.
let seed = 1;
const noise = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1;
const made = (f: (t: number) => number) => Float32Array.from({ length: SECONDS * RATE }, (_, i) => f(i / RATE));
/** Sounds a second apart at `every`, dying away in `over`. */
const struck = (every: number, over: number, f: (t: number) => number) => made((t) => Math.exp(-(t % every) / over) * f(t % every));
const sine = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);
let low = 0;

interface Stem {
  name: string;
  /** Right, front and up, each -1 to 1. */
  at: [number, number, number];
  audio: Float32Array;
}

const STEMS: Stem[] = [
  { name: 'kick', at: [0, 1, 0], audio: struck(0.5, 0.08, (t) => 0.35 * sine(55, t)) },
  { name: 'clicks', at: [-1, 1, 0], audio: struck(0.25, 0.004, (t) => 0.2 * sine(2500, t)) },
  { name: 'tone', at: [1, 0, 0], audio: made((t) => 0.08 * sine(440, t)) },
  { name: 'noise', at: [-1, -1, 0], audio: made(() => 0.05 * noise()) },
  { name: 'bell', at: [1, -1, 0], audio: struck(1, 0.3, (t) => 0.12 * (sine(880, t) + sine(1320, t))) },
  { name: 'rumble', at: [0, -1, 0], audio: made(() => 0.6 * (low += 0.03 * (noise() - low))) },
  { name: 'overhead', at: [0, 0, 1], audio: struck(0.75, 0.15, (t) => 0.2 * sine(660, t)) },
  { name: 'circling', at: [0, 1, 0.5], audio: made((t) => 0.08 * (sine(330, t) + sine(331.5, t))) },
];

const song = emptyProject('Comparison');
song.layout = '7.1.4';
song.panner = 'standard';
STEMS.forEach(({ name, at }, i) => {
  song.sounds.push(newSound({ id: String(i), channels: 1, frames: SECONDS * RATE }, name));
  Object.assign(song.sounds[i]!, { ...atBox(...at), mode: 'near', room: 0, width: 0 });
});
// The last goes once round the room at half height, clockwise from the front.
const circle = Array.from({ length: 33 }, (_, i) => {
  const a = (i / 32) * 2 * Math.PI;
  return { t: (i / 32) * SECONDS, at: [Math.sin(a), Math.cos(a), 0.5] as const };
});
for (const control of ['azimuth', 'elevation', 'distance'] as const) {
  song.lanes.push({ target: '7', control, points: circle.map(({ t, at }) => ({ t: t * RATE, v: atBox(...at)[control], join: 'line' as const })) });
}

const out = openSync(process.argv[2] ?? 'comparison-pack.zip', 'w');
const zip = new Zip((bytes, at) => writeSync(out, bytes, 0, bytes.length, at));
const mono = (audio: Float32Array) => {
  const { head, tail } = waveParts({ channels: 1, frames: audio.length, mask: 4 });
  const data = new Uint8Array(audio.length * 3);
  audio.reduce((at, x) => putSample(data, at, x), 0);
  return [head, data, tail];
};
STEMS.forEach(({ name, audio }, i) => zip.add(`stems/${i + 1} ${name}.wav`, (give) => mono(audio).forEach(give)));

for (const [kind, name] of [['adm', 'comparison ADM.wav'], ['speakers', 'comparison 7.1.4.wav']] as const) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const report = await exportSurround(
    new Engine(module, filters),
    {
      setup: SETUPS['7.1.4'], render: render(song, 'space'), channels: STEMS.map(() => 1), length: SECONDS * RATE,
      load: async (chunk) => STEMS.map((s) => s.audio.subarray(chunk * RATE, (chunk + 1) * RATE)),
      names: STEMS.map((s) => s.name), song: song.name,
    },
    kind,
    (bytes) => parts.push(bytes.slice()),
    () => {},
  );
  console.log(name, `${report.lufs.toFixed(2)} LUFS, ${report.peak.toFixed(2)} dBTP, turned ${report.turned.toFixed(2)} dB`);
  zip.add(name, (give) => parts.forEach(give));
}

const sheet = `Positions. X is left (-1) to right (1), Y back (-1) to front (1), Z ear height (0) to ceiling (1).

Stem            X      Y      Z
${STEMS.map((s, i) => `${i + 1} ${s.name.padEnd(12)} ${i === 7 ? 'goes once round, clockwise from the front, at Z 0.5' : s.at.map((v) => v.toFixed(2).padStart(5)).join('  ')}`).join('\n')}

To compare: play "comparison ADM.wav" through the other renderer set to 7.1.4, and
"comparison 7.1.4.wav" straight to the same speakers. Each sound should come from the same place
in both, at the same level but for one overall gain. The 7.1.4 channels are
L R C LFE Lrs Rrs Lss Rss Ltf Rtf Ltr Rtr. The stems are dry and are included to check either
against the source.

Spatial Lab's side of this has been measured against the BS.2127 reference. Its ADM files have not
been tried in Dolby's renderer or with a distributor.
`;
zip.add('positions.txt', (give) => give(new TextEncoder().encode(sheet)));
zip.finish();
closeSync(out);
