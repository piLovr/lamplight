import type { Connector, Context } from '../../packages/schema/src/connector.ts';

interface Queue { totalRecords: number; records: { title: string; size: number; sizeleft: number; trackedDownloadStatus?: string }[] }

interface Library { at: number; series?: any[]; month?: any[]; missing?: number }

/** The whole library is long and changes slowly, so it is asked for every five minutes. */
async function library({ json, fields, memory, now }: Context): Promise<Library> {
  const cached = memory.library as Library | undefined;
  if (cached && now - cached.at < 300_000) return cached;
  const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  // These are extras: without them the queue still shows.
  const extra = <T>(path: string) => json<T>(path, { headers: { 'X-Api-Key': fields.apiKey! } }).catch(() => undefined);
  const [month, series, missing] = await Promise.all([
    extra<any[]>(`/api/v3/calendar?start=${day(-7)}&end=${day(35)}&includeSeries=true`),
    extra<any[]>('/api/v3/series'),
    extra<{ totalRecords: number }>('/api/v3/wanted/missing?pageSize=1'),
  ]);
  return (memory.library = { at: now, month, series, missing: missing?.totalRecords });
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { json, fields, t, now } = context;
    const request = { headers: { 'X-Api-Key': fields.apiKey! } };
    const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
    const [queue, upcoming] = await Promise.all([
      json<Queue>('/api/v3/queue?pageSize=20', request),
      json<any[]>(`/api/v3/calendar?start=${day(0)}&end=${day(14)}&includeSeries=true`, request),
    ]);
    const { month, series, missing } = await library(context);
    const name = (e: any) => `${e.series?.title ?? ''} S${String(e.seasonNumber).padStart(2, '0')}E${String(e.episodeNumber).padStart(2, '0')}`;
    const events = (month ?? []).filter((e) => e.airDateUtc).map((e) => ({ at: String(e.airDateUtc), title: name(e), color: '#5fcdf5' }));
    const coming = upcoming.filter((e) => Date.parse(e.airDateUtc) > now).sort((a, b) => Date.parse(a.airDateUtc) - Date.parse(b.airDateUtc));
    const soon = coming.filter((e) => Date.parse(e.airDateUtc) - now < 86_400_000);
    const episodes = (series ?? []).reduce((n, x) => n + (x.statistics?.episodeCount ?? 0), 0);
    const stuck = queue.records.filter((r) => r.trackedDownloadStatus === 'warning').length;
    return {
      active: queue.records.some((r) => r.sizeleft < r.size),
      alerts: stuck ? [{ id: 'stuck', level: 'warning', title: t('stuck'), text: t('stuckText', { count: stuck }) }] : [],
      views: [
        {
          id: 'soon', label: t('soon'),
          body: {
            type: 'list', number: soon.length, unit: t('in24h'),
            sub: coming[0] ? t('next', { title: coming[0].series?.title ?? '', when: { at: Date.parse(coming[0].airDateUtc), clock: true } }) : t('nothing'),
            rows: coming.map((e) => ({ title: name(e), value: { at: Date.parse(e.airDateUtc), clock: true } })),
          },
        },
        { id: 'calendar', label: t('calendar'), body: { type: 'calendar', mode: 'week', events } },
        {
          id: 'library', label: t('library'),
          body: {
            type: 'list', number: missing ?? '–', unit: t('missing'), sub: episodes ? t('ofEpisodes', { total: episodes }) : undefined,
            action: missing ? { id: 'search', label: t('search'), confirm: true, ask: t('searchAsk', { count: missing }) } : undefined,
            rows: series ? [
              { title: t('followed'), value: series.filter((x) => x.monitored).length },
              { title: t('running'), value: series.filter((x) => x.status === 'continuing').length },
            ] : [],
          },
        },
        {
          id: 'queue', label: t('queue'),
          body: {
            type: 'list', number: queue.totalRecords, sub: t('inQueue'),
            rows: queue.records.map((r) => ({ title: r.title, progress: r.size ? 1 - r.sizeleft / r.size : 0 })),
          },
        },
      ],
    };
  },
  async act({ json, fields }, action) {
    if (action !== 'search') throw new Error('unknown action');
    await json('/api/v3/command', { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! }, body: { name: 'MissingEpisodeSearch' } });
  },
};
