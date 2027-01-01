import type { Answering, Container, Machine, ServiceList } from '@lamplight/schema';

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
export function likelyPort(box: Pick<Container, 'ports' | 'tcp'>, usual?: number): number | undefined {
  // Older agents do not say which ports speak TCP.
  const tcp = box.tcp ?? box.ports.map((port) => ({ private: port, public: port }));
  const match = tcp.find((p) => p.private === usual) ?? tcp.find((p) => p.public === usual);
  if (match) return match.public;
  if (tcp.length === 1) return tcp[0]!.public;
  // Nothing published, as with host networking, or several to choose from.
  return usual ?? tcp[0]?.public;
}

/** This host, or a paired machine. */
export interface Place {
  /** "" for this host. */
  name: string;
  /** How Lamplight's server reaches it; unset if unknown. */
  address?: string;
  containers: Container[];
}

export function found(places: Place[], list: ServiceList): Found[] {
  const taken = new Map<string, number>();
  // Apps of one's own are all different, so they are told apart by where they answer.
  const apps = new Set(list.connected.filter((c) => c.service === 'app').map((c) => c.address));
  for (const c of list.connected) taken.set(c.service, (taken.get(c.service) ?? 0) + 1);
  return places.flatMap((place) => place.containers.flatMap((c) => {
    const service = list.available.find((s) => s.id === c.known && s.fields.some((f) => f.id === 'url' || f.id === 'host'));
    if (!service || c.state !== 'running') return [];
    const name = place.name ? `${c.title} (${place.name})` : c.title;
    if (c.appPort) {
      // Without a published port only a shared Docker network is left, by container name.
      const published = c.tcp?.find((p) => p.private === c.appPort)?.public;
      const address = published
        ? (place.address ? `http://${place.address}:${published}` : '')
        : (place.address === HOST ? `http://${c.name}:${c.appPort}` : '');
      return address && apps.has(address) ? [] : [{ key: c.key, service: service.id, name, address }];
    }
    const already = taken.get(service.id) ?? 0;
    if (already) {
      taken.set(service.id, already - 1);
      return [];
    }
    const port = likelyPort(c, service.port);
    if (service.fields.some((f) => f.id === 'host')) {
      // A mail server is asked by name alone; a database needs the port that is published, or its container name.
      const published = c.tcp?.find((p) => p.private === service.port)?.public;
      const address = !service.port ? place.address : published ? `${place.address}:${published}` : place.address === HOST ? c.name : '';
      return [{ key: c.key, service: service.id, name, address: place.address ? address! : '' }];
    }
    return [{ key: c.key, service: service.id, name, address: !port || !place.address ? '' : `http://${place.address}:${port}` }];
  }));
}

/** This host first, then every machine that reports containers. */
export const places = (local: Container[], machines: Machine[]): Place[] => [
  { name: '', address: HOST, containers: local },
  ...machines.flatMap((m) => (m.tasks ? [{ name: m.name, address: m.address, containers: m.tasks.containers }] : [])),
];

/** What answers on a port although no container there publishes it and nothing connected uses it. */
export function outside(answering: Answering[], local: Container[], machines: Machine[], list: ServiceList): Found[] {
  return answering.flatMap((a) => {
    const machine = machines.find((m) => m.id === a.machine);
    const service = list.available.find((s) => s.id === a.service);
    const address = a.machine ? machine?.address : HOST;
    const containers = a.machine ? machine?.tasks?.containers ?? [] : local;
    if (!service || !address || containers.some((c) => c.known === a.service || c.ports.includes(a.port) || c.tcp?.some((p) => p.public === a.port))) return [];
    if (list.connected.some((c) => c.service === a.service)) return [];
    const host = service.fields.some((f) => f.id === 'host');
    return [{ key: `port:${a.machine}:${a.port}`, service: service.id, name: machine ? `${service.name} (${machine.name})` : service.name, address: host ? `${address}:${a.port}` : `http://${address}:${a.port}` }];
  });
}
