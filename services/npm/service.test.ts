import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('nginx proxy manager: certificates about to end are reported', async () => {
  const { data, asked, act } = await poll(import.meta.url, { url: 'http://service', email: 'a@example.net', password: 'pw' });
  assert.equal(data.alerts![0]!.level, 'warning');
  assert.equal(data.views.length, 2);
  assert.deepEqual(data.sites, [{ name: 'media.example.net', host: 'app', port: 80, secure: true }]);
  await act(data.alerts![0]!.actions![0]!.id);
  assert.equal(asked.at(-1)!.path, '/api/nginx/certificates/1/renew');
  assert.equal(asked.at(-1)!.headers.Authorization, 'Bearer abc');
});

test('nginx proxy manager: names are read and made, and no key leaves it', async () => {
  const { context, connector, asked } = await poll(import.meta.url, { url: 'http://service', email: 'a@example.net', password: 'pw' });
  const read = await connector.proxy!.read(context);
  assert.deepEqual(read.routes, [{ id: '1', names: ['media.example.net'], scheme: 'http', host: 'app', port: 80, secure: true, on: true }]);
  assert.ok(!JSON.stringify(read).includes('PRIVATE'));
  const route = { name: 'a.example.net', scheme: 'http' as const, host: '192.0.2.10', port: 8096, certificate: '', access: '', websockets: true, cache: false, exploits: false, force: true, http2: true, hsts: true, hstsSub: true, trust: true, extra: '' };
  await connector.proxy!.add(context, route);
  const { body } = asked.at(-1)!;
  assert.deepEqual([body.domain_names, body.forward_port, body.allow_websocket_upgrade], [['a.example.net'], 8096, true]);
  assert.deepEqual([body.certificate_id, body.ssl_forced, body.http2_support, body.hsts_enabled, 'trust_forwarded_proto' in body], [0, false, false, false, false], 'nothing of https without a certificate');
  await connector.proxy!.add(context, { ...route, certificate: '1' });
  assert.deepEqual([asked.at(-1)!.body.certificate_id, asked.at(-1)!.body.ssl_forced], [1, true]);
  await connector.proxy!.remove(context, '1');
  assert.deepEqual([asked.at(-1)!.method, asked.at(-1)!.path], ['DELETE', '/api/nginx/proxy-hosts/1']);
});
