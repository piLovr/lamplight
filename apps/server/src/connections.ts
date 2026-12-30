// The services a person connected: their access data, polling and actions.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Attention, ServiceList, Widget } from '@lamplight/schema';
import type { Connector, Context, Data, Request } from '../../../packages/schema/src/connector.ts';
import { logoUrl } from './catalog.ts';
import type { Service } from './catalog.ts';
import type { Store } from './store.ts';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>;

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
  fetch(await byAddress(url), { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });

/** What went wrong, in words that are safe to show: never the address or a key. */
class Problem extends Error {}

export function context(
  service: string, fields: Record<string, string>, memory: Record<string, unknown>, request: Fetch = realFetch, now = Date.now(),
): Context {
  const text = async (path: string, options: Request = {}) => {
    const json = options.body !== undefined && typeof options.body !== 'string';
    let res: Response;
    try {
      res = await request(fields.url!.replace(/\/+$/, '') + path, {
        method: options.method ?? 'GET',
        headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
        ...(options.body === undefined ? {} : { body: json ? JSON.stringify(options.body) : (options.body as string) }),
      });
    } catch {
      throw new Problem('no answer');
    }
    if (!res.ok) throw new Problem(`answered ${res.status}`);
    return res.text();
  };
  return {
    fields, memory, now, text,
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

const reason = (error: unknown) => (error instanceof Problem ? error.message : 'the answer was not understood');

export type Connectors = Map<string, { service: Service; connector: Connector; strings: Record<string, string> }>;

export async function loadConnectors(dir: string, catalog: Service[]): Promise<Connectors> {
  const found: Connectors = new Map();
  for (const service of catalog) {
    const file = join(dir, service.id, 'service.ts');
    if (!existsSync(file)) continue;
    const { connector } = (await import(pathToFileURL(file).href)) as { connector: Connector };
    const strings = JSON.parse(readFileSync(join(dir, service.id, 'en.json'), 'utf8')) as Record<string, string>;
    found.set(service.id, { service, connector, strings });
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
      available: [...this.#connectors.values()].map(({ service, connector, strings }) => ({
        id: service.id, name: service.name, logo: logoUrl(service), port: service.port, fields: connector.fields, strings,
      })),
      connected: this.#saved().map((c) => ({ id: c.id, service: c.service, name: c.name, error: this.#cache.get(c.id)?.error, refresh: c.refresh ?? REFRESH.usual })),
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
    if (!/^https?:\/\//i.test(kept.url ?? '') || !URL.canParse(kept.url!)) return;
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
  state(now: number, age = REFRESH.usual): { widgets: Widget[]; attention: Attention[] } {
    const widgets: Widget[] = [];
    const attention: Attention[] = [];
    for (const saved of this.#saved()) {
      const entry = this.#connectors.get(saved.service);
      if (!entry) continue;
      const cache = this.#entry(saved.id);
      const every = saved.refresh ?? age;
      if (now - cache.at > every - Math.min(100, every / 10)) void this.#poll(saved, now);
      const { connector, service } = entry;
      const base = {
        id: saved.id, title: saved.name, color: service.color, logo: logoUrl(service), size: connector.size, sizes: connector.sizes,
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
      widgets.push({ ...base, active, views, ...(level ? { level } : {}), ...(waiting ? { waiting } : {}) });
      attention.push(...alerts.map((a) => ({ ...a, id: `${saved.id}~${a.id}`, actions: a.actions ?? [] })));
    }
    return { widgets, attention };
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
