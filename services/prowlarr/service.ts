import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { 'X-Api-Key': fields.apiKey! } };
    const [indexers, failing, health] = await Promise.all([
      json<{ id: number; name: string; enable: boolean }[]>('/api/v1/indexer', request),
      json<{ indexerId: number }[]>('/api/v1/indexerstatus', request),
      json<{ type: string; message: string }[]>('/api/v1/health', request),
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
          type: 'list', number: String(on.filter((i) => !down.has(i.id)).length), sub: t('of', { total: on.length }),
          rows: [...on].sort((a, b) => Number(down.has(b.id)) - Number(down.has(a.id))).map((i) => ({ title: i.name, value: t(down.has(i.id) ? 'failing' : 'fine') })),
        },
      }],
    };
  },
};
