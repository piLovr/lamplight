import type { Connector } from '../../packages/schema/src/connector.ts';

const SWITCHABLE = /^(light|switch)\.[a-z0-9_]+$/;

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }, { id: 'entities', optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const states = await json<any[]>('/api/states', { headers: { Authorization: `Bearer ${fields.token}` } });
    const chosen = (fields.entities ?? '').split(/[\s,]+/).filter(Boolean);
    const all = states.filter((s) => SWITCHABLE.test(s.entity_id));
    // Without a choice: what is on comes first.
    const shown = chosen.length
      ? chosen.flatMap((id) => all.find((s) => s.entity_id === id) ?? [])
      : [...all].sort((a, b) => Number(b.state === 'on') - Number(a.state === 'on'));
    const on = all.filter((s) => s.state === 'on').length;
    return {
      active: false,
      views: [{
        id: 'switches', label: t('switches'),
        body: {
          type: 'list', number: String(on), sub: t('on'),
          rows: shown.map((s) => ({
            title: s.attributes?.friendly_name ?? s.entity_id,
            dot: s.state === 'on' ? '#f7c948' : '#8a877d',
            action: { id: s.entity_id, label: t(s.state === 'on' ? 'turnOff' : 'turnOn') },
          })),
        },
      }],
    };
  },
  async act({ json, fields }, action) {
    if (!SWITCHABLE.test(action)) throw new Error('unknown action');
    await json('/api/services/homeassistant/toggle', {
      method: 'POST', headers: { Authorization: `Bearer ${fields.token}` }, body: { entity_id: action },
    });
  },
};
