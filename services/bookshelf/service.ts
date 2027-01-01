import type { Connector } from '../../packages/schema/src/connector.ts';

interface Queue { totalRecords: number; records: { title: string; size: number; sizeleft: number; trackedDownloadStatus?: string }[] }

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { 'X-Api-Key': fields.apiKey! } };
    const [queue, missing] = await Promise.all([
      json<Queue>('/api/v1/queue?pageSize=20', request),
      // The list of what is missing is an extra: without it the queue still shows.
      json<{ totalRecords: number; records: { title: string }[] }>('/api/v1/wanted/missing?pageSize=6', request).catch(() => undefined),
    ]);
    const stuck = queue.records.filter((r) => r.trackedDownloadStatus === 'warning').length;
    return {
      active: queue.records.some((r) => r.sizeleft < r.size),
      alerts: stuck ? [{ id: 'stuck', level: 'warning', title: t('stuck'), text: t('stuckText', { count: stuck }) }] : [],
      views: [
        {
          id: 'queue', label: t('queue'),
          body: {
            type: 'list', number: String(queue.totalRecords), sub: t('inQueue'),
            rows: queue.records.map((r) => ({ title: r.title, progress: r.size ? 1 - r.sizeleft / r.size : 0 })),
          },
        },
        {
          id: 'missing', label: t('missingTab'),
          body: {
            type: 'list', number: missing ? String(missing.totalRecords) : '–', sub: t('missing'),
            rows: (missing?.records ?? []).map((r) => ({ title: r.title })),
          },
        },
      ],
    };
  },
};
