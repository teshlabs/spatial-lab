import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setOut } from '../src/demo/song.ts';
import { DEMO_BARS, DEMO_PARTS, LOOP, LOOP_BARS } from '../src/demo.ts';
import { isInsert, isSend, MAX_INSERTS } from '../src/effects.ts';
import { emptyProject } from '../src/project.ts';

test('the demo song is thirty-two loops that do not clip, have no seam, and are the same every time', () => {
  assert.equal(DEMO_PARTS.length, 32);
  assert.equal(new Set(DEMO_PARTS.map((p) => p.name)).size, 32);
  for (const part of DEMO_PARTS) {
    const loop = part.render();
    assert.equal(loop.length, LOOP);
    let peak = 0;
    for (const v of loop) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.02 && peak < 0.9, `${part.name} peaks at ${peak}`);
    // No step where the end meets the start that is bigger than the steps inside.
    let step = 0;
    for (let i = 1; i < loop.length; i++) step = Math.max(step, Math.abs(loop[i]! - loop[i - 1]!));
    assert.ok(Math.abs(loop[0]! - loop[LOOP - 1]!) <= step, `${part.name} clicks at its seam`);
    assert.deepEqual(part.render(), loop, part.name);
    for (const [from, to] of part.plays) assert.ok(from % LOOP_BARS === 0 && to % LOOP_BARS === 0 && to <= DEMO_BARS);
  }
});

test('the demo sets every sound out, moves some and uses the plugins', () => {
  const p = emptyProject('Demo');
  setOut(p, DEMO_PARTS.map((_, i) => `take-${i}`));
  assert.equal(p.sounds.length, 32);
  for (const s of p.sounds) {
    assert.ok(s.clips.length > 0, `${s.name} never plays`);
    assert.ok(s.effects.filter((e) => isInsert(e.type)).length + s.effects.filter((e) => isSend(e.type)).length <= MAX_INSERTS);
  }
  const used = new Set(p.sounds.flatMap((s) => s.effects.map((e) => e.type)));
  for (const g of p.groups) if (g.glue) used.add(g.glue.type);
  used.add(p.giveWay!.type);
  used.add(p.returns.at(-1)!.space!.type);
  // Owambe is left off for what it costs; Last Bus Stop is on the master of every song.
  assert.equal(used.size, 14, [...used].join(' '));
  assert.equal(p.movements.flatMap((m) => m.members).length, 7);
  assert.ok(p.lanes.length > 0 && p.patch!.cables.length === 3);
});
