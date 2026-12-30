import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  // A private calendar link is a password: it is never sent back to the browser.
  fields: [{ id: 'url', secret: true }],
  size: 'x',
  sizes: ['w', 'l', 'x'],
  async poll({ text, t, now, memory, events }) {
    let cache = memory.ics as { at: number; text: string } | undefined;
    if (!cache || now - cache.at > 600_000) memory.ics = cache = { at: now, text: (await text('', { follow: true })).slice(0, 5_000_000) };
    if (!cache.text.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
    const list = events(cache.text);
    const view = (mode: 'week' | 'month' | 'agenda') => ({ id: mode, label: t(mode), body: { type: 'calendar' as const, mode, events: list } });
    return { active: false, views: [view('week'), view('month'), view('agenda')] };
  },
};
