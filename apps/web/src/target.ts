import type { Container, Widget } from '@lamplight/schema';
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

/** The service's page as this browser reaches it. */
export function address(open: string | undefined, here: string): string | undefined {
  const url = URL.parse(open ?? '');
  if (!url) return;
  // The name Lamplight's container uses for its own host means nothing to a browser.
  if (url.hostname === HOST) url.hostname = here;
  return url.href;
}
