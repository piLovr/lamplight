import type { ServiceList } from '@lamplight/schema';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';

/** Connect a service, see whether it answers, take it away again. */
export function Services() {
  const [list, setList] = useState<ServiceList>();
  const [chosen, setChosen] = useState<string>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState<string>();

  const load = useCallback(() => api.services().then(setList, () => setMessage(t('error.failed'))), []);
  useEffect(() => void load(), [load]);

  if (!list) return <p className="mu">{message}</p>;
  const service = list.available.find((s) => s.id === chosen);
  const logoOf = (id: string) => list.available.find((s) => s.id === id)?.logo;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { name, ...fields } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setMessage('');
    try {
      const added = await api.connect(service!.id, name!, fields);
      setMessage(added.error ? t('services.failed', { reason: added.error }) : '');
      setChosen(undefined);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setMessage(t(status === 400 ? 'services.refused' : status === 409 ? 'services.demo' : 'error.failed'));
    }
    setBusy(false);
    await load();
  };

  return (
    <>
      <h1 className="h1">{t('nav.services')}</h1>
      {message && <p role="alert" className="notice">{message}</p>}
      <section className="pn">
        <h2 className="h2">{t('services.connected')}</h2>
        {!list.connected.length && <p className="mu">{t('services.none')}</p>}
        {list.connected.map((c) => (
          <div key={c.id} className="connected">
            <Icon name={c.name} logo={logoOf(c.service)} mode="logo" />
            <span className="grow el">{c.name}</span>
            <span className="mu sm el">{c.error ?? t('services.ok')}</span>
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
      <section className="pn">
        <h2 className="h2">{t('services.add')}</h2>
        <div className="services">
          {list.available.map((s) => (
            <button key={s.id} aria-pressed={chosen === s.id} onClick={() => { setChosen(s.id); setMessage(''); }}>
              <Icon name={s.name} logo={s.logo} mode="logo" />
              <span className="el">{s.name}</span>
            </button>
          ))}
        </div>
        {service && (
          <form key={service.id} className="connect" onSubmit={submit}>
            <label>
              <span className="label">{t('services.name')} ({t('services.optional')})</span>
              <input className="fld" name="name" maxLength={80} placeholder={service.name} />
            </label>
            {service.fields.map((f) => (
              <label key={f.id}>
                <span className="label">{service.strings[f.id] ?? f.id}{f.optional ? ` (${t('services.optional')})` : ''}</span>
                <input className="fld" name={f.id} type={f.secret ? 'password' : 'text'} required={!f.optional} autoComplete="off" />
              </label>
            ))}
            <div className="chips"><button className="b p" disabled={busy}>{t(busy ? 'services.busy' : 'services.save')}</button></div>
          </form>
        )}
      </section>
    </>
  );
}
