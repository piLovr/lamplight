import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { found, places } from '../found.ts';
import { count, t } from '../i18n.ts';
import { Icon } from './Icon.tsx';

/** The first start: what was found by itself, before anything is connected. */
export function Welcome({ containers, machines, onClose }: { containers: Container[]; machines: Machine[]; onClose: () => void }) {
  const [list, setList] = useState<ServiceList>();
  useEffect(() => void api.services().then(setList, () => {}), []);
  const here = list && !list.connected.length ? found(places(containers, machines), list) : [];
  if (!here.length) return null;
  return (
    <section className="pn">
      <h2 className="h2">{count('welcome.found', here.length)}</h2>
      <p className="mu">{t('welcome.help')}</p>
      <div className="chips">
        {here.map((f) => (
          <span key={f.key} className="chip"><Icon name={f.name} logo={list!.available.find((s) => s.id === f.service)?.logo} mode="logo" /> {f.name}</span>
        ))}
      </div>
      <div className="chips">
        <a className="b p" href="#services">{t('welcome.connect')}</a>
        <button className="b" onClick={onClose}>{t('welcome.later')}</button>
      </div>
    </section>
  );
}
