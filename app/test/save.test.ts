// The queue of files on their way to Downloads, against a stand-in for the phone that keeps what
// it is given and can run out of room.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onDisk, PIECE, SaveQueue, type Save, type Store } from '../src/save/queue.ts';

function phone(room = Infinity) {
  const files = new Map<number, { name: string; bytes: number[]; closed: boolean; deleted: boolean }>();
  let handles = 0;
  let used = 0;
  const store: Store = {
    saveOpen(name) {
      files.set(++handles, { name, bytes: [], closed: false, deleted: false });
      return JSON.stringify({ handle: handles });
    },
    saveWrite(handle, data) {
      const piece = Buffer.from(data, 'base64');
      if (used + piece.length > room) return JSON.stringify({ error: 'The phone ran out of space.' });
      used += piece.length;
      const file = files.get(handle)!;
      assert.ok(!file.closed && !file.deleted, 'written after its end');
      for (const byte of piece) file.bytes.push(byte);
      return '{}';
    },
    saveClose(handle) {
      files.get(handle)!.closed = true;
      return JSON.stringify({ name: files.get(handle)!.name, address: `content://${handle}` });
    },
    saveCancel(handle) {
      const file = files.get(handle)!;
      if (!file.closed) file.deleted = true;
    },
  };
  return { store, files };
}

const read = async (piece: Blob) => Buffer.from(await piece.arrayBuffer()).toString('base64');
/** A file whose every byte says which file it is and where. */
const made = (n: number, size: number) => new Blob([Uint8Array.from({ length: size }, (_, i) => (i + 37 * n) & 255)]);

function queue(store: Store, reader = read) {
  let shown: Save[] = [];
  return { queue: new SaveQueue(store, reader, (s) => (shown = s)), shown: () => shown };
}

test('two saves at once each come out whole', async () => {
  const { store, files } = phone();
  const { queue: q, shown } = queue(store);
  const sizes = [3 * PIECE + 11, 2 * PIECE + 5];
  q.add(made(1, sizes[0]!), 'first.wav');
  q.add(made(2, sizes[1]!), 'second.wav');
  await q.idle();
  assert.deepEqual([...files.values()].map((f) => [f.name, f.bytes.length, f.closed]), [['first.wav', sizes[0], true], ['second.wav', sizes[1], true]]);
  for (const [i, file] of [...files.values()].entries()) {
    assert.ok(file.bytes.every((b, at) => b === ((at + 37 * (i + 1)) & 255)), `${file.name} holds another file's bytes`);
  }
  assert.deepEqual(shown().map((s) => s.state), ['saved', 'saved']);
});

test('a second press on a file being saved is ignored', async () => {
  const { store, files } = phone();
  const { queue: q } = queue(store);
  const file = made(1, 2 * PIECE);
  assert.ok(q.add(file, 'mix.wav'));
  assert.equal(q.add(file, 'mix.wav'), null);
  await q.idle();
  assert.equal(files.size, 1);
  // Once it is saved, asking again makes another copy.
  assert.ok(q.add(file, 'mix.wav'));
  await q.idle();
  assert.equal(files.size, 2);
});

test('a cancelled save leaves nothing and the next still happens', async () => {
  const { store, files } = phone();
  let pieces = 0;
  const { queue: q, shown } = queue(store, async (piece) => {
    if (++pieces === 2) q.cancel(first!);
    return read(piece);
  });
  const first = q.add(made(1, 4 * PIECE), 'first.wav');
  q.add(made(2, PIECE), 'second.wav');
  await q.idle();
  assert.deepEqual([...files.values()].map((f) => [f.name, f.deleted, f.closed]), [['first.wav', true, false], ['second.wav', false, true]]);
  assert.deepEqual(shown().map((s) => s.state), ['cancelled', 'saved']);
});

test('a full phone deletes the part, says why, and Try again works once there is room', async () => {
  const full = phone(PIECE);
  const { queue: q, shown } = queue(full.store);
  const id = q.add(made(1, 3 * PIECE), 'big.wav')!;
  await q.idle();
  assert.deepEqual(shown().map((s) => [s.state, s.reason]), [['failed', 'The phone ran out of space.']]);
  assert.ok([...full.files.values()].every((f) => f.deleted));
  full.store.saveWrite = () => '{}';
  q.retry(id);
  await q.idle();
  assert.deepEqual(shown().map((s) => s.state), ['saved']);
});

test('a render on disk is copied by the app, in strides, and never read into the page', async () => {
  const asked: [string, number, number][] = [];
  const store: Store = {
    saveOpen: () => '{"handle":1}',
    saveWrite: () => assert.fail('nothing passes through the page'),
    saveRendered: (_, render, at, bytes) => (asked.push([render, at, bytes]), '{}'),
    saveClose: () => '{"name":"Song ADM.wav","address":"a"}',
    saveCancel: () => {},
  };
  let saves: Save[] = [];
  const queue = new SaveQueue(store, () => assert.fail('not read'), (s) => (saves = s));
  // As long as a four-minute song's ADM file.
  const size = 590_000_000;
  queue.add(onDisk('adm', size), 'Song ADM.wav');
  await queue.idle();
  assert.equal(saves[0]!.state, 'saved');
  assert.equal(asked.reduce((sum, [, at, bytes]) => (assert.equal(at, sum), sum + bytes), 0), size);
  assert.ok(asked.every(([render, , bytes]) => render === 'adm' && bytes <= 8 << 20));
});
