import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelText, OFF, toDb, toTravel } from '../src/console/fader.ts';
import { setGroup, strips, ungroup } from '../src/console/strips.ts';
import { turn } from '../src/motion.ts';
import { emptyProject, newSound, render } from '../src/project.ts';

test('the fader law: unity three quarters up, +12 at the top, silence at the bottom', () => {
  assert.equal(toDb(1), 12);
  assert.equal(toDb(0.75), 0);
  assert.equal(toDb(0), OFF);
  assert.equal(toDb(0.02), OFF);
  for (const db of [12, 6, 0, -0.5, -6, -20, -40, -60]) assert.equal(toDb(toTravel(db)), db);
  assert.equal(toTravel(OFF), 0);
  assert.equal(levelText(OFF), 'off');
  assert.equal(levelText(1.5), '+1.5 dB');
});

function song(names: string[]) {
  const p = emptyProject('Test');
  for (const name of names) p.sounds.push(newSound({ id: name, channels: 1, frames: 48000 }, name));
  return p;
}

test('a group stands where its first member does, and shows the others when opened', () => {
  const p = song(['kick', 'voice', 'snare']);
  setGroup(p, 0, 'new', () => 'drums');
  setGroup(p, 2, 'drums');
  const keys = (open: string[]) => strips(p, open).map((s) => `${s.kind}:${s.key}`);
  assert.deepEqual(keys([]), ['group:drums', 'sound:voice', 'return:room']);
  assert.deepEqual(keys(['drums']), ['group:drums', 'sound:kick', 'sound:snare', 'sound:voice', 'return:room']);
  assert.equal(p.groups[0]!.name, 'Group 1');
});

test('a group moves its members, and goes when the last one leaves', () => {
  const p = song(['kick', 'snare']);
  setGroup(p, 0, 'new', () => 'drums');
  setGroup(p, 1, 'drums');
  p.groups[0]!.gainDb = -6;
  p.lanes.push({ target: 'drums', control: 'gain', points: [{ t: 0, v: 0, join: 'line' }] });
  const gains = render(p, 'space').settings.map((s) => s.gain);
  assert.ok(Math.abs(gains[0]! - 10 ** (-6 / 20)) < 1e-9 && gains[0] === gains[1]);
  p.groups[0]!.mute = true;
  assert.equal(render(p, 'space').settings[0]!.gain, 0);
  setGroup(p, 0, null);
  assert.equal(p.groups.length, 1);
  setGroup(p, 1, 'new', () => 'other');
  assert.deepEqual(p.groups.map((g) => g.id), ['other'], 'the empty one went');
  assert.equal(p.lanes.length, 0);
  ungroup(p, 'other');
  assert.equal(p.groups.length, 0);
  assert.ok(p.sounds.every((s) => s.group === null));
});

test('a movement turns about the head, keeping its heights and times', () => {
  const [a, b] = turn([{ t: 0, x: 2, y: 0, z: 1 }, { t: 3, x: 0, y: 1, z: -1 }], 90);
  assert.ok(Math.hypot(a!.x, a!.y - 2) < 1e-9 && a!.z === 1 && a!.t === 0, 'front goes to the left');
  assert.ok(Math.hypot(b!.x + 1, b!.y) < 1e-9 && b!.z === -1 && b!.t === 3, 'left goes behind');
});
