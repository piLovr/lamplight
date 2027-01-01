import type { Connector, Context } from '../../packages/schema/src/connector.ts';

interface Queue { totalRecords: number; records: { title: string; size: number; sizeleft: number; trackedDownloadStatus?: string }[] }

interface Library { at: number; movies?: any[]; month?: any[] }

/** The whole library is long and changes slowly, so it is asked for every five minutes. */
async function library({ json, fields, memory, now }: Context): Promise<Library> {
  const cached = memory.library as Library | undefined;
  if (cached && now - cached.at < 300_000) return cached;
  const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  // These are extras: without them the queue still shows.
  const extra = <T>(path: string) => json<T>(path, { headers: { 'X-Api-Key': fields.apiKey! } }).catch(() => undefined);
  const [month, movies] = await Promise.all([extra<any[]>(`/api/v3/calendar?start=${day(-7)}&end=${day(60)}`), extra<any[]>('/api/v3/movie')]);
  return (memory.library = { at: now, month, movies });
}

/** The next day it can be seen somewhere, or the last one if all have passed. */
function release(m: any, now: number): { at: number; kind: 'cinema' | 'digital' | 'disc' } | undefined {
  const days = ([['cinema', m.inCinemas], ['digital', m.digitalRelease], ['disc', m.physicalRelease]] as const)
    .flatMap(([kind, day]) => (Date.parse(day ?? '') ? [{ at: Date.parse(day), kind }] : [])).sort((a, b) => a.at - b.at);
  return days.find((d) => d.at > now - 86_400_000) ?? days.at(-1);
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
      json<any[]>(`/api/v3/calendar?start=${day(0)}&end=${day(60)}`, request),
    ]);
    const { movies, month } = await library(context);
    const wanted = (movies ?? []).filter((m) => m.monitored && !m.hasFile);
    // What is not out yet cannot be missing.
    const missing = wanted.filter((m) => m.isAvailable !== false);
    const coming = upcoming.flatMap((m) => { const r = release(m, now); return r ? [{ title: String(m.title), ...r }] : []; }).sort((a, b) => a.at - b.at);
    const events = (month ?? []).flatMap((m) => { const r = release(m, now); return r ? [{ at: new Date(r.at).toISOString().slice(0, 10), title: String(m.title), color: '#ffcf53' }] : []; });
    const stuck = queue.records.filter((r) => r.trackedDownloadStatus === 'warning').length;
    return {
      events,
      active: queue.records.some((r) => r.sizeleft < r.size),
      alerts: stuck ? [{ id: 'stuck', level: 'warning', title: t('stuck'), text: t('stuckText', { count: stuck }) }] : [],
      views: [
        {
          id: 'soon', label: t('soon'),
          body: {
            type: 'list', number: coming.length, unit: t('films'),
            sub: coming[0] ? t('next', { title: coming[0].title, when: { at: coming[0].at } }) : t('nothing'),
            rows: coming.map((m) => ({ title: m.title, value: { at: m.at }, detail: t(m.kind) })),
          },
        },
        {
          id: 'library', label: t('library'),
          body: {
            type: 'list', number: movies ? missing.length : '–', unit: t('missing'), sub: movies ? t('ofFilms', { total: movies.length }) : undefined,
            action: missing.length ? { id: 'search', label: t('search'), confirm: true, ask: t('searchAsk', { count: missing.length }) } : undefined,
            rows: movies ? [
              { title: t('wanted'), value: wanted.length }, { title: t('inLibrary'), value: movies.filter((m) => m.hasFile).length },
              ...missing.slice(0, 6).map((m) => ({ title: String(m.title), late: true })),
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
    await json('/api/v3/command', { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! }, body: { name: 'MissingMoviesSearch' } });
  },
};
