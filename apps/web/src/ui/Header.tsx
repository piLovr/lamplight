import type { Container, ContainerAction, Widget } from '@lamplight/schema';
import { t } from '../i18n.ts';
import { Search } from './Search.tsx';

export const PAGES = ['overview', 'tasks', 'storage', 'uptime', 'home', 'services'] as const;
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
  onLogout: () => void;
  widgets: Widget[];
  onAction: (target: string, action: string) => void;
  onPreset: (name: string) => void;
}

export function Header({ page, containers, onShow, onContainer, onCustomize, onAdd, onLogout, widgets, onAction, onPreset }: Props) {
  return (
    <header className="hd">
      <Mark />
      <nav aria-label={t('head.views')}>
        {PAGES.map((p) => (
          <a key={p} className="nav" href={`#${p}`} data-on={p === page ? '1' : '0'} aria-current={p === page ? 'page' : undefined}>
            {t(`nav.${p}`)}
          </a>
        ))}
      </nav>
      <Search containers={containers} onShow={onShow} onContainer={onContainer} onAdd={onAdd} onCustomize={onCustomize} widgets={widgets} onAction={onAction} onPreset={onPreset} />
      <button className="b" onClick={onLogout}>{t('head.logout')}</button>
      <button className="b" onClick={onCustomize}>{t('head.customize')}</button>
      <button className="b p" onClick={onAdd}>{t('add.widget')}</button>
    </header>
  );
}
