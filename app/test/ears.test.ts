// Ears: the check's turns and scoring, the correction's filters and file, and the rooms.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HEADS, readFilters, readHead } from '../src/audio/filters.ts';
import { burst, LEVEL } from '../src/ears/burst.ts';
import { bandsOf, coefficients, NO_CORRECTION, parseParametric, preampDb, responseAt } from '../src/ears/filters.ts';
import { impulse, PLACES as BOXES } from '../src/ears/places.ts';
import { best, PLACES, score, trials } from '../src/ears/trials.ts';

test('every head is asked about every place once, and scored by the angle it is off', () => {
  let seed = 3;
  const all = trials(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  assert.equal(all.length, HEADS.length * PLACES.length);
  assert.equal(new Set(all.map((t) => `${t.head} ${t.azimuth}`)).size, all.length);
  assert.equal(best([]), null);

  const answers = all.map((t) => ({
    ...t,
    // One head is always right, one mirrors front and back, the others are a place off.
    said: t.head === 'H5' ? t.azimuth : t.head === 'D1' ? (t.azimuth >= 0 ? 180 - t.azimuth : -180 - t.azimuth) : ((t.azimuth + 45 + 180) % 360) - 180,
  }));
  assert.deepEqual(score(answers, 'H5'), { right: 8, of: 8, off: 0, flips: 0 });
  const mirrored = score(answers, 'D1');
  assert.equal(mirrored.right, 2, 'only the two sides are their own mirror');
  assert.equal(mirrored.flips, 6);
  assert.equal(score(answers, 'H6').off, 45);
  assert.equal(best(answers), 'H5');
});

// An AutoEq file for a common headphone, as the project writes them.
const FILE = `Preamp: -6.1 dB
Filter 1: ON LSC Fc 105 Hz Gain 6.4 dB Q 0.70
Filter 2: ON PK Fc 8800 Hz Gain 5.1 dB Q 1.42
Filter 3: ON PK Fc 118 Hz Gain -3.1 dB Q 0.50
Filter 4: ON HSC Fc 10000 Hz Gain -2.1 dB Q 0.70`;

test('a parametric EQ file is read, and its filters give the gains it names', () => {
  const file = parseParametric(FILE, 'a.txt');
  assert.equal(file.preamp, -6.1);
  assert.deepEqual(file.bands.map((b) => b.type), ['low', 'peak', 'peak', 'high']);
  assert.throws(() => parseParametric('Filter 1: ON LP Fc 100 Hz Gain 0 dB Q 1', 'b'), /LP filters are not read/);
  assert.throws(() => parseParametric('hello', 'c'), /no parametric EQ filters/);
  // A peak gives its gain at its frequency, and a shelf its gain at the far end.
  assert.ok(Math.abs(responseAt([file.bands[1]!], 8800, 48000) - 5.1) < 1e-6);
  assert.ok(Math.abs(responseAt([file.bands[0]!], 1, 48000) - 6.4) < 0.01);
  assert.ok(Math.abs(responseAt([file.bands[3]!], 23999, 48000) + 2.1) < 0.05);
  const [b, a] = coefficients({ type: 'highpass', f: 1000, gain: 0, q: Math.SQRT1_2 }, 48000);
  assert.ok(Math.abs(b[0]! + b[1]! + b[2]!) < 1e-12 && a[0] === 1);
});

test('the correction is turned down by as much as it boosts', () => {
  const c = { ...NO_CORRECTION, bass: 12, file: parseParametric(FILE, 'a.txt') };
  const pre = preampDb(c, 48000);
  for (let f = 20; f < 20000; f *= 1.01) assert.ok(responseAt(bandsOf(c), f, 48000) + pre < 0.02, `${f}`);
  assert.equal(preampDb({ ...c, on: false }, 48000), 0);
  assert.equal(preampDb(NO_CORRECTION, 48000), 0);
});

test('rooms are the same every time, and their tails die away', () => {
  for (const box of BOXES) {
    const ir = impulse(box, 48000);
    assert.equal(!!ir, box.speakers || !!box.room, box.id);
    if (!ir) continue;
    assert.deepEqual(impulse(box, 48000), ir);
    assert.equal(ir.length, 4);
    if (!box.room) continue;
    const energy = (from: number, to: number) => ir[1]!.subarray(from, to).reduce((s, v) => s + v * v, 0);
    const n = ir[0]!.length;
    // Over the second half of its length a tail loses 30 dB.
    const eighth = n >> 3;
    assert.ok(energy(n - eighth, n) < energy(n - 5 * eighth, n - 4 * eighth) / 100, box.id);
  }
});

test('the check plays every head at the same level, and left is heard on the left', async () => {
  const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
  const read = async (path: string) => new Uint8Array(file(path)).buffer;
  const filters = await readFilters(read);
  const module = new WebAssembly.Module(file('engine.wasm'));
  for (const name of HEADS) {
    const [left, right] = burst(module, filters, await readHead(read, name), 90);
    const energy = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0);
    const level = Math.sqrt((energy(left) + energy(right)) / (2 * 3 * 0.12 * 48000));
    assert.ok(Math.abs(level / LEVEL - 1) < 1e-3, `${name} ${level}`);
    assert.ok(energy(left) > 3 * energy(right), name);
    assert.ok(left.every((v) => Math.abs(v) < 1));
  }
});
