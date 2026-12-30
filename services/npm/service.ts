import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'email' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, now }) {
    const { token } = await json('/api/tokens', { method: 'POST', body: { identity: fields.email, secret: fields.password } });
    const headers = { Authorization: `Bearer ${token}` };
    const [hosts, certificates] = await Promise.all([
      json<any[]>('/api/nginx/proxy-hosts', { headers }),
      json<any[]>('/api/nginx/certificates', { headers }),
    ]);
    const ending = certificates
      .map((c) => ({ id: Number(c.id), name: c.nice_name || c.domain_names?.[0], days: Math.floor((Date.parse(c.expires_on) - now) / 86_400_000) }))
      .sort((a, b) => a.days - b.days);
    return {
      active: false,
      alerts: ending.filter((c) => c.days < 14).map((c) => ({
        id: `certificate.${c.id}`, level: c.days < 3 ? 'error' : 'warning', title: t('ends', { days: c.days }), text: c.name,
      })),
      views: [
        {
          id: 'hosts', label: t('hosts'),
          body: {
            type: 'list', number: String(hosts.filter((h) => h.enabled).length), sub: t('active'),
            rows: hosts.map((h) => ({ title: h.domain_names[0], value: `${h.forward_host}:${h.forward_port}`, dot: h.enabled ? '#7fd6a6' : '#8a877d' })),
          },
        },
        {
          id: 'certificates', label: t('certificates'),
          body: {
            type: 'list', number: String(certificates.length), sub: t('certificates'),
            rows: ending.map((c) => ({ title: c.name, value: t('days', { days: c.days }) })),
          },
        },
      ],
    };
  },
};
