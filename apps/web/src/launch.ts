// What the Apps page offers: every page of every machine, as one button each.
import type { AppList, AppPort, Container, Site, State, Text, Widget } from '@lamplight/schema';
import { HOST } from './found.ts';
import { leads } from './proxy.ts';
import type { Box } from './proxy.ts';
import { address, portOf, siteUrl } from './target.ts';

export interface Launcher {
  key: string;
  title: string;
  /** Tells several of one name apart. */
  sub?: string;
  logo?: string;
  color?: string;
  href: string;
  running: boolean;
  /** Shown unless a person decided otherwise. */
  usual: boolean;
}

export interface Section { id: string; name?: string; items: Launcher[] }

/** The port a person wants to see: one with a page, else one with a name of its own. */
export const mainPort = (ports: AppPort[], named: (p: AppPort) => boolean) => ports.find((p) => p.page) ?? ports.find(named) ?? ports[0];

export function launchers(state: Pick<State, 'widgets' | 'sites'>, list: AppList, boxes: Box[], known: Map<string, string>, here: string, say: (text: Text) => string): Section[] {
  const sites = state.sites ?? [];
  const used = new Set<Site>();
  const covered = new Set<Widget>();
  const open = state.widgets.filter((w) => w.open && w.service);
  const sections: Section[] = boxes.map((box) => {
    const items = list.apps.filter((a) => a.machine === box.id).flatMap((a): Launcher[] => {
      const c: Container | undefined = box.containers.find((x) => x.key === a.key);
      const named = (p: AppPort) => sites.some((s) => leads(s, box.id, c, p, known));
      for (const s of sites) if (a.ports.some((p) => leads(s, box.id, c, p, known))) used.add(s);
      const port = mainPort(a.ports, named);
      const host = box.id ? box.address : HOST;
      if (!c || !port || !host) return [];
      // A connected service may have said on which path its page is.
      const own = open.filter((w) => { const url = URL.parse(w.open!)!; return a.ports.some((p) => (portOf(url) === p.port && known.get(url.hostname) === box.id) || (url.hostname === c.name && portOf(url) === p.inner)); });
      own.forEach((w) => covered.add(w));
      const path = own.map((w) => URL.parse(w.open!)!).find((u) => portOf(u) === port.port)?.pathname ?? '/';
      const site = sites.filter((s) => leads(s, box.id, c, port, known)).sort((x, y) => Number(!!y.secure) - Number(!!x.secure))[0];
      const plain = `${port.scheme ?? 'http'}://${host}:${port.port}${path}`;
      return [{
        key: `${box.id}|${a.key}`, title: c.title, sub: c.stack || c.name, logo: c.logo, color: c.color, running: c.state === 'running', usual: !!port.page || !!site,
        href: address(plain, here)!,
      }];
    });
    return { id: box.id, name: box.name, items };
  });
  // What is connected but runs in no container here, such as a router.
  const elsewhere: Launcher[] = [];
  for (const w of open) {
    if (covered.has(w)) continue;
    const href = address(w.open, here)!;
    const url = URL.parse(w.open!)!;
    for (const s of sites) if (s.port === portOf(url) && (s.host === url.hostname || (known.has(url.hostname) && known.get(s.host ?? '') === known.get(url.hostname)))) used.add(s);
    elsewhere.push({ key: `w|${w.id}`, title: say(w.title), sub: url.hostname === HOST ? undefined : url.hostname, logo: w.logo, color: w.color, href, running: true, usual: true });
  }
  for (const s of sites) {
    if (used.has(s) || elsewhere.some((x) => x.href.startsWith(`${siteUrl(s)}/`))) continue;
    const first = s.name.split('.')[0]!;
    elsewhere.push({ key: `s|${s.name}`, title: first.charAt(0).toUpperCase() + first.slice(1), sub: s.name, href: siteUrl(s), running: true, usual: true });
  }
  sections.push({ id: 'elsewhere', items: elsewhere });
  for (const { items } of sections) {
    items.sort((a, b) => a.title.localeCompare(b.title));
    for (const x of items) if (items.filter((y) => y.title === x.title).length < 2) x.sub = undefined;
  }
  return sections.filter((s) => s.items.length);
}
