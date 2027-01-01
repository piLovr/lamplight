import type { Connector, Context } from '../../packages/schema/src/connector.ts';

async function signedIn({ json, fields }: Pick<Context, 'json' | 'fields'>) {
  const { token } = await json('/api/tokens', { method: 'POST', body: { identity: fields.email, secret: fields.password } });
  return { Authorization: `Bearer ${token}` };
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'email' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, now }) {
    const headers = await signedIn({ json, fields });
    const [hosts, certificates] = await Promise.all([
      json<any[]>('/api/nginx/proxy-hosts', { headers }),
      json<any[]>('/api/nginx/certificates', { headers }),
    ]);
    const ending = certificates
      .map((c) => ({ id: Number(c.id), name: c.nice_name || c.domain_names?.[0], days: Math.floor((Date.parse(c.expires_on) - now) / 86_400_000), renews: c.provider === 'letsencrypt' }))
      .sort((a, b) => a.days - b.days);
    const renew = (c: (typeof ending)[number]) => (c.renews ? { id: `renew.${c.id}`, label: t('renew') } : undefined);
    const soon = ending.filter((c) => c.days < 14);
    const on = hosts.filter((h) => h.enabled);
    return {
      active: false,
      sites: on.flatMap((h) => (h.certificate_id ? (h.domain_names as string[]).filter((d) => !d.includes('*')).map((name) => ({ name, port: Number(h.forward_port) })) : [])),
      alerts: soon.map((c) => ({
        id: `certificate.${c.id}`, level: c.days < 3 ? 'error' : 'warning', title: t('ends', { days: c.days }), text: c.name,
        actions: [renew(c)].filter((a) => a !== undefined),
      })),
      views: [
        {
          id: 'hosts', label: t('hosts'),
          body: {
            type: 'list', number: on.length, unit: t('active'),
            sub: soon.length ? t('endsSoon', { count: soon.length, days: soon[0]!.days }) : t('allValid'), action: soon[0] && renew(soon[0]),
            rows: hosts.map((h) => ({ title: h.domain_names[0], value: `${h.forward_host}:${h.forward_port}`, dot: h.enabled ? '#7fd6a6' : '#8a877d' })),
          },
        },
        {
          id: 'certificates', label: t('certificates'),
          body: {
            type: 'list', number: certificates.length, sub: t('certificates'),
            rows: ending.map((c) => ({ title: c.name, value: t('days', { days: c.days }), action: c.days < 30 ? renew(c) : undefined })),
          },
        },
      ],
    };
  },
  async act({ json, fields }, action) {
    const id = /^renew\.(\d+)$/.exec(action)?.[1];
    if (!id) throw new Error('unknown action');
    await json(`/api/nginx/certificates/${id}/renew`, { method: 'POST', headers: await signedIn({ json, fields }) });
  },
};
