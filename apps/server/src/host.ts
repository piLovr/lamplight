// Widgets about the machine Lamplight runs on, from what the agent and the checks already know.
import type { Row, Storage, Tasks, Uptime, VolumeInfo, Widget } from '@lamplight/schema';
import { cpuGauge, gauge, gigabytes, networkGauge, ramGauge, running, t, temperatureGauge } from './gauges.ts';

/** Quiet for this long, a drive counts as resting. */
const REST = 180;

/** The programs that use the most memory, containers and others alike. */
export function topRows(tasks: Tasks): Row[] {
  return [...tasks.containers.map((c) => ({ name: c.title, cpu: c.cpu, ram: c.ram })), ...(tasks.programs ?? []).map((p) => ({ name: p.name, cpu: p.cpu, ram: p.ram }))]
    .sort((a, b) => b.ram - a.ram)
    .slice(0, 8)
    .map((p) => ({ title: p.name, value: `${p.cpu.toFixed(1)}%, ${gigabytes(p.ram)}` }));
}

export function hostWidget(name: string | undefined, tasks: Tasks, volumes: VolumeInfo[], drives: Omit<Storage, 'now'>): Widget {
  const all = [...tasks.containers, ...(tasks.programs ?? [])];
  const system = tasks.system;
  const cpu = system?.cpu ?? Math.min(100, all.reduce((n, c) => n + c.cpu, 0));
  const ram = system?.used ?? all.reduce((n, c) => n + c.ram, 0);
  const net = system?.net ?? tasks.containers.reduce((n, c) => n + c.net, 0);
  const disk = tasks.containers.reduce((n, c) => n + c.disk, 0) / 1e6;
  // Spinning drives have no temperature here: reading it would wake a sleeping one.
  const bays = volumes.flatMap((v) => v.disks.map((d) => ({
    label: d.rotational ? 'HDD' : 'SSD', kind: d.rotational ? ('hdd' as const) : ('ssd' as const), fill: v.total ? v.used / v.total : 0,
    ...(system?.ssds?.[d.name] ? { temperature: Math.round(system.ssds[d.name]!) } : {}),
  })));
  const wakes = drives.disks.flatMap((d) => d.wakes).sort((a, b) => b.at - a.at);
  const free = volumes.reduce((n, v) => n + v.total - v.used, 0);
  const views: Widget['views'] = [
    {
      id: 'system', label: t('view.system'),
      body: {
        type: 'system', bays,
        gauges: [
          cpuGauge(cpu), ramGauge(ram, tasks.memory),
          system?.temperature ? temperatureGauge(system.temperature) : gauge('gauge.disk', disk.toFixed(1), 'MB/s', disk / 200),
          networkGauge(net),
        ],
        foot: running(system) ?? t('host.containers', { count: tasks.containers.length }),
      },
    },
    { id: 'top', label: t('view.top'), body: { type: 'list', rows: topRows(tasks) } },
  ];
  if (volumes.length) {
    const spinning = new Set(volumes.flatMap((v) => v.disks.filter((d) => d.rotational).map((d) => d.name)));
    // Without spinning drives, all of them are meant.
    const meant = drives.disks.filter((d) => !spinning.size || spinning.has(d.name));
    const last = meant.flatMap((d) => d.busy).sort((a, b) => b.to - a.to)[0];
    const awake = !!last && drives.to - last.to < REST;
    views.push(
      {
        id: 'drives', label: t('view.drives'),
        body: {
          type: 'list', number: t(awake ? 'host.awake' : 'host.quiet'),
          sub: last ? t(spinning.size ? 'host.hddsSince' : 'host.drivesSince', { time: { at: (awake ? last.from : last.to) * 1000, clock: true } }) : t('host.noAccess'),
          action: { id: 'history', label: t('host.history'), href: '#storage' },
          rows: wakes.slice(0, 8).map((w) => ({ title: w.who, value: { at: w.at * 1000, clock: true }, detail: w.causes[0]?.path })),
        },
      },
      {
        id: 'space', label: t('view.space'),
        body: {
          type: 'list', number: gigabytes(free), sub: t('host.freeOf', { total: gigabytes(volumes.reduce((n, v) => n + v.total, 0)) }),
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
        type: 'list', number: average.toFixed(2), unit: '%', sub: t(down ? 'uptime.widgetDown' : 'uptime.widgetSub', { count: known.length, down }),
        action: { id: 'details', label: t('row.details'), href: '#uptime' },
        rows: [...known].sort((a, b) => a.percent! - b.percent!).map((m) => ({
          title: m.name, value: m.up === false ? t('uptime.down') : `${m.percent!.toFixed(2)}%`, dot: m.up === false ? '#ff7360' : '#7fd6a6',
        })),
      },
    }],
  };
}
