import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true, optional: true }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ json, fields, t, behind }) {
    const request = fields.apiKey ? { headers: { 'X-API-Key': fields.apiKey } } : {};
    const [vpn, ip] = await Promise.all([
      json<{ status: string }>('/v1/vpn/status', request),
      json<{ public_ip?: string; country?: string; city?: string }>('/v1/publicip/ip', request),
    ]);
    const up = vpn.status === 'running';
    return {
      active: false,
      alerts: up ? [] : [{ id: 'down', level: 'error', title: t('down'), text: t('downText') }],
      views: [{
        id: 'vpn', label: 'VPN',
        body: {
          type: 'list', number: t(up ? 'on' : 'off'), sub: up && (ip.city || ip.country) ? t('leaving', { place: ip.city || ip.country! }) : '',
          ...(up ? { action: { id: 'renew', label: t('renew'), confirm: true } } : {}),
          rows: [...(behind.length ? [{ title: t('protects'), value: behind.join(', ') }] : []), { title: t('ip'), value: ip.public_ip || '–' }, ...(ip.country ? [{ title: t('country'), value: ip.country }] : [])],
        },
      }],
    };
  },
  // Gluetun picks a server anew whenever the VPN starts.
  async act({ json, fields }, action) {
    if (action !== 'renew') throw new Error('unknown action');
    const set = (status: string) => json('/v1/vpn/status', { method: 'PUT', body: { status }, ...(fields.apiKey ? { headers: { 'X-API-Key': fields.apiKey } } : {}) });
    await set('stopped');
    await set('running');
  },
};
