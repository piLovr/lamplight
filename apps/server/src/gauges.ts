// What the widgets about machines have in common: bytes in words, gauges, days of running.
import type { SystemInfo, Text } from '@lamplight/schema';

export const t = (key: string, params: Record<string, string | number | { at: number; clock?: boolean }> = {}): Text => ({ t: key, ...params });

export const gigabytes = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`);

export const gauge = (label: string, value: string, unit: string, progress: number) =>
  ({ label: t(label), value, unit, progress: Math.max(0, Math.min(1, progress || 0)) });

export const cpuGauge = (percent: number) => gauge('gauge.cpu', String(Math.round(percent)), '%', percent / 100);
export const ramGauge = (used: number, total: number) => gauge('gauge.ram', (used / 1e9).toFixed(1), `/ ${Math.round(total / 1e9)}`, used / total);
export const networkGauge = (bytes: number) => gauge('gauge.network', String(Math.round((bytes * 8) / 1e6)), 'Mbit/s', (bytes * 8) / 1e9);
/** A processor gets slow on purpose somewhere near 100 degrees. */
export const temperatureGauge = (degrees: number) => gauge('gauge.temperature', String(Math.round(degrees)), '°C', degrees / 100);

/** "Up for 17 days". */
export function running(s: SystemInfo | undefined): Text | undefined {
  if (!s?.uptime) return;
  const days = Math.floor(s.uptime / 86_400);
  return days ? t(days === 1 ? 'host.upOne' : 'host.up', { days }) : t('host.upHours', { hours: Math.floor(s.uptime / 3600) });
}
