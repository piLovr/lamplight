// The services a person connected: their access data, polling and actions.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect as connectPlain, isIP } from 'node:net';
import { connect } from 'node:tls';
import { pathToFileURL } from 'node:url';
import type { Action, Attention, Block, CalendarEvent, CalendarSource, Details, Home, ProxyState, ServiceList, Site, Widget } from '@lamplight/schema';
import type { Connector, Context, Data, NewRoute, Part, Request, Socket, Talk } from '../../../packages/schema/src/connector.ts';
import { logoUrl } from './catalog.ts';
import { events } from './ics.ts';
import type { Service } from './catalog.ts';
import type { Store } from './store.ts';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; redirect?: 'follow' | 'manual' }) => Promise<Response>;

/**
 * Some services, SABnzbd among them, turn down host names they do not know but
 * accept any IP address. So the name Docker gives the host is looked up first.
 */
export async function byAddress(url: string, find: (name: string) => Promise<string> = async (name) => (await lookup(name, 4)).address): Promise<string> {
  const parsed = URL.parse(url);
  if (parsed?.protocol !== 'http:' || parsed.hostname !== 'host.docker.internal') return url;
  try {
    parsed.hostname = await find(parsed.hostname);
    return parsed.href;
  } catch {
    return url;
  }
}

const realFetch: Fetch = async (url, init) =>
  // A redirect could carry a key to another host.
  fetch(await byAddress(url), { ...init, redirect: init.redirect ?? 'error', signal: AbortSignal.timeout(8000) });

/** What went wrong, in words that are safe to show: never the address or a key. */
class Problem extends Error {}

export type Dial = (host: string, port: number, certificate?: string) => Promise<Talk>;

/** The certificate is always checked; an address that differs from its name has to name it. */
const dial: Dial = (host, port, certificate) =>
  new Promise((resolve, reject) => {
    const name = certificate || host;
    const socket = connect({ host, port, ...(isIP(name) ? {} : { servername: name }) });
    let got = '';
    let waiting: (() => void) | undefined;
    let dead = false;
    const end = () => { dead = true; waiting?.(); reject(new Problem('no answer')); };
    socket.setEncoding('utf8').setTimeout(8000, () => socket.destroy());
    socket.on('data', (text) => { got += text; if (got.length > 100_000) socket.destroy(); waiting?.(); });
    socket.on('error', end).on('close', end);
    socket.once('secureConnect', () => resolve({
      say: (line, until) => new Promise((done, fail) => {
        const look = () => {
          if (until.test(got)) { waiting = undefined; done(got); got = ''; }
          else if (dead) fail(new Problem('no answer'));
        };
        waiting = look;
        if (line !== undefined) socket.write(`${line}\r\n`);
        look();
      }),
      close: () => socket.destroy(),
    }));
  });

export type Open = (host: string, port: number) => Promise<Socket>;

const open: Open = (host, port) =>
  new Promise((resolve, reject) => {
    const socket = connectPlain({ host, port });
    let got = Buffer.alloc(0);
    let waiting: (() => void) | undefined;
    let dead = false;
    const end = () => { dead = true; waiting?.(); reject(new Problem('no answer')); };
    socket.setTimeout(8000, () => socket.destroy());
    socket.on('data', (data) => { got = Buffer.concat([got, data as Buffer]); if (got.length > 1_000_000) socket.destroy(); waiting?.(); });
    socket.on('error', end).on('close', end);
    /** Waits until `cut` says how much of what arrived is the next piece. */
    const take = (cut: () => number) => new Promise<Buffer>((done, fail) => {
      const look = () => {
        const length = cut();
        if (length >= 0) { waiting = undefined; done(got.subarray(0, length)); got = got.subarray(length); }
        else if (dead) fail(new Problem('no answer'));
      };
      waiting = look;
      look();
    });
    socket.once('connect', () => resolve({
      write: (data) => void socket.write(data),
      read: (length) => take(() => (got.length >= length ? length : -1)),
      line: async () => (await take(() => { const at = got.indexOf('\r\n'); return at < 0 ? -1 : at + 2; })).toString().slice(0, -2),
      close: () => socket.destroy(),
    }));
  });

/** How long a public page takes. Only the name is used, and nothing is sent along. */
async function reach(host: string, request: Fetch): Promise<number | undefined> {
  if (!/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i.test(host)) return;
  const start = performance.now();
  try {
    const res = await request(`https://${host}/`, { method: 'GET', headers: {}, redirect: 'manual' });
    void res.body?.cancel();
    return res.status < 500 ? Math.max(1, Math.round(performance.now() - start)) : undefined;
  } catch {
    return;
  }
}

interface Extras {
  kept?: Record<string, unknown>;
  /** Titles of the containers that use this service's network. */
  behind?: string[];
  /** Ids a person took off the Home page. */
  hidden?: string[];
}

export function context(
  service: string, fields: Record<string, string>, memory: Record<string, unknown>, request: Fetch = realFetch, now = Date.now(), talk: Dial = dial, socket: Open = open, { kept = {}, behind = [], hidden = [] }: Extras = {},
): Context {
  const ask = async (path: string, options: Request = {}) => {
    const json = options.body !== undefined && typeof options.body !== 'string';
    let res: Response;
    try {
      // Without a path the address is meant exactly as it was typed.
      let url = path ? fields.url!.replace(/\/+$/, '') + path : fields.url!;
      if (options.port) url = Object.assign(new URL(url), { port: String(options.port) }).href;
      res = await request(url, {
        method: options.method ?? 'GET',
        headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
        ...(options.body === undefined ? {} : { body: json ? JSON.stringify(options.body) : (options.body as string) }),
        ...(options.follow && !options.headers ? { redirect: 'follow' as const } : {}),
      });
    } catch {
      throw new Problem('no answer');
    }
    if (!res.ok) throw new Problem(`answered ${res.status}`);
    return res;
  };
  const text = async (path: string, options?: Request) => (await ask(path, options)).text();
  return {
    fields, memory, kept, behind, hidden, now, text, talk, socket,
    reach: (host) => reach(host, request),
    signIn: async (path, form) => {
      let res: Response;
      try {
        res = await request(fields.url!.replace(/\/+$/, '') + path, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(), redirect: 'manual',
        });
      } catch {
        throw new Problem('no answer');
      }
      void res.body?.cancel();
      if (res.status >= 400) throw new Problem(`answered ${res.status}`);
      return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    },
    events: (ics, color) => events(ics, now, color),
    bytes: async (path, options) => {
      const res = await ask(path, options);
      return { type: res.headers.get('content-type') ?? '', data: new Uint8Array(await res.arrayBuffer()) };
    },
    json: async (path, options) => {
      const body = await text(path, options);
      try {
        return JSON.parse(body);
      } catch {
        throw new Problem('the answer is not JSON');
      }
    },
    t: (key, params = {}) => ({ ...params, t: `svc.${service}.${key}` }),
  };
}

/** The address of a service's own page, without anything secret in it. */
export function page(url: string | undefined): string | undefined {
  const parsed = URL.parse(url ?? '');
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return;
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
}

const reason = (error: unknown) => (error instanceof Problem ? error.message : 'the answer was not understood');

export type Connectors = Map<string, { service: Service; connector: Connector; strings: Record<string, string>; german?: Record<string, string> }>;

export async function loadConnectors(dir: string, catalog: Service[]): Promise<Connectors> {
  const found: Connectors = new Map();
  for (const service of catalog) {
    const file = join(dir, service.id, 'service.ts');
    if (!existsSync(file)) continue;
    const { connector } = (await import(pathToFileURL(file).href)) as { connector: Connector };
    const read = (file: string) => JSON.parse(readFileSync(join(dir, service.id, file), 'utf8')) as Record<string, string>;
    const german = existsSync(join(dir, service.id, 'de.json')) ? read('de.json') : undefined;
    found.set(service.id, { service, connector, strings: read('en.json'), german });
  }
  return found;
}

/** The key that encrypts stored access data. It stays in the data folder. */
export function secretKey(file?: string): Buffer {
  if (!file) return randomBytes(32);
  if (!existsSync(file)) writeFileSync(file, randomBytes(32), { mode: 0o600 });
  return readFileSync(file);
}

interface Saved {
  id: string;
  service: string;
  name: string;
  sealed: string;
  refresh?: number;
}

export const REFRESH = { usual: 10_000, min: 500, max: 3_600_000 };

interface Cache {
  at: number;
  data?: Data;
  error?: string;
  busy?: Promise<void>;
  memory: Record<string, unknown>;
  kept: Record<string, unknown>;
}

/** The browser asks Lamplight for a cover, never the service. */
/** The name under which the browser asks for a service's own logo. */
const APP_ICON = 'app-icon';
const MAX_ICON = 500_000;

const pictured = <T extends { image?: string }>(id: string, x: T): T => (x.image ? { ...x, image: `/api/image/${id}/${encodeURIComponent(x.image)}` } : x);

function withPictures<B extends Block>(id: string, body: B): B {
  if (body.type === 'covers') return { ...body, items: body.items.map((i) => pictured(id, i)) };
  if (body.type === 'options') return { ...body, options: body.options.map((o) => ({ ...o, body: withPictures(id, o.body) })) };
  if (body.type === 'list') return { ...body, rows: body.rows.map((r) => ({
      ...r, ...(r.details ? { details: pictured(id, r.details) } : {}), ...(r.container ? { container: page(r.container) } : {}),
    })) };
  return body;
}

/** Everything a view is made of, with the blocks inside of switches. */
const blocks = (data?: Data): Block[] => (data?.views ?? []).flatMap(({ body }) => (body.type === 'options' ? body.options.map((o) => o.body) : [body]));
const detailsOf = (data?: Data): Details[] => [
  ...(data?.alerts ?? []).flatMap((a) => a.details ?? []),
  ...blocks(data).flatMap((b) => (b.type === 'list' ? b.rows.flatMap((r) => r.details ?? []) : [])),
];
const offers = (data?: Data): Action[] => [
  ...(data?.alerts ?? []).flatMap((a) => a.actions ?? []),
  ...detailsOf(data).flatMap((d) => d.actions ?? []),
  ...blocks(data).flatMap((b) => [
    ...('action' in b && b.action ? [b.action] : []),
    ...(b.type === 'list' ? b.rows.flatMap((r) => r.action ?? []) : []),
  ]),
];

const PALETTE = ['#ffd3a3', '#8ac1ff', '#8fe0b0', '#c3afff', '#ffa098', '#f4a3d0', '#7fd8d8', '#d3d1ca'];

interface Feed {
  /** The connection, and what its service calls its calendars. */
  name: string;
  color?: string;
  events: CalendarEvent[];
  calendars?: CalendarSource[];
  error?: string;
  /** Subscribed to, so it is worth a calendar even on its own. */
  alone?: boolean;
}

/** What every service has in its calendar, as one; each calendar can be told apart and hidden. */
function calendar(feeds: Feed[]): Widget | undefined {
  if (feeds.length < 2 && !feeds.some((f) => f.alone)) return;
  const calendars: CalendarSource[] = [];
  const events: CalendarEvent[] = [];
  let next = 0;
  const unique = (name: string, feed: string) => {
    const taken = (n: string) => calendars.some((c) => c.name === n);
    let found = taken(name) && feed !== name ? `${name} (${feed})` : name;
    for (let n = 2; taken(found); n++) found = `${name} ${n}`;
    return found;
  };
  for (const f of feeds) {
    const color = f.color ?? PALETTE[next++ % PALETTE.length]!;
    const names = new Map<string | undefined, string>();
    for (const c of f.calendars ?? [{ name: f.name, color, ...(f.error ? { error: f.error } : {}) }]) {
      const name = unique(c.name, f.name);
      names.set(f.calendars ? c.name : undefined, name);
      calendars.push({ ...c, name });
    }
    events.push(...f.events.map((e) => ({ ...e, color: e.color ?? color, source: names.get(f.calendars ? e.source : undefined) })));
  }
  const view = (mode: 'week' | 'month' | 'agenda') => ({ id: mode, label: { t: `view.${mode}` }, body: { type: 'calendar' as const, mode, events, calendars } });
  return { id: 'calendar', title: { t: 'widget.calendar' }, color: '#8ac1ff', active: false, size: 'l', sizes: ['s', 'w', 'l', 'x'], views: [view('week'), view('month'), view('agenda')] };
}

export class Connections {
  #store: Store;
  #connectors: Connectors;
  #key: Buffer;
  #fetch: Fetch;
  #cache = new Map<string, Cache>();

  /** Names the containers behind the network of the one that publishes a port. */
  behind: (url?: string) => string[] = () => [];

  constructor(store: Store, connectors: Connectors, key: Buffer, request: Fetch = realFetch) {
    this.#store = store;
    this.#connectors = connectors;
    this.#key = key;
    this.#fetch = request;
  }

  #saved(): Saved[] {
    return this.#store.get<Saved[]>('connections') ?? [];
  }

  #seal(fields: Record<string, string>): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(fields)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }

  #open(sealed: string): Record<string, string> {
    const raw = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.#key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString()) as Record<string, string>;
  }

  /** What can be connected and what is. Secrets stay here. */
  list(): ServiceList {
    return {
      available: [...this.#connectors.values()].map(({ service, connector, strings, german }) => ({
        id: service.id, name: service.name, logo: logoUrl(service), port: service.port, tile: service.kind === 'Tile' || undefined, fields: connector.fields, strings, german,
      })),
      connected: this.#saved().map((c) => {
        // An address that is itself a password, such as a calendar link, stays here.
        const secret = this.#connectors.get(c.service)?.connector.fields.some((f) => f.id === 'url' && f.secret);
        const named = this.#connectors.get(c.service)?.connector.fields.some((f) => f.id === 'host' && !f.secret);
        return { id: c.id, service: c.service, name: c.name, ...(named ? { host: this.#open(c.sealed).host } : {}), address: secret ? undefined : page(this.#open(c.sealed).url), error: this.#cache.get(c.id)?.error, refresh: c.refresh ?? REFRESH.usual };
      }),
    };
  }

  /** Saves the connection and asks the service once. Returns what went wrong, if anything. */
  async add(service: string, name: string, fields: Record<string, string>): Promise<{ id: string; error?: string } | undefined> {
    const entry = this.#connectors.get(service);
    if (!entry) return;
    const kept: Record<string, string> = {};
    for (const field of entry.connector.fields) {
      const value = fields[field.id]?.trim();
      if (value) kept[field.id] = value;
      else if (!field.optional) return;
    }
    // Calendars are often handed out as "webcal://", which is https under another name.
    if (kept.url) kept.url = kept.url.replace(/^webcals?:\/\//i, 'https://');
    const needsAddress = entry.connector.fields.some((field) => field.id === 'url');
    if (needsAddress && (!/^https?:\/\//i.test(kept.url ?? '') || !URL.canParse(kept.url!))) return;
    const saved: Saved = { id: randomUUID(), service, name: name.trim() || entry.service.name, sealed: this.#seal(kept) };
    this.#store.set('connections', [...this.#saved(), saved]);
    await this.#poll(saved, Date.now());
    return { id: saved.id, error: this.#cache.get(saved.id)?.error };
  }

  /** Asks the services that cannot be asked later what happened in between. */
  background(now = Date.now()): void {
    for (const saved of this.#saved()) {
      if (this.#connectors.get(saved.service)?.connector.always && now - this.#entry(saved.id).at > 55_000) void this.#poll(saved, now);
    }
  }

  remove(id: string): void {
    this.#store.set(`kept.${id}`, undefined);
    this.#store.set('connections', this.#saved().filter((c) => c.id !== id));
    this.#cache.delete(id);
  }

  setRefresh(id: string, refresh: number): boolean {
    const all = this.#saved();
    const saved = all.find((c) => c.id === id);
    if (!saved) return false;
    saved.refresh = Math.min(REFRESH.max, Math.max(REFRESH.min, Math.round(refresh)));
    this.#store.set('connections', all);
    return true;
  }

  /** The shortest time anyone wants between two answers. */
  fastest(): number {
    return Math.min(...this.#saved().map((c) => c.refresh ?? REFRESH.usual), REFRESH.usual);
  }

  #context(saved: Saved, now: number): Context {
    const cache = this.#entry(saved.id);
    const fields = this.#open(saved.sealed);
    return context(saved.service, fields, cache.memory, this.#fetch, now, undefined, undefined, { kept: cache.kept, behind: this.behind(fields.url), hidden: this.#store.get<string[]>('home.hidden') ?? [] });
  }

  #entry(id: string): Cache {
    let cache = this.#cache.get(id);
    if (!cache) this.#cache.set(id, (cache = { at: 0, memory: {}, kept: this.#store.get<Record<string, unknown>>(`kept.${id}`) ?? {} }));
    return cache;
  }

  #poll(saved: Saved, now: number): Promise<void> {
    const cache = this.#entry(saved.id);
    const connector = this.#connectors.get(saved.service)?.connector;
    if (!connector) return Promise.resolve();
    cache.busy ??= (async () => {
      const before = JSON.stringify(cache.kept);
      try {
        cache.data = await connector.poll(this.#context(saved, now));
        cache.error = undefined;
        if (JSON.stringify(cache.kept) !== before) this.#store.set(`kept.${saved.id}`, cache.kept);
      } catch (error) {
        cache.error = reason(error);
      } finally {
        cache.at = Date.now();
        cache.busy = undefined;
      }
    })();
    return cache.busy;
  }

  /**
   * Widgets from the last answers. Services are only asked while someone is
   * looking: a call starts the next round for whatever is older than `age`.
   */
  state(now: number, age = REFRESH.usual): { widgets: Widget[]; attention: Attention[]; containerPage?: string; sites?: Site[] } {
    const widgets: Widget[] = [];
    const attention: Attention[] = [];
    let containerPage: string | undefined;
    const sites: Site[] = [];
    const calendars: Feed[] = [];
    for (const saved of this.#saved()) {
      const entry = this.#connectors.get(saved.service);
      if (!entry) continue;
      const cache = this.#entry(saved.id);
      const every = saved.refresh ?? age;
      if (now - cache.at > every - Math.min(100, every / 10)) void this.#poll(saved, now);
      const { connector, service } = entry;
      const same = connector.together ? this.#saved().filter((c) => c.service === saved.service) : [];
      if (same.length > 1 && same[0]!.id !== saved.id) continue;
      // An address that is itself the secret, such as a calendar link, stays here.
      const secret = connector.fields.some((f) => f.id === 'url' && f.secret);
      const base = {
        id: saved.id, service: saved.service, open: secret ? undefined : page(this.#open(saved.sealed).url), title: saved.name, color: service.color, logo: logoUrl(service), size: connector.size, sizes: connector.sizes,
      };
      if (connector.feeds) {
        const name = saved.name === service.name ? (cache.data?.name ?? saved.name) : saved.name;
        calendars.push({ name, events: cache.error ? [] : (cache.data?.events ?? []), color: cache.data?.events?.find((e) => e.color)?.color, error: cache.error, alone: true });
        continue;
      }
      // Old numbers would look current, so a failure replaces them.
      const joined = same.length > 1 && connector.together!(
        same.map((c): Part => ({ name: c.name, url: secret ? undefined : page(this.#open(c.sealed).url), data: this.#entry(c.id).error ? undefined : this.#entry(c.id).data })),
        (key, params = {}) => ({ ...params, t: `svc.${saved.service}.${key}` }),
      );
      if (!joined && (cache.error || !cache.data)) {
        const row = { title: cache.error ? { t: 'service.failed' } : { t: 'service.loading' }, ...(cache.error ? { detail: cache.error } : {}) };
        widgets.push({
          ...base, active: false, ...(cache.error ? { level: 'warning' as const } : {}),
          views: [{ id: 'status', label: { t: 'view.status' }, body: { type: 'list', rows: [row], number: '–' } }],
        });
        continue;
      }
      const data = joined || cache.data!;
      const { alerts = [], active, views, waiting } = data;
      sites.push(...(data.sites ?? []));
      const own = blocks(data).find((b) => b.type === 'calendar');
      const events = data.events ?? own?.events;
      if (events) calendars.push({ name: saved.name, color: service.color, events, calendars: own?.calendars });
      const level = (['error', 'warning', 'info'] as const).find((l) => alerts.some((a) => a.level === l));
      const manager = data.containerPage && page(this.#open(saved.sealed).url);
      if (manager) containerPage ??= manager + data.containerPage;
      const logo = data.icon && connector.image ? `/api/image/${saved.id}/${APP_ICON}` : base.logo;
      widgets.push({ ...base, logo, ...(joined ? { title: service.name } : {}), active, views: views.map((v) => ({ ...v, body: withPictures(saved.id, v.body) })), ...(level ? { level } : {}), ...(waiting ? { waiting } : {}) });
      attention.push(...alerts.map((a) => ({ ...a, id: `${saved.id}~${a.id}`, actions: a.actions ?? [], ...(a.details ? { details: pictured(saved.id, a.details) } : {}) })));
    }
    const all = calendar(calendars);
    return { widgets: all ? [all, ...widgets] : widgets, attention, containerPage, sites: sites.length ? sites : undefined };
  }

  /** A cover of the last answer, fetched with the connection's own key. */
  async image(id: string, ref: string): Promise<{ type: string; data: Uint8Array } | undefined> {
    const saved = this.#saved().find((c) => c.id === id);
    const connector = saved && this.#connectors.get(saved.service)?.connector;
    const data = this.#cache.get(id)?.data;
    const logo = ref === APP_ICON ? data?.icon : undefined;
    const cover = blocks(data).some((b) => b.type === 'covers' && b.items.some((i) => i.image === ref)) || detailsOf(data).some((d) => d.image === ref);
    if (!saved || !connector?.image || !(logo ?? cover)) return;
    const picture = await connector.image(this.#context(saved, Date.now()), logo ?? ref).catch(() => undefined);
    if (!picture) return;
    const type = picture.type.split(';')[0]!.trim();
    // Never anything a browser would run. A logo may be a drawing, which the route locks in.
    const fine = logo ? /^image\/(svg\+xml|jpeg|png|webp|gif|x-icon|vnd\.microsoft\.icon)$/.test(type) && picture.data.length <= MAX_ICON : /^image\/(jpeg|png|webp|gif)$/.test(type);
    return fine ? { type, data: picture.data } : undefined;
  }

  #home?: Home;

  #homeService() {
    const saved = this.#saved().find((c) => this.#connectors.get(c.service)?.connector.home);
    return saved && { saved, connector: this.#connectors.get(saved.service)!.connector };
  }

  /** Rooms and switches, asked for when the Home page is open. */
  async home(): Promise<Home & { connected: boolean; error?: string }> {
    const found = this.#homeService();
    this.#home = undefined;
    if (!found) return { connected: false, rooms: [], scenes: [] };
    try {
      this.#home = await found.connector.home!(this.#context(found.saved, Date.now()));
      return { connected: true, ...this.#home };
    } catch (error) {
      return { connected: true, error: reason(error), rooms: [], scenes: [] };
    }
  }

  /** The reverse proxies and every name they have, asked for when their page is open. */
  async proxies(): Promise<ProxyState[]> {
    return Promise.all(this.#saved().flatMap((saved) => {
      const proxy = this.#connectors.get(saved.service)?.connector.proxy;
      if (!proxy) return [];
      const base = { id: saved.id, service: saved.service, name: saved.name, open: page(this.#open(saved.sealed).url) };
      return [proxy.read(this.#context(saved, Date.now())).then(
        (read) => ({ ...base, ...read }),
        (error) => ({ ...base, error: reason(error), routes: [], certificates: [], access: [] }),
      )];
    }));
  }

  /** A new name, or without one of the old ones. */
  async route(id: string, change: { add: NewRoute } | { remove: string }): Promise<'ok' | 'unknown' | 'exists' | 'failed'> {
    const saved = this.#saved().find((c) => c.id === id);
    const proxy = saved && this.#connectors.get(saved.service)?.connector.proxy;
    if (!saved || !proxy) return 'unknown';
    try {
      const context = this.#context(saved, Date.now());
      const { routes } = await proxy.read(context);
      if ('add' in change) {
        if (routes.some((r) => r.names.includes(change.add.name))) return 'exists';
        await proxy.add(context, change.add);
      } else {
        if (!routes.some((r) => r.id === change.remove)) return 'unknown';
        await proxy.remove(context, change.remove);
      }
    } catch {
      return 'failed';
    }
    // The links follow at once. The answer does not wait for it: twenty names are made one after the other.
    void (async () => { await this.#entry(saved.id).busy; await this.#poll(saved, Date.now()); })();
    return 'ok';
  }

  /** What the Home page hides has changed: the widget follows at once instead of with its next round. */
  async rehide(): Promise<void> {
    const found = this.#homeService();
    if (!found) return;
    // A round under way still has the old choice.
    await this.#entry(found.saved.id).busy;
    await this.#poll(found.saved, Date.now());
  }

  /** Switches something the Home page was offered. */
  async control(id: string): Promise<'ok' | 'unknown' | 'failed'> {
    const found = this.#homeService();
    const offered = this.#home && [...this.#home.scenes.map((s) => s.id), ...this.#home.rooms.flatMap((r) => r.items.filter((i) => i.on !== undefined).map((i) => i.id))];
    if (!found?.connector.control || !offered?.includes(id)) return 'unknown';
    try {
      await found.connector.control(this.#context(found.saved, Date.now()), id);
    } catch {
      return 'failed';
    }
    return 'ok';
  }

  /** A connected service that can install newer images, such as Watchtower. */
  installer(): { id: string; action: string } | undefined {
    for (const { id, service } of this.#saved()) {
      const action = this.#connectors.get(service)?.connector.installs;
      if (action && offers(this.#cache.get(id)?.data).some((a) => a.id === action)) return { id, action };
    }
    return;
  }

  /** `target` is a connection, or one of its alerts. Returns false if it is neither. */
  async run(target: string, action: string): Promise<'ok' | 'unknown' | 'failed'> {
    const first = this.#saved().find((c) => c.id === target.split('~')[0]);
    // A widget that stands for several connections hands the action to the one that offered it.
    const saved = first && this.#connectors.get(first.service)?.connector.together
      ? (this.#saved().find((c) => c.service === first.service && offers(this.#cache.get(c.id)?.data).some((a) => a.id === action)) ?? first) : first;
    const connector = saved && this.#connectors.get(saved.service)?.connector;
    if (!saved || !connector?.act) return 'unknown';
    // Only what the service itself offered may be run.
    if (!offers(this.#cache.get(saved.id)?.data).some((a) => a.id === action && !a.href)) return 'unknown';
    try {
      await connector.act(this.#context(saved, Date.now()), action);
    } catch {
      return 'failed';
    }
    await this.#entry(saved.id).busy;
    await this.#poll(saved, Date.now());
    return 'ok';
  }
}
