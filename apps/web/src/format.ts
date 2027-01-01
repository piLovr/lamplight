import { locale } from './i18n.ts';
const number = (n: number, digits: number) => n.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const bytes = (n: number) =>
  n >= 1024 ** 3 ? `${number(n / 1024 ** 3, 1)} GB` : `${number(n / 1024 ** 2, 0)} MB`;
export const percent = (n: number) => `${number(n, 1)}%`;
/** Bytes per second. */
export const rate = (n: number) => (n < 50_000 ? '0' : `${number(n / 1e6, 1)} MB/s`);
export const bitrate = (n: number) => (n < 12_500 ? '0' : `${number((n * 8) / 1e6, 1)} Mbit/s`);
