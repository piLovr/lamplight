import type { Answering, Container, Machine, ServiceList } from '@lamplight/schema';

/** A service that runs here and only lacks what nothing but a person knows. */
export interface Found {
  key: string;
  service: string;
  name: string;
  /** As Lamplight's server reaches it; the browser never calls this. */
  address: string;
  /** The name for its widget: as above, unless several are called that. */
  as: string;
  /** The Docker stack it belongs to, "" for none, and its container; missing if it runs outside of Docker. */
  stack?: string;
  box?: string;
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

interface Candidate extends Found { container: Container }

/** Where an address leads, whatever it is written like. */
const target = (address = '') => {
  const [, host = '', port = ''] = /^(?:\w+:\/\/)?([^/:]*)(?::(\d+))?/.exec(address) ?? [];
  return { host: host.toLowerCase(), port };
};

/** Every running container a widget exists for, and which connection is about which of them. */
export function match(places: Place[], list: ServiceList): { all: Candidate[]; taken: Map<string, Candidate>; sure: Map<string, Candidate> } {
  const all = places.flatMap((place) => place.containers.flatMap((c): Candidate[] => {
    const service = list.available.find((s) => s.id === c.known && s.fields.some((f) => f.id === 'url' || f.id === 'host'));
    if (!service || c.state !== 'running') return [];
    const one = (address: string): Candidate[] => [{
      key: c.key, service: service.id, name: place.name ? `${c.title} (${place.name})` : c.title, as: c.title, address, stack: c.stack, box: c.name, container: c,
    }];
    if (c.appPort) {
      // Without a published port only a shared Docker network is left, by container name.
      const published = c.tcp?.find((p) => p.private === c.appPort)?.public;
      return one(published ? (place.address ? `http://${place.address}:${published}` : '') : place.address === HOST ? `http://${c.name}:${c.appPort}` : '');
    }
    const port = likelyPort(c, service.port);
    if (service.fields.some((f) => f.id === 'host')) {
      // A mail server is asked by name alone; a database needs the port that is published, or its container name.
      const published = c.tcp?.find((p) => p.private === service.port)?.public;
      const address = !service.port ? place.address : published ? `${place.address}:${published}` : place.address === HOST ? c.name : '';
      return one(place.address ? address! : '');
    }
    return one(!port || !place.address ? '' : `http://${place.address}:${port}`);
  }));
  // Several of one name get a name of their own once they are connected.
  const where = (c: Candidate) => places.find((p) => p.containers.includes(c.container))?.name;
  for (const c of all) {
    const same = all.filter((x) => x.name === c.name);
    const mark = same.length < 2 ? '' : c.stack && same.filter((x) => x.stack === c.stack).length === 1 ? c.stack : c.box;
    const extra = [mark, where(c)].filter(Boolean).join(', ');
    c.as = extra ? `${c.container.title} (${extra})` : c.container.title;
  }
  const sure = new Map<string, Candidate>();
  const free = (c: Candidate) => ![...sure.values()].includes(c);
  const same = [
    (a: ReturnType<typeof target>, b: ReturnType<typeof target>) => a.host === b.host && (a.port === b.port || !a.port || !b.port),
    // The same host under another name, such as its address at home.
    (a: ReturnType<typeof target>, b: ReturnType<typeof target>) => !!a.port && a.port === b.port,
  ];
  for (const is of same) {
    for (const c of list.connected) {
      const address = c.address ?? c.host;
      if (!address || sure.has(c.id)) continue;
      const found = all.find((x) => x.service === c.service && x.address && free(x) && is(target(x.address), target(address)));
      if (found) sure.set(c.id, found);
    }
  }
  // A connection that leads somewhere unknown is most likely about the next one. Apps of one's own are all different.
  const taken = new Map(sure);
  for (const c of list.connected) {
    if (c.service === 'app' || taken.has(c.id)) continue;
    const next = all.find((x) => x.service === c.service && !x.container.appPort && ![...taken.values()].includes(x));
    if (next) taken.set(c.id, next);
  }
  return { all, taken, sure };
}

export function found(places: Place[], list: ServiceList): Found[] {
  const { all, taken } = match(places, list);
  const gone = new Set(taken.values());
  return all.filter((c) => !gone.has(c)).map(({ container: _, ...f }) => f);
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
    return [{ key: `port:${a.machine}:${a.port}`, service: service.id, name: machine ? `${service.name} (${machine.name})` : service.name, as: machine ? `${service.name} (${machine.name})` : service.name, address: host ? `${address}:${a.port}` : `http://${address}:${a.port}` }];
  });
}
