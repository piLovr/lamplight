import type { Container, Machine, ServiceList } from '@lamplight/schema';
import { t } from '../i18n.ts';

/** Where Lamplight learns things from, and whether each of them answers. */
export function Sources({ containers, machines, list, onOpen }: { containers: Container[]; machines: Machine[]; list: ServiceList; onOpen: (service: string) => void }) {
  const service = (id: string, help: string) => {
    const connected = list.connected.filter((c) => c.service === id);
    return { id, name: list.available.find((s) => s.id === id)?.name ?? id, help, ok: connected.some((c) => !c.error), connect: connected.length ? undefined : () => onOpen(id) };
  };
  const cards: { id: string; name: string; help: string; ok: boolean; connect?: () => void }[] = [
    { id: 'docker', name: 'Docker', help: t('source.docker'), ok: containers.length > 0 },
    service('portainer', t('source.portainer')),
    service('fritzbox', t('source.fritzbox')),
    ...machines.map((m) => ({ id: m.id, name: m.name, help: t('source.machine'), ok: m.online })),
  ];
  return (
    <div className="sources">
      {cards.map((c) => (
        <section key={c.id} className="pn">
          <div className="row-line"><h2 className="h2 el">{c.name}</h2><span className={`sm ${c.ok ? 'good' : 'mu'}`}>{t(c.ok ? 'source.on' : 'source.off')}</span></div>
          <p className="mu sm">{c.help}</p>
          {c.connect && <button className="b s" onClick={c.connect}>{t('services.save')}</button>}
        </section>
      ))}
    </div>
  );
}
