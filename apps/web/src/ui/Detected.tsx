import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { useState } from 'react';
import { found, likelyPort, places } from '../found.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';

interface Props {
  containers: Container[];
  machines: Machine[];
  list: ServiceList;
  onOpen: (service: string, key: string) => void;
}

const TABS = ['ready', 'none', 'on'] as const;

/** Everything that was recognised, by whether a widget waits, runs or does not exist yet. */
export function Detected({ containers, machines, list, onOpen }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('ready');
  const service = (id?: string) => list.available.find((s) => s.id === id);
  const all = places(containers, machines).flatMap((p) => p.containers.map((c) => ({ ...c, where: p.name })));
  const row = (key: string, name: string, logo: string | undefined, by: string, port: number | undefined, id?: string) => ({ key, name, logo, by, port, id });
  const of = (c: (typeof all)[number]) => row(c.key, c.where ? `${c.title} (${c.where})` : c.title, c.logo, c.image.split('@')[0]!, likelyPort(c, service(c.known)?.port), undefined);
  const rows = {
    ready: found(places(containers, machines), list).map((f) => ({ ...of(all.find((c) => c.key === f.key)!), id: f.service })),
    none: all.filter((c) => !service(c.known)).map(of),
    on: list.connected.map((c) => row(c.id, c.name, service(c.service)?.logo, service(c.service)?.name ?? c.service, Number(URL.parse(c.address ?? '')?.port) || undefined)),
  };

  return (
    <section className="pn">
      <div className="row-line">
        <h2 className="h2">{t('detected.title')}</h2>
        <div className="chips">
          {TABS.map((x) => (
            <button key={x} className="chip" data-on={x === tab ? '1' : '0'} aria-pressed={x === tab} onClick={() => setTab(x)}>{t(`detected.${x}`)} {rows[x].length}</button>
          ))}
        </div>
      </div>
      <p className="mu sm">{t(`detected.${tab}.hint`)}</p>
      {rows[tab].map((r) => (
        <div key={r.key} className="connected detected">
          <Icon name={r.name} logo={r.logo} mode="logo" />
          <span className="el name">{r.name}</span>
          <span className="mu sm el by">{r.by}</span>
          <span className="mu sm">{r.port ?? ''}</span>
          {r.id && <button className="b s" aria-label={`${t('services.save')} ${r.name}`} onClick={() => onOpen(r.id!, r.key)}>{t('services.save')}</button>}
        </div>
      ))}
    </section>
  );
}
