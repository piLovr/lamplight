import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n.ts';

interface Props {
  containers: Container[];
  machines: Machine[];
  list: ServiceList;
  /** How many programs answered outside of Docker. */
  outside: number;
  onOpen: (service: string) => void;
  /** Looks again and says what came of it. */
  onScan: () => Promise<string>;
}

/** Where Lamplight learns things from, and whether each of them answers. */
export function Sources({ containers, machines, list, outside, onOpen, onScan }: Props) {
  const [watched, setWatched] = useState(0);
  const [said, setSaid] = useState<{ id: string; text: string }>();
  useEffect(() => void api.storage('24h').then((s) => setWatched(s.disks.length), () => {}), []);
  const service = (id: string) => {
    const connected = list.connected.filter((c) => c.service === id);
    return { id, name: list.available.find((s) => s.id === id)?.name ?? id, help: t(`source.${id}`), ok: connected.some((c) => !c.error), connect: connected.length ? undefined : () => onOpen(id) };
  };
  const pairing = () => document.getElementById('machines')?.scrollIntoView({ behavior: 'smooth' });
  const cards: { id: string; name: string; help: string; ok: boolean; connect?: () => void }[] = [
    { id: 'docker', name: 'Docker', help: t('source.docker'), ok: containers.length > 0 },
    service('portainer'),
    service('fritzbox'),
    { id: 'ports', name: t('source.ports'), help: outside ? t('source.portsFound', { count: outside }) : t('source.portsHelp'), ok: true },
    { id: 'drives', name: t('source.drives'), help: t('source.drivesHelp'), ok: watched > 0 },
    ...machines.map((m) => ({ id: m.id, name: m.name, help: t(m.kind === 'pc' ? 'source.pc' : 'source.machine'), ok: m.online })),
    { id: 'another', name: t('source.another'), help: t('source.anotherHelp'), ok: false, connect: pairing },
  ];
  return (
    <div className="sources">
      {cards.map((c) => (
        <section key={c.id} className="pn">
          <div>
            <div className="row-line"><h2 className="h2 el">{c.name}</h2><span className={`nowrap ${c.ok ? 'good' : 'mu'}`}>{t(c.ok ? 'source.on' : 'source.off')}</span></div>
            <p className="mu">{c.help}</p>
          </div>
          <div className="chips center">
            <button className="b s" onClick={c.connect ?? (async () => { setSaid({ id: c.id, text: '…' }); setSaid({ id: c.id, text: await onScan() }); })}>{t(c.connect ? 'services.save' : 'source.scan')}</button>
            {said?.id === c.id && <span role="status" className="mu sm">{said.text}</span>}
          </div>
        </section>
      ))}
    </div>
  );
}
