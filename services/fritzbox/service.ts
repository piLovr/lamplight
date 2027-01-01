import type { Connector, Context, Data } from '../../packages/schema/src/connector.ts';

// The UPnP part of the Fritzbox answers without a login; only the devices need one.
// It has to be allowed under Home network > Network > Network settings.
async function soap({ text, fields }: Context, control: string, service: string, action: string) {
  const answer = await text(`/igdupnp/control/${control}`, {
    method: 'POST',
    // UPnP has a port of its own, which an address without one leaves out.
    ...(new URL(fields.url!).port ? {} : { port: 49000 }),
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `urn:schemas-upnp-org:service:${service}:1#${action}` },
    body: `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action} xmlns:u="urn:schemas-upnp-org:service:${service}:1"/></s:Body></s:Envelope>`,
  });
  return (tag: string) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(answer)?.[1] ?? '';
}

// Who uses the line is only told to a signed-in user, by the web interface.
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
async function pbkdf2(secret: Uint8Array<ArrayBuffer>, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations }, key, 256));
}

/** AVM's answer to `2$iterations$salt$iterations$salt`. */
export async function answer(challenge: string, password: string) {
  const [, first, salt1, second, salt2] = challenge.split('$');
  const inner = await pbkdf2(new TextEncoder().encode(password), salt1!, Number(first));
  return `${salt2}$${hex(await pbkdf2(inner, salt2!, Number(second)))}`;
}

/** The web interface is on the usual port, whatever the address says for UPnP. */
const web = ({ fields }: Context) => (new URL(fields.url!).protocol === 'https:' ? 443 : 80);
const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '';
/** A refused login makes the box wait longer each time, so it is not repeated at once. */
const PAUSE = 10 * 60_000;

async function login(context: Context): Promise<string> {
  const { text, fields, memory, now } = context;
  if (now < ((memory.refused as number) ?? 0)) throw new Error('refused');
  const page = '/login_sid.lua?version=2';
  const hello = await text(page, { port: web(context) });
  const challenge = tag(hello, 'Challenge');
  if (!challenge.startsWith('2$') || Number(tag(hello, 'BlockTime')) > 0) throw new Error('refused');
  const reply = await text(page, {
    method: 'POST', port: web(context),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: fields.user!, response: await answer(challenge, fields.password!) }).toString(),
  });
  const sid = tag(reply, 'SID');
  if (!/[^0]/.test(sid)) {
    memory.refused = now + PAUSE;
    throw new Error('refused');
  }
  return (memory.sid = sid);
}

/** Samples in bytes per second. */
interface Usage { landeviceUid: string; type: string; upstream: number[]; downstream: number[] }
interface Monitor { devices: Usage[]; sampleInterval: number; lastSampleTime: number }
interface Subset { id: number; duration: number; consolidationType: string; sampleInterval: number }
type View = Data['views'][number];
type Text = ReturnType<Context['t']>;

/** Asks the web interface. A kept session may have run out; then one new login. */
async function signed<T>(context: Context, path: string): Promise<T> {
  const read = (sid: string) => context.json<T>(path, { port: web(context), headers: { Authorization: `AVM-SID ${sid}` } });
  const kept = context.memory.sid as string | undefined;
  return kept ? read(kept).catch(async () => read(await login(context))) : read(await login(context));
}

const sum = (samples: number[]) => samples.reduce((a, b) => a + (b || 0), 0);
const added = (rows: number[][]) => (rows[0] ?? []).map((_, i) => sum(rows.map((r) => r[i]!)));

/**
 * Whether the newest sample comes first is not documented. Two answers in a row
 * tell: what moved on by the time between them fits in one direction only.
 */
export function newestFirst(before: number[], after: number[], shift: number): boolean | undefined {
  if (shift <= 0 || shift >= after.length || before.length !== after.length) return;
  let forward = 0;
  let backward = 0;
  for (let i = 0; i + shift < after.length; i++) {
    forward += Math.abs(after[i]! - before[i + shift]!);
    backward += Math.abs(after[i + shift]! - before[i]!);
  }
  return forward === backward ? undefined : backward < forward;
}

const COLORS = ['#ff8f8f', '#f2dc5a', '#7d86ff', '#7fdca4', '#d9a6f0', '#6cc9fd', '#ffb27a', '#5fd3c4', '#c8e06a', '#f49ac1', '#a3b8ff', '#e0c08a', '#b6e3a8', '#c79bff'];
const REST = '#8d8a80';
const BARS = 48;

interface Line { name: Text; rest?: boolean; color: string; down: number[]; up: number[] }

/** One line per name: a computer on cable and on wireless is listed twice by the box. */
function byName(context: Context, usage: Usage[], names: Map<string, string>): Line[] {
  const { memory, t } = context;
  const grouped = new Map<string, { down: number[][]; up: number[][] }>();
  for (const d of usage) {
    const name = d.type === 'device' ? (names.get(d.landeviceUid) ?? '') : d.type === 'own' ? 'own' : '';
    const key = d.type === 'device' && name ? `d:${name}` : name === 'own' ? 'own' : 'rest';
    const group = grouped.get(key) ?? { down: [], up: [] };
    if (d.downstream.length) group.down.push(d.downstream);
    if (d.upstream.length) group.up.push(d.upstream);
    grouped.set(key, group);
  }
  const volume = (g: { down: number[][]; up: number[][] }) => sum(g.down.map(sum)) + sum(g.up.map(sum));
  const order = [...grouped].map(([key, g]) => ({ key, g, volume: volume(g) })).sort((a, b) => b.volume - a.volume);
  // A device keeps its color, whoever is busiest right now.
  const colors = (memory.colors ??= {}) as Record<string, string>;
  for (const { key, volume } of order) {
    if (key.startsWith('d:') && volume > 0) colors[key] ??= COLORS[Object.keys(colors).length] ?? REST;
  }
  return order.filter((o) => o.volume > 0).map(({ key, g }) => ({
    name: key.startsWith('d:') ? key.slice(2) : t(key === 'own' ? 'box' : 'rest'), ...(key === 'rest' ? { rest: true } : {}),
    color: colors[key] ?? REST, down: added(g.down), up: added(g.up),
  }));
}

/** As many bars as fit, each the average of its share of the samples. */
const bars = (samples: number[], n = BARS) =>
  samples.length <= n ? samples : Array.from({ length: n }, (_, i) => {
    const part = samples.slice(Math.floor((i * samples.length) / n), Math.floor(((i + 1) * samples.length) / n));
    return sum(part) / part.length;
  });

const MINUTES = 60_000;

/** What only a signed-in user sees. The lists of the last hours change slowly and cost the box a second each. */
async function devices(context: Context): Promise<{ live: View; top: View; down: number[]; up: number[]; active: number }> {
  const { memory, now, t } = context;
  const kept = memory.names as { at: number; names: Map<string, string> } | undefined;
  const monitor = await signed<Monitor>(context, '/api/v0/monitor/online/0');
  const names = kept && now - kept.at < 5 * MINUTES ? kept.names
    : new Map((await signed<{ landevice: { UID: string; name: string }[] }>(context, '/api/v0/generic/landevice')).landevice.map((d) => [d.UID, d.name]));
  if (names !== kept?.names) memory.names = { at: now, names };

  const total = added(monitor.devices.map((d) => d.downstream).filter((s) => s.length));
  const last = memory.last as { time: number; total: number[] } | undefined;
  const shift = last ? Math.round(((monitor.lastSampleTime - last.time) * 1000) / monitor.sampleInterval) : 0;
  memory.newestFirst = (last && newestFirst(last.total, total, shift)) ?? memory.newestFirst;
  memory.last = { time: monitor.lastSampleTime, total };
  const ordered = (s: number[]) => (memory.newestFirst ? [...s].reverse() : s);
  const usage = monitor.devices.map((d) => ({ ...d, downstream: ordered(d.downstream), upstream: ordered(d.upstream) }));

  const lines = byName(context, usage, names);
  const stacked = (direction: 'down' | 'up'): View['body'] => {
    const shown = lines.filter((l) => l[direction].length);
    const rows = shown.map((l) => bars(l[direction]).map(mbit));
    // Whoever is quiet can be chosen too, and there is always a line for those left out.
    const quiet = [...new Set(names.values())].filter((n) => n && !shown.some((l) => l.name === n)).sort((a, b) => a.localeCompare(b));
    const latest = shown.map((l) => mbit(l[direction].at(-1)!));
    return {
      type: 'stacked', number: short(sum(latest)), unit: 'Mbit/s', sub: t(`${direction}Split`),
      series: [
        ...shown.map((l, i) => ({ name: l.name, color: l.color, now: short(latest[i]!), ...(l.rest ? { rest: true } : {}) })),
        ...(shown.some((l) => l.rest) ? [] : [{ name: t('rest'), color: REST, now: short(0), rest: true }]),
        ...quiet.map((name) => ({ name, color: (memory.colors as Record<string, string> | undefined)?.[`d:${name}`] ?? REST, now: short(0) })),
      ],
      points: (rows[0] ?? []).map((_, i) => rows.map((r) => r[i]!)),
    };
  };

  return {
    live: { id: 'live', label: t('live'), body: { type: 'options', options: (['down', 'up'] as const).map((d) => ({ id: d, label: t(d), body: stacked(d) })) } },
    top: { id: 'devices', label: t('top'), body: await top(context, names).catch(() => missing(context)) },
    down: added(lines.map((l) => l.down)), up: added(lines.map((l) => l.up)),
    active: usage.filter((d) => d.type === 'device' && sum(d.downstream) + sum(d.upstream) > 0).length,
  };
}

const missing = ({ t }: Context): View['body'] => ({ type: 'list', number: '–', rows: [{ title: t('noLogin'), detail: t('noLoginText') }] });

/** How much each device moved over the periods the box keeps. */
async function top(context: Context, names: Map<string, string>): Promise<View['body']> {
  const { memory, now, t } = context;
  const kept = memory.top as { at: number; body: View['body'] } | undefined;
  if (kept && now - kept.at < 5 * MINUTES) return kept.body;
  const subsets = (await signed<Subset[]>(context, '/api/v0/monitor/online/subsets')).filter((s) => s.consolidationType === 'average');
  const options = [];
  // One after another: the box is slow at this.
  for (const s of subsets.sort((a, b) => a.duration - b.duration).slice(0, 3)) {
    const { devices } = await signed<Monitor>(context, `/api/v0/monitor/online/${s.id}`);
    const all = byName(context, devices, names)
      .map((l) => ({ ...l, bytes: ((sum(l.down) + sum(l.up)) * s.sampleInterval) / 1000 }))
      .sort((a, b) => b.bytes - a.bytes);
    const [number, unit] = amount(sum(all.map((l) => l.bytes))).split(' ');
    const hours = s.duration / 3_600_000;
    const span = hours <= 48 ? t('spanHours', { count: Math.round(hours) }) : t('spanDays', { count: Math.round(hours / 24) });
    options.push({
      id: String(s.id), label: span,
      body: {
        type: 'list' as const, choose: true, number: number!, unit: unit!, sub: hours <= 48 ? t('inHours', { count: Math.round(hours) }) : t('inDays', { count: Math.round(hours / 24) }),
        rows: all.map((l) => ({ dot: l.color, title: l.name, value: amount(l.bytes), progress: l.bytes / (all[0]!.bytes || 1) })),
      },
    });
  }
  if (!options.length) throw new Error('nothing kept');
  const body = { type: 'options' as const, options };
  memory.top = { at: now, body };
  return body;
}

const short = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));
const amount = (bytes: number) => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : bytes >= 1e10 ? `${Math.round(bytes / 1e9)} GB` : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
const mbit = (bytes: number) => (bytes * 8) / 1e6;
const gigabytes = (bytes: number) => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(2)} TB` : `${(bytes / 1e9).toFixed(1)} GB`);

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user', optional: true }, { id: 'password', secret: true, optional: true }],
  size: 'l',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { t, memory, fields } = context;
    const signedIn = !!(fields.user && fields.password);
    // The rest of the widget needs no login and stays when that fails.
    const own = signedIn ? await devices(context).catch(() => { delete memory.sid; return undefined; }) : undefined;
    const [rates, status] = await Promise.all([
      soap(context, 'WANCommonIFC1', 'WANCommonInterfaceConfig', 'GetAddonInfos'),
      soap(context, 'WANIPConn1', 'WANIPConnection', 'GetStatusInfo'),
    ]);
    const history = (memory.history = [
      ...((memory.history as number[][]) ?? []), [Number(rates('NewByteReceiveRate')), Number(rates('NewByteSendRate'))],
    ].slice(-60)) as number[][];
    const down = (own?.down.length ? own.down : history.map((h) => h[0]!)).map(mbit);
    const up = (own?.up.length ? own.up : history.map((h) => h[1]!)).map(mbit);
    const online = status('NewConnectionStatus') === 'Connected';
    return {
      active: false,
      alerts: online ? [] : [{ id: 'offline', level: 'error', title: t('offline'), text: t('offlineText') }],
      views: [
        {
          id: 'traffic', label: t('speed'),
          body: {
            type: 'lines', lines: [down, up],
            figures: [
              { value: short(down.at(-1)!), unit: 'Mbit/s', label: t('down') }, { value: short(up.at(-1)!), unit: 'Mbit/s', label: t('up') },
              ...(own ? [{ value: String(own.active), unit: '', label: t('activeDevices') }] : []),
            ],
          },
        },
        ...(own ? [own.live, own.top] : signedIn ? [{ id: 'live', label: t('live'), body: missing(context) }] : []),
        {
          id: 'total', label: t('total'),
          body: {
            type: 'list', number: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesReceived64') || rates('NewTotalBytesReceived'))), sub: t('received'),
            rows: [
              { title: t('sent'), value: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesSent64') || rates('NewTotalBytesSent'))) },
              { title: t('connected'), value: t('hours', { count: Math.floor(Number(status('NewUptime')) / 3600) }) },
            ],
          },
        },
      ],
    };
  },
};
