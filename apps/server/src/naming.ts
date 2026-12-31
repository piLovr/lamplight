// Fixed rules for name, icon, color and group. The first hit wins:
// what you entered, the container's label, the catalog, the image or container.
import type { Container, Override, RawContainer } from '@lamplight/schema';
import { findService, logoUrl, repository } from './catalog.ts';
import type { Service } from './catalog.ts';
import type { Library } from './library.ts';

const GREY = '#c4c9d4';
/** Images that say how something runs, not what it is. */
const GENERIC = new Set(['python', 'node', 'alpine', 'debian', 'ubuntu', 'nginx', 'httpd', 'php']);

export function humanize(s: string): string {
  const text = s.replace(/[_.-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const words = (s: string) => s.split(/[^A-Za-z0-9]+/).filter(Boolean);
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const keyOf = (c: RawContainer, host = 'local') =>
  c.project && c.service ? `${host}/${c.project}/${c.service}` : `${host}//${c.name}`;

export function resolve(
  raw: RawContainer[], catalog: Service[], overrides: Record<string, Override>, history: Map<string, number[]> = new Map(),
  library?: Library,
  host?: string,
): Container[] {
  const found = raw.map((c) => {
    const service = findService(catalog, c.image, c.name);
    // Docker names an image only by its digest once its tag has moved on to a newer one.
    const unnamed = c.image.startsWith('sha256:');
    const image = unnamed ? '' : repository(c.image).split('/').at(-1)!;
    const fallback = unnamed ? (c.service || c.name) : GENERIC.has(image) ? c.name : image;
    const label = c.labels['lamplight.name'];
    const title = label || service?.name || humanize(fallback);
    const nameFrom: Container['nameFrom'] = label ? 'label' : service ? 'catalog' : unnamed || GENERIC.has(image) ? 'container' : 'image';
    return { c, service, title, nameFrom };
  });

  // Two containers of one stack with the same name get what tells them apart.
  const titles = found.map(({ c, title }, i) => {
    const twins = found.filter((o, j) => j !== i && o.c.project === c.project && o.title === title);
    if (!twins.length || !c.project) return title;
    const common = new Set([...words(c.project), ...words(title), ...words(repository(c.image).split('/').at(-1)!)].map(plain));
    const own = words(c.name).filter((w) => !common.has(plain(w)) && !/^\d+$/.test(w) && !twins.every((t) => words(t.c.name).includes(w)));
    return own.length ? `${title} ${own.join(' ')}` : title;
  });

  return found.map(({ c, service, nameFrom }, i) => {
    const key = keyOf(c, host);
    const mine = overrides[key] ?? {};
    const icon = mine.icon ?? c.labels['lamplight.icon'];
    const iconService = icon === 'letter' ? undefined : (catalog.find((s) => s.id === icon) ?? service);
    const image = repository(c.image).split('/').at(-1)!;
    // Chosen from the library, else from the catalog, else by the image's name.
    const logo = icon === 'letter' ? undefined
      : (library?.url(icon) ?? logoUrl(iconService) ?? (GENERIC.has(image) ? undefined : library?.brandFor(image)));
    const { labels, project, service: _composeService, ...rest } = c;
    const port = Number(labels['lamplight.port']);
    const appPort = !service && Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
    return {
      ...rest,
      key,
      title: mine.name || titles[i]!,
      stack: project,
      group: mine.group ?? labels['lamplight.group'] ?? (project ? humanize(project) : ''),
      kind: service?.kind ?? 'other',
      color: mine.color ?? iconService?.color ?? service?.color ?? GREY,
      logo,
      nameFrom: mine.name ? 'you' : nameFrom,
      known: service?.id ?? (appPort ? 'app' : undefined),
      appPort,
      history: history.get(c.id) ?? [],
    };
  });
}
