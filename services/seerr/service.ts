import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, memory }) {
    const headers = { 'X-Api-Key': fields.apiKey! };
    const { results, pageInfo } = await json('/api/v1/request?filter=pending&take=10&sort=added', { headers });
    // What a title is about does not change, so each is asked for once.
    const media = (memory.media ??= {}) as Record<string, { title: string; plot: string; year: string }>;
    const about = async (r: any) => {
      const path = `/api/v1/${r.type}/${Number(r.media.tmdbId)}`;
      media[path] ??= await json(path, { headers }).then((m) => ({ title: String(m.title ?? m.name), plot: String(m.overview ?? '').slice(0, 600), year: String(m.releaseDate ?? m.firstAirDate ?? '').slice(0, 4) }));
      return media[path]!;
    };
    const rows = await Promise.all(results.map(async (r: any) => {
      const { title, plot, year } = await about(r);
      return {
        title,
        details: { text: plot, facts: [
          { label: t('requestedBy'), value: String(r.requestedBy?.displayName ?? '?') },
          { label: t('year'), value: year || '–' },
          { label: t('kind'), value: t(r.type === 'tv' ? 'series' : 'film') },
        ] },
        detail: t('from', { name: r.requestedBy?.displayName ?? '?' }),
        action: { id: `approve.${Number(r.id)}`, label: t('approve') },
      };
    }));
    const waiting = pageInfo.results as number;
    const older: any[] = await json('/api/v1/request?filter=all&take=10&sort=modified', { headers }).then((a) => a.results ?? []).catch(() => []);
    const decided = await Promise.all(older.filter((r) => r.status === 2 || r.status === 3).map(async (r) => ({
      title: await about(r).then((m) => m.title, () => '?'), value: t(r.status === 3 ? 'declined' : 'approved'),
    })));
    return {
      active: false,
      waiting,
      alerts: rows.map((row, i) => ({
        id: `request.${results[i].id}`, level: 'info', title: row.title, text: row.detail,
        actions: [row.action, { id: `decline.${Number(results[i].id)}`, label: t('decline') }],
      })),
      views: [
        { id: 'open', label: t('open'), body: { type: 'list', number: String(waiting), sub: t('waiting'), rows } },
        { id: 'decided', label: t('decided'), body: { type: 'list', number: String(decided.length), sub: t('lately'), rows: decided } },
      ],
    };
  },
  async act({ json, fields }, action) {
    const match = /^(approve|decline)\.(\d+)$/.exec(action);
    if (!match) throw new Error('unknown action');
    await json(`/api/v1/request/${match[2]}/${match[1]}`, { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! } });
  },
};
