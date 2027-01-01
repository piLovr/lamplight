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

interface Device { landeviceUid: string; type: string; upstream: number[]; downstream: number[] }

async function devices(context: Context): Promise<Data['views'][number]> {
  const { json, memory, t } = context;
  const read = async (sid: string) => {
    const options = { port: web(context), headers: { Authorization: `AVM-SID ${sid}` } };
    return Promise.all([
      json<{ devices: Device[] }>('/api/v0/monitor/online/0', options),
      json<{ landevice: { UID: string; name: string }[] }>('/api/v0/generic/landevice', options),
    ]);
  };
  const view = { id: 'devices', label: t('devices') };
  try {
    const kept = memory.sid as string | undefined;
    // A kept session may have run out; then one new login.
    const [monitor, known] = await (kept ? read(kept).catch(async () => read(await login(context))) : read(await login(context)));
    const names = new Map(known.landevice.map((d) => [d.UID, d.name]));
    // Bytes per second; the average over all samples, which are the last ten minutes.
    const rate = (samples: number[]) => mbit(samples.reduce((a, b) => a + b, 0) / (samples.length || 1));
    const all = monitor.devices
      .map((d) => ({ name: names.get(d.landeviceUid), type: d.type, down: rate(d.downstream), up: rate(d.upstream) }))
      .filter((d) => d.type === 'device' || d.down + d.up >= 0.005)
      .sort((a, b) => b.down + b.up - (a.down + a.up));
    const total = all.reduce((sum, d) => sum + d.down + d.up, 0) || 1;
    return {
      ...view,
      body: {
        type: 'list', number: String(all.filter((d) => d.type === 'device').length), sub: t('average'),
        rows: all.map((d) => ({
          title: d.name ?? t(d.type === 'own' ? 'box' : 'rest'),
          value: t('both', { down: d.down.toFixed(2), up: d.up.toFixed(2) }),
          progress: (d.down + d.up) / total,
        })),
      },
    };
  } catch {
    // The rest of the widget needs no login and stays.
    delete memory.sid;
    return { ...view, body: { type: 'list', number: '–', rows: [{ title: t('noLogin'), detail: t('noLoginText') }] } };
  }
}

const mbit = (bytes: number) => (bytes * 8) / 1e6;
const gigabytes = (bytes: number) => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(2)} TB` : `${(bytes / 1e9).toFixed(1)} GB`);

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user', optional: true }, { id: 'password', secret: true, optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { t, memory, fields } = context;
    const perDevice = fields.user && fields.password ? [await devices(context)] : [];
    const [rates, status] = await Promise.all([
      soap(context, 'WANCommonIFC1', 'WANCommonInterfaceConfig', 'GetAddonInfos'),
      soap(context, 'WANIPConn1', 'WANIPConnection', 'GetStatusInfo'),
    ]);
    const down = mbit(Number(rates('NewByteReceiveRate')));
    const up = mbit(Number(rates('NewByteSendRate')));
    const history = (memory.history = [...((memory.history as number[]) ?? []), down].slice(-60)) as number[];
    const peak = Math.max(1, ...history);
    const online = status('NewConnectionStatus') === 'Connected';
    return {
      active: false,
      alerts: online ? [] : [{ id: 'offline', level: 'error', title: t('offline'), text: t('offlineText') }],
      views: [{
        id: 'traffic', label: t('traffic'),
        body: {
          type: 'spark', number: down.toFixed(1), sub: t('rates', { up: up.toFixed(1) }),
          points: history.map((v) => v / peak), from: t('since'),
        },
      }, {
        id: 'total', label: t('total'),
        body: {
          type: 'list', number: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesReceived64') || rates('NewTotalBytesReceived'))), sub: t('received'),
          rows: [
            { title: t('sent'), value: gigabytes(Number(rates('NewX_AVM_DE_TotalBytesSent64') || rates('NewTotalBytesSent'))) },
            { title: t('connected'), value: t('hours', { count: Math.floor(Number(status('NewUptime')) / 3600) }) },
          ],
        },
      }, ...perDevice],
    };
  },
};
