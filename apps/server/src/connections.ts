// The services a person connected: their access data, polling and actions.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect as connectPlain, isIP } from 'node:net';
import { connect } from 'node:tls';
import { pathToFileURL } from 'node:url';
import type { Attention, Home, ServiceList, Widget } from '@lamplight/schema';
import type { Connector, Context, Data, Request, Socket, Talk } from '../../../packages/schema/src/connector.ts';
import { logoUrl } from './catalog.ts';
import { events } from './ics.ts';
import type { Service } from './catalog.ts';
import type { Store } from './store.ts';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; redirect?: 'follow' }) => Promise<Response>;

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

export function context(
  service: string, fields: Record<string, string>, memory: Record<string, unknown>, request: Fetch = realFetch, now = Date.now(), talk: Dial = dial, socket: Open = open,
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
    fields, memory, now, text, talk, socket,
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
}

/** The browser asks Lamplight for a cover, never the service. */
/** The name under which the browser asks for a service's own logo. */
const APP_ICON = 'app-icon';
const MAX_ICON = 500_000;

const withPictures = (id: string, view: Data['views'][number]): Data['views'][number] =>
  view.body.type !== 'covers' ? view : {
    ...view,
    body: { ...view.body, items: view.body.items.map((i) => (i.image ? { ...i, image: `/api/image/${id}/${encodeURIComponent(i.image)}` } : i)) },
  };

export class Connections {
  #store: Store;
  #connectors: Connectors;
  #key: Buffer;
  #fetch: Fetch;
  #cache = new Map<string, Cache>();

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
        return { id: c.id, service: c.service, name: c.name, address: secret ? undefined : page(this.#open(c.sealed).url), error: this.#cache.get(c.id)?.error, refresh: c.refresh ?? REFRESH.usual };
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
    const needsAddress = entry.connector.fields.some((field) => field.id === 'url');
    if (needsAddress && (!/^https?:\/\//i.test(kept.url ?? '') || !URL.canParse(kept.url!))) return;
    const saved: Saved = { id: randomUUID(), service, name: name.trim() || entry.service.name, sealed: this.#seal(kept) };
    this.#store.set('connections', [...this.#saved(), saved]);
    await this.#poll(saved, Date.now());
    return { id: saved.id, error: this.#cache.get(saved.id)?.error };
  }

  remove(id: string): void {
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
    return context(saved.service, this.#open(saved.sealed), cache.memory, this.#fetch, now);
  }

  #entry(id: string): Cache {
    let cache = this.#cache.get(id);
    if (!cache) this.#cache.set(id, (cache = { at: 0, memory: {} }));
    return cache;
  }

  #poll(saved: Saved, now: number): Promise<void> {
    const cache = this.#entry(saved.id);
    const connector = this.#connectors.get(saved.service)?.connector;
    if (!connector) return Promise.resolve();
    cache.busy ??= (async () => {
      try {
        cache.data = await connector.poll(this.#context(saved, now));
        cache.error = undefined;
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
  state(now: number, age = REFRESH.usual): { widgets: Widget[]; attention: Attention[]; containerPage?: string } {
    const widgets: Widget[] = [];
    const attention: Attention[] = [];
    let containerPage: string | undefined;
    for (const saved of this.#saved()) {
      const entry = this.#connectors.get(saved.service);
      if (!entry) continue;
      const cache = this.#entry(saved.id);
      const every = saved.refresh ?? age;
      if (now - cache.at > every - Math.min(100, every / 10)) void this.#poll(saved, now);
      const { connector, service } = entry;
      // An address that is itself the secret, such as a calendar link, stays here.
      const secret = connector.fields.some((f) => f.id === 'url' && f.secret);
      const base = {
        id: saved.id, service: saved.service, open: secret ? undefined : page(this.#open(saved.sealed).url), title: saved.name, color: service.color, logo: logoUrl(service), size: connector.size, sizes: connector.sizes,
      };
      // Old numbers would look current, so a failure replaces them.
      if (cache.error || !cache.data) {
        const row = { title: cache.error ? { t: 'service.failed' } : { t: 'service.loading' }, ...(cache.error ? { detail: cache.error } : {}) };
        widgets.push({
          ...base, active: false, ...(cache.error ? { level: 'warning' as const } : {}),
          views: [{ id: 'status', label: { t: 'view.status' }, body: { type: 'list', rows: [row], number: '–' } }],
        });
        continue;
      }
      const { alerts = [], active, views, waiting } = cache.data;
      const level = (['error', 'warning', 'info'] as const).find((l) => alerts.some((a) => a.level === l));
      const manager = cache.data.containerPage && page(this.#open(saved.sealed).url);
      if (manager) containerPage ??= manager + cache.data.containerPage;
      const logo = cache.data.icon && connector.image ? `/api/image/${saved.id}/${APP_ICON}` : base.logo;
      widgets.push({ ...base, logo, active, views: views.map((v) => withPictures(saved.id, v)), ...(level ? { level } : {}), ...(waiting ? { waiting } : {}) });
      attention.push(...alerts.map((a) => ({ ...a, id: `${saved.id}~${a.id}`, actions: a.actions ?? [] })));
    }
    return { widgets, attention, containerPage };
  }

  /** A cover of the last answer, fetched with the connection's own key. */
  async image(id: string, ref: string): Promise<{ type: string; data: Uint8Array } | undefined> {
    const saved = this.#saved().find((c) => c.id === id);
    const connector = saved && this.#connectors.get(saved.service)?.connector;
    const data = this.#cache.get(id)?.data;
    const logo = ref === APP_ICON ? data?.icon : undefined;
    const cover = data?.views.some(({ body }) => body.type === 'covers' && body.items.some((i) => i.image === ref));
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

  /** `target` is a connection, or one of its alerts. Returns false if it is neither. */
  async run(target: string, action: string): Promise<'ok' | 'unknown' | 'failed'> {
    const saved = this.#saved().find((c) => c.id === target.split('~')[0]);
    const connector = saved && this.#connectors.get(saved.service)?.connector;
    if (!saved || !connector?.act) return 'unknown';
    // Only what the service itself offered may be run.
    const data = this.#cache.get(saved.id)?.data;
    const offered = [
      ...(data?.alerts ?? []).flatMap((a) => a.actions ?? []),
      ...(data?.views ?? []).flatMap(({ body }) => [
        ...('action' in body && body.action ? [body.action] : []),
        ...(body.type === 'list' ? body.rows.flatMap((r) => r.action ?? []) : []),
      ]),
    ];
    if (!offered.some((a) => a.id === action)) return 'unknown';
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
