import type { Connector, Socket } from '../../packages/schema/src/connector.ts';

/** "name" or "name:port". */
const address = (host: string, usual: number) => {
  const [name, port] = host.replace(/^\w+:\/\//, '').replace(/\/.*$/, '').split(':');
  return [name!, Number(port) || usual] as const;
};

/** One packet: its number and its content. */
async function receive(socket: Socket) {
  const head = Buffer.from(await socket.read(4));
  const body = Buffer.from(await socket.read(head.readUIntLE(0, 3)));
  if (body[0] === 0xff) throw new Error(body.subarray(9).toString());
  return { number: head[3]!, body };
}

function send(socket: Socket, number: number, body: Buffer) {
  const head = Buffer.alloc(4);
  head.writeUIntLE(body.length, 0, 3);
  head[3] = number;
  socket.write(Buffer.concat([head, body]));
}

const sha1 = async (data: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-1', data));
/** mysql_native_password, MariaDB's usual way. */
export async function scramble(password: string, seed: Uint8Array) {
  if (!password) return Buffer.alloc(0);
  const once = await sha1(new TextEncoder().encode(password));
  const mix = await sha1(new Uint8Array([...seed, ...(await sha1(once))]));
  return Buffer.from(once.map((byte, i) => byte ^ mix[i]!));
}

async function signIn(socket: Socket, user: string, password: string) {
  const hello = (await receive(socket)).body;
  let at = hello.indexOf(0, 1) + 5;
  // The seed comes in two pieces, each followed by what is of no interest here.
  const first = hello.subarray(at, at + 8);
  at += 8 + 1 + 2 + 1 + 2 + 2;
  const length = hello[at]!;
  at += 1 + 10;
  const seed = Buffer.concat([first, hello.subarray(at, at + Math.max(13, length - 8) - 1)]);
  // CLIENT_LONG_PASSWORD, PROTOCOL_41, SECURE_CONNECTION and PLUGIN_AUTH.
  const options = Buffer.alloc(32);
  options.writeUInt32LE(0x00088201, 0);
  options.writeUInt32LE(1 << 24, 4);
  options[8] = 45;
  const answer = await scramble(password, seed);
  send(socket, 1, Buffer.concat([options, Buffer.from(`${user}\0`), Buffer.from([answer.length]), answer, Buffer.from('mysql_native_password\0')]));
  let reply = await receive(socket);
  if (reply.body[0] === 0xfe) {
    // The server wants it again, with a new seed.
    const end = reply.body.indexOf(0, 1);
    if (reply.body.subarray(1, end).toString() !== 'mysql_native_password') throw new Error('login method not supported');
    send(socket, reply.number + 1, await scramble(password, reply.body.subarray(end + 1, end + 21)));
    reply = await receive(socket);
  }
  if (reply.body[0] !== 0) throw new Error('login refused');
}

/** The rows of a query in the text protocol. */
async function query(socket: Socket, sql: string): Promise<string[][]> {
  send(socket, 0, Buffer.concat([Buffer.from([3]), Buffer.from(sql)]));
  const columns = (await receive(socket)).body[0]!;
  const end = (body: Buffer) => body[0] === 0xfe && body.length < 9;
  while (!end((await receive(socket)).body));
  const rows: string[][] = [];
  for (;;) {
    const { body } = await receive(socket);
    if (end(body)) return rows;
    let at = 0;
    rows.push(Array.from({ length: columns }, () => {
      let length = body[at++]!;
      if (length === 0xfb) return '';
      if (length === 0xfc) { length = body.readUInt16LE(at); at += 2; }
      at += length;
      return body.subarray(at - length, at).toString();
    }));
  }
}

export const connector: Connector = {
  fields: [{ id: 'host' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ socket, fields, t }) {
    const line = await socket(...address(fields.host!, 3306));
    try {
      await signIn(line, fields.user!, fields.password!);
      const status = new Map((await query(line, "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Slow_queries')")) as [string, string][]);
      const sizes = await query(line, 'SELECT table_schema, SUM(data_length + index_length) FROM information_schema.tables GROUP BY table_schema ORDER BY 2 DESC');
      const own = sizes.filter(([name]) => !['information_schema', 'performance_schema', 'mysql', 'sys'].includes(name!));
      const total = own.reduce((sum, [, size]) => sum + Number(size), 0);
      return {
        active: false,
        views: [{
          id: 'databases', label: t('databases'),
          body: {
            type: 'list', number: `${(total / 1e6).toFixed(0)} MB`, sub: t('connections', { count: Number(status.get('Threads_connected') ?? 0) }),
            rows: [...own.map(([name, size]) => ({ title: name!, value: `${(Number(size) / 1e6).toFixed(1)} MB` })), { title: t('slow'), value: status.get('Slow_queries') ?? '0' }],
          },
        }],
      };
    } finally {
      line.close();
    }
  },
};
