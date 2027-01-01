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
    const stats = await json<Record<string, { lastFile?: { at?: string } }>>('/rest/stats/folder', request).catch((): Record<string, { lastFile?: { at?: string } }> => ({}));
    // Folders in which nothing ever changed carry a date from before there were computers.
    const changed = (id: string) => Math.max(0, Date.parse(stats[id]?.lastFile?.at ?? '') || 0);
    const states = await Promise.all(folders.map(async (f) => {
      const status = f.paused ? undefined : await json<{ state: string; needBytes: number; globalBytes: number }>(`/rest/db/status?folder=${encodeURIComponent(f.id)}`, request);
      return { name: f.label || f.id, at: changed(f.id), state: status?.state ?? 'paused', done: status?.globalBytes ? 1 - status.needBytes / status.globalBytes : 1 };
    }));
    const others = devices.filter((d) => d.deviceID !== self.myID);
    const last = Math.max(0, ...states.map((s) => s.at));
    const inSync = states.filter((s) => s.done >= 1).length;
    const failed = states.filter((s) => s.state === 'error');
    return {
      active: states.some((s) => s.state === 'syncing'),
      alerts: failed.length ? [{ id: 'folder', level: 'warning', title: t('problem'), text: t('problemText', { name: failed[0]!.name }) }] : [],
      views: [
        {
          id: 'folders', label: t('folders'),
          body: {
            type: 'list',
            ...(last ? { number: { at: last, clock: true }, sub: t('lastChange', { count: inSync, total: states.length }) } : { number: inSync, sub: t('inSync', { total: states.length }) }),
            action: { id: 'rescan', label: t('rescan') },
            rows: states.map((s) => (s.done < 1 ? { title: s.name, progress: s.done } : { title: s.name, value: t(s.state === 'paused' ? 'paused' : s.state === 'error' ? 'failed' : 'upToDate'), ...(s.at && s.state !== 'paused' && s.state !== 'error' ? { value: { at: s.at, clock: true } } : {}) })),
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
  async act({ text, fields }, action) {
    if (action !== 'rescan') throw new Error('unknown action');
    await text('/rest/db/scan', { method: 'POST', headers: { 'X-API-Key': fields.apiKey! } });
  },
};
