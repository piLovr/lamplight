import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t, now }) {
    const request = { headers: { Authorization: `Token ${fields.token}` } };
    const count = (filter: string) => json<{ count: number }>(`/api/documents/?page_size=1&${filter}`, request).then((a) => a.count, () => undefined);
    const week = new Date(now - 7 * 86_400_000).toISOString().slice(0, 10);
    const [counts, newest, untagged, recent] = await Promise.all([
      json<{ documents_total: number; documents_inbox: number | null }>('/api/statistics/', request),
      json<{ results: { title: string; added: string }[] }>('/api/documents/?ordering=-added&page_size=6', request),
      count('is_tagged=0'), count(`added__date__gte=${week}`),
    ]);
    const inbox = counts.documents_inbox ?? 0;
    return {
      active: false,
      waiting: inbox || undefined,
      views: [{
        id: 'new', label: t('new'),
        body: {
          type: 'list', number: inbox, unit: t('newUnit'), sub: t('inInbox', { total: counts.documents_total }),
          action: { id: 'open', label: t('open'), href: fields.url! },
          rows: [
            ...(untagged === undefined ? [] : [{ title: t('untagged'), value: untagged }]), ...(recent === undefined ? [] : [{ title: t('week'), value: recent }]),
            ...newest.results.map((d) => ({ title: d.title, value: { at: Date.parse(d.added) }, late: true })),
          ],
        },
      }],
    };
  },
};
