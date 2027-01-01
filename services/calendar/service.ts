import type { Connector } from '../../packages/schema/src/connector.ts';

/** What the file says about itself, such as its name. */
const about = (ics: string, key: string) => new RegExp(`^${key}[^:\\r\\n]*:(.+)$`, 'm').exec(ics.slice(0, 20_000))?.[1]?.trim();

export const connector: Connector = {
  // A private calendar link is a password: it is never sent back to the browser.
  fields: [{ id: 'url', secret: true }],
  size: 'x',
  sizes: ['w', 'l', 'x'],
  feeds: true,
  async poll({ text, now, memory, events }) {
    let cache = memory.ics as { at: number; text: string } | undefined;
    if (!cache || now - cache.at > 600_000) {
      const file = (await text('', { follow: true })).slice(0, 5_000_000);
      if (!file.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
      memory.ics = cache = { at: now, text: file };
    }
    const color = /^#[0-9a-f]{6}/i.exec(about(cache.text, 'X-APPLE-CALENDAR-COLOR') ?? '')?.[0];
    return { active: false, name: about(cache.text, 'X-WR-CALNAME')?.replace(/\\([,;\\])/g, '$1').slice(0, 80), views: [], events: events(cache.text, color) };
  },
};
