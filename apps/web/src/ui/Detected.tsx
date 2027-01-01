import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { useState } from 'react';
import { HOST, likelyPort, match, places } from '../found.ts';
import type { Found } from '../found.ts';
import { t } from '../i18n.ts';
import { origin } from '../origin.ts';
import { Choices } from './Choices.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  containers: Container[];
  machines: Machine[];
  list: ServiceList;
  /** What can be connected right away. */
  ready: Found[];
  onOpen: (service: string, key: string, address?: string) => void;
  /** Puts another widget of a connected service on the overview; missing for one with a single view. */
  again: (connection: string) => (() => void) | undefined;
}

const TABS = ['ready', 'none', 'on'] as const;

/** Everything that was recognised, by whether a widget waits, runs or does not exist yet. */
export function Detected({ containers, machines, list, ready, onOpen, again }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('ready');
  const service = (id?: string) => list.available.find((s) => s.id === id);
  const here = places(containers, machines);
  const { sure } = match(here, list);
  const byName = (a: Line, b: Line) => a.name.localeCompare(b.name);
  const all = here.flatMap((p) => p.containers.map((c) => ({ ...c, where: p.name, host: p.address })));
  const title = (c: (typeof all)[number]) => (c.where ? `${c.title} (${c.where})` : c.title);
  const image = (c: (typeof all)[number]) => c.image.split('@')[0]!.replace(/^(ghcr|lscr|docker)\.io\//, '').replace(/:[^/]*$/, '');
  type Line = { key: string; name: string; from?: string; logo?: string; by: string; port?: number; label: string; run: () => void };
  const rows: Record<(typeof TABS)[number], Line[]> = {
    ready: ready.map((f) => {
      const c = all.find((x) => x.key === f.key);
      const port = c ? likelyPort(c, service(f.service)?.port) : Number(f.key.split(':').at(-1));
      return { key: f.key, name: f.name, from: c && origin(c), logo: c?.logo ?? service(f.service)?.logo, by: c ? image(c) : t('detected.port'), port, label: t('detected.add'), run: () => onOpen(f.service, f.key, f.address) };
    }).sort(byName),
    none: all.filter((c) => !service(c.known)).map((c) => {
      const port = likelyPort(c);
      const reach = port && c.host ? `http://${c.host}:${port}` : c.host === HOST ? `http://${c.name}` : '';
      return { key: c.key, name: title(c), from: origin(c), logo: c.logo, by: image(c), port, label: t('detected.setUp'), run: () => onOpen('app', c.key, reach) };
    }).sort(byName),
    on: list.connected.map((c) => {
      const more = again(c.id);
      const box = sure.get(c.id)?.container;
      return {
        key: c.id, name: c.name, from: box && origin(box), logo: service(c.service)?.logo, by: service(c.service)?.name ?? c.service, port: Number(/:(\d+)$/.exec(c.address ?? c.host ?? '')?.[1]) || undefined,
        label: t(more ? 'detected.again' : 'detected.show'), run: more ?? (() => void (location.hash = 'overview')),
      };
    }),
  };

  return (
    <section className="pn">
      <div className="row-line center">
        <h2 className="h2">{t('detected.title')}</h2>
        <Choices label={t('detected.title')} list={TABS} chosen={tab} text={(x) => `${t(`detected.${x}`)} ${rows[x].length}`} onPick={setTab} />
      </div>
      <p className="mu">{t(`detected.${tab}.hint`)}</p>
      <div className="detected head mu"><span>{t('detected.service')}</span><span className="by">{t('detected.by')}</span><span className="port">{t('tasks.port')}</span><span className="go" /></div>
      {rows[tab].map((r) => (
        <div key={r.key} className="detected">
          <span className="name"><Icon name={r.name} logo={r.logo} mode="logo" /><span className="what"><span className="el">{r.name}</span>{r.from && <span className="mu sm el" title={r.from}>{r.from}</span>}</span></span>
          <span className="mu el by">{r.by}</span>
          <span className="port">{r.port ?? '–'}</span>
          <span className="go"><button className="b s" aria-label={`${r.label} ${r.name}${r.from ? `, ${r.from}` : ''}`} onClick={r.run}>{r.label}</button></span>
        </div>
      ))}
    </section>
  );
}
