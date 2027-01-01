import type { Container, ContainerAction, Widget } from '@lamplight/schema';
import { useState } from 'react';
import { address } from '../target.ts';
import { say, t } from '../i18n.ts';
import { PRESETS } from './Customize.tsx';
import { PAGES } from './Header.tsx';

interface Props {
  containers: Container[];
  onShow: (key: string) => void;
  onContainer: (id: string, action: ContainerAction) => void;
  onAdd: () => void;
  onCustomize: () => void;
  widgets: Widget[];
  onAction: (target: string, action: string) => void;
  onPreset: (name: string) => void;
}

/** Find a page or a container, or tell one to start, stop or restart. */
export function Search({ containers, onShow, onContainer, onAdd, onCustomize, widgets, onAction, onPreset }: Props) {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);

  const all = [
    ...PAGES.map((p) => ({ label: t(`nav.${p}`), kind: t('search.page'), run: () => void (location.hash = p) })),
    { label: t('search.wakes'), kind: t('search.page'), run: () => void (location.hash = 'storage') },
    { label: t('add.widget'), kind: t('search.action'), run: onAdd },
    { label: t('head.customize'), kind: t('search.action'), run: onCustomize },
    ...PRESETS.map(([name]) => ({ label: t('search.look', { name: t(`preset.${name}`) }), kind: t('search.action'), run: () => onPreset(name) })),
    // A widget by its name, with what it says right now.
    ...widgets.flatMap((w) => {
      const body = w.views[0]?.body;
      const now = body && 'number' in body && body.number !== undefined ? [say(body.number), ...('unit' in body && body.unit ? [say(body.unit)] : []), ...('sub' in body && body.sub ? [say(body.sub)] : [])].join(' ') : t('search.widget');
      return [{ label: say(w.title), kind: now, run: () => void (w.open ? window.open(address(w.open, location.hostname), '_blank', 'noopener') : (location.hash = 'overview')) }];
    }),
    // What a widget offers as a button, unless it wants to be asked first.
    ...widgets.flatMap((w) => w.views.flatMap(({ body }) => {
      const actions = [...('action' in body && body.action ? [body.action] : []), ...(body.type === 'list' ? body.rows.flatMap((r) => r.action ?? []) : [])];
      return actions.filter((a) => !a.confirm && !a.href).map((a) => ({ label: `${say(a.label)}: ${say(w.title)}`, kind: t('search.action'), run: () => onAction(w.id, a.id) }));
    })),
    ...containers.flatMap((c) => [
      { label: t('search.show', { name: c.title }), kind: t('search.view'), run: () => onShow(c.key) },
      ...(c.state === 'running' ? (['restart', 'stop'] as const) : (['start'] as const))
        .map((action) => ({ label: `${t(`action.${action}`)} ${c.title}`, kind: t('search.action'), run: () => onContainer(c.id, action) })),
    ]),
  ];
  const hits = words.length ? all.filter((x) => words.every((w) => x.label.toLowerCase().includes(w))).slice(0, 8) : [];
  const run = (hit: (typeof hits)[number]) => {
    setText('');
    hit.run();
  };

  return (
    <div className="search">
      <input
        className="fld" type="search" value={text} placeholder={t('search.hint')} aria-label={t('search.hint')} autoComplete="off"
        onChange={(e) => { setText(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText('');
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setAt((at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length));
          }
          if (e.key === 'Enter' && hits[at]) run(hits[at]);
        }}
      />
      {hits.length > 0 && (
        <div className="menu">
          {hits.map((hit, i) => (
            <button key={`${hit.label}${i}`} className="mi" data-on={i === at ? '1' : '0'} onClick={() => run(hit)}>
              <span className="el">{hit.label}</span><span className="mu sm el">{hit.kind}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
