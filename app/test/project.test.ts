// The saved form of a song: old ones open and sound as they did, clips are put together
// exactly, and lanes give the values they were drawn with.
import { KEKE, EKO, newEffect, swapSides } from '../src/effects.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rangeOf, valueAt, type Point } from '../src/automation.ts';
import { CHUNK } from '../src/audio/chunks.ts';
import { composeChunk, fadeAt, type ReadAudio } from '../src/audio/compose.ts';
import { decisionFile } from '../src/decisions.ts';
import {
  applyMix, captureMix, cleanName, COLOURS, emptyProject, newSound, render, sameMix, songFrames, tracks, type Track,
} from '../src/project.ts';
import { upgrade } from '../src/upgrade.ts';
import { MASTER } from '../src/effects.ts';

/** A song as version 1 saved it. */
function old() {
  const sound = (id: string, channels: 1 | 2, more: object) => ({
    id, channels, frames: 96000, name: id, role: 'others', azimuth: 10, elevation: 0, distance: 2, width: 0,
    gainDb: -3, mode: 'near', lockLevel: false, mute: false, solo: false, motion: null,
    effects: [{ type: 'reverb', on: true, p: [-20] }], ...more,
  });
  const sounds = [
    sound('vox', 1, { width: 90 }),
    sound('pad', 2, { mode: 'room', width: 60 }),
    sound('fx', 1, { mode: 'wide', width: 0 }),
    sound('untouched', 1, { azimuth: 0, distance: 1, gainDb: 0 }),
  ];
  const choice = (s: (typeof sounds)[number], mode: string) =>
    ({ azimuth: s.azimuth, elevation: s.elevation, distance: s.distance, width: s.width, gainDb: s.gainDb, mode, motion: s.motion });
  const reverb = { seconds: 2.5, damping: 0.5, predelayMs: 20 };
  const master = { pushDb: 3, ceilingDb: -2, releaseMs: 200 };
  const kept = sounds.map(({ id, azimuth, width, mode, gainDb, effects }) => ({ id, azimuth, width, mode, gainDb, effects }));
  return {
    version: 1, id: 'p', name: 'Old', created: '', session: 2, reference: null, layout: '5.1', sounds, reverb, master,
    snapshots: [{ layout: 'free', reverb, master, makeSpace: { mode: 'off', voice: null, amount: 1 }, sounds: kept }, null, null, null],
    decisions: [{ soundId: 'fx', session: 2, before: choice(sounds[2]!, 'near'), after: choice(sounds[2]!, 'wide'), reason: ['wider'], note: '' }],
    makeSpace: { mode: 'off', voice: null, amount: 1 },
  };
}

test('a song of version 1 opens with the same settings', () => {
  const p = upgrade(old());
  assert.equal(p.version, 2);
  // The limiter's newer controls come at rest, and the old ceiling stays where it was.
  assert.deepEqual(p.master, { ...MASTER, pushDb: 3, ceilingDb: -2, releaseMs: 200 });
  const low = old();
  low.master = { pushDb: 0, ceilingDb: -12, releaseMs: 100 };
  assert.equal(upgrade(low).master.ceilingDb, -6, 'a ceiling below the range comes up to it');
  const [vox, pad, fx] = p.sounds;
  // Near had no room, and a width did nothing to a mono sound that was not Wide.
  assert.deepEqual([vox!.mode, vox!.room, vox!.width], ['near', 0, 0]);
  assert.deepEqual([pad!.mode, pad!.room, pad!.width], ['room', 1, 60]);
  assert.deepEqual([fx!.mode, fx!.room, fx!.width], ['room', 1, 90]);
  assert.deepEqual(p.returns[0]!.reverb, { seconds: 2.5, damping: 0.5, predelayMs: 20 });
  assert.equal(songFrames(p), 96000);
  assert.deepEqual(vox!.takes, [{ id: 'vox', channels: 1, frames: 96000 }]);
  assert.deepEqual(tracks(p)[0], {
    channels: 1,
    clips: [{ audio: 'vox', start: 0, offset: 0, length: 96000, gain: 1, fadeIn: 0, fadeOut: 0 }],
  });
  const space = render(p, 'space');
  assert.deepEqual(space.settings.map((s) => [s.mode, s.room]), [['near', 0], ['room', 1], ['room', 1], ['near', 0]]);
  assert.deepEqual(space.effects[0], [{ type: 'reverb', on: true, p: [-20] }]);
  assert.deepEqual(space.moves, []);
  assert.equal(space.layout, '5.1');
  // The kept mix and the record of decisions are brought along.
  assert.deepEqual(p.snapshots[0]!.sounds.map((s) => [s.mode, s.room]), [['near', 0], ['room', 1], ['room', 1], ['near', 0]]);
  assert.equal(p.decisions[0]!.after!.mode, 'room');
  assert.equal(decisionFile(p).filter((d) => d.sound === 'fx').length, 1);
  assert.equal(decisionFile(p).filter((d) => d.sound === 'untouched').length, 0);
  applyMix(p, p.snapshots[0]!);
  assert.equal(p.returns[0]!.reverb.seconds, 2.5);
  assert.equal(upgrade(structuredClone(p) as never).sounds[0]!.room, 0, 'upgrading twice changes nothing');
});

test('a movement recorded before paths went round the head still goes through it', () => {
  const song = old() as { sounds: { motion: unknown }[] };
  song.sounds[0]!.motion = [{ t: 0, x: 1, y: 0, z: 0 }, { t: 1, x: -1, y: 0, z: 0 }];
  const p = upgrade(song);
  assert.deepEqual(p.sounds.slice(0, 2).map((s) => s.through), [true, false]);
  assert.deepEqual(render(p, 'space').through.slice(0, 2), [true, false]);
});

// Two recordings whose samples say where they came from.
const read: ReadAudio = async (id, channels, first, frames) =>
  Float32Array.from({ length: frames * channels }, (_, i) => (id === 'a' ? 1 : 1000) * (first + Math.floor(i / channels) + 1));

async function compose(track: Track, from = 0) {
  const out = new Float32Array(CHUNK * track.channels);
  await composeChunk(track, from, read, out);
  return out;
}

test('a clip is read from where it says, at its level', async () => {
  const clip = { audio: 'a', start: 100, offset: 40, length: 50, gain: 1, fadeIn: 0, fadeOut: 0 };
  const out = await compose({ channels: 2, clips: [clip, { ...clip, audio: 'b', start: 120, length: 10, gain: 0.5 }] });
  assert.deepEqual([out[99], out[100], out[149], out[150]], [0, 41, 90, 0]);
  assert.equal(out[120], 61 + 0.5 * 41000, 'clips that overlap are summed');
  assert.equal(out[CHUNK + 100], 41);
  const later = await compose({ channels: 1, clips: [{ ...clip, start: CHUNK - 10 }] }, CHUNK);
  assert.deepEqual([later[0], later[39], later[40]], [51, 90, 0], 'a clip carries on into the next piece');
});

test('one clip fading out as another fades in keeps the level', () => {
  const length = 4800;
  for (let i = 0; i < 960; i += 7) {
    const out = fadeAt({ length, fadeIn: 0, fadeOut: 960 }, length - 960 + i);
    const up = fadeAt({ length, fadeIn: 960, fadeOut: 0 }, i);
    assert.ok(Math.abs(out + up - 1) < 1e-12);
  }
  assert.equal(fadeAt({ length, fadeIn: 960, fadeOut: 960 }, 2000), 1);
});

test('a lane gives its points, joined as each says, and holds its ends', () => {
  const points: Point[] = [{ t: 100, v: 0, join: 'line' }, { t: 200, v: 10, join: 'step' }, { t: 300, v: 20, join: 'curve' }, { t: 400, v: 0, join: 'line' }];
  assert.deepEqual([0, 100, 150, 250, 300, 325, 350, 500].map((t) => valueAt(points, t)), [0, 0, 5, 10, 20, 16.875, 10, 0]);
});

test('an angle takes the short way round', () => {
  const points: Point[] = [{ t: 0, v: 170, join: 'line' }, { t: 100, v: -170, join: 'line' }];
  assert.deepEqual([25, 50, 75].map((t) => valueAt(points, t, 360)), [175, -180, -175]);
});

test('every control a lane may name has a range', () => {
  assert.deepEqual(rangeOf('azimuth'), [-180, 180]);
  assert.deepEqual(rangeOf('fx.saturator.0'), [0, 30]);
  assert.equal(rangeOf('fx.saturator.9'), null);
  assert.equal(rangeOf('nothing'), null);
});

test('groups move levels together, and their solo and mute reach their sounds', () => {
  const p = emptyProject('g');
  p.sounds = ['a', 'b', 'c'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  p.groups = [{ id: 'g', name: 'G', gainDb: -6, mute: false, solo: false }];
  p.sounds[0]!.group = p.sounds[1]!.group = 'g';
  const gains = () => render(p, 'space').settings.map((s) => Math.round(1000 * s.gain) / 1000);
  assert.deepEqual(gains(), [0.501, 0.501, 1]);
  p.groups[0]!.solo = true;
  assert.deepEqual(gains(), [0.501, 0.501, 0]);
  p.groups[0]!.mute = true;
  assert.deepEqual(gains(), [0, 0, 0]);
});

test('a kept mix brings back groups, returns and lanes, and leaves later ones alone', () => {
  const p = emptyProject('k');
  p.sounds = [newSound({ id: 'a', channels: 1, frames: 48000 }, 'a')];
  p.lanes = [{ target: 'a', control: 'gain', points: [{ t: 0, v: -6, join: 'line' }] }];
  const kept = captureMix(p);
  p.lanes[0]!.points[0]!.v = 0;
  p.returns[0]!.gainDb = -12;
  applyMix(p, kept);
  assert.ok(sameMix(captureMix(p), kept));
  p.sounds.push(newSound({ id: 'b', channels: 1, frames: 48000 }, 'b'));
  p.lanes.push({ target: 'b', control: 'room', points: [{ t: 0, v: 0, join: 'line' }] });
  applyMix(p, kept);
  assert.equal(p.lanes.length, 2);
});

test('names come from the file, without extension, track number or underscores', () => {
  assert.equal(cleanName('kick_in.wav'), 'Kick in');
  assert.equal(cleanName('03_shaker.wav'), 'Shaker');
  assert.equal(cleanName('1 - LV comp.wav'), 'LV comp');
  assert.equal(cleanName('12 talking.drum.wav'), 'Talking drum');
  assert.equal(cleanName('808 bass.wav'), '808 bass');
  assert.equal(cleanName('___.wav'), '___');
});

test('A|B keeps the other setting without changing what is heard', () => {
  const p = emptyProject('a');
  p.sounds = [newSound({ id: 'a', channels: 1, frames: 48000 }, 'a')];
  p.sounds[0]!.effects = [newEffect('eq')];
  const eq = () => p.sounds[0]!.effects[0]!;
  const kept = captureMix(p);
  swapSides(eq());
  assert.ok(sameMix(captureMix(p), kept), 'the two settings start the same');
  eq().p[0] = 6;
  assert.ok(!sameMix(captureMix(p), kept));
  swapSides(eq());
  assert.ok(sameMix(captureMix(p), kept), 'back on A, with B held aside');
  assert.equal(eq().b![0], 6);
  assert.equal(eq().side, undefined);
});

test('a sound saved without a type, colour or file name is given them', () => {
  const old = emptyProject('a');
  old.sounds = ['a', 'b'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  for (const s of old.sounds as unknown as Record<string, unknown>[]) {
    delete s.kind;
    delete s.colour;
    delete s.file;
  }
  const now = upgrade(structuredClone(old));
  assert.deepEqual(now.sounds.map((s) => [s.kind, s.colour, s.file]), [[null, COLOURS[0], 'a'], [null, COLOURS[1], 'b']]);
});

test('the spatial delay of an old song becomes Delay with the same sound', () => {
  const p = emptyProject('old');
  const sound = newSound({ id: 'a', channels: 1, frames: 48000 }, 'a');
  sound.effects = [{ type: 'delay', on: true, p: [375, 0.35, -14, 110, 5000] }];
  p.sounds = [sound];
  p.lanes = [{ target: 'a', control: 'fx.delay.2', points: [{ t: 0, v: -6, join: 'straight' }] }] as never;
  const up = upgrade(structuredClone(p) as never);
  const [time, feedback, blend, turn, tone, repeats, , , , rise, away, , , jump] = up.sounds[0]!.effects[0]!.p;
  assert.deepEqual([time, feedback, turn, tone, repeats, rise, away, jump], [375, 0.35, 110, 5000, 5, 0, 1, 1]);
  // Half a turn of Blend is the old 0 dB, so -14 dB is half of a fifth.
  assert.ok(Math.abs(blend! - 0.5 * 10 ** (-14 / 20)) < 1e-12);
  assert.ok(Math.abs(up.lanes[0]!.points[0]!.v - 0.5 * 10 ** (-6 / 20)) < 1e-12);
  assert.deepEqual(upgrade(structuredClone(up) as never), up, 'upgrading twice changes nothing');
});

test('a delay set in note values takes its time from the tempo', () => {
  const p = emptyProject('t');
  const sound = newSound({ id: 'a', channels: 1, frames: 48000 }, 'a');
  sound.effects = [newEffect('delay')];
  sound.effects[0]!.p[EKO.note] = 6;
  p.sounds = [sound];
  const time = () => render(p, 'space').effects[0]![0]!.p[EKO.time];
  assert.equal(time(), 300, 'without a tempo the milliseconds stand');
  p.tempo.bpm = 100;
  assert.equal(time(), 300);
  p.tempo.bpm = 150;
  assert.equal(time(), 200);
});

test('make space of an old song becomes Ducking for the whole mix', () => {
  const old = { ...emptyProject('o'), giveWay: undefined, makeSpace: { mode: 'dip', voice: 'v', amount: 0.5 } };
  const p = upgrade(structuredClone(old) as never);
  assert.deepEqual(p.giveWay, { type: 'giveway', on: true, lead: 'v', p: [0, -3, 2000, 0, -45, 300, 70, 600] });
  assert.ok(!('makeSpace' in p));
  const off = { ...old, makeSpace: { mode: 'off', voice: 'v', amount: 1 } };
  assert.equal(upgrade(off as never).giveWay, null);
});

test('a sound is under its own Ducking, else its group\'s, else the mix\'s', () => {
  const p = emptyProject('g');
  p.sounds = ['lead', 'own', 'grouped', 'rest'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  p.groups = [{ id: 'g', name: 'Music', gainDb: 0, mute: false, solo: false }];
  p.sounds[1]!.group = p.sounds[2]!.group = 'g';
  const give = (down: number, lead: string) => ({ ...newEffect('giveway'), p: [down, 0, 2000, 0, -40, 100, 40, 200], lead });
  p.sounds[1]!.effects = [give(-1, 'rest')];
  p.groups[0]!.giveWay = give(-2, 'lead');
  p.giveWay = give(-3, 'lead');
  const sent = render(p, 'space').effects.map((list) => list.map((e) => [e.p[0], e.p.at(-1)]));
  assert.deepEqual(sent.slice(1), [[[-1, 3]], [[-2, 0]], [[-3, 0]]]);
  assert.deepEqual(render(p, 'stereo').effects, [[], [], [], []], 'and none of them on the stereo side');
});

test('Pitch spreader goes to the engine where the sound is placed, frozen or not, and not on the stereo side', () => {
  const p = emptyProject('o');
  p.sounds = [newSound({ id: 'a', channels: 1, frames: 48000 }, 'a')];
  p.sounds[0]!.effects = [newEffect('gangan'), newEffect('owambe')];
  const types = (side: 'space' | 'stereo') => render(p, side).effects[0]!.map((e) => e.type);
  assert.deepEqual(types('space'), ['gangan', 'owambe']);
  assert.deepEqual(types('stereo'), ['gangan']);
});

test('Chorus and rotary goes to the engine where the sound is placed, its note value turned to hertz by the tempo', () => {
  const p = emptyProject('k');
  p.sounds = [newSound({ id: 'a', channels: 1, frames: 48000 }, 'a')];
  p.sounds[0]!.effects = [newEffect('keke')];
  const speed = (side: 'space' | 'stereo') => render(p, side).effects[0]!.map((e) => e.p[KEKE.speed]);
  assert.deepEqual(speed('stereo'), []);
  p.sounds[0]!.effects[0]!.p[KEKE.note] = 3; // a quarter note to a turn
  assert.deepEqual(speed('space'), [0.8], 'by hand until there is a tempo');
  p.tempo.bpm = 96;
  assert.deepEqual(speed('space'), [1.6]);
});

test('a group\'s Bus compressor goes to each of its sounds, on both sides', () => {
  const p = emptyProject('m');
  p.sounds = ['a', 'b', 'c'].map((id) => newSound({ id, channels: 1, frames: 48000 }, id));
  p.groups = ['x', 'g'].map((id) => ({ id, name: id, gainDb: 0, mute: false, solo: false }));
  p.sounds[0]!.group = p.sounds[2]!.group = 'g';
  p.groups[1]!.glue = newEffect('mainland');
  for (const side of ['space', 'stereo'] as const) {
    const sent = render(p, side).effects.map((list) => list.map((e) => [e.type, e.p.at(-1)]));
    assert.deepEqual(sent, [[['mainland', 1]], [], [['mainland', 1]]], side);
  }
});
