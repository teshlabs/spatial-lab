import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { readAaf } from '../src/import/aaf.ts';
import { readWavHeader } from '../src/audio/wav.ts';

// Written by pyaaf2 (tools/make-aaf-fixtures.py), in both sector sizes the container allows.
const fixture = (name: string) => new Blob([new Uint8Array(gunzipSync(readFileSync(new URL(`fixtures/${name}.gz`, import.meta.url))))]);

const near = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);

for (const name of ['mix-4096.aaf', 'mix-512.aaf']) {
  test(`${name}: tracks, clips and crossfades come over, and the rest is listed`, async () => {
    const beside = [new File([new Uint8Array(100)], 'Shaker Loop.wav')];
    const song = await readAaf(fixture(name), 'x', beside);
    assert.equal(song.name, 'Tune');
    assert.deepEqual(song.tracks.map((t) => t.name), ['Drum', 'Shaker']);
    const [drum, shaker] = song.tracks;
    const shape = drum!.clips.map((c) => [c.start, c.offset, c.length, c.fadeIn, c.fadeOut]);
    // A second of silence, half a second from half way in, a tenth of a second's crossfade into the
    // next, and after a gap the clip inside a gain effect.
    const wanted = [[1, 0.5, 0.5, 0, 0.1], [1.4, 0, 0.5, 0.1, 0], [91300 / 48000, 0, 0.25, 0, 0]];
    assert.equal(shape.length, 3);
    shape.forEach((c, i) => assert.ok(near(c, wanted[i]!), `${c} against ${wanted[i]}`));
    // This track counts in 25ths of a second.
    assert.ok(near([shaker!.clips[0]!.start, shaker!.clips[0]!.length], [2, 1]));
    assert.equal(shaker!.clips[0]!.file, 'Shaker Loop.wav');
    assert.equal(song.files.get('Shaker Loop.wav'), beside[0]);

    const inside = await readWavHeader(song.files.get(drum!.clips[0]!.file)!);
    assert.deepEqual([inside.channels, inside.rate, inside.frames], [1, 48000, 48000]);
    assert.deepEqual(song.left, ['Effects, level changes and automation were not carried over.']);
  });
}

test('audio kept outside and not given is named', async () => {
  const song = await readAaf(fixture('mix-4096.aaf'), 'x');
  assert.deepEqual(song.tracks.map((t) => t.name), ['Drum']);
  assert.ok(song.left.some((s) => s.includes('shaker loop.wav') && s.includes('together with the AAF')));
});

test('a file that is not AAF is refused', async () => {
  await assert.rejects(readAaf(new Blob([new Uint8Array(600)]), 'x'), /not an AAF/);
});
