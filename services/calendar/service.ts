import type { Connector } from '../../packages/schema/src/connector.ts';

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
  const until = r.UNTIL ? (parse(r.UNTIL)?.at ?? to) : to;
  let left = Number(r.COUNT) || Infinity;
  const out: number[] = [];
  const first = new Date(start);
  const weekdays = r.BYDAY?.split(',').map((d: string) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(d.slice(-2)));
  const monday = (at: number) => Math.floor(at / DAY) - ((new Date(at).getUTCDay() + 6) % 7);
  for (let at = start, i = 0; at <= Math.min(to, until) && left > 0 && i < 20_000; i++, at += DAY) {
    const d = new Date(at);
    const days = Math.round((at - start) / DAY);
    const months = (d.getUTCFullYear() - first.getUTCFullYear()) * 12 + d.getUTCMonth() - first.getUTCMonth();
    const hit =
      r.FREQ === 'DAILY' ? days % every === 0 :
      r.FREQ === 'WEEKLY' ? ((monday(at) - monday(start)) / 7) % every === 0 && (weekdays ?? [first.getUTCDay()]).includes(d.getUTCDay()) :
      r.FREQ === 'MONTHLY' ? months % every === 0 && d.getUTCDate() === first.getUTCDate() :
      r.FREQ === 'YEARLY' ? months % (12 * every) === 0 && d.getUTCDate() === first.getUTCDate() :
      days === 0;
    if (!hit) continue;
    left--;
    if (at >= from) out.push(at);
  }
  return out;
}

export function events(ics: string, now: number) {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out: { at: string; title: string; color: string }[] = [];
  let event: Record<string, string> | undefined;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') event = {};
    else if (line === 'END:VEVENT' && event) {
      const start = parse(event.DTSTART ?? '');
      if (start && event.STATUS !== 'CANCELLED') {
        const from = now - 8 * DAY;
        const to = now + 62 * DAY;
        const days = event.RRULE ? repeat(start.at, event.RRULE, from, to) : start.at >= from && start.at <= to ? [start.at] : [];
        const title = (event.SUMMARY ?? '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').slice(0, 120);
        for (const at of days) out.push({ at: written(start, at), title, color: '#ffd3a3' });
      }
      event = undefined;
    } else if (event) {
      const colon = line.indexOf(':');
      const key = line.slice(0, colon).split(';')[0]!;
      event[key] ??= line.slice(colon + 1);
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 300);
}

export const connector: Connector = {
  // A private calendar link is a password: it is never sent back to the browser.
  fields: [{ id: 'url', secret: true }],
  size: 'x',
  sizes: ['w', 'l', 'x'],
  async poll({ text, t, now, memory }) {
    let cache = memory.ics as { at: number; text: string } | undefined;
    if (!cache || now - cache.at > 600_000) memory.ics = cache = { at: now, text: (await text('', { follow: true })).slice(0, 5_000_000) };
    if (!cache.text.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
    const list = events(cache.text, now);
    const view = (mode: 'week' | 'month' | 'agenda') => ({ id: mode, label: t(mode), body: { type: 'calendar' as const, mode, events: list } });
    return { active: false, views: [view('week'), view('month'), view('agenda')] };
  },
};
