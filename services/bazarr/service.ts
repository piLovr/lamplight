import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ json, fields, t }) {
    const badges = await json<{ episodes: number; movies: number; providers: number; status?: number }>('/api/badges', { headers: { 'X-API-KEY': fields.apiKey! } });
    return {
      active: false,
      alerts: badges.status ? [{ id: 'health', level: 'warning', title: t('problem'), text: t('problemText', { count: badges.status }) }] : [],
      views: [{
        id: 'missing', label: t('missing'),
        body: {
          type: 'list', number: String(badges.episodes + badges.movies), sub: t('subtitles'),
          rows: [
            { title: t('episodes'), value: String(badges.episodes) },
            { title: t('movies'), value: String(badges.movies) },
            { title: t('providers'), value: String(badges.providers) },
          ],
        },
      }],
    };
  },
};
