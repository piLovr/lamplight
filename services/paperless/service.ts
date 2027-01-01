import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { Authorization: `Token ${fields.token}` } };
    const [counts, newest] = await Promise.all([
      json<{ documents_total: number; documents_inbox: number | null }>('/api/statistics/', request),
      json<{ results: { title: string; added: string }[] }>('/api/documents/?ordering=-added&page_size=6', request),
    ]);
    const inbox = counts.documents_inbox ?? 0;
    return {
      active: false,
      waiting: inbox || undefined,
      views: [{
        id: 'new', label: t('new'),
        body: {
          type: 'list', number: String(inbox), sub: t('inInbox', { total: counts.documents_total }),
          rows: newest.results.map((d) => ({ title: d.title, value: d.added.slice(0, 10) })),
        },
      }],
    };
  },
};
