import type { Connector, Context, Socket } from '../../packages/schema/src/connector.ts';

/** "name" or "name:port". */
const address = (host: string, usual: number) => {
  const [name, port] = host.replace(/^\w+:\/\//, '').replace(/\/.*$/, '').split(':');
  return [name!, Number(port) || usual] as const;
};

const text = new TextEncoder();
const int = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const packet = (kind: string, body: Buffer) => Buffer.concat([Buffer.from(kind), int(body.length + 4), body]);

async function receive(socket: Socket) {
  const head = Buffer.from(await socket.read(5));
  const body = Buffer.from(await socket.read(head.readInt32BE(1) - 4));
  const kind = String.fromCharCode(head[0]!);
  // The message field of an error starts with "M".
  if (kind === 'E') throw new Error(body.toString().split('\0').find((f) => f.startsWith('M'))?.slice(1) ?? 'error');
  return { kind, body };
}

const hmac = async (key: Uint8Array<ArrayBuffer>, data: string) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), text.encode(data)));

/** SCRAM-SHA-256, so the password itself never crosses the network (RFC 5802). */
export async function proof(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number, message: string) {
  const key = await crypto.subtle.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salted = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
  const client = await hmac(salted, 'Client Key');
  const signature = await hmac(new Uint8Array(await crypto.subtle.digest('SHA-256', client)), message);
  return Buffer.from(client.map((byte, i) => byte ^ signature[i]!)).toString('base64');
}

async function signIn(socket: Socket, user: string, password: string, database: string) {
  const start = Buffer.concat([int(196608), Buffer.from(`user\0${user}\0database\0${database}\0\0`)]);
  socket.write(Buffer.concat([int(start.length + 4), start]));
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64');
  const bare = `n=,r=${nonce}`;
  for (;;) {
    const { kind, body } = await receive(socket);
    if (kind === 'Z') return;
    if (kind !== 'R') continue;
    const step = body.readInt32BE(0);
    if (step === 10) {
      const first = Buffer.from(`n,,${bare}`);
      socket.write(packet('p', Buffer.concat([Buffer.from('SCRAM-SHA-256\0'), int(first.length), first])));
    } else if (step === 11) {
      const server = body.subarray(4).toString();
      const parts = new Map(server.split(',').map((p) => [p[0]!, p.slice(2)]));
      if (!parts.get('r')?.startsWith(nonce)) throw new Error('wrong nonce');
      const final = `c=biws,r=${parts.get('r')}`;
      const p = await proof(password, new Uint8Array(Buffer.from(parts.get('s')!, 'base64')), Number(parts.get('i')), `${bare},${server},${final}`);
      socket.write(packet('p', Buffer.from(`${final},p=${p}`)));
    } else if (step === 3) {
      socket.write(packet('p', Buffer.from(`${password}\0`)));
    } else if (step !== 0 && step !== 12) {
      // Old MD5 passwords are not spoken here.
      throw new Error('login method not supported');
    }
  }
}

/** The rows of a query, every value as text. */
async function query(socket: Socket, sql: string): Promise<string[][]> {
  socket.write(packet('Q', Buffer.from(`${sql}\0`)));
  const rows: string[][] = [];
  for (;;) {
    const { kind, body } = await receive(socket);
    if (kind === 'Z') return rows;
    if (kind !== 'D') continue;
    let at = 2;
    rows.push(Array.from({ length: body.readInt16BE(0) }, () => {
      const length = body.readInt32BE(at);
      at += 4;
      if (length < 0) return '';
      at += length;
      return body.subarray(at - length, at).toString();
    }));
  }
}

const short = (n: number, t: Context['t']) => (n >= 1e6 ? { number: (n / 1e6).toFixed(1), unit: t('millionRows') } : { number: n, unit: t('rows') });

interface Table { name: string; rows: number }

/** Tables can only be seen from inside their database, so each is signed in to, once every five minutes. The row counts are the server's own estimates. */
async function biggest({ socket, fields, memory, now }: Context, databases: string[]): Promise<Table[]> {
  const cached = memory.tables as { at: number; tables: Table[] } | undefined;
  if (cached && now - cached.at < 300_000) return cached.tables;
  const tables: Table[] = [];
  for (const name of databases.slice(0, 15)) {
    const line = await socket(...address(fields.host!, 5432)).catch(() => undefined);
    if (!line) continue;
    try {
      await signIn(line, fields.user!, fields.password!, name);
      for (const [table, rows] of await query(line, 'SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY 2 DESC LIMIT 200')) tables.push({ name: `${name}.${table}`, rows: Number(rows) });
    } catch { /* not allowed in there */ } finally {
      line.close();
    }
  }
  tables.sort((a, b) => b.rows - a.rows);
  memory.tables = { at: now, tables };
  return tables;
}

export const connector: Connector = {
  fields: [{ id: 'host' }, { id: 'user' }, { id: 'password', secret: true }, { id: 'database', optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { socket, fields, t } = context;
    const line = await socket(...address(fields.host!, 5432));
    try {
      await signIn(line, fields.user!, fields.password!, fields.database || 'postgres');
      const sizes = await query(line, 'SELECT datname, pg_database_size(datname) FROM pg_database WHERE NOT datistemplate AND has_database_privilege(datname, \'CONNECT\') ORDER BY 2 DESC');
      const [[connections = '0'] = []] = await query(line, 'SELECT count(*) FROM pg_stat_activity WHERE datname IS NOT NULL');
      const total = sizes.reduce((sum, [, size]) => sum + Number(size), 0);
      const tables = await biggest(context, sizes.map(([name]) => name!));
      return {
        active: false,
        views: [{
          id: 'tables', label: t('tables'),
          body: {
            type: 'list', ...short(tables.reduce((n, x) => n + x.rows, 0), t), sub: t('inDatabases', { count: sizes.length, size: `${(total / 1e6).toFixed(0)} MB` }),
            rows: tables.slice(0, 12).map((x) => ({ title: x.name, value: x.rows })),
          },
        }, {
          id: 'databases', label: t('databases'),
          body: {
            type: 'list', number: `${(total / 1e6).toFixed(0)} MB`, sub: t('connections', { count: Number(connections) }),
            rows: sizes.map(([name, size]) => ({ title: name!, value: `${(Number(size) / 1e6).toFixed(1)} MB` })),
          },
        }],
      };
    } finally {
      line.close();
    }
  },
};
