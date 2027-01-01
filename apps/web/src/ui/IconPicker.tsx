import type { Tasks } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { IconChoice, IconSet } from '../api.ts';
import { t } from '../i18n.ts';
import { Picture } from './Icon.tsx';

type Tab = 'services' | IconSet;

interface Props {
  services: Tasks['library'];
  chosen?: string;
  /** Only pictures of one's own, to add or to choose again. */
  own?: boolean;
  onPick: (id: string, logo: string) => void;
}

const base64 = (file: File) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done((reader.result as string).split(',')[1]!);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });

/** Searches the logos of the services, all brands, symbols, or adds an own picture. */
export function IconPicker({ services, chosen, own, onPick }: Props) {
  const [tab, setTab] = useState<Tab>(own ? 'own' : 'services');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ total: number; icons: IconChoice[] }>({ total: 0, icons: [] });
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const [added, setAdded] = useState(0);

  useEffect(() => {
    if (tab === 'services') return;
    let current = true;
    const timer = setTimeout(() => api.icons(tab, query).then((r) => current && setFound(r), () => {}), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [tab, query, added]);

  const icons = tab === 'services' ? services.filter((s) => s.name.toLowerCase().includes(query.toLowerCase())) : found.icons;

  const add = async (body: Promise<{ name?: string; data?: string; url?: string }>) => {
    setBad(false);
    try {
      const picture = await api.addPicture(await body);
      onPick(picture.id, picture.logo);
      setLink('');
      setQuery('');
      setAdded((n) => n + 1);
    } catch {
      setBad(true);
    }
  };

  return (
    <div className="picker">
      {!own && <div className="chips">
        {(['services', 'brand', 'mdi'] as const).map((x) => (
          <button type="button" key={x} className="chip" data-on={tab === x ? '1' : '0'} aria-pressed={tab === x} onClick={() => { setTab(x); setFound({ total: 0, icons: [] }); }}>
            {t(`editor.set.${x}`)}
          </button>
        ))}
      </div>}
      {(tab !== 'own' || found.total > 12) && <input
        className="fld" aria-label={t('editor.search')} placeholder={t('editor.search')} value={query}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />}
      {tab === 'own' && (
        <>
          <label>
            <span className="label">{t('editor.upload')}</span>
            <input
              type="file" accept=".svg,.png,.webp"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) void add(base64(file).then((data) => ({ name: file.name, data }))); }}
            />
          </label>
          <div className="add">
            <input className="fld" aria-label={t('editor.link')} placeholder={t('editor.link')} value={link} onChange={(e) => setLink(e.target.value)} />
            <button type="button" className="b" disabled={!link} onClick={() => void add(Promise.resolve({ url: link }))}>{t('editor.fetch')}</button>
          </div>
          {bad && <p role="alert" className="notice">{t('editor.badPicture')}</p>}
        </>
      )}
      <div className="logos">
        {icons.map((l) => (
          <button type="button" key={l.id} title={l.name} aria-label={l.name} aria-pressed={chosen === l.id} onClick={() => onPick(l.id, l.logo)}>
            <Picture logo={l.logo} />
          </button>
        ))}
      </div>
      {!icons.length && query && <span className="mu sm">{t('editor.nothing')}</span>}
      {tab !== 'services' && found.total > found.icons.length && <span className="mu sm">{t('editor.more', { shown: found.icons.length, total: found.total })}</span>}
    </div>
  );
}
