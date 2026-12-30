import type { Text } from '@lamplight/schema';
import en from './locales/en.json';

// English is the default; another language is one more file next to it.
const strings: Record<string, string> = en;

export type Key = keyof typeof en;

export function t(key: string, params: Record<string, string | number> = {}): string {
  const text = strings[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => String(params[name] ?? all));
}

/** Plain data stays as it is, a key is looked up. */
export function say(text: Text | undefined): string {
  if (text === undefined) return '';
  return typeof text === 'string' ? text : t(text.t, text);
}

export const count = (base: string, n: number) => t(`${base}.${n === 1 ? 'one' : 'many'}`, { count: n });
