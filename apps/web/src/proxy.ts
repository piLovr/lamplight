// Public names: which one leads to which container, and what a new one is called.
import type { Container, Machine, ProxyState, ProxyTemplate, Site } from '@lamplight/schema';
import { HOST } from './found.ts';

/** A machine with its containers; "" is the one Lamplight runs on. */
export interface Box {
  id: string;
  name: string;
  address?: string;
  containers: Container[];
}

export const boxes = (local: Container[], machines: Machine[], hostName: string): Box[] => [
  { id: '', name: hostName, containers: local },
  ...machines.map((m) => ({ id: m.id, name: m.name, address: m.address, containers: m.tasks?.containers ?? [] })),
];

const portsOf = (c: Container) => [...c.ports, ...(c.tcp ?? []).map((p) => p.public)];

/**
 * Which machine each address in the proxy means. One machine has several, such
 * as at home and in a VPN, so an address nobody entered is told by its ports:
 * at least two of them, and half of all that lead there, must be a machine's.
 */
export function addresses(sites: Site[], all: Box[], entered: Record<string, string> = {}, here = ''): Map<string, string> {
  const known = new Map<string, string>([[HOST, '']]);
  const names = new Set(sites.map((s) => s.name));
  if (here && !names.has(here) && !/^(localhost|127\.|\[)/.test(here)) known.set(here, '');
  for (const b of all) if (b.address) known.set(b.address, b.id);
  for (const [id, address] of Object.entries(entered)) if (address) known.set(address.toLowerCase(), id);
  for (const host of new Set(sites.flatMap((s) => s.host?.toLowerCase() ?? []))) {
    if (known.has(host)) continue;
    const led = new Set(sites.filter((s) => s.host?.toLowerCase() === host).map((s) => s.port));
    const fits = all.map((b) => {
      const open = new Set(b.containers.flatMap(portsOf));
      return { id: b.id, n: [...led].filter((p) => open.has(p)).length };
    }).sort((a, b) => b.n - a.n);
    const [first, second] = fits;
    if (first && first.n >= 2 && first.n * 2 >= led.size && first.n > (second?.n ?? 0)) known.set(host, first.id);
  }
  return known;
}

/** How the proxy reaches a machine: as entered, else as most of its names already do. */
export function usualHost(id: string, sites: Site[], known: Map<string, string>, entered: Record<string, string> = {}, address = ''): string {
  if (entered[id]) return entered[id];
  const count = new Map<string, number>();
  for (const s of sites) if (s.host && known.get(s.host.toLowerCase()) === id) count.set(s.host, (count.get(s.host) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? address;
}

/** Whether a name leads to this port of this container. */
export const leads = (s: Pick<Site, 'host' | 'port'>, machine: string, c: Pick<Container, 'name'> | undefined, port: { port: number; inner: number }, known: Map<string, string>) =>
  (known.get(s.host?.toLowerCase() ?? '') === machine && s.port === port.port)
  // By container name, where the two share a Docker network.
  || (!!c && s.host === c.name && s.port === port.inner);

/** A title as part of a host name. */
export const slug = (text: string) =>
  text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 63).replace(/^-+|-+$/g, '');

export interface Wish { key: string; title: string; stack: string; box: string; machine: string; port: number }

/** One name for each, all different: two of one kind are told apart by their stack, then by their container. */
export function propose(list: Wish[], template: Pick<ProxyTemplate, 'pattern' | 'domain'>, taken: Set<string> = new Set()): Map<string, string> {
  const write = (w: Wish, name: string) =>
    template.pattern.replace(/\{(\w+)\}/g, (_, k: string) => ({ name, domain: template.domain, stack: slug(w.stack), machine: slug(w.machine), port: String(w.port) })[k] ?? '')
      .toLowerCase().replace(/\.{2,}/g, '.').replace(/-+(?=\.|$)|(?<=^|\.)-+/g, '').replace(/^\.+|\.+$/g, '');
  const ways = [
    (w: Wish) => slug(w.title), (w: Wish) => slug(`${w.title} ${w.stack}`), (w: Wish) => slug(w.box), (w: Wish) => slug(`${w.box} ${w.machine}`),
  ];
  const out = new Map<string, string>();
  const used = new Set(taken);
  let left = list;
  for (const way of ways) {
    const tried = left.map((w) => ({ w, name: write(w, way(w)) }));
    left = [];
    for (const { w, name } of tried) {
      if (used.has(name) || tried.filter((x) => x.name === name).length > 1) left.push(w);
      else out.set(w.key, name);
    }
    for (const name of out.values()) used.add(name);
  }
  // Nothing tells them apart, so the person has to.
  for (const w of left) out.set(w.key, write(w, slug(w.title)));
  return out;
}

export const validName = (name: string) => name.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(name);

/** A "*" stands for exactly one part of a name. */
export const covers = (pattern: string, name: string) => pattern === name || (pattern.startsWith('*.') && name.slice(name.indexOf('.') + 1) === pattern.slice(2));

/** The id of the certificate for a name, "" for none. */
export const certificateFor = (name: string, chosen: string, all: ProxyState['certificates']) =>
  chosen === 'auto' ? (all.find((c) => c.names.some((n) => covers(n, name)))?.id ?? '') : all.some((c) => c.id === chosen) ? chosen : '';

/** The domain most names here already have, else one a certificate is for. */
export function likelyDomain(proxy: Pick<ProxyState, 'routes' | 'certificates'>): string {
  const count = new Map<string, number>();
  for (const name of proxy.routes.flatMap((r) => r.names)) {
    const rest = name.slice(name.indexOf('.') + 1);
    if (rest.includes('.')) count.set(rest, (count.get(rest) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? proxy.certificates.flatMap((c) => c.names).find((n) => n.startsWith('*.'))?.slice(2) ?? '';
}
