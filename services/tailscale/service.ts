import type { Connector } from '../../packages/schema/src/connector.ts';

interface Device { hostname: string; lastSeen: string; connectedToControl?: boolean; updateAvailable?: boolean; expires?: string; keyExpiryDisabled?: boolean }

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, now }) {
    const { devices } = await json<{ devices: Device[] }>('/api/v2/tailnet/-/devices', { headers: { Authorization: `Bearer ${fields.apiKey}` } });
    const online = (d: Device) => d.connectedToControl ?? now - Date.parse(d.lastSeen) < 5 * 60_000;
    // A key that runs out cuts a machine off, so a week's notice is worth a mark.
    const ending = devices.filter((d) => !d.keyExpiryDisabled && d.expires && Date.parse(d.expires) > now && Date.parse(d.expires) - now < 7 * 86_400_000);
    const old = devices.filter((d) => d.updateAvailable).length;
    const head = { type: 'list' as const, number: devices.filter(online).length, unit: t('online'), sub: old ? t('ofOld', { total: devices.length, count: old }) : t('of', { total: devices.length }) };
    const row = (d: Device) => ({
      title: d.hostname, dot: online(d) ? '#8fe0b0' : '#8a877d',
      value: online(d) ? t(d.updateAvailable ? 'update' : 'online') : t(d.updateAvailable ? 'seenOld' : 'seen', { when: { at: Date.parse(d.lastSeen), clock: true } }),
    });
    return {
      active: false,
      alerts: ending.length ? [{ id: 'expiry', level: 'warning', title: t('expiry'), text: t('expiryText', { name: ending[0]!.hostname }) }] : [],
      views: [
        { id: 'online', label: t('online'), body: { ...head, rows: devices.filter(online).map(row) } },
        { id: 'devices', label: t('all'), body: { ...head, rows: [...devices].sort((a, b) => Number(online(b)) - Number(online(a))).map(row) } },
      ],
    };
  },
};
