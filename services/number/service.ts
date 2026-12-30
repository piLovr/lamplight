import type { Connector } from '../../packages/schema/src/connector.ts';

/** One value out of a JSON answer, named by its path such as "requests.today". */
export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'path' }, { id: 'unit', optional: true }, { id: 'token', secret: true, optional: true }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ json, fields, t }) {
    const answer = await json('', fields.token ? { headers: { Authorization: `Bearer ${fields.token}` } } : { follow: true });
    const value = fields.path!.split('.').reduce<any>((at, key) => at?.[key], answer);
    const shown = typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? String(value).slice(0, 24) : '–';
    return { active: false, views: [{ id: 'value', label: t('value'), body: { type: 'list', number: shown, unit: fields.unit ?? '', sub: fields.path!, rows: [] } }] };
  },
};
