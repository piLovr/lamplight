// The big icon libraries shipped with the image, and pictures a person added.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const SETS = ['brand', 'mdi', 'own'] as const;
export type IconSet = (typeof SETS)[number];

export const MAX_PICTURE = 512 * 1024;
const TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' };
/** Anything that runs, or that loads from elsewhere. */
const UNSAFE = /<script|<foreignObject|<!ENTITY|javascript:|\son\w+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)|@import|url\(\s*["']?(?:https?:|\/\/)/i;

/** What kind of picture this is, judged by its content. */
export function pictureType(data: Buffer): 'svg' | 'png' | 'webp' | undefined {
  if (!data.length || data.length > MAX_PICTURE) return;
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  const text = data.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  return text.startsWith('<') && /<svg[\s>]/.test(text) && !UNSAFE.test(text) ? 'svg' : undefined;
}

export const mdiFolder = () => join(dirname(createRequire(import.meta.url).resolve('@mdi/svg/package.json')), 'svg');

export class Library {
  #dirs: Record<IconSet, string | undefined>;
  /** File names by icon name, read once for the shipped sets. */
  #shipped = new Map<IconSet, Map<string, string>>();

  constructor(dirs: { brand?: string; mdi?: string; own?: string }) {
    this.#dirs = { brand: dirs.brand, mdi: dirs.mdi, own: dirs.own };
  }

  #files(set: IconSet): Map<string, string> {
    const known = this.#shipped.get(set);
    if (known) return known;
    const dir = this.#dirs[set];
    const found = new Map<string, string>();
    for (const file of dir && existsSync(dir) ? readdirSync(dir).sort() : []) {
      const match = /^([a-z0-9][a-z0-9._-]*)\.(svg|png|webp)$/i.exec(file);
      // A shipped icon goes by its name, an added picture by its whole file name.
      if (match) found.set(set === 'own' ? file : match[1]!, file);
    }
    if (set !== 'own') this.#shipped.set(set, found);
    return found;
  }

  /** Only listed names ever become part of a path. */
  file(set: string, name: string): { path: string; type: string } | undefined {
    if (!SETS.includes(set as IconSet)) return;
    const file = this.#files(set as IconSet).get(name);
    if (!file) return;
    return { path: join(this.#dirs[set as IconSet]!, file), type: TYPES[file.split('.').at(-1)!.toLowerCase()]! };
  }

  /** "brand:gitea" becomes the address of that picture, if there is one. */
  url(icon: string | undefined): string | undefined {
    const [set, name] = (icon ?? '').split(':', 2);
    return name && this.file(set!, name) ? `/icons/${set}/${encodeURIComponent(name)}` : undefined;
  }

  search(query: string, set: IconSet, limit = 120) {
    const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const whole = words.join('-');
    const names = [...this.#files(set).keys()].filter((n) => words.every((w) => n.toLowerCase().includes(w)));
    // The exact name first, then names that begin with what was typed.
    const rank = (n: string) => (n === whole ? 0 : n.startsWith(whole) ? 1 : 2);
    names.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b));
    return {
      total: names.length,
      icons: names.slice(0, limit).map((name) => ({ id: `${set}:${name}`, name, logo: `/icons/${set}/${encodeURIComponent(name)}` })),
    };
  }

  /** The brand logo that goes with an image, going by its name only. */
  brandFor(imageName: string): string | undefined {
    const plain = imageName.toLowerCase().replaceAll('_', '-');
    const short = plain.replace(/-(ce|ee|oss|server|app|web|docker)$/, '');
    return [plain, short].map((n) => this.url(`brand:${n}`)).find(Boolean);
  }

  add(data: Buffer, label: string): string | undefined {
    const type = pictureType(data);
    const dir = this.#dirs.own;
    if (!type || !dir) return;
    const slug = label.toLowerCase().replace(/\.[a-z]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'picture';
    const file = `${slug}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}.${type}`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), data);
    return `own:${file}`;
  }
}

/** Fetches a picture from a link, giving up beyond the size limit. */
export async function download(url: string): Promise<Buffer | undefined> {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok || !res.body) return;
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body) {
      size += part.length;
      if (size > MAX_PICTURE) return;
      parts.push(part);
    }
    return Buffer.concat(parts);
  } catch {
    return;
  }
}
