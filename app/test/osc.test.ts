import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heading } from '../src/control/heading.ts';
import { orientationOf, parseOsc } from '../src/control/osc.ts';

const pad = (s: string) => {
  const out = Buffer.alloc((Math.floor(s.length / 4) + 1) * 4);
  out.write(s);
  return out;
};
const floats = (address: string, ...values: number[]) =>
  Buffer.concat([pad(address), pad(',' + 'f'.repeat(values.length)), ...values.map((v) => {
    const b = Buffer.alloc(4);
    b.writeFloatBE(v);
    return b;
  })]);
const bundle = (...packets: Buffer[]) =>
  Buffer.concat([pad('#bundle'), Buffer.alloc(8), ...packets.flatMap((p) => {
    const size = Buffer.alloc(4);
    size.writeInt32BE(p.length);
    return [size, p];
  })]);
const still = { yaw: 0, pitch: 0, roll: 0 };

test('messages and bundles are read, and anything else is left', () => {
  assert.deepEqual(parseOsc(floats('/ypr', 30, -5, 2)), [{ address: '/ypr', args: [30, -5, 2] }]);
  assert.deepEqual(parseOsc(bundle(floats('/yaw', 1), floats('/roll', 2))).map((m) => m.address), ['/yaw', '/roll']);
  for (const junk of [Buffer.from('hello'), Buffer.alloc(0), floats('/ypr', 1, 2, 3).subarray(0, 14), bundle(floats('/yaw', 1)).subarray(0, 18)]) {
    assert.doesNotThrow(() => parseOsc(junk));
  }
});

test('trackers say where the head is in several ways', () => {
  const of = (address: string, ...values: number[]) => orientationOf(parseOsc(floats(address, ...values))[0]!, still);
  assert.deepEqual(of('/SceneRotator/ypr', 90, 10, -10), { yaw: 90, pitch: 10, roll: -10 });
  assert.deepEqual(of('/yaw', 45), { yaw: 45, pitch: 0, roll: 0 });
  // A quarter turn to the left, about z.
  const turned = of('/SceneRotator/quaternions', Math.SQRT1_2, 0, 0, Math.SQRT1_2)!;
  assert.ok(Math.abs(turned.yaw - 90) < 0.01 && Math.abs(turned.pitch) < 0.01 && Math.abs(turned.roll) < 0.01);
  assert.equal(of('/volume', 1), null);
  assert.equal(of('/ypr', 1), null);
});

test('the head is measured from where it was centred, the short way round', () => {
  const none = { yaw: false, pitch: false, roll: false };
  assert.deepEqual(heading({ yaw: -170, pitch: 5, roll: 0 }, { yaw: 170, pitch: 0, roll: 0 }, none), { yaw: 20, pitch: 5, roll: 0 });
  assert.equal(heading({ yaw: 30, pitch: 0, roll: 0 }, still, { ...none, yaw: true }).yaw, -30);
});
