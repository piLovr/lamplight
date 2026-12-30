// Further machines: a rented server, a PC. Each pairs once with a short-lived
// code and from then on has a token of its own.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { AgentReport, Attention, ContainerAction, Limit, Machine, MachineKind, Row, Text, Widget } from '@lamplight/schema';
import type { Service } from './catalog.ts';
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

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const t = (key: string, params: Record<string, string | number> = {}): Text => ({ t: key, ...params });

export class Machines {
  #store: Store;
  #catalog: Service[];
  #library?: Library;
  #hubs = new Map<string, Hub>();
  #last = new Map<string, { at: number; report: AgentReport; address?: string }>();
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
    for (const map of [this.#hubs, this.#last, this.#unwatch]) map.delete(id);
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
    this.#last.set(id, { at: now, report, address: reachable(from) });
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
        id: c.id, level: 'error', title: t('alert.notResponding', { name: `${c.title} (${m.name})` }), text: t('alert.failsHealth'), actions: [],
      }))));
  }

  widgets(now = Date.now()): Widget[] {
    const out = this.list(now).map((m) => machineWidget(m));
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

const gigabytes = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`);

export function machineWidget(m: Machine): Widget {
  const rows: Row[] = [];
  const s = m.system;
  if (s) {
    if (s.memory) rows.push({ title: t('machine.memory'), value: `${gigabytes(s.used)} / ${gigabytes(s.memory)}`, progress: s.used / s.memory });
    for (const d of s.disks) if (d.total) rows.push({ title: d.path, value: `${Math.round((d.used / d.total) * 100)}%`, progress: d.used / d.total });
    rows.push({ title: t('machine.network'), value: `${((s.net * 8) / 1e6).toFixed(1)} Mbit/s` });
  }
  return {
    id: `machine.${m.id}`, title: m.name, color: '#b9c7d6', active: !!s && s.cpu > 50, size: 'w', sizes: ['s', 'w', 'l', 'x'],
    ...(!m.online && m.kind === 'server' && m.seen ? { level: 'error' as const } : {}),
    views: [
      {
        id: 'system', label: t('view.system'),
        body: s
          ? { type: 'list' as const, number: `${Math.round(s.cpu)}%`, sub: t('machine.cpu'), rows }
          : { type: 'list' as const, sub: t(m.seen ? 'machine.off' : 'machine.waiting'), rows },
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

/** "in 3 h" rather than a clock time: the server does not know the viewer's time zone. */
function until(seconds: number): Text {
  if (seconds >= 2 * 86_400) return t('limit.inDays', { count: Math.round(seconds / 86_400) });
  if (seconds >= 3600) return t('limit.inHours', { count: Math.round(seconds / 3600) });
  return t('limit.inMinutes', { count: Math.max(1, Math.round(seconds / 60)) });
}

export function limitsWidget(limits: Limit[], now = Date.now()): Widget {
  const rows: Row[] = limits.map((l) => {
    // A window that has reset since it was measured is empty again.
    const over = l.resets > 0 && l.resets * 1000 <= now;
    const percent = over ? 0 : l.percent;
    const age = now / 1000 - l.at;
    return {
      title: t(l.window >= 40_000 ? 'limit.ofMonth' : l.window >= 10_000 ? 'limit.ofWeek' : 'limit.ofShort', { tool: l.tool, count: Math.round(l.window / (l.window >= 1440 ? 1440 : 60)) }),
      value: `${Math.round(percent)}%`, progress: Math.min(1, percent / 100),
      ...(age > 3600 ? { detail: t('limit.old', { hours: Math.round(age / 3600) }) } : !over && l.resets ? { detail: until(l.resets - now / 1000) } : {}),
    };
  });
  const worst = rows.reduce((a, b) => (b.progress! > a.progress! ? b : a));
  return {
    id: 'limits', title: t('widget.limits'), color: '#f7a974', active: false, size: 'w', sizes: ['s', 'w', 'l', 'x'],
    ...(worst.progress! >= 0.9 ? { level: 'warning' as const } : {}),
    views: [{ id: 'limits', label: t('view.status'), body: { type: 'list', number: worst.value, sub: worst.title, rows } }],
  };
}
