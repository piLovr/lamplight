// Events out of an iCal file, for the services that show a calendar.
import type { CalendarEvent } from '@lamplight/schema';

const DAY = 86_400_000;
const two = (n: number) => String(n).padStart(2, '0');

interface Start { at: number; allDay: boolean; utc: boolean }

/** "20270105" or "20270105T180000Z". Times in a named zone are kept as wall time. */
function parse(value: string): Start | undefined {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?/.exec(value);
  if (!m) return;
  const [, y, mo, d, h = '0', mi = '0', s = '0', z] = m;
  return { at: Date.UTC(+y!, +mo! - 1, +d!, +h, +mi, +s), allDay: m[4] === undefined, utc: z === 'Z' };
}

function written({ allDay, utc }: Start, at: number): string {
  const d = new Date(at);
  const day = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  return allDay ? day : `${day}T${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${utc ? 'Z' : ''}`;
}

/** The days an event repeats on between `from` and `to`; the common rules only. */
function repeat(start: number, rule: string, from: number, to: number): number[] {
  const r = Object.fromEntries(rule.split(';').map((p) => p.split('=')));
  const every = Number(r.INTERVAL) || 1;
  const end = r.UNTIL ? parse(r.UNTIL) : undefined;
  // A last day without a time includes that day.
  const until = end ? end.at + (end.allDay ? DAY - 1 : 0) : to;
  let left = Number(r.COUNT) || Infinity;
  const out: number[] = [];
  const first = new Date(start);
  const weekdays = r.BYDAY?.split(',').map((d: string) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(d.slice(-2)));
  // "2TU" is the second Tuesday of a month, "-1FR" its last Friday.
  const nth = r.BYDAY?.split(',').some((d: string) => /\d/.test(d)) ? (r.BYDAY.split(',') as string[]) : undefined;
  const dates = r.BYMONTHDAY?.split(',').map(Number);
  const inMonth = (d: Date) => {
    const date = d.getUTCDate();
    const left = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - date;
    if (nth) return nth.some((_, i) => weekdays![i] === d.getUTCDay() && [Math.ceil(date / 7), -Math.ceil((left + 1) / 7)].includes(parseInt(nth[i]!)));
    if (dates) return dates.includes(date) || dates.includes(-left - 1);
    return date === first.getUTCDate();
  };
  const monday = (at: number) => Math.floor(at / DAY) - ((new Date(at).getUTCDay() + 6) % 7);
  for (let at = start, i = 0; at <= Math.min(to, until) && left > 0 && i < 20_000; i++, at += DAY) {
    const d = new Date(at);
    const days = Math.round((at - start) / DAY);
    const months = (d.getUTCFullYear() - first.getUTCFullYear()) * 12 + d.getUTCMonth() - first.getUTCMonth();
    const hit =
      r.FREQ === 'DAILY' ? days % every === 0 :
      r.FREQ === 'WEEKLY' ? ((monday(at) - monday(start)) / 7) % every === 0 && (weekdays ?? [first.getUTCDay()]).includes(d.getUTCDay()) :
      r.FREQ === 'MONTHLY' ? months % every === 0 && inMonth(d) :
      r.FREQ === 'YEARLY' ? months % (12 * every) === 0 && inMonth(d) :
      days === 0;
    if (!hit) continue;
    left--;
    if (at >= from) out.push(at);
  }
  return out;
}

export function events(ics: string, now: number, color?: string) {
  const all: Record<string, string>[] = [];
  let event: Record<string, string> | undefined;
  let inside = 0;
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') event = {};
    else if (line === 'END:VEVENT' && event) {
      all.push(event);
      event = undefined;
    } else if (line.startsWith('BEGIN:')) inside++; // A reminder within an event has times of its own.
    else if (line.startsWith('END:')) inside--;
    else if (event && inside <= 1) {
      const colon = line.indexOf(':');
      const key = line.slice(0, colon).split(';')[0]!;
      const value = line.slice(colon + 1);
      if (key === 'EXDATE' && event[key]) event[key] += `,${value}`;
      else event[key] ??= value;
    }
  }
  // One date of a series that was moved or called off stands in an entry of its own.
  const moved = new Set(all.flatMap((e) => (e['RECURRENCE-ID'] ? [`${e.UID} ${parse(e['RECURRENCE-ID'])?.at}`] : [])));
  const from = now - 8 * DAY;
  const to = now + 62 * DAY;
  const out: CalendarEvent[] = [];
  for (const e of all) {
    const start = parse(e.DTSTART ?? '');
    if (!start || e.STATUS === 'CANCELLED') continue;
    const length = (parse(e.DTEND ?? '')?.at ?? start.at) - start.at;
    // A party past midnight is no second day.
    const more = length < DAY ? 0 : Math.min(400, Math.ceil(length / DAY) - 1);
    const first = from - more * DAY;
    const skipped = new Set((e.EXDATE ?? '').split(',').map((d) => parse(d)?.at));
    const days = (e.RRULE ? repeat(start.at, e.RRULE, first, to) : start.at >= first && start.at <= to ? [start.at] : [])
      .filter((at) => !skipped.has(at) && (e['RECURRENCE-ID'] || !moved.has(`${e.UID} ${at}`)));
    const title = (e.SUMMARY ?? '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').slice(0, 120);
    for (const at of days) {
      for (let day = 0; day <= more; day++) {
        const then = at + day * DAY;
        if (then < from || then > to) continue;
        out.push({ at: day ? written({ ...start, allDay: true }, then) : written(start, then), title, ...(color ? { color } : {}), ...(day ? { more: true } : {}) });
      }
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 400);
}
