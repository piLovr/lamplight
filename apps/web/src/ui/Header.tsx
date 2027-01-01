import type { Container, ContainerAction, Widget } from '@lamplight/schema';
import { useEffect, useRef } from 'react';
import { t } from '../i18n.ts';
import { Search } from './Search.tsx';

export const PAGES = ['overview', 'apps', 'tasks', 'storage', 'uptime', 'home', 'services', 'proxy'] as const;
export type Page = (typeof PAGES)[number];

export function Mark() {
  return (
    <div className="mark">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="1" y="1" width="10" height="10" rx="3" fill="#f7d54a" />
        <rect x="13" y="1" width="10" height="10" rx="3" fill="currentColor" opacity=".28" />
        <rect x="1" y="13" width="10" height="10" rx="3" fill="currentColor" opacity=".28" />
        <rect x="13" y="13" width="10" height="10" rx="3" fill="#8fb8ff" />
      </svg>
      <span>Lamplight</span>
    </div>
  );
}

interface Props {
  page: Page;
  containers: Container[];
  onShow: (key: string) => void;
  onContainer: (id: string, action: ContainerAction) => void;
  onCustomize: () => void;
  onAdd: () => void;
  widgets: Widget[];
  onAction: (target: string, action: string) => void;
  onPreset: (name: string) => void;
}

export function Header({ page, containers, onShow, onContainer, onCustomize, onAdd, widgets, onAction, onPreset }: Props) {
  const nav = useRef<HTMLElement>(null);
  // On a phone the row of pages scrolls; the open one should be in it.
  useEffect(() => {
    const row = nav.current;
    const on = row?.querySelector<HTMLElement>('[data-on="1"]');
    if (row && on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [page]);
  return (
    <header className="hd" data-page={page}>
      <Mark />
      <nav ref={nav} aria-label={t('head.views')}>
        {PAGES.map((p) => (
          <a key={p} className="nav" href={`#${p}`} data-on={p === page ? '1' : '0'} aria-current={p === page ? 'page' : undefined}>
            {t(`nav.${p}`)}
          </a>
        ))}
      </nav>
      <Search containers={containers} onShow={onShow} onContainer={onContainer} onAdd={onAdd} onCustomize={onCustomize} widgets={widgets} onAction={onAction} onPreset={onPreset} />
      <button className="b" onClick={onCustomize}>{t('head.customize')}</button>
      <button className="b p" aria-label={t('add.widget')} onClick={onAdd}><span data-late="1">{t('add.widget')}</span><span className="narrow" aria-hidden="true">+</span></button>
    </header>
  );
}
