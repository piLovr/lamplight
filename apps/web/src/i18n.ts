import type { Text } from '@lamplight/schema';
import de from './locales/de.json';
import en from './locales/en.json';

// English is the default and fills whatever another language lacks.
const strings: Record<'en' | 'de', Record<string, string>> = { en: { ...en }, de: { ...de } };

export type Language = keyof typeof strings;

// Remembered here too, so that the login page already speaks it.
let language: Language = globalThis.localStorage?.getItem('language') === 'de' ? 'de' : 'en';

export function setLanguage(next: Language) {
  language = next;
  globalThis.localStorage?.setItem('language', next);
  if (globalThis.document) document.documentElement.lang = next;
}

/** For dates and numbers. */
export const locale = () => (language === 'de' ? 'de-DE' : 'en-GB');

/** Each service brings its own strings; they live under its name. */
export function addStrings(service: string, extra: Record<string, string>, german: Record<string, string> = {}) {
  for (const [key, text] of Object.entries(extra)) strings.en[`svc.${service}.${key}`] = text;
  for (const [key, text] of Object.entries(german)) strings.de[`svc.${service}.${key}`] = text;
}

export type Key = keyof typeof en;

export function t(key: string, params: Record<string, string | number> = {}): string {
  const text = strings[language][key] ?? strings.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => String(params[name] ?? all));
}

/** Plain data stays as it is, a key is looked up. */
export function say(text: Text | undefined): string {
  if (text === undefined) return '';
  return typeof text === 'string' ? text : t(text.t, text);
}

export const count = (base: string, n: number) => t(`${base}.${n === 1 ? 'one' : 'many'}`, { count: n });
