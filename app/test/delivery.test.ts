import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELIVERY_SETTINGS, timecode, timecodeSamples } from '../src/delivery.ts';
import { adm } from '../src/export/adm.ts';
import { readAdm } from '../src/export/adm-read.ts';
import { FRAME_RATES, readDbmd, writeDbmd, type Dbmd } from '../src/export/dbmd.ts';
import { waveParts } from '../src/export/wave.ts';

const told: Dbmd = {
  frameRate: '25',
  downmix: 'Lo/Ro',
  stereo: { centre: -3, surround: -6, height: -9 },
  channels: ['mid', 'mid', 'mid', 'off', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'near', 'far', 'off', 'mid'],
};

test('what a renderer is told reads back, and every segment has its checksum', () => {
  const bytes = writeDbmd(told);
  assert.equal(bytes.length % 2, 0);
  assert.deepEqual(readDbmd(bytes), { ...told, surround: undefined });
  // EBU Tech 3285 s6: the size's low byte, the payload and the checksum come to zero.
  const ids: number[] = [];
  for (let at = 4; bytes[at]; ) {
    const size = bytes[at + 1]! | (bytes[at + 2]! << 8);
    const sum = bytes.subarray(at + 3, at + 4 + size).reduce((s, b) => s + b, size);
    assert.equal(sum % 256, 0, `segment ${bytes[at]}`);
    ids.push(bytes[at]!);
    at += 4 + size;
  }
  assert.deepEqual(ids, [7, 9, 10]);
  const harmed = bytes.slice();
  harmed[20]! ^= 1;
  assert.equal(readDbmd(harmed), null);
});

test('the file names Spatial Lab as what made it, and no one else', () => {
  const text = Buffer.from(writeDbmd(told)).toString('latin1');
  assert.match(text, /Created by Spatial Lab/);
  assert.doesNotMatch(text, /dolby/i);
});

test('a timecode is samples since midnight and back, at every rate', () => {
  for (const rate of FRAME_RATES) {
    for (const at of ['00:00:00:00', '00:00:59:22', '00:10:00:00', '01:01:00:02', '10:00:00:00', '23:59:59:23']) {
      const samples = timecodeSamples(at, rate);
      assert.notEqual(samples, null, `${at} at ${rate}`);
      assert.equal(timecode(samples!, rate), at, `${at} at ${rate}`);
    }
  }
  assert.equal(timecodeSamples('01:00:00:00', '24'), 3600 * 48000);
  assert.equal(timecodeSamples('00:00:01:00', '23.976'), Math.round(1.001 * 48000));
  // Drop frame keeps to the clock within a frame after an hour.
  assert.ok(Math.abs(timecodeSamples('01:00:00:00', '29.97 drop')! - 3600 * 48000) < 1602);
  assert.equal(timecodeSamples('00:01:00:00', '29.97 drop'), null);
  assert.equal(timecodeSamples('00:00:00:24', '24'), null);
});

test('opening a delivery file again finds what was said in it', async () => {
  const frames = 480;
  const { axml, chna } = adm('Song', frames, [{ name: 'Voice', channels: [[{ frame: 0, azimuth: 30, elevation: 0 }]] }]);
  const start = timecodeSamples('10:00:00:00', '25')!;
  const channels = 11;
  const { head, tail } = waveParts({ channels, frames, axml, chna, dbmd: writeDbmd({ ...told, channels: [...told.channels.slice(0, 10), 'near'] }), timeReference: start });
  const file = new Blob([head, new Uint8Array(frames * 3 * channels), tail]);
  const read = await readAdm(file);
  assert.ok(read);
  assert.deepEqual(read.delivery, { frameRate: '25', downmix: 'Lo/Ro', stereo: told.stereo, surround: undefined, start: '10:00:00:00' });
  assert.equal(read.tracks.find((t) => t.name === 'Voice')!.headphones, 'near');
  assert.equal(read.tracks.find((t) => t.lfe)!.headphones, 'off');
  assert.deepEqual(DELIVERY_SETTINGS.frameRate, '24');
});
