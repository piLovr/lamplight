import type { Connector, Context, Proxy } from '../../packages/schema/src/connector.ts';

async function signedIn({ json, fields }: Pick<Context, 'json' | 'fields'>) {
  const { token } = await json('/api/tokens', { method: 'POST', body: { identity: fields.email, secret: fields.password } });
  return { Authorization: `Bearer ${token}` };
}

const named = (names: string[]) => names.filter((d) => !d.includes('*'));

const proxy: Proxy = {
  async read(context) {
    const headers = await signedIn(context);
    const [hosts, certificates, access] = await Promise.all([
      context.json<any[]>('/api/nginx/proxy-hosts', { headers }),
      context.json<any[]>('/api/nginx/certificates', { headers }),
      context.json<any[]>('/api/nginx/access-lists', { headers }),
    ]);
    return {
      routes: hosts.map((h) => ({
        id: String(h.id), names: h.domain_names, scheme: h.forward_scheme === 'https' ? 'https' : 'http', host: String(h.forward_host), port: Number(h.forward_port), secure: !!h.certificate_id, on: !!h.enabled,
      })),
      // Never the whole answer: for an uploaded certificate it holds the key as well.
      certificates: certificates.map((c) => ({ id: String(c.id), name: c.nice_name || c.domain_names?.[0] || String(c.id), names: c.domain_names ?? [] })),
      access: access.map((a) => ({ id: String(a.id), name: a.name })),
    };
  },
  async add(context, r) {
    const safe = !!r.certificate;
    await context.json('/api/nginx/proxy-hosts', {
      method: 'POST', headers: await signedIn(context),
      body: {
        domain_names: [r.name], forward_scheme: r.scheme, forward_host: r.host, forward_port: r.port,
        certificate_id: Number(r.certificate) || 0, access_list_id: Number(r.access) || 0,
        allow_websocket_upgrade: r.websockets, caching_enabled: r.cache, block_exploits: r.exploits,
        ssl_forced: safe && r.force, http2_support: safe && r.http2, hsts_enabled: safe && r.force && r.hsts, hsts_subdomains: safe && r.force && r.hsts && r.hstsSub,
        // Older versions turn down a field they do not know.
        ...(safe && r.trust ? { trust_forwarded_proto: true } : {}),
        advanced_config: r.extra, locations: [], meta: {},
      },
    });
  },
  async remove(context, id) {
    await context.json(`/api/nginx/proxy-hosts/${Number(id)}`, { method: 'DELETE', headers: await signedIn(context) });
  },
};

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'email' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  proxy,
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
      sites: on.flatMap((h) => named(h.domain_names).map((name) => ({ name, host: String(h.forward_host), port: Number(h.forward_port), secure: !!h.certificate_id }))),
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
