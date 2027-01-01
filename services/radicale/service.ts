// Calendars and address books over CalDAV: listed with PROPFIND, then read whole. Nothing is changed.
import type { Connector, Context } from '../../packages/schema/src/connector.ts';
import type { CalendarEvent } from '../../packages/schema/src/index.ts';

const COLORS = ['#ffa098', '#8ac1ff', '#8fe0b0', '#ffd3a3', '#c3afff'];
const QUERY = '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><displayname/><getlastmodified/><calendar-color xmlns="http://apple.com/ns/ical/"/></prop></propfind>';

interface Collection { name: string; kind: 'calendar' | 'contacts'; color: string; count: number; changed: number }
interface Read { at: number; collections: Collection[]; events: CalendarEvent[] }

const plain = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

async function read({ text, fields, events, now }: Context): Promise<Read> {
  const Authorization = `Basic ${Buffer.from(`${fields.user}:${fields.password}`).toString('base64')}`;
  const list = await text(`/${encodeURIComponent(fields.user!)}/`, {
    method: 'PROPFIND', headers: { Authorization, Depth: '1', 'Content-Type': 'application/xml' }, body: QUERY,
  });
  // Behind a proxy the server names its collections with the prefix the address already has.
  const prefix = new URL(fields.url!).pathname.replace(/\/+$/, '');
  const found = [...list.matchAll(/<(?:\w+:)?response[\s>][\s\S]*?<\/(?:\w+:)?response>/g)].flatMap(([entry]) => {
    const href = /<(?:\w+:)?href>([^<]+)</.exec(entry)?.[1];
    const kind = /<(?:\w+:)?calendar[\s/>]/.test(entry) ? 'calendar' : /<(?:\w+:)?addressbook[\s/>]/.test(entry) ? 'contacts' : undefined;
    if (!href || !kind || !href.startsWith('/')) return [];
    const path = prefix && href.startsWith(`${prefix}/`) ? href.slice(prefix.length) : href;
    const name = plain(/<(?:\w+:)?displayname>([^<]*)</.exec(entry)?.[1] ?? '') || decodeURIComponent(path.split('/').filter(Boolean).at(-1) ?? '');
    const changed = Date.parse(/<(?:\w+:)?getlastmodified>([^<]+)</.exec(entry)?.[1] ?? '') || 0;
    const color = /<(?:\w+:)?calendar-color[^>]*>\s*(#[0-9a-f]{6})/i.exec(entry)?.[1];
    return [{ path, name, kind, changed, color } as const];
  }).slice(0, 30);
  const all: CalendarEvent[] = [];
  const collections: Collection[] = [];
  for (const [i, { path, name, kind, changed, color: chosen }] of found.entries()) {
    const content = (await text(path, { headers: { Authorization } })).slice(0, 5_000_000);
    const color = chosen ?? COLORS[i % COLORS.length]!;
    if (kind === 'calendar') all.push(...events(content, color).map((e) => ({ ...e, source: name })));
    collections.push({ name, kind, color, changed, count: content.match(kind === 'calendar' ? /^BEGIN:V(EVENT|TODO)/gm : /^BEGIN:VCARD/gm)?.length ?? 0 });
  }
  return { at: now, collections, events: all.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 600) };
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { memory, now, t } = context;
    let cache = memory.dav as Read | undefined;
    if (!cache || now - cache.at > 300_000) memory.dav = cache = await read(context);
    const { collections, events } = cache;
    const calendars = collections.filter((c) => c.kind === 'calendar');
    const last = Math.max(0, ...collections.map((c) => c.changed));
    const view = (mode: 'agenda' | 'week' | 'month') => ({ id: mode, label: t(mode), body: { type: 'calendar' as const, mode, events, calendars: calendars.map(({ name, color }) => ({ name, color })) } });
    return {
      active: false,
      views: [view('agenda'), view('week'), view('month'), {
        id: 'collections', label: t('collections'),
        body: {
          type: 'list',
          number: last ? { at: last, clock: true } : calendars.length,
          sub: t(last ? 'lastChange' : 'calendars', { count: calendars.length }),
          rows: [{ title: t('contactsTitle'), value: collections.filter((c) => c.kind === 'contacts').reduce((n, c) => n + c.count, 0) }, ...collections.map((c) => ({ title: c.name, value: t(c.kind === 'calendar' ? 'entries' : 'contacts', { count: c.count }), dot: c.color }))],
        },
      }],
    };
  },
};
