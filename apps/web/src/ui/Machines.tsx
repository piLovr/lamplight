import type { Machine, MachineKind } from '@lamplight/schema';
import { useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n.ts';

/** The commands a person copies; the address is the one this page was opened with. */
function commands(kind: MachineKind, address: string, code: string): string {
  return kind === 'server'
    ? `LAMPLIGHT_SERVER=${address} LAMPLIGHT_PAIR=${code} docker compose up -d`
    : `lamplight-agent pair ${address} ${code}\nsystemctl --user enable --now lamplight-companion`;
}

export function Machines({ machines }: { machines: Machine[] }) {
  const [pairing, setPairing] = useState<{ kind: MachineKind; code: string; minutes: number; known: number }>();
  const [message, setMessage] = useState('');
  const [armed, setArmed] = useState<string>();
  const fail = () => setMessage(t('error.failed'));

  const start = (kind: MachineKind) => {
    setMessage('');
    api.machineCode().then((c) => setPairing({ kind, ...c, known: machines.length }), fail);
  };
  const paired = pairing && machines.length > pairing.known;

  return (
    <section className="pn">
      <h2 className="h2">{t('machines.title')}</h2>
      {message && <p role="alert" className="notice">{message}</p>}
      {!machines.length && <p className="mu">{t('machines.none')}</p>}
      {machines.map((m) => (
        <div key={m.id} className="connected">
          <span className="grow el">{m.name}</span>
          <span className="mu sm el">{t(m.online ? 'services.ok' : m.seen ? 'machine.off' : 'machine.waiting')}</span>
          <button
            className={`b s${armed === m.id ? ' danger' : ''}`} aria-label={`${t('services.remove')} ${m.name}`} onBlur={() => setArmed(undefined)}
            onClick={(e) => {
              e.currentTarget.focus();
              if (armed !== m.id) return setArmed(m.id);
              api.removeMachine(m.id).catch(fail);
            }}
          >
            {t(armed === m.id ? 'services.confirmRemove' : 'services.remove')}
          </button>
        </div>
      ))}
      <div className="chips">
        <button className="b" onClick={() => start('server')}>{t('machines.addServer')}</button>
        <button className="b" onClick={() => start('pc')}>{t('machines.addPc')}</button>
      </div>
      {paired && <p role="status" className="notice">{t('machines.paired', { name: machines.at(-1)!.name })}</p>}
      {pairing && !paired && (
        <div className="pairing">
          <p className="mu">{t(`machines.${pairing.kind}Help`, { minutes: pairing.minutes })}</p>
          <pre><code>{commands(pairing.kind, location.origin, pairing.code)}</code></pre>
        </div>
      )}
    </section>
  );
}
