import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';
import { read } from './yaml.ts';

const FILE = `name: My service       # shown in messages
data:
  status: { get: /api/status }
views:
  Now:
    number: status.users.online
    label: users online
    list: status.recent
    value: state
    progress: done
  Errors:
    number: status.errors.today
actions:
  - name: Clear cache
    post: /api/cache/clear
    confirm: true
active_when: status.users.online > 0
alert:
  - when: status.errors.today > 10
    level: warning
  - when: status.errors.today > 100
    level: error`;

test('own widget: numbers, rows, an action and a warning from one file', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', file: FILE, token: 'key' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.deepEqual([body.number, body.sub, body.action?.confirm], ['3', 'users online', true]);
  assert.deepEqual(body.rows, [{ title: 'Import', value: 'running', progress: 0.4 }, { title: 'Backup', value: 'waiting' }]);
  assert.deepEqual([data.active, data.views[1]!.label, data.alerts!.map((a) => a.level)], [true, 'Errors', ['warning']]);
  await act('a0');
  assert.equal(asked.at(-1)!.path, '/api/cache/clear');
  await assert.rejects(act('a1'));
});

test('own widget: the key goes to the service alone', async () => {
  for (const at of ['https://elsewhere.example.net/x', '//elsewhere.example.net/x']) {
    await assert.rejects(poll(import.meta.url, { url: 'http://service', file: `data:\n  a: ${at}\nviews:\n  Now: { number: a }`, token: 'key' }), /path starts/);
  }
});

test('widget files: nesting, lists, and a clear word about a bad line', () => {
  assert.deepEqual(read('a:\n  b: 1\n  c: "x: y"\nd:\n- e: true\n  f: 2\n- g\n'), { a: { b: 1, c: 'x: y' }, d: [{ e: true, f: 2 }, 'g'] });
  assert.throws(() => read('a: 1\nnonsense'), /not understood: nonsense/);
});
