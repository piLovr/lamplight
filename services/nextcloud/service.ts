import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t, memory, now }) {
    const auth = Buffer.from(`${fields.user}:${fields.password}`).toString('base64');
    const request = { headers: { Authorization: `Basic ${auth}`, 'OCS-APIRequest': 'true' } };
    const answer = await json<any>('/ocs/v2.php/apps/serverinfo/api/v1/info?format=json', request);
    const { nextcloud, activeUsers } = answer.ocs.data;
    // Adding up everyone's files and looking for a newer version takes the server a while, so that is done once an hour.
    let slow = memory.slow as { at: number; used?: number; update?: string } | undefined;
    if (!slow || now - slow.at > 3_600_000) {
      const [people, news] = await Promise.all([
        json<any>('/ocs/v2.php/cloud/users/details?format=json', request).catch(() => undefined),
        json<any>('/ocs/v2.php/apps/serverinfo/api/v1/info?format=json&skipApps=true&skipUpdate=false', request).catch(() => undefined),
      ]);
      const users: any[] = Object.values(people?.ocs?.data?.users ?? {});
      const update = news?.ocs?.data?.nextcloud?.system?.update;
      memory.slow = slow = {
        at: now, used: users.length ? users.reduce((n, u) => n + Math.max(0, Number(u.quota?.used ?? 0)), 0) : undefined,
        update: update?.available ? String(update.available_version ?? '') : update ? '' : undefined,
      };
    }
    return {
      active: false,
      views: [{
        id: 'server', label: t('server'),
        body: {
          type: 'list',
          ...(slow.used === undefined ? { number: activeUsers.last24hours ?? activeUsers.last5minutes, sub: t('active') } : { number: Math.round(slow.used / 1e9), unit: 'GB', sub: t('activeToday', { count: activeUsers.last24hours ?? 0 }) }),
          rows: [
            { title: t('files'), value: Number(nextcloud.storage.num_files) },
            { title: t('version'), value: slow.update ? t('update', { version: slow.update }) : slow.update === '' ? t('upToDate') : String(nextcloud.system.version ?? '–') },
            { title: t('users'), value: Number(nextcloud.storage.num_users), late: true },
            { title: t('free'), value: `${(nextcloud.system.freespace / 1e9).toFixed(0)} GB`, late: true },
          ],
        },
      }],
    };
  },
};
