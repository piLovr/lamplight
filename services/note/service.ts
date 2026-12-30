import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'text', multiline: true }],
  size: 'w',
  sizes: ['w', 'l'],
  async poll({ fields, t }) {
    return { active: false, views: [{ id: 'note', label: t('note'), body: { type: 'list', note: fields.text!, rows: [] } }] };
  },
};
