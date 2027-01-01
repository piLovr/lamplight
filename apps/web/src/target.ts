import type { Container, Site, Widget } from '@lamplight/schema';
import { HOST } from './found.ts';

/** The container behind a connected widget. */
export function behind(widget: Widget, containers: Container[]): Container | undefined {
  if (!widget.service) return;
  const port = Number(URL.parse(widget.open ?? '')?.port);
  const same = containers.filter((c) => c.known === widget.service);
  // An app of one's own is known by its port alone.
  if (!same.length) return port ? containers.find((c) => !c.known && c.ports.includes(port)) : undefined;
  return same.find((c) => c.ports.includes(port)) ?? same[0];
}

/** The public names, and which machine each address means. */
interface Names {
  sites: Site[];
  known: Map<string, string>;
  /** This host's address, where the browser's own is one of the public names. */
  here?: string;
}
let names: Names | undefined;

/** Set before anything is drawn, like the language. Without names, links lead to address and port. */
export const setNames = (next?: Names) => void (names = next);

export const portOf = (url: URL) => Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
export const siteUrl = (s: Pick<Site, 'name' | 'secure'>) => `${s.secure === false ? 'http' : 'https'}://${s.name}`;

/** The public names that lead where an address does. */
export function sitesFor(open: string | undefined, sites: Site[], known: Map<string, string>): Site[] {
  const url = URL.parse(open ?? '');
  if (!url) return [];
  const machine = known.get(url.hostname);
  return sites.filter((s) => s.port === portOf(url) && (s.host === url.hostname || (machine !== undefined && known.get(s.host?.toLowerCase() ?? '') === machine)))
    .sort((a, b) => Number(!!b.secure) - Number(!!a.secure));
}

/** The service's page as this browser reaches it. `site` is a name a person chose, "" for none. */
export function address(open: string | undefined, here: string, site?: string): string | undefined {
  const url = URL.parse(open ?? '');
  if (!url) return site ? `https://${site}` : undefined;
  const found = site === '' ? undefined : site ? (names?.sites.find((s) => s.name === site) ?? { name: site, secure: true }) : names && sitesFor(open, names.sites, names.known)[0];
  if (found) return `${siteUrl(found)}${url.pathname}${url.search}${url.hash}`;
  // The name Lamplight's container uses for its own host means nothing to a browser.
  if (url.hostname === HOST) url.hostname = names?.here || here;
  return url.href;
}
