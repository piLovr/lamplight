import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t, memory }) {
    const headers = { 'X-Api-Key': fields.apiKey! };
    const { results, pageInfo } = await json('/api/v1/request?filter=pending&take=10&sort=added', { headers });
    // Titles do not change, so each is asked for once.
    const titles = (memory.titles ??= {}) as Record<string, string>;
    const rows = await Promise.all(results.map(async (r: any) => {
      const path = `/api/v1/${r.type}/${Number(r.media.tmdbId)}`;
      titles[path] ??= await json(path, { headers }).then((m) => m.title ?? m.name);
      return {
        title: titles[path]!,
        detail: t('from', { name: r.requestedBy?.displayName ?? '?' }),
        action: { id: `approve.${Number(r.id)}`, label: t('approve') },
      };
    }));
    const waiting = pageInfo.results as number;
    return {
      active: false,
      waiting,
      alerts: rows.map((row, i) => ({
        id: `request.${results[i].id}`, level: 'info', title: row.title, text: row.detail,
        actions: [row.action, { id: `decline.${Number(results[i].id)}`, label: t('decline') }],
      })),
      views: [{ id: 'open', label: t('open'), body: { type: 'list', number: String(waiting), sub: t('waiting'), rows } }],
    };
  },
  async act({ json, fields }, action) {
    const match = /^(approve|decline)\.(\d+)$/.exec(action);
    if (!match) throw new Error('unknown action');
    await json(`/api/v1/request/${match[2]}/${match[1]}`, { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! } });
  },
};
