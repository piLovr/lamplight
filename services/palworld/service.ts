import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  // The REST API has to be switched on in the server settings (RESTAPIEnabled).
  fields: [{ id: 'url' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const headers = { Authorization: `Basic ${Buffer.from(`admin:${fields.password}`).toString('base64')}` };
    const [metrics, { players }] = await Promise.all([
      json('/v1/api/metrics', { headers }),
      json('/v1/api/players', { headers }),
    ]);
    return {
      active: metrics.currentplayernum > 0,
      views: [{
        id: 'players', label: t('players'),
        body: {
          type: 'list', number: String(metrics.currentplayernum), sub: t('of', { max: metrics.maxplayernum, fps: metrics.serverfps }),
          rows: players.map((p: any) => ({ title: p.name, value: t('level', { level: p.level }) })),
        },
      }],
    };
  },
};
