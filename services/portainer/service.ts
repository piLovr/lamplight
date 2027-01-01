import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const request = { headers: { 'X-API-Key': fields.token! } };
    const [environments, stacks] = await Promise.all([
      json<{ Id: number }[]>('/api/endpoints', request),
      json<{ Id: number; Name: string; Status: number; Type: number; EndpointId: number }[]>('/api/stacks', request),
    ]);
    const running = stacks.filter((s) => s.Status === 1).length;
    return {
      active: false,
      // Where "Edit in Portainer" leads for a container of the first environment.
      containerPage: environments[0] ? `/#!/${environments[0].Id}/docker/containers/{id}` : undefined,
      views: [{
        id: 'stacks', label: t('stacks'),
        body: {
          type: 'list', number: String(running), sub: t('of', { total: stacks.length }),
          rows: [...stacks].sort((a, b) => a.Status - b.Status || a.Name.localeCompare(b.Name)).map((s) => ({
            title: s.Name, value: t(s.Status === 1 ? 'running' : 'stopped'),
            href: `${fields.url!.replace(/\/+$/, '')}/#!/${s.EndpointId}/docker/stacks/${encodeURIComponent(s.Name)}?id=${s.Id}&type=${s.Type}&regular=true`,
          })),
        },
      }],
    };
  },
};
