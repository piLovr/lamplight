import type { Layout, Settings, Size, State } from '@lamplight/schema';
import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { columns, DIM, GAP, layoutFor, move, resize, ROW, solve } from '../grid.ts';
import type { Sizes } from '../grid.ts';
import { say, t } from '../i18n.ts';
import { AttentionCards, headline, LEVEL_COLOR, useAttention } from './Attention.tsx';
import { WidgetCard } from './WidgetCard.tsx';

interface Props {
  state: State;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onAction: (target: string, action: string) => void;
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

export function Overview({ state, settings, onChange, onAction }: Props) {
  const { look } = settings;
  const [width, setWidth] = useState(0);
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<Settings[]>([]);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number }>();
  const grid = useRef<HTMLElement>(null);
  const attention = useAttention(state.attention, look);

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const cols = columns(width);
  const widgets = state.widgets.filter((w) => !settings.hidden.includes(w.id));
  const hidden = state.widgets.filter((w) => settings.hidden.includes(w.id));
  const ids = widgets.map((w) => w.id);
  const keep = look.gaps === 'keep';
  const sizes: Sizes = Object.fromEntries(state.widgets.map((w) => [w.id, settings.sizes[w.id] ?? w.size]));
  const base = layoutFor(settings.layouts, ids, sizes, cols, keep);

  // "Grow" shows a wider widget while it has news, without changing what is saved.
  let shown = { layout: base, sizes };
  if (look.grow && !editing) {
    for (const w of widgets) {
      if (w.level && shown.sizes[w.id] === 's' && w.sizes.includes('w')) shown = resize(shown.layout, shown.sizes, w.id, 'w', cols, keep);
    }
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
    onChange({ ...settings, hidden: [...settings.hidden, id] });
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
    const start = pos[id]!;
    const { clientX, clientY } = e;
    let last = sizes[id]!;
    remember();
    track((ev) => {
      const w = start.w + (ev.clientX - clientX) / (cell + GAP);
      const h = start.h + (ev.clientY - clientY) / (ROW + GAP);
      const best = [...allowed].sort((a, b) => Math.hypot(DIM[a][0] - w, DIM[a][1] - h) - Math.hypot(DIM[b][0] - w, DIM[b][1] - h))[0]!;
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
          <h1 className="h1">{headline(state.attention)}</h1>
          {attention.bar}
        </div>
        <div className="chips">
          {editing && (
            <>
              <button className="b" onClick={undo} disabled={!history.length}>{t('edit.undo')}</button>
              <button className="b" onClick={() => { remember(); onChange({ ...settings, layouts: {}, sizes: {}, hidden: [] }); }}>{t('edit.reset')}</button>
            </>
          )}
          {widgets.length + hidden.length > 0 && (
            <button className="b" onClick={() => setEditing(!editing)}>{t(editing ? 'edit.done' : 'edit.arrange')}</button>
          )}
        </div>
        {look.text === 'full' && (editing || state.headsub) && <p className="mu">{editing ? t('edit.hint') : say(state.headsub)}</p>}
      </div>

      {attention.cards && <AttentionCards items={state.attention} onAction={onAction} />}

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

      {!state.widgets.length && <p className="pn">{t('overview.empty')}</p>}

      <section ref={grid} aria-label={t('overview.widgets')} className="grid" style={{ height: Math.max(0, rows * (ROW + GAP) - GAP) }}>
        {drag && pos[drag.id] && <div className="slot" style={px(pos[drag.id]!)} />}
        {width > 0 && widgets.map((w) => {
          const p = pos[w.id]!;
          const dragged = drag?.id === w.id;
          return (
            <WidgetCard
              key={w.id} widget={w} look={look} size={shown.sizes[w.id]!} cols={cols} editing={editing} dragging={dragged}
              style={{ ...px(p), ...(dragged ? { left: drag.x, top: drag.y } : {}) }}
              onAction={(action) => onAction(w.id, action)}
              onDrag={startDrag(w.id)} onResizeDrag={startResize(w.id, w.sizes)}
              onNudge={(dx, dy) => { remember(); onChange(withLayout(move(base, sizes, w.id, p.x + dx, p.y + dy, cols))); }}
              onResize={(size) => setSize(w.id, size)} onRemove={() => remove(w.id)}
            />
          );
        })}
        {!editing && !drag && widgets.map((w) => {
          const p = pos[w.id]!;
          if (!w.level) return null;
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
