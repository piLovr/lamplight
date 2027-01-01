import type { Container, Machine, ServiceList, Widget } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { found, places } from '../found.ts';
import { say, t } from '../i18n.ts';
import { detect } from '../detect.ts';
import { ConnectForm } from './ConnectForm.tsx';
import { Dialog } from './Dialog.tsx';
import { Icon } from './Icon.tsx';
import type { Shown } from '../widgets.ts';

interface Props {
  containers: Container[];
  machines: Machine[];
  /** Widgets taken off the overview. */
  removed: Shown[];
  onRestore: (id: string) => void;
  /** Widgets about a machine, to be added one by one. */
  optional: Widget[];
  added: string[];
  onAdd: (id: string) => void;
  onClose: () => void;
  /** The service to begin with. */
  start?: string;
}

interface Chosen {
  service: string;
  address?: string;
  name?: string;
}

/** Everything that can go on the overview, in one place. */
export function AddService({ containers, machines, removed, onRestore, optional, added, onAdd, onClose, start }: Props) {
  const devices = new Map<string, Widget[]>();
  for (const w of optional) devices.set(say(w.optional!.device), [...(devices.get(say(w.optional!.device)) ?? []), w]);
  const [list, setList] = useState<ServiceList>();
  const [chosen, setChosen] = useState<Chosen | undefined>(start ? { service: start } : undefined);
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<ReturnType<typeof detect>>();
  const [message, setMessage] = useState('');

  useEffect(() => void api.services().then(setList, () => setMessage(t('error.failed'))), []);

  const service = list?.available.find((s) => s.id === chosen?.service);
  const here = list ? found(places(containers, machines), list) : [];
  const logo = (id: string) => list?.available.find((s) => s.id === id)?.logo;
  const tiles = list?.available.filter((s) => s.tile) ?? [];
  const others = list?.available.filter((s) => !s.tile) ?? [];
  const pick = (next: Chosen) => {
    setChosen(next);
    setMessage('');
  };

  return (
    <Dialog title={t('add.widget')} onClose={onClose} wide>
      {message && <p role="status" className="notice">{message}</p>}
      {service ? (
        <>
          <div className="chips center">
            <button className="b s" onClick={() => setChosen(undefined)}>{t('add.back')}</button>
            <b>{service.name}</b>
          </div>
          <ConnectForm
            key={`${service.id}-${chosen!.address}`} service={service} prefill={chosen}
            onDone={(problem) => { if (problem) { setMessage(problem); setChosen(undefined); void api.services().then(setList); } else onClose(); }}
          />
        </>
      ) : (
        <>
          {[...devices].map(([device, list]) => (
            <div key={device}>
              <div className="mu">{device}</div>
              <div className="chips">
                {list.map((w) => {
                  const on = added.includes(w.id);
                  return (
                    <button key={w.id} className="b s" aria-pressed={on} disabled={on} onClick={() => onAdd(w.id)}>
                      {on ? '✓' : '+'} {say(w.optional!.label)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <form
            className="detect"
            onSubmit={(e) => {
              e.preventDefault();
              if (list) setResult(detect(typed, places(containers, machines), list));
            }}
          >
            <label>
              <span className="label">{t('add.address')}</span>
              <input className="fld" value={typed} placeholder={t('add.addressHint')} autoComplete="off" onChange={(e) => { setTyped(e.target.value); setResult(undefined); }} />
            </label>
            <button className="b p" disabled={!typed.trim()}>{t('add.detect')}</button>
          </form>
          {result && (
            <div className="chips center">
              {result.service ? (
                <button className="b" onClick={() => pick({ service: result.service!, address: result.address, name: result.name })}>{t('add.is', { name: result.name ?? '' })}</button>
              ) : (
                <>
                  <span className="mu">{t('add.unknown')}</span>
                  {tiles.filter((s) => s.id === 'number' || s.id === 'webpage' || s.id === 'app').concat(others.filter((s) => s.id === 'app')).map((s) => (
                    <button key={s.id} className="b s" onClick={() => pick({ service: s.id, address: result.address })}>{s.name}</button>
                  ))}
                </>
              )}
            </div>
          )}
          {removed.length > 0 && (
            <>
              <div className="mu">{t('edit.hidden')}</div>
              <div className="chips">
                {removed.map((w) => <button key={w.id} className="b s" onClick={() => onRestore(w.id)}>{t('edit.restore', { name: say(w.title) })}</button>)}
              </div>
            </>
          )}
          {here.length > 0 && (
            <>
              <div className="mu">{t('services.found')}</div>
              <div className="services">
                {here.map((f) => (
                  <button key={f.key} onClick={() => pick({ service: f.service, address: f.address, name: f.as })}>
                    <Icon name={f.name} logo={logo(f.service)} mode="logo" />
                    <span className="with-port"><span className="el">{f.name}</span><span className="mu sm el">{f.box && `${f.stack || f.box} · `}{/:(\d+)$/.test(f.address) ? t('add.port', { port: /:(\d+)$/.exec(f.address)![1]! }) : t('add.noPort')}</span></span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="mu">{t('add.all')}</div>
          <div className="services">
            {others.map((s) => (
              <button key={s.id} onClick={() => pick({ service: s.id })}><Icon name={s.name} logo={s.logo} mode="logo" /><span className="el">{s.name}</span></button>
            ))}
          </div>
          <div className="mu">{t('add.tiles')}</div>
          <div className="chips">
            {tiles.map((s) => <button key={s.id} className="b" onClick={() => pick({ service: s.id })}>{s.name}</button>)}
          </div>
        </>
      )}
    </Dialog>
  );
}
