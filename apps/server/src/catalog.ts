// The services Lamplight knows, one folder each. See services/README.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Service {
  id: string;
  name: string;
  kind: string;
  color: string;
  images: string[];
  containerHint?: string;
  /** The port its interface usually listens on. */
  port?: number;
  /** The logo is mostly black and needs a light ground. */
  darkLogo?: boolean;
  /** File name of the logo inside the folder. */
  logo?: string;
}

export function loadCatalog(dir: string): Service[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'service.json')))
    .map((e) => ({
      ...(JSON.parse(readFileSync(join(dir, e.name, 'service.json'), 'utf8')) as Omit<Service, 'id' | 'logo'>),
      id: e.name,
      logo: ['logo.svg', 'logo.png'].find((f) => existsSync(join(dir, e.name, f))),
    }));
}

export const logoUrl = (s: Service | undefined) => (s?.logo ? `/logos/${s.id}${s.darkLogo ? '#dark' : ''}` : undefined);

/** "docker.io/library/redis:8@sha256:…" becomes "redis". */
export function repository(image: string): string {
  return image.split('@')[0]!.replace(/:[^/:]*$/, '').replace(/^docker\.io\//, '').replace(/^library\//, '');
}

export function findService(catalog: Service[], image: string, containerName: string): Service | undefined {
  const repo = repository(image);
  const last = repo.split('/').at(-1)!;
  const matches = catalog.filter(
    (s) =>
      s.images.some((p) => (p.includes('/') ? repo === p || repo.endsWith(`/${p}`) : last === p)) &&
      (!s.containerHint || containerName.includes(s.containerHint)),
  );
  return matches.find((s) => s.containerHint) ?? matches[0];
}
