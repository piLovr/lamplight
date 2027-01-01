import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }],
  size: 's',
  sizes: ['s', 'w'],
  installs: 'update',
  async poll({ text, fields, t }) {
    const metrics = await text('/v1/metrics', { headers: { Authorization: `Bearer ${fields.token}` } });
    const value = (name: string) => Number(new RegExp(`^${name}\\s+([0-9.e+]+)`, 'm').exec(metrics)?.[1] ?? 0);
    const failed = value('watchtower_containers_failed');
    return {
      active: false,
      alerts: failed ? [{ id: 'failed', level: 'warning', title: t('problem'), text: t('problemText', { count: failed }) }] : [],
      views: [{
        id: 'last', label: t('last'),
        body: {
          type: 'list', number: String(value('watchtower_containers_updated')), sub: t('updated'),
          action: { id: 'update', label: t('update'), confirm: true, ask: t('ask') },
          rows: [
            { title: t('scanned'), value: String(value('watchtower_containers_scanned')) },
            { title: t('failed'), value: String(failed) },
            { title: t('runs'), value: String(value('watchtower_scans_total')) },
          ],
        },
      }],
    };
  },
  async act({ text, fields, memory }, action) {
    if (action !== 'update') throw new Error('unknown action');
    // Watchtower answers when it is through, which can take minutes, so nobody waits for it.
    memory.update = text('/v1/update', { method: 'POST', headers: { Authorization: `Bearer ${fields.token}` } }).catch(() => undefined);
  },
};
