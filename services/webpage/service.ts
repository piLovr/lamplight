import type { Connector } from '../../packages/schema/src/connector.ts';

/** Whether a page answers, and how fast. A click on the title opens it. */
export const connector: Connector = {
  fields: [{ id: 'url' }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ text, t }) {
    const before = performance.now();
    const up = await text('', { follow: true }).then(() => true, () => false);
    const ms = Math.round(performance.now() - before);
    return {
      active: false,
      views: [{ id: 'page', label: t('page'), body: { type: 'list', number: up ? String(ms) : '–', unit: up ? 'ms' : '', sub: t(up ? 'answers' : 'silent'), rows: [] } }],
    };
  },
};
