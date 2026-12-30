// Lamplight's own checks: is it there, and how fast does it answer?
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import type { Attention, Monitor, MonitorState, Outage, Uptime } from '@lamplight/schema';
import type { Store } from './store.ts';

export const EVERY = 30;
const HOUR = 3600;
const DAY = 24 * HOUR;
/** Fine values for a day, five minutes for a month, hours for ninety days. */
const ROLLUPS = [{ from: EVERY, to: 300, after: DAY }, { from: 300, to: HOUR, after: 30 * DAY }];
const KEEP = 90 * DAY;
/** One failed check can be a hiccup; this many in a row are an outage. */
const FAILS = 2;
export const RANGES = { '24h': { seconds: DAY, buckets: 48 }, '30d': { seconds: 30 * DAY, buckets: 30 }, '90d': { seconds: 90 * DAY, buckets: 90 } };
export type Range = keyof typeof RANGES;

export interface Result {
  up: boolean;
  ms?: number;
  reason?: string;
}
/** Returns undefined if nothing can be said, such as without an agent. */
export type Probe = (monitor: Monitor) => Promise<Result | undefined>;

export async function checkAddress(monitor: Monitor, timeout = 10_000): Promise<Result> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  if (monitor.kind === 'http') {
    try {
      const res = await fetch(monitor.target, { redirect: 'manual', signal: AbortSignal.timeout(timeout) });
      await res.body?.cancel();
      // Asking for a login or redirecting still means it is there.
      return res.status < 500 ? { up: true, ms: ms() } : { up: false, reason: `answered ${res.status}` };
    } catch {
      return { up: false, reason: 'no answer' };
    }
  }
  const [, host, port] = /^(.+):(\d+)$/.exec(monitor.target)!;
  return new Promise((done) => {
    const socket = connect({ host: host!.replace(/^\[|\]$/g, ''), port: Number(port) });
    const end = (result: Result) => {
      socket.destroy();
      done(result);
    };
    socket.setTimeout(timeout, () => end({ up: false, reason: 'no answer' }));
    socket.once('connect', () => end({ up: true, ms: ms() }));
    socket.once('error', () => end({ up: false, reason: 'refused' }));
  });
}

export function validTarget(kind: Monitor['kind'], target: string): boolean {
  if (kind === 'http') return /^https?:\/\//i.test(target) && URL.canParse(target);
  if (kind === 'tcp') {
    const port = Number(/^[^\s/]+:(\d+)$/.exec(target)?.[1]);
    return port > 0 && port < 65_536;
  }
  return target.length > 0;
}

export class UptimeChecks {
  #store: Store;
  #probe: Probe;
  #fails = new Map<string, { count: number; since: number }>();
  #last = new Map<string, Result>();

  constructor(store: Store, probe: Probe) {
    this.#store = store;
    this.#probe = probe;
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS sample (monitor TEXT, res INTEGER, at INTEGER, good INTEGER, total INTEGER, ms_sum REAL, ms_count INTEGER, ms_max REAL,
        PRIMARY KEY (monitor, res, at));
      CREATE TABLE IF NOT EXISTS outage (monitor TEXT, start INTEGER, stop INTEGER, reason TEXT, PRIMARY KEY (monitor, start));
    `);
  }

  monitors(): Monitor[] {
    return this.#store.get<Monitor[]>('monitors') ?? [];
  }

  add(monitor: Omit<Monitor, 'id'>): Monitor | undefined {
    const target = monitor.target.trim();
    if (!validTarget(monitor.kind, target) || this.monitors().length >= 200) return;
    const saved = { ...monitor, target, name: monitor.name.trim() || target, id: randomUUID() };
    this.#store.set('monitors', [...this.monitors(), saved]);
    return saved;
  }

  remove(id: string): void {
    this.#store.set('monitors', this.monitors().filter((m) => m.id !== id));
    for (const table of ['sample', 'outage']) this.#store.db.prepare(`DELETE FROM ${table} WHERE monitor = ?`).run(id);
    this.#last.delete(id);
    this.#fails.delete(id);
  }

  async round(now = Math.floor(Date.now() / 1000)): Promise<void> {
    const results = await Promise.all(this.monitors().map(async (m) => [m, await this.#probe(m)] as const));
    const db = this.#store.db;
    db.exec('BEGIN');
    for (const [monitor, result] of results) {
      // Removed while it was being checked.
      if (!result || !this.monitors().some((m) => m.id === monitor.id)) continue;
      this.record(monitor.id, result, now);
    }
    this.#thin(now);
    db.exec('COMMIT');
  }

  record(id: string, result: Result, now: number): void {
    const db = this.#store.db;
    this.#last.set(id, result);
    const ms = result.up ? (result.ms ?? null) : null;
    db.prepare(`INSERT INTO sample VALUES (?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT DO UPDATE SET good = good + excluded.good, total = total + 1,
      ms_sum = ms_sum + excluded.ms_sum, ms_count = ms_count + excluded.ms_count, ms_max = MAX(ms_max, excluded.ms_max)`)
      .run(id, EVERY, now - (now % EVERY), result.up ? 1 : 0, ms ?? 0, ms === null ? 0 : 1, ms ?? 0);
    const open = db.prepare('SELECT start FROM outage WHERE monitor = ? AND stop IS NULL').get(id);
    if (result.up) {
      this.#fails.delete(id);
      if (open) db.prepare('UPDATE outage SET stop = ? WHERE monitor = ? AND stop IS NULL').run(now, id);
      return;
    }
    const fails = this.#fails.get(id) ?? { count: 0, since: now };
    fails.count++;
    this.#fails.set(id, fails);
    if (!open && fails.count >= FAILS) db.prepare('INSERT OR IGNORE INTO outage VALUES (?, ?, NULL, ?)').run(id, fails.since, result.reason ?? '');
  }

  #thin(now: number): void {
    const db = this.#store.db;
    for (const { from, to, after } of ROLLUPS) {
      // Only whole coarse stretches, so that none is moved twice.
      const limit = now - after - ((now - after) % to);
      db.prepare(`INSERT INTO sample SELECT monitor, ${to}, at - at % ${to}, SUM(good), SUM(total), SUM(ms_sum), SUM(ms_count), MAX(ms_max)
        FROM sample WHERE res = ${from} AND at < ? GROUP BY monitor, at - at % ${to}
        ON CONFLICT DO UPDATE SET good = good + excluded.good, total = total + excluded.total,
          ms_sum = ms_sum + excluded.ms_sum, ms_count = ms_count + excluded.ms_count, ms_max = MAX(ms_max, excluded.ms_max)`).run(limit);
      db.prepare(`DELETE FROM sample WHERE res = ${from} AND at < ?`).run(limit);
    }
    db.prepare('DELETE FROM sample WHERE at < ?').run(now - KEEP);
    db.prepare('DELETE FROM outage WHERE stop < ?').run(now - KEEP);
  }

  read(range: Range, now = Math.floor(Date.now() / 1000)): Uptime {
    const { seconds, buckets } = RANGES[range];
    const from = now - seconds;
    const width = seconds / buckets;
    const query = this.#store.db.prepare(`SELECT CAST((at - ?) / ? AS INTEGER) AS i, SUM(good) AS good, SUM(total) AS total,
      SUM(ms_sum) AS sum, SUM(ms_count) AS n, MAX(ms_max) AS max FROM sample WHERE monitor = ? AND at >= ? GROUP BY i`);
    const monitors = this.monitors().map((m): MonitorState => {
      const rows = query.all(from, width, m.id, from) as { i: number; good: number; total: number; sum: number; n: number; max: number }[];
      const filled: MonitorState['buckets'] = Array.from({ length: buckets }, () => ({ up: null, ms: null }));
      for (const r of rows) filled[Math.min(buckets - 1, r.i)] = { up: r.good / r.total, ms: r.n ? Math.round(r.sum / r.n) : null };
      const total = rows.reduce((a, r) => a + r.total, 0);
      const n = rows.reduce((a, r) => a + r.n, 0);
      const last = this.#last.get(m.id);
      return {
        ...m, buckets: filled, up: last?.up, ms: last?.ms,
        percent: total ? (rows.reduce((a, r) => a + r.good, 0) / total) * 100 : undefined,
        average: n ? Math.round(rows.reduce((a, r) => a + r.sum, 0) / n) : undefined,
        slowest: n ? Math.round(Math.max(...rows.map((r) => r.max))) : undefined,
      };
    });
    const names = new Map(monitors.map((m) => [m.id, m.name]));
    const outages = (this.#store.db.prepare('SELECT * FROM outage WHERE stop IS NULL OR stop >= ? ORDER BY start DESC LIMIT 100').all(from) as
      { monitor: string; start: number; stop: number | null; reason: string }[])
      .map((o): Outage => ({ monitor: o.monitor, name: names.get(o.monitor) ?? '', from: o.start, to: o.stop ?? undefined, reason: o.reason }));
    return { from, to: now, monitors, outages };
  }

  attention(): Attention[] {
    const open = new Set((this.#store.db.prepare('SELECT monitor FROM outage WHERE stop IS NULL').all() as { monitor: string }[]).map((o) => o.monitor));
    return this.monitors().filter((m) => open.has(m.id)).map((m) => ({
      id: `down.${m.id}`, level: 'error', title: { t: 'alert.down', name: m.name }, text: { t: 'alert.downText' }, actions: [],
    }));
  }
}
