import type { Attention, ContainerAction, Layout, Look, Settings, Size, State, Widget } from '@lamplight/schema';
import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { columns, dragged, GAP, layoutFor, lift, move, resize, ROW, solve } from '../grid.ts';
import type { Sizes } from '../grid.ts';
import { say, t } from '../i18n.ts';
import type { Changes } from '../api.ts';
import { address, behind, sitesFor } from '../target.ts';
import { Editor } from './Editor.tsx';
import { AttentionCards, headline, LEVEL_COLOR, useAttention } from './Attention.tsx';
import { WidgetCard } from './WidgetCard.tsx';
import { WidgetSettings } from './WidgetSettings.tsx';
import { Welcome } from './Welcome.tsx';
import { shown as instances, withContainer } from '../widgets.ts';

interface Props {
  state: State;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onAction: (target: string, action: string) => void;
  icons: Look['icons'];
  onContainer: (id: string, action: ContainerAction) => void;
  onShow: (key: string) => void;
  onOverride: (changes: Changes) => void;
  /** Opens the form of one service. */
  onConnect: (service: string) => void;
  /** Which machine each address means. */
  known: Map<string, string>;
}

/** Follows the pointer until it is released. */
function track(onMove: (e: PointerEvent) => void, onEnd: () => void) {
  const end = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    onEnd();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

export function Overview({ state, settings, onChange, onAction, icons, onContainer, onShow, onOverride, onConnect, known }: Props) {
  const [edited, setEdited] = useState<string>();
  const containers = state.tasks?.containers ?? [];
  // Programs on other machines can be stopped from here too.
  const everywhere = [...containers, ...(state.machines ?? []).flatMap((m) => m.tasks?.containers ?? [])];
  const editing_ = containers.find((c) => c.key === edited);
  const [configured, setConfigured] = useState<string>();
  const menuItems = (w: Widget) => {
    const c = behind(w, containers);
    const site = settings.widgets?.[w.id]?.site;
    const url = address(w.open, location.hostname, site);
    const act = (action: ContainerAction, confirm = false) => ({ label: t(`action.${action}`), confirm, run: () => onContainer(c!.id, action) });
    return [
      ...(url ? [{ label: t('widget.open'), detail: new URL(url).host, run: () => void window.open(url, '_blank', 'noopener') }] : []),
      ...(c ? [
        ...(c.state === 'running' ? [act('restart'), act('stop', true)] : [act('start')]),
        { label: t('widget.show'), run: () => onShow(c.key) },
        { label: t('tasks.editOne'), run: () => setEdited(c.key) },
        ...(state.containerPage && c.id ? [{ label: t('portainer.edit'), run: () => void window.open(address(state.containerPage!.replace('{id}', c.id), location.hostname), '_blank', 'noopener') }] : []),
      ] : []),
    ];
  };
  const { look } = settings;
  const [width, setWidth] = useState(0);
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<Settings[]>([]);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number }>();
  const grid = useRef<HTMLElement>(null);
  const notices = state.attention.filter((a) => a.level !== 'warning' || !((settings.later?.[a.id] ?? 0) > Date.now()));
  const attention = useAttention(notices, look);
  const postpone = (item: Attention) => {
    const later = Object.fromEntries(Object.entries(settings.later ?? {}).filter(([, until]) => until > Date.now()));
    onChange({ ...settings, later: { ...later, [item.id]: Date.now() + 86_400_000 } });
  };

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const cols = columns(width);
  const all = instances(state.widgets, settings, (title, view) => t('widget.part', { name: say(title), part: settings.language === 'de' ? say(view) : say(view).toLowerCase() })).map((w) => withContainer(w, behind(w, containers)));
  const own = (action: string) => /^(start|stop|restart):(.+)$/.exec(action);
  const widgets = all.filter((w) => !settings.hidden.includes(w.id));
  const hidden = all.filter((w) => settings.hidden.includes(w.id));
  const ids = widgets.map((w) => w.id);
  const keep = look.gaps === 'keep';
  const sizes: Sizes = Object.fromEntries(all.map((w) => [w.id, settings.sizes[w.id] ?? w.size]));
  const base = layoutFor(settings.layouts, ids, sizes, cols, keep);

  // "Grow" shows a wider widget while it has news, without changing what is saved.
  let shown = { layout: base, sizes };
  if (look.grow && !editing) {
    for (const w of widgets) {
      if (w.level && shown.sizes[w.id] === 's' && w.sizes.includes('w')) shown = resize(shown.layout, shown.sizes, w.id, 'w', cols, keep);
    }
  }
  // While arranging, the saved places show, so that moving them means something.
  if (look.activeFirst && !editing) {
    const busy = new Set(widgets.filter((w) => w.active || w.level === 'error').map((w) => w.id));
    shown = { ...shown, layout: lift(shown.layout, shown.sizes, cols, keep, busy) };
  }
  const { pos, rows } = solve(shown.layout, shown.sizes, cols);
  const cell = (width - (cols - 1) * GAP) / cols;
  const px = (p: { x: number; y: number; w: number; h: number }) => ({
    left: p.x * (cell + GAP), top: p.y * (ROW + GAP), width: p.w * cell + (p.w - 1) * GAP, height: p.h * ROW + (p.h - 1) * GAP,
  });

  const remember = () => setHistory((h) => [...h.slice(-29), settings]);
  const withLayout = (layout: Layout, nextSizes: Sizes = sizes): Settings => {
    // A change on the wide layout redraws the narrower ones from it.
    const layouts = cols === 6 ? { '6': layout } : { ...settings.layouts, [`${cols}`]: layout };
    return { ...settings, layouts, sizes: { ...settings.sizes, ...nextSizes } };
  };
  const setSize = (id: string, size: Size) => {
    remember();
    const next = resize(base, sizes, id, size, cols, keep);
    onChange(withLayout(next.layout, next.sizes));
  };
  const remove = (id: string) => {
    remember();
    // What was added is taken off again; the rest is hidden and can be restored.
    if (settings.added?.includes(id)) onChange({ ...settings, added: settings.added.filter((a) => a !== id) });
    else onChange({ ...settings, hidden: [...settings.hidden, id] });
  };

  const startDrag = (id: string) => (e: ReactPointerEvent) => {
    if (e.button || (e.target as Element).closest('[data-nodrag]')) return;
    e.preventDefault();
    const origin = grid.current!.getBoundingClientRect();
    const start = pos[id]!;
    const offX = e.clientX - origin.left - start.x * (cell + GAP);
    const offY = e.clientY - origin.top - start.y * (ROW + GAP);
    let last = `${start.x},${start.y}`;
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = grid.current!.getBoundingClientRect();
      return { id, x: ev.clientX - r.left - offX, y: ev.clientY - r.top - offY };
    };
    remember();
    setDrag(at(e));
    track((ev) => {
      const next = at(ev);
      setDrag(next);
      const x = Math.max(0, Math.min(cols - start.w, Math.round(next.x / (cell + GAP))));
      const y = Math.max(0, Math.round(next.y / (ROW + GAP)));
      if (`${x},${y}` === last) return;
      last = `${x},${y}`;
      onChange(withLayout(move(base, sizes, id, x, y, cols)));
    }, () => setDrag(undefined));
  };

  const startResize = (id: string, allowed: Size[]) => (e: ReactPointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const { clientX, clientY } = e;
    const first = sizes[id]!;
    let last = first;
    remember();
    track((ev) => {
      const best = dragged(first, allowed, cols, ev.clientX - clientX, ev.clientY - clientY, cell + GAP, ROW + GAP);
      if (best === last) return;
      last = best;
      const next = resize(base, sizes, id, best, cols, keep);
      onChange(withLayout(next.layout, next.sizes));
    }, () => {});
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    onChange({ ...previous, look });
  };

  return (
    <>
      <div className="title">
        <div className="title-main">
          <h1 className="h1">{look.text === 'full' || !notices.length ? headline(notices) : t('headline.short', { count: notices.length })}</h1>
          {attention.bar}
        </div>
        <div className="chips">
          {editing && (
            <>
              <button className="b" onClick={undo} disabled={!history.length}>{t('edit.undo')}</button>
              <button className="b" onClick={() => { remember(); onChange({ ...settings, layouts: {}, sizes: {}, hidden: [], added: [], widgets: {}, copies: [] }); }}>{t('edit.reset')}</button>
            </>
          )}
          {all.length > 0 && (
            <button className="b" onClick={() => setEditing(!editing)}>{t(editing ? 'edit.done' : 'edit.arrange')}</button>
          )}
        </div>
        {look.text === 'full' && (editing || state.headsub) && <p className="mu">{editing ? t('edit.hint') : `${say(state.headsub)}${look.color === 'active' ? ` ${t('overview.lit')}` : ''}`}</p>}
      </div>

      {!settings.welcomed && <Welcome containers={containers} machines={state.machines ?? []} onClose={() => onChange({ ...settings, welcomed: true })} />}
      {attention.cards && <AttentionCards items={notices} onAction={onAction} onShow={onShow} onLater={postpone} short={look.text === 'minimal'} />}

      {editing && hidden.length > 0 && (
        <div className="chips center">
          <span className="mu">{t('edit.hidden')}</span>
          {hidden.map((w) => (
            <button key={w.id} className="b s" onClick={() => { remember(); onChange({ ...settings, hidden: settings.hidden.filter((h) => h !== w.id) }); }}>
              {t('edit.restore', { name: say(w.title) })}
            </button>
          ))}
        </div>
      )}

      {!all.length && <p className="pn">{t('overview.empty')}</p>}
      {all.filter((w) => w.id === configured).map((w) => (
        <WidgetSettings key={w.id} sites={sitesFor(w.open, state.sites ?? [], known)} links={settings.proxy?.links !== false} library={state.tasks?.library ?? []} widget={w} size={sizes[w.id]!} settings={settings} onChange={(next) => { remember(); onChange(next); }} onResize={(size) => setSize(w.id, size)} onSubscribe={() => { setConfigured(undefined); onConnect('calendar'); }} onClose={() => setConfigured(undefined)} />
      ))}

      {editing_ && (
        <Editor key={editing_.key} container={editing_} library={state.tasks!.library} groups={[...new Set(containers.map((c) => c.group).filter(Boolean))].sort()} icons={icons} onSave={onOverride} onClose={() => setEdited(undefined)} />
      )}
      <section ref={grid} aria-label={t('overview.widgets')} className="grid" style={{ height: Math.max(0, rows * (ROW + GAP) - GAP) }}>
        {drag && pos[drag.id] && <div className="slot" style={px(pos[drag.id]!)} />}
        {width > 0 && widgets.map((w) => {
          const p = pos[w.id]!;
          const dragged = drag?.id === w.id;
          return (
            <WidgetCard
              key={w.id} widget={w} menuItems={menuItems(w)} look={look} size={shown.sizes[w.id]!} cols={cols} editing={editing} dragging={dragged}
              style={{ ...px(p), ...(dragged ? { left: drag.x, top: drag.y } : {}) }}
              onAction={(action) => { const c = w.service ? own(action) : null; return c ? onContainer(c[2]!, c[1] as ContainerAction) : onAction(w.source, action); }}
              container={(open) => {
                const c = behind({ ...w, open }, everywhere);
                return c && { running: c.state === 'running', ram: c.ram, run: (action) => onContainer(c.id, action as ContainerAction) };
              }}
              without={settings.widgets?.[w.id]?.without}
              onWithout={(without) => onChange({ ...settings, widgets: { ...settings.widgets, [w.id]: { ...settings.widgets?.[w.id], without } } })}
              url={address(w.open, location.hostname, settings.widgets?.[w.id]?.site)} onSettings={() => setConfigured(w.id)} onShowContainer={onShow}
              filter={settings.widgets?.[w.id]?.filter ?? ''}
              onFilter={(filter) => onChange({ ...settings, widgets: { ...settings.widgets, [w.id]: { ...settings.widgets?.[w.id], filter } } })}
              onDrag={startDrag(w.id)} onResizeDrag={startResize(w.id, w.sizes)}
              onNudge={(dx, dy) => { remember(); onChange(withLayout(move(base, sizes, w.id, p.x + dx, p.y + dy, cols))); }}
              onResize={(size) => setSize(w.id, size)} onRemove={() => remove(w.id)}
            />
          );
        })}
        {!editing && !drag && widgets.map((w) => {
          const p = pos[w.id]!;
          if (!w.level || !look.badges) return null;
          const label = `${say(w.title)}: ${t(`level.${w.level}`)}`;
          return (
            <span key={w.id} className="bdg" role="img" aria-label={label} title={label}
              style={{ left: px(p).left + px(p).width - 24, top: px(p).top - 7, background: LEVEL_COLOR[w.level] }}>
              {w.level === 'info' ? (w.waiting ?? 1) : '!'}
            </span>
          );
        })}
      </section>
    </>
  );
}
