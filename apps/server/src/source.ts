import type { Attention, State, Tasks } from '@lamplight/schema';
import { containersView } from './devices.ts';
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
    const running = tasks.containers.filter((c) => c.state === 'running').length;
    const attention: Attention[] = broken.map((c) => ({
      id: c.id, level: 'error', title: t('alert.notResponding', { name: c.title }), text: t('alert.failsHealth'), container: c.key,
      actions: [{ id: 'restart', label: t('action.restart') }],
    }));
    return {
      headsub: t('overview.running', { running, total: tasks.containers.length }),
      attention,
      widgets: [{
        id: 'containers', title: t('widget.containers'), color: '#d3d1ca', active: false, size: 'w', sizes: ['s', 'w', 'l', 'x'],
        ...(broken.length ? { level: 'error' as const } : {}),
        views: [{ id: 'status', label: t('view.status'), body: containersView(tasks) }],
      }],
    };
  },
  run: (target, action) => {
    const [verb, id] = action.includes(':') ? action.split(':', 2) : [action, target];
    return (verb === 'start' || verb === 'stop' || verb === 'restart') && hub.command(id!, verb);
  },
});
