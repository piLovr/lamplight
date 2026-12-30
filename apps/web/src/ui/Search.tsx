import type { Container, ContainerAction } from '@lamplight/schema';
import { useState } from 'react';
import { t } from '../i18n.ts';
import { PAGES } from './Header.tsx';

interface Props {
  containers: Container[];
  onShow: (key: string) => void;
  onContainer: (id: string, action: ContainerAction) => void;
  onAdd: () => void;
  onCustomize: () => void;
}

/** Find a page or a container, or tell one to start, stop or restart. */
export function Search({ containers, onShow, onContainer, onAdd, onCustomize }: Props) {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);

  const all = [
    ...PAGES.map((p) => ({ label: t(`nav.${p}`), kind: t('search.page'), run: () => void (location.hash = p) })),
    { label: t('services.add'), kind: t('search.action'), run: onAdd },
    { label: t('head.customize'), kind: t('search.action'), run: onCustomize },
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
            <button key={hit.label} className="mi" data-on={i === at ? '1' : '0'} onClick={() => run(hit)}>
              <span className="el">{hit.label}</span><span className="mu sm">{hit.kind}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
