import type { Connector } from '../../packages/schema/src/connector.ts';

const SWITCHABLE = /^(light|switch)\.[a-z0-9_]+$/;
const CONTROLLABLE = /^(light|switch|fan|cover|input_boolean)\.[a-z0-9_]+$/;
const SCENE = /^scene\.[a-z0-9_]+$/;
// What lets someone into the house is shown, never switched from here.
const GUARDED = new Set(['garage', 'door', 'gate']);
const AREAS = `{% set ns = namespace(out=[]) %}{% for a in areas() %}{% set ns.out = ns.out + [[area_name(a), area_entities(a)|list]] %}{% endfor %}{{ ns.out|to_json }}`;
const READINGS = new Set(['temperature', 'humidity', 'carbon_dioxide', 'power', 'energy', 'door', 'window', 'motion', 'lock']);

const bearer = (token: string | undefined) => ({ Authorization: `Bearer ${token}` });

function item(s: any) {
  const [domain] = s.entity_id.split('.');
  const a = s.attributes ?? {};
  const base = { id: s.entity_id as string, name: String(a.friendly_name ?? s.entity_id) };
  if (CONTROLLABLE.test(s.entity_id) && !GUARDED.has(a.device_class)) {
    const on = s.state === 'on' || s.state === 'open';
    const level = domain === 'light' && on && a.brightness !== undefined ? a.brightness / 255
      : domain === 'cover' && a.current_position !== undefined ? a.current_position / 100 : undefined;
    return { ...base, on, ...(level === undefined ? {} : { level }) };
  }
  if (domain === 'lock' || domain === 'cover') return { ...base, value: String(s.state) };
  if (domain === 'climate') return a.temperature === undefined ? undefined : { ...base, value: `${a.temperature}°` };
  if ((domain === 'sensor' || domain === 'binary_sensor') && READINGS.has(a.device_class)) {
    const value = domain === 'binary_sensor' ? (s.state === 'on' ? 'open' : 'closed') : `${s.state} ${a.unit_of_measurement ?? ''}`.trim();
    if (s.state === 'unavailable' || s.state === 'unknown') return undefined;
    return { ...base, value: a.device_class === 'motion' ? (s.state === 'on' ? 'motion' : 'quiet') : value };
  }
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }, { id: 'entities', optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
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
  async home({ json, text, fields }) {
    const headers = bearer(fields.token);
    const states = await json<any[]>('/api/states', { headers });
    const byId = new Map(states.map((s) => [s.entity_id as string, s]));
    // Areas need an administrator's token; without them there is one list.
    let areas: [string, string[]][] = [];
    try {
      areas = JSON.parse(await text('/api/template', { method: 'POST', headers, body: { template: AREAS } }));
    } catch { /* one list instead */ }
    const placed = new Set<string>();
    const rooms = areas.map(([name, ids]) => {
      let value: string | undefined;
      const items = ids.flatMap((id) => {
        const s = byId.get(id);
        if (!s) return [];
        placed.add(id);
        if (value === undefined && s.attributes?.device_class === 'temperature' && !Number.isNaN(Number(s.state))) {
          value = `${s.state} ${s.attributes.unit_of_measurement ?? '°'}`;
          return [];
        }
        return item(s) ?? [];
      });
      return { name, ...(value ? { value } : {}), items };
    }).filter((r) => r.items.length || r.value);
    // Outside of areas only what can be switched: sensors there are mostly noise.
    const rest = states.filter((s) => !placed.has(s.entity_id) && CONTROLLABLE.test(s.entity_id)).flatMap((s) => item(s) ?? []);
    if (rest.length) rooms.push({ name: '', items: rest });
    const scenes = states.filter((s) => SCENE.test(s.entity_id)).map((s) => ({ id: s.entity_id, name: String(s.attributes?.friendly_name ?? s.entity_id) }));
    return { rooms, scenes };
  },
  async control({ json, fields }, id) {
    const domain = SCENE.test(id) ? 'scene/turn_on' : CONTROLLABLE.test(id) ? 'homeassistant/toggle' : undefined;
    if (!domain) throw new Error('unknown entity');
    await json(`/api/services/${domain}`, { method: 'POST', headers: bearer(fields.token), body: { entity_id: id } });
  },
  async act({ json, fields }, action) {
    if (!SWITCHABLE.test(action)) throw new Error('unknown action');
    await json('/api/services/homeassistant/toggle', {
      method: 'POST', headers: { Authorization: `Bearer ${fields.token}` }, body: { entity_id: action },
    });
  },
};
