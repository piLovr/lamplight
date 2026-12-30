import type { Container, ServiceList } from '@lamplight/schema';

/** A service that runs here and only lacks what nothing but a person knows. */
export interface Found {
  key: string;
  service: string;
  name: string;
  /** As Lamplight's server reaches it; the browser never calls this. */
  address: string;
}

/** The machine Lamplight runs on, seen from its container; see compose.yaml. */
export const HOST = 'host.docker.internal';

/** The port the service's interface most likely answers on. */
export function likelyPort(published: number[], usual?: number): number | undefined {
  if (usual && published.includes(usual)) return usual;
  if (published.length === 1) return published[0];
  // Nothing published, as with host networking, or several to choose from.
  return usual ?? published[0];
}

export function found(containers: Container[], list: ServiceList): Found[] {
  const taken = new Map<string, number>();
  for (const c of list.connected) taken.set(c.service, (taken.get(c.service) ?? 0) + 1);
  return containers.flatMap((c) => {
    const service = list.available.find((s) => s.id === c.known && s.fields.some((f) => f.id === 'url'));
    if (!service || c.state !== 'running') return [];
    const already = taken.get(service.id) ?? 0;
    if (already) {
      taken.set(service.id, already - 1);
      return [];
    }
    const port = likelyPort(c.ports, service.port);
    return [{ key: c.key, service: service.id, name: c.title, address: port ? `http://${HOST}:${port}` : '' }];
  });
}
