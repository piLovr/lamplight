import type { Connector } from '../../packages/schema/src/connector.ts';

interface Queue { totalRecords: number; records: { title: string; size: number; sizeleft: number; trackedDownloadStatus?: string }[] }

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t, now }) {
    const request = { headers: { 'X-Api-Key': fields.apiKey! } };
    const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
    const [queue, upcoming] = await Promise.all([
      json<Queue>('/api/v3/queue?pageSize=20', request),
      json<any[]>(`/api/v3/calendar?start=${day(0)}&end=${day(14)}&includeSeries=true`, request),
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
          id: 'soon', label: t('soon'),
          body: {
            type: 'list', number: String(upcoming.length), sub: t('next14'),
            rows: upcoming.map((e) => ({ title: `${e.series?.title ?? ''} S${e.seasonNumber}E${e.episodeNumber}`, value: String(e.airDateUtc ?? '').slice(0, 10) })),
          },
        },
      ],
    };
  },
};
