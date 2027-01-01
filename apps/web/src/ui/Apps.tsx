import type { Look, Settings, State } from '@lamplight/schema';
import { useState } from 'react';
import { say, t } from '../i18n.ts';
import { launchers } from '../launch.ts';
import type { Box } from '../proxy.ts';
import { Picture } from './Icon.tsx';
import { useApps } from './useApps.ts';

interface Props {
  state: State;
  settings: Settings;
  look: Look;
  boxes: Box[];
  known: Map<string, string>;
  onChange: (settings: Settings) => void;
}

/** Every page there is, one tap away. Made to be a phone's start page. */
export function Apps({ state, settings, look, boxes, known, onChange }: Props) {
  const { list, failed } = useApps(boxes.map((b) => `${b.id}${b.address}${b.containers.map((c) => c.key + c.state)}`).join());
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  if (!list) return <p className={failed ? 'pn' : 'mu'}>{t(failed ? 'error.failed' : 'apps.looking')}</p>;

  const own = settings.apps ?? {};
  const shown = (x: { key: string; usual: boolean }) => own[x.key] ?? x.usual;
  const all = launchers(state, list, boxes, known, location.hostname, say);
  const wanted = query.trim().toLowerCase();
  const sections = all
    .map((s) => ({ ...s, items: s.items.filter((x) => (choosing || shown(x)) && `${x.title} ${x.sub ?? ''}`.toLowerCase().includes(wanted)) }))
    .filter((s) => s.items.length);
  const everything = all.flatMap((s) => s.items);
  const set = (items: typeof everything, on: boolean) => {
    const next = { ...own };
    // Only what differs from the usual is kept.
    for (const x of items) if (x.usual === on) delete next[x.key]; else next[x.key] = on;
    onChange({ ...settings, apps: next });
  };

  return (
    <div className="apps">
      <div className="page-head">
        <h1 className="h1">{t('nav.apps')}</h1>
        <div className="apps-tools">
          <input
            className="fld" type="search" value={query} placeholder={t('apps.find')} aria-label={t('apps.find')} enterKeyHint="go"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { const first = sections[0]?.items[0]; if (e.key === 'Enter' && first && wanted && !choosing) location.href = first.href; }}
          />
          <button className="b" aria-pressed={choosing} onClick={() => setChoosing(!choosing)}>{t(choosing ? 'custom.done' : 'apps.choose')}</button>
        </div>
      </div>
      {choosing && (
        <div className="apps-choose">
          <span className="mu sm">{t('apps.chooseHint')}</span>
          <button className="b s" onClick={() => set(everything, false)}>{t('home.hideAll')}</button>
          <button className="b s" onClick={() => set(everything, true)}>{t('home.showAll')}</button>
        </div>
      )}
      {!sections.length && <p className="pn">{t(wanted ? 'apps.none' : list.checking ? 'apps.looking' : 'apps.empty')}</p>}
      {sections.map((s) => (
        <section key={s.id} aria-label={s.name ?? t('apps.elsewhere')}>
          {(sections.length > 1 || choosing) && <h2 className="h2">{s.name ?? t('apps.elsewhere')}</h2>}
          <ul className="launch">
            {s.items.map((x) => {
              const face = (
                <>
                  <span className="face" style={x.logo ? undefined : { background: x.color, color: '#14130f' }} aria-hidden="true">
                    {x.logo && look.icons !== 'off' ? <Picture logo={x.logo} /> : x.title.charAt(0).toUpperCase()}
                  </span>
                  <span className="name">{x.title}</span>
                  {(x.sub || !x.running) && <span className="mu sub">{x.running ? x.sub : t('apps.off')}</span>}
                </>
              );
              return (
                <li key={x.key}>
                  {choosing
                    ? <button className="app" aria-pressed={shown(x)} data-dim={shown(x) ? undefined : ''} onClick={() => set([x], !shown(x))}>{face}</button>
                    : <a className="app" href={x.href} title={x.href} data-dim={x.running ? undefined : ''}>{face}</a>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {list.checking && sections.length > 0 && <p role="status" className="mu sm">{t('apps.looking')}</p>}
    </div>
  );
}
