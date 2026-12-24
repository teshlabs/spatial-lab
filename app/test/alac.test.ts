import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { alacTrack, decodeAlac } from '../src/import/alac.ts';

const found = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// Tones, noise, silence and full-scale steps, so that every way of coding is met. ffmpeg encodes
// them, and the decoder must give back its samples exactly.
test('Apple Lossless decodes to the samples that were encoded', { skip: !found && 'needs ffmpeg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'alac-'));
  const sources = {
    tones: 'sine=f=440:r=44100:d=1,volume=3',
    noise: 'anoisesrc=r=48000:d=1:a=1',
    silence: 'anullsrc=r=48000,atrim=duration=0.5',
    // Two channels that differ, one a square wave with long runs.
    mixed: 'aevalsrc=0.8*sin(300*2*PI*t)+0.1*random(0)|0.8*gt(sin(50*2*PI*t)\\,0)-0.4:s=96000:d=0.6',
    quiet: 'aevalsrc=0.00002*random(1)*lt(t\\,0.2)|0:s=48000:d=1',
  };
  try {
    for (const [name, source] of Object.entries(sources)) {
      for (const [format, bits] of [['s16p', 16], ['s32p', 24]] as const) {
        for (const channels of [1, 2]) {
          const file = join(dir, `${name}-${bits}-${channels}.m4a`);
          const raw = join(dir, 'raw');
          execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-ac', `${channels}`, '-c:a', 'alac', '-sample_fmt', format, file]);
          execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-f', 's32le', '-c:a', 'pcm_s32le', raw]);
          const bytes = new Uint8Array(readFileSync(file));
          const pcm = decodeAlac(bytes, alacTrack(bytes)!);
          const want = new Int32Array(new Uint8Array(readFileSync(raw)).buffer);
          assert.equal(pcm.bits, bits, name);
          assert.equal(pcm.channels, channels);
          assert.equal(pcm.samples[0]!.length * channels, want.length, `${name} ${bits} ${channels}: length`);
          let wrong = 0;
          for (let i = 0; i < want.length; i++) if (pcm.samples[i % channels]![Math.floor(i / channels)]! !== want[i]! >> (32 - bits)) wrong++;
          assert.equal(wrong, 0, `${name}, ${bits} bits, ${channels} channels`);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
