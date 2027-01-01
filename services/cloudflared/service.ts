import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ json, t }) {
    let ready = 0;
    try {
      ready = (await json<{ readyConnections: number }>('/ready')).readyConnections;
    } catch (error) {
      // With no connection to Cloudflare it answers 503; anything else is a real failure.
      if (!(error instanceof Error && error.message === 'answered 503')) throw error;
    }
    return {
      active: false,
      alerts: ready ? [] : [{ id: 'down', level: 'error', title: t('down'), text: t('downText') }],
      views: [{
        id: 'tunnel', label: t('tunnel'),
        body: { type: 'list', number: t(ready ? 'up' : 'off'), sub: t('connections', { count: ready }), rows: [] },
      }],
    };
  },
};
