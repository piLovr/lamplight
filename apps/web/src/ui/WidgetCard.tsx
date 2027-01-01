import type { Block, Look, Size, Text, Widget } from '@lamplight/schema';
import { useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { say, t } from '../i18n.ts';
import { ink } from '../ink.ts';
import { Blocks } from './Blocks.tsx';
import { Icon } from './Icon.tsx';

const ERROR = '#ff7360';

function fill(widget: Widget, look: Look): '1' | 't' | '' {
  if (look.color === 'full') return '1';
  if (look.color === 'service') return widget.active ? '1' : 't';
  if (look.color === 'active') return widget.active || widget.level === 'error' ? '1' : '';
  return '';
}

interface Props {
  widget: Widget;
  look: Look;
  size: Size;
  cols: number;
  style: CSSProperties;
  editing: boolean;
  dragging: boolean;
  onAction: (action: string) => void;
  onDrag: (e: PointerEvent) => void;
  onResizeDrag: (e: PointerEvent) => void;
  onNudge: (dx: number, dy: number) => void;
  onResize: (size: Size) => void;
  onRemove: () => void;
  onSettings: () => void;
  /** The service's page, opened by a click on the title. */
  url?: string;
  filter: string;
  onFilter: (filter: string) => void;
  onShowContainer: (key: string) => void;
  /** More menu entries, for a widget with a container or a page. */
  container: (address: string) => { running: boolean; ram: number; run: (action: string) => void } | undefined;
  without?: string[];
  onWithout: (without: string[]) => void;
  menuItems?: { label: string; detail?: string; confirm?: boolean; run: () => void }[];
}

export function WidgetCard(props: Props) {
  const { widget: w, look, size, editing } = props;
  // One view in several forms needs no second row of tabs.
  const only = w.views.length === 1 ? w.views[0]!.body : undefined;
  const views: { id: string; label: Text; body: Block }[] = only?.type === 'options' ? only.options : w.views;
  const [view, setView] = useState(views[0]?.id);
  const [menu, setMenu] = useState(false);
  const [armed, setArmed] = useState<string>();
  const current = views.find((v) => v.id === view) ?? w.views[0]!;
  const name = say(w.title);
  const color = w.level === 'error' && look.color === 'active' ? ERROR : w.color;

  const moveKey = (e: KeyboardEvent) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const)[e.key as 'ArrowUp'];
    if (!d) return;
    e.preventDefault();
    props.onNudge(d[0], d[1]);
  };
  const sizeKey = (e: KeyboardEvent) => {
    // "=" is the same key as "+" without Shift.
    const step = e.key === '+' || e.key === '=' ? 1 : e.key === '-' ? -1 : 0;
    const next = w.sizes[w.sizes.indexOf(size) + step];
    if (step && next) props.onResize(next);
  };

  return (
    <article
      className="w" aria-label={name} data-s={size} data-full={fill(w, look)} data-drag={props.dragging ? '1' : '0'} data-edit={editing ? '1' : '0'}
      style={{ ...props.style, '--c': color, '--ci': ink(color), zIndex: menu ? 30 : undefined } as CSSProperties}
      onPointerDown={editing ? props.onDrag : undefined}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setMenu(false)}
    >
      <div className="w-head">
        <Icon name={name} logo={w.logo} mode={look.icons} />
        <h2 className="el">
          {props.url && !editing ? <a href={props.url} target="_blank" rel="noopener noreferrer" title={t('widget.openAt', { name })}>{name} <span aria-hidden="true">↗</span></a> : name}
        </h2>
        {!editing && (
          <button className="mb" aria-label={t('widget.menu', { name })} aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" />
            </svg>
          </button>
        )}
        {!editing && size !== 's' && views.length > 1 && (
          <div className="tabs">
            {views.map((v) => (
              <button key={v.id} className="tab" data-on={v.id === current.id ? '1' : '0'} aria-pressed={v.id === current.id} onClick={() => setView(v.id)}>
                {say(v.label)}
              </button>
            ))}
          </div>
        )}
        {editing && (
          <div className="edit-buttons">
            <button className="b s" data-nodrag="1" aria-label={t('widget.settingsOf', { name })} onClick={props.onSettings}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M1 4h6M11 4h2M1 10h2M7 10h6M9 2v4M5 8v4" /></svg>
            </button>
            <button className="b s" aria-label={t('widget.move', { name })} onKeyDown={moveKey}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M7 1v12M1 7h12M5 3l2-2 2 2M5 11l2 2 2-2M3 5L1 7l2 2M11 5l2 2-2 2" /></svg>
            </button>
            <button className="b s" data-nodrag="1" aria-label={t('widget.remove', { name })} onClick={props.onRemove}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" /></svg>
            </button>
          </div>
        )}
      </div>

      {menu && !editing && (
        <div className="menu" onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
          {props.menuItems?.map((item) => (
            <button
              key={item.label} className={`mi${armed === item.label ? ' danger' : ''}`}
              onClick={() => {
                // Stopping is asked twice.
                if (item.confirm && armed !== item.label) return setArmed(item.label);
                setArmed(undefined);
                setMenu(false);
                item.run();
              }}
            >
              {armed === item.label ? t('tasks.confirmStop') : item.label}{item.detail && <span className="mu sm">{item.detail}</span>}
            </button>
          ))}
          <button className="mi" onClick={() => { setMenu(false); props.onSettings(); }}>{t('widget.settings')}</button>
          <div className="mu sm">{t('widget.size')}</div>
          {w.sizes.map((s) => (
            <button key={s} className="mi" aria-pressed={s === size} onClick={() => { setMenu(false); props.onResize(s); }}>
              {t(`size.${s}`)}{s === size && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          <button className="mi" onClick={props.onRemove}>{t('widget.hide')}</button>
        </div>
      )}

      <div className="body">
        <Blocks
          body={current.body} size={size} cols={props.cols} minimal={look.text === 'minimal'} onAction={props.onAction}
          filter={props.filter} onFilter={props.onFilter} onShow={props.onShowContainer} container={props.container} without={props.without} onWithout={props.onWithout}
        />
      </div>

      {editing && (
        <button className="rz" data-nodrag="1" aria-label={t('widget.resize', { name })} onPointerDown={props.onResizeDrag} onKeyDown={sizeKey}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 5v7H5M12 12L6 6" /></svg>
        </button>
      )}
    </article>
  );
}
