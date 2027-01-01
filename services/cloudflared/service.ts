import type { Connector, Context } from '../../packages/schema/src/connector.ts';

interface Site { host: string; ms?: number }

/** The public names the tunnel serves, each opened from outside every five minutes. */
async function reached({ json, memory, now, reach }: Context): Promise<Site[]> {
  const cached = memory.sites as { at: number; sites: Site[] } | undefined;
  if (cached && now - cached.at < 300_000) return cached.sites;
  const config = await json<{ config?: { ingress?: { hostname?: string }[] } }>('/config').catch(() => undefined);
  const hosts = [...new Set((config?.config?.ingress ?? []).flatMap((i) => i.hostname || []))].filter((h) => !h.includes('*')).slice(0, 20);
  const sites = await Promise.all(hosts.map(async (host) => ({ host, ms: await reach(host) })));
  memory.sites = { at: now, sites };
  return sites;
}

export const connector: Connector = {
  fields: [{ id: 'url' }],
  size: 's',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { json, t } = context;
    let ready = 0;
    try {
      ready = (await json<{ readyConnections: number }>('/ready')).readyConnections;
    } catch (error) {
      // With no connection to Cloudflare it answers 503; anything else is a real failure.
      if (!(error instanceof Error && error.message === 'answered 503')) throw error;
    }
    const sites = ready ? await reached(context) : [];
    const up = sites.filter((s) => s.ms !== undefined).length;
    return {
      active: false,
      alerts: ready ? [] : [{ id: 'down', level: 'error', title: t('down'), text: t('downText') }],
      views: [...(sites.length ? [{
        id: 'sites', label: t('sites'),
        body: {
          type: 'list' as const, number: `${up} / ${sites.length}`, sub: t('reachable'), action: { id: 'check', label: t('check') },
          rows: sites.map((s) => (s.ms === undefined ? { title: s.host, value: t('silent'), dot: '#ff7360' } : { title: s.host, value: `${s.ms} ms` })),
        },
      }] : []), {
        id: 'tunnel', label: t('tunnel'),
        body: { type: 'list', number: t(ready ? 'up' : 'off'), sub: t('connections', { count: ready }), rows: [] },
      }],
    };
  },
  async act({ memory }, action) {
    if (action !== 'check') throw new Error('unknown action');
    delete memory.sites;
  },
};
