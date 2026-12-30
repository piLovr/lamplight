import type { Connector } from '../../packages/schema/src/connector.ts';

// One link a line: "Name | address".
export const connector: Connector = {
  fields: [{ id: 'links', multiline: true }],
  size: 'w',
  sizes: ['w', 'l'],
  async poll({ fields, t }) {
    const rows = fields.links!.split('\n').flatMap((line) => {
      const [name = '', ...rest] = line.split('|');
      const text = (rest.join('|') || name).trim();
      const url = URL.parse(/^[a-z]+:\/\//i.test(text) ? text : `http://${text}`);
      // Nothing but web pages: a "javascript:" link would run here.
      if (!text || !url || !/^https?:$/.test(url.protocol)) return [];
      return [{ title: rest.length ? name.trim() : url.host, value: url.host, href: url.href }];
    });
    return { active: false, views: [{ id: 'links', label: t('links'), body: { type: 'list', rows } }] };
  },
};
