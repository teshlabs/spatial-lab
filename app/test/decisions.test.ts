import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDecision, decisionFile, glance, openDecision, track } from '../src/decisions.ts';
import { applyMix, captureMix, newSound, upgrade, type Project } from '../src/project.ts';

function song(): Project {
  return upgrade({
    version: 1, id: 'p', name: 'demo-1', created: '', session: 3, reference: null,
    sounds: ['lead vocal', 'keys'].map((name) => newSound({ id: name, channels: 1, frames: 48000 }, name)),
  } as unknown as Project);
}

function change(p: Project, f: (p: Project) => void) {
  const before = glance(p);
  f(p);
  track(p, before);
}

test('the file has exactly the fields of the plan', () => {
  const p = song();
  p.sounds[0]!.role = 'spotlight';
  change(p, () => Object.assign(p.sounds[0]!, { elevation: 5, distance: 1.2 }));
  change(p, () => (p.sounds[0]!.gainDb = -3.5));
  openDecision(p)!.reason.push('clearer');
  openDecision(p)!.note = 'sat on top of the keys before';
  assert.deepEqual(decisionFile(p), [
    {
      song: 'demo-1', renderer: 'obr-3oa-ambient', session: 3,
      sound: 'lead vocal', role: 'spotlight',
      position: { azimuth: 0, elevation: 5, distance: 1.2, width: 0 },
      gain_db: -3.5, mode: 'near', motion: null,
      before: { azimuth: 0, elevation: 0, distance: 1 },
      reason: ['clearer'], note: 'sat on top of the keys before',
      status: 'hunch',
    },
  ]);
  assert.deepEqual(Object.keys(decisionFile(p)[0]!), [
    'song', 'renderer', 'session', 'sound', 'role', 'position', 'gain_db', 'mode', 'motion', 'before', 'reason', 'note', 'status',
  ]);
});

test('an entry runs until another sound changes or a reason has been given', () => {
  const p = song();
  change(p, () => (p.sounds[0]!.azimuth = 10));
  change(p, () => (p.sounds[0]!.azimuth = 30));
  change(p, () => (p.sounds[1]!.azimuth = -40));
  openDecision(p)!.reason.push('wider');
  change(p, () => (p.sounds[1]!.azimuth = -60));
  closeDecision(p);
  assert.deepEqual(
    decisionFile(p).map((r) => [r.sound, r.before.azimuth, r.position.azimuth, r.reason]),
    [['lead vocal', 0, 30, []], ['keys', 0, -40, ['wider']], ['keys', -40, -60, []]],
  );
});

test('a change taken back before moving on is not a decision', () => {
  const p = song();
  change(p, () => (p.sounds[0]!.distance = 2));
  change(p, () => (p.sounds[0]!.distance = 1));
  change(p, () => (p.sounds[1]!.distance = 2));
  assert.equal(p.decisions.length, 1);
  assert.equal(decisionFile(p).length, 1);
});

test('after recalling a mix the file still ends with what is heard', () => {
  const p = song();
  const start = captureMix(p);
  change(p, () => (p.sounds[0]!.azimuth = 45));
  change(p, () => (p.sounds[1]!.azimuth = -45));
  change(p, () => applyMix(p, start));
  assert.equal(openDecision(p), undefined, 'several sounds at once is not one choice');
  const out = decisionFile(p);
  assert.deepEqual(out.map((r) => [r.sound, r.position.azimuth]), [['lead vocal', 45], ['keys', -45], ['lead vocal', 0], ['keys', 0]]);
});
