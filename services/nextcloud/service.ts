import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const auth = Buffer.from(`${fields.user}:${fields.password}`).toString('base64');
    const answer = await json<any>('/ocs/v2.php/apps/serverinfo/api/v1/info?format=json', {
      headers: { Authorization: `Basic ${auth}`, 'OCS-APIRequest': 'true' },
    });
    const { nextcloud, activeUsers } = answer.ocs.data;
    return {
      active: false,
      views: [{
        id: 'server', label: t('server'),
        body: {
          type: 'list', number: String(activeUsers.last5minutes), sub: t('active'),
          rows: [
            { title: t('users'), value: String(nextcloud.storage.num_users) },
            { title: t('files'), value: String(nextcloud.storage.num_files) },
            { title: t('free'), value: `${(nextcloud.system.freespace / 1e9).toFixed(0)} GB` },
          ],
        },
      }],
    };
  },
};
