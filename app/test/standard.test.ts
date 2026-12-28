// Standard mode: the room box of BS.2127. A place is held as a direction and a distance, so it
// must come back exactly; the speaker file and the ADM file must put a sound in the same place;
// and switching a song between the two ways of placing must not change its balance.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { bedded, exportSurround } from '../src/export/surround.ts';
import { SETUPS } from '../src/setups.ts';
import { atBox, boxOf, emptyProject, newSound, render, setPanner } from '../src/project.ts';

const RATE = 48000;
const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

test('a place in the room box comes back from its direction and distance', () => {
  for (const x of [-1, -0.6, 0, 0.3, 1])
    for (const y of [-1, -0.2, 0, 0.7, 1])
      for (const z of [-1, -0.4, 0, 0.5, 1]) {
        const back = boxOf(atBox(x, y, z));
        [x, y, z].forEach((v, i) => assert.ok(Math.abs(back[i]! - v) < 2e-4 + (x || y || z ? 0 : 0.01), `${x} ${y} ${z} came back as ${back}`));
      }
});

/** One mono sound on 7.1.4, placed in the room. */
function song(x: number, y: number, z: number) {
  const p = emptyProject('Box');
  p.layout = '7.1.4';
  p.sounds.push(newSound({ id: 'a', channels: 1, frames: RATE }, 'one'));
  Object.assign(p.sounds[0]!, { ...atBox(x, y, z), room: 0, mode: 'near' });
  return p;
}

async function exported(p: ReturnType<typeof song>, kind: 'speakers' | 'adm') {
  const tone = Float32Array.from({ length: RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 500 * i) / RATE));
  const parts: Uint8Array[] = [];
  await exportSurround(
    new Engine(module, filters),
    { setup: SETUPS['7.1.4'], render: render(p, 'space'), channels: [1], length: RATE, load: async () => [tone], names: ['one'], song: p.name },
    kind,
    (bytes) => parts.push(bytes.slice()),
    () => {},
  );
  return Buffer.concat(parts);
}

/** The share of the power in each of the file's twelve channels. */
function shares(bytes: Buffer): number[] {
  const at = bytes.indexOf('data') + 8;
  const end = at + bytes.readUInt32LE(at - 4);
  const power = new Array<number>(12).fill(0);
  for (let i = at, c = 0; i + 3 <= end; i += 3, c = (c + 1) % 12) power[c]! += (bytes.readIntLE(i, 3) / 8388608) ** 2;
  const all = power.reduce((a, b) => a + b, 0);
  return power.map((v) => v / all);
}

test('the speaker file and the ADM file have a sound in the same place', async () => {
  // L R C LFE Lrs Rrs Lss Rss Ltf Rtf Ltr Rtr: each place is one speaker's own corner of the room.
  for (const [place, channel] of [[[0, 1, 0], 2], [[-1, 0, 0], 6], [[1, -1, 0], 5], [[-1, 1, 1], 8], [[1, -1, 1], 11]] as const) {
    const p = song(place[0], place[1], place[2]);
    const heard = shares(await exported(p, 'speakers'));
    assert.ok(heard[channel]! > 0.999, `at ${place} it is in channel ${channel}: ${heard.map((v) => v.toFixed(3))}`);
    const xml = (await exported(p, 'adm')).toString('latin1');
    const object = xml.slice(xml.indexOf('audioChannelFormat audioChannelFormatID="AC_00031'));
    const written = ['X', 'Y', 'Z'].map((a) => Number(new RegExp(`coordinate="${a}">([^<]+)<`).exec(object)![1]));
    written.forEach((v, i) => assert.ok(Math.abs(v - place[i]!) < 1e-3, `${a(i)} of ${place} was written as ${v}`));
  }
  function a(i: number) {
    return 'XYZ'[i];
  }
});

test('size, snap and zones are written to the ADM file, and a sound can be kept in the bed', async () => {
  const p = song(0.2, 0.5, 0);
  Object.assign(p.sounds[0]!, { size: 0.4, snap: true, zones: 'no-back' });
  const xml = (await exported(p, 'adm')).toString('latin1');
  for (const part of ['<width>0.400000</width>', '<channelLock>1</channelLock>', '<zone minX="-1" maxX="1" minY="-1" maxY="-1"'])
    assert.ok(xml.includes(part), part);
  p.sounds[0]!.bed = true;
  assert.deepEqual(bedded([1], render(p, 'space')), [0]);
  assert.ok(!(await exported(p, 'adm')).toString('latin1').includes('AC_00031'), 'no object is left');
});

test('switching the way of placing keeps the balance, and switching back changes nothing', () => {
  const p = song(0, 1, 0);
  Object.assign(p.sounds[0]!, { distance: 4, gainDb: -3 });
  const free = structuredClone(p);
  free.panner = 'free';
  const moved = structuredClone(free);
  setPanner(moved, 'standard');
  // Free mode took 20 log 4 off it for being four metres away; the fader does now.
  assert.ok(Math.abs(moved.sounds[0]!.gainDb - (-3 - 20 * Math.log10(4))) < 1e-9);
  setPanner(moved, 'free');
  assert.ok(Math.abs(moved.sounds[0]!.gainDb - free.sounds[0]!.gainDb) < 1e-9);
  assert.equal(moved.sounds[0]!.distance, 4);
});

test('a song from before Standard mode is placed as it was', () => {
  const old = song(0, 1, 0);
  delete old.panner;
  assert.equal(render(old, 'space').settings[0]!.box, undefined);
});
