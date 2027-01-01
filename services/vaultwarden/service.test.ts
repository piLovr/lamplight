import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context } from '../../apps/server/src/connections.ts';
import { poll } from '../../apps/server/test/harness.ts';

test('vaultwarden: items, users and who was active', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', token: 'k' });
  const [vault, logins] = data.views.map((v) => v.body);
  assert.ok(vault!.type === 'list' && vault.number === 312 && vault.rows[0]!.value === 2);
  assert.ok(logins!.type === 'list' && logins.number === 1);
  assert.deepEqual(logins.rows[0]!.value, { at: Date.parse('2026-12-30T11:47:00Z'), clock: true });
});

test('vaultwarden: a wrong token is not tried again at once', async () => {
  const { connector } = await poll(import.meta.url, { url: 'http://service', token: 'k' });
  let asked = 0;
  const memory = {};
  const refuse = async () => { asked++; return new Response('', { status: 401 }); };
  const ask = (now: number) => connector.poll(context('test', { url: 'http://service', token: 'x' }, memory, refuse, now));
  await assert.rejects(ask(0), /answered 401/);
  await assert.rejects(ask(60_000), /answered 401/);
  assert.equal(asked, 1);
  await assert.rejects(ask(600_000));
  assert.equal(asked, 2);
});
