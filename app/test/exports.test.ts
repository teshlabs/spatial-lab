// Stems, 7.1.4 and ADM: the files are well formed, the channels hold what their names say, and
// the same song gives the same bytes.
import assert from 'node:assert/strict';
import { cartesian, polar } from '../src/export/adm.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { readWavHeader } from '../src/audio/wav.ts';
import { newEffect } from '../src/effects.ts';
import { lines } from '../src/export/report.ts';
import { readAdm, split } from '../src/export/adm-read.ts';
import { fromXyz } from '../src/motion.ts';
import { harmonics } from '../src/export/ambisonics.ts';
import { exportStems, stemName } from '../src/export/stems.ts';
import { exportSurround } from '../src/export/surround.ts';
import { SETUPS } from '../src/setups.ts';
import { waveParts } from '../src/export/wave.ts';
import { crc32, Zip } from '../src/export/zip.ts';
import { emptyProject, newSound, render } from '../src/project.ts';

const RATE = 48000;
const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

function chunks(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset);
  const out = new Map<string, Uint8Array>();
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    const size = v.getUint32(at + 4, true);
    out.set(id, bytes.subarray(at + 8, at + 8 + size));
    at += 8 + size + (size & 1);
  }
  assert.equal(v.getUint32(4, true), bytes.length - 8, 'the RIFF size is the file');
  return out;
}

/** The energy of each channel of 24-bit samples. */
function energies(data: Uint8Array, channels: number): number[] {
  const out = new Array<number>(channels).fill(0);
  for (let at = 0, c = 0; at < data.length; at += 3, c = (c + 1) % channels) {
    const v = ((data[at]! | (data[at + 1]! << 8) | (data[at + 2]! << 16)) << 8) >> 8;
    out[c]! += (v / 8388608) ** 2;
  }
  return out;
}

const tone = (f: number, seconds: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / RATE));

/** A sound hard left, one above behind on the right, and a dry one. */
function song() {
  const p = emptyProject('Test & <song>');
  // What the files hold is read back to the sample; dither has its own test.
  delete p.dither;
  p.sounds.push(
    newSound({ id: 'a', channels: 1, frames: 2 * RATE }, 'left'),
    newSound({ id: 'b', channels: 1, frames: 2 * RATE }, 'up'),
    newSound({ id: 'c', channels: 1, frames: 2 * RATE }, 'dry'),
  );
  Object.assign(p.sounds[0]!, { azimuth: 90, room: 0 });
  Object.assign(p.sounds[1]!, { azimuth: -135, elevation: 45, room: 0 });
  Object.assign(p.sounds[2]!, { mode: 'dry' });
  p.lanes.push({ target: 'a', control: 'azimuth', points: [{ t: 0, v: 90, join: 'line' }, { t: 2 * RATE, v: 30, join: 'line' }] });
  return p;
}
const AUDIO = [tone(220, 2), tone(330, 2), tone(440, 2)];

async function surround(kind: 'speakers' | 'adm' | 'ambisonics') {
  const parts: Uint8Array[] = [];
  const report = await exportSurround(
    new Engine(module, filters),
    { setup: SETUPS['7.1.4'], render: render(song(), 'space'), channels: [1, 1, 1], length: 2 * RATE, load: async () => AUDIO, names: ['left', 'up', 'dry'], song: song().name },
    kind,
    (bytes) => parts.push(bytes.slice()),
    () => {},
  );
  return { bytes: new Uint8Array(Buffer.concat(parts)), report };
}

test('the 7.1.4 file has twelve channels with their mask, each sound where it was put', async () => {
  const { bytes, report } = await surround('speakers');
  const found = chunks(bytes);
  const fmt = new DataView(found.get('fmt ')!.slice().buffer);
  assert.equal(fmt.getUint16(0, true), 0xfffe);
  assert.equal(fmt.getUint16(2, true), 12);
  assert.equal(fmt.getUint32(20, true), SETUPS['7.1.4'].mask);
  assert.ok(new TextDecoder().decode(found.get('LIST')!).includes('Spatial Lab by Tesh Labs'));
  assert.equal((await readWavHeader(new Blob([bytes]))).frames, 2.5 * RATE);
  assert.ok(report.turned <= 0);
  const [fl, fr, fc, lfe, bl, br, sl, sr, tfl, tfr, tbl, tbr] = energies(found.get('data')!, 12);
  assert.equal(lfe, 0);
  assert.ok(sl! + fl! > 10 * (sr! + tbl!), 'the left sound is at the left front and side');
  assert.ok(tbr! > 10 * tbl!, 'the raised one is in the right back height speaker');
  assert.ok(fl! > 1 && fr! > 1, 'the dry one is in the front pair');
  assert.ok(fc! >= 0 && br! >= 0 && tfl! >= 0 && tfr! >= 0 && bl! >= 0);
  assert.deepEqual((await surround('speakers')).bytes, bytes);
});

test('the ADM file has a bed and an object for each placed sound, moving as it did', async () => {
  const { bytes } = await surround('adm');
  if (process.env.ADM_OUT) writeFileSync(process.env.ADM_OUT, bytes);
  const found = chunks(bytes);
  const chna = found.get('chna')!;
  const tracks = new DataView(chna.slice().buffer).getUint16(0, true);
  assert.equal(tracks, 12, 'ten of the bed and two objects');
  assert.equal(chna.length, 4 + 40 * tracks);
  assert.equal(new DataView(found.get('fmt ')!.slice().buffer).getUint16(2, true), 12);
  const xml = new TextDecoder().decode(found.get('axml')!);
  assert.ok(xml.includes('audioObjectName="left"') && xml.includes('audioObjectName="up"'));
  assert.ok(!xml.includes('audioObjectName="dry"'), 'a dry sound stays in the bed');
  assert.ok(xml.includes('Test &#38; &#60;song&#62;'));
  assert.ok(xml.includes('<speakerLabel>RC_Lts</speakerLabel>') && xml.includes('audioPackFormatID="AP_00011001"'));
  assert.ok(!xml.includes('coordinate="azimuth"'), 'the profile is cartesian');
  const left = /audioChannelFormatName="left"[^>]*>(.*?)<\/audioChannelFormat>/s.exec(xml)![1]!;
  const xs = [...left.matchAll(/coordinate="X">([-\d.]+)</g)].map((m) => Number(m[1]));
  const ys = [...left.matchAll(/coordinate="Y">([-\d.]+)</g)].map((m) => Number(m[1]));
  // It goes from hard left (90 degrees) to the left front corner (30).
  assert.ok(xs.length > 20 && xs[0] === -1 && ys[0]! < 0.5 && Math.abs(xs.at(-1)! + 1) < 0.01 && ys.at(-1)! > 0.97, `${xs.length} blocks, y from ${ys[0]} to ${ys.at(-1)}`);
  const e = energies(found.get('data')!, 12);
  assert.ok(e[10]! > 100 && e[11]! > 100, 'the objects carry their sounds');
  assert.ok(e[0]! > 1 && e[1]! > 1, 'the bed has the dry sound');
});

test('an ADM file over the delivery limits is turned down to them, and the report says so', async () => {
  const p = song();
  for (const sound of p.sounds) sound.gainDb = 6;
  const parts: Uint8Array[] = [];
  const report = await exportSurround(
    new Engine(module, filters),
    { setup: SETUPS['7.1.4'], render: render(p, 'space'), channels: [1, 1, 1], length: 2 * RATE, load: async () => AUDIO, names: ['left', 'up', 'dry'], song: p.name },
    'adm',
    (bytes) => parts.push(bytes.slice()),
    () => {},
  );
  assert.ok(report.turned < -1, `turned ${report.turned}`);
  assert.ok(report.lufs <= -18 && report.peak <= -1, `${report.lufs} LUFS, ${report.peak} dBTP`);
  assert.ok(Math.max(report.lufs + 18, report.peak + 1) > -0.1, 'and no further than needed');
  assert.ok(lines(report, true).every((l) => l.passes !== false));
  assert.deepEqual([report.channels, report.objects, report.bedded], [12, 2, 0]);
});

test('the harmonics of every order are of unit energy in any direction, as SN3D has them', () => {
  for (const [azimuth, elevation] of [[0, 0], [90, 0], [-135, 30], [17, -62], [0, 90]] as const) {
    const g = harmonics(azimuth, elevation);
    for (const [from, to] of [[0, 1], [1, 4], [4, 9], [9, 16]]) {
      const energy = g.slice(from, to).reduce((sum, v) => sum + v * v, 0);
      assert.ok(Math.abs(energy - 1) < 1e-9, `${azimuth}, ${elevation}, channels ${from} to ${to}: ${energy}`);
    }
  }
  // Ahead is X, left is Y, up is Z.
  assert.deepEqual([...harmonics(0, 0).slice(1, 4)].map(Math.round), [0, 0, 1]);
  assert.deepEqual([...harmonics(90, 0).slice(1, 4)].map(Math.round), [1, 0, 0]);
  assert.deepEqual([...harmonics(0, 90).slice(1, 4)].map(Math.round), [0, 1, 0]);
});

test('the ambisonic file has sixteen channels, and a sound on the left leans left', async () => {
  const p = emptyProject('left');
  p.sounds.push(newSound({ id: 'a', channels: 1, frames: 2 * RATE }, 'left'));
  Object.assign(p.sounds[0]!, { azimuth: 90, room: 0 });
  const parts: Uint8Array[] = [];
  await exportSurround(
    new Engine(module, filters),
    { setup: SETUPS['7.1.4'], render: render(p, 'space'), channels: [1], length: 2 * RATE, load: async () => [AUDIO[0]!], names: ['left'], song: p.name },
    'ambisonics',
    (bytes) => parts.push(bytes.slice()),
    () => {},
  );
  const found = chunks(new Uint8Array(Buffer.concat(parts)));
  assert.equal(new DataView(found.get('fmt ')!.slice().buffer).getUint16(2, true), 16);
  const data = found.get('data')!;
  const sample = (frame: number, channel: number) => {
    const at = (frame * 16 + channel) * 3;
    return (((data[at]! | (data[at + 1]! << 8) | (data[at + 2]! << 16)) << 8) >> 8) / 8388608;
  };
  let wy = 0;
  let wx = 0;
  let w = 0;
  for (let i = RATE / 2; i < RATE; i++) {
    w += sample(i, 0) ** 2;
    wy += sample(i, 0) * sample(i, 1);
    wx += sample(i, 0) * sample(i, 3);
  }
  assert.ok(w > 1, 'it is heard');
  assert.ok(wy / w > 0.97 && Math.abs(wx / w) < 0.05, `left ${wy / w}, ahead ${wx / w}`);
});

test('a point of the cube gives back the direction that made it', () => {
  for (let azimuth = -175; azimuth <= 180; azimuth += 12.5) {
    for (const elevation of [-70, -30, -10, 0, 20, 30, 55, 80]) {
      const back = polar(...cartesian(azimuth, elevation));
      assert.ok(Math.abs(back.azimuth - azimuth) < 0.01 && Math.abs(back.elevation - elevation) < 0.01, `${azimuth}, ${elevation}: ${JSON.stringify(back)}`);
    }
  }
});

test('an ADM file opens again with its sounds, their audio, places and movement', async () => {
  const { bytes } = await surround('adm');
  const file = new Blob([bytes]);
  const found = (await readAdm(file))!;
  assert.equal(found.name, 'Test & <song>');
  assert.equal(found.tracks.length, 12);
  const parts = await split(file, found);
  const objects = parts.filter((p) => !p.track.bed);
  assert.deepEqual(objects.map((p) => p.track.name), ['left', 'up']);
  // The silent channels of the bed are left behind, and the dry sound's two are kept.
  assert.ok(parts.length >= 4 && parts.length < 12);
  const [left, up] = objects;
  assert.ok(Math.abs(up!.track.spot.azimuth + 135) < 0.5 && Math.abs(up!.track.spot.elevation - 45) < 0.5, JSON.stringify(up!.track.spot));
  assert.equal(up!.track.path, null);
  const path = left!.track.path!;
  assert.ok(path.length > 20);
  assert.ok(Math.abs(fromXyz(path[0]!.x, path[0]!.y, path[0]!.z).azimuth - 90) < 0.5);
  assert.ok(Math.abs(fromXyz(path.at(-1)!.x, path.at(-1)!.y, path.at(-1)!.z).azimuth - 30) < 2);
  const header = await readWavHeader(left!.wav);
  assert.deepEqual([header.channels, header.bits, header.frames], [1, 24, 2.5 * RATE]);
  assert.equal(await readAdm(new Blob([(await surround('speakers')).bytes])), null, 'a plain WAV is not one');
});

test('a direction becomes the point of the cube that BS.2127 gives it', () => {
  const near = (azimuth: number, elevation: number, want: number[]) =>
    cartesian(azimuth, elevation).forEach((v, i) => assert.ok(Math.abs(v - want[i]!) < 1e-9, `${azimuth}, ${elevation}: ${cartesian(azimuth, elevation)}`));
  near(0, 0, [0, 1, 0]);
  near(30, 0, [-1, 1, 0]);
  near(-30, 0, [1, 1, 0]);
  near(110, 0, [-1, -1, 0]);
  near(-110, 0, [1, -1, 0]);
  near(180, 0, [0, -1, 0]);
  near(30, 30, [-1, 1, 1]);
  near(0, 90, [0, 0, 1]);
});

test('stems are each sound with its inserts, in a ZIP with right sums', async () => {
  const out = new Uint8Array(3_000_000);
  let end = 0;
  const contour = newEffect('saturator');
  await exportStems(
    new Engine(module, filters),
    [
      { name: 'kick/1', channels: 1, inserts: [], lanes: [], wires: [] },
      { name: 'kick/1', channels: 1, inserts: [contour], lanes: [], wires: [] },
    ],
    RATE,
    async () => AUDIO[0]!.slice(0, RATE),
    (bytes, at) => {
      out.set(bytes, at);
      end = Math.max(end, at + bytes.length);
    },
    () => {},
  );
  const zip = out.subarray(0, end);
  if (process.env.ZIP_OUT) writeFileSync(process.env.ZIP_OUT, zip);
  const v = new DataView(zip.buffer);
  assert.equal(v.getUint32(end - 22, true), 0x06054b50);
  assert.equal(v.getUint16(end - 12, true), 2);
  const read = (at: number) => {
    const size = v.getUint32(at + 18, true), name = v.getUint16(at + 26, true);
    const body = zip.subarray(at + 30 + name, at + 30 + name + size);
    assert.equal(crc32(body), v.getUint32(at + 14, true));
    return { name: new TextDecoder().decode(zip.subarray(at + 30, at + 30 + name)), body, next: at + 30 + name + size };
  };
  const first = read(0), second = read(first.next);
  assert.deepEqual([first.name, second.name], [stemName('kick/1', 0), stemName('kick/1', 1)]);
  assert.equal(first.name, '01 kick 1.wav');
  const plain = chunks(first.body.slice()).get('data')!;
  assert.equal(plain.length, RATE * 3);
  assert.ok(Math.abs(energies(plain, 1)[0]! / (0.045 * RATE) - 1) < 0.01, 'with no inserts it is the recording');
  assert.notDeepEqual(chunks(second.body.slice()).get('data'), plain);
});

test('the sums and headers are the published ones', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const { head, tail } = waveParts({ channels: 2, frames: 1 });
  assert.equal(head.length, 44);
  assert.equal(new DataView(head.buffer).getUint32(4, true), head.length + 6 + tail.length - 8);
  new Zip(() => {}).finish();
});

test('a file for speakers has the channels of the song’s setup, and its mask', async () => {
  for (const layout of ['stereo', '5.1', '22.2'] as const) {
    const p = song();
    p.layout = layout;
    const parts: Uint8Array[] = [];
    await exportSurround(
      new Engine(module, filters),
      { setup: SETUPS[layout], render: render(p, 'space'), channels: [1, 1, 1], length: 2 * RATE, load: async () => AUDIO, names: ['left', 'up', 'dry'], song: p.name },
      'speakers',
      (bytes) => parts.push(bytes.slice()),
      () => {},
    );
    const found = chunks(new Uint8Array(Buffer.concat(parts)));
    const fmt = new DataView(found.get('fmt ')!.slice().buffer);
    assert.equal(fmt.getUint16(2, true), SETUPS[layout].channels);
    assert.equal(fmt.getUint32(20, true), SETUPS[layout].mask);
    const e = energies(found.get('data')!, SETUPS[layout].channels);
    assert.ok(e.reduce((a, b) => a + b, 0) > 100, layout);
  }
});
