import type { Moment, Text } from '@lamplight/schema';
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

type Params = Record<string, string | number | Moment>;

export function t(key: string, params: Params = {}): string {
  const text = strings[language][key] ?? strings.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => plain(params[name] ?? all));
}

/** Big numbers are grouped; small ones stay as they are. */
const plain = (value: string | number | Moment): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? value.toLocaleString(locale(), { maximumFractionDigits: 2, useGrouping: Math.abs(value) >= 1000 }) : moment(value);

/** "12:58" today, then "yesterday", a weekday, and at last the date. */
export function moment({ at, clock }: Moment, now = Date.now()): string {
  const date = new Date(at);
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  const time = date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (!days) return time;
  const day = days === -1 ? t('time.yesterday') : days === 1 ? t('time.tomorrow')
    : Math.abs(days) < 7 ? date.toLocaleDateString(locale(), { weekday: 'short' }) : date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  return clock ? `${day} ${time}` : day;
}

/** Plain data stays as it is, a key is looked up. */
export function say(text: Text | undefined): string {
  if (text === undefined) return '';
  return typeof text === 'object' && 't' in text ? t(text.t, text) : plain(text);
}

export const count = (base: string, n: number) => t(`${base}.${n === 1 ? 'one' : 'many'}`, { count: n });
