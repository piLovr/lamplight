import type { Settings, State } from '@lamplight/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, live } from './api.ts';
import { addStrings, setLanguage, t } from './i18n.ts';
import { addresses, boxes as machinesOf, usualHost } from './proxy.ts';
import { setNames } from './target.ts';
import { Apps } from './ui/Apps.tsx';
import { Proxy } from './ui/Proxy.tsx';
import { AddService } from './ui/AddService.tsx';
import { duplicate, shown } from './widgets.ts';
import { Customize, fromPreset, PRESETS } from './ui/Customize.tsx';
import { Home } from './ui/Home.tsx';
import { Header, PAGES } from './ui/Header.tsx';
import type { Page } from './ui/Header.tsx';
import { Login } from './ui/Login.tsx';
import { Overview } from './ui/Overview.tsx';
import { Services } from './ui/Services.tsx';
import { Storage } from './ui/Storage.tsx';
import { Uptime } from './ui/Uptime.tsx';
import { Tasks } from './ui/Tasks.tsx';
import { Wallpaper } from './ui/Wallpaper.tsx';

export function App() {
  const [session, setSession] = useState<'loading' | 'setup' | 'login' | 'in'>('loading');

  const check = useCallback(async () => {
    try {
      const s = await api.session();
      setSession(s.loggedIn ? 'in' : s.needsSetup ? 'setup' : 'login');
    } catch {
      window.setTimeout(check, 3000);
    }
  }, []);
  useEffect(() => void check(), [check]);

  if (session === 'loading') return <div className="ls" data-theme="dark" />;
  if (session === 'in') return <Dashboard onLogout={check} />;
  return <Login setup={session === 'setup'} onDone={check} />;
}

const pageFromHash = (): Page => PAGES.find((p) => `#${p}` === location.hash) ?? 'overview';

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const [settings, setSettings] = useState<Settings>();
  const [state, setState] = useState<State>();
  const [connected, setConnected] = useState(true);
  const [failed, setFailed] = useState(false);
  /** An action went through; said for a moment. */
  const [done, setDone] = useState(false);
  const [page, setPage] = useState(pageFromHash);
  const [customize, setCustomize] = useState(false);
  const [adding, setAdding] = useState<boolean | string>(false);
  /** The container Tasks should open on. */
  const [focus, setFocus] = useState<string>();
  const saveTimer = useRef<number>(undefined);
  const pending = useRef<Settings>(undefined);

  useEffect(() => {
    // The strings of the services have to be there before their widgets.
    Promise.all([api.settings(), api.services()]).then(([next, list]) => {
      for (const s of list.available) addStrings(s.id, s.strings, s.german);
      setSettings(next);
    }, onLogout);
    return live(setState, setConnected, onLogout);
  }, [onLogout]);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    const next = pending.current;
    pending.current = undefined;
    if (next) await api.saveSettings(next).catch(() => setFailed(true));
  }, []);

  // Dragging changes the layout many times; only the result is worth saving.
  const save = useCallback((next: Settings) => {
    setSettings(next);
    pending.current = next;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, 500);
  }, [flush]);

  const logout = async () => {
    await flush();
    await api.logout().catch(() => {});
    onLogout();
  };

  const act = useCallback(async (target: string, action: string) => {
    setFailed(false);
    await api.act(target, action).then(() => setDone(true), () => setFailed(true));
  }, []);

  const run = useCallback(async (request: Promise<unknown>) => {
    setFailed(false);
    await request.then(() => setDone(true), () => setFailed(true));
  }, []);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(timer);
  }, [done]);

  const show = useCallback((key: string) => {
    setFocus(key);
    location.hash = 'tasks';
  }, []);

  const look = settings?.look;
  useEffect(() => {
    if (look) document.documentElement.dataset.theme = look.theme;
  }, [look?.theme]);

  if (!settings || !look) return <div className="ls" data-theme="dark" />;
  // Before anything below is drawn, so that all of it speaks the same language.
  setLanguage(settings.language ?? 'en');
  const boxes = machinesOf(state?.tasks?.containers ?? [], state?.machines ?? [], state?.hostName || t('tasks.thisHost'));
  const sites = state?.sites ?? [];
  const known = addresses(sites, boxes, settings.proxy?.hosts, location.hostname);
  const named = sites.some((s) => s.name === location.hostname);
  setNames({ sites: settings.proxy?.links === false ? [] : sites, known, here: named ? usualHost('', sites, known, settings.proxy?.hosts) : undefined });

  return (
    <div
      className="ls" data-theme={look.theme} data-mat={look.surface} data-wall={look.wallpaper === 'none' ? '0' : '1'}
      style={{ '--r': `${look.corners}px` } as React.CSSProperties}
    >
      <Wallpaper look={look} />
      <div className="page">
        <Header
          page={page}
          containers={state?.tasks?.containers ?? []}
          onShow={show}
          onContainer={(id, action) => run(api.container(id, action))}
          onCustomize={() => setCustomize(true)}
          onAdd={() => setAdding(true)}
          widgets={state?.widgets ?? []}
          onAction={act}
          onPreset={(name) => { const preset = PRESETS.find(([n]) => n === name); if (preset) save({ ...settings, look: fromPreset(look, preset[1]) }); }}
        />
        <main className="mn">
          {!connected && <p role="status" className="notice">{t('error.offline')}</p>}
          {failed && <p role="alert" className="notice">{t('error.failed')}</p>}
          {page === 'tasks' ? (
            state && <Tasks containerPage={state.containerPage} focus={focus} hostName={state.hostName} tasks={state.tasks} machines={state.machines ?? []} icons={look.icons} onAction={(id, action) => run(api.container(id, action))} onChange={(c) => run(api.override(c))} />
          ) : page === 'storage' ? (
            <Storage system={state?.tasks?.system} />
          ) : page === 'uptime' ? (
            <Uptime containers={state?.tasks?.containers ?? []} machines={state?.machines ?? []} />
          ) : page === 'services' ? (
            <Services
              containers={state?.tasks?.containers ?? []} machines={state?.machines ?? []} hostName={state?.hostName}
              look={look} onLook={() => setCustomize(true)}
              again={(id) => {
                const widget = shown(state?.widgets ?? [], settings).find((w) => w.id === id);
                return widget && widget.all.length > 1 ? () => { save(duplicate(settings, widget)); setDone(true); } : undefined;
              }}
            />
          ) : page === 'apps' ? (
            state && <Apps state={settings.proxy?.links === false ? { ...state, sites: [] } : state} settings={settings} look={look} boxes={boxes} known={known} onChange={save} />
          ) : page === 'proxy' ? (
            state && <Proxy settings={settings} look={look} boxes={boxes} known={known} onChange={save} onConnect={() => setAdding('npm')} />
          ) : page === 'home' ? (
            <Home />
          ) : (
            state && <Overview
              state={state} settings={settings} onChange={save} onAction={act} icons={look.icons} onShow={show}
              onContainer={(id, action) => run(api.container(id, action))} onOverride={(c) => run(api.override(c))} onConnect={setAdding} known={known}
            />
          )}
        </main>
      </div>
      {adding && (
        <AddService
          start={adding === true ? undefined : adding}
          containers={state?.tasks?.containers ?? []} machines={state?.machines ?? []}
          removed={shown(state?.widgets ?? [], settings).filter((w) => settings.hidden.includes(w.id))}
          onRestore={(id) => save({ ...settings, hidden: settings.hidden.filter((h) => h !== id) })}
          optional={(state?.widgets ?? []).filter((w) => w.optional)} added={settings.added ?? []}
          onAdd={(id) => save({ ...settings, added: [...(settings.added ?? []), id], hidden: settings.hidden.filter((h) => h !== id) })}
          onClose={() => setAdding(false)}
        />
      )}
      {done && <div role="status" className="toast">{t('action.done')}</div>}
      {customize && <Customize settings={settings} onChange={save} onClose={() => setCustomize(false)} onLogout={logout} />}
    </div>
  );
}
