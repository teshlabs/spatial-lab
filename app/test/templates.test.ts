import assert from 'node:assert/strict';
import { test } from 'node:test';
import { found } from '../src/find.ts';
import { glideStep } from '../src/glide.ts';
import { captureMix, emptyProject, newSound } from '../src/project.ts';
import { applyTemplate, makeTemplate } from '../src/templates.ts';

const sound = (name: string) => newSound({ id: name + Math.random(), channels: 1, frames: 48000 }, name);

test('a template goes onto sounds of the same name, then of the same kind, and carries no places in time', () => {
  const one = emptyProject('One');
  one.sounds.push(sound('Vox'), sound('Big kick'));
  Object.assign(one.sounds[0]!, { azimuth: 30, gainDb: -3, motion: [{ t: 0, x: 1, y: 0, z: 0 }] });
  Object.assign(one.sounds[1]!, { kind: 'drum', elevation: -20 });
  one.environment = 'church';
  const t = makeTemplate('Band', one);
  const two = emptyProject('Two');
  two.sounds.push(sound('Snare'), sound('vox'), sound('Pad'));
  two.sounds[0]!.kind = 'drum';
  assert.equal(applyTemplate(two, t), 2);
  assert.deepEqual([two.sounds[1]!.azimuth, two.sounds[1]!.gainDb, two.sounds[1]!.motion], [30, -3, null]);
  assert.equal(two.sounds[0]!.elevation, -20);
  assert.equal(two.sounds[0]!.name, 'Snare');
  assert.equal(two.environment, 'church');
  assert.equal(two.sounds[2]!.azimuth, 0);
});

test('a glide goes the shorter way round and arrives exactly', () => {
  const p = emptyProject('Song');
  p.sounds.push(sound('a'));
  Object.assign(p.sounds[0]!, { azimuth: 170, gainDb: -12 });
  const from = captureMix(p);
  Object.assign(p.sounds[0]!, { azimuth: -170, gainDb: 0 });
  const to = captureMix(p);
  glideStep(p, from, to, 0.5);
  assert.deepEqual([Math.abs(p.sounds[0]!.azimuth), p.sounds[0]!.gainDb], [180, -6]);
  glideStep(p, from, to, 1);
  assert.deepEqual([p.sounds[0]!.azimuth, p.sounds[0]!.gainDb], [-170, 0]);
});

test('sounds are found by name, kind, group and state', () => {
  const p = emptyProject('Song');
  p.sounds.push(sound('Lead vox'));
  p.groups.push({ id: 'g', name: 'Voices', gainDb: 0, mute: false, solo: false });
  Object.assign(p.sounds[0]!, { group: 'g', kind: 'voice', mute: true });
  const s = p.sounds[0]!;
  for (const text of ['', 'lead', 'VOICES', 'voice muted']) assert.ok(found(p, s, text), text);
  assert.equal(found(p, s, 'drum'), false);
});
