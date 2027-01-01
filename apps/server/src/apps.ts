// Which ports of the containers show a page, so that a button can lead there.
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import type { AppList, AppPort, Container } from '@lamplight/schema';
import type { Store } from './store.ts';

type Scheme = 'http' | 'https';
export type Look = (host: string, port: number) => Promise<{ scheme: Scheme; page: boolean } | undefined>;

interface Seen { at: number; scheme?: Scheme; page?: boolean }

export interface Spot {
  /** "" for the machine Lamplight runs on. */
  machine: string;
  /** Unset if nobody knows how to reach it. */
  host?: string;
  containers: Container[];
}

/** Something that did not answer may only have been starting. */
const AGAIN = 600_000;
const AT_ONCE = 12;

const ask = (scheme: Scheme, host: string, port: number) =>
  new Promise<{ status: number; page: boolean } | undefined>((done) => {
    // Nothing is sent along and only the head of the answer is read, so a certificate of its own does no harm.
    const req = (scheme === 'https' ? https : http)({ host, port, path: '/', method: 'GET', timeout: 2500, agent: false, rejectUnauthorized: false, headers: { accept: 'text/html' } }, (res) => {
      const status = res.statusCode ?? 0;
      done({ status, page: status < 500 && ((status >= 300 && status < 400) || status === 401 || /text\/html/i.test(res.headers['content-type'] ?? '')) });
      res.destroy();
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => done(undefined));
    req.end();
  });

/** Plain first; a server that only speaks TLS refuses that or says 400. */
export const look: Look = async (host, port) => {
  const plain = await ask('http', host, port);
  if (plain && plain.status !== 400) return { scheme: 'http', page: plain.page };
  const safe = await ask('https', host, port);
  return safe ? { scheme: 'https', page: safe.page } : plain && { scheme: 'http', page: plain.page };
};

/** The ports of each container, the one its service usually has first. */
export function portsOf(containers: Container[], usual: (service?: string) => number | undefined): Map<Container, { port: number; inner: number }[]> {
  const published = (c: Container) => (c.tcp ?? c.ports.map((port) => ({ private: port, public: port }))).map((p) => ({ port: p.public, inner: p.private }));
  const all = new Map(containers.map((c) => {
    const own = published(c).filter((p, i, list) => list.findIndex((x) => x.port === p.port) === i);
    const main = c.appPort ?? usual(c.known);
    // Nothing published, as with host networking. Only a guess, so never where another container may be the one that answers.
    const alone = () => !containers.some((o) => o !== c && (published(o).some((p) => p.port === main) || (!published(o).length && !o.via && (o.appPort ?? usual(o.known)) === main)));
    if (!own.length && main && !c.via && alone()) own.push({ port: main, inner: main });
    return [c, own.sort((a, b) => Number(b.inner === main) - Number(a.inner === main))] as const;
  }));
  // What goes online through another container has its ports published there.
  for (const c of containers) {
    const gate = c.via ? containers.find((g) => g.id === c.via || g.name === c.via) : undefined;
    const main = c.appPort ?? usual(c.known);
    const theirs = gate && all.get(gate)!;
    const at = theirs?.findIndex((p) => p.inner === main) ?? -1;
    if (at >= 0) all.get(c)!.push(...theirs!.splice(at, 1));
  }
  return all;
}

export class Apps {
  #store: Store;
  #look: Look;
  #busy = false;

  constructor(store: Store, how: Look = look) {
    this.#store = store;
    this.#look = how;
  }

  /**
   * What is known at once; the rest is looked up meanwhile. A port that answered
   * is never asked again, so opening the page does not wake anything up each time.
   */
  list(spots: Spot[], usual: (service?: string) => number | undefined): AppList {
    const seen = this.#store.get<Record<string, Seen>>('apps.seen') ?? {};
    const open: { id: string; host: string; port: number }[] = [];
    const apps = spots.flatMap(({ machine, host, containers }) => [...portsOf(containers, usual)].map(([c, ports]) => ({
      machine, key: c.key,
      ports: ports.map(({ port, inner }): AppPort => {
        const id = `${machine}|${c.key}|${port}`;
        const known = seen[id];
        if (host && c.state === 'running' && !(known && (known.scheme || Date.now() - known.at < AGAIN))) open.push({ id, host, port });
        return { port, inner, ...(known?.scheme ? { scheme: known.scheme, page: !!known.page } : {}) };
      }),
    })));
    if (open.length && !this.#busy) void this.#find(open);
    return { apps, checking: this.#busy };
  }

  async #find(open: { id: string; host: string; port: number }[]): Promise<void> {
    this.#busy = true;
    const found: Record<string, Seen> = {};
    const next = async (): Promise<void> => {
      const one = open.shift();
      if (!one) return;
      found[one.id] = { at: Date.now(), ...(await this.#look(one.host, one.port).catch(() => undefined)) };
      return next();
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    const all = Object.entries({ ...this.#store.get<Record<string, Seen>>('apps.seen'), ...found });
    this.#store.set('apps.seen', Object.fromEntries(all.slice(-3000)));
    this.#busy = false;
  }
}
