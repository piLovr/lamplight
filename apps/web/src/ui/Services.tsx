import type { Container, Machine } from '@lamplight/schema';
import { Machines } from './Machines.tsx';
import { found, outside, places } from '../found.ts';
import type { Answering, Look, ServiceList } from '@lamplight/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { count, t } from '../i18n.ts';
import { Detected } from './Detected.tsx';
import { Sources } from './Sources.tsx';
import { Extend } from './Extend.tsx';
import { ConnectForm } from './ConnectForm.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  containers: Container[];
  machines: Machine[];
  hostName?: string;
  look: Look;
  onLook: () => void;
  /** Puts another widget of a connection on the overview, if it has more than one view. */
  again: (connection: string) => (() => void) | undefined;
}

/** Connect a service, see whether it answers, take it away again. */
export function Services({ containers, machines, hostName, look, onLook, again }: Props) {
  const [list, setList] = useState<ServiceList>();
  const [chosen, setChosen] = useState<string>();
  /** The recognised container the form was opened for. */
  const [from, setFrom] = useState<{ key?: string; address?: string }>();
  const [answering, setAnswering] = useState<Answering[]>([]);
  const form = useRef<HTMLElement>(null);
  const [message, setMessage] = useState('');
  const [armed, setArmed] = useState<string>();

  const load = useCallback(() => api.services().then(setList, () => setMessage(t('error.failed'))), []);
  useEffect(() => void load(), [load]);
  useEffect(() => void api.scan().then(setAnswering, () => {}), []);

  if (!list) return <p className="mu">{message}</p>;
  const service = list.available.find((s) => s.id === chosen);
  const logoOf = (id: string) => list.available.find((s) => s.id === id)?.logo;
  const beside = outside(answering, containers, machines, list);
  const here = [...found(places(containers, machines), list), ...beside];
  const known = here.find((f) => f.key === from?.key && f.service === chosen) ?? (from?.key ? undefined : here.find((f) => f.service === chosen));
  const prefill = known ? { ...known, name: known.as } : (from?.address ? { key: from.key, address: from.address, name: undefined } : undefined);
  const open = (serviceId: string, key?: string, address?: string) => {
    setChosen(serviceId);
    setFrom({ key, address });
    setMessage('');
    form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const scan = async () => {
    const before = new Set(here.map((f) => f.key));
    try {
      const [next, seen] = await Promise.all([api.services(), api.scan()]);
      setList(next);
      setAnswering(seen);
      const now = [...found(places(containers, machines), next), ...outside(seen, containers, machines, next)].filter((f) => !before.has(f.key)).length;
      return now ? count('source.new', now) : t('source.nothing');
    } catch {
      return t('error.failed');
    }
  };

  return (
    <>
      <div>
        <h1 className="h1">{count('services.headline', list.connected.length)}</h1>
        <p className="mu lead">{t('services.looks')}</p>
      </div>
      {message && <p role="alert" className="notice">{message}</p>}
      <Sources containers={containers} machines={machines} list={list} outside={beside.length} onOpen={(id) => open(id)} onScan={scan} />
      <div className="beside">
        <Detected containers={containers} machines={machines} list={list} ready={here} onOpen={open} again={again} />
        <Extend look={look} onWidget={() => open('custom')} onLook={onLook} />
      </div>
      <div id="machines"><Machines machines={machines} hostName={hostName} /></div>
      <section className="pn">
        <h2 className="h2">{t('services.connected')}</h2>
        {!list.connected.length && <p className="mu">{t('services.none')}</p>}
        {list.connected.map((c) => (
          <div key={c.id} className="connected">
            <Icon name={c.name} logo={logoOf(c.service)} mode="logo" />
            <span className="grow el">{c.name}</span>
            <span className="mu sm el">{c.error ?? t('services.ok')}</span>
            <label className="every mu sm">
              {t('services.every')}
              <input
                key={c.refresh} className="fld" type="number" min={0.5} max={3600} step={0.5} defaultValue={c.refresh / 1000}
                aria-label={t('services.everyFor', { name: c.name })}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={async (e) => {
                  const seconds = e.currentTarget.valueAsNumber;
                  if (!(seconds > 0) || seconds * 1000 === c.refresh) return;
                  await api.setRefresh(c.id, seconds * 1000).catch(() => setMessage(t('error.failed')));
                  await load();
                }}
              />
              s
            </label>
            <button
              className={`b s${armed === c.id ? ' danger' : ''}`} aria-label={`${t('services.remove')} ${c.name}`} onBlur={() => setArmed(undefined)}
              onClick={async (e) => {
                e.currentTarget.focus();
                if (armed !== c.id) return setArmed(c.id);
                await api.disconnect(c.id).catch(() => setMessage(t('error.failed')));
                await load();
              }}
            >
              {t(armed === c.id ? 'services.confirmRemove' : 'services.remove')}
            </button>
          </div>
        ))}
      </section>
      <section ref={form} className="pn">
        <h2 className="h2">{t('services.add')}</h2>
        <div className="services">
          {list.available.map((s) => (
            <button key={s.id} aria-pressed={chosen === s.id} onClick={() => open(s.id)}>
              <Icon name={s.name} logo={s.logo} mode="logo" />
              <span className="el">{s.name}</span>
            </button>
          ))}
        </div>
        {service && (
          <ConnectForm
            key={`${service.id}-${prefill?.key}-${prefill?.address}`} service={service} prefill={prefill}
            onDone={(problem) => { setMessage(problem); setChosen(undefined); void load(); }}
          />
        )}
      </section>
    </>
  );
}
