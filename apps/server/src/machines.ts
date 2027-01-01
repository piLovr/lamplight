// Further machines: a rented server, a PC. Each pairs once with a short-lived
// code and from then on has a token of its own.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { AgentReport, Attention, ContainerAction, Limit, Machine, MachineKind, Row, Widget } from '@lamplight/schema';
import type { Service } from './catalog.ts';
import { cpuGauge, gauge, gigabytes, networkGauge, ramGauge, running, t, temperatureGauge } from './gauges.ts';
import { topRows } from './host.ts';
import { Hub } from './hub.ts';
import type { Library } from './library.ts';
import type { Store } from './store.ts';

export const CODE_MINUTES = 10;
const CODE_LENGTH = 8;
/** Without look-alikes such as 0 and O. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_WRONG = 20;
const MAX_MACHINES = 20;
const OFFLINE = 150_000;

interface Saved {
  id: string;
  name: string;
  kind: MachineKind;
  /** SHA-256 of the token; the token itself is never kept. */
  hash: string;
}

interface Traffic {
  month: string;
  bytes: number;
}

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

export class Machines {
  #store: Store;
  #catalog: Service[];
  #library?: Library;
  #hubs = new Map<string, Hub>();
  #last = new Map<string, { at: number; report: AgentReport; address?: string }>();
  #traffic = new Map<string, Traffic & { saved: number }>();
  #codes = new Map<string, number>();
  #wrong = 0;
  #watchers = 0;
  #unwatch = new Map<string, (() => void)[]>();

  constructor(store: Store, catalog: Service[], library?: Library) {
    this.#store = store;
    this.#catalog = catalog;
    this.#library = library;
  }

  #saved(): Saved[] {
    return this.#store.get<Saved[]>('machines') ?? [];
  }

  /** A new code for one machine, shown to the person who is logged in. */
  code(now = Date.now()): string {
    for (const [code, until] of this.#codes) if (until < now) this.#codes.delete(code);
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    this.#codes.set(code, now + CODE_MINUTES * 60_000);
    this.#wrong = 0;
    return code;
  }

  pair(code: string, name: string, kind: MachineKind, now = Date.now()): string | undefined {
    const key = code.trim().toUpperCase();
    const until = this.#codes.get(key);
    if (!until || until < now || this.#saved().length >= MAX_MACHINES) {
      // Guessing ends every open code.
      if (++this.#wrong >= MAX_WRONG) this.#codes.clear();
      return;
    }
    this.#codes.delete(key);
    const token = randomBytes(32).toString('base64url');
    this.#store.set('machines', [...this.#saved(), { id: randomUUID(), name: name.trim() || kind, kind, hash: hashOf(token) }]);
    return token;
  }

  find(token: string): string | undefined {
    if (!token) return;
    const hash = hashOf(token);
    return this.#saved().find((m) => m.hash === hash)?.id;
  }

  remove(id: string): void {
    this.#store.set('machines', this.#saved().filter((m) => m.id !== id));
    this.#unwatch.get(id)?.forEach((done) => done());
    this.#hubs.get(id)?.close();
    for (const map of [this.#hubs, this.#last, this.#unwatch, this.#traffic]) map.delete(id);
    this.#store.set(`traffic.${id}`, undefined);
  }

  rename(id: string, name: string): boolean {
    const all = this.#saved();
    const machine = all.find((m) => m.id === id);
    if (!machine) return false;
    machine.name = name;
    this.#store.set('machines', all);
    return true;
  }

  hub(id: string): Hub {
    let hub = this.#hubs.get(id);
    if (!hub) {
      this.#hubs.set(id, (hub = new Hub(this.#store, this.#catalog, this.#library, id)));
      this.#unwatch.set(id, Array.from({ length: this.#watchers }, () => hub!.watch()));
    }
    return hub;
  }

  report(id: string, report: AgentReport, now = Date.now(), from = ''): void {
    this.hub(id).report(report, now);
    const before = this.#last.get(id)?.at ?? now;
    if (report.system) this.#count(id, report.system.net * Math.min(OFFLINE, now - before) / 1000, now);
    this.#last.set(id, { at: now, report, address: reachable(from) });
  }

  /** Adds up what went through the network this month. Saved every few minutes, since a disk has better things to do. */
  #count(id: string, bytes: number, now: number): void {
    const month = new Date(now).toISOString().slice(0, 7);
    let traffic = this.#traffic.get(id) ?? { ...(this.#store.get<Traffic>(`traffic.${id}`) ?? { month, bytes: 0 }), saved: now };
    if (traffic.month !== month) traffic = { month, bytes: 0, saved: 0 };
    traffic.bytes += bytes;
    if (now - traffic.saved > 300_000) {
      traffic.saved = now;
      this.#store.set(`traffic.${id}`, { month, bytes: Math.round(traffic.bytes) });
    }
    this.#traffic.set(id, traffic);
  }

  /** Someone has the page open. */
  watch(): () => void {
    this.#watchers++;
    for (const [id, hub] of this.#hubs) this.#unwatch.get(id)!.push(hub.watch());
    return () => {
      this.#watchers--;
      for (const done of this.#unwatch.values()) done.pop()?.();
    };
  }

  /** The machine a container runs on, asked to do something with it. */
  command(id: string, action: ContainerAction): boolean {
    return [...this.#hubs.values()].some((hub) => hub.command(id, action));
  }

  close(): void {
    for (const hub of this.#hubs.values()) hub.close();
  }

  list(now = Date.now()): Machine[] {
    return this.#saved().map(({ id, name, kind }) => {
      const last = this.#last.get(id);
      const online = !!last && now - last.at < OFFLINE;
      const tasks = online ? this.#hubs.get(id)?.tasks(now) : undefined;
      return {
        id, name, kind, online, seen: last?.at, address: last?.address,
        system: online ? last.report.system : undefined,
        tasks: tasks?.containers.length || tasks?.programs?.length ? tasks : undefined,
      };
    });
  }

  /** The newest value of every window, whichever PC measured it. */
  limits(): Limit[] {
    const newest = new Map<string, Limit>();
    for (const { report } of this.#last.values()) {
      for (const limit of report.limits ?? []) {
        const key = `${limit.tool}|${limit.window}`;
        if (limit.at >= (newest.get(key)?.at ?? 0)) newest.set(key, limit);
      }
    }
    return [...newest.values()].sort((a, b) => a.tool.localeCompare(b.tool) || a.window - b.window);
  }

  attention(now = Date.now()): Attention[] {
    // A PC is switched off all the time; a server should not be.
    return this.list(now)
      .filter((m) => m.kind === 'server' && m.seen && !m.online)
      .map((m): Attention => ({ id: `machine.${m.id}`, level: 'error', title: t('alert.machine', { name: m.name }), text: t('alert.machineText'), actions: [] }))
      .concat(this.list(now).flatMap((m) => (m.tasks?.containers ?? []).filter((c) => c.unhealthy).map((c): Attention => ({
        id: c.id, level: 'error', title: t('alert.notResponding', { name: `${c.title} (${m.name})` }), text: t('alert.failsHealth'), container: c.key,
        actions: [{ id: `restart:${c.id}`, label: t('action.restart') }],
      }))));
  }

  widgets(now = Date.now()): Widget[] {
    const out = this.list(now).map((m) => machineWidget(m, this.#traffic.get(m.id)?.bytes));
    const limits = this.limits();
    if (limits.length) out.push(limitsWidget(limits, now));
    return out;
  }
}

/**
 * The address a machine calls from is how Lamplight reaches it, unless Docker
 * put its own in between.
 */
export function reachable(from: string): string | undefined {
  const ip = from.replace(/^::ffff:/, '');
  if (!ip || ip === '::1' || /^(127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) return;
  return ip.includes(':') ? `[${ip}]` : ip;
}

export function machineWidget(m: Machine, traffic?: number): Widget {
  const s = m.system;
  const root = s?.disks.find((d) => d.total);
  const gauges = s && [
    cpuGauge(s.cpu), ...(s.memory ? [ramGauge(s.used, s.memory)] : []),
    ...(s.gpu !== undefined ? [gauge('gauge.gpu', String(Math.round(s.gpu)), '%', s.gpu / 100)] : []),
    ...(s.temperature ? [temperatureGauge(s.temperature)] : []),
    ...(m.kind === 'server' && root ? [gauge('gauge.disk', String(Math.round((root.used / root.total) * 100)), '%', root.used / root.total)] : []),
    // Most rented servers come with a few terabytes a month, so the bar ends at ten.
    m.kind === 'server' && traffic !== undefined ? gauge('gauge.traffic', (traffic / 1e12 >= 0.1 ? traffic / 1e12 : traffic / 1e9).toFixed(1), traffic / 1e12 >= 0.1 ? 'TB' : 'GB', traffic / 1e13) : networkGauge(s.net),
  ].slice(0, 4);
  const up = running(s);
  return {
    id: `machine.${m.id}`, title: m.name, color: '#b9c7d6', active: !!s && s.cpu > 50, size: 'w', sizes: ['s', 'w', 'l', 'x'],
    ...(!m.online && m.kind === 'server' && m.seen ? { level: 'error' as const } : {}),
    views: [
      {
        id: 'system', label: t('view.system'),
        body: gauges
          ? { type: 'system' as const, bays: [], gauges, foot: s.os ?? up ?? '' }
          : { type: 'list' as const, sub: t(m.seen ? 'machine.off' : 'machine.waiting'), rows: [] },
      },
      ...(m.tasks ? [{ id: 'top', label: t('view.top'), body: { type: 'list' as const, rows: topRows(m.tasks) } }] : []),
      ...(s?.disks.length ? [{
        id: 'disks', label: t('view.disks'),
        body: {
          type: 'list' as const, number: gigabytes(s.disks.reduce((n, d) => n + d.total - d.used, 0)), sub: t('host.free'),
          rows: s.disks.map((d) => ({ title: d.path, value: `${gigabytes(d.used)} / ${gigabytes(d.total)}`, progress: d.total ? d.used / d.total : 0 })),
        },
      }] : []),
    ],
  };
}

export function limitsWidget(limits: Limit[], now = Date.now()): Widget {
  const rows: Row[] = limits.map((l) => {
    // A window that has reset since it was measured is empty again.
    const over = l.resets > 0 && l.resets * 1000 <= now;
    const percent = over ? 0 : l.percent;
    const age = now / 1000 - l.at;
    return {
      title: t(l.window >= 40_000 ? 'limit.ofMonth' : l.window >= 10_000 ? 'limit.ofWeek' : 'limit.ofShort', { tool: l.tool, count: Math.round(l.window / (l.window >= 1440 ? 1440 : 60)) }),
      value: !over && l.resets ? t('limit.resets', { percent: Math.round(percent), when: { at: l.resets * 1000 } }) : `${Math.round(percent)}%`, progress: Math.min(1, percent / 100),
      ...(age > 3600 ? { detail: t('limit.old', { hours: Math.round(age / 3600) }) } : {}),
    };
  });
  const worst = rows.reduce((a, b) => (b.progress! > a.progress! ? b : a));
  return {
    id: 'limits', title: t('widget.limits'), color: '#f7a974', active: false, size: 'w', sizes: ['s', 'w', 'l', 'x'],
    ...(worst.progress! >= 0.9 ? { level: 'warning' as const } : {}),
    views: [{ id: 'limits', label: t('view.status'), body: { type: 'list', number: `${Math.round(worst.progress! * 100)}%`, sub: worst.title, rows, brief: true } }],
  };
}
