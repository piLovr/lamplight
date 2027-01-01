import type { Connector, Context, Data, Part } from '../../packages/schema/src/connector.ts';
import type { Block, Row } from '../../packages/schema/src/index.ts';

const WEEK = 7 * 24 * 60;
const SPANS = [['session', 0], ['day', 24 * 60], ['week', WEEK]] as const;
/** Two looks this many minutes apart still belong to one visit. */
const GAP = 4;

type Visits = Record<string, [from: number, to: number][]>;
type ListBlock = Extract<Block, { type: 'list' }>;

/** The server only knows who is there now, so visits are written down minute by minute. */
function remember(kept: Record<string, unknown>, names: string[], minute: number): Visits {
  const visits = { ...(kept.visits as Visits | undefined) };
  for (const name of names) {
    const all = [...(visits[name] ?? [])];
    const last = all.at(-1);
    if (last && minute - last[1] <= GAP) all[all.length - 1] = [last[0], minute];
    else all.push([minute, minute]);
    visits[name] = all;
  }
  for (const [name, all] of Object.entries(visits)) {
    const recent = all.filter((v) => v[1] > minute - WEEK);
    if (recent.length) visits[name] = recent;
    else delete visits[name];
  }
  return (kept.visits = visits);
}

const length = (minutes: number, t: Context['t']) =>
  minutes < 60 ? t('minutes', { count: minutes }) : t('hoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });

/** Who played how long. `here` maps who is online to their level. */
function spans(visits: Visits, here: Map<string, number>, minute: number, t: Context['t']): Block {
  return {
    type: 'options',
    options: SPANS.map(([id, span]) => {
      const times = Object.entries(visits).map(([name, all]) => ({
        name,
        minutes: span ? all.reduce((n, [from, to]) => n + Math.max(0, to - Math.max(from, minute - span)), 0) : here.has(name) ? all.at(-1)![1] - all.at(-1)![0] : -1,
      })).filter((p) => (span ? p.minutes > 0 || here.has(p.name) : p.minutes >= 0)).sort((a, b) => b.minutes - a.minutes);
      const most = Math.max(1, ...times.map((p) => p.minutes));
      return {
        id, label: t(id),
        body: {
          type: 'list', number: span ? times.length : here.size, unit: t(span ? 'played' : 'online'),
          rows: times.map((p): Row => ({
            title: p.name, value: length(p.minutes, t), progress: p.minutes / most, dot: here.has(p.name) ? '#8fe0b0' : '#8a877d',
            ...(here.has(p.name) ? { detail: t('level', { level: here.get(p.name)! }) } : {}),
          })),
        },
      };
    }),
  };
}

export const connector: Connector = {
  // The REST API has to be switched on in the server settings (RESTAPIEnabled).
  fields: [{ id: 'url' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  always: true,
  async poll({ json, fields, t, now, kept }) {
    const headers = { Authorization: `Basic ${Buffer.from(`admin:${fields.password}`).toString('base64')}` };
    const [metrics, { players }, info] = await Promise.all([
      json('/v1/api/metrics', { headers }),
      json('/v1/api/players', { headers }),
      json('/v1/api/info', { headers }).catch(() => undefined),
    ]);
    const online = Number(metrics.currentplayernum);
    const minute = Math.floor(now / 60_000);
    const here = new Map((players as any[]).map((p) => [String(p.name), Number(p.level)]));
    const visits = remember(kept, [...here.keys()], minute);
    return {
      active: online > 0,
      views: [{
        id: 'servers', label: t('servers'),
        body: {
          type: 'list', number: online, unit: t('playing'), sub: t('of', { max: metrics.maxplayernum }),
          rows: [{
            title: String(info?.servername || 'Palworld'), value: `${online} / ${metrics.maxplayernum}`, container: fields.url,
            ...(online ? { ask: t('stopAsk', { count: online }) } : {}),
          }],
        },
      }, {
        id: 'players', label: t('players'), body: spans(visits, here, minute, t),
      }, {
        id: 'server', label: t('server'),
        body: {
          type: 'list', number: metrics.serverfps, unit: 'FPS', sub: t('fps'),
          rows: [
            { title: t('days'), value: metrics.days ?? '–' },
            { title: t('upFor'), value: t('hours', { count: Math.floor(Number(metrics.uptime ?? 0) / 3600) }) },
          ],
        },
      }],
    };
  },
  together: (parts, t) => join(parts, t),
};

/** Several servers in one widget: a line each, and everyone who plays on any of them. */
function join(parts: Part[], t: Context['t']): Data {
  const list = (part: Part, view: string) => part.data?.views.find((v) => v.id === view)?.body as ListBlock | undefined;
  const online = parts.reduce((n, p) => n + Number(list(p, 'servers')?.number ?? 0), 0);
  const players = parts.flatMap((p) => {
    const body = p.data?.views.find((v) => v.id === 'players')?.body;
    return body?.type === 'options' ? [{ name: p.name, options: body.options }] : [];
  });
  return {
    active: online > 0,
    views: [{
      id: 'servers', label: t('servers'),
      body: {
        type: 'list', number: online, unit: t('playing'), sub: t('serversOn', { count: parts.filter((p) => p.data).length, total: parts.length }),
        rows: parts.map((p) => ({ ...(list(p, 'servers')?.rows[0] ?? { container: p.url, detail: t('silent') }), title: p.name })),
      },
    }, {
      id: 'players', label: t('players'),
      body: {
        type: 'options',
        options: SPANS.map(([id, span]) => {
          const rows = players.flatMap((p) => (p.options.find((o) => o.id === id)?.body as ListBlock | undefined)?.rows.map((r) => ({ ...r, detail: p.name })) ?? [])
            .sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0));
          return { id, label: t(id), body: { type: 'list' as const, number: rows.length, unit: t(span ? 'played' : 'online'), rows } };
        }),
      },
    }, {
      id: 'server', label: t('server'),
      body: {
        type: 'list', rows: parts.flatMap((p) => {
          const body = list(p, 'server');
          return body ? [{ title: p.name, value: t('fpsValue', { fps: body.number as number }) }, ...body.rows] : [{ title: p.name, value: t('silent') }];
        }),
      },
    }],
  };
}
