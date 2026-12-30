import type { Container, Machine } from '@lamplight/schema';
import { Machines } from './Machines.tsx';
import { found, places } from '../found.ts';
import type { ServiceList } from '@lamplight/schema';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n.ts';
import { APP_BRIEF } from '../brief.ts';
import { copy } from '../theme.ts';
import { ConnectForm } from './ConnectForm.tsx';
import { Icon } from './Icon.tsx';

/** Connect a service, see whether it answers, take it away again. */
/** How something of your own gets onto the overview. */
function Extend() {
  const [said, setSaid] = useState('');
  return (
    <section className="pn">
      <h2 className="h2">{t('extend.title')}</h2>
      <p className="mu">{t('extend.help')}</p>
      <div className="chips">
        <button className="b" onClick={async () => setSaid(t((await copy(APP_BRIEF)) ? 'custom.copied' : 'custom.notCopied'))}>{t('extend.copy')}</button>
      </div>
      {said && <p role="status" className="mu sm">{said}</p>}
      <details><summary>{t('extend.show')}</summary><pre className="theme">{APP_BRIEF}</pre></details>
    </section>
  );
}

export function Services({ containers, machines, hostName }: { containers: Container[]; machines: Machine[]; hostName?: string }) {
  const [list, setList] = useState<ServiceList>();
  const [chosen, setChosen] = useState<string>();
  /** The recognised container the form was opened for. */
  const [from, setFrom] = useState<string>();
  const [message, setMessage] = useState('');
  const [armed, setArmed] = useState<string>();

  const load = useCallback(() => api.services().then(setList, () => setMessage(t('error.failed'))), []);
  useEffect(() => void load(), [load]);

  if (!list) return <p className="mu">{message}</p>;
  const service = list.available.find((s) => s.id === chosen);
  const logoOf = (id: string) => list.available.find((s) => s.id === id)?.logo;
  const here = found(places(containers, machines), list);
  const prefill = here.find((f) => f.key === from && f.service === chosen) ?? here.find((f) => f.service === chosen);
  const open = (serviceId: string, key?: string) => {
    setChosen(serviceId);
    setFrom(key);
    setMessage('');
  };

  return (
    <>
      <h1 className="h1">{t('nav.services')}</h1>
      {message && <p role="alert" className="notice">{message}</p>}
      <Machines machines={machines} hostName={hostName} />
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
      {here.length > 0 && (
        <section className="pn">
          <h2 className="h2">{t('services.found')}</h2>
          {here.map((f) => (
            <div key={f.key} className="connected">
              <Icon name={f.name} logo={logoOf(f.service)} mode="logo" />
              <span className="grow el">{f.name}</span>
              <button className="b s" aria-label={`${t('services.save')} ${f.name}`} onClick={() => open(f.service, f.key)}>{t('services.save')}</button>
            </div>
          ))}
        </section>
      )}
      <section className="pn">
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
            key={`${service.id}-${prefill?.key}`} service={service} prefill={prefill}
            onDone={(problem) => { setMessage(problem); setChosen(undefined); void load(); }}
          />
        )}
      </section>
      <Extend />
    </>
  );
}
