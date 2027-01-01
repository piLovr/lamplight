import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'topic' }, { id: 'token', secret: true, optional: true }],
  size: 'w',
  sizes: ['w', 'l', 'x'],
  async poll({ text, fields, t }) {
    const topics = fields.topic!.split(',').map((s) => encodeURIComponent(s.trim())).join(',');
    const lines = await text(`/${topics}/json?poll=1&since=24h`, fields.token ? { headers: { Authorization: `Bearer ${fields.token}` } } : {});
    const messages = lines.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { event: string; time: number; title?: string; message?: string; topic: string })
      .filter((m) => m.event === 'message').reverse();
    return {
      active: false,
      views: [{
        id: 'messages', label: t('messages'),
        body: {
          type: 'list', number: String(messages.length), sub: t('lastDay'),
          rows: messages.slice(0, 8).map((m) => ({
            title: m.title ?? m.message ?? '', ...(m.title && m.message ? { detail: m.message } : {}),
            value: new Date(m.time * 1000).toISOString().slice(11, 16),
          })),
        },
      }],
    };
  },
};
