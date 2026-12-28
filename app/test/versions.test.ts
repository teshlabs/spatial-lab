import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyProject } from '../src/project.ts';
import { changed, toDrop } from '../src/storage/versions.ts';

const day = 24 * 3600 * 1000;

test('the newest versions are all kept, then one for each day before', () => {
  const now = Date.UTC(2026, 11, 28, 12);
  // Thirty within one afternoon, then three a day for ten days before.
  const recent = Array.from({ length: 30 }, (_, i) => now - i * 60000);
  const older = Array.from({ length: 30 }, (_, i) => now - day * (1 + Math.floor(i / 3)) - (i % 3) * 60000);
  const dropped = new Set(toDrop([...older, ...recent]));
  assert.ok(recent.slice(0, 20).every((t) => !dropped.has(t)));
  assert.ok(recent.slice(20).every((t) => dropped.has(t)));
  assert.equal(older.filter((t) => !dropped.has(t)).length, 10);
  assert.ok(older.every((t, i) => dropped.has(t) === (i % 3 !== 0)));
});

test('opening a song again is not a change to it', () => {
  const song = emptyProject('Song');
  assert.equal(changed(song, { ...song, session: song.session + 1 }), false);
  assert.equal(changed(song, { ...song, name: 'Other' }), true);
});
