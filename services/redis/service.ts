import type { Connector, Socket } from '../../packages/schema/src/connector.ts';

/** "name" or "name:port". */
const address = (host: string, usual: number) => {
  const [name, port] = host.replace(/^\w+:\/\//, '').replace(/\/.*$/, '').split(':');
  return [name!, Number(port) || usual] as const;
};

/** One command and its answer; only the kinds INFO and AUTH send back. */
async function ask(socket: Socket, ...words: string[]): Promise<string> {
  socket.write(`*${words.length}\r\n${words.map((w) => `$${Buffer.byteLength(w)}\r\n${w}\r\n`).join('')}`);
  const first = await socket.line();
  if (first.startsWith('-')) throw new Error(first);
  if (!first.startsWith('$')) return first.slice(1);
  return Buffer.from(await socket.read(Number(first.slice(1)) + 2)).toString().slice(0, -2);
}

export const connector: Connector = {
  fields: [{ id: 'host' }, { id: 'user', optional: true }, { id: 'password', secret: true, optional: true }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ socket, fields, t }) {
    const line = await socket(...address(fields.host!, 6379));
    try {
      if (fields.password) await ask(line, 'AUTH', ...(fields.user ? [fields.user] : []), fields.password);
      const info = new Map((await ask(line, 'INFO')).split('\r\n').filter((l) => l.includes(':')).map((l) => l.split(':', 2) as [string, string]));
      const keys = [...info].filter(([name]) => /^db\d+$/.test(name)).reduce((sum, [, v]) => sum + Number(/keys=(\d+)/.exec(v)?.[1] ?? 0), 0);
      return {
        active: false,
        views: [{
          id: 'now', label: t('now'),
          body: {
            type: 'list', number: info.get('used_memory_human') ?? '–', sub: t('memory'),
            rows: [
              { title: t('keys'), value: String(keys) },
              { title: t('clients'), value: info.get('connected_clients') ?? '–' },
              { title: t('uptime'), value: t('days', { count: Number(info.get('uptime_in_days') ?? 0) }) },
            ],
          },
        }],
      };
    } finally {
      line.close();
    }
  },
};
