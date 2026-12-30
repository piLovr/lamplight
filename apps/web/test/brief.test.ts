import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_BRIEF } from '../src/brief.ts';

test('the copied brief is the one in the docs', () => {
  assert.ok(readFileSync(new URL('../../../docs/connect-your-app.md', import.meta.url), 'utf8').includes(APP_BRIEF));
});
