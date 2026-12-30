// Widgets about the machine Lamplight runs on, from what the agent and the checks already know.
import type { Row, Storage, Tasks, Text, Uptime, VolumeInfo, Widget } from '@lamplight/schema';

const t = (key: string, params: Record<string, string | number> = {}): Text => ({ t: key, ...params });
const gigabytes = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`);
const ago = (seconds: number) =>
  seconds < 3600 ? t('ago.minutes', { count: Math.max(1, Math.round(seconds / 60)) }) : t('ago.hours', { count: Math.round(seconds / 3600) });

/** The programs that use the most memory, containers and others alike. */
export function topRows(tasks: Tasks): Row[] {
  return [...tasks.containers.map((c) => ({ name: c.title, cpu: c.cpu, ram: c.ram })), ...(tasks.programs ?? []).map((p) => ({ name: p.name, cpu: p.cpu, ram: p.ram }))]
    .sort((a, b) => b.ram - a.ram)
    .slice(0, 8)
    .map((p) => ({ title: p.name, value: `${p.cpu.toFixed(1)}%, ${gigabytes(p.ram)}` }));
}

export function hostWidget(name: string | undefined, tasks: Tasks, volumes: VolumeInfo[], drives: Omit<Storage, 'now'>): Widget {
  const all = [...tasks.containers, ...(tasks.programs ?? [])];
  const cpu = Math.min(100, all.reduce((n, c) => n + c.cpu, 0));
  const ram = all.reduce((n, c) => n + c.ram, 0);
  const net = (tasks.containers.reduce((n, c) => n + c.net, 0) * 8) / 1e6;
  const disk = tasks.containers.reduce((n, c) => n + c.disk, 0) / 1e6;
  const gauge = (label: string, value: string, unit: string, progress: number) => ({ label: t(label), value, unit, progress });
  // Drive temperatures are left out: reading them would wake a sleeping drive.
  const bays = volumes.flatMap((v) => v.disks.map((d) => ({
    label: d.rotational ? 'HDD' : 'SSD', kind: d.rotational ? ('hdd' as const) : ('ssd' as const), fill: v.total ? v.used / v.total : 0,
  })));
  const wakes = drives.disks.flatMap((d) => d.wakes).sort((a, b) => b.at - a.at);
  const free = volumes.reduce((n, v) => n + v.total - v.used, 0);
  const views: Widget['views'] = [
    {
      id: 'system', label: t('view.system'),
      body: {
        type: 'system', bays,
        gauges: [
          gauge('gauge.cpu', String(Math.round(cpu)), '%', cpu / 100),
          gauge('gauge.ram', (ram / 1e9).toFixed(1), `/ ${Math.round(tasks.memory / 1e9)}`, tasks.memory ? ram / tasks.memory : 0),
          gauge('gauge.network', String(Math.round(net)), 'Mbit/s', net / 1000),
          gauge('gauge.disk', disk.toFixed(1), 'MB/s', disk / 200),
        ],
        foot: t('host.containers', { count: tasks.containers.length }),
      },
    },
    { id: 'top', label: t('view.top'), body: { type: 'list', rows: topRows(tasks) } },
  ];
  if (volumes.length) {
    views.push(
      {
        id: 'drives', label: t('view.drives'),
        body: {
          type: 'list', number: String(drives.wakers.reduce((n, w) => n + w.count, 0)), sub: t('host.wakes'),
          rows: wakes.slice(0, 8).map((w) => ({ title: w.who, value: ago(drives.to - w.at), detail: w.causes[0]?.path })),
        },
      },
      {
        id: 'space', label: t('view.space'),
        body: {
          type: 'list', number: gigabytes(free), sub: t('host.free'),
          rows: volumes.map((v) => ({ title: v.name, value: `${gigabytes(v.used)} / ${gigabytes(v.total)}`, progress: v.total ? v.used / v.total : 0 })),
        },
      },
    );
  }
  return { id: 'host', title: name ?? t('widget.host'), color: '#d3d1ca', active: false, size: volumes.length ? 'l' : 'w', sizes: ['w', 'l', 'x'], views };
}

export function uptimeWidget(uptime: Uptime): Widget | undefined {
  const known = uptime.monitors.filter((m) => m.percent !== undefined);
  if (!known.length) return;
  const average = known.reduce((n, m) => n + m.percent!, 0) / known.length;
  const down = known.filter((m) => m.up === false).length;
  return {
    id: 'uptime', title: t('nav.uptime'), color: '#a5dcb4', active: false, size: 'w', sizes: ['s', 'w', 'l'], open: undefined,
    ...(down ? { level: 'error' as const } : {}),
    views: [{
      id: 'status', label: t('view.status'),
      body: {
        type: 'list', number: average.toFixed(2), unit: '%', sub: t('uptime.widgetSub', { count: known.length }),
        rows: [...known].sort((a, b) => a.percent! - b.percent!).map((m) => ({
          title: m.name, value: m.up === false ? t('uptime.down') : `${m.percent!.toFixed(2)}%`, dot: m.up === false ? '#ff7360' : '#7fd6a6',
        })),
      },
    }],
  };
}
