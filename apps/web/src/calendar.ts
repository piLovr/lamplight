import type { CalendarEvent } from '@lamplight/schema';

const two = (n: number) => String(n).padStart(2, '0');
/** A day in the viewer's time zone. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export function byDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = e.at.length > 10 ? dayKey(new Date(e.at)) : e.at;
    days.set(key, [...(days.get(key) ?? []), e]);
  }
  return days;
}

/** Five weeks, from the Monday of this one. */
export function monthGrid(today: Date): Date[] {
  const monday = today.getDate() - ((today.getDay() + 6) % 7);
  return Array.from({ length: 35 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), monday + i));
}
