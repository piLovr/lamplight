import type { NewRoute } from '../../../packages/schema/src/connector.ts';
import type { Answering, AppList, ContainerAction, HomeState, Monitor, Override, ProxyState, ServiceList, Settings, State, Storage, Uptime } from '@lamplight/schema';

/** `null` returns a field to automatic. */
export type Changes = Record<string, { [K in keyof Override]?: string | null }>;

export type IconSet = 'brand' | 'mdi' | 'own';
export interface IconChoice { id: string; name: string; logo: string }

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    // An empty body with a JSON type would be refused.
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'failed');
  return data as T;
}

export const api = {
  session: () => call<{ needsSetup: boolean; loggedIn: boolean }>('GET', '/api/session'),
  setup: (password: string) => call('POST', '/api/setup', { password }),
  login: (password: string) => call('POST', '/api/login', { password }),
  logout: () => call('POST', '/api/logout'),
  settings: () => call<Settings>('GET', '/api/settings'),
  saveSettings: (settings: Settings) => call('PUT', '/api/settings', settings),
  container: (id: string, action: ContainerAction) => call('POST', `/api/containers/${encodeURIComponent(id)}/${action}`),
  override: (changes: Changes) => call('PUT', '/api/containers/overrides', changes),
  icons: (set: IconSet, q: string) => call<{ total: number; icons: IconChoice[] }>('GET', `/api/icons?set=${set}&q=${encodeURIComponent(q)}`),
  addPicture: (body: { name?: string; data?: string; url?: string }) => call<{ id: string; logo: string }>('POST', '/api/icons/own', body),
  storage: (range: '24h' | '7d') => call<Storage>('GET', `/api/storage?range=${range}`),
  uptime: (range: string) => call<Uptime>('GET', `/api/uptime?range=${range}`),
  addMonitor: (monitor: Omit<Monitor, 'id'>) => call('POST', '/api/monitors', monitor),
  removeMonitor: (id: string) => call('DELETE', `/api/monitors/${encodeURIComponent(id)}`),
  machineCode: () => call<{ code: string; minutes: number }>('POST', '/api/machines/code'),
  renameMachine: (id: string, name: string) => call('PUT', `/api/machines/${encodeURIComponent(id)}`, { name }),
  removeMachine: (id: string) => call('DELETE', `/api/machines/${encodeURIComponent(id)}`),
  setRefresh: (id: string, refresh: number) => call('PUT', `/api/connections/${encodeURIComponent(id)}`, { refresh }),
  home: () => call<HomeState>('GET', '/api/home'),
  control: (id: string) => call('POST', `/api/home/${encodeURIComponent(id)}`),
  hideHome: (hidden: string[]) => call('PUT', '/api/home/hidden', { hidden }),
  apps: () => call<AppList>('GET', '/api/apps'),
  proxies: () => call<ProxyState[]>('GET', '/api/proxies'),
  addRoute: (id: string, route: NewRoute) => call('POST', `/api/proxies/${encodeURIComponent(id)}/routes`, route),
  removeRoute: (id: string, route: string) => call('DELETE', `/api/proxies/${encodeURIComponent(id)}/routes/${encodeURIComponent(route)}`),
  services: () => call<ServiceList>('GET', '/api/services'),
  scan: () => call<Answering[]>('POST', '/api/scan'),
  connect: (service: string, name: string, fields: Record<string, string>) =>
    call<{ id: string; error?: string }>('POST', '/api/connections', { service, name, fields }),
  disconnect: (id: string) => call('DELETE', `/api/connections/${encodeURIComponent(id)}`),
  act: (target: string, action: string) => call('POST', `/api/actions/${encodeURIComponent(target)}/${encodeURIComponent(action)}`),
};

/** Keeps a WebSocket open and hands over every state the server sends. */
export function live(onState: (state: State) => void, onConnected: (yes: boolean) => void, onLoggedOut: () => void) {
  let socket: WebSocket;
  let timer: number | undefined;
  let closed = false;
  const connect = () => {
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
    socket.onmessage = (e) => {
      onConnected(true);
      onState(JSON.parse(e.data) as State);
    };
    socket.onclose = async (e) => {
      if (closed) return;
      onConnected(false);
      const session = e.code === 4001 ? { loggedIn: false } : await api.session().catch(() => undefined);
      if (closed) return;
      if (session && !session.loggedIn) return onLoggedOut();
      timer = window.setTimeout(connect, 3000);
    };
  };
  connect();
  return () => {
    closed = true;
    clearTimeout(timer);
    socket.close();
  };
}
