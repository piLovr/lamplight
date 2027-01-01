// One widget per thing and machine, for a person to add: load, disks, programs, containers.
import type { Row, SystemInfo, Tasks, Text, Widget } from '@lamplight/schema';
import { cpuGauge, gigabytes, networkGauge, ramGauge, running, t, temperatureGauge } from './gauges.ts';
import { topRows } from './host.ts';

export interface Device {
  /** "host", or "machine.<id>". */
  id: string;
  name: Text | string;
  /** Missing while the machine is off. */
  load?: { cpu: number; ram: number; memory: number; net: number };
  system?: SystemInfo;
  disks?: { name: string; used: number; total: number }[];
  tasks?: Tasks;
  /** The host has its containers in a widget of its own already. */
  containers?: boolean;
}

/** A square per container, and a row for each one that is not well. */
export function containersView(tasks: Tasks) {
  const running = tasks.containers.filter((c) => c.state === 'running').length;
  const rows: Row[] = tasks.containers.filter((c) => c.unhealthy || c.state !== 'running').map((c) => {
    const action = c.state === 'running' ? 'restart' : 'start';
    return { title: c.title, dot: c.unhealthy ? '#ff7360' : '#aaa79d', action: { id: `${action}:${c.id}`, label: t(`action.${action}`) } };
  });
  return {
    type: 'list' as const, number: `${running} / ${tasks.containers.length}`, sub: rows.length ? t(rows.length === 1 ? 'host.needsOne' : 'host.needs', { count: rows.length }) : t('host.allRunning'), rows,
    dots: tasks.containers.map((c) => ({
      id: c.key, title: `${c.title}, ${c.cpu.toFixed(1)}% CPU`,
      color: c.unhealthy ? '#ff7360' : c.state === 'running' ? '#8fc6ff' : '#77756d',
      opacity: c.unhealthy || c.state !== 'running' ? 1 : c.cpu > 5 ? 1 : c.cpu > 1.2 ? 0.72 : c.cpu > 0.4 ? 0.5 : 0.35,
    })),
  };
}

export function deviceWidgets(d: Device): Widget[] {
  const nothing = () => ({ type: 'list' as const, sub: t(d.load || d.tasks ? 'device.none' : 'machine.off'), rows: [] });
  const one = (part: 'load' | 'disks' | 'top' | 'containers', body: Widget['views'][number]['body'], size: Widget['size'] = 'w'): Widget => ({
    id: `${d.id}.${part}`, title: typeof d.name === 'string' ? t(`device.${part}Of`, { name: d.name }) : t(`device.${part}Here`), color: '#d3d1ca', active: false,
    size, sizes: ['s', 'w', 'l', 'x'], optional: { device: d.name, label: t(`device.${part}`) },
    views: [{ id: part, label: t(`device.${part}`), body }],
  });
  const l = d.load;
  return [
    one('load', l ? {
      type: 'system', bays: [], foot: running(d.system) ?? (d.tasks ? t('host.containers', { count: d.tasks.containers.length }) : ''),
      gauges: [
        cpuGauge(l.cpu), ramGauge(l.ram, l.memory), ...(d.system?.temperature ? [temperatureGauge(d.system.temperature)] : []), networkGauge(l.net),
      ],
    } : nothing()),
    one('disks', d.disks?.length ? {
      type: 'list', number: gigabytes(d.disks.reduce((n, x) => n + x.total - x.used, 0)), sub: t('host.free'),
      rows: d.disks.map((x) => ({ title: x.name, value: `${gigabytes(x.used)} / ${gigabytes(x.total)}`, progress: x.total ? x.used / x.total : 0 })),
    } : nothing()),
    one('top', d.tasks ? { type: 'list', rows: topRows(d.tasks) } : nothing()),
    ...(d.containers ? [one('containers', d.tasks?.containers.length ? containersView(d.tasks) : nothing())] : []),
  ];
}

/** Containers for which a newer image waits. `all` offers to install them, where something can. */
export function updatesWidget(tasks: Tasks, all: boolean): Widget {
  const ready = tasks.containers.filter((c) => c.update);
  return {
    id: 'updates', title: t('widget.updates'), color: '#a9b8ff', active: false, size: 's', sizes: ['s', 'w', 'l'],
    optional: { device: t('tasks.thisHost'), label: t('widget.updates') },
    views: [{
      id: 'ready', label: t('view.ready'),
      body: {
        type: 'list', number: tasks.checked ? ready.length : '–', sub: t(!tasks.checked ? 'updates.looking' : ready.length ? 'updates.ready' : 'updates.none'),
        action: all && ready.length
          ? { id: 'install', label: t('updates.all'), confirm: true, ask: t('updates.ask', { count: ready.length }) }
          : { id: 'look', label: t('updates.look') },
        rows: [
          ...ready.map((c) => ({ title: c.title, value: t('updates.new'), detail: c.image })),
          ...(tasks.checked ? [{ title: t('updates.checked'), value: { at: tasks.checked, clock: true }, late: true }] : []),
        ],
      },
    }],
  };
}
