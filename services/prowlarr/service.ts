import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t, now }) {
    const request = { headers: { 'X-Api-Key': fields.apiKey! } };
    const since = new Date(now - 86_400_000).toISOString();
    const [indexers, failing, health, stats] = await Promise.all([
      json<{ id: number; name: string; enable: boolean }[]>('/api/v1/indexer', request),
      json<{ indexerId: number }[]>('/api/v1/indexerstatus', request),
      json<{ type: string; message: string }[]>('/api/v1/health', request),
      json<{ indexers: { numberOfQueries?: number }[] }>(`/api/v1/indexerstats?startDate=${since}`, request).catch(() => undefined),
    ]);
    const down = new Set(failing.map((f) => f.indexerId));
    const on = indexers.filter((i) => i.enable);
    const errors = health.filter((h) => h.type === 'error');
    return {
      active: false,
      alerts: errors.length ? [{ id: 'health', level: 'warning', title: t('problem'), text: errors[0]!.message }] : [],
      views: [{
        id: 'indexers', label: t('indexers'),
        body: {
          type: 'list', number: `${on.filter((i) => !down.has(i.id)).length} / ${on.length}`, sub: t('answer'),
          action: { id: 'test', label: t('test') },
          rows: [...(stats ? [{ title: t('searches'), value: stats.indexers.reduce((n, i) => n + (i.numberOfQueries ?? 0), 0) }] : []), ...[...on].sort((a, b) => Number(down.has(b.id)) - Number(down.has(a.id))).map((i) => ({ title: i.name, value: t(down.has(i.id) ? 'failing' : 'fine'), dot: down.has(i.id) ? '#ff7360' : '#8fe0b0' }))],
        },
      }],
    };
  },
  async act({ text, fields }, action) {
    if (action !== 'test') throw new Error('unknown action');
    // It answers 400 as soon as one indexer fails, which is a result and not a problem.
    await text('/api/v1/indexer/testall', { method: 'POST', headers: { 'X-Api-Key': fields.apiKey! } }).catch((error: Error) => {
      if (error.message !== 'answered 400') throw error;
    });
  },
};
