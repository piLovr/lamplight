import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DEFAULT_LOOK } from '@lamplight/schema';
import type { AgentReport, ContainerAction, Settings } from '@lamplight/schema';
import { Auth, MIN_PASSWORD, SESSION_DAYS } from './auth.ts';
import { loadCatalog } from './catalog.ts';
import { Connections, loadConnectors, secretKey } from './connections.ts';
import type { DemoContainers } from './demo-containers.ts';
import { Hub } from './hub.ts';
import { download, Library, MAX_PICTURE, SETS } from './library.ts';
import type { IconSet } from './library.ts';
import { liveSource } from './source.ts';
import type { Source } from './source.ts';
import type { Store } from './store.ts';

const COOKIE = 'lamplight_session';
const PUBLIC = new Set(['/api/session', '/api/setup', '/api/login']);

const password = {
  type: 'object', required: ['password'], additionalProperties: false,
  properties: { password: { type: 'string', minLength: 1, maxLength: 200 } },
};

const pick = (...values: (string | number)[]) => ({ enum: values });
const id = { type: 'string', maxLength: 64 };
const layout = {
  type: 'object', required: ['big', 'flow'], additionalProperties: false,
  properties: {
    big: {
      type: 'object', maxProperties: 200,
      additionalProperties: {
        type: 'object', required: ['x', 'y'], additionalProperties: false,
        properties: { x: { type: 'integer', minimum: 0, maximum: 5 }, y: { type: 'integer', minimum: 0, maximum: 1000 } },
      },
    },
    flow: { type: 'array', maxItems: 200, items: id },
  },
};
const look = {
  theme: pick('dark', 'light'), surface: pick('solid', 'glass'), wallpaper: pick('none', 'ridge', 'tide', 'shapes'),
  color: pick('active', 'service', 'full', 'none'), icons: pick('logo', 'plate', 'off'), text: pick('full', 'minimal'),
  attention: pick('cards', 'bar', 'badges'), grow: { type: 'boolean' }, gaps: pick('fill', 'keep'), corners: pick(8, 16, 26),
};
const text = (maxLength: number) => ({ type: ['string', 'null'], maxLength });
const overridesSchema = {
  type: 'object', maxProperties: 500,
  additionalProperties: {
    type: 'object', additionalProperties: false,
    properties: {
      name: text(80), group: text(80), icon: text(64),
      color: { anyOf: [{ type: 'null' }, { type: 'string', pattern: '^#[0-9a-f]{6}$' }] },
    },
  },
};
const connectionSchema = {
  type: 'object', required: ['service', 'name', 'fields'], additionalProperties: false,
  properties: {
    service: { type: 'string', maxLength: 64 }, name: { type: 'string', maxLength: 80 },
    fields: { type: 'object', maxProperties: 10, additionalProperties: { type: 'string', maxLength: 2000 } },
  },
};
const byte = { type: 'number', minimum: 0 };
const reportSchema = {
  type: 'object', required: ['cpus', 'memory', 'containers'],
  properties: {
    cpus: byte, memory: byte,
    containers: {
      type: 'array', maxItems: 1000,
      items: {
        type: 'object', additionalProperties: false,
        required: ['id', 'name', 'image', 'state', 'unhealthy', 'project', 'service', 'labels', 'ports', 'cpu', 'ram', 'disk', 'net'],
        properties: {
          id: { type: 'string', maxLength: 80 }, name: { type: 'string', maxLength: 200 }, image: { type: 'string', maxLength: 400 },
          state: { type: 'string', maxLength: 20 }, unhealthy: { type: 'boolean' },
          project: { type: 'string', maxLength: 200 }, service: { type: 'string', maxLength: 200 },
          labels: { type: 'object', maxProperties: 20, additionalProperties: { type: 'string', maxLength: 200 } },
          ports: { type: 'array', maxItems: 200, items: byte },
          cpu: byte, ram: byte, disk: byte, net: byte,
        },
      },
    },
  },
};

/** The secret a local agent reads from a volume it shares with Lamplight. */
export function agentToken(file: string): string {
  // Readable by the agent's user; the volume is mounted by these two only.
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o644 });
  return readFileSync(file, 'utf8').trim();
}

const settingsSchema = {
  type: 'object', required: ['look', 'layouts', 'sizes', 'hidden'], additionalProperties: false,
  properties: {
    look: { type: 'object', required: Object.keys(look), additionalProperties: false, properties: look },
    layouts: { type: 'object', additionalProperties: false, properties: { 2: layout, 4: layout, 6: layout } },
    sizes: { type: 'object', maxProperties: 200, additionalProperties: pick('s', 'w', 'l', 'x') },
    hidden: { type: 'array', maxItems: 200, items: id },
  },
};

export interface Options {
  store: Store;
  /** Demo content. Without it, the dashboard shows what the agent reports. */
  demo?: { source: Source; containers: DemoContainers };
  /** Folder with one folder per service. */
  services: string;
  /** Where the key for stored access data lives. Without it, a passing one. */
  keyFile?: string;
  /** Folders of the big icon libraries and of added pictures. */
  icons?: { brand?: string; mdi?: string; own?: string };
  /** Without it, no agent can connect. */
  token?: string;
  /** Folder with the built interface. */
  web?: string;
  /** Milliseconds between pushes over the WebSocket. */
  interval?: number;
  logger?: boolean;
}

export async function buildApp({ store, demo, services, keyFile, icons = {}, token, web, interval = 2000, logger = false }: Options) {
  const catalog = loadCatalog(services);
  const library = new Library(icons);
  const hub = new Hub(store, catalog, library);
  const source = demo?.source ?? liveSource(hub);
  const connections = new Connections(store, await loadConnectors(services, catalog), secretKey(keyFile));
  const started = Date.now();
  const feed = () => demo && hub.report(demo.containers.report((Date.now() - started) / 1000));
  const state = () => {
    feed();
    const tasks = hub.tasks();
    const now = Date.now();
    const base = source.state(now, tasks);
    // Invented and real content are never mixed.
    const own = demo ? { widgets: [], attention: [] } : connections.state(now);
    return { ...base, attention: [...base.attention, ...own.attention], widgets: [...base.widgets, ...own.widgets], tasks };
  };
  const app = Fastify({ logger: logger ? { level: 'warn' } : false, ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  const auth = new Auth(store);

  await app.register(fastifyCookie);
  await app.register(fastifyWebsocket, { options: { maxPayload: 1024 } });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");

    // Other apps on the same host count as the same site for cookies, so a
    // request that changes something must come from Lamplight's own page.
    const origin = req.headers.origin;
    if (origin && (req.method !== 'GET' || req.headers.upgrade) && URL.parse(origin)?.host !== req.headers.host) {
      return reply.code(403).send({ error: 'origin' });
    }
    const path = req.url.split('?')[0]!;
    if (path.startsWith('/api/agent/')) {
      const given = Buffer.from(req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      const wanted = Buffer.from(token ?? '');
      if (!token || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return reply.code(401).send({ error: 'token' });
    } else if (path.startsWith('/api/') && !PUBLIC.has(path) && !auth.valid(req.cookies[COOKIE])) {
      return reply.code(401).send({ error: 'login' });
    }
  });

  const signIn = (req: FastifyRequest, reply: FastifyReply) =>
    reply.setCookie(COOKIE, auth.open(), {
      path: '/', httpOnly: true, sameSite: 'strict', secure: req.protocol === 'https', maxAge: SESSION_DAYS * 86_400,
    });

  app.get('/api/session', async (req) => ({ needsSetup: auth.needsSetup, loggedIn: auth.valid(req.cookies[COOKIE]) }));

  app.post<{ Body: { password: string } }>('/api/setup', { schema: { body: password } }, async (req, reply) => {
    if (req.body.password.length < MIN_PASSWORD) return reply.code(400).send({ error: 'short' });
    if (!(await auth.setup(req.body.password))) return reply.code(409).send({ error: 'done' });
    signIn(req, reply);
    return { ok: true };
  });

  app.post<{ Body: { password: string } }>('/api/login', { schema: { body: password } }, async (req, reply) => {
    if (auth.limited(req.ip)) return reply.code(429).send({ error: 'slow' });
    if (!(await auth.check(req.body.password))) return reply.code(401).send({ error: 'wrong' });
    signIn(req, reply);
    return { ok: true };
  });

  app.post('/api/logout', async (req, reply) => {
    auth.end(req.cookies[COOKIE]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/settings', async (): Promise<Settings> =>
    store.get<Settings>('settings') ?? { look: DEFAULT_LOOK, layouts: {}, sizes: {}, hidden: [] });

  app.put<{ Body: Settings }>('/api/settings', { schema: { body: settingsSchema } }, async (req) => {
    store.set('settings', req.body);
    return { ok: true };
  });

  app.get('/api/state', async () => state());

  app.post<{ Body: AgentReport }>('/api/agent/report', { schema: { body: reportSchema } }, async (req) => {
    hub.report(req.body);
    return { ok: true };
  });

  app.get<{ Querystring: { watched?: string } }>('/api/agent/poll', async (req) => hub.poll(req.query.watched === '1', 50_000));
  app.addHook('preClose', async () => hub.close());

  app.put<{ Body: Parameters<Hub['change']>[0] }>('/api/containers/overrides', { schema: { body: overridesSchema } }, async (req) => {
    hub.change(req.body);
    for (const push of listeners) push();
    return { ok: true };
  });

  app.post<{ Params: { id: string; action: ContainerAction } }>(
    '/api/containers/:id/:action',
    { schema: { params: { type: 'object', properties: { id: { type: 'string' }, action: pick('start', 'stop', 'restart') } } } },
    async (req, reply) => {
      feed();
      if (demo) demo.containers.run(req.params.id, req.params.action);
      else if (!hub.command(req.params.id, req.params.action)) return reply.code(404).send({ error: 'unknown' });
      for (const push of listeners) push();
      return { ok: true };
    },
  );

  app.get<{ Params: { id: string } }>('/logos/:id', async (req, reply) => {
    // Only names from the catalog become part of a path.
    const service = catalog.find((s) => s.id === req.params.id);
    if (!service?.logo) return reply.code(404).send({ error: 'unknown' });
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.header('cache-control', 'max-age=86400');
    reply.type(service.logo.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
    return reply.send(createReadStream(join(services, service.id, service.logo)));
  });

  app.get<{ Querystring: { q?: string; set: IconSet } }>(
    '/api/icons',
    { schema: { querystring: { type: 'object', required: ['set'], properties: { q: { type: 'string', maxLength: 60 }, set: pick(...SETS) } } } },
    async (req) => library.search(req.query.q ?? '', req.query.set),
  );

  app.post<{ Body: { name?: string; data?: string; url?: string } }>(
    '/api/icons/own',
    {
      schema: {
        body: {
          type: 'object', additionalProperties: false,
          properties: { name: { type: 'string', maxLength: 200 }, data: { type: 'string', maxLength: Math.ceil(MAX_PICTURE / 3) * 4 }, url: { type: 'string', maxLength: 2000 } },
        },
      },
    },
    async (req, reply) => {
      const { name, data, url } = req.body;
      const bytes = data ? Buffer.from(data, 'base64') : url ? await download(url) : undefined;
      const id = bytes && library.add(bytes, name || url?.split('/').at(-1) || '');
      return id ? { id, logo: library.url(id) } : reply.code(400).send({ error: 'picture' });
    },
  );

  app.get<{ Params: { set: string; name: string } }>('/icons/:set/:name', async (req, reply) => {
    // Added pictures are the owner's own; the rest is public software.
    if (req.params.set === 'own' && !auth.valid(req.cookies[COOKIE])) return reply.code(401).send({ error: 'login' });
    const file = library.file(req.params.set, req.params.name);
    if (!file) return reply.code(404).send({ error: 'unknown' });
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.header('cache-control', 'private, max-age=86400');
    reply.type(file.type);
    return reply.send(createReadStream(file.path));
  });

  const listeners = new Set<() => void>();

  app.post<{ Params: { target: string; action: string } }>('/api/actions/:target/:action', async (req, reply) => {
    const own = await connections.run(req.params.target, req.params.action);
    if (own === 'failed') return reply.code(502).send({ error: 'service' });
    if (own === 'unknown' && !source.run(req.params.target, req.params.action)) return reply.code(404).send({ error: 'unknown' });
    for (const push of listeners) push();
    return { ok: true };
  });

  app.get('/api/services', async () => connections.list());

  app.post<{ Body: { service: string; name: string; fields: Record<string, string> } }>(
    '/api/connections', { schema: { body: connectionSchema } }, async (req, reply) => {
      if (demo) return reply.code(409).send({ error: 'demo' });
      const added = await connections.add(req.body.service, req.body.name, req.body.fields);
      if (!added) return reply.code(400).send({ error: 'fields' });
      for (const push of listeners) push();
      return added;
    },
  );

  app.delete<{ Params: { id: string } }>('/api/connections/:id', async (req) => {
    connections.remove(req.params.id);
    for (const push of listeners) push();
    return { ok: true };
  });

  app.get('/api/live', { websocket: true }, (socket, req) => {
    const push = () => {
      // A logout elsewhere ends the stream too.
      if (!auth.valid(req.cookies[COOKIE])) return socket.close(4001, 'login');
      socket.send(JSON.stringify(state()));
    };
    listeners.add(push);
    const unwatch = hub.watch();
    const timer = setInterval(push, interval);
    socket.on('close', () => {
      clearInterval(timer);
      listeners.delete(push);
      unwatch();
    });
    push();
  });

  if (web && existsSync(web)) await app.register(fastifyStatic, { root: web });

  return app;
}
