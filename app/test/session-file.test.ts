import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzip, zipOf } from '../src/session/file.ts';

test('what goes into a session file comes out of it, and damage is noticed', async () => {
  const audio = new Uint8Array(3 << 20).map((_, i) => (i * 7) & 255);
  const zip = await zipOf([['project.json', new Blob(['{}'])], ['audio/a.f32', new Blob([audio])]]);
  const found = await unzip(zip);
  assert.deepEqual([...found.keys()], ['project.json', 'audio/a.f32']);
  assert.deepEqual(new Uint8Array(await found.get('audio/a.f32')!.arrayBuffer()), audio);

  const damaged = new Uint8Array(await zip.arrayBuffer());
  damaged[1000]! ^= 1;
  await assert.rejects(unzip(new Blob([damaged])), /damaged/);
  await assert.rejects(unzip(zip.slice(0, zip.size - 5)), /damaged/);
});
