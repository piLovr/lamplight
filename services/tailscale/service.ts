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
    return {
      active: false,
      alerts: ending.length ? [{ id: 'expiry', level: 'warning', title: t('expiry'), text: t('expiryText', { name: ending[0]!.hostname }) }] : [],
      views: [{
        id: 'devices', label: t('devices'),
        body: {
          type: 'list', number: String(devices.filter(online).length), sub: t('of', { total: devices.length }),
          rows: [...devices].sort((a, b) => Number(online(b)) - Number(online(a))).map((d) => ({
            title: d.hostname, value: t(online(d) ? 'online' : 'away'), ...(d.updateAvailable ? { detail: t('update') } : {}),
          })),
        },
      }],
    };
  },
};
