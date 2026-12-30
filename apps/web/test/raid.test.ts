import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveSize } from '../src/raid.ts';

test('the size of one drive follows from the array', () => {
  assert.equal(driveSize(16, 'raid1', 2), 16);
  assert.equal(driveSize(32, 'raid5', 3), 16);
  assert.equal(driveSize(16, 'raid0', 2), undefined);
});
