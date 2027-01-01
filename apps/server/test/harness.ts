// Runs a service against the answers stored next to it, without any network.
import { readFileSync } from 'node:fs';
import { context } from '../src/connections.ts';
import type { Fetch } from '../src/connections.ts';
import type { Connector } from '../../../packages/schema/src/connector.ts';

export async function poll(testUrl: string, fields: Record<string, string>) {
  const answers = JSON.parse(readFileSync(new URL('answers.json', testUrl), 'utf8')) as Record<string, unknown>;
  const { connector } = (await import(new URL('service.ts', testUrl).href)) as { connector: Connector };
  const asked: { method: string; path: string; port: string; headers: Record<string, string>; body?: any }[] = [];
  const request: Fetch = async (url, init) => {
    const { pathname, search, port } = new URL(url);
    asked.push({ method: init.method, path: pathname + search, port, headers: init.headers, body: init.body?.startsWith('{') ? JSON.parse(init.body) : init.body });
    if (!(pathname in answers)) return new Response('', { status: 404 });
    const answer = answers[pathname];
    return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer));
  };
  const ctx = context('test', fields, {}, request, Date.parse('2026-12-30T12:00:00Z'));
  return { context: ctx, connector, data: await connector.poll(ctx), act: (action: string) => connector.act!(ctx, action), asked };
}
