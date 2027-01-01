import type { Connector } from '../../packages/schema/src/connector.ts';
import type { HomeRoom } from '../../packages/schema/src/index.ts';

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
  if (domain === 'lock' || domain === 'cover') return { ...base, value: String(s.state), ...(['unlocked', 'open'].includes(s.state) ? { open: true } : {}) };
  if (domain === 'climate') return a.temperature === undefined ? undefined : { ...base, value: `${a.temperature}°` };
  if ((domain === 'sensor' || domain === 'binary_sensor') && READINGS.has(a.device_class)) {
    const value = domain === 'binary_sensor' ? (s.state === 'on' ? 'open' : 'closed') : `${s.state} ${a.unit_of_measurement ?? ''}`.trim();
    if (s.state === 'unavailable' || s.state === 'unknown') return undefined;
    return { ...base, value: a.device_class === 'motion' ? (s.state === 'on' ? 'motion' : 'quiet') : value,
      ...(domain === 'binary_sensor' && a.device_class !== 'motion' && s.state === 'on' ? { open: true } : {}) };
  }
}

/** A room's temperature, and not that of a router's or computer's processor standing in it. */
const livable = (s: any) => s.state !== '' && Number(s.state) <= (s.attributes.unit_of_measurement === '°F' ? 115 : 46);

/** Every meter: watts right now against the largest, and what was used so far. */
function usage(states: any[], placed: Set<string>): HomeRoom | undefined {
  const of = (kind: string) => states.filter((s) => s.entity_id.startsWith('sensor.') && s.attributes?.device_class === kind && s.state !== '' && Number.isFinite(Number(s.state)));
  const watts = (s: any) => Number(s.state) * (s.attributes.unit_of_measurement === 'kW' ? 1000 : 1);
  const power = of('power').sort((a, b) => watts(b) - watts(a));
  const meters = [...power, ...of('energy')];
  if (!meters.length) return undefined;
  for (const s of meters) placed.add(s.entity_id);
  const most = power[0] ? watts(power[0]) : 0;
  const reading = (s: any) => (s.attributes.device_class === 'power' ? `${Math.round(watts(s))} W` : `${Number(Number(s.state).toFixed(1))} ${s.attributes.unit_of_measurement ?? ''}`.trim());
  return {
    name: '', energy: true, ...(power[0] ? { value: reading(power[0]) } : {}),
    items: meters.slice(power[0] && meters.length > 1 ? 1 : 0, 12).map((s) => ({
      id: s.entity_id as string, name: String(s.attributes.friendly_name ?? s.entity_id), value: reading(s),
      ...(s.attributes.device_class === 'power' && most > 0 ? { level: Math.max(0, watts(s) / most) } : {}),
    })),
  };
}

/** The temperature worth showing: one that was asked for, a thermostat, or a sensor that measures the air's humidity too. */
function indoors(states: any[], chosen: string[]) {
  const numeric = (s: any) => s && s.state !== '' && !Number.isNaN(Number(s.state));
  const sensors = (kind: string) => states.filter((s) => s.entity_id.startsWith('sensor.') && s.attributes?.device_class === kind && numeric(s));
  const humidities = sensors('humidity');
  const stem = (s: any) => s.entity_id.replace(/_[^_]+$/, '');
  const partner = (s: any) => humidities.find((h) => stem(h) === stem(s));
  const name = (s: any) => String(s.attributes?.friendly_name ?? s.entity_id).replace(/[ ,:_-]*(temperatur[e]?|temp)$/i, '') || s.entity_id;
  const warm = sensors('temperature');
  const sensor = warm.find((s) => chosen.includes(s.entity_id));
  const thermostat = states.find((s) => s.entity_id.startsWith('climate.') && typeof s.attributes?.current_temperature === 'number');
  if (!sensor && thermostat) return { name: name(thermostat), value: String(thermostat.attributes.current_temperature), unit: '°', humidity: thermostat.attributes.current_humidity as number | undefined };
  const found = sensor ?? warm.find(partner);
  return found && { name: name(found), value: String(found.state), unit: String(found.attributes.unit_of_measurement ?? '°'), humidity: partner(found) && Math.round(Number(partner(found).state)) };
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }, { id: 'entities', optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, hidden }) {
    const every = await json<any[]>('/api/states', { headers: { Authorization: `Bearer ${fields.token}` } });
    const chosen = (fields.entities ?? '').split(/[\s,]+/).filter(Boolean);
    // The Home page decides what there is to see; the widget picks from that.
    const off = new Set(hidden);
    const states = every.filter((s) => !off.has(s.entity_id));
    const all = states.filter((s) => SWITCHABLE.test(s.entity_id));
    // Without a choice: what is on comes first.
    const shown = chosen.length
      ? chosen.flatMap((id) => all.find((s) => s.entity_id === id) ?? [])
      : [...all].sort((a, b) => Number(b.state === 'on') - Number(a.state === 'on'));
    const on = all.filter((s) => s.state === 'on').length;
    const climate = indoors(states, chosen);
    return {
      active: false,
      views: [{
        id: 'switches', label: t('switches'),
        body: {
          type: 'list', choose: true,
          ...(climate
            ? { number: climate.value, unit: climate.unit, sub: climate.humidity ? t('humidity', { name: climate.name, percent: climate.humidity }) : climate.name }
            : { number: on, unit: t('on'), ...(!all.length && off.size ? { sub: t('allHidden') } : {}) }),
          rows: shown.map((s) => ({
            title: s.attributes?.friendly_name ?? s.entity_id,
            value: t(s.state === 'on' ? 'on' : 'off'),
            on: s.state === 'on',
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
    // What the flat uses is one picture, wherever the plugs are.
    const energy = usage(states, placed);
    const rooms: HomeRoom[] = areas.map(([name, ids]) => {
      let value: string | undefined;
      const items = ids.flatMap((id) => {
        const s = byId.get(id);
        if (!s || placed.has(id)) return [];
        placed.add(id);
        if (value === undefined && s.attributes?.device_class === 'temperature' && livable(s)) {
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
    if (energy) rooms.push(energy);
    const pressed = states.filter((s) => SCENE.test(s.entity_id) && Date.parse(s.state)).sort((a, b) => Date.parse(b.state) - Date.parse(a.state))[0];
    const scenes = states.filter((s) => SCENE.test(s.entity_id)).map((s) => ({ id: s.entity_id, name: String(s.attributes?.friendly_name ?? s.entity_id), ...(s === pressed ? { on: true } : {}) }));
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
