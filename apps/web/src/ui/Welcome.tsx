import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { found, places } from '../found.ts';
import type { Found } from '../found.ts';
import { count, t } from '../i18n.ts';
import { origin } from '../origin.ts';
import { Icon } from './Icon.tsx';

/** The first start: what was found by itself, before anything is connected. Tap away what you do not want. */
export function Welcome({ containers, machines, onClose }: { containers: Container[]; machines: Machine[]; onClose: () => void }) {
  const [list, setList] = useState<ServiceList>();
  const [without, setWithout] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  useEffect(() => void api.services().then(setList, () => {}), []);
  const here = list && !list.connected.length ? found(places(containers, machines), list) : [];
  if (!list || !here.length) return null;
  const service = (f: Found) => list.available.find((s) => s.id === f.service)!;
  const where = (f: Found) => service(f).fields.find((x) => x.id === 'url' || x.id === 'host')!.id;
  // With an address alone it can start at once; anything else needs what only a person knows.
  const easy = (f: Found) => !!f.address && service(f).fields.every((x) => x.optional || x.id === where(f));
  const chosen = here.filter((f) => !without.has(f.key));

  const start = async () => {
    setBusy(true);
    for (const f of chosen.filter(easy)) await api.connect(f.service, f.as, { [where(f)]: f.address }).catch(() => {});
    onClose();
    if (chosen.some((f) => !easy(f))) location.hash = 'services';
  };

  return (
    <section className="pn welcome">
      <div className="page-head">
        <div>
          <h2 className="h1">{count('welcome.found', here.length)}</h2>
          <p className="mu lead">{t('welcome.help')}</p>
        </div>
        <div className="chips">
          <button className="b" onClick={onClose}>{t('welcome.later')}</button>
          <button className="b p" disabled={busy || !chosen.length} onClick={start}>{t(busy ? 'services.busy' : 'welcome.start', { count: chosen.length })}</button>
        </div>
      </div>
      <div className="finds">
        {here.map((f) => {
          const on = !without.has(f.key);
          return (
            <button
              key={f.key} className="find" aria-pressed={on}
              onClick={() => { const next = new Set(without); if (on) next.add(f.key); else next.delete(f.key); setWithout(next); }}
            >
              <Icon name={f.name} logo={service(f).logo} mode="logo" />
              <span><strong className="el">{f.name}</strong>{f.box && <span className="mu sm el">{origin({ stack: f.stack ?? '', name: f.box })}</span>}<span className="mu sm">{t(easy(f) ? 'welcome.easy' : 'welcome.key')}</span></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
