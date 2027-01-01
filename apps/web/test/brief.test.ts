import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { read } from '../../../services/custom/yaml.ts';
import { APP_BRIEF, WIDGET_BRIEF, WIDGET_EXAMPLE } from '../src/brief.ts';

test('the copied brief is the one in the docs', () => {
  assert.ok(readFileSync(new URL('../../../docs/connect-your-app.md', import.meta.url), 'utf8').includes(APP_BRIEF));
});

test('the brief for a widget file is the one in the docs, and its example can be read', () => {
  assert.ok(readFileSync(new URL('../../../docs/custom-widget.md', import.meta.url), 'utf8').includes(WIDGET_BRIEF));
  const file = read(WIDGET_EXAMPLE);
  assert.equal(file.data.status.get, '/api/status');
  assert.equal(file.alert[0].level, 'warning');
});
