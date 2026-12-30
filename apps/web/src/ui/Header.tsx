import { t } from '../i18n.ts';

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

export function Header({ page, onCustomize, onLogout }: { page: Page; onCustomize: () => void; onLogout: () => void }) {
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
      <button className="b" onClick={onLogout}>{t('head.logout')}</button>
      <button className="b" onClick={onCustomize}>{t('head.customize')}</button>
    </header>
  );
}
