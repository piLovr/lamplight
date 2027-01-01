import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { 'X-API-Key': fields.apiKey! } };
    const [folders, devices, { connections }, self] = await Promise.all([
      json<{ id: string; label: string; paused: boolean }[]>('/rest/config/folders', request),
      json<{ deviceID: string; name: string }[]>('/rest/config/devices', request),
      json<{ connections: Record<string, { connected: boolean }> }>('/rest/system/connections', request),
      json<{ myID: string }>('/rest/system/status', request),
    ]);
    const states = await Promise.all(folders.map(async (f) => {
      const status = f.paused ? undefined : await json<{ state: string; needBytes: number; globalBytes: number }>(`/rest/db/status?folder=${encodeURIComponent(f.id)}`, request);
      return { name: f.label || f.id, state: status?.state ?? 'paused', done: status?.globalBytes ? 1 - status.needBytes / status.globalBytes : 1 };
    }));
    const others = devices.filter((d) => d.deviceID !== self.myID);
    const failed = states.filter((s) => s.state === 'error');
    return {
      active: states.some((s) => s.state === 'syncing'),
      alerts: failed.length ? [{ id: 'folder', level: 'warning', title: t('problem'), text: t('problemText', { name: failed[0]!.name }) }] : [],
      views: [
        {
          id: 'folders', label: t('folders'),
          body: {
            type: 'list', number: String(states.filter((s) => s.done >= 1).length), sub: t('inSync', { total: states.length }),
            rows: states.map((s) => (s.done < 1 ? { title: s.name, progress: s.done } : { title: s.name, value: t(s.state === 'paused' ? 'paused' : s.state === 'error' ? 'failed' : 'upToDate') })),
          },
        },
        {
          id: 'devices', label: t('devices'),
          body: {
            type: 'list', number: String(others.filter((d) => connections[d.deviceID]?.connected).length), sub: t('online', { total: others.length }),
            rows: others.map((d) => ({ title: d.name, value: t(connections[d.deviceID]?.connected ? 'connected' : 'away') })),
          },
        },
      ],
    };
  },
};
