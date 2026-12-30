import type { Connector } from '../../packages/schema/src/connector.ts';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, code: string) => (code[0] === '#' ? String.fromCodePoint(Number(code[1] === 'x' ? `0${code.slice(1)}` : code.slice(1)) || 32) : (ENTITIES[code] ?? all)))
    .trim();
const tag = (entry: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(entry)?.[1] ?? '';

/** RSS and Atom. */
export const connector: Connector = {
  fields: [{ id: 'url', secret: true }],
  size: 'w',
  sizes: ['w', 'l'],
  async poll({ text, t, now, memory }) {
    // News does not change by the second.
    let cache = memory.feed as { at: number; xml: string } | undefined;
    if (!cache || now - cache.at > 600_000) memory.feed = cache = { at: now, xml: (await text('', { follow: true })).slice(0, 2_000_000) };
    const entries = cache.xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/g) ?? [];
    if (!entries.length && !/<(rss|feed|rdf)/i.test(cache.xml)) throw new Error('not a feed');
    const rows = entries.slice(0, 12).map((entry) => {
      const link = plain(tag(entry, 'link')) || /<link[^>]*href="([^"]+)"/.exec(entry)?.[1] || '';
      const at = Date.parse(plain(tag(entry, 'pubDate') || tag(entry, 'updated') || tag(entry, 'published')));
      const hours = Math.max(0, Math.floor((now - at) / 3_600_000));
      return {
        title: plain(tag(entry, 'title')).slice(0, 200),
        ...(Number.isNaN(at) ? {} : { value: hours < 48 ? t('hoursAgo', { count: hours }) : t('daysAgo', { count: Math.floor(hours / 24) }) }),
        ...(/^https?:\/\//.test(link) ? { href: plain(link) } : {}),
      };
    });
    return { active: false, views: [{ id: 'news', label: t('news'), body: { type: 'list', rows } }] };
  },
};
