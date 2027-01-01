import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { Authorization: `Basic ${Buffer.from(`${fields.user}:${fields.password}`).toString('base64')}` } };
    const names = (await json<string[]>('/_all_dbs', request)).filter((n) => !n.startsWith('_'));
    const databases = await Promise.all(names.slice(0, 20).map((n) => json<{ doc_count: number; sizes: { file: number } }>(`/${encodeURIComponent(n)}`, request).then((d) => ({ name: n, ...d }))));
    const total = databases.reduce((sum, d) => sum + d.sizes.file, 0);
    return {
      active: false,
      views: [{
        id: 'vaults', label: t('vaults'),
        body: {
          type: 'list', number: `${(total / 1e6).toFixed(0)} MB`, sub: t('count', { count: names.length }),
          rows: databases.map((d) => ({ title: d.name, value: `${(d.sizes.file / 1e6).toFixed(1)} MB`, detail: t('documents', { count: d.doc_count }) })),
        },
      }],
    };
  },
};
