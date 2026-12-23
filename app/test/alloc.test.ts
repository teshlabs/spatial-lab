// The audio thread must not allocate. What it runs in JavaScript each block is checked here
// with V8's sampling heap profiler, which records every allocation it samples and who made it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from 'node:inspector/promises';
import { Automator } from '../src/automation.ts';
import { RATE, type Engine } from '../src/audio/engine.ts';
import { newMovement, SHAPES } from '../src/movement.ts';
import { emptyProject, newSound, render } from '../src/project.ts';

interface Node {
  callFrame: { url: string; functionName: string };
  selfSize: number;
  children: Node[];
}

/** Bytes allocated by the app's own code while `run` runs, by function. */
async function allocatedBy(run: () => void): Promise<Map<string, number>> {
  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.enable');
  await session.post('HeapProfiler.startSampling', {
    samplingInterval: 256,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  } as never);
  run();
  const { profile } = await session.post('HeapProfiler.stopSampling');
  session.disconnect();
  const found = new Map<string, number>();
  const walk = (node: Node) => {
    const { url, functionName } = node.callFrame;
    if (url.includes('/app/src/') && node.selfSize) found.set(functionName, (found.get(functionName) ?? 0) + node.selfSize);
    node.children.forEach(walk);
  };
  walk(profile.head as unknown as Node);
  return found;
}

test('moving 48 sounds by lanes and movements allocates nothing', async () => {
  const p = emptyProject('song');
  p.tempo.bpm = 120;
  for (let i = 0; i < 48; i++) {
    p.sounds.push(newSound({ id: `s${i}`, channels: 1, frames: 60 * RATE }, `s${i}`));
    p.lanes.push({ target: `s${i}`, control: 'gain', points: [{ t: 0, v: -6, join: 'line' }, { t: 60 * RATE, v: 0, join: 'line' }] });
  }
  SHAPES.forEach((shape, k) => {
    const members = p.sounds.slice(k * 6, k * 6 + 6).map((s) => s.id);
    p.movements.push({ ...newMovement(`m${k}`, shape, members), wander: 0.5, drawn: [[1, 0], [0, 1], [-1, -1]] });
  });
  const r = render(p, 'space');
  const engine = { setSource: () => {}, setEffects: () => {} } as unknown as Engine;
  const channels = p.sounds.map(() => 1);
  const automator = new Automator();
  automator.setSettings(r.settings);
  automator.setMoves(r.moves);
  let frame = 0;
  const blocks = (n: number) => {
    for (let b = 0; b < n; b++) automator.apply(engine, channels, (frame += 128));
  };
  // Long enough for the code to be compiled as it will run.
  blocks(3000);
  const made = await allocatedBy(() => blocks(3000));
  // 144,000 moves: one allocation each would be megabytes. A little is the profiler's own noise.
  const total = [...made.values()].reduce((a, b) => a + b, 0);
  assert.ok(total < 64 * 1024, `${total} bytes: ${[...made].map(([f, n]) => `${f} ${n}`).join(', ')}`);
});
