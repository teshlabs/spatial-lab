import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brief } from '../src/brief.ts';

test('a long name keeps its start and its end', () => {
  assert.equal(brief('Vocals', 11), 'Vocals');
  assert.equal(brief('Lead vocal double harmony take 12', 18), 'Lead voca…take 12');
  assert.notEqual(brief('Lead vocal double harmony take 1', 11), brief('Lead vocal double harmony take 2', 11));
  assert.ok(brief('Lead vocal double harmony take 12', 11).length <= 11);
});
