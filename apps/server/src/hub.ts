// What the agent reported, and what it is asked to do.
import type { AgentCommand, AgentReport, ContainerAction, Override, Tasks } from '@lamplight/schema';
import { logoUrl } from './catalog.ts';
import type { Service } from './catalog.ts';
import type { Library } from './library.ts';
import { resolve } from './naming.ts';
import type { Store } from './store.ts';

const HISTORY = 150; // five minutes at one report every two seconds
/** An agent that was silent this long counts as gone. */
const STALE = 150_000;

export class Hub {
  #store: Store;
  #catalog: Service[];
  #library?: Library;
  #report?: AgentReport;
  #at = 0;
  #history = new Map<string, number[]>();
  #commands: AgentCommand[] = [];
  #wake = new Set<() => void>();
  #watchers = 0;
  #looked = 0;

  /** Tells the containers of one machine from those of another. */
  #host?: string;

  constructor(store: Store, catalog: Service[], library?: Library, host?: string) {
    this.#host = host;
    this.#library = library;
    this.#store = store;
    this.#catalog = catalog;
  }

  report(report: AgentReport, now = Date.now()): void {
    this.#report = report;
    this.#at = now;
    const history = new Map<string, number[]>();
    for (const c of report.containers) history.set(c.id, [...(this.#history.get(c.id) ?? []), c.cpu].slice(-HISTORY));
    this.#history = history;
  }

  tasks(now = Date.now()): Tasks | undefined {
    if (!this.#report || now - this.#at > STALE) return undefined;
    return {
      cpus: this.#report.cpus,
      memory: this.#report.memory,
      system: this.#report.system,
      checked: this.#report.checked,
      programs: this.#report.processes,
      containers: resolve(this.#report.containers, this.#catalog, this.overrides(), this.#history, this.#library, this.#host),
      library: this.#catalog.filter((s) => s.logo).map((s) => ({ id: s.id, name: s.name, logo: logoUrl(s)! })),
    };
  }

  overrides(): Record<string, Override> {
    return this.#store.get<Record<string, Override>>('overrides') ?? {};
  }

  /** `null` removes what was set before. */
  change(changes: Record<string, { [K in keyof Override]?: string | null }>): void {
    const all = this.overrides();
    for (const [key, change] of Object.entries(changes)) {
      const next: Record<string, string> = { ...all[key] } as Record<string, string>;
      for (const [field, value] of Object.entries(change)) {
        if (value === null || (value === '' && field !== 'group')) delete next[field];
        else next[field] = value!;
      }
      if (Object.keys(next).length) all[key] = next;
      else delete all[key];
    }
    this.#store.set('overrides', all);
  }

  /** Only containers the agent itself reported can be addressed. */
  command(id: string, action: ContainerAction): boolean {
    if (!this.#report?.containers.some((c) => c.id === id)) return false;
    this.#commands.push({ id, action });
    this.#notify();
    return true;
  }

  /** Asks for newer images; the answer comes with a later report. */
  look(now = Date.now()): boolean {
    if (!this.#report) return false;
    this.#looked = now;
    this.#commands.push({ action: 'updates', id: '' });
    this.#notify();
    return true;
  }

  /** Whether the last look is so long ago that it is time for another. */
  outdated(now = Date.now()): boolean {
    return !!this.#report && now - Math.max(this.#looked, this.#report.checked ?? 0) > 12 * 3_600_000;
  }

  #notify(): void {
    for (const wake of this.#wake) wake();
  }

  /** Someone has the page open; the agent then reports more often. */
  watch(): () => void {
    this.#watchers++;
    this.#notify();
    return () => {
      this.#watchers--;
      this.#notify();
    };
  }

  /** Answers the agent at once if there is something new, otherwise after `wait`. */
  async poll(seen: boolean, wait: number): Promise<{ watched: boolean; commands: AgentCommand[] }> {
    if (!this.#commands.length && this.#watchers > 0 === seen) {
      await new Promise<void>((done) => {
        const wake = () => {
          clearTimeout(timer);
          this.#wake.delete(wake);
          done();
        };
        const timer = setTimeout(wake, wait);
        this.#wake.add(wake);
      });
    }
    return { watched: this.#watchers > 0, commands: this.#commands.splice(0) };
  }

  close(): void {
    this.#notify();
  }
}
