import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true, optional: true }],
  size: 's',
  sizes: ['s', 'w'],
  async poll({ json, fields, t }) {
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
          type: 'list', number: t(up ? 'on' : 'off'), sub: ip.country ?? '',
          rows: [{ title: t('ip'), value: ip.public_ip || '–' }, ...(ip.city ? [{ title: t('city'), value: ip.city }] : [])],
        },
      }],
    };
  },
};
