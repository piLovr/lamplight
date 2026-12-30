import type { Attention, ContainerAction, Row, State, Tasks } from '@lamplight/schema';
import type { Hub } from './hub.ts';

/** Where the dashboard's content comes from. */
export interface Source {
  state(now: number, tasks?: Tasks): State;
  /** Returns false if there is no such action. */
  run(target: string, action: string): boolean;
}

const t = (key: string, params: Record<string, string | number> = {}) => ({ t: key, ...params });

/** What can be said from the containers alone, until services are connected. */
export const liveSource = (hub: Hub): Source => ({
  state: (_now, tasks) => {
    if (!tasks) return { attention: [], widgets: [] };
    const broken = tasks.containers.filter((c) => c.unhealthy);
    const down = tasks.containers.filter((c) => c.unhealthy || c.state !== 'running');
    const running = tasks.containers.filter((c) => c.state === 'running').length;
    const attention: Attention[] = broken.map((c) => ({
      id: c.id, level: 'error', title: t('alert.notResponding', { name: c.title }), text: t('alert.failsHealth'),
      actions: [{ id: 'restart', label: t('action.restart') }],
    }));
    const rows: Row[] = down.map((c) => {
      const action: ContainerAction = c.state === 'running' ? 'restart' : 'start';
      return { title: c.title, dot: c.unhealthy ? '#ff7360' : '#aaa79d', action: { id: `${action}:${c.id}`, label: t(`action.${action}`) } };
    });
    return {
      headsub: t('overview.running', { running, total: tasks.containers.length }),
      attention,
      widgets: [{
        id: 'containers', title: t('widget.containers'), color: '#d3d1ca', active: false, size: 'w', sizes: ['s', 'w', 'l', 'x'],
        ...(broken.length ? { level: 'error' as const } : {}),
        views: [{
          id: 'status', label: t('view.status'),
          body: {
            type: 'list', number: `${running} / ${tasks.containers.length}`, sub: t('overview.runningShort'), rows,
            dots: tasks.containers.map((c) => ({
              id: c.key, title: `${c.title}, ${c.cpu.toFixed(1)}% CPU`,
              color: c.unhealthy ? '#ff7360' : c.state === 'running' ? '#8fc6ff' : '#77756d',
              opacity: c.unhealthy || c.state !== 'running' ? 1 : c.cpu > 5 ? 1 : c.cpu > 1.2 ? 0.72 : c.cpu > 0.4 ? 0.5 : 0.35,
            })),
          },
        }],
      }],
    };
  },
  run: (target, action) => {
    const [verb, id] = action.includes(':') ? action.split(':', 2) : [action, target];
    return (verb === 'start' || verb === 'stop' || verb === 'restart') && hub.command(id!, verb);
  },
});
