import type { Connector, Context } from '../../packages/schema/src/connector.ts';
import type { Details, Row } from '../../packages/schema/src/index.ts';

interface Media { title: string; plot: string; year: string; poster: string; genres: string; minutes: number }
interface Target { name: string; path: string; free: number }

const MONTH = 30 * 86_400_000;
const size = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : `${Math.round(n / 1e9)} GB`);

/** Where films and series are sent, and how much room is left there. Asked for every ten minutes. */
async function targets({ json, memory, now }: Context, headers: Record<string, string>): Promise<Record<string, Target>> {
  const cached = memory.targets as { at: number; to: Record<string, Target> } | undefined;
  if (cached && now - cached.at < 600_000) return cached.to;
  const to: Record<string, Target> = {};
  await Promise.all([['movie', 'radarr'], ['tv', 'sonarr']].map(async ([type, service]) => {
    const servers = await json<any[]>(`/api/v1/service/${service}`, { headers });
    const server = servers.find((s) => s.isDefault && !s.is4k) ?? servers[0];
    if (!server) return;
    const { rootFolders = [] } = await json<any>(`/api/v1/service/${service}/${Number(server.id)}`, { headers });
    const folder = rootFolders.find((f: any) => f.path === server.activeDirectory) ?? rootFolders[0];
    to[type!] = { name: String(server.name), path: String(server.activeDirectory ?? folder?.path ?? ''), free: Number(folder?.freeSpace ?? 0) };
  }).map((p) => p.catch(() => undefined)));
  memory.targets = { at: now, to };
  return to;
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { json, fields, t, memory, now } = context;
    const headers = { 'X-Api-Key': fields.apiKey! };
    const { results, pageInfo } = await json('/api/v1/request?filter=pending&take=10&sort=added', { headers });
    // What a title is about does not change, so each is asked for once.
    const media = (memory.media ??= {}) as Record<string, Media>;
    const path = (r: any) => `${r.type === 'tv' ? 'tv' : 'movie'}/${Number(r.media.tmdbId)}`;
    const about = async (r: any) => (media[path(r)] ??= await json(`/api/v1/${path(r)}`, { headers }).then((m) => ({
      title: String(m.title ?? m.name), plot: String(m.overview ?? '').slice(0, 600), year: String(m.releaseDate ?? m.firstAirDate ?? '').slice(0, 4),
      poster: String(m.posterPath ?? '').replace(/^\//, ''), genres: ((m.genres ?? []) as any[]).slice(0, 2).map((g) => g.name).join(', '), minutes: Number(m.runtime ?? 0),
    })));
    const to = results.length ? await targets(context, headers) : {};
    const waiting = await Promise.all(results.map(async (r: any) => {
      const m = await about(r);
      const name = String(r.requestedBy?.displayName ?? '?');
      const target = to[r.type];
      const approve = { id: `approve.${Number(r.id)}`, label: t('approve') };
      const decline = { id: `decline.${Number(r.id)}`, label: t('decline') };
      const details: Details = {
        text: m.plot,
        meta: t(r.type === 'tv' ? 'metaSeries' : 'metaFilm', { more: [m.year, m.genres, m.minutes ? `${m.minutes} min` : ''].filter(Boolean).join(', ') }),
        ...(/^[\w.-]+$/.test(m.poster) ? { image: m.poster } : {}),
        facts: [
          { label: t('requestedBy'), value: Date.parse(r.createdAt) ? t('byWhen', { name, when: { at: Date.parse(r.createdAt), clock: true } }) : name },
          ...(target ? [{ label: t('goesTo'), value: target.path ? `${target.name}, ${target.path}` : target.name }] : []),
          ...(target?.free ? [{ label: t('free'), value: size(target.free) }] : []),
        ],
        actions: [approve, decline, { id: 'open', label: t('openIn'), href: `${fields.url!.replace(/\/+$/, '')}/${path(r)}` }],
      };
      const row: Row = { title: m.title, detail: t(r.type === 'tv' ? 'seriesFor' : 'filmFor', { name }), details };
      return { id: Number(r.id), name, row, approve, decline };
    }));
    const older: any[] = await json('/api/v1/request?filter=all&take=50&sort=modified', { headers }).then((a) => a.results ?? []).catch(() => []);
    const decided = older.filter((r) => (r.status === 2 || r.status === 3) && !(now - Date.parse(r.updatedAt) > MONTH));
    const rows = await Promise.all(decided.slice(0, 10).map(async (r): Promise<Row> => ({
      title: await about(r).then((m) => m.title, () => '?'), value: t(r.status === 3 ? 'declined' : r.media?.status === 5 ? 'available' : 'approved'),
    })));
    const count = Number(pageInfo.results);
    const names = [...new Set(waiting.map((w) => w.name))].join(', ');
    return {
      active: false,
      waiting: count,
      alerts: waiting.map((w) => ({
        id: `request.${w.id}`, level: 'info', title: w.row.title, text: w.row.detail!, actions: [w.approve, w.decline], details: w.row.details,
      })),
      views: [
        { id: 'open', label: t('open'), body: { type: 'list', number: count, unit: t('waiting'), sub: count ? t('from', { name: names }) : t('nobody'), rows: waiting.map((w) => w.row) } },
        { id: 'decided', label: t('decided'), body: { type: 'list', number: decided.length, sub: t('lately'), rows } },
      ],
    };
  },
  // Posters come through Seerr's own image proxy; older versions have it at another path.
  async image({ bytes }, ref) {
    const file = encodeURIComponent(ref);
    return bytes(`/imageproxy/tmdb/t/p/w300_and_h450_face/${file}`).catch(() => bytes(`/imageproxy/t/p/w300_and_h450_face/${file}`));
  },
  async act({ json, fields }, action) {
    const match = /^(approve|decline)\.(\d+)$/.exec(action);
    if (!match) throw new Error('unknown action');
    await json(`/api/v1/request/${match[2]}/${match[1]}`, { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! } });
  },
};
