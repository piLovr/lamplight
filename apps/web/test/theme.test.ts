import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LOOK } from '../../../packages/schema/src/index.ts';
import { readTheme, themeText } from '../src/theme.ts';

test('a look survives being written and read, and nonsense changes nothing', () => {
  const look = { ...DEFAULT_LOOK, theme: 'light' as const, corners: 26 as const, color: 'full' as const };
  assert.deepEqual(readTheme(themeText(look, 'x'), DEFAULT_LOOK), look);
  assert.deepEqual(readTheme('base: purple\nradius: 9\nhello', look), look);
});
