// An invented reverse proxy, so that its page can be tried without one.
import type { ProxyState } from '@lamplight/schema';
import type { NewRoute } from '../../../packages/schema/src/connector.ts';

export const DEMO_PORTS: Record<string, [inner: number, port: number][]> = {
  jellyfin: [[8096, 8096]], sabnzbd: [[8080, 8085]], sonarr: [[8989, 8989]], radarr: [[7878, 7878]], seerr: [[5055, 5055]], pihole: [[80, 8053]],
  proxy: [[80, 80], [81, 81], [443, 443]], 'notes-web-1': [[3000, 3400]], 'notes-db-1': [[5432, 5432]], uploader: [[8000, 8600]],
};

export function demoProxy() {
  let next = 4;
  const route = (id: number, name: string, port: number, on = true) => ({ id: String(id), names: [`${name}.home.example.net`], scheme: 'http' as const, host: '192.0.2.10', port, secure: true, on });
  const state: ProxyState = {
    id: 'demo', service: 'npm', name: 'Nginx Proxy Manager', open: 'http://host.docker.internal:81',
    routes: [route(1, 'jellyfin', 8096), route(2, 'sonarr', 8989), route(3, 'radarr', 7878)],
    certificates: [{ id: '1', name: '*.home.example.net', names: ['*.home.example.net'] }],
    access: [{ id: '1', name: 'Family' }],
  };
  return {
    state,
    sites: () => state.routes.map((r) => ({ name: r.names[0]!, host: r.host, port: r.port, secure: r.secure })),
    add(r: NewRoute) {
      if (state.routes.some((x) => x.names.includes(r.name))) return 'exists' as const;
      state.routes.push({ id: String(next++), names: [r.name], scheme: r.scheme, host: r.host, port: r.port, secure: !!r.certificate, on: true });
      return 'ok' as const;
    },
    remove(id: string) {
      state.routes = state.routes.filter((r) => r.id !== id);
      return 'ok' as const;
    },
  };
}
