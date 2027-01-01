import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { demoHome as pretendHome } from './demo-home.ts';
import type { Answering, HomeState, Tasks } from '@lamplight/schema';
import { join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DEFAULT_LOOK } from '@lamplight/schema';
import type { AgentReport, ContainerAction, Monitor, Settings, StorageReport } from '@lamplight/schema';
import { Apps } from './apps.ts';
import { demoProxy } from './demo-proxy.ts';
import type { NewRoute } from '../../../packages/schema/src/connector.ts';
import { Auth, MIN_PASSWORD, SESSION_DAYS } from './auth.ts';
import { loadCatalog } from './catalog.ts';
import { deviceWidgets, updatesWidget } from './devices.ts';
import { hostWidget, uptimeWidget } from './host.ts';
import { Connections, loadConnectors, secretKey } from './connections.ts';
import type { DemoContainers } from './demo-containers.ts';
import { demoStorage, demoUptime } from './demo-history.ts';
import { Hub } from './hub.ts';
import { CODE_MINUTES, Machines } from './machines.ts';
import { StorageHistory } from './storage.ts';
import { checkAddress, EVERY, RANGES, UptimeChecks } from './uptime.ts';
import type { Range } from './uptime.ts';
import { download, Library, MAX_PICTURE, SETS } from './library.ts';
import type { IconSet } from './library.ts';
import { liveSource } from './source.ts';
import type { Source } from './source.ts';
import type { Store } from './store.ts';

const COOKIE = 'lamplight_session';
const PUBLIC = new Set(['/api/session', '/api/setup', '/api/login']);
/** Which paired machine sent a request; unset for the agent beside the server. */
const sender = new WeakMap<FastifyRequest, string>();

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
  theme: pick('dark', 'light'), surface: pick('solid', 'glass'), wallpaper: pick('none', 'ridge', 'tide', 'shapes', 'own'),
  color: pick('active', 'service', 'full', 'none'), icons: pick('logo', 'plate', 'off'), text: pick('full', 'minimal'),
  attention: pick('cards', 'bar', 'badges'), badges: { type: 'boolean' }, grow: { type: 'boolean' }, gaps: pick('fill', 'keep'), activeFirst: { type: 'boolean' }, corners: pick(8, 16, 26),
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
const word = (maxLength: number) => ({ type: 'string', maxLength });
const rows = (maxItems: number, properties: Record<string, object>) => ({
  type: 'array', maxItems,
  items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties },
});
const storageSchema = {
  type: 'object', additionalProperties: false, required: ['volumes', 'raid', 'activity', 'wakes', 'minutes'],
  properties: {
    volumes: rows(64, { name: word(100), type: word(20), total: byte, used: byte, disks: rows(64, { name: word(40), rotational: { type: 'boolean' } }) }),
    raid: rows(64, { name: word(40), level: word(20), members: { type: 'array', maxItems: 64, items: word(40) }, total: byte, active: byte }),
    minutes: { type: 'array', maxItems: 2000, items: byte },
    activity: rows(2000, { disk: word(40), minute: byte, who: word(200), bytes: byte, requests: byte }),
    wakes: rows(2000, { disk: word(40), at: byte, idle: byte, who: word(200), causes: rows(20, { kind: word(20), who: word(200), path: word(4096) }) }),
  },
};
const pairSchema = {
  type: 'object', additionalProperties: false, required: ['code', 'name', 'kind'],
  properties: { code: word(20), name: word(80), kind: { enum: ['server', 'pc'] } },
};
const monitorSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'kind', 'target', 'group'],
  properties: { name: word(80), kind: { enum: ['http', 'tcp', 'container'] }, target: word(2000), group: { enum: ['services', 'sites'] } },
};
const reportSchema = {
  type: 'object', required: ['cpus', 'memory', 'containers'],
  properties: {
    cpus: byte, memory: byte, checked: byte,
    system: {
      type: 'object', additionalProperties: false, required: ['cpus', 'cpu', 'memory', 'used', 'net', 'uptime', 'disks'],
      properties: {
        cpus: byte, cpu: byte, memory: byte, used: byte, net: byte, uptime: byte, temperature: byte, gpu: byte, os: word(200),
        ssds: { type: 'object', maxProperties: 32, additionalProperties: byte },
        disks: rows(32, { path: word(200), total: byte, used: byte }),
      },
    },
    processes: {
      type: 'array', maxItems: 100,
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'count', 'cpu', 'ram'],
        properties: { name: word(200), count: byte, cpu: byte, ram: byte, disk: byte },
      },
    },
    limits: rows(16, { tool: word(40), window: byte, percent: byte, resets: byte, at: byte }),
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
          via: word(80), update: { type: 'boolean' },
          tcp: rows(200, { private: byte, public: byte }),
          cpu: byte, ram: byte, disk: byte, net: byte,
        },
      },
    },
  },
};

/** Leaves out what this version does not know, so that an agent updated before the server still gets through. */
function known(schema: any, value: unknown): unknown {
  if (Array.isArray(value)) return schema.items ? value.map((v) => known(schema.items, v)) : value;
  if (!schema.properties || typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (Object.hasOwn(schema.properties, k) ? [[k, known(schema.properties[k], v)]] : [])));
}
const lenient = (schema: object) => ({ preValidation: async (req: { body?: unknown }) => { req.body = known(schema, req.body); } });

/** The secret a local agent reads from a volume it shares with Lamplight. */
export function agentToken(file: string): string {
  // Readable by the agent's user; the volume is mounted by these two only.
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o644 });
  return readFileSync(file, 'utf8').trim();
}

const yes = { type: 'boolean' };
/** A host name or an address, never more. */
const hostName = { type: 'string', maxLength: 253, pattern: '^[\\w.:-]*$' };
const routing = {
  certificate: id, access: id, websockets: yes, cache: yes, exploits: yes, force: yes, http2: yes, hsts: yes, hstsSub: yes, trust: yes, extra: { type: 'string', maxLength: 10_000 },
};
const proxySchema = {
  type: 'object', additionalProperties: false, required: ['domain', 'pattern'],
  properties: {
    ...routing, domain: hostName, pattern: { type: 'string', maxLength: 200, pattern: '^[\\w.{}-]*$' }, scheme: pick('auto', 'http', 'https'), links: yes,
    hosts: { type: 'object', maxProperties: 100, additionalProperties: hostName },
  },
};
const routeSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'scheme', 'host', 'port', ...Object.keys(routing)],
  properties: {
    ...routing, name: { type: 'string', maxLength: 253, pattern: '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9-]{2,63}$' },
    scheme: pick('http', 'https'), host: { ...hostName, minLength: 1 }, port: { type: 'integer', minimum: 1, maximum: 65_535 },
  },
};

const settingsSchema = {
  type: 'object', required: ['look', 'layouts', 'sizes', 'hidden'], additionalProperties: false,
  properties: {
    look: { type: 'object', required: Object.keys(look), additionalProperties: false, properties: look },
    layouts: { type: 'object', additionalProperties: false, properties: { 2: layout, 4: layout, 6: layout } },
    sizes: { type: 'object', maxProperties: 200, additionalProperties: pick('s', 'w', 'l', 'x') },
    hidden: { type: 'array', maxItems: 200, items: id },
    added: { type: 'array', maxItems: 200, items: id },
    welcomed: { type: 'boolean' },
    language: pick('en', 'de'),
    widgets: {
      type: 'object', maxProperties: 200,
      additionalProperties: {
        type: 'object', additionalProperties: false,
        properties: {
          tabs: { type: 'array', maxItems: 12, items: id }, filter: { type: 'string', maxLength: 100 },
          name: word(80), color: { type: 'string', pattern: '^#[0-9a-f]{6}$' }, without: { type: 'array', maxItems: 1000, items: word(200) },
          // A name alone, so that it cannot lead anywhere but to a page.
          site: { type: 'string', maxLength: 253, pattern: '^[\\w.-]*$' },
          // Only a logo Lamplight serves itself.
          icon: { type: 'string', maxLength: 300, pattern: '^(letter|/logos/[\\w-]+|/icons/(brand|mdi|own)/[^/]+)$' },
        },
      },
    },
    proxy: proxySchema,
    apps: { type: 'object', maxProperties: 2000, additionalProperties: { type: 'boolean' } },
    later: { type: 'object', maxProperties: 200, additionalProperties: byte },
    copies: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['id', 'of'], properties: { id, of: id } } },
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
  // Containers that go online through the one a service is connected to, such as a VPN's.
  connections.behind = (url) => {
    const port = Number(URL.parse(url ?? '')?.port);
    const all = hub.tasks()?.containers ?? [];
    const gate = all.find((c) => c.ports.includes(port) || c.tcp?.some((p) => p.private === port) && c.name === URL.parse(url ?? '')?.hostname);
    return gate ? all.filter((c) => c.via === gate.id || c.via === gate.name).map((c) => c.title) : [];
  };
  const started = Date.now();
  const feed = () => demo && hub.report(demo.containers.report((Date.now() - started) / 1000));
  const storage = new StorageHistory(store);
  const machines = new Machines(store, catalog, library);
  const uptime = demo ? demoUptime() : new UptimeChecks(store, async (m) => {
    if (m.kind !== 'container') return checkAddress(m);
    // The key says which machine a container is on.
    const c = [hub.tasks(), ...machines.list().map((x) => x.tasks)].flatMap((t) => t?.containers ?? []).find((x) => x.key === m.target);
    // Without an agent nothing is known, which is not the same as down.
    if (!c) return undefined;
    return c.state === 'running' && !c.unhealthy ? { up: true } : { up: false, reason: c.unhealthy ? 'health check' : c.state };
  });
  const pretend = demo ? demoStorage() : undefined;
  const demoHome = pretendHome();
  const demoRoutes = demoProxy();
  const apps = new Apps(store, demo ? async (_, port) => ({ scheme: 'http', page: port !== 5432 }) : undefined);
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    await uptime.round().catch((error) => app.log.error(error));
    checking = false;
  };
  // A day of drive activity and a month of checks are not worth reading every two seconds.
  const kept = <T>(read: () => T) => {
    let at = 0;
    let value: T;
    return () => {
      if (Date.now() - at > 30_000) [at, value] = [Date.now(), read()];
      return value;
    };
  };
  const history = kept(() => storage.read(86_400));
  const summary = kept(() => uptime.read('30d'));
  // The demo has no machines, but its host offers the same widgets.
  const hostDevice = (tasks: Tasks | undefined) => {
    if (!tasks) return [];
    const all = [...tasks.containers, ...(tasks.programs ?? [])];
    return deviceWidgets({
      id: 'host', name: store.get<string>('host.name') || { t: 'tasks.thisHost' }, tasks,
      load: {
        cpu: tasks.system?.cpu ?? Math.min(100, all.reduce((n, c) => n + c.cpu, 0)), ram: tasks.system?.used ?? all.reduce((n, c) => n + c.ram, 0),
        memory: tasks.memory, net: tasks.system?.net ?? tasks.containers.reduce((n, c) => n + c.net, 0),
      },
      system: tasks.system,
      disks: demo ? undefined : storage.volumes(),
    });
  };
  const state = () => {
    feed();
    const tasks = hub.tasks();
    const now = Date.now();
    // Registries are only asked for a person who wants to know.
    if (!demo && store.get<Settings>('settings')?.added?.includes('updates') && hub.outdated(now)) hub.look(now);
    const base = source.state(now, tasks);
    // Invented and real content are never mixed.
    const own: ReturnType<typeof connections.state> = demo ? { widgets: [], attention: [] } : connections.state(now);
    const others = demo ? { widgets: [], attention: [], list: [] } : { widgets: machines.widgets(now), attention: machines.attention(now), list: machines.list(now) };
    const watched = demo ? [] : [...storage.attention(), ...uptime.attention()];
    const about = demo ? [] : [
      ...(tasks ? [hostWidget(store.get<string>('host.name') || undefined, tasks, storage.volumes(), history())] : []),
      ...[uptimeWidget(summary())].filter((w) => w !== undefined),
      ...hostDevice(tasks),
      ...(tasks ? [updatesWidget(tasks, !!connections.installer())] : []),
      ...others.list.flatMap((m) => deviceWidgets({
        id: `machine.${m.id}`, name: m.name, containers: true, tasks: m.tasks, system: m.system,
        load: m.system && { cpu: m.system.cpu, ram: m.system.used, memory: m.system.memory, net: m.system.net },
        disks: m.system?.disks.map((d) => ({ name: d.path, used: d.used, total: d.total })),
      })),
    ];
    return {
      ...base, tasks, machines: others.list, containerPage: own.containerPage, sites: demo ? demoRoutes.sites() : own.sites, hostName: store.get<string>('host.name') || undefined,
      attention: [...base.attention, ...others.attention, ...watched, ...own.attention],
      widgets: [...about, ...(demo ? hostDevice(tasks) : []), ...base.widgets, ...others.widgets, ...own.widgets],
    };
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
    if (path === '/api/agent/pair') return;
    if (path.startsWith('/api/agent/')) {
      const given = Buffer.from(req.headers.authorization?.replace(/^Bearer /, '') ?? '');
      const wanted = Buffer.from(token ?? '');
      if (token && given.length === wanted.length && timingSafeEqual(given, wanted)) return;
      const machine = machines.find(given.toString());
      if (!machine) return reply.code(401).send({ error: 'token' });
      // The drives are those of the host beside the server.
      if (path === '/api/agent/storage') return reply.code(403).send({ error: 'local' });
      sender.set(req, machine);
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

  app.get('/api/settings', async (): Promise<Settings> => {
    const saved = store.get<Settings>('settings');
    // A look saved before a choice existed gets that choice's default, or it could not be saved again.
    return saved ? { ...saved, look: { ...DEFAULT_LOOK, ...saved.look } } : { look: DEFAULT_LOOK, layouts: {}, sizes: {}, hidden: [] };
  });

  app.put<{ Body: Settings }>('/api/settings', { schema: { body: settingsSchema } }, async (req) => {
    store.set('settings', req.body);
    return { ok: true };
  });

  // The browser shrinks the picture and sends it as a JPEG, so only that is taken.
  app.put<{ Body: { data: string } }>(
    '/api/wallpaper', { schema: { body: { type: 'object', additionalProperties: false, required: ['data'], properties: { data: { type: 'string', maxLength: 6_000_000 } } } }, bodyLimit: 7 * 1024 * 1024 },
    async (req, reply) => {
      const bytes = Buffer.from(req.body.data, 'base64');
      if (bytes.readUIntBE(0, Math.min(3, bytes.length) || 1) !== 0xffd8ff) return reply.code(400).send({ error: 'picture' });
      store.set('wallpaper', req.body.data);
      return { ok: true };
    },
  );

  app.get('/api/wallpaper', async (req, reply) => {
    const data = store.get<string>('wallpaper');
    if (!data) return reply.code(404).send({ error: 'unknown' });
    reply.header('cache-control', 'no-cache');
    return reply.type('image/jpeg').send(Buffer.from(data, 'base64'));
  });

  app.get('/api/state', async () => state());

  app.post<{ Body: AgentReport }>('/api/agent/report', { schema: { body: reportSchema }, ...lenient(reportSchema) }, async (req) => {
    const machine = sender.get(req);
    if (machine) machines.report(machine, req.body, Date.now(), req.ip);
    else hub.report(req.body);
    return { ok: true };
  });

  app.get<{ Querystring: { watched?: string } }>('/api/agent/poll', async (req) => (sender.has(req) ? machines.hub(sender.get(req)!) : hub).poll(req.query.watched === '1', 50_000));
  app.addHook('preClose', async () => {
    hub.close();
    machines.close();
  });

  app.post<{ Body: { code: string; name: string; kind: 'server' | 'pc' } }>('/api/agent/pair', { schema: { body: pairSchema } }, async (req, reply) => {
    const issued = machines.pair(req.body.code, req.body.name, req.body.kind);
    if (!issued) return reply.code(403).send({ error: 'code' });
    for (const push of listeners) push();
    return { token: issued };
  });

  app.post('/api/machines/code', async (req, reply) => {
    if (demo) return reply.code(409).send({ error: 'demo' });
    return { code: machines.code(), minutes: CODE_MINUTES };
  });

  app.delete<{ Params: { id: string } }>('/api/machines/:id', async (req) => {
    machines.remove(req.params.id);
    for (const push of listeners) push();
    return { ok: true };
  });

  // "host" is the machine Lamplight runs on; an empty name brings the usual one back.
  app.put<{ Params: { id: string }; Body: { name: string } }>(
    '/api/machines/:id', { schema: { body: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: word(80) } } } },
    async (req, reply) => {
      const name = req.body.name.trim();
      if (req.params.id === 'host') store.set('host.name', name);
      else if (!name || !machines.rename(req.params.id, name)) return reply.code(404).send({ error: 'unknown' });
      for (const push of listeners) push();
      return { ok: true };
    },
  );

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
      else if (!hub.command(req.params.id, req.params.action) && !machines.command(req.params.id, req.params.action)) return reply.code(404).send({ error: 'unknown' });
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
    const { target, action } = req.params;
    const installer = target === 'updates' && action === 'install' ? connections.installer() : undefined;
    const own = target === 'updates' && action === 'look' && hub.look() ? 'ok' : await connections.run(installer?.id ?? target, installer?.action ?? action);
    if (own === 'failed') return reply.code(502).send({ error: 'service' });
    // "restart:<id>" from a widget about a further machine's containers.
    const [verb, container] = action.split(':');
    const elsewhere = () => (verb === 'start' || verb === 'stop' || verb === 'restart') && !!container && machines.command(container, verb);
    if (own === 'unknown' && !source.run(target, action) && !elsewhere()) return reply.code(404).send({ error: 'unknown' });
    for (const push of listeners) push();
    return { ok: true };
  });

  app.post<{ Body: StorageReport }>('/api/agent/storage', { schema: { body: storageSchema }, ...lenient(storageSchema), bodyLimit: 4 * 1024 * 1024 }, async (req) => {
    storage.report(req.body);
    return { ok: true };
  });

  app.get<{ Querystring: { range: '24h' | '7d' } }>(
    '/api/storage', { schema: { querystring: { type: 'object', required: ['range'], properties: { range: pick('24h', '7d') } } } },
    async (req) => {
      feed();
      const seconds = req.query.range === '7d' ? 7 * 86_400 : 86_400;
      const moving = (hub.tasks()?.containers ?? []).filter((c) => c.disk > 50_000).sort((a, b) => b.disk - a.disk);
      // Who is known by the name Docker uses; show the name a person knows.
      const titles = new Map((hub.tasks()?.containers ?? []).map((c) => [c.name, c.title]));
      const called = (who: string) => titles.get(who) ?? who;
      const data = pretend ? pretend(seconds) : storage.read(seconds);
      return {
        ...data,
        wakers: data.wakers.map((w) => ({ ...w, who: called(w.who) })),
        disks: data.disks.map((d) => ({
          ...d,
          busy: d.busy.map((b) => ({ ...b, who: called(b.who) })),
          wakes: d.wakes.map((w) => ({ ...w, who: called(w.who) })),
        })),
        now: moving.slice(0, 6).map((c) => ({ name: c.title, rate: c.disk })),
      };
    },
  );

  app.get<{ Querystring: { range: Range } }>(
    '/api/uptime', { schema: { querystring: { type: 'object', required: ['range'], properties: { range: pick(...Object.keys(RANGES)) } } } },
    async (req) => uptime.read(req.query.range),
  );

  app.post<{ Body: Omit<Monitor, 'id'> }>('/api/monitors', { schema: { body: monitorSchema } }, async (req, reply) => {
    if (demo) return reply.code(409).send({ error: 'demo' });
    const added = uptime.add(req.body);
    if (!added) return reply.code(400).send({ error: 'target' });
    void check();
    return added;
  });

  app.delete<{ Params: { id: string } }>('/api/monitors/:id', async (req) => {
    uptime.remove(req.params.id);
    return { ok: true };
  });

  // A first round at once, then every half minute.
  if (!demo) {
    const timer = setInterval(() => { void check(); connections.background(); }, EVERY * 1000);
    timer.unref();
    app.addHook('onClose', async () => clearInterval(timer));
    app.addHook('onReady', async () => void check());
  }

  const hiddenItems = () => store.get<string[]>('home.hidden') ?? [];

  app.get('/api/home', async (): Promise<HomeState> => ({ ...(demo ? demoHome.read() : await connections.home()), hidden: hiddenItems() }));

  app.put<{ Body: { hidden: string[] } }>(
    '/api/home/hidden', { schema: { body: { type: 'object', additionalProperties: false, required: ['hidden'], properties: { hidden: { type: 'array', maxItems: 5000, items: word(255) } } } } },
    async (req) => {
      store.set('home.hidden', req.body.hidden);
      if (!demo) void connections.rehide();
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>('/api/home/:id', async (req, reply) => {
    const result = demo ? demoHome.control(req.params.id) : await connections.control(req.params.id);
    if (result === 'ok') return { ok: true };
    return reply.code(result === 'failed' ? 502 : 404).send({ error: result });
  });

  app.get<{ Params: { id: string; ref: string } }>('/api/image/:id/:ref', async (req, reply) => {
    const picture = await connections.image(req.params.id, req.params.ref);
    if (!picture) return reply.code(404).send({ error: 'unknown' });
    reply.header('cache-control', 'private, max-age=3600');
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return reply.type(picture.type).send(Buffer.from(picture.data));
  });

  app.get('/api/services', async () => connections.list());

  app.get('/api/apps', async () => {
    const usual = (service?: string) => catalog.find((s) => s.id === service)?.port;
    return apps.list([
      { machine: '', host: 'host.docker.internal', containers: hub.tasks()?.containers ?? [] },
      ...machines.list(Date.now()).map((m) => ({ machine: m.id, host: m.address, containers: m.tasks?.containers ?? [] })),
    ], usual);
  });

  app.get('/api/proxies', async () => (demo ? [demoRoutes.state] : connections.proxies()));

  const answer = (reply: FastifyReply, result: 'ok' | 'unknown' | 'exists' | 'failed') =>
    (result === 'ok' ? { ok: true } : reply.code({ unknown: 404, exists: 409, failed: 502 }[result]).send({ error: result }));

  app.post<{ Params: { id: string }; Body: NewRoute }>('/api/proxies/:id/routes', { schema: { body: routeSchema } }, async (req, reply) =>
    answer(reply, demo ? demoRoutes.add(req.body) : await connections.route(req.params.id, { add: req.body })));

  app.delete<{ Params: { id: string; route: string } }>('/api/proxies/:id/routes/:route', async (req, reply) =>
    answer(reply, demo ? demoRoutes.remove(req.params.route) : await connections.route(req.params.id, { remove: req.params.route })));

  // What answers on the usual ports of the machines known here, for programs that run outside of Docker.
  // The targets are fixed: nobody can have another host or port tried.
  app.post('/api/scan', async (): Promise<Answering[]> => {
    if (demo) return [{ service: 'home-assistant', machine: '', port: 8123 }];
    const { available } = connections.list();
    const usual = available.filter((s) => s.port && available.filter((x) => x.port === s.port).length === 1);
    const hosts = [{ machine: '', host: 'host.docker.internal' }, ...machines.list(Date.now()).flatMap((m) => (m.address ? [{ machine: m.id, host: m.address }] : []))];
    const found = await Promise.all(hosts.flatMap(({ machine, host }) => usual.map(async (s) => {
      const { up } = await checkAddress({ id: '', name: '', kind: 'tcp', group: 'services', target: `${host}:${s.port}` }, 800);
      return up ? [{ service: s.id, machine, port: s.port! }] : [];
    })));
    return found.flat();
  });

  app.post<{ Body: { service: string; name: string; fields: Record<string, string> } }>(
    '/api/connections', { schema: { body: connectionSchema } }, async (req, reply) => {
      if (demo) return reply.code(409).send({ error: 'demo' });
      const added = await connections.add(req.body.service, req.body.name, req.body.fields);
      if (!added) return reply.code(400).send({ error: 'fields' });
      for (const push of listeners) push();
      return added;
    },
  );

  app.put<{ Params: { id: string }; Body: { refresh: number } }>(
    '/api/connections/:id', { schema: { body: { type: 'object', additionalProperties: false, required: ['refresh'], properties: { refresh: byte } } } },
    async (req, reply) => (connections.setRefresh(req.params.id, req.body.refresh) ? { ok: true } : reply.code(404).send({ error: 'unknown' })),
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
    const unwatchOthers = machines.watch();
    // Faster than usual only if a service is to be asked that often.
    let timer: NodeJS.Timeout;
    const next = () => {
      timer = setTimeout(() => { push(); next(); }, Math.min(interval, demo ? interval : connections.fastest()));
    };
    next();
    socket.on('close', () => {
      clearTimeout(timer);
      listeners.delete(push);
      unwatch();
      unwatchOthers();
    });
    push();
  });

  if (web && existsSync(web)) await app.register(fastifyStatic, { root: web });

  return app;
}
