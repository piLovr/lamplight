import type { ServiceList } from '@lamplight/schema';
import { HOST } from './found.ts';
import type { Place } from './found.ts';

/** What can be said about a typed port or address: from the containers, not by scanning. */
export function detect(typed: string, places: Place[], list: ServiceList): { address: string; service?: string; name?: string } {
  const text = typed.trim();
  const bare = /^\d{1,5}$/.test(text);
  const url = URL.parse(bare ? `http://${HOST}:${text}` : /^https?:\/\//i.test(text) ? text : `http://${text}`);
  if (!url) return { address: text };
  const address = url.href.replace(/\/$/, '');
  const port = Number(url.port);
  for (const place of places) {
    if (!bare && place.address !== url.hostname) continue;
    const box = place.containers.find((c) => c.ports.includes(port));
    const service = box && list.available.find((s) => s.id === box.known);
    if (service) {
      return { address: bare && place.address ? `http://${place.address}:${port}` : address, service: service.id, name: box!.title };
    }
  }
  // A port that is a service's usual one.
  const usual = port ? list.available.filter((s) => s.port === port) : [];
  return usual.length === 1 ? { address, service: usual[0]!.id, name: usual[0]!.name } : { address };
}
