import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ORDER, SETUPS } from '../src/setups.ts';
import { speakersOf } from '../src/speakers.ts';

const source = readFileSync(new URL('../../engine/space/layout.h', import.meta.url), 'utf8');

/** The engine's tables, read out of its header. */
function engine() {
  const names = /enum \{ (C, L,[^}]*)\};/.exec(source)![1]!.split(',').map((n) => n.trim()).filter(Boolean);
  const table = /static const Point points\[kSpeakers\] = \{([\s\S]*?)\};/.exec(source)![1]!;
  const points = [...table.replace(/\/\/.*$/gm, '').matchAll(/\{(-?\d+), (-?\d+)\}/g)].map((m) => ({ azimuth: +m[1]!, elevation: +m[2]! }));
  const sets = /static const Set sets\[[^\]]*\] = \{([\s\S]*?)\n    \};/.exec(source)![1]!;
  const lists = [...sets.replace(/\/\/.*$/gm, '').matchAll(/\{(\d+),\s*\{([^}]*)\}\}/g)];
  return lists.map((m) => m[2]!.split(',').map((n) => n.trim()).map((n) => (n === 'F' ? null : points[names.indexOf(n)]!)));
}

// The order of the engine's Layout enum.
const LAYOUTS = ['free', '5.1', '7.1', '7.1.4', 'stereo', 'quad', '5.1.2', '5.1.4', '7.1.2', '9.1.4', '9.1.6', 'auro-9.1', 'auro-11.1', '22.2'] as const;

test('every setup is drawn where the engine plays it', () => {
  const sets = engine();
  assert.equal(sets.length, LAYOUTS.length);
  assert.equal(ORDER.length, LAYOUTS.length);
  LAYOUTS.forEach((layout, i) => {
    if (layout === 'free') return;
    const drawn = speakersOf(layout);
    assert.equal(drawn.length, SETUPS[layout].channels, layout);
    assert.deepEqual(drawn.map((s) => s.at), sets[i], layout);
    for (const s of drawn) assert.equal(s.at === null, s.name.startsWith('LFE'), `${layout} ${s.name}`);
  });
});
