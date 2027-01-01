// Invented example data, so that the interface can be seen without any service.
import type { Attention, Block, Level, Row, Size, State, Text, Widget } from '@lamplight/schema';
import type { Source } from './source.ts';

const t = (key: string, params: Record<string, string | number> = {}): Text => ({ t: key, ...params });
const wave = (seed: number, time: number) => (Math.sin(time * 0.55 + seed * 1.7) + Math.sin(time * 0.23 + seed * 3.1)) / 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

const COVERS = [
  ['Northern Light', 'linear-gradient(160deg,#152340 0 62%,#7fe0c0 62% 72%,#152340 72% 80%,#5fb0ea 80% 86%,#152340 86%)'],
  ['Small Kitchen', 'radial-gradient(circle at 34% 40%,#fff3d6 0 26%,#d9523f 26% 38%,#f3b63f 38%)'],
  ['Harbour Office', 'linear-gradient(175deg,#8fb6c4 0 55%,#eef2f3 55% 59%,#1f5f7a 59% 82%,#17455a 82%)'],
  ['The Long Field', 'linear-gradient(135deg,#d9d2c6 0 56%,#fff 56% 57%,#4a4643 57%)'],
  ['Paper Boats', 'linear-gradient(#c9523c 0 30%,#efe6d2 30% 47%,#2f4f7f 47%)'],
  ['Late Train', 'radial-gradient(ellipse at 50% 100%,#141310 0 34%,#7a3f70 34% 55%,#c46a8f 55%)'],
] as const;

const LOGOS: Record<string, string> = {
  media: 'jellyfin', covers: 'jellyfin', downloads: 'sabnzbd', game: 'palworld', router: 'fritzbox', requests: 'seerr', dns: 'pi-hole', ai: 'claude', vault: 'vaultwarden#dark', sites: 'cloudflared',
};

const DEVICES = [['Desktop', '#ff8f8f', 212], ['NAS', '#f2dc5a', 118], ['TV', '#7d86ff', 34], ['Phone', '#7fdca4', 9], ['Laptop', '#d9a6ff', 6]] as const;
const QUIET = ['Camera', 'Console', 'Doorbell', 'Printer', 'Speaker', 'Tablet', 'Thermostat', 'Vacuum', 'Watch'];

export class Demo implements Source {
  #started: number;
  #botDown = true;
  #certificate = true;
  #request = true;
  #paused = false;
  #stopped = new Set<string>();

  constructor(now = Date.now()) {
    this.#started = now;
  }

  run(target: string, action: string): boolean {
    switch (`${target}/${action}`) {
      case 'containers/restart':
      case 'bot/restart': this.#botDown = false; return true;
      case 'certificate/renew':
      case 'certificate/later': this.#certificate = false; return true;
      case 'request/approve':
      case 'request/decline':
      case 'requests/approve': this.#request = false; return true;
      case 'downloads/pause': this.#paused = true; return true;
      case 'downloads/resume': this.#paused = false; return true;
    }
    const server = /^(stop|start):(meadow|quarry)$/.exec(action);
    if (target === 'game' && server) {
      if (server[1] === 'stop') this.#stopped.add(server[2]!);
      else this.#stopped.delete(server[2]!);
      return true;
    }
    return false;
  }

  state(now: number): State {
    const s = (now - this.#started) / 1000;
    const attention: Attention[] = [];
    if (this.#botDown) {
      attention.push({
        id: 'bot', level: 'error', title: t('demo.notResponding', { name: 'Chat bot' }),
        text: t('demo.failsHealth', { time: '11:52' }), container: 'local/bot/chat-bot', actions: [{ id: 'restart', label: t('action.restart') }],
      });
    }
    if (this.#certificate) {
      attention.push({
        id: 'certificate', level: 'warning', title: t('demo.certificate', { days: 6 }), text: 'media.example.net',
        actions: [{ id: 'renew', label: t('action.renew') }, { id: 'later', label: t('action.later') }],
      });
    }
    if (this.#request) {
      attention.push({
        id: 'request', level: 'info', title: 'The Last Ferry', text: t('demo.filmFor', { name: 'Alex', size: '9 GB' }),
        actions: [{ id: 'approve', label: t('action.approve') }, { id: 'decline', label: t('action.decline') }],
        details: {
          text: 'On the evening the island ferry stops for good, its captain takes one passenger too many.', meta: t('demo.film', { year: '2025', length: '1 h 52 min' }),
          facts: [{ label: t('demo.requestedBy'), value: 'Alex' }, { label: t('demo.size'), value: '9 GB' }, { label: t('demo.goesTo'), value: 'Radarr' }],
          actions: [{ id: 'approve', label: t('action.approve') }, { id: 'decline', label: t('action.decline') }],
        },
      });
    }
    const running = 24 - (this.#botDown ? 1 : 0) - this.#stopped.size;
    return {
      headsub: t('demo.headsub', { running, total: 24 }),
      attention,
      widgets: this.#widgets(s),
    };
  }

  #widgets(s: number): Widget[] {
    const widget = (
      id: string, title: Text, color: string, size: Size, sizes: Size[], views: [string, Block][],
      extra: { active?: boolean; level?: Level; waiting?: number } = {},
    ): Widget => ({
      id, title, color, size, sizes, active: false, ...extra,
      logo: LOGOS[id] && `/logos/${LOGOS[id]}`,
      views: views.map(([view, body]) => ({ id: view, label: t(`view.${view}`), body })),
    });
    const list = (number: Text, unit: Text, sub: Text | undefined, rows: Row[]): Block => ({ type: 'list', number, unit, sub, rows });
    const small: Size[] = ['s', 'w', 'l'];

    const cpu = Math.round(31 + 14 * wave(1, s));
    const net = Math.round(380 + 60 * wave(3, s));
    const speed = this.#paused ? 0 : 41 + 5 * wave(4, s);
    const part = (s * 0.4 + 41) % 100;
    const players = [['meadow', 'Meadow', 3, '5.1 GB'], ['quarry', 'Quarry', 1, '3.4 GB']] as const;
    const online = players.reduce((n, p) => n + (this.#stopped.has(p[0]) ? 0 : p[2]), 0);
    const points = Array.from({ length: 48 }, (_, i) => DEVICES.map((d, j) => Math.max(1, d[2] * (1 + 0.5 * wave(j + 2, (i + s / 2) * 0.7)))));
    const total = (p: number[]) => p.reduce((a, b) => a + b, 0);
    const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
    const length = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
    const first = (31 * 60 + s) % (52 * 60);
    const second = (74 * 60 + s) % (118 * 60);

    return [
      widget('nas', 'NAS', '#9fd0ff', 'l', ['w', 'l'], [
        ['system', {
          type: 'system',
          bays: [
            { label: 'HDD', kind: 'hdd', fill: 0.58, temperature: 36 }, { label: 'HDD', kind: 'hdd', fill: 0.58, temperature: 37 },
            { label: 'HDD', kind: 'hdd', fill: 0.58, temperature: 36 }, { label: '', kind: 'empty' },
            { label: 'SSD', kind: 'ssd', fill: 0.22, temperature: 42 },
          ],
          gauges: [
            { label: t('gauge.cpu'), value: String(cpu), unit: '%', progress: cpu / 100 },
            { label: t('gauge.ram'), value: '11.8', unit: '/ 32', progress: 11.8 / 32 },
            { label: t('gauge.temperature'), value: String(Math.round(47 + 3 * wave(2, s))), unit: '°C', progress: 0.55 },
            { label: t('gauge.network'), value: String(net), unit: 'Mbit/s', progress: clamp(net / 1000) },
          ],
          foot: t('demo.uptime', { days: 17 }),
        }],
        ['drives', { ...list(t('demo.awake'), '', t('demo.since', { time: '13:18' }), [
          { title: 'SABnzbd', value: '13:18', detail: t('demo.writing') }, { title: 'Jellyfin', value: '11:30', detail: t('demo.reading') },
        ]), action: { id: 'history', label: t('host.history'), href: '#storage' } } as Block],
        ['space', list('5.8', 'TB', t('demo.freeSpace'), [
          { title: 'Volume 1', value: '58%', progress: 0.58 }, { title: 'Volume 2', value: '22%', progress: 0.22 },
        ])],
      ], { active: false }),

      widget('media', 'Jellyfin', '#cfabf9', 'l', small, [
        ['now', { ...list('2', t('demo.watching'), t('demo.outgoing', { speed: 34 }), [
          { title: 'Northern Light, S02 E04', group: 'Alex', value: `${clock(first)} / 52:00`, detail: t('demo.direct', { name: 'Alex', device: 'TV' }), progress: first / (52 * 60) },
          { title: 'The Long Field', group: 'Sam', value: `${clock(second)} / 118:00`, detail: t('demo.converting', { name: 'Sam', device: 'iPad' }), progress: second / (118 * 60) },
          { title: 'Northern Light, S02 E03', group: 'Alex', value: t('demo.until', { time: '12:58' }), detail: t('demo.finished', { name: 'Alex' }) },
        ]), filters: ['Alex', 'Sam'] } as Block],
        ['history', list('14', t('demo.thisWeek'), undefined, [
          { title: 'Harbour Office, S04 E01', value: 'Sam' }, { title: 'Paper Boats', value: 'Alex' }, { title: 'Late Train', value: 'Sam' },
        ])],
        ['people', list('2', t('demo.ofOnline', { count: 3 }), t('demo.hoursWatched'), [
          { title: 'Alex', value: '11 h', progress: 1 }, { title: 'Sam', value: '6 h', progress: 0.55 }, { title: 'Robin', value: '3 h', progress: 0.27 },
        ])],
      ], { active: true }),

      widget('downloads', 'SABnzbd', '#ffcf53', 'w', small, [
        ['queue', {
          type: 'list', number: speed.toFixed(1), unit: 'MB/s', sub: this.#paused ? t('demo.paused') : t('demo.left', { count: 3, limit: 60 }),
          action: this.#paused ? { id: 'resume', label: t('action.resume') } : { id: 'pause', label: t('action.pause') },
          rows: [
            { title: 'Northern Light S02 E05', value: `${Math.round(part)}%`, progress: part / 100 },
            { title: 'Northern Light S02 E06', value: '4.1 GB', progress: 0.01 },
            { title: 'Small Kitchen S01 E08', value: '2.3 GB', progress: 0.01 },
          ],
        }],
        ['done', list('6', t('demo.today'), undefined, [{ title: 'Paper Boats', value: '6.2 GB' }, { title: 'Late Train', value: '4.8 GB' }])],
      ], { active: !this.#paused }),

      widget('game', 'Palworld', '#54d0ec', 'w', small, [
        ['servers', list(String(online), t('demo.players'), t('demo.servers', { count: 2 - this.#stopped.size }), players.map(([id, name, count, ram]) =>
          this.#stopped.has(id)
            ? { title: name, detail: t('demo.stopped'), action: { id: `start:${id}`, label: t('action.start') } }
            : { title: name, value: `${count} / 32`, detail: `${ram} RAM`, action: { id: `stop:${id}`, label: t('action.stop'), confirm: true, ask: t('demo.stopAnyway', { count }) } },
        ))],
        ['players', { type: 'options', options: ([['session', [134, 111, 38, 12]], ['24', [201, 111, 96, 47]], ['168', [912, 640, 388, 151]]] as const).map(([span, minutes]) => ({
          id: span, label: span === 'session' ? t('demo.session') : span === '24' ? t('demo.hours', { count: 24 }) : t('demo.days', { count: 7 }),
          body: list(String(online), t('demo.players'), t('demo.servers', { count: 2 - this.#stopped.size }), ['Kestrel', 'Maple', 'Otter', 'Flint'].map((title, i) => ({ title, value: length(minutes[i]!) }))),
        })) }],
      ], { active: online > 0 }),

      widget('router', 'Fritzbox', '#f2dc5a', 'x', ['w', 'l', 'x'], [
        ['speed', {
          type: 'lines', lines: [points.map(total), points.map((p) => total(p) * 0.09 + 6)],
          figures: [
            { value: String(Math.round(total(points.at(-1)!))), unit: 'Mbit/s', label: t('demo.down') },
            { value: String(Math.round(total(points.at(-1)!) * 0.09 + 6)), unit: 'Mbit/s', label: t('demo.up') }, { value: '34', unit: '', label: t('demo.devices') },
          ],
        }],
        ['live', { type: 'options', options: ([['down', 1], ['up', 0.1]] as const).map(([id, part]) => ({
          id, label: t(`demo.${id}`),
          body: {
            type: 'stacked' as const, number: String(Math.round(total(points.at(-1)!) * part)), unit: 'Mbit/s', sub: t(id === 'down' ? 'demo.split' : 'demo.splitUp'),
            series: [...DEVICES.map((d, i) => ({ name: d[0], color: d[1], now: Math.round(points.at(-1)![i]! * part) })), { name: t('demo.rest'), color: '#8d8a80', now: 0, rest: true }, ...QUIET.map((name) => ({ name, color: '#8d8a80', now: 0 }))], points: points.map((p) => p.map((v) => v * part)),
          },
        })) }],
        ['top', { type: 'options', options: ([['1', [92, 51, 14, 4, 2]], ['24', [118, 331, 62, 19, 8]]] as const).map(([hours, gb]) => ({
          id: hours, label: t('demo.hours', { count: hours }),
          body: {
            type: 'list' as const, choose: true, number: String(total([...gb])), unit: 'GB', sub: t('demo.lastHours', { count: hours }),
            rows: DEVICES.map((d, i) => ({ dot: d[1], title: d[0], value: `${gb[i]} GB`, progress: gb[i]! / Math.max(...gb), by: gb[i]! })).sort((x, y) => y.by - x.by).map(({ by: _, ...row }) => row),
          },
        })) }],
      ]),

      widget('ai', t('demo.aiLimits'), '#d9a27c', 'w', ['w', 'l'], [
        ['limits', { type: 'list', rows: [
          { title: t('demo.fiveHours', { name: 'Claude' }), value: t('demo.resets', { percent: 62, when: '16:25' }), progress: 0.62 },
          { title: t('demo.week', { name: 'Claude' }), value: t('demo.resets', { percent: 41, when: 'Sat' }), progress: 0.41 },
          { title: t('demo.week', { name: 'Codex' }), value: t('demo.resets', { percent: 18, when: 'Mon' }), progress: 0.18 },
        ] }],
      ]),

      widget('requests', 'Seerr', '#b7a3ff', 's', small, [
        ['open', list(this.#request ? '1' : '0', t('demo.open'), this.#request ? t('demo.from', { name: 'Alex' }) : t('demo.nothingWaits'),
          this.#request ? [{ title: 'The Last Ferry', value: '9 GB', action: { id: 'approve', label: t('action.approve') } }] : [])],
      ], this.#request ? { level: 'info', waiting: 1 } : {}),

      widget('bot', 'Chat bot', '#8fe0b0', 'w', small, [
        ['recent', { type: 'options', options: ([[10, 10, 9], [60, 12, 40], [1440, 24, 120]] as const).map(([minutes, bars, high]) => {
          const points = Array.from({ length: bars }, (_, i) => (this.#botDown && (minutes < 1440 || i > 20) ? 0 : Math.max(0, Math.round(high * (0.6 + 0.5 * wave(i + 2, i * 1.3 + (i === bars - 1 ? s / 9 : 0)))))));
          const label = minutes < 60 ? `${minutes} min` : t('demo.hours', { count: minutes / 60 });
          return { id: String(minutes), label, body: {
            type: 'spark' as const, number: String(total(points)), sub: this.#botDown ? t('demo.downSince', { time: '11:52' }) : t('demo.commands'),
            action: this.#botDown ? { id: 'restart', label: t('action.restart') } : undefined,
            points, from: minutes < 60 ? t('demo.tenMinutesAgo') : t('demo.hoursAgo', { count: minutes / 60 }),
          } };
        }) }],
      ], this.#botDown ? { level: 'error' } : { active: true }),

      widget('agent', t('demo.codeAgent'), '#f39fcb', 's', small, [
        ['running', list('3', t('demo.running'), t('demo.waiting', { count: 1 }), [{ title: 'Fix the importer' }, { title: 'Update dependencies' }, { title: 'Write docs' }])],
      ], { active: true }),

      widget('drives', t('demo.drives'), '#9fd0ff', 'w', ['w', 'l'], [
        ['now', list(t('demo.awake'), '', t('demo.since', { time: '13:18' }), [
          { title: 'SABnzbd', value: '13:18', detail: t('demo.writing') }, { title: 'Jellyfin', value: '11:30', detail: t('demo.reading') },
        ])],
      ]),

      widget('mail', t('demo.mail'), '#8ac1ff', 's', small, [
        ['inbox', list('7', t('demo.unread'), t('demo.mailboxes', { count: 2, total: 3 }), [{ title: 'home@example.net', value: '5' }, { title: 'jobs@example.net', value: '2' }])],
      ]),

      widget('covers', t('demo.recent', { name: 'Jellyfin' }), '#cfabf9', 'x', ['w', 'l', 'x'], [
        ['recent', { type: 'covers', items: COVERS.map(([title, background], i) => ({ title, sub: i < 2 ? t('demo.todayShort') : t('demo.thisWeek'), background })) }],
      ]),

      widget('containers', t('demo.containers'), '#d3d1ca', 'w', small, [
        ['status', list(`${24 - (this.#botDown ? 1 : 0) - this.#stopped.size} / 24`, '', t('demo.running'),
          this.#botDown ? [{ title: 'Chat bot', dot: '#ff7360', action: { id: 'restart', label: t('action.restart') } }] : [])],
      ]),

      widget('calendar', t('demo.calendar'), '#ffd3a3', 'x', ['w', 'l', 'x'], (['week', 'month', 'agenda'] as const).map((mode): [string, Block] => [mode, {
        type: 'calendar', mode,
        calendars: [['Family', '#8ac1ff'], ['University', '#c3afff'], ['Home', '#d3d1ca'], ['Sonarr', '#5fcdf5'], ['Radarr', '#ffcf53']].map(([name, color]) => ({ name: name!, color: color! })),
        events: [[0, '20:15', 'Northern Light S02 E07', '#5fcdf5', 'Sonarr'], [0, '16:30', 'Dentist', '#8ac1ff', 'Family'], [1, '18:30', 'Small Kitchen S01 E08', '#5fcdf5', 'Sonarr'], [3, '', 'Backup to the cellar', '#d3d1ca', 'Home'], [5, '09:00', 'Lecture', '#c3afff', 'University'], [6, '', 'The Last Ferry', '#ffcf53', 'Radarr']].map(([days, time, title, color, source]) => {
          const day = new Date(Date.now() + Number(days) * 86_400_000).toISOString().slice(0, 10);
          return { at: time ? `${day}T${time}` : day, title: String(title), color: String(color), source: String(source) };
        }),
      }])),

      widget('links', t('demo.links'), '#d3d1ca', 'w', ['w', 'l'], [
        ['links', { type: 'list', rows: [{ title: 'Router', value: 'router.example', href: 'http://router.example' }, { title: 'Git', value: 'git.example.net', href: 'https://git.example.net' }] }],
      ]),

      widget('note', t('demo.note'), '#f2dc5a', 'w', ['w', 'l'], [
        ['note', { type: 'list', note: 'Swap the oldest drive in March.\nAsk Sam about the tunnel.', rows: [] }],
      ]),

      widget('pc', 'Desktop', '#9fd0ff', 'w', ['w', 'l'], [
        ['system', { type: 'system', bays: [], foot: 'Arch Linux', gauges: [
          { label: t('gauge.cpu'), value: String(Math.round(22 + 9 * wave(5, s))), unit: '%', progress: 0.22 }, { label: t('gauge.ram'), value: '14.2', unit: '/ 32', progress: 0.44 },
          { label: t('gauge.gpu'), value: String(Math.round(18 + 6 * wave(7, s))), unit: '%', progress: 0.18 }, { label: t('gauge.temperature'), value: '49', unit: '°C', progress: 0.49 },
        ] }],
      ]),

      widget('server', t('demo.server'), '#8ac1ff', 'w', ['w', 'l'], [
        ['system', { type: 'system', bays: [], foot: t('demo.uptime', { days: 41 }), gauges: [
          { label: t('gauge.cpu'), value: String(Math.round(12 + 5 * wave(9, s))), unit: '%', progress: 0.12 }, { label: t('gauge.ram'), value: '3.1', unit: '/ 8', progress: 0.39 },
          { label: t('gauge.disk'), value: '61', unit: '%', progress: 0.61 }, { label: t('gauge.traffic'), value: '1.4', unit: 'TB', progress: 0.07 },
        ] }],
      ]),

      widget('updates', t('widget.updates'), '#d3d1ca', 's', small, [
        ['ready', list('3', t('updates.new'), t('updates.ready'), [{ title: 'Jellyfin' }, { title: 'Radarr' }, { title: 'Nextcloud' }])],
      ]),

      widget('sites', t('demo.sites'), '#ffb27a', 'w', small, [
        ['ready', list('3 / 3', '', t('demo.reachable'), [['media.example.net', 41], ['files.example.net', 63], ['photos.example.net', 88]].map(([title, ms], i) => ({ title: String(title), value: `${Math.round(Number(ms) * (1 + 0.08 * wave(i, s)))} ms` })))],
      ]),

      widget('vault', 'Vaultwarden', '#8ac1ff', 's', small, [
        ['now', list('312', t('demo.items'), t('demo.users', { count: 3 }), [{ title: 'Alex', value: '204' }, { title: 'Sam', value: '96' }, { title: 'Robin', value: '12' }])],
      ]),

      widget('dns', 'Pi-hole', '#ffa098', 's', small, [
        ['today', list((23.7 + wave(8, s / 9)).toFixed(1), '%', t('demo.blocked'), [{ title: t('demo.queries'), value: '48 210' }])],
      ]),
    ];
  }
}
