import type { ServiceList } from '@lamplight/schema';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../api.ts';
import { addStrings, t } from '../i18n.ts';

interface Props {
  service: ServiceList['available'][number];
  prefill?: { name?: string; address?: string };
  /** Called once it is saved, with what the first answer complained about. */
  onDone: (problem: string) => void;
}

/** What a person has to type to connect one service or tile. */
export function ConnectForm({ service, prefill, onDone }: Props) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { name, ...fields } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setMessage('');
    try {
      addStrings(service.id, service.strings);
      const added = await api.connect(service.id, name!, fields);
      onDone(added.error ? t('services.failed', { reason: added.error }) : '');
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setMessage(t(status === 400 ? 'services.refused' : status === 409 ? 'services.demo' : 'error.failed'));
    }
    setBusy(false);
  };

  return (
    <form ref={(form) => form?.scrollIntoView({ block: 'nearest' })} className="connect" onSubmit={submit}>
      <label>
        <span className="label">{t('services.name')} ({t('services.optional')})</span>
        <input className="fld" name="name" maxLength={80} placeholder={service.name} defaultValue={prefill?.name} />
      </label>
      {service.fields.map((f) => (
        <label key={f.id}>
          <span className="label">{service.strings[f.id] ?? f.id}{f.optional ? ` (${t('services.optional')})` : ''}</span>
          {f.multiline ? (
            <textarea className="fld" name={f.id} rows={5} maxLength={2000} required={!f.optional} />
          ) : (
            <input
              className="fld" name={f.id} type={f.secret ? 'password' : 'text'} required={!f.optional} autoComplete="off"
              defaultValue={f.id === 'url' || f.id === 'host' ? prefill?.address : undefined}
            />
          )}
        </label>
      ))}
      {message && <p role="alert" className="notice">{message}</p>}
      <div className="chips"><button className="b p" disabled={busy}>{t(busy ? 'services.busy' : 'services.save')}</button></div>
    </form>
  );
}
